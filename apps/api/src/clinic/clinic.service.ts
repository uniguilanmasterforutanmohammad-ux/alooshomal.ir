import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, WalletEntryKind } from '@prisma/client';
import { randomUUID } from 'crypto';
import * as QRCode from 'qrcode';

import { BusinessModulesService } from '../business-modules/business-modules.service';
import { appUrl } from '../common/app-url';
import { jalaliToDate } from '../common/jalali';
import { isValidNationalCode } from '../common/national-code';
import { FINANCE_SOURCE_TYPES } from '../finance/finance.constants';
import { FinanceService } from '../finance/finance.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { WalletService } from '../wallet/wallet.service';
import { ZohalService } from '../zohal/zohal.service';
import {
  ConfirmClinicVisitDto,
  CreateClinicAppointmentDto,
  CreateClinicPatientDto,
  InquireClinicPatientDto,
  PatientClinicNoteDto,
  PublicClinicLookupDto,
  RecordClinicAttendanceDto,
  UpdateClinicAppointmentDto,
  UpdateClinicPatientDto,
} from './dto/clinic.dto';

@Injectable()
export class ClinicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly modules: BusinessModulesService,
    private readonly settings: SettingsService,
    private readonly zohal: ZohalService,
    private readonly wallet: WalletService,
    private readonly finance: FinanceService,
  ) {}

  private workspaceId(userId: string): Promise<string> {
    return this.modules.getWorkspaceId(userId);
  }

  private normalizeDigits(value: string): string {
    return value
      .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
      .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/\D/g, '');
  }

  /** Normalizes an Iranian mobile number to `09xxxxxxxxx`. */
  private normalizePhone(value: string): string {
    let digits = this.normalizeDigits(value);
    if (digits.startsWith('0098')) digits = digits.slice(4);
    else if (digits.startsWith('98') && digits.length === 12) digits = digits.slice(2);
    if (digits.length === 10 && digits.startsWith('9')) digits = `0${digits}`;
    return digits;
  }

  /** Stores a valid mobile in canonical form; keeps the raw text otherwise. */
  private cleanPhone(value?: string | null): string | null {
    const trimmed = value?.trim();
    if (!trimmed) return null;
    const normalized = this.normalizePhone(trimmed);
    return /^09\d{9}$/.test(normalized) ? normalized : trimmed;
  }

  private parseJalaliBirthDate(value: string): Date {
    const [year, month, day] = value.split('/').map(Number);
    const date = jalaliToDate(year, month, day);
    if (!date) throw new BadRequestException('تاریخ تولد معتبر نیست');
    return date;
  }

  /** Only the fields a patient may see; never the internal secretary note. */
  private publicAppointment(row: {
    id: string;
    scheduledAt: Date;
    status: string;
    visitType: string | null;
    doctorName: string | null;
    location: string | null;
    requiredItems: string | null;
    patientNote: string | null;
    patientConfirmedAt: Date | null;
  }) {
    return {
      id: row.id,
      scheduledAt: row.scheduledAt,
      status: row.status,
      visitType: row.visitType,
      doctorName: row.doctorName,
      location: row.location,
      requiredItems: row.requiredItems,
      patientNote: row.patientNote,
      patientConfirmedAt: row.patientConfirmedAt,
    };
  }

  private async patient(workspaceId: string, id: string) {
    const row = await this.prisma.clinicPatient.findFirst({
      where: { id, workspaceId },
    });
    if (!row) throw new NotFoundException('بیمار پیدا نشد');
    return row;
  }

  private async appointment(workspaceId: string, id: string) {
    const row = await this.prisma.clinicAppointment.findFirst({
      where: { id, workspaceId },
    });
    if (!row) throw new NotFoundException('نوبت پیدا نشد');
    return row;
  }

  // -------------------------------------------------------------------------
  //  Patients
  // -------------------------------------------------------------------------

  async listPatients(
    userId: string,
    query: { status?: string; q?: string } = {},
  ) {
    const workspaceId = await this.workspaceId(userId);
    const q = query.q?.trim();
    return this.prisma.clinicPatient.findMany({
      where: {
        workspaceId,
        ...(query.status ? { status: query.status } : {}),
        ...(q
          ? {
              OR: [
                { fullName: { contains: q, mode: 'insensitive' as const } },
                { phone: { contains: q } },
                { fileNumber: { contains: q, mode: 'insensitive' as const } },
                { nationalId: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { appointments: true } } },
    });
  }

  async createPatient(userId: string, dto: CreateClinicPatientDto) {
    const workspaceId = await this.workspaceId(userId);
    return this.prisma.clinicPatient.create({
      data: {
        workspaceId,
        fullName: dto.fullName.trim(),
        phone: this.cleanPhone(dto.phone),
        nationalId: dto.nationalId?.trim() || null,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
        fileNumber: dto.fileNumber?.trim() || null,
        notes: dto.notes?.trim() || null,
      },
    });
  }

  /**
   * Paid identity inquiry for a new clinic patient: national code + Jalali
   * birth date are sent to Zohal, the full name/father name are stored on a
   * new patient row, and the inquiry price is charged to the clinic wallet
   * (with a matching finance invoice). Mobile is intentionally left empty so
   * the secretary enters it after a successful inquiry.
   */
  async inquireAndCreatePatient(
    userId: string,
    dto: InquireClinicPatientDto,
  ) {
    await this.settings.assertFeatureEnabled('featureClinicPatients');
    const workspaceId = await this.workspaceId(userId);
    const nationalId = this.normalizeDigits(dto.nationalId);
    if (!isValidNationalCode(nationalId)) {
      throw new BadRequestException('کد ملی معتبر نیست');
    }
    const birthDate = this.parseJalaliBirthDate(dto.birthDate);

    const existing = await this.prisma.clinicPatient.findFirst({
      where: { workspaceId, nationalId },
    });
    if (existing) {
      return {
        patient: existing,
        alreadyExists: true,
        charged: 0,
        inquiry: null,
      };
    }

    if (!(await this.zohal.identityInquiryAvailable())) {
      throw new BadRequestException(
        'استعلام خودکار هویت در دسترس نیست؛ بیمار را دستی ثبت کنید.',
      );
    }

    const inquiry = await this.zohal.inquiryIdentity(nationalId, dto.birthDate, {
      userId,
    });
    const matched = Boolean(inquiry.ok && inquiry.data?.matched);
    const firstName = inquiry.data?.first_name?.trim() ?? '';
    const lastName = inquiry.data?.last_name?.trim() ?? '';
    const fatherName = inquiry.data?.father_name?.trim() || null;

    const log = await this.prisma.clinicIdentityInquiry.create({
      data: {
        workspaceId,
        userId,
        nationalId,
        birthDateJalali: dto.birthDate,
        status: matched ? 'SUCCESS' : 'FAILED',
        firstName: firstName || null,
        lastName: lastName || null,
        fatherName,
        message: inquiry.message ?? null,
        raw: inquiry.data
          ? (inquiry.data as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });

    const price = await this.zohal.getServicePrice(
      'national_identity_inquiry',
    );
    let charged = 0;
    if (inquiry.httpStatus !== null) {
      charged = await this.wallet.charge({
        userId,
        kind: WalletEntryKind.IDENTITY_INQUIRY,
        amount: price,
        title: 'استعلام هویت بیمار (کلینیک)',
        sourceType: 'CLINIC',
        sourceId: log.id,
        idempotencyKey: `clinic:identity:${log.id}`,
      });
    }
    if (charged > 0) {
      try {
        await this.finance.recordSale({
          sourceType: FINANCE_SOURCE_TYPES.CLINIC_IDENTITY_INQUIRY,
          sourceId: log.id,
          title: 'استعلام هویت بیمار (کلینیک)',
          amount: charged,
          userId,
          customerName: [firstName, lastName].filter(Boolean).join(' ') || null,
          customerNationalCode: nationalId,
          metadata: {
            workspaceId,
            status: matched ? 'SUCCESS' : 'FAILED',
            birthDate: dto.birthDate,
          },
        });
      } catch {
        // The backfill pass repairs a missing invoice; the inquiry must not fail.
      }
    }
    await this.prisma.clinicIdentityInquiry.update({
      where: { id: log.id },
      data: { amount: charged },
    });

    if (!inquiry.ok) {
      throw new BadRequestException(
        inquiry.message || 'استعلام هویت انجام نشد؛ لطفاً دوباره تلاش کنید.',
      );
    }
    if (!inquiry.data?.matched) {
      throw new BadRequestException(
        'اطلاعات هویتی با این کد ملی و تاریخ تولد تطبیق نداشت؛ تاریخ تولد را بررسی کنید.',
      );
    }
    if (!firstName || !lastName) {
      throw new BadRequestException(
        'نام و نام خانوادگی از استعلام هویت دریافت نشد.',
      );
    }

    let patient;
    try {
      patient = await this.prisma.clinicPatient.create({
        data: {
          workspaceId,
          fullName: `${firstName} ${lastName}`,
          fatherName,
          nationalId,
          birthDate,
          identityVerifiedAt: new Date(),
          identityInquiryData:
            inquiry.data as unknown as Prisma.InputJsonValue,
          identityInquiryId: log.id,
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        const row = await this.prisma.clinicPatient.findFirst({
          where: { workspaceId, nationalId },
        });
        if (row) {
          return {
            patient: row,
            alreadyExists: true,
            charged,
            inquiry: { id: log.id, status: 'SUCCESS' },
          };
        }
      }
      throw error;
    }

    await this.prisma.clinicIdentityInquiry.update({
      where: { id: log.id },
      data: { patientId: patient.id },
    });

    return {
      patient,
      alreadyExists: false,
      charged,
      inquiry: { id: log.id, status: 'SUCCESS' },
    };
  }

  async getPatient(userId: string, id: string) {
    const workspaceId = await this.workspaceId(userId);
    const patient = await this.prisma.clinicPatient.findFirst({
      where: { id, workspaceId },
      include: {
        workspace: { select: { name: true } },
        appointments: { orderBy: { scheduledAt: 'desc' }, take: 100 },
      },
    });
    if (!patient) throw new NotFoundException('بیمار پیدا نشد');
    return patient;
  }

  async updatePatient(
    userId: string,
    id: string,
    dto: UpdateClinicPatientDto,
  ) {
    const workspaceId = await this.workspaceId(userId);
    await this.patient(workspaceId, id);
    return this.prisma.clinicPatient.update({
      where: { id },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
        ...(dto.phone !== undefined
          ? { phone: this.cleanPhone(dto.phone) }
          : {}),
        ...(dto.nationalId !== undefined
          ? { nationalId: dto.nationalId.trim() || null }
          : {}),
        ...(dto.birthDate !== undefined
          ? { birthDate: dto.birthDate ? new Date(dto.birthDate) : null }
          : {}),
        ...(dto.fileNumber !== undefined
          ? { fileNumber: dto.fileNumber.trim() || null }
          : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
    });
  }

  async removePatient(userId: string, id: string) {
    const workspaceId = await this.workspaceId(userId);
    await this.patient(workspaceId, id);
    await this.prisma.clinicPatient.delete({ where: { id } });
    return { id };
  }

  async ensurePatientToken(userId: string, patientId: string) {
    const workspaceId = await this.workspaceId(userId);
    const patient = await this.patient(workspaceId, patientId);
    if (patient.accessToken) return { token: patient.accessToken };
    const token = randomUUID();
    await this.prisma.clinicPatient.update({
      where: { id: patientId },
      data: { accessToken: token },
    });
    return { token };
  }

  // -------------------------------------------------------------------------
  //  Appointments / visits
  // -------------------------------------------------------------------------

  async listAppointments(
    userId: string,
    query: {
      from?: string;
      to?: string;
      status?: string;
      patientId?: string;
      q?: string;
    } = {},
  ) {
    const workspaceId = await this.workspaceId(userId);
    const q = query.q?.trim();
    return this.prisma.clinicAppointment.findMany({
      where: {
        workspaceId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.patientId ? { patientId: query.patientId } : {}),
        ...(query.from || query.to
          ? {
              scheduledAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
        ...(q
          ? {
              patient: {
                OR: [
                  { fullName: { contains: q, mode: 'insensitive' as const } },
                  { phone: { contains: q } },
                  { fileNumber: { contains: q, mode: 'insensitive' as const } },
                ],
              },
            }
          : {}),
      },
      orderBy: { scheduledAt: 'asc' },
      take: 300,
      include: {
        patient: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            fileNumber: true,
          },
        },
      },
    });
  }

  async createAppointment(userId: string, dto: CreateClinicAppointmentDto) {
    const workspaceId = await this.workspaceId(userId);
    await this.patient(workspaceId, dto.patientId);
    return this.prisma.clinicAppointment.create({
      data: {
        workspaceId,
        patientId: dto.patientId,
        scheduledAt: new Date(dto.scheduledAt),
        durationMin: dto.durationMin ?? 20,
        visitType: dto.visitType?.trim() || null,
        doctorName: dto.doctorName?.trim() || null,
        location: dto.location?.trim() || null,
        requiredItems: dto.requiredItems?.trim() || null,
        secretaryNote: dto.secretaryNote?.trim() || null,
      },
      include: { patient: { select: { id: true, fullName: true } } },
    });
  }

  async updateAppointment(
    userId: string,
    id: string,
    dto: UpdateClinicAppointmentDto,
  ) {
    const workspaceId = await this.workspaceId(userId);
    const current = await this.appointment(workspaceId, id);
    if (dto.patientId) await this.patient(workspaceId, dto.patientId);
    const status = dto.status ?? current.status;
    return this.prisma.clinicAppointment.update({
      where: { id },
      data: {
        ...(dto.patientId !== undefined ? { patientId: dto.patientId } : {}),
        ...(dto.scheduledAt !== undefined
          ? { scheduledAt: new Date(dto.scheduledAt) }
          : {}),
        ...(dto.durationMin !== undefined
          ? { durationMin: dto.durationMin }
          : {}),
        ...(dto.visitType !== undefined
          ? { visitType: dto.visitType.trim() || null }
          : {}),
        ...(dto.doctorName !== undefined
          ? { doctorName: dto.doctorName.trim() || null }
          : {}),
        ...(dto.location !== undefined
          ? { location: dto.location.trim() || null }
          : {}),
        ...(dto.requiredItems !== undefined
          ? { requiredItems: dto.requiredItems.trim() || null }
          : {}),
        ...(dto.secretaryNote !== undefined
          ? { secretaryNote: dto.secretaryNote.trim() || null }
          : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(status === 'ATTENDED' && !current.attendedAt
          ? { attendedAt: new Date() }
          : {}),
      },
      include: { patient: { select: { id: true, fullName: true } } },
    });
  }

  async recordAttendance(
    userId: string,
    id: string,
    dto: RecordClinicAttendanceDto,
  ) {
    const workspaceId = await this.workspaceId(userId);
    const current = await this.appointment(workspaceId, id);
    const attendedAt =
      dto.status === 'ATTENDED'
        ? dto.attendedAt
          ? new Date(dto.attendedAt)
          : new Date()
        : null;
    return this.prisma.clinicAppointment.update({
      where: { id },
      data: {
        status: dto.status,
        attendedAt,
        ...(dto.note !== undefined
          ? { secretaryNote: dto.note.trim() || current.secretaryNote }
          : {}),
      },
      include: { patient: { select: { id: true, fullName: true } } },
    });
  }

  async removeAppointment(userId: string, id: string) {
    const workspaceId = await this.workspaceId(userId);
    await this.appointment(workspaceId, id);
    await this.prisma.clinicAppointment.delete({ where: { id } });
    return { id };
  }

  // -------------------------------------------------------------------------
  //  Clinic QR + public national-code lookup
  // -------------------------------------------------------------------------

  /** The clinic's dedicated QR/link; the token is created on first request. */
  async getClinicProfile(userId: string) {
    const workspace = await this.modules.ensureWorkspace(userId);
    let profile = await this.prisma.clinicProfile.findUnique({
      where: { workspaceId: workspace.id },
    });
    if (!profile) {
      profile = await this.prisma.clinicProfile.create({
        data: { workspaceId: workspace.id, publicToken: randomUUID() },
      });
    }
    const link = `${appUrl().replace(/\/$/, '')}/clinic/${profile.publicToken}`;
    const qr = await QRCode.toDataURL(link, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 512,
    });
    return {
      ...profile,
      clinicName: workspace.name,
      link,
      qr,
    };
  }

  private async clinicProfileByToken(token: string) {
    await this.settings.assertFeatureEnabled('featureClinicPatients');
    await this.settings.assertFeatureEnabled('featureClinicAppointments');
    const profile = await this.prisma.clinicProfile.findUnique({
      where: { publicToken: token },
      include: { workspace: { select: { name: true } } },
    });
    if (!profile) {
      throw new NotFoundException('این QR معتبر نیست یا منقضی شده است.');
    }
    return profile;
  }

  /** Public clinic landing data (shown after scanning the QR). */
  async publicClinic(token: string) {
    const profile = await this.clinicProfileByToken(token);
    return {
      clinic: {
        name: profile.displayName || profile.workspace.name,
        address: profile.address,
        phone: profile.phone,
      },
    };
  }

  /**
   * A patient enters their mobile number to see their visits in this clinic.
   * The mobile is the link between the patient and their record; since a
   * family may share one number, every matching record is returned.
   */
  async publicLookup(token: string, dto: PublicClinicLookupDto) {
    const profile = await this.clinicProfileByToken(token);
    const phone = this.normalizePhone(dto.phone);
    if (!/^09\d{9}$/.test(phone)) {
      throw new BadRequestException('شماره موبایل معتبر نیست');
    }
    const patients = await this.prisma.clinicPatient.findMany({
      where: { workspaceId: profile.workspaceId, phone },
      include: {
        appointments: { orderBy: { scheduledAt: 'desc' }, take: 100 },
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!patients.length) {
      throw new NotFoundException(
        'بیماری با این شماره موبایل در این کلینیک ثبت نشده است.',
      );
    }
    const now = Date.now();
    const records = patients.map((patient) => {
      const upcoming = patient.appointments
        .filter(
          (item) =>
            item.status === 'SCHEDULED' &&
            new Date(item.scheduledAt).getTime() >= now,
        )
        .sort(
          (a, b) =>
            new Date(a.scheduledAt).getTime() -
            new Date(b.scheduledAt).getTime(),
        )
        .map((item) => this.publicAppointment(item));
      const history = patient.appointments
        .filter(
          (item) =>
            item.status !== 'SCHEDULED' ||
            new Date(item.scheduledAt).getTime() < now,
        )
        .slice(0, 20)
        .map((item) => this.publicAppointment(item));
      return {
        patient: {
          fullName: patient.fullName,
          fileNumber: patient.fileNumber,
        },
        next: upcoming[0] ?? null,
        upcoming: upcoming.slice(0, 5),
        history,
      };
    });
    return {
      clinic: {
        name: profile.displayName || profile.workspace.name,
        address: profile.address,
        phone: profile.phone,
      },
      patients: records,
    };
  }

  /**
   * The signed-in user's own clinic visits: every clinic where a patient
   * record carries the user's mobile number. This is what makes the «کلینیک»
   * section appear in the customer panel the moment a clinic saves the phone.
   */
  async myVisits(userId: string) {
    await this.settings.assertFeatureEnabled('featureMyClinicVisits');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phone: true },
    });
    const phone = user?.phone ? this.normalizePhone(user.phone) : '';
    if (!/^09\d{9}$/.test(phone)) {
      return { items: [] };
    }
    const patients = await this.prisma.clinicPatient.findMany({
      where: { phone },
      include: {
        workspace: { select: { id: true, name: true } },
        appointments: { orderBy: { scheduledAt: 'desc' }, take: 100 },
      },
    });
    const now = Date.now();
    const items = patients.map((patient) => {
      const upcoming = patient.appointments
        .filter(
          (item) =>
            item.status === 'SCHEDULED' &&
            new Date(item.scheduledAt).getTime() >= now,
        )
        .sort(
          (a, b) =>
            new Date(a.scheduledAt).getTime() -
            new Date(b.scheduledAt).getTime(),
        )
        .map((item) => this.publicAppointment(item));
      const history = patient.appointments
        .filter(
          (item) =>
            item.status !== 'SCHEDULED' ||
            new Date(item.scheduledAt).getTime() < now,
        )
        .slice(0, 20)
        .map((item) => this.publicAppointment(item));
      return {
        clinic: { id: patient.workspace.id, name: patient.workspace.name },
        patient: {
          fullName: patient.fullName,
          fileNumber: patient.fileNumber,
        },
        next: upcoming[0] ?? null,
        upcoming: upcoming.slice(0, 5),
        history,
      };
    });
    items.sort((a, b) => {
      const at = a.next ? new Date(a.next.scheduledAt).getTime() : Infinity;
      const bt = b.next ? new Date(b.next.scheduledAt).getTime() : Infinity;
      return at - bt;
    });
    return { items };
  }

  // -------------------------------------------------------------------------
  //  Public patient page (token based)
  // -------------------------------------------------------------------------

  private async patientByToken(token: string) {
    await this.settings.assertFeatureEnabled('featureClinicAppointments');
    const patient = await this.prisma.clinicPatient.findUnique({
      where: { accessToken: token },
      include: {
        workspace: { select: { name: true, publicSlug: true } },
        appointments: { orderBy: { scheduledAt: 'desc' }, take: 100 },
      },
    });
    if (!patient) throw new NotFoundException('این لینک معتبر نیست یا منقضی شده است');
    return patient;
  }

  private nextAppointment<T extends { status: string; scheduledAt: Date }>(
    appointments: T[],
  ): T | undefined {
    const now = Date.now();
    return appointments
      .filter(
        (item) =>
          item.status === 'SCHEDULED' &&
          new Date(item.scheduledAt).getTime() >= now,
      )
      .sort(
        (a, b) =>
          new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
      )[0];
  }

  async patientPanel(token: string) {
    const patient = await this.patientByToken(token);
    const now = Date.now();
    const upcoming = patient.appointments
      .filter(
        (item) =>
          item.status === 'SCHEDULED' &&
          new Date(item.scheduledAt).getTime() >= now,
      )
      .sort(
        (a, b) =>
          new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
      );
    const history = patient.appointments
      .filter(
        (item) =>
          item.status !== 'SCHEDULED' ||
          new Date(item.scheduledAt).getTime() < now,
      )
      .slice(0, 20);
    return {
      clinic: patient.workspace.name,
      patient: {
        id: patient.id,
        fullName: patient.fullName,
        fileNumber: patient.fileNumber,
        phone: patient.phone,
      },
      next: upcoming[0] ? this.publicAppointment(upcoming[0]) : null,
      upcoming: upcoming.slice(0, 5).map((item) => this.publicAppointment(item)),
      history: history.map((item) => this.publicAppointment(item)),
    };
  }

  async confirmVisit(token: string, dto: ConfirmClinicVisitDto) {
    const patient = await this.patientByToken(token);
    const target = dto.appointmentId
      ? patient.appointments.find((item) => item.id === dto.appointmentId)
      : this.nextAppointment(patient.appointments);
    if (!target) throw new NotFoundException('نوبت فعالی برای تأیید پیدا نشد');
    const updated = await this.prisma.clinicAppointment.update({
      where: { id: target.id },
      data: {
        patientConfirmedAt: new Date(),
        ...(dto.note !== undefined
          ? { patientNote: dto.note.trim() || null }
          : {}),
      },
      select: { id: true, patientConfirmedAt: true, scheduledAt: true },
    });
    return updated;
  }

  async addPatientNote(token: string, dto: PatientClinicNoteDto) {
    const patient = await this.patientByToken(token);
    const target = dto.appointmentId
      ? patient.appointments.find((item) => item.id === dto.appointmentId)
      : this.nextAppointment(patient.appointments);
    if (!target) throw new NotFoundException('نوبت فعالی برای ثبت یادداشت پیدا نشد');
    return this.prisma.clinicAppointment.update({
      where: { id: target.id },
      data: { patientNote: dto.note.trim() },
      select: { id: true, patientNote: true, scheduledAt: true },
    });
  }
}
