/**
 * Release blocker fix — review / approval eligibility.
 * Parity: the dashboard WHERE builders must describe exactly the users the workflow authorises.
 */
import { TASK_STATUS_TRANSITIONS } from '@auditflow/shared';
import {
  statusChangeTier, tierCanReview, reviewableTaskWhere, canApproveTaskRequest, approvableTaskWhere,
} from './task-review-eligibility';

describe('Completion review eligibility', () => {
  it('matches the transition map: only ELEVATED and MANAGER tiers can leave WAITING_REVIEW', () => {
    expect(tierCanReview('ELEVATED')).toBe(TASK_STATUS_TRANSITIONS.ELEVATED.WAITING_REVIEW.includes('COMPLETED'));
    expect(tierCanReview('MANAGER')).toBe(true);
    expect(tierCanReview('MEMBER')).toBe(false);
  });
  it.each([
    [['SUPER_USER'], [], null, 'ELEVATED'],
    [['SUPER_ADMIN'], [], 'VIEWER', 'ELEVATED'],
    [['STAFF'], ['tasks.update'], null, 'ELEVATED'],
    [['STAFF'], [], 'OWNER', 'MANAGER'],
    [['STAFF'], [], 'MANAGER', 'MANAGER'],
    [['STAFF'], [], 'MEMBER', 'MEMBER'],
    [['STAFF'], [], 'VIEWER', 'MEMBER'],
    [['DEPARTMENT_USER'], [], null, 'MEMBER'],
  ])('roles %j perms %j wsRole %s → %s (same as changeStatus)', (roles, perms, ws, tier) => {
    expect(statusChangeTier(roles as string[], perms as string[], ws as string | null)).toBe(tier);
  });
  it('dashboard WHERE: elevated / tasks.update → unrestricted (caller adds access scope); manager → OWNER/MANAGER membership; others → none', () => {
    expect(reviewableTaskWhere('u', ['SUPER_USER'], [])).toEqual({});
    expect(reviewableTaskWhere('u', ['STAFF'], ['tasks.update'])).toEqual({});
    expect(reviewableTaskWhere('u', ['STAFF'], [])).toEqual({ workspace: { members: { some: { userId: 'u', roleInWorkspace: { in: ['OWNER', 'MANAGER'] } } } } });
  });
  it('a task creator / assignee who is a plain member is not counted as a reviewer', () => {
    // MEMBER tier cannot review regardless of being creator or assignee — the WHERE only
    // admits OWNER/MANAGER memberships, never createdById / assigneeId.
    expect(JSON.stringify(reviewableTaskWhere('u', ['STAFF'], []))).not.toMatch(/createdById|assigneeId/);
  });
});

describe('Task request approval eligibility', () => {
  it.each([
    [['SUPER_USER'], null, true, true],      // elevated may approve any, even own (existing rule)
    [['STAFF'], 'OWNER', false, true],
    [['STAFF'], 'MANAGER', false, true],
    [['STAFF'], 'MANAGER', true, false],     // never own request
    [['STAFF'], 'MEMBER', false, false],
    [['STAFF'], 'VIEWER', false, false],
    [['STAFF'], null, false, false],
  ])('roles %j member %s creator %s → %s', (roles, member, creator, ok) => {
    expect(canApproveTaskRequest(roles as string[], member as string | null, creator as boolean)).toBe(ok);
  });
  it('dashboard WHERE mirrors it', () => {
    expect(approvableTaskWhere('u', ['SUPER_ADMIN'])).toEqual({});
    expect(approvableTaskWhere('u', ['STAFF'])).toEqual({ createdById: { not: 'u' }, workspace: { members: { some: { userId: 'u', roleInWorkspace: { in: ['OWNER', 'MANAGER'] } } } } });
  });
});
