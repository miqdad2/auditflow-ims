import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma.module';
import { DashboardService } from './dashboard.service';
import { DashboardController } from './dashboard.controller';
import { WorkspacesModule } from '../workspaces/workspaces.module';

@Module({
  // WorkspacesModule: validates the optional ?workspaceId scope with the existing access check.
  imports: [PrismaModule, WorkspacesModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
