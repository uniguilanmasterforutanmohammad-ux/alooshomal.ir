import { Module } from '@nestjs/common';

import { BusinessModulesModule } from '../business-modules/business-modules.module';
import { SettingsModule } from '../settings/settings.module';
import { ClinicAppointmentsController } from './clinic-appointments.controller';
import { ClinicPatientsController } from './clinic-patients.controller';
import { ClinicService } from './clinic.service';
import { PublicClinicController } from './public-clinic.controller';

@Module({
  imports: [BusinessModulesModule, SettingsModule],
  controllers: [
    ClinicPatientsController,
    ClinicAppointmentsController,
    PublicClinicController,
  ],
  providers: [ClinicService],
  exports: [ClinicService],
})
export class ClinicModule {}
