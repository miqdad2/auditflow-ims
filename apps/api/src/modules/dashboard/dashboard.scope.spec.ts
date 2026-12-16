/**
 * Super User dashboard — optional workspace scope on getOverview().
 * A recording Prisma proxy captures every query so the test checks what is actually sent.
 */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DashboardService } from './dashboard.service';

function make(opts: { deny?: boolean; missing?: boolean } = {}) {
  const calls: Array<{ model: string; op: string; args: Record<string, unknown> }> = [];
  const empty = (op: string) => (op === 'count' ? 0 : op === 'findUnique' || op === 'findFirst' ? null : []);
  const prisma = new Proxy({}, {
    get: (_t, model: string) => new Proxy({}, {
      get: (_m, op: string) => async (args: Record<string, unknown> = {}) => {
        calls.push({ model, op, args });
        if (model === 'workspace' && op === 'findUnique') return opts.missing ? null : { id: 'w9' };
        if (model === 'task' && op === 'findMany' && (args.select as Record<string, unknown>)?.id && Object.keys(args.select as object).length === 1) return [{ id: 't1' }, { id: 't2' }];
        return empty(op);
      },
    }),
  });
  const workspaces = { assertWorkspaceAccess: jest.fn(async () => { if (opts.deny) throw new ForbiddenException('no'); }) };
  const svc = new DashboardService(prisma as never, workspaces as never);
  return { svc, calls, workspaces };
}
const json = (v: unknown) => JSON.stringify(v);

describe('Dashboard overview — workspace scope', () => {
  it('without a scope nothing is narrowed and no access check runs', async () => {
    const { svc, calls, workspaces } = make();
    const r = await svc.getOverview('u1', ['SUPER_USER'], null);
    expect(workspaces.assertWorkspaceAccess).not.toHaveBeenCalled();
    expect(calls.some((c) => json(c.args).includes('"workspaceId":"w9"'))).toBe(false);
    expect(r.scopeWorkspaceId).toBeNull();
  });

  it('checks access with the existing workspace rule before reading anything else', async () => {
    const { svc, workspaces, calls } = make({ deny: true });
    await expect(svc.getOverview('u1', ['SUPER_USER'], null, 'w9')).rejects.toBeInstanceOf(ForbiddenException);
    expect(workspaces.assertWorkspaceAccess).toHaveBeenCalledWith('w9', 'u1', ['SUPER_USER'], null);
    expect(calls.map((c) => `${c.model}.${c.op}`)).toEqual(['workspace.findUnique']); // nothing else read
  });

  it('unknown workspace → 404 (elevated access check alone would not catch it)', async () => {
    const { svc, workspaces } = make({ missing: true });
    await expect(svc.getOverview('u1', ['SUPER_USER'], null, 'nope')).rejects.toBeInstanceOf(NotFoundException);
    expect(workspaces.assertWorkspaceAccess).not.toHaveBeenCalled();
  });

  it('narrows tasks, documents, issues, file counts and activity to the workspace', async () => {
    const { svc, calls } = make();
    const r = await svc.getOverview('u1', ['SUPER_USER'], null, 'w9');
    const q = (model: string, op: string) => calls.filter((c) => c.model === model && c.op === op).map((c) => json(c.args));
    expect(q('task', 'groupBy')[0]).toContain('"workspaceId":"w9"');
    expect(q('task', 'count').some((s) => s.includes('"workspaceId":"w9"') && s.includes('"dueDate"'))).toBe(true); // overdue
    expect(q('document', 'groupBy')[0]).toContain('"workspaceId":"w9"');
    expect(q('ncrCapa', 'groupBy')[0]).toContain('"workspaceId":"w9"');
    expect(q('fileAttachment', 'count').every((s) => s.includes('"entityId":{"in":["t1","t2"]}'))).toBe(true);
    expect(q('activityEvent', 'findMany')[0]).toContain('"entityId":{"in":["t1","t2"]}');
    expect(r.scopeWorkspaceId).toBe('w9');
  });

  it('keeps personal figures personal (my assignments and notifications are not workspace-scoped)', async () => {
    const { svc, calls } = make();
    await svc.getOverview('u1', ['SUPER_USER'], null, 'w9');
    const mine = calls.find((c) => c.model === 'task' && c.op === 'findMany' && json(c.args).includes('"assigneeId":"u1"'));
    expect(json(mine?.args)).not.toContain('"workspaceId":"w9"');
    for (const c of calls.filter((x) => x.model === 'notification')) expect(json(c.args)).toContain('"recipientId":"u1"');
  });
});
