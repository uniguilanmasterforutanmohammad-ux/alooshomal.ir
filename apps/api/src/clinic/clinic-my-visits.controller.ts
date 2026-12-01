import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { ClinicService } from './clinic.service';

@ApiTags('clinic')
@ApiBearerAuth()
@Controller('clinic-my-visits')
export class ClinicMyVisitsController {
  constructor(private readonly clinic: ClinicService) {}

  @Get()
  @ApiOperation({
    summary:
      'نوبت‌های کلینیکِ خودِ کاربر: پرونده‌هایی که شماره موبایل کاربر را دارند',
  })
  mine(@CurrentUser() user: AuthUser) {
    return this.clinic.myVisits(user.id);
  }
}
