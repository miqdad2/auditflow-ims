import { Module } from '@nestjs/common';
import { ExpiryMonitorService } from './expiry-monitor.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';

@Module({
  imports: [NotificationsModule, WorkspacesModule],
  providers: [ExpiryMonitorService],
  exports: [ExpiryMonitorService],
})
export class ExpiryMonitorModule {}
