/**
 * Single source of task review / approval eligibility (release blocker fix).
 *
 * Used by TasksService (the workflow that actually authorises the action) AND by the
 * dashboards (counts of work a user may act on), so a dashboard count can never describe
 * a different rule than the one the server enforces.
 *
 * Completion review (task in WAITING_REVIEW → COMPLETED / REJECTED), from changeStatus():
 *   tier ELEVATED = a business-elevated role OR the `tasks.update` permission
 *   tier MANAGER  = workspace member with role OWNER or MANAGER
 *   tier MEMBER   = everyone else (creator / assignee / member) — cannot review
 *   The tier's allowed transitions come from TASK_STATUS_TRANSITIONS (shared package).
 *   There is no self-review restriction in the existing workflow.
 *
 * Task request approval (approvalStatus PENDING → APPROVED / RETURNED / REJECTED),
 * from assertApprovalReviewerAccess():
 *   elevated role → any task; else workspace OWNER / MANAGER, never their own request.
 */
import { TASK_STATUS_TRANSITIONS } from '@auditflow/shared';

export const TASK_ELEVATED_ROLES = ['SUPER_ADMIN', 'IT_ADMIN', 'ISO_MANAGER', 'QHSE_USER', 'SUPER_USER'];
const MANAGER_WS_ROLES = ['OWNER', 'MANAGER'] as const;

export type StatusChangeTier = 'ELEVATED' | 'MANAGER' | 'MEMBER';

export function isTaskElevated(roles: string[]): boolean {
  return roles.some((r) => TASK_ELEVATED_ROLES.includes(r));
}

/** Tier used by changeStatus() for its transition map. */
export function statusChangeTier(roles: string[], perms: string[], wsRole?: string | null): StatusChangeTier {
  if (isTaskElevated(roles) || perms.includes('tasks.update')) return 'ELEVATED';
  if (wsRole && (MANAGER_WS_ROLES as readonly string[]).includes(wsRole)) return 'MANAGER';
  return 'MEMBER';
}

/** Whether a tier may complete or return a task that is awaiting review. */
export function tierCanReview(tier: StatusChangeTier): boolean {
  const next = TASK_STATUS_TRANSITIONS[tier]?.WAITING_REVIEW ?? [];
  return next.includes('COMPLETED') || next.includes('REJECTED');
}

/**
 * Prisma WHERE fragment: tasks whose completion review this actor is permitted to perform
 * (status is NOT included — callers add status WAITING_REVIEW and their access scope).
 * null = the actor cannot review any task.
 */
export function reviewableTaskWhere(actorId: string, roles: string[], perms: string[]): Record<string, unknown> | null {
  if (tierCanReview(statusChangeTier(roles, perms))) return {};
  const wsRoles = MANAGER_WS_ROLES.filter((r) => tierCanReview(statusChangeTier([], [], r)));
  if (wsRoles.length === 0) return null;
  return { workspace: { members: { some: { userId: actorId, roleInWorkspace: { in: [...wsRoles] } } } } };
}

/** Approval decision rule (mirrors assertApprovalReviewerAccess). */
export function canApproveTaskRequest(roles: string[], memberRole: string | null | undefined, isCreator: boolean): boolean {
  if (isTaskElevated(roles)) return true;
  if (!memberRole || !(MANAGER_WS_ROLES as readonly string[]).includes(memberRole)) return false;
  return !isCreator;
}

/** Prisma WHERE fragment: pending task requests this actor may approve (status not included). */
export function approvableTaskWhere(actorId: string, roles: string[]): Record<string, unknown> {
  if (isTaskElevated(roles)) return {};
  return {
    createdById: { not: actorId },
    workspace: { members: { some: { userId: actorId, roleInWorkspace: { in: [...MANAGER_WS_ROLES] } } } },
  };
}
