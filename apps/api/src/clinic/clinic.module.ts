import { Module } from '@nestjs/common';

import { BusinessModulesModule } from '../business-modules/business-modules.module';
import { FinanceModule } from '../finance/finance.module';
import { SettingsModule } from '../settings/settings.module';
import { WalletModule } from '../wallet/wallet.module';
import { ZohalModule } from '../zohal/zohal.module';
import { ClinicAppointmentsController } from './clinic-appointments.controller';
import { ClinicMyVisitsController } from './clinic-my-visits.controller';
import { ClinicPatientsController } from './clinic-patients.controller';
import { ClinicProfileController } from './clinic-profile.controller';
import { ClinicService } from './clinic.service';
import { PublicClinicController } from './public-clinic.controller';

@Module({
  imports: [
    BusinessModulesModule,
    SettingsModule,
    ZohalModule,
    WalletModule,
    FinanceModule,
  ],
  controllers: [
    ClinicPatientsController,
    ClinicAppointmentsController,
    ClinicProfileController,
    ClinicMyVisitsController,
    PublicClinicController,
  ],
  providers: [ClinicService],
  exports: [ClinicService],
})
export class ClinicModule {}
