import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { classifyFileExpiry } from '../tasks/file-expiry.util';

/**
 * Automatic expiry monitoring (Unit 81).
 *
 * Before this unit, expiry notifications were only produced when an elevated user called
 * POST /file-attachments/expiry-check by hand — nothing in the UI called it and there was no
 * scheduler, so in production nobody was ever notified. This service runs the scan on its own:
 * once shortly after start-up (catch-up, which also covers records that expired while the API
 * was down) and then on a fixed interval, with no user logged in.
 *
 * Reminder milestones: 30, 14, 7 and 1 day(s) before expiry, then EXPIRED. Only the milestone
 * the record is currently in is sent (a file first seen 5 days before expiry gets the 7-day
 * notice, not the 30- and 14-day ones as well). The file's own reminder setting is honoured:
 * a file configured "remind 7 days before" gets the 7-day, 1-day and expired reminders only;
 * 14 days → 14/7/1/expired; no setting (legacy rows) → the old notification window of 30 days.
 * Expired reminders are always sent.
 *
 * Persistent de-duplication without a schema change: every reminder carries a key in its
 * deep link — `reminder=<milestone>-<expiry yyyy-mm-dd>` — and a reminder is skipped when the
 * recipient already has a notification with that exact deep link, read or unread. Reading a
 * notification therefore never causes it to be sent again; changing the expiry date (or
 * renewing the file, which supersedes the old one) starts a fresh reminder series.
 */

export type ExpiryMilestone = 'D30' | 'D14' | 'D7' | 'D1' | 'EXPIRED';

/** Reminder milestones in days before expiry, widest first. */
export const EXPIRY_MILESTONE_DAYS = [30, 14, 7, 1] as const;

/** Roles that receive the system-wide critical (1-day and expired) alerts for every record. */
export const EXPIRY_OVERSIGHT_ROLES = ['SUPER_ADMIN', 'ISO_MANAGER'] as const;

/** Document statuses whose expiry still matters (drafts are not in force; archived/rejected are retired). */
export const MONITORED_DOCUMENT_STATUSES = [
  'APPROVED',
  'UNDER_REVIEW',
] as const;

const MANAGER_MEMBER_ROLES = ['OWNER', 'MANAGER'];

/** Notification window when a record has no reminder setting — the window the manual check always used. */
export const DEFAULT_NOTIFICATION_WINDOW_DAYS = 30;

const MILESTONE_DAYS: Record<Exclude<ExpiryMilestone, 'EXPIRED'>, number> = {
  D30: 30,
  D14: 14,
  D7: 7,
  D1: 1,
};

/**
 * The milestone a record is in now, or null when none applies. `windowDays` is the record's
 * reminder setting ("remind N days before"): milestones wider than it are not sent.
 */
export function milestoneFor(
  daysLeft: number | null,
  windowDays: number | null = DEFAULT_NOTIFICATION_WINDOW_DAYS,
): ExpiryMilestone | null {
  if (daysLeft === null) return null;
  if (daysLeft < 0) return 'EXPIRED';
  const m: ExpiryMilestone | null =
    daysLeft <= 1
      ? 'D1'
      : daysLeft <= 7
        ? 'D7'
        : daysLeft <= 14
          ? 'D14'
          : daysLeft <= 30
            ? 'D30'
            : null;
  if (!m) return null;
  const window = windowDays ?? DEFAULT_NOTIFICATION_WINDOW_DAYS;
  return MILESTONE_DAYS[m] <= window ? m : null;
}

/** Critical milestones bypass personal opt-out and also reach the oversight roles. */
export function isCriticalMilestone(m: ExpiryMilestone): boolean {
  return m === 'EXPIRED' || m === 'D1';
}

export function reminderKey(m: ExpiryMilestone, expiry: Date): string {
  return `${m}-${expiry.toISOString().slice(0, 10)}`;
}

function fmtDate(d: Date): string {
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kuwait',
  });
}

function whenText(daysLeft: number, expiry: Date): string {
  if (daysLeft < 0) {
    const ago = Math.abs(daysLeft);
    return `expired on ${fmtDate(expiry)}${ago > 0 ? ` (${ago} day${ago !== 1 ? 's' : ''} ago)` : ''}`;
  }
  if (daysLeft === 0) return `expires today (${fmtDate(expiry)})`;
  if (daysLeft === 1) return `expires tomorrow (${fmtDate(expiry)})`;
  return `expires in ${daysLeft} days (${fmtDate(expiry)})`;
}

