/**
 * Release blocker fix — dashboard aggregation covers EVERY active workspace (no 50 cap),
 * file counts use the expiry-review classifier, query count does not grow with workspaces,
 * and My work is personal + eligibility-based.
 */
import { DashboardService } from './dashboard.service';

const DAY = 86400000;
function make(nWs: number) {
  const calls: Array<{ model: string; op: string; args: Record<string, unknown> }> = [];
  const now = Date.now();
  const ws = Array.from({ length: nWs }, (_, i) => ({ id: `w${i}`, name: `WS ${String(i).padStart(3, '0')}`, status: 'ACTIVE', departmentId: null, updatedAt: new Date(), _count: { members: 1 }, department: null }));
  // the alphabetically LAST workspace carries the critical data
  const last = ws[nWs - 1].id;
  const tasks = [{ id: 'tA', workspaceId: last, status: 'COMPLETED', priority: 'HIGH', isReference: false, assigneeId: null, dueDate: null, approvalStatus: 'APPROVED' },
    { id: 'tB', workspaceId: last, status: 'WAITING_REVIEW', priority: 'LOW', isReference: false, assigneeId: 'x', dueDate: null, approvalStatus: 'APPROVED' }];
  const files = [
    ...Array.from({ length: 18 }, (_, i) => ({ entityId: i % 2 ? 'tA' : 'tB', expiryDate: new Date(now - (i + 2) * DAY), reminderDays: 14, validityPeriod: 'ONE_YEAR' })),
    { entityId: 'tA', expiryDate: new Date(now + 5 * DAY), reminderDays: 14, validityPeriod: 'ONE_YEAR' },  // expiring
    { entityId: 'tA', expiryDate: null, reminderDays: null, validityPeriod: 'NONE' },                        // No Expiry
    { entityId: 'tB', expiryDate: null, reminderDays: null, validityPeriod: null },                          // missing
  ];
  const prisma = new Proxy({}, {
    get: (_t, model: string) => new Proxy({}, {
      get: (_m, op: string) => async (args: Record<string, unknown> = {}) => {
        calls.push({ model, op, args });
        if (model === 'workspace' && op === 'findMany') return (args.where as { id?: string })?.id ? ws.filter((w) => w.id === (args.where as { id: string }).id) : ws;
        if (model === 'workspace' && op === 'findUnique') return { id: 'w0' };
        if (model === 'task' && op === 'findMany' && (args.select as Record<string, unknown>)?.approvalStatus) return tasks;
        if (model === 'fileAttachment' && op === 'findMany') return files;
        return op === 'count' ? 7 : op === 'findUnique' || op === 'findFirst' ? null : [];
      },
    }),
  });
  const svc = new DashboardService(prisma as never, { assertWorkspaceAccess: async () => undefined } as never);
  return { svc, calls, last };
}

describe('Dashboard aggregation at production scale', () => {
  it.each([49, 50, 51, 100, 150])('%i workspaces: every workspace has a row; the last one (beyond the old cap) is counted', async (n) => {
    const { svc, last } = make(n);
    const r = await svc.getOverview('u1', ['SUPER_USER'], null);
    expect(r.workspaceStatusRows).toHaveLength(n);
    const row = r.workspaceStatusRows.find((w) => w.id === last)!;
    expect(row.reviewFiles).toEqual({ expired: 18, expiring: 1, missing: 1 }); // No Expiry not counted as missing
    expect(row.waitingReviewTasks).toBe(1);
    expect(r.myWorkspacesCount).toBe(n);
  });
  it('query count is constant (no per-workspace queries): 51 vs 150 workspaces', async () => {
    const a = make(51); await a.svc.getOverview('u1', ['SUPER_USER'], null);
    const b = make(150); await b.svc.getOverview('u1', ['SUPER_USER'], null);
    expect(b.calls.length).toBe(a.calls.length);
  });
  it('no take cap on workspace lists and no huge IN list for attachments (unscoped)', async () => {
    const { svc, calls } = make(150);
    await svc.getOverview('u1', ['SUPER_USER'], null);
    for (const c of calls.filter((x) => x.model === 'workspace' && x.op === 'findMany')) expect(c.args.take).toBeUndefined();
    const att = calls.find((x) => x.model === 'fileAttachment' && x.op === 'findMany')!;
    expect(JSON.stringify(att.args.where)).not.toContain('"in"');
  });
  it('scope narrows the rows builder itself', async () => {
    const { svc, calls } = make(150);
    const r = await svc.getOverview('u1', ['SUPER_USER'], null, 'w0');
    expect(r.workspaceStatusRows.map((w) => w.id)).toEqual(['w0']);
    const wsQ = calls.filter((x) => x.model === 'workspace' && x.op === 'findMany').map((x) => JSON.stringify(x.args.where));
    expect(wsQ.some((q) => q.includes('"id":"w0"'))).toBe(true);
  });
  it('My work is personal, scope-independent and eligibility-based', async () => {
    const { svc, calls } = make(60);
    const r = await svc.getOverview('u1', ['STAFF'], null, undefined, []);
    expect(r.myWork).toEqual({ assignedOpen: 7, overdue: 7, reviewable: 7, approvable: 7 });
    const counts = calls.filter((c) => c.model === 'task' && c.op === 'count').map((c) => JSON.stringify(c.args.where));
    expect(counts.some((q) => q.includes('"status":"WAITING_REVIEW"') && q.includes('"roleInWorkspace":{"in":["OWNER","MANAGER"]}'))).toBe(true);
    expect(counts.some((q) => q.includes('"approvalStatus":"PENDING"') && q.includes('"createdById":{"not":"u1"}'))).toBe(true);
    expect(counts.some((q) => q.includes('"assigneeId":"u1"') && q.includes('WAITING_REVIEW'))).toBe(false); // never "assigned to me" as review
    const scoped = make(60); const s = await scoped.svc.getOverview('u1', ['STAFF'], null, 'w0', []);
    expect(s.myWork).toEqual(r.myWork);
  });
});
