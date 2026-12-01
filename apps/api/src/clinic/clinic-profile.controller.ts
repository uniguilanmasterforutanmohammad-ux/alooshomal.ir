import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { BusinessModuleGuard } from '../business-modules/business-module.guard';
import { RequireModule } from '../business-modules/require-module.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { ClinicService } from './clinic.service';

@ApiTags('clinic')
@ApiBearerAuth()
@UseGuards(BusinessModuleGuard)
@RequireModule('clinicPatients')
@Controller('clinic-profile')
export class ClinicProfileController {
  constructor(private readonly clinic: ClinicService) {}

  @Get()
  @ApiOperation({
    summary: 'لینک و QR اختصاصی کلینیک برای صفحه‌ی عمومی بیماران',
  })
  profile(@CurrentUser() user: AuthUser) {
    return this.clinic.getClinicProfile(user.id);
  }
}
