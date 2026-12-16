import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { PermissionsGuard, extractUserRoles } from '../../common/permissions.guard';
import { RequirePermissions } from '../../common/require-permissions.decorator';
import { CurrentUser } from '../../common/current-user.decorator';
import { ReportsService } from './reports.service';
import { ReportCenterService } from './report-center.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ReportsController {
  constructor(private svc: ReportsService, private center: ReportCenterService) {}

  @Get('overview')
  @RequirePermissions('project.read')
  getOverview(
    @CurrentUser() user: Record<string, unknown>,
    @Query('dateFrom')     dateFrom?: string,
    @Query('dateTo')       dateTo?: string,
    @Query('departmentId') departmentId?: string,
    @Query('workspaceId')  workspaceId?: string,
  ) {
    const roles  = extractUserRoles(user);
    const deptId = (user.departmentId as string | null) ?? null;
    return this.svc.getOverview(user.id as string, roles, deptId, {
      dateFrom:     dateFrom     ?? null,
      dateTo:       dateTo       ?? null,
      departmentId: departmentId ?? null,
      workspaceId:  workspaceId  ?? null,
    });
  }

  // ── Report Center (Unit 76) — read-only, same permission + role scoping as /overview ──

  private actor(user: Record<string, unknown>) {
    return { id: user.id as string, roles: extractUserRoles(user), deptId: (user.departmentId as string | null) ?? null };
  }

  @Get('options')
  @RequirePermissions('project.read')
  options(@CurrentUser() user: Record<string, unknown>) {
    return this.center.options(this.actor(user));
  }

  @Get('compliance')
  @RequirePermissions('project.read')
  compliance(@CurrentUser() user: Record<string, unknown>, @Query('from') from?: string, @Query('to') to?: string,
    @Query('departmentId') departmentId?: string, @Query('workspaceId') workspaceId?: string) {
    return this.center.compliance(this.actor(user), { from, to, departmentId, workspaceId });
  }

  @Get('file-expiry')
  @RequirePermissions('project.read')
  fileExpiry(@CurrentUser() user: Record<string, unknown>, @Query('from') from?: string, @Query('to') to?: string,
    @Query('departmentId') departmentId?: string, @Query('workspaceId') workspaceId?: string) {
    return this.center.fileExpiry(this.actor(user), { from, to, departmentId, workspaceId });
  }

  @Get('task-performance')
  @RequirePermissions('project.read')
  taskPerformance(@CurrentUser() user: Record<string, unknown>, @Query('from') from?: string, @Query('to') to?: string,
    @Query('departmentId') departmentId?: string, @Query('workspaceId') workspaceId?: string) {
    return this.center.taskPerformance(this.actor(user), { from, to, departmentId, workspaceId });
  }

  @Get('documents')
  @RequirePermissions('project.read')
  documents(@CurrentUser() user: Record<string, unknown>, @Query('from') from?: string, @Query('to') to?: string,
    @Query('departmentId') departmentId?: string, @Query('workspaceId') workspaceId?: string) {
    return this.center.documents(this.actor(user), { from, to, departmentId, workspaceId });
  }

  @Get('issues')
  @RequirePermissions('project.read')
  issues(@CurrentUser() user: Record<string, unknown>, @Query('from') from?: string, @Query('to') to?: string,
    @Query('departmentId') departmentId?: string, @Query('workspaceId') workspaceId?: string) {
    return this.center.issues(this.actor(user), { from, to, departmentId, workspaceId });
  }

  @Get('audit-activity')
  @RequirePermissions('project.read')
  auditActivity(@CurrentUser() user: Record<string, unknown>, @Query('from') from?: string, @Query('to') to?: string,
    @Query('departmentId') departmentId?: string, @Query('workspaceId') workspaceId?: string,
    @Query('cursor') cursor?: string, @Query('take') take?: string, @Query('entityType') entityType?: string,
    @Query('q') q?: string, @Query('order') order?: string) {
    return this.center.auditActivity(this.actor(user), { from, to, departmentId, workspaceId, cursor, take, entityType, q, order });
  }
}
