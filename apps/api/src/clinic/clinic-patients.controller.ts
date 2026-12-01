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
  CreateClinicPatientDto,
  InquireClinicPatientDto,
  UpdateClinicPatientDto,
} from './dto/clinic.dto';

@ApiTags('clinic')
@ApiBearerAuth()
@UseGuards(BusinessModuleGuard)
@RequireModule('clinicPatients')
@Controller('clinic-patients')
export class ClinicPatientsController {
  constructor(private readonly clinic: ClinicService) {}

  @Get()
  @ApiOperation({ summary: 'فهرست بیماران مطب (جستجو با q و فیلتر وضعیت)' })
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    return this.clinic.listPatients(user.id, { status, q });
  }

  @Post()
  @ApiOperation({ summary: 'ثبت پرونده‌ی بیمار جدید' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateClinicPatientDto) {
    return this.clinic.createPatient(user.id, dto);
  }

  @Post('inquire')
  @ApiOperation({
    summary:
      'استعلام هویت بیمار با کد ملی و تاریخ تولد (کسر هزینه از کیف پول) و ثبت پرونده',
  })
  inquire(
    @CurrentUser() user: AuthUser,
    @Body() dto: InquireClinicPatientDto,
  ) {
    return this.clinic.inquireAndCreatePatient(user.id, dto);
  }

  @Post(':id/access-token')
  @ApiOperation({ summary: 'ساخت/بازگرداندن لینک صفحه‌ی عمومی بیمار' })
  accessToken(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinic.ensurePatientToken(user.id, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'جزئیات بیمار همراه همه‌ی نوبت‌ها' })
  find(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinic.getPatient(user.id, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'ویرایش پرونده‌ی بیمار' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateClinicPatientDto,
  ) {
    return this.clinic.updatePatient(user.id, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'حذف بیمار و نوبت‌هایش' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clinic.removePatient(user.id, id);
  }
}
