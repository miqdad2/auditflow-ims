import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { ReportsService, type ReportFilters } from './reports.service';
import { classifyFileExpiry } from '../tasks/file-expiry.util';
import { endOfDayKuwait } from '../workspaces/workspace-status.helper';

/**
 * Report Center (Unit 76) — read-only, additive report endpoints.
 *
 * Scope: every query reuses ReportsService's existing role-tier access builders
 * (wsWhere / taskWhere / docWhere / ncrWhere), so a report never includes more than
 * the previous Reports page did for the same user. Department / workspace ids from the
 * URL only ever narrow that scope.
 *
 * Definitions:
 *  - "Current snapshot" = state at request time (generatedAt). It is not a historical
 *    reconstruction: no point-in-time snapshots are stored.
 *  - "Period activity" = recorded timestamps / audit events inside [from, to).
 */

const ELEVATED_ROLES = ['SUPER_ADMIN', 'IT_ADMIN', 'ISO_MANAGER', 'QHSE_USER', 'SUPER_USER'];
const ACTIVE_TASK = { notIn: ['COMPLETED', 'CANCELLED'] };
const OPEN_ISSUE_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_EVIDENCE', 'SUBMITTED', 'REJECTED', 'OVERDUE'];

export interface ReportQuery {
  from?: string;
  to?: string;
  departmentId?: string;
  workspaceId?: string;
}

interface Actor { id: string; roles: string[]; deptId: string | null }

@Injectable()
export class ReportCenterService {
  constructor(private prisma: PrismaService, private reports: ReportsService) {}

