/**
 * Notifications redesign — preferences, file-granular dedup and the paged inbox.
 * Uses a recording Prisma mock so assertions check the queries actually sent.
 */
import { BadRequestException } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { prefGroupOf } from './notification-groups';

function make(opts: { pref?: { disabledGroups: string[] } | null; prefThrows?: boolean; existing?: unknown; rows?: unknown[]; visible?: Array<{ id: string; name: string }>; withWorkspaces?: boolean } = {}) {
  const calls: Record<string, unknown[]> = {};
  const rec = (k: string, v: unknown) => { (calls[k] ??= []).push(v); };
  const prisma = {
    notification: {
      findFirst: jest.fn(async (a: unknown) => { rec('findFirst', a); return opts.existing ?? null; }),
      create: jest.fn(async (a: { data: Record<string, unknown> }) => { rec('create', a); return { id: 'n1', ...a.data, createdAt: new Date('2026-12-16T08:00:00Z') }; }),
      findMany: jest.fn(async (a: { distinct?: unknown }) => {
        rec('findMany', a);
        if (a.distinct) return (opts.visible ?? []).map((w) => ({ workspaceId: w.id })).concat([{ workspaceId: 'ws-private' }]);
        return opts.rows ?? [];
      }),
      count: jest.fn(async (a: unknown) => { rec('count', a); return 0; }),
    },
    notificationPreference: {
      findUnique: jest.fn(async (a: unknown) => { rec('prefFind', a); if (opts.prefThrows) throw new Error('db down'); return opts.pref ?? null; }),
      upsert: jest.fn(async (a: unknown) => { rec('upsert', a); return {}; }),
    },
    workspace: { findMany: jest.fn(async (a: unknown) => { rec('wsFind', a); return opts.visible ?? []; }) },
  };
  const realtime = { emitToUser: jest.fn() };
  const workspaces = { visibleWorkspaceWhere: jest.fn(() => ({ members: { some: { userId: 'u1' } } })) };
  const svc = new NotificationsService(prisma as never, realtime as never, (opts.withWorkspaces === false ? undefined : workspaces) as never);
  return { svc, calls, prisma, realtime, workspaces };
}
const base = { recipientId: 'u1', title: 't', message: 'm' };

describe('Notification preferences — delivery', () => {
  it('maps categories to preference groups (mentions separate; membership not optional)', () => {
    expect(prefGroupOf('TASK_ASSIGNED')).toBe('tasks');
    expect(prefGroupOf('MENTION')).toBe('mentions');
    expect(prefGroupOf('TASK_PENDING_APPROVAL')).toBe('requests');
    expect(prefGroupOf('FILE_EXPIRING')).toBe('expiry');
    expect(prefGroupOf('MEMBER_ADDED')).toBeNull();
  });

  it('does not deliver an optional category the recipient switched off', async () => {
    const { svc, calls, realtime } = make({ pref: { disabledGroups: ['tasks'] } });
    await svc.create({ ...base, category: 'TASK_ASSIGNED', entityType: 'TASK', entityId: 't1', workspaceId: 'w1' });
    expect(calls.create).toBeUndefined();
    expect(realtime.emitToUser).not.toHaveBeenCalled();
  });

  it('always delivers critical notifications (severity ERROR/CRITICAL) even when the group is off', async () => {
    const { svc, calls } = make({ pref: { disabledGroups: ['expiry', 'tasks'] } });
    await svc.create({ ...base, category: 'FILE_EXPIRED', entityType: 'TASK', entityId: 't1', workspaceId: 'w1' }); // ERROR by category
    await svc.create({ ...base, category: 'TASK_ASSIGNED', severity: 'CRITICAL', entityType: 'TASK', entityId: 't2', workspaceId: 'w1' });
    expect(calls.create).toHaveLength(2);
    expect(calls.prefFind).toBeUndefined(); // no preference lookup needed for critical
  });

  it('delivers when the preference lookup fails (fail open) and when no row exists', async () => {
    const a = make({ prefThrows: true });
    await a.svc.create({ ...base, category: 'DOCUMENT_REVIEW_PENDING', entityType: 'DOCUMENT', entityId: 'd1' });
    expect(a.calls.create).toHaveLength(1);
    const b = make({ pref: null });
    await b.svc.create({ ...base, category: 'MENTION', entityType: 'TASK', entityId: 't1', workspaceId: 'w1' });
    expect(b.calls.create).toHaveLength(1);
  });

  it('only reads the RECIPIENT preference row', async () => {
    const { svc, calls } = make();
    await svc.create({ ...base, recipientId: 'someone', category: 'NCR_VERIFIED', entityType: 'NCR_CAPA', entityId: 'i1' });
    expect(calls.prefFind[0]).toMatchObject({ where: { userId: 'someone' } });
  });
});

