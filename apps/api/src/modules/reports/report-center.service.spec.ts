/**
 * Unit 76 — Report Center service: scope, validation and classification.
 *
 * Uses the real ReportsService access builders with a recording Prisma mock, so the
 * assertions check the WHERE clauses actually sent to the database:
 *  - non-elevated users are always constrained by workspace membership; a workspace /
 *    department id from the URL only narrows (AND) that scope, never replaces it
 *  - nothing is read once the authorised workspace set is empty
 *  - invalid ids / dates / periods / entity types are rejected with 400
 *  - file-granular expiry rows carry workspace + responsible; "No Expiry" is not "missing"
 *  - audit activity for a plain member is limited to own actions + own assigned tasks
 */
import { BadRequestException } from '@nestjs/common';
import { ReportCenterService } from './report-center.service';
import { ReportsService } from './reports.service';

const DAY = 86400000;

function makePrisma(data: Partial<Record<string, unknown[]>> = {}) {
  const calls: Record<string, unknown[]> = {};
  const model = (name: string) => ({
    findMany: jest.fn(async (args: unknown) => { (calls[name] ??= []).push(args); return (data[name] as unknown[]) ?? []; }),
    count: jest.fn(async () => 0),
  });
  const prisma = {
    workspace: model('workspace'), task: model('task'), fileAttachment: model('fileAttachment'),
    department: model('department'), workspaceMember: model('workspaceMember'), page: model('page'),
    document: model('document'), ncrCapa: model('ncrCapa'), auditLog: model('auditLog'),
  };
  return { prisma, calls };
}
const make = (data?: Partial<Record<string, unknown[]>>) => {
  const { prisma, calls } = makePrisma(data);
  const svc = new ReportCenterService(prisma as never, new ReportsService(prisma as never));
  return { svc, calls, prisma };
};
const staff = { id: 'u-staff', roles: ['STAFF'], deptId: null };
const admin = { id: 'u-admin', roles: ['SUPER_ADMIN'], deptId: null };
const json = (v: unknown) => JSON.stringify(v);

describe('ReportCenterService — scope', () => {
  it('STAFF: workspace query requires membership AND the URL workspace id (narrowing only)', async () => {
    const { svc, calls } = make();
    await svc.fileExpiry(staff, { workspaceId: 'ws-not-mine' });
    const where = json(calls.workspace[0]);
    expect(where).toContain('"members":{"some":{"userId":"u-staff"}}');
    expect(where).toContain('"id":"ws-not-mine"');
  });

  it('STAFF with no authorised workspace: no task or file query is made', async () => {
    const { svc, calls } = make();
    const r = await svc.fileExpiry(staff, { workspaceId: 'ws-not-mine' });
    expect(r.files).toEqual([]);
    expect(calls.task).toBeUndefined();
    expect(calls.fileAttachment).toBeUndefined();
  });

  it('Elevated: no membership condition; department "none" selects unlinked workspaces', async () => {
    const { svc, calls } = make();
    await svc.fileExpiry(admin, { departmentId: 'none' });
    const where = json(calls.workspace[0]);
    expect(where).not.toContain('members');
    expect(where).toContain('"departmentId":null');
  });

  it('STAFF task scope is limited to tasks assigned to them inside authorised workspaces', async () => {
    const { svc, calls } = make({ workspace: [{ id: 'w1', name: 'ICT', departmentId: null, department: null }] });
    await svc.fileExpiry(staff, {});
    const where = json(calls.task[0]);
    expect(where).toContain('"assigneeId":"u-staff"');
    expect(where).toContain('"workspaceId":{"in":["w1"]}');
    expect(where).toContain('"parentTaskId":null');
  });

  it('options: non-elevated users only see departments of their own workspaces', async () => {
    const { svc, calls } = make({ workspace: [{ id: 'w1', name: 'ICT', departmentId: 'd1', department: null }] });
    await svc.options(staff);
    expect(json(calls.department[0])).toContain('"id":{"in":["d1"]}');
  });
});