  // ── Shared scope ─────────────────────────────────────────────────────────────
  private period(q: ReportQuery) {
    const parse = (v: string | undefined, name: string) => {
      if (!v) return null;
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) throw new BadRequestException(`Invalid ${name} date`);
      return d;
    };
    const now = new Date();
    const from = parse(q.from, 'from') ?? new Date(now.getTime() - 30 * 86400000);
    const to = parse(q.to, 'to') ?? now;
    if (to <= from) throw new BadRequestException('The period end must be after its start');
    return { from, to };
  }

  private filters(q: ReportQuery): ReportFilters {
    const id = (v?: string) => (v && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null);
    if (q.departmentId && !id(q.departmentId) && q.departmentId !== 'none') throw new BadRequestException('Invalid department');
    if (q.workspaceId && !id(q.workspaceId)) throw new BadRequestException('Invalid workspace');
    return { dateFrom: q.from ?? null, dateTo: q.to ?? null, departmentId: q.departmentId === 'none' ? null : id(q.departmentId), workspaceId: id(q.workspaceId) };
  }

  /** Authorised, filtered workspaces (same rule as the previous Reports page). */
  private async workspaces(a: Actor, q: ReportQuery) {
    const tier = this.tier(a.roles);
    const where = this.reports.wsWhere(tier, a.id, a.deptId, this.filters(q));
    const extra = q.departmentId === 'none' ? { departmentId: null } : {};
    return this.prisma.workspace.findMany({
      where: { AND: [where, extra] },
      select: { id: true, name: true, status: true, departmentId: true, visibility: true, department: { select: { id: true, name: true } } },
      orderBy: { name: 'asc' },
    });
  }

  private tier(roles: string[]) {
    if (roles.some((r) => ELEVATED_ROLES.includes(r))) return 'ELEVATED' as const;
    if (roles.includes('DEPARTMENT_MANAGER')) return 'DEPT_MANAGER' as const;
    if (roles.includes('DEPARTMENT_USER')) return 'DEPT_USER' as const;
    return 'STAFF' as const;
  }

  /** Documents / issues: inside the scoped workspaces, plus organisation-wide records (no workspace) when unfiltered — as the previous Reports page did. */
  private wsOrGlobal(q: ReportQuery, wsIds: string[]) {
    return q.workspaceId || q.departmentId ? { workspaceId: { in: wsIds } } : { OR: [{ workspaceId: { in: wsIds } }, { workspaceId: null }] };
  }

  /** Task scope: role-tier task rule AND inside the authorised, filtered workspaces. */
  private taskScope(a: Actor, q: ReportQuery, wsIds: string[]) {
    const base = this.reports.taskWhere(this.tier(a.roles), a.id, a.deptId, this.filters(q));
    return { AND: [base, { workspaceId: { in: wsIds } }] };
  }

  // ── Filter options (for the Report Center filter panel) ─────────────────────────
  async options(a: Actor) {
    const ws = await this.workspaces(a, {});
    const deptIds = [...new Set(ws.map((w) => w.departmentId).filter(Boolean))] as string[];
    const isElevated = this.tier(a.roles) === 'ELEVATED';
    const departments = await this.prisma.department.findMany({
      where: isElevated ? { isActive: true } : { id: { in: deptIds } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return {
      departments,
      workspaces: ws.map((w) => ({ id: w.id, name: w.name, departmentId: w.departmentId })),
      hasUnlinkedWorkspaces: ws.some((w) => !w.departmentId),
    };
  }

  // ── ISO Compliance ────────────────────────────────────────────────────────────
  async compliance(a: Actor, q: ReportQuery) {
    const { from, to } = this.period(q);
    const f = this.filters(q);
    const overview = await this.reports.getOverview(a.id, a.roles, a.deptId, f);
    let wsRows = overview.workspaceStatus;
    if (q.departmentId === 'none') wsRows = wsRows.filter((w) => !w.departmentId);
    const wsIds = wsRows.map((w) => w.id);

    const isElevated = this.tier(a.roles) === 'ELEVATED';
    const departments = q.departmentId === 'none' ? [] : await this.prisma.department.findMany({
      where: isElevated
        ? { isActive: true, ...(f.departmentId ? { id: f.departmentId } : {}) }
        : { id: { in: [...new Set(wsRows.map((w) => w.departmentId).filter(Boolean))] as string[] } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    // Controlled documents (current): expired approved documents within scope.
    const docScope = { AND: [this.reports.docWhere(this.tier(a.roles), a.id, a.deptId, { ...f, departmentId: null }), this.wsOrGlobal(q, wsIds)] };
    const now = new Date();
    const [expiredDocs, underReviewDocs] = await Promise.all([
      this.prisma.document.count({ where: { AND: [docScope, { status: 'APPROVED', expiryDate: { lt: now } }] } }),
      this.prisma.document.count({ where: { AND: [docScope, { status: 'UNDER_REVIEW' }] } }),
    ]);

    // Period activity — recorded timestamps / audit events only.
    const taskIds = wsIds.length ? (await this.prisma.task.findMany({ where: this.taskScope(a, q, wsIds), select: { id: true } })).map((t) => t.id) : [];
    const docIds = (await this.prisma.document.findMany({ where: docScope, select: { id: true } })).map((d) => d.id);
    const ncrScope = { AND: [this.reports.ncrWhere(this.tier(a.roles), a.id, a.deptId, { ...f, departmentId: null }), this.wsOrGlobal(q, wsIds)] };
    const [completed, docsApproved, filesRenewed, issuesVerified, issuesClosed, issuesRaised] = await Promise.all([
      wsIds.length ? this.prisma.task.count({ where: { AND: [this.taskScope(a, q, wsIds), { parentTaskId: null, isReference: false, approvalStatus: 'APPROVED', status: 'COMPLETED', completedAt: { gte: from, lt: to } }] } }) : 0,
      docIds.length ? this.prisma.auditLog.count({ where: { entityType: 'DOCUMENT', action: 'APPROVED', entityId: { in: docIds }, createdAt: { gte: from, lt: to } } }) : 0,
      taskIds.length ? this.prisma.fileAttachment.count({ where: { entityType: 'TASK', entityId: { in: taskIds }, renewedFromId: { not: null }, createdAt: { gte: from, lt: to } } }) : 0,
      this.prisma.ncrCapa.count({ where: { AND: [ncrScope, { verifiedAt: { gte: from, lt: to } }] } }),
      this.prisma.ncrCapa.count({ where: { AND: [ncrScope, { closedAt: { gte: from, lt: to } }] } }),
      this.prisma.ncrCapa.count({ where: { AND: [ncrScope, { createdAt: { gte: from, lt: to } }] } }),
    ]);

    // Earliest expiry among currently expired files — to explain an empty period honestly.
    let expiredBeforePeriod: number | null = null;
    const expiredFiles = wsRows.reduce((s, w) => s + w.expiredFiles, 0);
    if (expiredFiles > 0 && taskIds.length) {
      expiredBeforePeriod = await this.prisma.fileAttachment.count({ where: { entityType: 'TASK', isSuperseded: false, entityId: { in: taskIds }, expiryDate: { lt: from } } });
    }

    return {
      generatedAt: overview.generatedAt,
      period: { from: from.toISOString(), to: to.toISOString() },
      workspaces: wsRows.map((w) => ({
        id: w.id, name: w.name, departmentId: w.departmentId, department: w.department,
        openTasks: w.openTasks, overdueTasks: w.overdueTasks, openIssues: w.openIssues, overdueIssues: w.overdueIssues,
        expiredFiles: w.expiredFiles, expiringFiles: w.expiringFiles, docsUnderReview: w.docsUnderReview,
        operationalStatus: w.operationalStatus, operationalStatusLabel: w.operationalStatusLabel,
      })),
      departments,
      documents: { expired: expiredDocs, underReview: underReviewDocs },
      periodActivity: { tasksCompleted: completed, documentsApproved: docsApproved, filesRenewed, issuesRaised, issuesVerified, issuesClosed, expiredFilesExpiredBeforePeriod: expiredBeforePeriod, expiredFilesNow: expiredFiles },
    };
  }

  // ── File Expiry (task attachments, one row per file) ───────────────────────────
  async fileExpiry(a: Actor, q: ReportQuery) {
    const { from, to } = this.period(q);
    const ws = await this.workspaces(a, q);
    const wsIds = ws.map((w) => w.id);
    const now = new Date();
    if (!wsIds.length) return { generatedAt: now.toISOString(), period: { from: from.toISOString(), to: to.toISOString() }, files: [], renewals: [] };

    // Root tasks only — the same population as the workspace file-expiry review.
    const tasks = await this.prisma.task.findMany({
      where: { AND: [this.taskScope(a, q, wsIds), { parentTaskId: null }] },
      select: { id: true, title: true, status: true, workspaceId: true, assignee: { select: { id: true, fullName: true } }, taskList: { select: { id: true, name: true } } },
    });
    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const wsMap = new Map(ws.map((w) => [w.id, w]));
    const taskIds = tasks.map((t) => t.id);
    if (!taskIds.length) return { generatedAt: now.toISOString(), period: { from: from.toISOString(), to: to.toISOString() }, files: [], renewals: [] };

    const [files, renewals] = await Promise.all([
      this.prisma.fileAttachment.findMany({
        where: { entityType: 'TASK', isSuperseded: false, entityId: { in: taskIds } },
        select: { id: true, originalFileName: true, displayName: true, mimeType: true, expiryDate: true, reminderDays: true, validityPeriod: true, entityId: true, createdAt: true, uploadedBy: { select: { fullName: true } } },
      }),
      this.prisma.fileAttachment.findMany({
        where: { entityType: 'TASK', entityId: { in: taskIds }, renewedFromId: { not: null }, createdAt: { gte: from, lt: to } },
        select: { id: true, originalFileName: true, displayName: true, expiryDate: true, entityId: true, createdAt: true, uploadedBy: { select: { fullName: true } }, renewedFrom: { select: { expiryDate: true, originalFileName: true, displayName: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const shape = (taskId: string) => {
      const t = taskMap.get(taskId);
      const w = t ? wsMap.get(t.workspaceId) : undefined;
      return {
        task: t ? { id: t.id, title: t.title, status: t.status, taskListId: t.taskList?.id ?? null, taskListName: t.taskList?.name ?? null } : null,
        workspace: w ? { id: w.id, name: w.name, departmentId: w.departmentId, department: w.department?.name ?? null } : null,
        responsible: t?.assignee ? { id: t.assignee.id, name: t.assignee.fullName } : null,
      };
    };

    return {
      generatedAt: now.toISOString(),
      period: { from: from.toISOString(), to: to.toISOString() },
      files: files.map((f) => {
        // Same classification as the workspace expiry review (server classifyFileExpiry).
        const c = classifyFileExpiry(f.expiryDate, f.reminderDays, now);
        // Files uploaded with validity "No Expiry" are reported separately, never as missing.
        const status = !f.expiryDate && f.validityPeriod === 'NONE' ? 'NO_EXPIRY' : c.status;
        return {
          id: f.id, name: f.displayName ?? f.originalFileName, originalFileName: f.originalFileName, mimeType: f.mimeType,
          expiryDate: f.expiryDate?.toISOString() ?? null, reminderDays: f.reminderDays, status, daysLeft: c.daysLeft,
          uploadedAt: f.createdAt.toISOString(), uploadedBy: f.uploadedBy?.fullName ?? null,
          ...shape(f.entityId),
        };
      }),
      renewals: renewals.map((r) => ({
        id: r.id, name: r.displayName ?? r.originalFileName,
        previousName: r.renewedFrom ? (r.renewedFrom.displayName ?? r.renewedFrom.originalFileName) : null,
        previousExpiry: r.renewedFrom?.expiryDate?.toISOString() ?? null, newExpiry: r.expiryDate?.toISOString() ?? null,
        renewedBy: r.uploadedBy?.fullName ?? null, renewedAt: r.createdAt.toISOString(),
        ...shape(r.entityId),
      })),
    };
  }

  // ── Task Performance ──────────────────────────────────────────────────────────
  async taskPerformance(a: Actor, q: ReportQuery) {
    const { from, to } = this.period(q);
    const ws = await this.workspaces(a, q);
    const wsIds = ws.map((w) => w.id);
    const now = new Date();
    const eod = endOfDayKuwait(now);
    const base = wsIds.length ? this.taskScope(a, q, wsIds) : null;
    const eligible = { parentTaskId: null, isReference: false, approvalStatus: 'APPROVED' };
    const tasks = base ? await this.prisma.task.findMany({
      where: { AND: [base, eligible, { OR: [{ status: ACTIVE_TASK }, { createdAt: { gte: from, lt: to } }, { completedAt: { gte: from, lt: to } }] }] },
      select: { id: true, workspaceId: true, status: true, createdAt: true, completedAt: true, dueDate: true },
    }) : [];
    const wsMap = new Map(ws.map((w) => [w.id, w]));
    type Agg = { created: number; completed: number; completedOnTime: number; completedWithDue: number; open: number; overdue: number; turnaroundDays: number[] };
    const blank = (): Agg => ({ created: 0, completed: 0, completedOnTime: 0, completedWithDue: 0, open: 0, overdue: 0, turnaroundDays: [] });
    const byWs = new Map<string, Agg>(ws.map((w) => [w.id, blank()]));
    const byDept = new Map<string, Agg>();
    const total = blank();
    for (const t of tasks) {
      const g = byWs.get(t.workspaceId); if (!g) continue;
      const dk = wsMap.get(t.workspaceId)?.departmentId ?? 'none';
      if (!byDept.has(dk)) byDept.set(dk, blank());
      for (const x of [g, byDept.get(dk)!, total]) {
        if (t.createdAt >= from && t.createdAt < to) x.created += 1;
        if (t.status === 'COMPLETED' && t.completedAt && t.completedAt >= from && t.completedAt < to) {
          x.completed += 1;
          x.turnaroundDays.push((t.completedAt.getTime() - t.createdAt.getTime()) / 86400000);
          if (t.dueDate) { x.completedWithDue += 1; if (t.completedAt <= endOfDayKuwait(t.dueDate)) x.completedOnTime += 1; }
        }
        if (!['COMPLETED', 'CANCELLED'].includes(t.status)) {
          x.open += 1;
          if (t.dueDate && t.dueDate < eod) x.overdue += 1;
        }
      }
    }
    const median = (arr: number[]) => { if (!arr.length) return null; const s = [...arr].sort((p, q2) => p - q2); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const out = (x: Agg) => ({ created: x.created, completed: x.completed, completedWithDue: x.completedWithDue, completedOnTime: x.completedOnTime, open: x.open, overdue: x.overdue, medianTurnaroundDays: median(x.turnaroundDays) });
    return {
      generatedAt: now.toISOString(), period: { from: from.toISOString(), to: to.toISOString() },
      totals: out(total),
      workspaces: ws.map((w) => ({ id: w.id, name: w.name, departmentId: w.departmentId, department: w.department?.name ?? null, ...out(byWs.get(w.id)!) })),
      departments: [...new Set(ws.map((w) => w.departmentId ?? 'none'))].map((dk) => ({
        id: dk === 'none' ? null : dk,
        name: dk === 'none' ? null : (ws.find((w) => w.departmentId === dk)?.department?.name ?? null),
        linkedWorkspaces: ws.filter((w) => (w.departmentId ?? 'none') === dk).length,
        ...out(byDept.get(dk) ?? blank()),
      })),
    };
  }

  // ── Controlled Documents ──────────────────────────────────────────────────────
  async documents(a: Actor, q: ReportQuery) {
    const { from, to } = this.period(q);
    const ws = await this.workspaces(a, q);
    const wsIds = ws.map((w) => w.id);
    const now = new Date();
    const in30 = new Date(now.getTime() + 30 * 86400000);
    const where = { AND: [this.reports.docWhere(this.tier(a.roles), a.id, a.deptId, { ...this.filters(q), departmentId: null }), this.wsOrGlobal(q, wsIds)] };
    const docs = wsIds.length || (!q.workspaceId && !q.departmentId) ? await this.prisma.document.findMany({
      where,
      select: { id: true, title: true, documentNumber: true, category: true, status: true, expiryDate: true, reviewDate: true, updatedAt: true, workspaceId: true, workspace: { select: { name: true } }, owner: { select: { fullName: true } }, versions: { select: { versionNumber: true }, orderBy: { versionNumber: 'desc' }, take: 1 } },
      orderBy: { title: 'asc' },
    }) : [];
    const ids = docs.map((d) => d.id);
    const [approved, revisions] = ids.length ? await Promise.all([
      this.prisma.auditLog.findMany({ where: { entityType: 'DOCUMENT', action: 'APPROVED', entityId: { in: ids }, createdAt: { gte: from, lt: to } }, select: { entityId: true, createdAt: true, actor: { select: { fullName: true } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.documentVersion.findMany({ where: { documentId: { in: ids }, versionNumber: { gt: 1 }, createdAt: { gte: from, lt: to } }, select: { documentId: true, versionNumber: true, createdAt: true, uploadedBy: { select: { fullName: true } } }, orderBy: { createdAt: 'desc' } }),
    ]) : [[], []];
    const title = new Map(docs.map((d) => [d.id, d.title]));
    return {
      generatedAt: now.toISOString(), period: { from: from.toISOString(), to: to.toISOString() },
      documents: docs.map((d) => ({
        id: d.id, title: d.title, documentNumber: d.documentNumber, category: d.category, status: d.status,
        version: d.versions[0]?.versionNumber ?? null, owner: d.owner?.fullName ?? null, workspace: d.workspace?.name ?? null,
        expiryDate: d.expiryDate?.toISOString() ?? null, reviewDate: d.reviewDate?.toISOString() ?? null, updatedAt: d.updatedAt.toISOString(),
        // Existing rule (dashboard / documents tab): only APPROVED documents are expired / expiring.
        expiryState: d.status === 'APPROVED' && d.expiryDate ? (d.expiryDate < now ? 'EXPIRED' : d.expiryDate <= in30 ? 'EXPIRING' : 'VALID') : null,
      })),
      approvedInPeriod: approved.map((x) => ({ documentId: x.entityId, title: title.get(x.entityId ?? '') ?? null, at: x.createdAt.toISOString(), by: x.actor?.fullName ?? null })),
      revisionsInPeriod: revisions.map((r) => ({ documentId: r.documentId, title: title.get(r.documentId) ?? null, version: r.versionNumber, at: r.createdAt.toISOString(), by: r.uploadedBy?.fullName ?? null })),
    };
  }

  // ── Issues & Corrective Actions ───────────────────────────────────────────────
  async issues(a: Actor, q: ReportQuery) {
    const { from, to } = this.period(q);
    const ws = await this.workspaces(a, q);
    const wsIds = ws.map((w) => w.id);
    const now = new Date();
    const eod = endOfDayKuwait(now);
    const where = { AND: [this.reports.ncrWhere(this.tier(a.roles), a.id, a.deptId, { ...this.filters(q), departmentId: null }), this.wsOrGlobal(q, wsIds)] };
    const rows = wsIds.length || (!q.workspaceId && !q.departmentId) ? await this.prisma.ncrCapa.findMany({
      where,
      select: { id: true, ncrNumber: true, title: true, status: true, severity: true, dueDate: true, createdAt: true, verifiedAt: true, closedAt: true, workspaceId: true, workspace: { select: { name: true } }, assignedTo: { select: { fullName: true } } },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    }) : [];
    const ids = rows.map((r) => r.id);
    const submitted = ids.length ? await this.prisma.auditLog.findMany({
      where: { entityType: 'NCR_CAPA', action: 'STATUS_CHANGED', entityId: { in: ids }, createdAt: { gte: from, lt: to } },
      select: { entityId: true, newValue: true },
    }) : [];
    const submittedIds = new Set(submitted.filter((s) => (s.newValue as Record<string, unknown> | null)?.status === 'SUBMITTED').map((s) => s.entityId));
    const inP = (d: Date | null) => !!d && d >= from && d < to;
    const closedInPeriod = rows.filter((r) => inP(r.closedAt));
    const closeDays = closedInPeriod.map((r) => (r.closedAt!.getTime() - r.createdAt.getTime()) / 86400000).sort((x, y) => x - y);
    const med = closeDays.length ? (closeDays.length % 2 ? closeDays[Math.floor(closeDays.length / 2)] : (closeDays[closeDays.length / 2 - 1] + closeDays[closeDays.length / 2]) / 2) : null;
    // Overdue = existing Action Center rule (due before end of today Kuwait, not VERIFIED/CLOSED/REJECTED) or stored OVERDUE.
    const isOverdue = (r: typeof rows[number]) => r.status === 'OVERDUE' || (!!r.dueDate && r.dueDate < eod && !['VERIFIED', 'CLOSED', 'REJECTED', 'CANCELLED'].includes(r.status));
    const byStatus: Record<string, number> = {};
    for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const wsMap = new Map(ws.map((w) => [w.id, w]));
    return {
      generatedAt: now.toISOString(), period: { from: from.toISOString(), to: to.toISOString() },
      current: { byStatus, open: rows.filter((r) => OPEN_ISSUE_STATUSES.includes(r.status)).length, overdue: rows.filter(isOverdue).length },
      periodActivity: { raised: rows.filter((r) => inP(r.createdAt)).length, submitted: submittedIds.size, verified: rows.filter((r) => inP(r.verifiedAt)).length, closed: closedInPeriod.length, medianDaysToClose: med },
      issues: rows.map((r) => ({
        id: r.id, ncrNumber: r.ncrNumber, title: r.title, status: r.status, severity: r.severity,
        workspaceId: r.workspaceId, workspace: r.workspace?.name ?? null, department: r.workspaceId ? (wsMap.get(r.workspaceId)?.department?.name ?? null) : null,
        owner: r.assignedTo?.fullName ?? null, dueDate: r.dueDate?.toISOString() ?? null, createdAt: r.createdAt.toISOString(),
        verifiedAt: r.verifiedAt?.toISOString() ?? null, closedAt: r.closedAt?.toISOString() ?? null, overdue: isOverdue(r),
      })),
    };
  }

  // ── Audit Activity (business activity across authorised workspaces) ────────────
  async auditActivity(a: Actor, q: ReportQuery & { cursor?: string; take?: string; entityType?: string; q?: string; order?: string }) {
    const { from, to } = this.period(q);
    const ws = await this.workspaces(a, q);
    const isElevated = this.tier(a.roles) === 'ELEVATED';
    const take = Math.min(Math.max(parseInt(q.take ?? '50', 10) || 50, 1), 100);
    const dir: 'asc' | 'desc' = q.order === 'asc' ? 'asc' : 'desc';
    const TYPES = ['PROJECT', 'TASK', 'PAGE', 'DOCUMENT', 'NCR_CAPA'];
    if (q.entityType && !TYPES.includes(q.entityType)) throw new BadRequestException('Invalid entity type filter');
    if (!ws.length) return { items: [], hasMore: false, nextCursor: null, period: { from: from.toISOString(), to: to.toISOString() } };

    // Per-workspace scope: full history for elevated roles and workspace MANAGER/OWNER, else
    // the same personally-relevant subset the workspace Activity tab shows.
    const memberships = isElevated ? [] : await this.prisma.workspaceMember.findMany({ where: { userId: a.id, workspaceId: { in: ws.map((w) => w.id) } }, select: { workspaceId: true, roleInWorkspace: true } });
    const roleOf = new Map(memberships.map((m) => [m.workspaceId, m.roleInWorkspace]));
    const ownerOf = new Map((await this.prisma.workspace.findMany({ where: { id: { in: ws.map((w) => w.id) } }, select: { id: true, ownerId: true } })).map((w) => [w.id, w.ownerId]));
    const full = (id: string) => isElevated || ['MANAGER', 'OWNER'].includes(roleOf.get(id) ?? '') || ownerOf.get(id) === a.id;
    const ids = ws.map((w) => w.id);
    const [tasks, pages, docs, ncrs] = await Promise.all([
      this.prisma.task.findMany({ where: { workspaceId: { in: ids } }, select: { id: true, title: true, workspaceId: true, assigneeId: true } }),
      this.prisma.page.findMany({ where: { workspaceId: { in: ids } }, select: { id: true, title: true, workspaceId: true } }),
      this.prisma.document.findMany({ where: { workspaceId: { in: ids } }, select: { id: true, title: true, workspaceId: true, documentNumber: true } }),
      this.prisma.ncrCapa.findMany({ where: { workspaceId: { in: ids } }, select: { id: true, title: true, workspaceId: true, ncrNumber: true } }),
    ]);
    const info = new Map<string, { title: string; ws: string; search: string }>();
    tasks.forEach((t) => info.set(t.id, { title: t.title, ws: t.workspaceId, search: t.title }));
    pages.forEach((p) => p.workspaceId && info.set(p.id, { title: p.title, ws: p.workspaceId, search: p.title }));
    docs.forEach((d) => d.workspaceId && info.set(d.id, { title: d.title, ws: d.workspaceId, search: `${d.title} ${d.documentNumber ?? ''}` }));
    ncrs.forEach((n) => n.workspaceId && info.set(n.id, { title: n.title, ws: n.workspaceId, search: `${n.title} ${n.ncrNumber ?? ''}` }));
    ws.forEach((w) => info.set(w.id, { title: w.name, ws: w.id, search: w.name }));
    const fullIds = ids.filter(full);
    const limIds = ids.filter((id) => !full(id));
    const sentinel = (arr: string[]) => (arr.length ? arr : ['__NONE__']);
    const idsOf = <T extends { id: string; workspaceId: string | null }>(rows: T[], set: string[]) => rows.filter((r) => r.workspaceId && set.includes(r.workspaceId)).map((r) => r.id);
    const scope: Array<Record<string, unknown>> = [];
    if (fullIds.length) {
      scope.push({ entityType: 'PROJECT', entityId: { in: fullIds } });
      scope.push({ entityType: 'TASK', entityId: { in: sentinel(idsOf(tasks, fullIds)) } });
      scope.push({ entityType: 'PAGE', entityId: { in: sentinel(idsOf(pages, fullIds)) } });
      scope.push({ entityType: 'DOCUMENT', entityId: { in: sentinel(idsOf(docs, fullIds)) } });
      scope.push({ entityType: 'NCR_CAPA', entityId: { in: sentinel(idsOf(ncrs, fullIds)) } });
    }
    if (limIds.length) {
      scope.push({ actorId: a.id, entityType: 'PROJECT', entityId: { in: limIds } });
      scope.push({ actorId: a.id, entityType: 'TASK', entityId: { in: sentinel(idsOf(tasks, limIds)) } });
      scope.push({ actorId: a.id, entityType: 'DOCUMENT', entityId: { in: sentinel(idsOf(docs, limIds)) } });
      scope.push({ actorId: a.id, entityType: 'NCR_CAPA', entityId: { in: sentinel(idsOf(ncrs, limIds)) } });
      scope.push({ entityType: 'TASK', entityId: { in: sentinel(tasks.filter((t) => limIds.includes(t.workspaceId) && t.assigneeId === a.id).map((t) => t.id)) } });
    }
    const and: Array<Record<string, unknown>> = [{ OR: scope }, { createdAt: { gte: from, lt: to } }];
    if (q.entityType) and.push({ entityType: q.entityType });
    const text = q.q?.trim().slice(0, 100);
    if (text) {
      const lc = text.toLowerCase();
      const matched = [...info.entries()].filter(([, v]) => v.search.toLowerCase().includes(lc)).map(([id]) => id);
      and.push({ OR: [{ actor: { fullName: { contains: text, mode: 'insensitive' } } }, ...(matched.length ? [{ entityId: { in: matched } }] : [])] });
    }
    if (q.cursor) {
      const [at, id] = q.cursor.split('|');
      const d = new Date(at);
      if (!id || Number.isNaN(d.getTime())) throw new BadRequestException('Invalid cursor');
      const cmp = dir === 'desc' ? 'lt' : 'gt';
      and.push({ OR: [{ createdAt: { [cmp]: d } }, { createdAt: d, id: { [cmp]: id } }] });
    }
    const logs = await this.prisma.auditLog.findMany({
      where: { AND: and },
      orderBy: [{ createdAt: dir }, { id: dir }],
      take: take + 1,
      select: { id: true, action: true, entityType: true, entityId: true, newValue: true, previousValue: true, createdAt: true, actor: { select: { id: true, fullName: true } } },
    });
    const hasMore = logs.length > take;
    const items = logs.slice(0, take).map((l) => {
      const i = l.entityId ? info.get(l.entityId) : undefined;
      const wsName = i ? (ws.find((w) => w.id === i.ws)?.name ?? null) : null;
      return { ...l, entityTitle: i?.title ?? null, workspaceId: i?.ws ?? null, workspaceName: wsName, createdAt: l.createdAt.toISOString() };
    });
    const tail = items[items.length - 1];
    return { items, hasMore, nextCursor: hasMore && tail ? `${tail.createdAt}|${tail.id}` : null, period: { from: from.toISOString(), to: to.toISOString() } };
  }
}
