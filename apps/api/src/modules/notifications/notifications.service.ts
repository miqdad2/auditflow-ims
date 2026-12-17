import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { CRITICAL_SEVERITIES, INBOX_TABS, PREF_GROUPS, TAB_CATEGORIES, isCritical, prefGroupOf, type InboxTab, type PrefGroup } from './notification-groups';

/** Who is reading the inbox — used only to decide which workspace names may be shown. */
export interface InboxActor { id: string; roles: string[]; deptId: string | null; visibilityMode?: string }

export interface InboxQuery {
  tab?: string;          // all | unread | critical | tasks | documents | issues | expiry | requests
  workspaceId?: string;  // a workspace id, or 'none' for notifications without a workspace
  q?: string;
  order?: string;        // desc (default) | asc
  cursor?: string;       // "<createdAt ISO>|<id>" from the previous page
  take?: string;
}

// ─── Severity auto-assignment ─────────────────────────────────────────────────
// If the caller does not specify severity, it is inferred from category.
// Callers may override by passing severity explicitly.

const CATEGORY_SEVERITY: Record<string, 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL'> = {
  TASK_ASSIGNED:           'INFO',
  TASK_OVERDUE:            'ERROR',
  TASK_REJECTED:           'WARNING',
  TASK_WAITING_REVIEW:     'INFO',
  TASK_COMPLETED:          'INFO',
  TASK_CANCELLED:          'WARNING',
  TASK_REOPENED:           'INFO',
  TASK_DUE_SOON:              'WARNING',
  // Approval workflow (Unit 63.1)
  TASK_PENDING_APPROVAL:      'WARNING', // reviewers: new task awaiting decision
  TASK_APPROVAL_APPROVED:     'INFO',    // creator: task approved
  TASK_APPROVAL_RETURNED:     'WARNING', // creator: task returned for correction
  TASK_APPROVAL_REJECTED:     'WARNING', // creator: task rejected
  EVIDENCE_SUBMITTED:         'INFO',
  EVIDENCE_APPROVED:       'INFO',
  EVIDENCE_REJECTED:       'WARNING',
  DOCUMENT_APPROVED:       'INFO',
  DOCUMENT_REJECTED:       'WARNING',
  DOCUMENT_REVIEW_PENDING: 'INFO',
  NCR_ASSIGNED:            'WARNING',
  NCR_VERIFIED:            'INFO',
  NCR_REJECTED:            'ERROR',
  NCR_WAITING_VERIFICATION:'INFO',
  CHECKLIST_ASSIGNMENT:    'INFO',
  MEMBER_ADDED:            'INFO',
  MEMBER_ROLE_CHANGED:     'INFO',
  MEMBER_REMOVED:          'WARNING',
  MENTION:                 'INFO',
  REQUEST_UPDATE:          'WARNING',
  FILE_EXPIRING:           'WARNING',
  FILE_EXPIRED:            'ERROR',
  FILE_RENEWED:            'INFO',
  SYSTEM:                  'INFO',
};

// ─── DeepLink computation ─────────────────────────────────────────────────────
// Generates a safe client-side route from the entity context so the frontend
// does not need a secondary fetch to navigate to the related record.

function computeDeepLink(
  entityType?: string,
  entityId?: string,
  workspaceId?: string,
  extra?: Record<string, string>,
): string | null {
  if (!entityType || !entityId) return null;
  switch (entityType) {
    case 'TASK':
      return workspaceId
        ? `/workspaces/${workspaceId}?task=${entityId}${extra?.fileId ? `&fileId=${extra.fileId}` : ''}`
        : null;
    case 'DOCUMENT':
      return `/documents/${entityId}`;
    case 'NCR_CAPA':
      return workspaceId
        ? `/workspaces/${workspaceId}?ncr=${entityId}`
        : '/ncr-capa';
    case 'WORKSPACE':
      return `/workspaces/${entityId}`;
    default:
      return null;
  }
}

// ─── DTO ──────────────────────────────────────────────────────────────────────