describe('File-granular expiry notifications', () => {
  it('dedup includes the file-specific deep link when fileId is given', async () => {
    const { svc, calls } = make();
    await svc.create({ ...base, category: 'FILE_EXPIRING', entityType: 'TASK', entityId: 't1', workspaceId: 'w1', deepLinkExtra: { fileId: 'f2' } });
    expect(calls.findFirst[0]).toMatchObject({ where: { entityId: 't1', deepLink: '/workspaces/w1?task=t1&fileId=f2' } });
    expect((calls.create[0] as { data: { deepLink: string } }).data.deepLink).toBe('/workspaces/w1?task=t1&fileId=f2');
  });
  it('without fileId the previous per-entity dedup is unchanged', async () => {
    const { svc, calls } = make();
    await svc.create({ ...base, category: 'TASK_ASSIGNED', entityType: 'TASK', entityId: 't1', workspaceId: 'w1' });
    expect(calls.findFirst[0]).not.toHaveProperty('where.deepLink');
  });
});

describe('Preferences API', () => {
  it('defaults every group on when no row exists; critical is not configurable', async () => {
    const { svc } = make();
    const p = await svc.getPreferences('u1');
    expect(p.groups).toEqual({ tasks: true, documents: true, issues: true, expiry: true, requests: true, mentions: true });
    expect(p.criticalAlwaysDelivered).toBe(true);
  });
  it.each([[{}], [{ groups: [] }], [{ groups: { critical: false } }], [{ groups: { tasks: 'no' } }]])('rejects %j with 400', async (body) => {
    const { svc } = make();
    await expect(svc.savePreferences('u1', body)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('saves only the caller’s row as an opt-out list (partial update keeps other groups)', async () => {
    const { svc, calls } = make({ pref: { disabledGroups: ['documents'] } });
    await svc.savePreferences('u1', { groups: { mentions: false } });
    expect(calls.upsert[0]).toEqual({ where: { userId: 'u1' }, create: { userId: 'u1', disabledGroups: ['documents', 'mentions'] }, update: { disabledGroups: ['documents', 'mentions'] } });
  });
});

describe('Paged inbox', () => {
  const actor = { id: 'u1', roles: ['STAFF'], deptId: null };
  it('every query is scoped to the recipient; tabs map to stored categories / severity', async () => {
    const { svc, calls } = make();
    await svc.findPage(actor, { tab: 'critical' });
    await svc.findPage(actor, { tab: 'requests' });
    const pages = calls.findMany.filter((a) => !(a as { distinct?: unknown }).distinct) as Array<{ where: { AND: unknown[] } }>;
    expect(pages[0].where.AND).toContainEqual({ recipientId: 'u1' });
    expect(pages[0].where.AND).toContainEqual({ severity: { in: ['ERROR', 'CRITICAL'] } });
    expect(pages[1].where.AND).toContainEqual({ category: { in: ['TASK_PENDING_APPROVAL', 'REQUEST_UPDATE'] } });
    for (const c of calls.count as Array<{ where: { recipientId: string } }>) expect(c.where.recipientId).toBe('u1');
  });
  it('names only workspaces the reader can currently see (private workspace → null)', async () => {
    const rows = [
      { id: 'a', category: 'TASK_ASSIGNED', severity: 'INFO', title: 'x', message: 'y', entityType: 'TASK', entityId: 't', workspaceId: 'ws-ict', deepLink: null, readAt: null, createdAt: new Date('2026-12-16T08:00:00Z') },
      { id: 'b', category: 'TASK_ASSIGNED', severity: 'ERROR', title: 'x', message: 'y', entityType: 'TASK', entityId: 't', workspaceId: 'ws-private', deepLink: null, readAt: null, createdAt: new Date('2026-12-16T07:00:00Z') },
    ];
    const { svc, workspaces } = make({ rows, visible: [{ id: 'ws-ict', name: 'ICT' }] });
    const r = await svc.findPage(actor, {});
    expect(workspaces.visibleWorkspaceWhere).toHaveBeenCalledWith('u1', ['STAFF'], null, 'SELECTED');
    expect(r.items.map((i) => i.workspaceName)).toEqual(['ICT', null]);
    expect(r.items[1].critical).toBe(true);
    expect(r.workspaces).toEqual([{ id: 'ws-ict', name: 'ICT' }]);
  });
  it('search matches title, message and visible workspace names only', async () => {
    const { svc, calls } = make({ visible: [{ id: 'ws-ict', name: 'ICT' }] });
    await svc.findPage(actor, { q: 'ict' });
    const w = JSON.stringify((calls.findMany.find((a) => !(a as { distinct?: unknown }).distinct) as { where: unknown }).where);
    expect(w).toContain('"title":{"contains":"ict","mode":"insensitive"}');
    expect(w).toContain('"workspaceId":{"in":["ws-ict"]}');
    expect(w).not.toContain('ws-private');
  });
  it.each([[{ tab: 'bogus' }], [{ workspaceId: 'x;y' }], [{ cursor: 'garbage' }]])('rejects %j with 400', async (q) => {
    const { svc } = make();
    await expect(svc.findPage(actor, q)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('keyset cursor walks by (createdAt, id)', async () => {
    const { svc, calls } = make();
    await svc.findPage(actor, { cursor: '2026-12-16T08:00:00.000Z|n9', order: 'desc' });
    const w = JSON.stringify((calls.findMany.find((a) => !(a as { distinct?: unknown }).distinct) as { where: unknown }).where);
    expect(w).toContain('"id":{"lt":"n9"}');
  });
});

describe('Legacy expiry notifications (pre file-specific links)', () => {
  const dto = { ...base, category: 'FILE_EXPIRED', entityType: 'TASK', entityId: 't1', workspaceId: 'w1', deepLinkExtra: { fileId: 'f2' } };
  it('an unread legacy notification naming the same file counts as existing (no duplicate)', async () => {
    const { svc, calls, prisma } = make();
    prisma.notification.findFirst.mockImplementationOnce(async (a: unknown) => { calls.findFirst = [a]; return null; })   // per-file: none
      .mockImplementationOnce(async (a: unknown) => { (calls.findFirst as unknown[]).push(a); return { id: 'legacy' }; }); // legacy match
    await svc.create({ ...dto, legacyMessagePrefix: 'File "cert.pdf" ' });
    expect(calls.create).toBeUndefined();
    expect(JSON.stringify(calls.findFirst[1])).toContain('"startsWith":"File \\"cert.pdf\\" "');
    expect(JSON.stringify(calls.findFirst[1])).toContain('"readAt":null');
    expect(JSON.stringify(calls.findFirst[1])).toContain('fileId=');
  });
  it('no legacy match (other file, read legacy, or ambiguous name → no prefix) → the file-specific notification is created', async () => {
    const a = make();
    await a.svc.create({ ...dto, legacyMessagePrefix: 'File "other.pdf" ' });
    expect(a.calls.create).toHaveLength(1);
    const b = make();
    await b.svc.create(dto); // ambiguous name: caller passes no prefix
    expect(b.calls.create).toHaveLength(1);
    expect(b.calls.findFirst).toHaveLength(1); // only the per-file check ran
  });
});
