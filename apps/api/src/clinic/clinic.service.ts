import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';

import { BusinessModulesService } from '../business-modules/business-modules.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import {
  ConfirmClinicVisitDto,
  CreateClinicAppointmentDto,
  CreateClinicPatientDto,
  PatientClinicNoteDto,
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
  ) {}

  private workspaceId(userId: string): Promise<string> {
    return this.modules.getWorkspaceId(userId);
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
        phone: dto.phone?.trim() || null,
        nationalId: dto.nationalId?.trim() || null,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
        fileNumber: dto.fileNumber?.trim() || null,
        notes: dto.notes?.trim() || null,
      },
    });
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
        ...(dto.phone !== undefined ? { phone: dto.phone.trim() || null } : {}),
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
      next: upcoming[0] ?? null,
      upcoming: upcoming.slice(0, 5),
      history,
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
