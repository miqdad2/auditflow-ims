'use client';

/**
 * Notifications redesign — presentation helpers. Stored categories are never changed;
 * these maps only choose an icon, a tone and a context-specific action label.
 * Tab membership mirrors apps/api/src/modules/notifications/notification-groups.ts.
 */
import {
  Bell, CalendarX, CalendarClock, CalendarCheck, ClipboardCheck, ClipboardList, SquareCheckBig,
  RotateCcw, ClockAlert, Clock, CircleCheck, CircleSlash, FileText, FileX, TriangleAlert,
  MessageSquareText, MessageSquareMore, Users, ShieldCheck, type LucideIcon,
} from 'lucide-react';

export interface InboxItem {
  id: string;
  category: string;
  severity: string;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
  deepLink: string | null;
  readAt: string | null;
  createdAt: string;
  critical: boolean;
}

export interface InboxPage {
  items: InboxItem[];
  hasMore: boolean;
  nextCursor: string | null;
  counts: { total: number; unread: number; criticalUnread: number };
  workspaces: Array<{ id: string; name: string }>;
  hasGeneral: boolean;
}

export type InboxTab = 'all' | 'unread' | 'critical' | 'tasks' | 'documents' | 'issues' | 'expiry' | 'requests';
export const TABS: Array<{ key: InboxTab; label: string }> = [
  { key: 'all', label: 'All' }, { key: 'unread', label: 'Unread' }, { key: 'critical', label: 'Critical' },
  { key: 'tasks', label: 'Tasks' }, { key: 'documents', label: 'Documents' }, { key: 'issues', label: 'Issues' },
  { key: 'expiry', label: 'Expiry' }, { key: 'requests', label: 'Requests' },
];

const TAB_CATEGORIES: Record<Exclude<InboxTab, 'all' | 'unread' | 'critical'>, string[]> = {
  tasks: ['TASK_ASSIGNED', 'TASK_OVERDUE', 'TASK_REJECTED', 'TASK_DUE_SOON', 'TASK_WAITING_REVIEW', 'TASK_COMPLETED', 'TASK_CANCELLED', 'TASK_REOPENED', 'TASK_APPROVAL_APPROVED', 'TASK_APPROVAL_RETURNED', 'TASK_APPROVAL_REJECTED', 'MENTION'],
  documents: ['DOCUMENT_APPROVED', 'DOCUMENT_REJECTED', 'DOCUMENT_REVIEW_PENDING'],
  issues: ['NCR_ASSIGNED', 'NCR_VERIFIED', 'NCR_REJECTED', 'NCR_WAITING_VERIFICATION', 'EVIDENCE_SUBMITTED', 'EVIDENCE_APPROVED', 'EVIDENCE_REJECTED', 'CHECKLIST_ASSIGNMENT'],
  expiry: ['FILE_EXPIRING', 'FILE_EXPIRED', 'FILE_RENEWED'],
  requests: ['TASK_PENDING_APPROVAL', 'REQUEST_UPDATE'],
};
export const isCriticalSeverity = (s: string) => s === 'ERROR' || s === 'CRITICAL';

/** Client-side copy of the server filter, used only to decide whether a live notification belongs in the current view. */
export function matchesView(n: InboxItem, tab: InboxTab, ws: string, q: string): boolean {
  if (tab === 'unread' && n.readAt) return false;
  if (tab === 'critical' && !n.critical) return false;
  if (tab !== 'all' && tab !== 'unread' && tab !== 'critical' && !TAB_CATEGORIES[tab].includes(n.category)) return false;
  if (ws === 'none' ? n.workspaceId !== null : ws && n.workspaceId !== ws) return false;
  if (q) { const l = q.toLowerCase(); if (![n.title, n.message, n.workspaceName ?? ''].some((t) => t.toLowerCase().includes(l))) return false; }
  return true;
}

// ── Icons, tones and actions ─────────────────────────────────────────────────

export type Tone = 'red' | 'amber' | 'blue' | 'purple' | 'green' | 'slate' | 'gray';
export const TONE: Record<Tone, { bg: string; fg: string }> = {
  red:    { bg: '#FCE7E9', fg: '#C51B28' },
  amber:  { bg: '#FFF1D4', fg: '#96610A' },
  blue:   { bg: '#E7EFFA', fg: '#42668D' },
  purple: { bg: '#EEEBFA', fg: '#6555A0' },
  green:  { bg: '#E5F5ED', fg: '#198C70' },
  slate:  { bg: '#EAEFF5', fg: '#4F6378' },
  gray:   { bg: '#EEF1F4', fg: '#5B6270' },
};