export interface CreateNotificationDto {
  recipientId: string;
  category: string;
  severity?: 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  workspaceId?: string;
  deepLink?: string;
  deepLinkExtra?: Record<string, string>;  // extra URL params (e.g. fileId)
  /**
   * File expiry only. Notifications created before file-specific links (no fileId) named the
   * file in their message ("File \"<name>\" …"). When the caller knows the name identifies
   * exactly one current file on the task, it passes that prefix so an UNREAD legacy notification
   * about the same file still counts as the existing notification (no one-time duplicate).
   */
  legacyMessagePrefix?: string;
  /**
   * Persistent de-duplication (automatic expiry reminders): skip when the recipient already has a
   * notification in this category with exactly this deep link — read OR unread — so reading a
   * reminder never causes it to be created again. Replaces the unread-per-entity check.
   */
  dedupByDeepLink?: boolean;
}

// ─── Safe emit payload type ───────────────────────────────────────────────────
// Only these fields travel over the socket. Never expose storagePath or credentials.

export interface NotificationSocketPayload {
  id: string;
  category: string;
  severity: string;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  workspaceId: string | null;
  deepLink: string | null;
  createdAt: string;
  isRead: false;
}

@Injectable()
export class NotificationsService {
  constructor(
    private prisma: PrismaService,
    private realtime: RealtimeService,
    // Optional only so existing unit tests can construct the service with two arguments.
    @Optional() private workspaces?: WorkspacesService,
  ) {}

  async create(dto: CreateNotificationDto): Promise<void> {
    await this.createAndReport(dto);
  }

  /** Same as create(); resolves true when a notification row was stored (false: duplicate, opted out or failed). */
  async createAndReport(dto: CreateNotificationDto): Promise<boolean> {
    try {
      const severity = dto.severity ?? CATEGORY_SEVERITY[dto.category] ?? 'INFO';
      const deepLink =
        dto.deepLink ??
        computeDeepLink(dto.entityType, dto.entityId, dto.workspaceId, dto.deepLinkExtra);

      // Dedup: skip if same recipient+category+entityId already has an unread notification.
      // File-specific notifications (deepLinkExtra.fileId) dedup per file, so two expired
      // attachments on one task are two notifications, each opening its own file.
      if (dto.dedupByDeepLink && deepLink) {
        const sent = await this.prisma.notification.findFirst({
          where: { recipientId: dto.recipientId, category: dto.category, deepLink },
          select: { id: true },
        });
        if (sent) return false;
      } else if (dto.entityId) {
        const existing = await this.prisma.notification.findFirst({
          where: {
            recipientId: dto.recipientId,
            category: dto.category,
            entityId: dto.entityId,
            readAt: null,
            ...(dto.deepLinkExtra?.fileId ? { deepLink: deepLink ?? null } : {}),
          },
        });
        if (existing) return false;

        if (dto.deepLinkExtra?.fileId && dto.legacyMessagePrefix) {
          const legacy = await this.prisma.notification.findFirst({
            where: {
              recipientId: dto.recipientId,
              category: dto.category,
              entityId: dto.entityId,
              readAt: null,
              message: { startsWith: dto.legacyMessagePrefix },
              OR: [{ deepLink: null }, { NOT: { deepLink: { contains: 'fileId=' } } }],
            },
            select: { id: true },
          });
          if (legacy) return false;
        }
      }

      // Personal preferences: optional groups the recipient switched off are not delivered.
      // Critical notifications are always delivered. A failed lookup delivers (fail open).
      if (!isCritical(severity) && !(await this.deliveryAllowed(dto.recipientId, dto.category))) return false;

      const notification = await this.prisma.notification.create({
        data: {
          recipientId: dto.recipientId,
          category:    dto.category,
          severity,
          title:       dto.title,
          message:     dto.message,
          entityType:  dto.entityType ?? null,
          entityId:    dto.entityId ?? null,
          workspaceId: dto.workspaceId ?? null,
          deepLink:    deepLink ?? null,
        },
      });

      // Emit ONLY after successful DB persistence (Part 3 guarantee)
      const payload: NotificationSocketPayload = {
        id:          notification.id,
        category:    notification.category,
        severity:    notification.severity,
        title:       notification.title,
        message:     notification.message,
        entityType:  notification.entityType,
        entityId:    notification.entityId,
        workspaceId: notification.workspaceId,
        deepLink:    notification.deepLink,
        createdAt:   notification.createdAt.toISOString(),
        isRead:      false,
      };

      try {
        this.realtime.emitToUser(dto.recipientId, 'notification.created', payload as unknown as Record<string, unknown>);
      } catch (err) {
        // The row is stored; the client picks it up on its next count/list refresh.
        console.error('[Notifications] Realtime emit failed:', err);
      }
      return true;
    } catch (err) {
      console.error('[Notifications] Failed to create notification:', err);
      return false;
    }
  }