/** Dry-run tally (no notification is written). Recipients are counted, never named. */
export interface ExpiryDryRunEstimate {
  wouldSend: number;
  byMilestone: Record<string, number>;
  byRecipientRole: Record<string, number>;
  byRecordType: Record<string, number>;
  distinctRecipients: number;
  maxForOneRecipient: number;
  note: string;
}

export interface ExpiryRunResult {
  trigger: string;
  dryRun?: boolean;
  estimate?: ExpiryDryRunEstimate;
  skipped?: 'ALREADY_RUNNING' | 'LOCKED_ELSEWHERE';
  scannedFiles: number;
  scannedDocuments: number;
  expiringSoon: number;
  expired: number;
  notificationsCreated: number;
  duplicatesSkipped: number;
  failures: number;
  durationMs: number;
}

interface Candidate {
  id: string;
  roles: string[];
  deptId: string | null;
  visibilityMode: string;
}

// Arbitrary constant for pg_try_advisory_xact_lock — keeps two API processes from scanning at once.
const ADVISORY_LOCK_KEY = 81_202_612;

@Injectable()
export class ExpiryMonitorService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly log = new Logger('ExpiryMonitor');
  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private lastResult: (ExpiryRunResult & { finishedAt: string }) | null = null;

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    @Optional() private workspaces?: WorkspacesService,
  ) {}

  // ── Scheduling ────────────────────────────────────────────────────────────

  /** Interval in minutes (EXPIRY_MONITOR_INTERVAL_MINUTES, default 60). 0 or "off" disables the scheduler. */
  static intervalMinutes(env: NodeJS.ProcessEnv = process.env): number {
    const raw = (env.EXPIRY_MONITOR_INTERVAL_MINUTES ?? '')
      .trim()
      .toLowerCase();
    if (raw === 'off' || raw === 'false') return 0;
    const n = raw === '' ? 60 : Number(raw);
    if (!Number.isFinite(n) || n < 0) return 60;
    return n === 0 ? 0 : Math.max(5, Math.floor(n));
  }

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    const minutes = ExpiryMonitorService.intervalMinutes();
    if (minutes === 0) {
      this.log.warn(
        'Automatic expiry monitoring is disabled (EXPIRY_MONITOR_INTERVAL_MINUTES=0).',
      );
      return;
    }
    const delay =
      Math.max(
        0,
        Number(process.env.EXPIRY_MONITOR_STARTUP_DELAY_SECONDS ?? 20),
      ) * 1000;
    this.startupTimer = setTimeout(() => void this.runSafely('startup'), delay);
    this.timer = setInterval(
      () => void this.runSafely('interval'),
      minutes * 60_000,
    );
    this.timer.unref?.();
    this.startupTimer.unref?.();
    this.log.log(
      `Automatic expiry monitoring every ${minutes} min (start-up catch-up in ${delay / 1000}s).`,
    );
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.startupTimer) clearTimeout(this.startupTimer);
  }

  getStatus() {
    return {
      intervalMinutes: ExpiryMonitorService.intervalMinutes(),
      running: this.running,
      lastRun: this.lastResult,
    };
  }

  /** Never throws — a failed scan is logged and retried at the next interval. */
  async runSafely(trigger: string): Promise<ExpiryRunResult | null> {
    try {
      return await this.runOnce(trigger);
    } catch (err) {
      this.log.error(
        `Expiry scan (${trigger}) failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /**
   * One full scan. Concurrency: an in-process flag plus a PostgreSQL transaction-scoped advisory
   * lock, so overlapping timers or a second API instance skip instead of double-sending.
   */
  /**
   * Read-only estimate of what a scan would send right now (same rules, same de-duplication),
   * without taking the scan lock or writing anything. Used by scripts/expiry-dry-run.
   */
  async dryRun(now: Date = new Date()): Promise<ExpiryRunResult> {
    const started = Date.now();
    const r = await this.scan('dry-run', now, true);
    r.durationMs = Date.now() - started;
    return r;
  }

  async runOnce(
    trigger: string,
    now: Date = new Date(),
  ): Promise<ExpiryRunResult> {
    const empty = (skipped?: ExpiryRunResult['skipped']): ExpiryRunResult => ({
      trigger,
      skipped,
      scannedFiles: 0,
      scannedDocuments: 0,
      expiringSoon: 0,
      expired: 0,
      notificationsCreated: 0,
      duplicatesSkipped: 0,
      failures: 0,
      durationMs: 0,
    });
    if (this.running) return empty('ALREADY_RUNNING');
    this.running = true;
    const started = Date.now();
    try {
      let result: ExpiryRunResult | null = null;
      const locked = await this.withAdvisoryLock(async () => {
        result = await this.scan(trigger, now);
      });
      if (!locked) return empty('LOCKED_ELSEWHERE');
      const r = result as unknown as ExpiryRunResult;
      r.durationMs = Date.now() - started;
      this.lastResult = { ...r, finishedAt: new Date().toISOString() };
      this.log.log(
        `Expiry scan (${trigger}): ${r.scannedFiles} files, ${r.scannedDocuments} documents, ` +
          `${r.expiringSoon} expiring, ${r.expired} expired, ${r.notificationsCreated} sent, ` +
          `${r.duplicatesSkipped} already sent, ${r.failures} failures, ${r.durationMs} ms.`,
      );
      return r;
    } finally {
      this.running = false;
    }
  }

  private async withAdvisoryLock(fn: () => Promise<void>): Promise<boolean> {
    const client = this.prisma as unknown as {
      $transaction?: (
        cb: (tx: {
          $queryRawUnsafe: (q: string, ...v: unknown[]) => Promise<unknown>;
        }) => Promise<unknown>,
        o?: Record<string, number>,
      ) => Promise<unknown>;
    };
    if (typeof client.$transaction !== 'function') {
      await fn();
      return true;
    }
    let acquired = false;
    await client.$transaction(
      async (tx) => {
        const rows = (await tx.$queryRawUnsafe(
          'SELECT pg_try_advisory_xact_lock($1::bigint) AS ok',
          ADVISORY_LOCK_KEY,
        )) as Array<{ ok: boolean }>;
        acquired = !!rows?.[0]?.ok;
        if (acquired) await fn();
      },
      { maxWait: 10_000, timeout: 30 * 60_000 },
    );
    return acquired;
  }

  // ── Scan ──────────────────────────────────────────────────────────────────

  private async scan(
    trigger: string,
    now: Date,
    dryRun = false,
  ): Promise<ExpiryRunResult> {
    const result: ExpiryRunResult = {
      trigger,
      scannedFiles: 0,
      scannedDocuments: 0,
      expiringSoon: 0,
      expired: 0,
      notificationsCreated: 0,
      duplicatesSkipped: 0,
      failures: 0,
      durationMs: 0,
    };
    const tally = dryRun ? new DryRunTally() : null;
    const horizon = new Date(
      now.getTime() + (EXPIRY_MILESTONE_DAYS[0] + 1) * 86_400_000,
    );
    const users = new UserCache(this.prisma);
    const access = new Map<string, boolean>();
    const oversight = await users.withRoles([...EXPIRY_OVERSIGHT_ROLES]);

    const canSee = async (
      c: Candidate,
      workspaceId: string | null,
    ): Promise<boolean> => {
      if (!workspaceId || !this.workspaces) return true;
      const k = `${c.id}|${workspaceId}`;
      if (!access.has(k)) {
        try {
          await this.workspaces.assertWorkspaceAccess(
            workspaceId,
            c.id,
            c.roles,
            c.deptId,
            c.visibilityMode,
          );
          access.set(k, true);
        } catch {
          access.set(k, false);
        }
      }
      return access.get(k)!;
    };

    // ── Task-linked file attachments ──────────────────────────────────────
    const files = await this.prisma.fileAttachment.findMany({
      where: {
        entityType: 'TASK',
        isSuperseded: false,
        expiryDate: { not: null, lte: horizon },
      },
      select: {
        id: true,
        originalFileName: true,
        displayName: true,
        expiryDate: true,
        reminderDays: true,
        entityId: true,
        uploadedById: true,
      },
    });
    const taskIds = [...new Set(files.map((f) => f.entityId))];
    const tasks = taskIds.length
      ? await this.prisma.task.findMany({
          where: { id: { in: taskIds } },
          select: {
            id: true,
            title: true,
            status: true,
            approvalStatus: true,
            assigneeId: true,
            workspaceId: true,
            workspace: {
              select: {
                id: true,
                name: true,
                status: true,
                ownerId: true,
                members: {
                  where: { roleInWorkspace: { in: MANAGER_MEMBER_ROLES } },
                  select: { userId: true },
                },
              },
            },
          },
        })
      : [];
    const taskMap = new Map(tasks.map((t) => [t.id, t]));

    for (const f of files) {
      const task = taskMap.get(f.entityId);
      // Not applicable: orphaned, cancelled, unapproved requests, archived workspaces.
      if (
        !task ||
        task.status === 'CANCELLED' ||
        task.approvalStatus !== 'APPROVED' ||
        task.workspace?.status === 'ARCHIVED'
      )
        continue;
      result.scannedFiles++;
      const { daysLeft } = classifyFileExpiry(
        f.expiryDate,
        f.reminderDays,
        now,
      );
      const m = milestoneFor(daysLeft, f.reminderDays);
      if (!m || daysLeft === null) continue;
      if (m === 'EXPIRED') result.expired++;
      else result.expiringSoon++;

      const name = f.displayName ?? f.originalFileName;
      const critical = isCriticalMilestone(m);
      const ids = new Set<string>([f.uploadedById]);
      if (task.assigneeId) ids.add(task.assigneeId);
      if (task.workspace?.ownerId) ids.add(task.workspace.ownerId);
      for (const mem of task.workspace?.members ?? []) ids.add(mem.userId);
      if (critical) for (const u of oversight) ids.add(u.id);

      const key = reminderKey(m, f.expiryDate!);
      const baseLink = `/workspaces/${task.workspaceId}?task=${task.id}&fileId=${f.id}`;
      for (const id of ids) {
        const c = await users.get(id);
        if (!c || !(await canSee(c, task.workspaceId))) continue;
        await this.deliver(result, tally, c, m, 'TASK_FILE', {
          recipientId: c.id,
          category: m === 'EXPIRED' ? 'FILE_EXPIRED' : 'FILE_EXPIRING',
          severity: m === 'EXPIRED' || m === 'D1' ? 'ERROR' : 'WARNING',
          title: m === 'EXPIRED' ? 'File expired' : 'File expiring soon',
          message: `File "${name}" on task "${task.title}" ${whenText(daysLeft, f.expiryDate!)}.`,
          entityType: 'TASK',
          entityId: task.id,
          workspaceId: task.workspaceId,
          baseLink,
          deepLink: `${baseLink}&reminder=${key}`,
        });
      }
    }

    // ── Controlled documents ──────────────────────────────────────────────
    const docs = await this.prisma.document.findMany({
      where: {
        status: { in: [...MONITORED_DOCUMENT_STATUSES] },
        archivedAt: null,
        expiryDate: { not: null, lte: horizon },
      },
      select: {
        id: true,
        title: true,
        documentNumber: true,
        expiryDate: true,
        ownerId: true,
        workspaceId: true,
        workspace: {
          select: {
            status: true,
            ownerId: true,
            members: {
              where: { roleInWorkspace: { in: MANAGER_MEMBER_ROLES } },
              select: { userId: true },
            },
          },
        },
      },
    });
    for (const d of docs) {
      if (d.workspace?.status === 'ARCHIVED') continue;
      result.scannedDocuments++;
      const { daysLeft } = classifyFileExpiry(d.expiryDate, null, now);
      const m = milestoneFor(daysLeft);
      if (!m || daysLeft === null) continue;
      if (m === 'EXPIRED') result.expired++;
      else result.expiringSoon++;

      const critical = isCriticalMilestone(m);
      const ids = new Set<string>([d.ownerId]);
      if (d.workspace?.ownerId) ids.add(d.workspace.ownerId);
      for (const mem of d.workspace?.members ?? []) ids.add(mem.userId);
      if (critical) for (const u of oversight) ids.add(u.id);

      const label = d.documentNumber
        ? `${d.documentNumber} — ${d.title}`
        : d.title;
      const key = reminderKey(m, d.expiryDate!);
      const baseLink = `/documents/${d.id}`;
      for (const id of ids) {
        const c = await users.get(id);
        if (!c || !(await canSee(c, d.workspaceId))) continue;
        await this.deliver(result, tally, c, m, 'DOCUMENT', {
          recipientId: c.id,
          category: m === 'EXPIRED' ? 'FILE_EXPIRED' : 'FILE_EXPIRING',
          severity: m === 'EXPIRED' || m === 'D1' ? 'ERROR' : 'WARNING',
          title:
            m === 'EXPIRED' ? 'Document expired' : 'Document expiring soon',
          message: `Document "${label}" ${whenText(daysLeft, d.expiryDate!)}.`,
          entityType: 'DOCUMENT',
          entityId: d.id,
          workspaceId: d.workspaceId,
          baseLink,
          deepLink: `${baseLink}?reminder=${key}`,
        });
      }
    }

    if (tally) {
      result.dryRun = true;
      result.estimate = tally.summary();
    }
    return result;
  }

  private async deliver(
    result: ExpiryRunResult,
    tally: DryRunTally | null,
    who: Candidate,
    milestone: ExpiryMilestone,
    recordType: string,
    n: {
      recipientId: string;
      category: string;
      severity: 'WARNING' | 'ERROR';
      title: string;
      message: string;
      entityType: string;
      entityId: string;
      workspaceId: string | null;
      baseLink: string;
      deepLink: string;
    },
  ) {
    try {
      // Persistent: this milestone for this record and date was already sent (read or not).
      const sent = await this.prisma.notification.findFirst({
        where: {
          recipientId: n.recipientId,
          category: n.category,
          deepLink: n.deepLink,
        },
        select: { id: true },
      });
      // Unread notice from before automatic monitoring (manual check) for the same record.
      const legacy = sent
        ? null
        : await this.prisma.notification.findFirst({
            where: {
              recipientId: n.recipientId,
              category: n.category,
              entityId: n.entityId,
              readAt: null,
              deepLink: n.baseLink,
            },
            select: { id: true },
          });
      if (sent || legacy) {
        result.duplicatesSkipped++;
        return;
      }
      if (tally) {
        tally.add(who, milestone, recordType);
        return;
      }

      const created = await this.notifications.createAndReport({
        recipientId: n.recipientId,
        category: n.category,
        severity: n.severity,
        title: n.title,
        message: n.message,
        entityType: n.entityType,
        entityId: n.entityId,
        workspaceId: n.workspaceId ?? undefined,
        deepLink: n.deepLink,
        dedupByDeepLink: true,
      });
      if (created) result.notificationsCreated++;
    } catch (err) {
      result.failures++;
      this.log.error(
        `Expiry reminder failed for ${n.entityType} ${n.entityId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

class DryRunTally {
  private n = 0;
  private byMilestone: Record<string, number> = {};
  private byRole: Record<string, number> = {};
  private byType: Record<string, number> = {};
  private perRecipient = new Map<string, number>();

  add(who: Candidate, m: ExpiryMilestone, recordType: string) {
    this.n++;
    this.byMilestone[m] = (this.byMilestone[m] ?? 0) + 1;
    const role = [...who.roles].sort().join('+') || 'NO_ROLE';
    this.byRole[role] = (this.byRole[role] ?? 0) + 1;
    this.byType[recordType] = (this.byType[recordType] ?? 0) + 1;
    this.perRecipient.set(who.id, (this.perRecipient.get(who.id) ?? 0) + 1);
  }

  summary(): ExpiryDryRunEstimate {
    return {
      wouldSend: this.n,
      byMilestone: this.byMilestone,
      byRecipientRole: this.byRole,
      byRecordType: this.byType,
      distinctRecipients: this.perRecipient.size,
      maxForOneRecipient: Math.max(0, ...this.perRecipient.values()),
      note: 'Upper bound: optional (non-critical) reminders are later skipped for users who switched off expiry notifications.',
    };
  }
}

/** Loads each user once per scan; inactive users are never notified. */
class UserCache {
  private cache = new Map<string, Candidate | null>();
  constructor(private prisma: PrismaService) {}

  private static toCandidate(u: {
    id: string;
    departmentId: string | null;
    workspaceVisibilityMode: unknown;
    userRoles: Array<{ role: { name: string } }>;
  }): Candidate {
    return {
      id: u.id,
      roles: u.userRoles.map((r) => r.role.name),
      deptId: u.departmentId,
      visibilityMode: String(u.workspaceVisibilityMode ?? 'SELECTED'),
    };
  }

  private readonly select = {
    id: true,
    departmentId: true,
    workspaceVisibilityMode: true,
    userRoles: { select: { role: { select: { name: true } } } },
  } as const;

  async get(id: string): Promise<Candidate | null> {
    if (!this.cache.has(id)) {
      const u = await this.prisma.user.findFirst({
        where: { id, isActive: true },
        select: this.select,
      });
      this.cache.set(id, u ? UserCache.toCandidate(u) : null);
    }
    return this.cache.get(id)!;
  }

  async withRoles(roles: string[]): Promise<Candidate[]> {
    const list = await this.prisma.user.findMany({
      where: {
        isActive: true,
        userRoles: { some: { role: { name: { in: roles } } } },
      },
      select: this.select,
    });
    const out = list.map((u) => UserCache.toCandidate(u));
    for (const c of out) this.cache.set(c.id, c);
    return out;
  }
}