interface Kind { icon: LucideIcon; tone: Tone; action: string }
const KIND: Record<string, Kind> = {
  FILE_EXPIRED:            { icon: CalendarX,         tone: 'red',    action: 'Review file' },
  FILE_EXPIRING:           { icon: CalendarClock,     tone: 'amber',  action: 'Review file' },
  FILE_RENEWED:            { icon: CalendarCheck,     tone: 'green',  action: 'View file' },
  DOCUMENT_REVIEW_PENDING: { icon: ClipboardCheck,    tone: 'purple', action: 'Review document' },
  DOCUMENT_APPROVED:       { icon: FileText,          tone: 'green',  action: 'View document' },
  DOCUMENT_REJECTED:       { icon: FileX,             tone: 'amber',  action: 'View document' },
  TASK_ASSIGNED:           { icon: SquareCheckBig,    tone: 'blue',   action: 'Open task' },
  TASK_REOPENED:           { icon: SquareCheckBig,    tone: 'blue',   action: 'Open task' },
  TASK_WAITING_REVIEW:     { icon: ClipboardCheck,    tone: 'blue',   action: 'Review task' },
  TASK_DUE_SOON:           { icon: Clock,             tone: 'amber',  action: 'Open task' },
  TASK_OVERDUE:            { icon: ClockAlert,        tone: 'red',    action: 'Open task' },
  TASK_REJECTED:           { icon: RotateCcw,         tone: 'amber',  action: 'Open task' },
  TASK_COMPLETED:          { icon: CircleCheck,       tone: 'green',  action: 'Open task' },
  TASK_CANCELLED:          { icon: CircleSlash,       tone: 'gray',   action: 'Open task' },
  TASK_APPROVAL_APPROVED:  { icon: CircleCheck,       tone: 'green',  action: 'Open task' },
  TASK_APPROVAL_RETURNED:  { icon: RotateCcw,         tone: 'amber',  action: 'Open task' },
  TASK_APPROVAL_REJECTED:  { icon: CircleSlash,       tone: 'amber',  action: 'Open task' },
  TASK_PENDING_APPROVAL:   { icon: ClipboardList,     tone: 'amber',  action: 'Review request' },
  REQUEST_UPDATE:          { icon: MessageSquareMore, tone: 'amber',  action: 'Open task' },
  NCR_ASSIGNED:            { icon: TriangleAlert,     tone: 'amber',  action: 'View issue' },
  NCR_VERIFIED:            { icon: TriangleAlert,     tone: 'amber',  action: 'View issue' },
  NCR_REJECTED:            { icon: TriangleAlert,     tone: 'amber',  action: 'View issue' },
  NCR_WAITING_VERIFICATION:{ icon: ShieldCheck,       tone: 'amber',  action: 'View issue' },
  EVIDENCE_SUBMITTED:      { icon: FileText,          tone: 'purple', action: 'Open' },
  EVIDENCE_APPROVED:       { icon: FileText,          tone: 'green',  action: 'Open' },
  EVIDENCE_REJECTED:       { icon: FileX,             tone: 'amber',  action: 'Open' },
  CHECKLIST_ASSIGNMENT:    { icon: ClipboardList,     tone: 'blue',   action: 'Open' },
  MENTION:                 { icon: MessageSquareText, tone: 'slate',  action: 'View comment' },
  MEMBER_ADDED:            { icon: Users,             tone: 'gray',   action: 'Open workspace' },
  MEMBER_ROLE_CHANGED:     { icon: Users,             tone: 'gray',   action: 'Open workspace' },
  MEMBER_REMOVED:          { icon: Users,             tone: 'gray',   action: 'Open' },
};
export const kindOf = (category: string): Kind => KIND[category] ?? { icon: Bell, tone: 'gray', action: 'Open' };

/**
 * Destination for a notification: the stored deep link when present (historical /action-center
 * links are handled by that retired route's redirect), else the same entity fallbacks the page
 * used before. 'resolve-task' = look up the task's workspace first.
 */
export function destinationOf(n: InboxItem): string | 'resolve-task' | null {
  if (n.deepLink) return n.deepLink;
  if (!n.entityId) return null;
  if (n.entityType === 'TASK') return n.workspaceId ? `/workspaces/${n.workspaceId}?task=${n.entityId}` : 'resolve-task';
  if (n.entityType === 'DOCUMENT') return `/documents/${n.entityId}`;
  if (n.entityType === 'NCR_CAPA') return n.workspaceId ? `/workspaces/${n.workspaceId}?ncr=${n.entityId}` : '/ncr-capa';
  if (n.entityType === 'WORKSPACE') return `/workspaces/${n.entityId}`;
  return null;
}

// ── Kuwait dates (UTC+3, no DST) ────────────────────────────────────────────────

const KW = 3 * 3600_000;
export const kwYmd = (iso: string | number) => new Date(new Date(iso).getTime() + KW).toISOString().slice(0, 10);
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kuwait', hour: 'numeric', minute: '2-digit', hour12: true });
const FULL = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtTime = (iso: string) => TIME.format(new Date(iso));
export const fmtFull = (iso: string) => `${FULL.format(new Date(iso))} (Kuwait time)`;
export function dayHeading(ymd: string, now = Date.now()): string {
  const today = kwYmd(now);
  const yesterday = kwYmd(now - 86_400_000);
  if (ymd === today) return 'Today';
  if (ymd === yesterday) return 'Yesterday';
  const p = Object.fromEntries(DAY.formatToParts(new Date(`${ymd}T00:00:00Z`)).map((x) => [x.type, x.value]));
  return `${p.weekday}, ${p.day} ${p.month} ${p.year}`;
}
