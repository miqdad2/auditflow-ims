/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await --
   In-memory Prisma / service test double: rows are untyped on purpose. */
/**
 * Unit 81 — automatic expiry monitoring.
 * In-memory Prisma double: applies the same filters the service asks for, so superseded,
 * dateless and far-future files are excluded exactly as the real query would exclude them.
 */
import {
  ExpiryMonitorService,
  milestoneFor,
  reminderKey,
  isCriticalMilestone,
} from './expiry-monitor.service';
import { classifyFileExpiry } from '../tasks/file-expiry.util';

export {};

const DAY = 86_400_000;
const NOW = new Date('2027-03-10T06:00:00.000Z');
const inDays = (d: number) => new Date(NOW.getTime() + d * DAY - 60_000); // ceil → exactly d

type Row = Record<string, any>;

function makeDb(seed: {
  files?: Row[];
  tasks?: Row[];
  docs?: Row[];
  users?: Row[];
}) {
  const notifications: Row[] = [];
  const files = seed.files ?? [];
  const tasks = seed.tasks ?? [];
  const docs = seed.docs ?? [];
  const users = seed.users ?? [];
  const userView = (u: Row) => ({
    id: u.id,
    departmentId: u.departmentId ?? null,
    workspaceVisibilityMode: u.visibilityMode ?? 'SELECTED',
    userRoles: (u.roles ?? []).map((name: string) => ({ role: { name } })),
  });
  const matchN = (n: Row, w: Row) =>
    Object.entries(w).every(([k, v]) =>
      v === null ? n[k] == null : n[k] === v,
    );
  const prisma: any = {
    fileAttachment: {
      findMany: jest.fn(async ({ where }: any) =>
        files.filter(
          (f) =>
            f.entityType === where.entityType &&
            f.isSuperseded === where.isSuperseded &&
            f.expiryDate != null &&
            f.expiryDate <= where.expiryDate.lte,
        ),
      ),
    },
    task: {
      findMany: jest.fn(async ({ where }: any) =>
        tasks.filter((t) => where.id.in.includes(t.id)),
      ),
    },
    document: {
      findMany: jest.fn(async ({ where }: any) =>
        docs.filter(
          (d) =>
            where.status.in.includes(d.status) &&
            d.archivedAt == null &&
            d.expiryDate != null &&
            d.expiryDate <= where.expiryDate.lte,
        ),
      ),
    },
    user: {
      findFirst: jest.fn(async ({ where }: any) => {
        const u = users.find((x) => x.id === where.id && x.isActive !== false);
        return u ? userView(u) : null;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        users
          .filter(
            (u) =>
              u.isActive !== false &&
              (u.roles ?? []).some((r: string) =>
                where.userRoles.some.role.name.in.includes(r),
              ),
          )
          .map(userView),
      ),
    },
    notification: {
      findFirst: jest.fn(
        async ({ where }: any) =>
          notifications.find((n) => matchN(n, where)) ?? null,
      ),
    },
    $transaction: jest.fn(async (cb: any) =>
      cb({ $queryRawUnsafe: async () => [{ ok: true }] }),
    ),
  };
  const notificationsSvc = {
    createAndReport: jest.fn(async (dto: Row) => {
      if (
        dto.dedupByDeepLink &&
        notifications.some(
          (n) =>
            n.recipientId === dto.recipientId &&
            n.category === dto.category &&
            n.deepLink === dto.deepLink,
        )
      )
        return false;
      notifications.push({
        ...dto,
        id: `n${notifications.length + 1}`,
        readAt: null,
      });
      return true;
    }),
  };
  return { prisma, notificationsSvc, notifications };
}

const ws = (over: Row = {}) => ({
  id: 'ws1',
  name: 'Quality',
  status: 'ACTIVE',
  ownerId: 'owner',
  members: [{ userId: 'mgr' }],
  ...over,
});
const task = (id: string, over: Row = {}) => ({
  id,
  title: `Task ${id}`,
  status: 'IN_PROGRESS',
  approvalStatus: 'APPROVED',
  assigneeId: 'assignee',
  workspaceId: 'ws1',
  workspace: ws(),
  ...over,
});
const file = (id: string, expiry: Date | null, over: Row = {}) => ({
  id,
  originalFileName: `${id}.pdf`,
  displayName: null,
  expiryDate: expiry,
  reminderDays: null,
  entityType: 'TASK',
  entityId: 't1',
  uploadedById: 'uploader',
  isSuperseded: false,
  ...over,
});
const baseUsers: Row[] = [
  { id: 'uploader', roles: ['DEPARTMENT_USER'] },
  { id: 'assignee', roles: ['STAFF'] },
  { id: 'owner', roles: ['DEPARTMENT_MANAGER'] },
  { id: 'mgr', roles: ['DEPARTMENT_MANAGER'] },
  { id: 'admin', roles: ['SUPER_ADMIN'] },
  { id: 'iso', roles: ['ISO_MANAGER'] },
  { id: 'it', roles: ['IT_ADMIN'] },
  { id: 'outsider', roles: ['STAFF'] },
];

function makeService(db: ReturnType<typeof makeDb>, denied: string[] = []) {
  const workspaces = {
    assertWorkspaceAccess: jest.fn(async (_ws: string, userId: string) => {
      if (denied.includes(userId)) throw new Error('forbidden');
    }),
  };
  return new ExpiryMonitorService(
    db.prisma,
    db.notificationsSvc as any,
    workspaces as any,
  );
}

describe('milestones', () => {
  it.each([
    [45, null],
    [31, null],
    [30, 'D30'],
    [15, 'D30'],
    [14, 'D14'],
    [8, 'D14'],
    [7, 'D7'],
    [2, 'D7'],
    [1, 'D1'],
    [0, 'D1'],
    [-1, 'EXPIRED'],
    [-400, 'EXPIRED'],
    [null, null],
  ])('%p days → %p', (d, m) => expect(milestoneFor(d)).toBe(m));

  it.each([
    // [daysLeft, reminderDays, expected]
    [30, 7, null],
    [14, 7, null],
    [8, 7, null],
    [7, 7, 'D7'],
    [1, 7, 'D1'],
    [-1, 7, 'EXPIRED'],
    [30, 14, null],
    [20, 14, null],
    [14, 14, 'D14'],
    [7, 14, 'D7'],
    [1, 14, 'D1'],
    [-1, 14, 'EXPIRED'],
    [30, null, 'D30'],
    [14, null, 'D14'],
    [-1, null, 'EXPIRED'],
    [30, 60, 'D30'],
    [30, 90, 'D30'],
    [30, 30, 'D30'],
    [30, 15, null],
    [14, 15, 'D14'],
  ])(
    'reminder setting honoured: %p days left, remind %p days before → %p',
    (d, w, m) => expect(milestoneFor(d, w)).toBe(m),
  );

  it('only 1-day and expired are critical', () => {
    expect(
      ['D30', 'D14', 'D7', 'D1', 'EXPIRED'].map((m) =>
        isCriticalMilestone(m as any),
      ),
    ).toEqual([false, false, false, true, true]);
  });

  it('reminder key changes with the expiry date', () => {
    expect(reminderKey('D7', new Date('2027-01-15T00:00:00Z'))).toBe(
      'D7-2027-01-15',
    );
    expect(reminderKey('D7', new Date('2027-02-15T00:00:00Z'))).not.toBe(
      reminderKey('D7', new Date('2027-01-15T00:00:00Z')),
    );
  });
});

describe('interval configuration', () => {
  it('defaults to 60 minutes, honours overrides, 0/off disables, floors at 5', () => {
    expect(ExpiryMonitorService.intervalMinutes({})).toBe(60);
    expect(
      ExpiryMonitorService.intervalMinutes({
        EXPIRY_MONITOR_INTERVAL_MINUTES: '30',
      }),
    ).toBe(30);
    expect(
      ExpiryMonitorService.intervalMinutes({
        EXPIRY_MONITOR_INTERVAL_MINUTES: '0',
      }),
    ).toBe(0);
    expect(
      ExpiryMonitorService.intervalMinutes({
        EXPIRY_MONITOR_INTERVAL_MINUTES: 'off',
      }),
    ).toBe(0);
    expect(
      ExpiryMonitorService.intervalMinutes({
        EXPIRY_MONITOR_INTERVAL_MINUTES: '1',
      }),
    ).toBe(5);
    expect(
      ExpiryMonitorService.intervalMinutes({
        EXPIRY_MONITOR_INTERVAL_MINUTES: 'abc',
      }),
    ).toBe(60);
  });
});

describe('task-linked file scan', () => {
  it('sends the current milestone for 30/14/7/1/expired and skips no-date, far-future and superseded files', async () => {
    const db = makeDb({
      files: [
        file('f30', inDays(30)),
        file('f14', inDays(14)),
        file('f7', inDays(7)),
        file('f1', inDays(1)),
        file('fx', inDays(-3)),
        file('fnone', null),
        file('ffar', inDays(90)),
        file('fold', inDays(-10), { isSuperseded: true }),
      ],
      tasks: [task('t1')],
      users: baseUsers,
    });
    const r = await makeService(db).runOnce('test', NOW);
    expect(r.scannedFiles).toBe(5);
    expect(r.expiringSoon).toBe(4);
    expect(r.expired).toBe(1);
    const forAssignee = db.notifications.filter(
      (n) => n.recipientId === 'assignee',
    );
    const keys = forAssignee
      .map((n) => n.deepLink.split('reminder=')[1].split('-')[0])
      .sort();
    expect(keys).toEqual(['D1', 'D14', 'D30', 'D7', 'EXPIRED']);
    expect(
      db.notifications.some((n) => /fnone|ffar|fold/.test(n.deepLink)),
    ).toBe(false);
    const expired = forAssignee.find((n) => n.deepLink.includes('fileId=fx'))!;
    expect(expired).toMatchObject({
      category: 'FILE_EXPIRED',
      severity: 'ERROR',
      title: 'File expired',
      entityType: 'TASK',
      entityId: 't1',
      workspaceId: 'ws1',
    });
    expect(expired.message).toContain(
      'File "fx.pdf" on task "Task t1" expired on',
    );
    expect(
      forAssignee.find((n) => n.deepLink.includes('fileId=f7')),
    ).toMatchObject({ category: 'FILE_EXPIRING', severity: 'WARNING' });
    expect(
      forAssignee.find((n) => n.deepLink.includes('fileId=f1&')),
    ).toMatchObject({ severity: 'ERROR' });
    expect(
      forAssignee.find((n) => n.deepLink.includes('fileId=f1&'))!.message,
    ).toContain('expires tomorrow');
  });

  it('recipients: uploader, assignee, workspace owner and managers; oversight roles only for critical milestones', async () => {
    const db = makeDb({
      files: [file('f14', inDays(14)), file('fx', inDays(-1))],
      tasks: [task('t1')],
      users: baseUsers,
    });
    await makeService(db).runOnce('test', NOW);
    const to = (fid: string) =>
      db.notifications
        .filter((n) => n.deepLink.includes(`fileId=${fid}`))
        .map((n) => n.recipientId)
        .sort();
    expect(to('f14')).toEqual(['assignee', 'mgr', 'owner', 'uploader']);
    expect(to('fx')).toEqual([
      'admin',
      'assignee',
      'iso',
      'mgr',
      'owner',
      'uploader',
    ]);
    expect(
      db.notifications.some(
        (n) => n.recipientId === 'outsider' || n.recipientId === 'it',
      ),
    ).toBe(false);
  });

  it('never notifies inactive users or users who lost workspace access', async () => {
    const users = baseUsers.map((u) =>
      u.id === 'uploader' ? { ...u, isActive: false } : u,
    );
    const db = makeDb({
      files: [file('fx', inDays(-1))],
      tasks: [task('t1')],
      users,
    });
    await makeService(db, ['assignee']).runOnce('test', NOW);
    const ids = db.notifications.map((n) => n.recipientId);
    expect(ids).not.toContain('uploader');
    expect(ids).not.toContain('assignee');
    expect(ids).toContain('owner');
  });

  it('multiple files on one task are separate reminders, each opening its own file', async () => {
    const db = makeDb({
      files: [file('fa', inDays(-2)), file('fb', inDays(-2))],
      tasks: [task('t1')],
      users: baseUsers,
    });
    await makeService(db).runOnce('test', NOW);
    const mine = db.notifications.filter((n) => n.recipientId === 'assignee');
    expect(mine.map((n) => n.deepLink).sort()).toEqual([
      expect.stringContaining(
        '/workspaces/ws1?task=t1&fileId=fa&reminder=EXPIRED-',
      ),
      expect.stringContaining(
        '/workspaces/ws1?task=t1&fileId=fb&reminder=EXPIRED-',
      ),
    ]);
  });

  it("files in several workspaces reach only that workspace's managers", async () => {
    const db = makeDb({
      files: [file('fa', inDays(5)), file('fb', inDays(5), { entityId: 't2' })],
      tasks: [
        task('t1'),
        task('t2', {
          workspaceId: 'ws2',
          assigneeId: null,
          workspace: ws({
            id: 'ws2',
            ownerId: 'owner',
            members: [{ userId: 'outsider' }],
          }),
        }),
      ],
      users: baseUsers,
    });
    await makeService(db).runOnce('test', NOW);
    expect(
      db.notifications
        .filter((n) => n.deepLink.includes('fileId=fb'))
        .map((n) => n.recipientId)
        .sort(),
    ).toEqual(['outsider', 'owner', 'uploader']);
    expect(
      db.notifications
        .filter((n) => n.deepLink.includes('fileId=fa'))
        .map((n) => n.recipientId),
    ).not.toContain('outsider');
  });

  it('skips cancelled tasks, unapproved task requests and archived workspaces', async () => {
    const db = makeDb({
      files: [
        file('fa', inDays(-1), { entityId: 'tc' }),
        file('fb', inDays(-1), { entityId: 'tp' }),
        file('fc', inDays(-1), { entityId: 'ta' }),
      ],
      tasks: [
        task('tc', { status: 'CANCELLED' }),
        task('tp', { approvalStatus: 'PENDING' }),
        task('ta', { workspace: ws({ status: 'ARCHIVED' }) }),
      ],
      users: baseUsers,
    });
    const r = await makeService(db).runOnce('test', NOW);
    expect(r.scannedFiles).toBe(0);
    expect(db.notifications).toHaveLength(0);
  });
});

describe('existing reminder configuration', () => {
  it('a "7 days before" file gets 7/1/expired only; "14 days before" gets 14/7/1/expired', async () => {
    const db = makeDb({
      files: [
        file('a30', inDays(30), { reminderDays: 7 }),
        file('a10', inDays(10), { reminderDays: 7 }),
        file('a7', inDays(7), { reminderDays: 7 }),
        file('b30', inDays(30), { reminderDays: 14 }),
        file('b14', inDays(14), { reminderDays: 14 }),
        file('b1', inDays(1), { reminderDays: 14 }),
        file('ax', inDays(-2), { reminderDays: 7 }),
      ],
      tasks: [task('t1')],
      users: baseUsers,
    });
    await makeService(db).runOnce('test', NOW);
    const sent = db.notifications
      .filter((n) => n.recipientId === 'assignee')
      .map((n) => n.deepLink.match(/fileId=([^&]+)/)[1])
      .sort();
    expect(sent).toEqual(['a7', 'ax', 'b1', 'b14']);
  });

  it('badge classification is unchanged by the monitor (same helper, same thresholds)', () => {
    expect(classifyFileExpiry(inDays(10), 7, NOW).status).toBe('VALID');
    expect(classifyFileExpiry(inDays(7), 7, NOW).status).toBe('EXPIRING_SOON');
    expect(classifyFileExpiry(inDays(14), 14, NOW).status).toBe(
      'EXPIRING_SOON',
    );
    expect(classifyFileExpiry(inDays(14), null, NOW).status).toBe(
      'EXPIRING_SOON',
    );
    expect(classifyFileExpiry(inDays(15), null, NOW).status).toBe('VALID');
    expect(classifyFileExpiry(inDays(-1), 7, NOW).status).toBe('EXPIRED');
  });
});

describe('de-duplication', () => {
  it('repeated runs create nothing new, even after the reminders were read', async () => {
    const db = makeDb({
      files: [file('f7', inDays(7)), file('fx', inDays(-1))],
      tasks: [task('t1')],
      users: baseUsers,
    });
    const svc = makeService(db);
    const first = await svc.runOnce('test', NOW);
    expect(first.notificationsCreated).toBeGreaterThan(0);
    const count = db.notifications.length;
    db.notifications.forEach((n) => {
      n.readAt = new Date();
    });
    const second = await svc.runOnce(
      'test',
      new Date(NOW.getTime() + 3_600_000),
    );
    expect(second.notificationsCreated).toBe(0);
    expect(second.duplicatesSkipped).toBe(count);
    expect(db.notifications).toHaveLength(count);
  });

  it('moving to the next milestone sends one new reminder per recipient', async () => {
    const db = makeDb({
      files: [file('f8', inDays(8))],
      tasks: [task('t1')],
      users: baseUsers,
    });
    const svc = makeService(db);
    await svc.runOnce('test', NOW); // D14
    const r = await svc.runOnce('test', new Date(NOW.getTime() + 2 * DAY)); // now 6 days left → D7
    expect(r.notificationsCreated).toBe(4);
    expect(
      db.notifications
        .filter((n) => n.recipientId === 'assignee')
        .map((n) => n.deepLink.split('reminder=')[1].slice(0, 3)),
    ).toEqual(['D14', 'D7-']);
  });

  it('a renewal (old file superseded, new date beyond 30 days) stops reminders; a changed date restarts the series', async () => {
    const f = file('f1', inDays(-1));
    const db = makeDb({ files: [f], tasks: [task('t1')], users: baseUsers });
    const svc = makeService(db);
    await svc.runOnce('test', NOW);
    const before = db.notifications.length;
    f.isSuperseded = true;
    const renewed = file('f2', inDays(365), { renewedFromId: 'f1' });
    const db2files = [f, renewed];
    db.prisma.fileAttachment.findMany.mockImplementation(
      async ({ where }: any) =>
        db2files.filter(
          (x) =>
            x.isSuperseded === where.isSuperseded &&
            x.expiryDate &&
            x.expiryDate <= where.expiryDate.lte,
        ),
    );
    expect((await svc.runOnce('test', NOW)).notificationsCreated).toBe(0);
    expect(db.notifications).toHaveLength(before);
    renewed.expiryDate = inDays(10); // expiry corrected → a new series for the new date
    expect((await svc.runOnce('test', NOW)).notificationsCreated).toBe(4);
  });

  it('an unread notice from the manual check for the same file counts as already sent', async () => {
    const db = makeDb({
      files: [file('fx', inDays(-1))],
      tasks: [task('t1')],
      users: baseUsers,
    });
    db.notifications.push({
      recipientId: 'assignee',
      category: 'FILE_EXPIRED',
      entityId: 't1',
      readAt: null,
      deepLink: '/workspaces/ws1?task=t1&fileId=fx',
    });
    await makeService(db).runOnce('test', NOW);
    expect(
      db.notifications.filter((n) => n.recipientId === 'assignee'),
    ).toHaveLength(1);
  });
});

describe('controlled documents', () => {
  it('reminds owner and workspace managers, oversight only when critical; skips drafts/archived', async () => {
    const db = makeDb({
      docs: [
        {
          id: 'd1',
          title: 'Calibration Procedure',
          documentNumber: 'QP-07',
          status: 'APPROVED',
          archivedAt: null,
          expiryDate: inDays(14),
          ownerId: 'uploader',
          workspaceId: 'ws1',
          workspace: ws(),
        },
        {
          id: 'd2',
          title: 'Old Policy',
          documentNumber: null,
          status: 'APPROVED',
          archivedAt: null,
          expiryDate: inDays(-5),
          ownerId: 'uploader',
          workspaceId: null,
          workspace: null,
        },
        {
          id: 'd3',
          title: 'Draft',
          status: 'DRAFT',
          archivedAt: null,
          expiryDate: inDays(-5),
          ownerId: 'uploader',
          workspaceId: null,
          workspace: null,
        },
        {
          id: 'd4',
          title: 'Archived',
          status: 'APPROVED',
          archivedAt: new Date(),
          expiryDate: inDays(-5),
          ownerId: 'uploader',
          workspaceId: null,
          workspace: null,
        },
      ],
      users: baseUsers,
    });
    const r = await makeService(db).runOnce('test', NOW);
    expect(r.scannedDocuments).toBe(2);
    const d1 = db.notifications.filter((n) => n.entityId === 'd1');
    expect(d1.map((n) => n.recipientId).sort()).toEqual([
      'mgr',
      'owner',
      'uploader',
    ]);
    expect(d1[0]).toMatchObject({
      entityType: 'DOCUMENT',
      category: 'FILE_EXPIRING',
      title: 'Document expiring soon',
    });
    expect(d1[0].deepLink).toMatch(/^\/documents\/d1\?reminder=D14-/);
    expect(d1[0].message).toContain(
      'Document "QP-07 — Calibration Procedure" expires in 14 days',
    );
    expect(
      db.notifications
        .filter((n) => n.entityId === 'd2')
        .map((n) => n.recipientId)
        .sort(),
    ).toEqual(['admin', 'iso', 'uploader']);
    expect(
      db.notifications.some((n) => n.entityId === 'd3' || n.entityId === 'd4'),
    ).toBe(false);
  });
});

describe('dry run (read-only estimate)', () => {
  it('counts exactly what a real scan then sends, writes nothing, and respects de-duplication', async () => {
    const db = makeDb({
      files: [
        file('f7', inDays(7)),
        file('fx', inDays(-1)),
        file('ff', inDays(60)),
      ],
      tasks: [task('t1')],
      users: baseUsers,
    });
    const svc = makeService(db);
    const est = await svc.dryRun(NOW);
    expect(db.notificationsSvc.createAndReport).not.toHaveBeenCalled();
    expect(db.prisma.$transaction).not.toHaveBeenCalled(); // no scan lock taken
    expect(db.notifications).toHaveLength(0);
    expect(est.dryRun).toBe(true);
    const real = await svc.runOnce('test', NOW);
    expect(est.estimate!.wouldSend).toBe(real.notificationsCreated);
    expect(est.estimate!.byMilestone).toEqual({ D7: 4, EXPIRED: 6 });
    expect(est.estimate!.byRecordType).toEqual({ TASK_FILE: 10 });
    expect(est.estimate!.distinctRecipients).toBe(6);
    expect(est.estimate!.maxForOneRecipient).toBe(2);
    expect(est.estimate!.byRecipientRole).toMatchObject({
      SUPER_ADMIN: 1,
      ISO_MANAGER: 1,
    });
    expect((await svc.dryRun(NOW)).estimate!.wouldSend).toBe(0); // after the real run nothing is pending
  });
});

describe('dates in reminder text use the Kuwait calendar day (same as the file card, reports and documents tab)', () => {
  it('an expiry at 23:59 UTC is shown as the next Kuwait day', async () => {
    const expiry = new Date('2027-03-20T23:59:59.000Z'); // 21 Mar 02:59 in Kuwait
    const db = makeDb({
      files: [file('fk', expiry)],
      tasks: [task('t1')],
      users: baseUsers,
    });
    await makeService(db).runOnce('test', new Date('2027-03-10T06:00:00.000Z'));
    const n = db.notifications.find((x) => x.recipientId === 'assignee')!;
    expect(n.message).toContain('(21 Mar 2027)');
    const kw = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kuwait',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(expiry);
    expect(n.message).toContain(kw);
  });
});

describe('scheduler robustness', () => {
  it('overlapping runs are skipped, not doubled', async () => {
    const db = makeDb({
      files: [file('fx', inDays(-1))],
      tasks: [task('t1')],
      users: baseUsers,
    });
    const svc = makeService(db);
    const [a, b] = await Promise.all([
      svc.runOnce('a', NOW),
      svc.runOnce('b', NOW),
    ]);
    expect([a.skipped, b.skipped]).toContain('ALREADY_RUNNING');
    expect(
      db.notifications.filter((n) => n.recipientId === 'assignee'),
    ).toHaveLength(1);
  });

  it('skips when another API process holds the database lock', async () => {
    const db = makeDb({
      files: [file('fx', inDays(-1))],
      tasks: [task('t1')],
      users: baseUsers,
    });
    db.prisma.$transaction.mockImplementation(async (cb: any) =>
      cb({ $queryRawUnsafe: async () => [{ ok: false }] }),
    );
    const r = await makeService(db).runOnce('test', NOW);
    expect(r.skipped).toBe('LOCKED_ELSEWHERE');
    expect(db.notifications).toHaveLength(0);
  });

  it('a failing recipient is counted and logged; the rest still receive theirs', async () => {
    const db = makeDb({
      files: [file('fx', inDays(-1))],
      tasks: [task('t1')],
      users: baseUsers,
    });
    const orig = db.notificationsSvc.createAndReport.getMockImplementation()!;
    db.notificationsSvc.createAndReport.mockImplementation(async (dto: Row) => {
      if (dto.recipientId === 'owner') throw new Error('boom');
      return orig(dto);
    });
    const r = await makeService(db).runOnce('test', NOW);
    expect(r.failures).toBe(1);
    expect(db.notifications.map((n) => n.recipientId)).toContain('assignee');
  });

  it('runSafely never throws when the database is unavailable', async () => {
    const db = makeDb({});
    db.prisma.$transaction.mockRejectedValue(new Error('db down'));
    await expect(makeService(db).runSafely('interval')).resolves.toBeNull();
  });

  it('does not start timers under test', () => {
    const svc = makeService(makeDb({}));
    const spy = jest.spyOn(global, 'setInterval');
    svc.onApplicationBootstrap();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
