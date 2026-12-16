import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportCenterService } from './report-center.service';

@Module({
  controllers: [ReportsController],
  providers:   [ReportsService, ReportCenterService],
})
export class ReportsModule {}
