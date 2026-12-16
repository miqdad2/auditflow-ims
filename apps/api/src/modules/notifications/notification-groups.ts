/**
 * Presentation groups for stored notification categories (Notifications redesign).
 *
 * The stored `category` is never changed; these maps only decide which inbox tab and
 * which personal preference a category belongs to. They mirror the existing frontend
 * CATEGORY_GROUP mapping (features/notifications/notification-helpers.ts), extended with
 * the task categories that were added later (approvals, review, reopen …).
 */

export const INBOX_TABS = ['tasks', 'documents', 'issues', 'expiry', 'requests'] as const;
export type InboxTab = (typeof INBOX_TABS)[number];

export const TAB_CATEGORIES: Record<InboxTab, string[]> = {
  tasks: [
    'TASK_ASSIGNED', 'TASK_OVERDUE', 'TASK_REJECTED', 'TASK_DUE_SOON', 'TASK_WAITING_REVIEW',
    'TASK_COMPLETED', 'TASK_CANCELLED', 'TASK_REOPENED',
    'TASK_APPROVAL_APPROVED', 'TASK_APPROVAL_RETURNED', 'TASK_APPROVAL_REJECTED', 'MENTION',
  ],
  documents: ['DOCUMENT_APPROVED', 'DOCUMENT_REJECTED', 'DOCUMENT_REVIEW_PENDING'],
  issues: [
    'NCR_ASSIGNED', 'NCR_VERIFIED', 'NCR_REJECTED', 'NCR_WAITING_VERIFICATION',
    'EVIDENCE_SUBMITTED', 'EVIDENCE_APPROVED', 'EVIDENCE_REJECTED', 'CHECKLIST_ASSIGNMENT',
  ],
  expiry: ['FILE_EXPIRING', 'FILE_EXPIRED', 'FILE_RENEWED'],
  // "Someone needs your approval": task approval requests (+ legacy update requests).
  requests: ['TASK_PENDING_APPROVAL', 'REQUEST_UPDATE'],
};

/** Personal preference groups. Same as the tabs, except mentions are their own switch. */
export const PREF_GROUPS = ['tasks', 'documents', 'issues', 'expiry', 'requests', 'mentions'] as const;
export type PrefGroup = (typeof PREF_GROUPS)[number];

export function prefGroupOf(category: string): PrefGroup | null {
  if (category === 'MENTION') return 'mentions';
  for (const t of INBOX_TABS) if (TAB_CATEGORIES[t].includes(category)) return t;
  return null; // membership / system notifications are not optional
}

/**
 * Critical = severity ERROR or CRITICAL — the rule the Notifications page already used
 * for its Critical filter and red marker. Critical notifications ignore preferences.
 */
export const CRITICAL_SEVERITIES = ['ERROR', 'CRITICAL'];
export const isCritical = (severity: string) => CRITICAL_SEVERITIES.includes(severity);