describe('ReportCenterService — validation', () => {
  const { svc } = make();
  it.each([
    ['invalid workspace id', { workspaceId: 'x;drop' }],
    ['invalid department id', { departmentId: '../etc' }],
    ['invalid date', { from: 'not-a-date' }],
    ['end before start', { from: '2026-12-10T00:00:00Z', to: '2026-12-01T00:00:00Z' }],
  ])('rejects %s with 400', async (_n, q) => {
    await expect(svc.fileExpiry(admin, q)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects an unknown audit entity type', async () => {
    const { svc: s } = make({ workspace: [{ id: 'w1', name: 'ICT', departmentId: null, department: null }] });
    await expect(s.auditActivity(admin, { entityType: 'USER' })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects a malformed cursor', async () => {
    const { svc: s } = make({ workspace: [{ id: 'w1', name: 'ICT', departmentId: null, department: null }] });
    await expect(s.auditActivity(admin, { cursor: 'garbage' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('ReportCenterService — file expiry rows', () => {
  it('one row per attachment with workspace + responsible; No Expiry is not "missing"', async () => {
    const now = Date.now();
    const { svc } = make({
      workspace: [{ id: 'w1', name: 'ICT', departmentId: 'd1', department: { id: 'd1', name: 'IT' } }],
      task: [{ id: 't1', title: 'Fire cert', status: 'IN_PROGRESS', workspaceId: 'w1', assignee: { id: 'u9', fullName: 'Ola' }, taskList: null }],
      fileAttachment: [
        { id: 'a1', originalFileName: 'a.pdf', displayName: null, mimeType: 'application/pdf', expiryDate: new Date(now - 40 * DAY), reminderDays: 14, validityPeriod: 'ONE_YEAR', entityId: 't1', createdAt: new Date(now - 400 * DAY), uploadedBy: { fullName: 'QA' } },
        { id: 'a2', originalFileName: 'b.pdf', displayName: null, mimeType: 'application/pdf', expiryDate: null, reminderDays: null, validityPeriod: 'NONE', entityId: 't1', createdAt: new Date(now - DAY), uploadedBy: null },
        { id: 'a3', originalFileName: 'c.pdf', displayName: null, mimeType: 'application/pdf', expiryDate: null, reminderDays: null, validityPeriod: null, entityId: 't1', createdAt: new Date(now - DAY), uploadedBy: null },
      ],
    });
    // Period starts AFTER a1 expired: the expired file must still be in the snapshot.
    const r = await svc.fileExpiry(admin, { from: new Date(now - 10 * DAY).toISOString(), to: new Date(now).toISOString() });
    const by = Object.fromEntries(r.files.map((f) => [f.id, f]));
    expect(r.files).toHaveLength(3);
    expect(by.a1.status).toBe('EXPIRED');
    expect(by.a1.workspace).toMatchObject({ id: 'w1', name: 'ICT', department: 'IT' });
    expect(by.a1.responsible).toEqual({ id: 'u9', name: 'Ola' });
    expect(by.a2.status).toBe('NO_EXPIRY');
    expect(by.a3.status).toBe('MISSING_EXPIRY_DATE');
    expect(json(r)).not.toMatch(/storageKey|filePath|storagePath/);
  });
});

describe('ReportCenterService — audit activity scope', () => {
  it('plain member: own actions + own assigned tasks only', async () => {
    const { svc, calls } = make({
      workspace: [{ id: 'w1', name: 'ICT', departmentId: null, department: null, ownerId: 'someone-else' }],
      workspaceMember: [{ workspaceId: 'w1', roleInWorkspace: 'MEMBER' }],
      task: [{ id: 't-mine', title: 'Mine', workspaceId: 'w1', assigneeId: 'u-staff' }, { id: 't-other', title: 'Other', workspaceId: 'w1', assigneeId: 'x' }],
    });
    await svc.auditActivity(staff, {});
    const scope = (calls.auditLog[0] as { where: { AND: Array<{ OR?: Array<Record<string, unknown>> }> } }).where.AND[0].OR!;
    // every branch is either actor-restricted or the assigned-task branch
    for (const b of scope) {
      if (b.actorId) expect(b.actorId).toBe('u-staff');
      else expect(b).toEqual({ entityType: 'TASK', entityId: { in: ['t-mine'] } });
    }
    expect(scope.some((b) => !b.actorId && b.entityType === 'PROJECT')).toBe(false);
  });

  it('elevated: full workspace history (no actor restriction)', async () => {
    const { svc, calls } = make({ workspace: [{ id: 'w1', name: 'ICT', departmentId: null, department: null, ownerId: 'x' }] });
    await svc.auditActivity(admin, {});
    const scope = (calls.auditLog[0] as { where: { AND: Array<{ OR?: Array<Record<string, unknown>> }> } }).where.AND[0].OR!;
    expect(scope.every((b) => !('actorId' in b))).toBe(true);
    expect(scope).toContainEqual({ entityType: 'PROJECT', entityId: { in: ['w1'] } });
  });
});
