import { Body, Controller, Get, Patch, Put, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { ForcedPasswordResetGuard } from '../../common/forced-password-reset.guard';
import { CurrentUser } from '../../common/current-user.decorator';
import { extractUserRoles } from '../../common/permissions.guard';
import { NotificationsService, type InboxQuery } from './notifications.service';

// Every route acts on the authenticated user's own inbox / preferences only.
@Controller('notifications')
@UseGuards(JwtAuthGuard, ForcedPasswordResetGuard)
export class NotificationsController {
  constructor(private svc: NotificationsService) {}

  // Legacy response unchanged (latest 100). ?paged=1 → { items, hasMore, nextCursor, counts,
  // workspaces, hasGeneral } with tab / workspaceId / q / order / cursor / take filters.
  @Get()
  findAll(
    @CurrentUser() user: Record<string, unknown>,
    @Query('unread') unread?: string,
    @Query('category') category?: string,
    @Query() query?: InboxQuery & { paged?: string },
  ) {
    if (query?.paged === '1') {
      const dept = user.department as { id: string } | null | undefined;
      return this.svc.findPage({
        id: user.id as string,
        roles: extractUserRoles(user),
        deptId: dept?.id ?? (user.departmentId as string | null | undefined) ?? null,
        visibilityMode: (user.workspaceVisibilityMode as string | undefined) ?? 'SELECTED',
      }, query);
    }
    return this.svc.findForUser(user.id as string, {
      unreadOnly: unread === 'true',
      category:   category || undefined,
    });
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: Record<string, unknown>) {
    return this.svc.getUnreadCount(user.id as string).then((count) => ({ count }));
  }

  @Get('preferences')
  getPreferences(@CurrentUser() user: Record<string, unknown>) {
    return this.svc.getPreferences(user.id as string);
  }

  @Put('preferences')
  savePreferences(@CurrentUser() user: Record<string, unknown>, @Body() body: unknown) {
    return this.svc.savePreferences(user.id as string, body);
  }

  @Patch(':id/read')
  markRead(@Param('id') id: string, @CurrentUser() user: Record<string, unknown>) {
    return this.svc.markRead(id, user.id as string).then(() => ({ ok: true }));
  }

  @Patch(':id/unread')
  markUnread(@Param('id') id: string, @CurrentUser() user: Record<string, unknown>) {
    return this.svc.markUnread(id, user.id as string).then(() => ({ ok: true }));
  }

  @Patch('read-all')
  markAllRead(@CurrentUser() user: Record<string, unknown>) {
    return this.svc.markAllRead(user.id as string).then(() => ({ ok: true }));
  }
}
