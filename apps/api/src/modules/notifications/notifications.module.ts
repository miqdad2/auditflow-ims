import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { WorkspacesModule } from '../workspaces/workspaces.module';

@Module({
  // WorkspacesModule: reuse its visibility rule so the inbox only names workspaces the reader can see.
  imports: [WorkspacesModule],
  providers: [NotificationsService],
  controllers: [NotificationsController],
  exports: [NotificationsService],
})
export class NotificationsModule {}
