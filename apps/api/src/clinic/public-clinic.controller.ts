import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { Public } from '../common/decorators/public.decorator';
import { ClinicService } from './clinic.service';
import {
  ConfirmClinicVisitDto,
  PatientClinicNoteDto,
} from './dto/clinic.dto';

@ApiTags('clinic')
@Controller('public/clinic')
export class PublicClinicController {
  constructor(private readonly clinic: ClinicService) {}

  @Public()
  @Get('patient/:token')
  @ApiOperation({
    summary: '(عمومی) صفحه‌ی بیمار: نوبت بعدی، موارد مورد نیاز و سابقه',
  })
  panel(@Param('token') token: string) {
    return this.clinic.patientPanel(token);
  }

  @Public()
  @Post('patient/:token/confirm')
  @ApiOperation({ summary: '(عمومی) تأیید حضور بیمار در نوبت بعدی' })
  confirm(
    @Param('token') token: string,
    @Body() dto: ConfirmClinicVisitDto,
  ) {
    return this.clinic.confirmVisit(token, dto);
  }

  @Public()
  @Post('patient/:token/notes')
  @ApiOperation({ summary: '(عمومی) ثبت یادداشت/سؤال بیمار برای منشی' })
  note(@Param('token') token: string, @Body() dto: PatientClinicNoteDto) {
    return this.clinic.addPatientNote(token, dto);
  }
}
