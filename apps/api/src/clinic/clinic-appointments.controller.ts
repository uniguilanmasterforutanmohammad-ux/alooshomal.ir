import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { BusinessModuleGuard } from '../business-modules/business-module.guard';
import { RequireModule } from '../business-modules/require-module.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { ClinicService } from './clinic.service';
import {
  CreateClinicAppointmentDto,
  RecordClinicAttendanceDto,
  UpdateClinicAppointmentDto,
} from './dto/clinic.dto';

@ApiTags('clinic')
@ApiBearerAuth()
@UseGuards(BusinessModuleGuard)
@RequireModule('clinicAppointments')
@Controller('clinic-appointments')
export class ClinicAppointmentsController {
  constructor(private readonly clinic: ClinicService) {}

  @Get()
  @ApiOperation({ summary: 'فهرست نوبت‌ها (بازه، وضعیت، بیمار و جستجو)' })
  list(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
    @Query('patientId') patientId?: string,
    @Query('q') q?: string,
  ) {
    return this.clinic.listAppointments(user.id, {
      from,
      to,
      status,
      patientId,
      q,
    });
  }

  @Post()
  @ApiOperation({ summary: 'ثبت نوبت/تاریخ مراجعه‌ی بعدی برای بیمار' })
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateClinicAppointmentDto,
  ) {
    return this.clinic.createAppointment(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'ویرایش نوبت، تاریخ، موارد مورد نیاز و وضعیت' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateClinicAppointmentDto,
  ) {
    return this.clinic.updateAppointment(user.id, id, dto);
  }

  @Post(':id/attendance')
  @ApiOperation({ summary: 'ثبت حضور/عدم‌حضور بیمار در نوبت' })
  attendance(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RecordClinicAttendanceDto,
  ) {
    return this.clinic.recordAttendance(user.id, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'حذف نوبت' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinic.removeAppointment(user.id, id);
  }
}
