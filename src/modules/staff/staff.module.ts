import { Module } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { ExportService } from './export.service';
import { GradingService } from './grading.service';
import { StaffApplicationsService } from './staff-applications.service';
import { StaffController } from './staff.controller';

@Module({
  controllers: [StaffController],
  providers: [
    StaffApplicationsService,
    GradingService,
    AccountsService,
    ExportService,
  ],
})
export class StaffModule {}
