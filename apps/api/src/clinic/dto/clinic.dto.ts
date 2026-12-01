import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const CLINIC_PATIENT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

export const CLINIC_APPOINTMENT_STATUSES = [
  'SCHEDULED',
  'ATTENDED',
  'NO_SHOW',
  'CANCELLED',
] as const;

export const CLINIC_ATTENDANCE_STATUSES = [
  'ATTENDED',
  'NO_SHOW',
  'CANCELLED',
] as const;

export class CreateClinicPatientDto {
  @ApiProperty({ example: 'مریم احمدی', maxLength: 120 })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName!: string;

  @ApiPropertyOptional({ example: '09121234567', maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional({ description: 'کد ملی', maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  nationalId?: string;

  @ApiPropertyOptional({ example: '1990-05-12' })
  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @ApiPropertyOptional({ description: 'شماره پرونده', maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  fileNumber?: string;

  @ApiPropertyOptional({ description: 'یادداشت داخلی', maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateClinicPatientDto extends PartialType(CreateClinicPatientDto) {
  @ApiPropertyOptional({ enum: CLINIC_PATIENT_STATUSES })
  @IsOptional()
  @IsIn(CLINIC_PATIENT_STATUSES)
  status?: (typeof CLINIC_PATIENT_STATUSES)[number];
}

export class CreateClinicAppointmentDto {
  @ApiProperty()
  @IsString()
  patientId!: string;

  @ApiProperty({ example: '2026-12-10T09:30:00.000Z' })
  @IsDateString()
  scheduledAt!: string;

  @ApiPropertyOptional({ default: 20, minimum: 5, maximum: 480 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(480)
  durationMin?: number;

  @ApiPropertyOptional({ example: 'ویزیت', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  visitType?: string;

  @ApiPropertyOptional({ example: 'دکتر رضایی', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  doctorName?: string;

  @ApiPropertyOptional({ example: 'طبقه‌ی دوم، اتاق ۳', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  location?: string;

  @ApiPropertyOptional({
    description: 'موارد مورد نیاز مراجعه (ناشتا بودن، مدارک، …)',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  requiredItems?: string;

  @ApiPropertyOptional({ description: 'یادداشت منشی/پزشک', maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  secretaryNote?: string;
}

export class UpdateClinicAppointmentDto extends PartialType(
  CreateClinicAppointmentDto,
) {
  @ApiPropertyOptional({ enum: CLINIC_APPOINTMENT_STATUSES })
  @IsOptional()
  @IsIn(CLINIC_APPOINTMENT_STATUSES)
  status?: (typeof CLINIC_APPOINTMENT_STATUSES)[number];
}

export class RecordClinicAttendanceDto {
  @ApiProperty({ enum: CLINIC_ATTENDANCE_STATUSES })
  @IsIn(CLINIC_ATTENDANCE_STATUSES)
  status!: (typeof CLINIC_ATTENDANCE_STATUSES)[number];

  @ApiPropertyOptional({ description: 'زمان مراجعه (پیش‌فرض: اکنون)' })
  @IsOptional()
  @IsDateString()
  attendedAt?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class ConfirmClinicVisitDto {
  @ApiPropertyOptional({ description: 'شناسه‌ی نوبت؛ خالی = نزدیک‌ترین نوبت' })
  @IsOptional()
  @IsString()
  appointmentId?: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class PatientClinicNoteDto {
  @ApiPropertyOptional({ description: 'شناسه‌ی نوبت؛ خالی = نزدیک‌ترین نوبت' })
  @IsOptional()
  @IsString()
  appointmentId?: string;

  @ApiProperty({ maxLength: 1000 })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  note!: string;
}

export class InquireClinicPatientDto {
  @ApiProperty({ example: '0012345678', description: 'کد ملی ۱۰ رقمی' })
  @IsString()
  @Matches(/^\d{10}$/, { message: 'کد ملی باید دقیقاً ۱۰ رقم باشد' })
  nationalId!: string;

  @ApiProperty({
    example: '1370/01/01',
    description: 'تاریخ تولد شمسی به شکل YYYY/MM/DD',
  })
  @IsString()
  @Matches(/^\d{4}\/\d{1,2}\/\d{1,2}$/, {
    message: 'تاریخ تولد باید شمسی و به شکل YYYY/MM/DD باشد',
  })
  birthDate!: string;
}

export class PublicClinicLookupDto {
  @ApiProperty({
    example: '09121234567',
    description: 'شماره موبایل بیمار (شناسه‌ی ارتباط پرونده با بیمار)',
  })
  @IsString()
  @Matches(/^[0-9+\- ]{10,15}$/, { message: 'شماره موبایل معتبر نیست' })
  phone!: string;
}