  async findForUser(userId: string, params?: { category?: string; unreadOnly?: boolean }) {
    return this.prisma.notification.findMany({
      where: {
        recipientId: userId,
        ...(params?.unreadOnly ? { readAt: null } : {}),
        ...(params?.category   ? { category: params.category } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true, category: true, severity: true, title: true, message: true,
        entityType: true, entityId: true, workspaceId: true, deepLink: true,
        readAt: true, createdAt: true,
      },
    });
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({
      where: { recipientId: userId, readAt: null },
    });
  }

  async markRead(id: string, userId: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { id, recipientId: userId },
      data:  { readAt: new Date() },
    });
    this.emitReadState(userId, { id, isRead: true });
  }

  async markAllRead(userId: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { recipientId: userId, readAt: null },
      data:  { readAt: new Date() },
    });
    this.emitReadState(userId, { all: true, isRead: true });
  }

  async markUnread(id: string, userId: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { id, recipientId: userId },
      data:  { readAt: null },
    });
    this.emitReadState(userId, { id, isRead: false });
  }

  /**
   * Tells the reader's other tabs/devices (their own user room only) that read state changed,
   * so the header badge and dropdown stay in step. Carries ids only — never notification content.
   */
  private emitReadState(userId: string, payload: { id?: string; all?: boolean; isRead: boolean }) {
    try {
      this.realtime.emitToUser(userId, 'notification.read_state', payload);
    } catch {
      // Realtime is best-effort; the badge also re-syncs by polling.
    }
  }

  // ── Personal preferences ──────────────────────────────────────────────────────

  private async deliveryAllowed(recipientId: string, category: string): Promise<boolean> {
    const group = prefGroupOf(category);
    if (!group) return true;
    try {
      const pref = await this.prisma.notificationPreference?.findUnique({ where: { userId: recipientId }, select: { disabledGroups: true } });
      return !pref?.disabledGroups.includes(group);
    } catch {
      return true;
    }
  }

  async getPreferences(userId: string) {
    const pref = await this.prisma.notificationPreference.findUnique({ where: { userId }, select: { disabledGroups: true, updatedAt: true } });
    const off = new Set(pref?.disabledGroups ?? []);
    return {
      groups: Object.fromEntries(PREF_GROUPS.map((g) => [g, !off.has(g)])) as Record<PrefGroup, boolean>,
      // Not user-configurable: no policy allows suppressing critical alerts.
      criticalAlwaysDelivered: true,
      updatedAt: pref?.updatedAt?.toISOString() ?? null,
    };
  }

  async savePreferences(userId: string, body: unknown) {
    const groups = (body as { groups?: unknown } | null)?.groups;
    if (!groups || typeof groups !== 'object' || Array.isArray(groups)) throw new BadRequestException('groups must be an object');
    const entries = Object.entries(groups as Record<string, unknown>);
    for (const [k, v] of entries) {
      if (!(PREF_GROUPS as readonly string[]).includes(k)) throw new BadRequestException(`Unknown preference: ${k}`);
      if (typeof v !== 'boolean') throw new BadRequestException(`${k} must be true or false`);
    }
    const current = await this.getPreferences(userId);
    const next = { ...current.groups, ...(groups as Record<string, boolean>) };
    const disabledGroups = PREF_GROUPS.filter((g) => next[g] === false);
    await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, disabledGroups },
      update: { disabledGroups },
    });
    return this.getPreferences(userId);
  }

  // ── Paged inbox (?paged=1) ────────────────────────────────────────────────────
  // Always scoped to the recipient. Filters apply server-side so search and paging cover the
  // whole inbox, not just a loaded page. Counts are inbox-wide.

  async findPage(actor: InboxActor, q: InboxQuery) {
    const take = Math.min(Math.max(parseInt(q.take ?? '30', 10) || 30, 1), 50);
    const dir: 'asc' | 'desc' = q.order === 'asc' ? 'asc' : 'desc';
    const tab = q.tab || 'all';
    const base = { recipientId: actor.id };
    const and: Array<Record<string, unknown>> = [base];

    if (tab === 'unread') and.push({ readAt: null });
    else if (tab === 'critical') and.push({ severity: { in: CRITICAL_SEVERITIES } });
    else if ((INBOX_TABS as readonly string[]).includes(tab)) and.push({ category: { in: TAB_CATEGORIES[tab as InboxTab] } });
    else if (tab !== 'all') throw new BadRequestException('Invalid tab');

    if (q.workspaceId) {
      if (q.workspaceId === 'none') and.push({ workspaceId: null });
      else if (/^[A-Za-z0-9_-]{1,64}$/.test(q.workspaceId)) and.push({ workspaceId: q.workspaceId });
      else throw new BadRequestException('Invalid workspace');
    }

    // Workspaces whose names this reader may see (current access, not access at send time).
    const visible = await this.visibleWorkspaces(actor, base);
    const text = q.q?.trim().slice(0, 100);
    if (text) {
      const lc = text.toLowerCase();
      const wsMatch = [...visible.entries()].filter(([, n]) => n.toLowerCase().includes(lc)).map(([id]) => id);
      and.push({ OR: [
        { title: { contains: text, mode: 'insensitive' } },
        { message: { contains: text, mode: 'insensitive' } },
        ...(wsMatch.length ? [{ workspaceId: { in: wsMatch } }] : []),
      ] });
    }

    if (q.cursor) {
      const [at, id] = q.cursor.split('|');
      const d = new Date(at);
      if (!id || Number.isNaN(d.getTime())) throw new BadRequestException('Invalid cursor');
      const cmp = dir === 'desc' ? 'lt' : 'gt';
      and.push({ OR: [{ createdAt: { [cmp]: d } }, { createdAt: d, id: { [cmp]: id } }] });
    }

    const [rows, total, unread, criticalUnread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { AND: and },
        orderBy: [{ createdAt: dir }, { id: dir }],
        take: take + 1,
        select: {
          id: true, category: true, severity: true, title: true, message: true,
          entityType: true, entityId: true, workspaceId: true, deepLink: true,
          readAt: true, createdAt: true,
        },
      }),
      this.prisma.notification.count({ where: base }),
      this.prisma.notification.count({ where: { ...base, readAt: null } }),
      this.prisma.notification.count({ where: { ...base, readAt: null, severity: { in: CRITICAL_SEVERITIES } } }),
    ]);
    const hasMore = rows.length > take;
    const items = rows.slice(0, take).map((n) => ({
      ...n,
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
      workspaceName: n.workspaceId ? visible.get(n.workspaceId) ?? null : null,
      critical: isCritical(n.severity),
    }));
    const tail = items[items.length - 1];
    const hasGeneral = (await this.prisma.notification.count({ where: { ...base, workspaceId: null } })) > 0;
    return {
      items,
      hasMore,
      nextCursor: hasMore && tail ? `${tail.createdAt}|${tail.id}` : null,
      counts: { total, unread, criticalUnread },
      workspaces: [...visible.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      hasGeneral,
    };
  }

  /** Workspaces referenced by this user's notifications that the user can currently see. */
  private async visibleWorkspaces(actor: InboxActor, base: { recipientId: string }): Promise<Map<string, string>> {
    const ids = (await this.prisma.notification.findMany({
      where: { ...base, workspaceId: { not: null } }, distinct: ['workspaceId'], select: { workspaceId: true },
    })).map((r) => r.workspaceId as string);
    if (!ids.length || !this.workspaces) return new Map();
    const scope = this.workspaces.visibleWorkspaceWhere(actor.id, actor.roles, actor.deptId, actor.visibilityMode ?? 'SELECTED');
    const ws = await this.prisma.workspace.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true, name: true } });
    return new Map(ws.map((w) => [w.id, w.name]));
  }
}
