'use client';

import {
  useState, useEffect, useCallback, useRef, createElement, FormEvent,
} from 'react';
import {
  X, Loader2, Pencil, Trash2, Check, AlertCircle, MoreHorizontal, RefreshCw, Info,
  ChevronUp, ChevronDown, Maximize2, Minimize2, PanelRight, CalendarDays, Plus, History,
  SendHorizontal, UserRound, ShieldAlert, FileQuestion, CircleDot,
  type LucideIcon,
} from 'lucide-react';
import { apiGet, apiPatchAuth, apiPostAuth, apiDeleteAuth, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { StatusBadge } from '@/components/status-badge';
import { Avatar, avatarInitials, STATUS_UI, taskListIcon } from './workspace-tasks-ui';
import { FileAttachmentSection } from '@/features/file-attachments/file-attachment-section';
import { useAutosave } from '@/hooks/use-autosave';
import type { TaskDetail, TaskComment, ActivityEvent, TaskSummary, LinkedRecord } from './types';
import { Link2, Link2Off } from 'lucide-react';
import {
  TASK_STATUS_TRANSITIONS,
  STATUS_CONFIRM_CONFIG,
  TASK_STATUS_DISPLAY_NAMES, ALL_TASK_STATUSES, SENSITIVE_TARGET_STATUSES,
  MEMBER_STATUS_ACTION_LABELS,
  type StatusTier,
} from '@/lib/task-status';
import { TaskBadgeSelect, type BadgeOption } from '@/components/task-badge-select';

function PriorityIcon({ level, color }: { level: number; color: string }) {
  return (
    <span aria-hidden className="flex h-[13px] items-end gap-[2px]">
      {[5, 9, 13].map((h, i) => (
        <span key={h} className="w-[3px] rounded-[1px]" style={{ height: h, backgroundColor: i < level ? color : '#C9CED6' }} />
      ))}
    </span>
  );
}

// Same four priority values as before; Unit 72 panel styling (neutral control + bars icon).
const PRIORITY_OPTIONS: BadgeOption[] = [
  { value: 'LOW',      label: 'Low',      bg: '#F0F2F5', color: 'var(--dash-text)',      icon: <PriorityIcon level={1} color="var(--dash-icon)" /> },
  { value: 'MEDIUM',   label: 'Medium',   bg: '#F0F2F5', color: 'var(--dash-text)',      icon: <PriorityIcon level={2} color="var(--dash-icon)" /> },
  { value: 'HIGH',     label: 'High',     bg: '#F0F2F5', color: 'var(--dash-amber-text)', icon: <PriorityIcon level={3} color="var(--dash-amber-text)" /> },
  { value: 'CRITICAL', label: 'Critical', bg: '#F0F2F5', color: 'var(--dash-red-text)',   icon: <PriorityIcon level={3} color="var(--dash-red-text)" /> },
];

/** Status presentation for the panel control — same labels/colours as the Tasks table. */
function statusOptionStyle(status: string): Pick<BadgeOption, 'bg' | 'color' | 'icon'> {
  const s = STATUS_UI[status];
  if (!s) return { bg: 'var(--dash-gray-soft)', color: 'var(--dash-gray-text)', icon: <CircleDot aria-hidden className="h-[16px] w-[16px]" /> };
  const Icon = s.icon;
  if (status === 'COMPLETED') {
    return { bg: 'var(--dash-green-soft)', color: 'var(--chart-completed)', icon: <Icon aria-hidden className="h-[17px] w-[17px]" style={{ fill: 'var(--chart-completed)', color: 'white' }} strokeWidth={2.4} /> };
  }
  return { bg: s.bg ?? 'var(--dash-gray-soft)', color: s.fg, icon: <Icon aria-hidden className="h-[16px] w-[16px]" strokeWidth={2} /> };
}

const KW_DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric' });
const KW_DATETIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
const fmtKwDate = (iso: string) => KW_DATE.format(new Date(iso));
const fmtKwDateTime = (iso: string) => KW_DATETIME.format(new Date(iso)).replace(/\b(am|pm)\b/, (m) => m.toUpperCase());

export interface TaskPanelNavigation {
  /** 1-based position in the active, already-authorised collection shown in the table. */
  index: number;
  total: number;
  /** 'file' when stepping through the file-granular expiry review. */
  noun: 'task' | 'file';
  onPrev?: () => void;
  onNext?: () => void;
}

export interface TaskPanelMenuAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
}

/** Task-list glyph from the shared keyword map (presentation only). */
function TaskListGlyph({ name }: { name: string }) {
  return createElement(taskListIcon(name, false), { 'aria-hidden': true, className: 'h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]', strokeWidth: 1.8 });
}

/** Docked side panel from this width up (Unit 72); overlay below it and when expanded. */
const DOCK_QUERY = '(min-width: 1280px)';

const ELEVATED_ROLES = ['SUPER_ADMIN', 'IT_ADMIN', 'ISO_MANAGER', 'QHSE_USER', 'SUPER_USER'];

function SaveIndicator({ status }: { status: 'idle'|'saving'|'saved'|'error' }) {
  if (status === 'idle') return null;
  if (status === 'saving') return (
    <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
      <Loader2 className="h-3 w-3 animate-spin" /> Saving…
    </span>
  );
  if (status === 'saved') return (
    <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--state-success)' }}>
      <Check className="h-3 w-3" /> Saved
    </span>
  );
  return (
    <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--state-error)' }}>
      <AlertCircle className="h-3 w-3" /> Save failed
    </span>
  );
}

interface UserOption { id: string; fullName: string; }
interface ListOption  { id: string; name: string; }

interface Props {
  taskId: string;
  onClose: () => void;
  onUpdated: (task: TaskSummary) => void;
  onDeleted?: () => void;
  externalUpdateKey?: number;
  linkedRecordsUpdateKey?: number;
  /** When set, Files section shows an alert note and scrolls to the matching file */
  highlightFileId?: string;
  /** Unit 72 — previous/next within the active task (or expiry-file) collection. */
  navigation?: TaskPanelNavigation | null;
  /** Unit 72 — wide (overlay) presentation; state lives in the parent so it survives task switches. */
  expanded?: boolean;
  onToggleExpand?: () => void;
  /** Unit 72 — the parent's existing row actions (copy link, duplicate, delete…). */
  menuActions?: TaskPanelMenuAction[];
  /** Opens the workspace Documents tab ("Store official records in Documents"). */
  onOpenDocuments?: () => void;
  /** Attachment upload/renew/edit/delete — lets the page refresh expiry summaries. */
  onAttachmentsChanged?: () => void;
}

export function TaskDetailPanel({
  taskId, onClose, onUpdated, externalUpdateKey, linkedRecordsUpdateKey, highlightFileId,
  navigation, expanded = false, onToggleExpand, menuActions = [], onOpenDocuments, onAttachmentsChanged,
}: Props) {
  const { token, user } = useAuth();

  // ── Core data ────────────────────────────────────────────────────────────
  const [task,     setTask]     = useState<TaskDetail | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [loadError, setLoadError] = useState<'none' | 'notfound' | 'forbidden' | 'failed'>('none');
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const dueInputRef = useRef<HTMLInputElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const [isWide, setIsWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(DOCK_QUERY).matches);
  const docked = isWide && !expanded;
  const [linkedRecords, setLinkedRecords] = useState<LinkedRecord[]>([]);
  const [linkedLoading, setLinkedLoading] = useState(true);

  // Add Link modal state
  const [showAddLink, setShowAddLink]           = useState(false);
  const [addLinkType, setAddLinkType]           = useState('TASK');
  const [addLinkSearch, setAddLinkSearch]       = useState('');
  const [addLinkResults, setAddLinkResults]     = useState<{ id: string; title: string }[]>([]);
  const [addLinkSelected, setAddLinkSelected]   = useState<string | null>(null);
  const [addLinkSearching, setAddLinkSearching] = useState(false);
  const [addLinkSubmitting, setAddLinkSubmitting] = useState(false);
  const [addLinkError, setAddLinkError]         = useState('');

  // ── Users + task lists for dropdowns ─────────────────────────────────────
  const [userOptions, setUserOptions] = useState<UserOption[]>([]);
  const [listOptions, setListOptions] = useState<ListOption[]>([]);

  // ── Editable fields ───────────────────────────────────────────────────────
  const [draftTitle, setDraftTitle]         = useState('');
  const [editingTitle, setEditingTitle]     = useState(false);
  const [draftDesc, setDraftDesc]           = useState('');
  const [editingDesc, setEditingDesc]       = useState(false);

  // ── Conflict ─────────────────────────────────────────────────────────────
  const [conflict, setConflict] = useState(false);
  const isDirtyRef = useRef(false); // true when user has unsaved local edits

  // ── Status select + confirmation dialog ──────────────────────────────────
  // displayStatus drives the select's visible value independently from task.status.
  // On sensitive selections it shows the pending value until modal resolves.
  const [displayStatus,  setDisplayStatus]  = useState('');
  const [pendingStatus,  setPendingStatus]  = useState<string | null>(null);
  const [statusReason,   setStatusReason]   = useState('');
  const [statusChanging, setStatusChanging] = useState(false);
  const [statusError,    setStatusError]    = useState('');

  // ── Priority saving state ─────────────────────────────────────────────────
  const [prioritySaving, setPrioritySaving] = useState(false);

  // ── Approval workflow state (Unit 63.1) ──────────────────────────────────
  const [approvalLoading,  setApprovalLoading]  = useState(false);
  const [approvalError,    setApprovalError]    = useState('');
  const [approvalReviewNote, setApprovalReviewNote] = useState('');
  const [approvalAction,   setApprovalAction]   = useState<'return' | 'reject' | null>(null);

  // ── Comments ─────────────────────────────────────────────────────────────
  const [newComment,      setNewComment]      = useState('');
  const [commentLoading,  setCommentLoading]  = useState(false);
  const [editingCmt,      setEditingCmt]      = useState<string | null>(null);
  const [editCmtBody,     setEditCmtBody]     = useState('');
  const [cmtMenuOpen,     setCmtMenuOpen]     = useState<string | null>(null);
  const [commentError,    setCommentError]    = useState('');

  // ── Permissions ───────────────────────────────────────────────────────────
  const canUpdate  = user?.permissions?.includes('tasks.update')  ?? false;
  const isElevated = (user?.roles as string[] | undefined)?.some((r) => ELEVATED_ROLES.includes(r)) ?? false;
  // Permanent deletion (SUPER_ADMIN only, backend-enforced) is offered from the page's task menu.
  // isLocked: non-elevated users cannot edit COMPLETED/CANCELLED task fields (title/description/assignee)
  // Status changes are still possible via the controlled action UI for authorized users.
  const isLocked  = task ? ['COMPLETED', 'CANCELLED'].includes(task.status) && !isElevated : false;
  // Assignee check: the logged-in user is the task assignee
  const isAssignee = !!task && task.assigneeId === user?.id;
  // Upload eligibility: elevated/managers (via tasks.update) OR the task's assignee can upload supporting files.
  // Assignee upload uses project.read permission (already available); no tasks.update required.
  const canUploadTaskFile = (canUpdate || isAssignee) && !isLocked;

  // Determine role tier for transition map
  const wsRole    = (task as { myRole?: string } | null)?.myRole ?? null;
  const isWsOwnerOrManager = wsRole === 'OWNER' || wsRole === 'MANAGER';
  // Assignees without elevated/update permissions use MEMBER tier (limited transitions: TODO→IN_PROGRESS, IN_PROGRESS→WAITING_REVIEW, REJECTED→IN_PROGRESS)
  const statusTier: StatusTier = isElevated || canUpdate ? 'ELEVATED' : isWsOwnerOrManager ? 'MANAGER' : 'MEMBER';

  // Approval workflow (Unit 63.1)
  const isCreator   = !!task && task.createdById === user?.id;
  const isReviewer  = isElevated || isWsOwnerOrManager;
  const approvalStatus = task?.approvalStatus ?? 'APPROVED';

  // Valid next statuses for the current task status + role
  const validNextStatuses: string[] = task
    ? (TASK_STATUS_TRANSITIONS[statusTier][task.status] ?? [])
    : [];

  // Sync displayStatus whenever the server-committed status changes
  useEffect(() => {
    if (task?.status) setDisplayStatus(task.status);
  }, [task?.status]);

  // Options shown in the dropdown:
  // • ELEVATED / canUpdate: full control
  // • Assignee (isAssignee) without canUpdate: limited transitions via MEMBER tier
  // • Viewer / non-assignee without canUpdate: no dropdown (static badge)
  const canChangeStatus = canUpdate || isAssignee;
  const dropdownOptions: string[] = !canChangeStatus ? [] : isElevated
    ? [...ALL_TASK_STATUSES]
    : task
      ? [task.status, ...validNextStatuses.filter((s) => s !== task.status)]
      : [];

  // Convert to BadgeOption[] for TaskBadgeSelect.
  // Unit 62: for MEMBER tier, use action-oriented labels for transition targets
  // ("Mark Work Complete" instead of "AWAITING REVIEW"; "Start Work" instead of "IN PROGRESS").
  // The current status shows its display name; only transition targets get action labels.
  const statusDropdownOptions: BadgeOption[] = dropdownOptions.map((s) => {
    const isCurrent = s === task?.status;
    let label: string;
    if (!isCurrent && statusTier === 'MEMBER' && MEMBER_STATUS_ACTION_LABELS[s]) {
      label = MEMBER_STATUS_ACTION_LABELS[s];
    } else {
      label = STATUS_UI[s]?.label ?? TASK_STATUS_DISPLAY_NAMES[s] ?? s;
    }
    return { value: s, label, ...statusOptionStyle(s) };
  });

  // ── Load ──────────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError('none');
    try {
      const [t, c, a] = await Promise.all([
        apiGet<TaskDetail>(`/tasks/${taskId}`, token),
        apiGet<TaskComment[]>(`/tasks/${taskId}/comments`, token),
        apiGet<ActivityEvent[]>(`/tasks/${taskId}/activity`, token),
      ]);
      setTask(t);
      setComments(c);
      setActivity(a);
      setDraftTitle(t.title);
      setDraftDesc(t.description ?? '');
    } catch (err) {
      // Never show stale or empty details for a failed load — say what happened.
      const code = err instanceof ApiError ? err.statusCode : 0;
      setTask(null);
      setLoadError(code === 404 ? 'notfound' : code === 403 ? 'forbidden' : 'failed');
    }
    finally { setLoading(false); }
  }, [taskId, token]);

  useEffect(() => { void load(); }, [load]);

  // Load dropdown options after task loads
  useEffect(() => {
    if (!token || !task) return;
    // Load eligible assignees: workspace members with MEMBER|MANAGER|OWNER role only
    // Falls back to empty list (no assignment UI) if the endpoint is unavailable.
    apiGet<UserOption[]>(`/workspaces/${task.workspaceId}/members/eligible`, token)
      .then(setUserOptions)
      .catch(() => {});
    apiGet<{ taskLists: ListOption[] }>(`/workspaces/${task.workspaceId}`, token)
      .then((ws) => setListOptions(ws.taskLists))
      .catch(() => {});
  }, [token, task?.workspaceId]);

  // ── Layout mode: docked beside the table (wide screens) or overlay ───────────
  useEffect(() => {
    const mq = window.matchMedia(DOCK_QUERY);
    const onChange = () => setIsWide(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (docked) root.dataset.taskDock = 'open';
    else delete root.dataset.taskDock;
    return () => { delete root.dataset.taskDock; };
  }, [docked]);
  // Overlay mode locks page scroll behind the panel.
  useEffect(() => {
    if (docked) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [docked]);

  // ── Header "…" menu: outside click / Escape ──────────────────────────────────
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  // ── External update (socket) ──────────────────────────────────────────────
  useEffect(() => {
    if (externalUpdateKey === undefined || externalUpdateKey === 0) return;
    if (isDirtyRef.current) {
      setConflict(true);
    } else {
      void load();
    }
  }, [externalUpdateKey, load]);

  // ── Autosave for description ──────────────────────────────────────────────
  const saveDesc = useCallback(async () => {
    if (!task || !token) return;
    const updated = await apiPatchAuth<TaskSummary>(`/tasks/${task.id}`, { description: draftDesc }, token);
    setTask((prev) => prev ? { ...prev, description: draftDesc } : null);
    onUpdated(updated);
    isDirtyRef.current = false;
  }, [task, token, draftDesc, onUpdated]);

  const { status: descSaveStatus, schedule: scheduleDescSave, flush: flushDesc } = useAutosave(saveDesc, 1500);

  // ── Leaving the task (close / previous / next) ────────────────────────────────
  async function leave(go: () => void) {
    if (newComment.trim() && !confirm('Discard your unsent comment?')) return;
    if (editingDesc) await flushDesc().catch(() => {});
    go();
  }

  // Escape closes the panel unless a field, menu or dialog is handling it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || pendingStatus) return;
      if (menuOpen) { setMenuOpen(false); return; }
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      if (document.querySelector('[role="listbox"]')) return;
      void leave(onClose);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // ── Instant field save (non-status fields only) ───────────────────────────
  async function saveField(patch: Partial<Pick<TaskSummary, 'priority' | 'assigneeId' | 'dueDate' | 'taskListId'>> & { stopRecurrence?: boolean }) {
    if (!task || !token) return;
    try {
      const updated = await apiPatchAuth<TaskSummary>(`/tasks/${task.id}`, patch, token);
      setTask((prev) => prev ? { ...prev, ...updated } : null);
      onUpdated(updated);
    } catch { /* ignore */ }
  }

  // ── Priority save with loading state ─────────────────────────────────────
  async function savePriority(priority: string) {
    if (!task || !token) return;
    const prev = task.priority;
    setPrioritySaving(true);
    try {
      const updated = await apiPatchAuth<TaskSummary>(`/tasks/${task.id}`, { priority }, token);
      setTask((p) => p ? { ...p, ...updated } : null);
      onUpdated(updated);
    } catch {
      // revert optimistically if task state already changed
      setTask((p) => p ? { ...p, priority: prev } : null);
    } finally {
      setPrioritySaving(false);
    }
  }

  // ── Status select handlers ────────────────────────────────────────────────

  function closeStatusDialog() {
    // Revert the select to the real committed status on cancel
    if (task?.status) setDisplayStatus(task.status);
    setPendingStatus(null);
    setStatusReason('');
    setStatusError('');
  }

  // Called from the <select> onChange. Decides immediate save vs. modal.
  function handleDropdownChange(newStatus: string) {
    if (!task || newStatus === task.status) return;
    // Show the selection immediately in the dropdown
    setDisplayStatus(newStatus);
    setStatusError('');
    if (SENSITIVE_TARGET_STATUSES.has(newStatus)) {
      // Requires confirmation (and possibly a reason)
      setPendingStatus(newStatus);
      setStatusReason('');
    } else {
      // Routine change — save immediately without modal
      void immediateStatusChange(newStatus);
    }
  }

  async function immediateStatusChange(newStatus: string) {
    if (!task || !token) return;
    setStatusChanging(true);
    try {
      const updated = await apiPatchAuth<TaskSummary>(`/tasks/${task.id}/status`, {
        newStatus,
        source:           'WORKSPACE_TASK_DRAWER',
        expectedUpdatedAt: task.updatedAt,
      }, token);
      setTask((prev) => prev ? { ...prev, ...updated } : null);
      onUpdated(updated);
      void apiGet<ActivityEvent[]>(`/tasks/${taskId}/activity`, token).then(setActivity).catch(() => {});
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to change status.';
      setDisplayStatus(task.status); // revert on failure
      if (msg.toLowerCase().includes('refresh') || msg.toLowerCase().includes('conflict')) {
        setConflict(true);
      }
      setStatusError(msg);
    } finally {
      setStatusChanging(false);
    }
  }

  async function confirmStatusChange() {
    if (!task || !token || !pendingStatus) return;
    const cfg = STATUS_CONFIRM_CONFIG[pendingStatus];
    if (cfg?.reasonRequired && !statusReason.trim()) {
      setStatusError('Please provide a reason before continuing.');
      return;
    }
    setStatusChanging(true);
    setStatusError('');
    try {
      const updated = await apiPatchAuth<TaskSummary>(`/tasks/${task.id}/status`, {
        newStatus:         pendingStatus,
        reason:            statusReason.trim() || undefined,
        source:            'WORKSPACE_TASK_DRAWER',
        expectedUpdatedAt: task.updatedAt,
      }, token);
      setTask((prev) => prev ? { ...prev, ...updated } : null);
      onUpdated(updated);
      setPendingStatus(null);
      setStatusReason('');
      setStatusError('');
      void apiGet<ActivityEvent[]>(`/tasks/${taskId}/activity`, token).then(setActivity).catch(() => {});
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to change status.';
      setDisplayStatus(task.status); // revert on failure
      if (msg.toLowerCase().includes('refresh') || msg.toLowerCase().includes('conflict')) {
        setConflict(true);
      }
      setStatusError(msg);
    } finally {
      setStatusChanging(false);
    }
  }

  // ── Approval action handlers (Unit 63.1) ─────────────────────────────────

  async function handleApproveTask(andComplete = false) {
    if (!task || !token) return;
    setApprovalLoading(true); setApprovalError('');
    try {
      const endpoint = andComplete ? `/tasks/${task.id}/approval/approve-complete` : `/tasks/${task.id}/approval/approve`;
      const updated = await apiPostAuth<TaskSummary>(endpoint, { reviewNote: approvalReviewNote.trim() || undefined }, token);
      setTask((p) => p ? { ...p, ...updated } : null);
      onUpdated(updated);
      setApprovalReviewNote('');
      void load();
    } catch (err: unknown) {
      setApprovalError(err instanceof Error ? err.message : 'Approval failed.');
    } finally { setApprovalLoading(false); }
  }

  async function handleApprovalWithNote(action: 'return' | 'reject') {
    if (!task || !token || !approvalReviewNote.trim()) {
      setApprovalError('A reason is required.');
      return;
    }
    setApprovalLoading(true); setApprovalError('');
    try {
      const updated = await apiPostAuth<TaskSummary>(`/tasks/${task.id}/approval/${action}`, { reviewNote: approvalReviewNote.trim() }, token);
      setTask((p) => p ? { ...p, ...updated } : null);
      onUpdated(updated);
      setApprovalAction(null);
      setApprovalReviewNote('');
      void load();
    } catch (err: unknown) {
      setApprovalError(err instanceof Error ? err.message : 'Action failed.');
    } finally { setApprovalLoading(false); }
  }

  async function handleResubmitTask() {
    if (!task || !token) return;
    setApprovalLoading(true); setApprovalError('');
    try {
      const updated = await apiPostAuth<TaskSummary>(`/tasks/${task.id}/approval/resubmit`, {}, token);
      setTask((p) => p ? { ...p, ...updated } : null);
      onUpdated(updated);
      void load();
    } catch (err: unknown) {
      setApprovalError(err instanceof Error ? err.message : 'Resubmit failed.');
    } finally { setApprovalLoading(false); }
  }

  async function saveTitle() {
    if (!task || !token || !draftTitle.trim()) { setEditingTitle(false); return; }
    if (draftTitle.trim() === task.title) { setEditingTitle(false); return; }
    try {
      const updated = await apiPatchAuth<TaskSummary>(`/tasks/${task.id}`, { title: draftTitle.trim() }, token);
      setTask((prev) => prev ? { ...prev, title: updated.title } : null);
      onUpdated(updated);
      isDirtyRef.current = false;
    } catch { /* ignore */ }
    finally { setEditingTitle(false); }
  }

  // Load linked records when switching to the linked tab
  useEffect(() => {
    if (!token) return;
    apiGet<LinkedRecord[]>(`/linked-records?sourceType=TASK&sourceId=${taskId}`, token)
      .then(setLinkedRecords)
      .catch(() => {})
      .finally(() => setLinkedLoading(false));
  }, [taskId, token]);

  // Reload linked records when remote change arrives (realtime event via parent)
  useEffect(() => {
    if (!linkedRecordsUpdateKey || !token) return;
    apiGet<LinkedRecord[]>(`/linked-records?sourceType=TASK&sourceId=${taskId}`, token)
      .then(setLinkedRecords)
      .catch(() => {});
  }, [linkedRecordsUpdateKey, taskId, token]);

  // ── Add Link handlers ─────────────────────────────────────────────────────
  async function handleSearchForLink() {
    if (!token || !task) return;
    setAddLinkSearching(true);
    setAddLinkResults([]);
    setAddLinkSelected(null);
    setAddLinkError('');
    try {
      const results = await apiGet<{ id: string; title: string }[]>(
        `/linked-records/search?workspaceId=${task.workspaceId}&targetType=${addLinkType}&q=${encodeURIComponent(addLinkSearch)}`,
        token,
      );
      setAddLinkResults(results);
      if (results.length === 0) setAddLinkError('No records found.');
    } catch { setAddLinkError('Search failed. Try again.'); }
    finally { setAddLinkSearching(false); }
  }

  async function handleCreateLink() {
    if (!token || !task || !addLinkSelected) return;
    setAddLinkSubmitting(true);
    setAddLinkError('');
    try {
      await apiPostAuth('/linked-records', {
        sourceType: 'TASK',
        sourceId: task.id,
        targetType: addLinkType,
        targetId: addLinkSelected,
      }, token);
      const records = await apiGet<LinkedRecord[]>(`/linked-records?sourceType=TASK&sourceId=${taskId}`, token);
      setLinkedRecords(records);
      setShowAddLink(false);
      setAddLinkSearch('');
      setAddLinkResults([]);
      setAddLinkSelected(null);
      setAddLinkError('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to add link';
      setAddLinkError(msg.toLowerCase().includes('already exists') ? 'This link already exists.' : msg);
    }
    finally { setAddLinkSubmitting(false); }
  }

  async function handleDeleteLink(id: string) {
    if (!token || !confirm('Remove this link?')) return;
    try {
      await apiDeleteAuth(`/linked-records/${id}`, token);
      setLinkedRecords((prev) => prev.filter((r) => r.id !== id));
    } catch { /* ignore */ }
  }

  // ── Comments ─────────────────────────────────────────────────────────────
  async function handleAddComment(e: FormEvent) {
    e.preventDefault();
    if (!token || !newComment.trim() || commentLoading) return;
    setCommentLoading(true);
    try {
      const c = await apiPostAuth<TaskComment>(`/tasks/${taskId}/comments`, { body: newComment.trim() }, token);
      setComments((prev) => [...prev, c]);
      setNewComment('');
      setCommentError('');
      if (commentRef.current) commentRef.current.style.height = '';
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : 'Your comment could not be posted.');
    }
    finally { setCommentLoading(false); }
  }

  async function handleEditComment(commentId: string) {
    if (!token || !editCmtBody.trim()) { setEditingCmt(null); return; }
    try {
      const updated = await apiPatchAuth<TaskComment>(`/tasks/${taskId}/comments/${commentId}`, { body: editCmtBody.trim() }, token);
      setComments((prev) => prev.map((c) => c.id === commentId ? { ...updated, updatedAt: updated.updatedAt ?? c.updatedAt } : c));
    } catch { /* ignore */ }
    finally { setEditingCmt(null); }
  }

  async function handleDeleteComment(commentId: string) {
    if (!confirm('Delete this comment?') || !token) return;
    try {
      await apiDeleteAuth(`/tasks/${taskId}/comments/${commentId}`, token);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch { /* ignore */ }
    finally { setCmtMenuOpen(null); }
  }

  // ── Presentation (Unit 72) ───────────────────────────────────────────────────
  const fieldsEditable = canUpdate && !isLocked;
  const noun = navigation?.noun ?? 'task';
  const isOverdue = !!task && !task.isReference && !!task.dueDate && new Date(task.dueDate) < new Date()
    && task.status !== 'COMPLETED' && task.status !== 'CANCELLED';

  const statusOptions: BadgeOption[] = task
    ? (statusDropdownOptions.length > 0
      ? statusDropdownOptions
      : [{ value: task.status, label: STATUS_UI[task.status]?.label ?? task.status, ...statusOptionStyle(task.status) }])
    : [];

  // Task history — only recorded data: task timestamps + the task's activity events.
  type HistoryRow = { key: string; icon: LucideIcon; title: string; actor?: string; at: string; detail?: React.ReactNode };
  const historyRows: HistoryRow[] = [];
  if (task) {
    const createdEvt = activity.find((a) => a.action === 'CREATED');
    const events = [...activity].filter((a) => a.action !== 'CREATED').reverse();
    const statusName = (s?: string) => (s ? STATUS_UI[s]?.label ?? s : '—');
    historyRows.push({ key: 'modified', icon: Pencil, title: 'Last modified', at: task.updatedAt });
    for (const a of events) {
      if (a.action === 'STATUS_CHANGED' && a.metadata?.newStatus) {
        historyRows.push({
          key: a.id, icon: History, title: 'Status changed', actor: a.actor?.fullName, at: a.createdAt,
          detail: (
            <>
              {statusName(a.metadata.previousStatus)} → {statusName(a.metadata.newStatus)}
              {a.metadata.reason ? <span className="block italic">&ldquo;{a.metadata.reason}&rdquo;</span> : null}
            </>
          ),
        });
      } else {
        const text = a.summary || a.action.toLowerCase().replace(/_/g, ' ');
        historyRows.push({ key: a.id, icon: a.action === 'DELETED' ? Trash2 : Pencil, title: text.charAt(0).toUpperCase() + text.slice(1), actor: a.actor?.fullName, at: a.createdAt });
      }
    }
    historyRows.push({ key: 'created', icon: Plus, title: 'Created', actor: createdEvt?.actor?.fullName ?? task.createdBy?.fullName, at: createdEvt?.createdAt ?? task.createdAt });
  }
  const HISTORY_COMPACT = 4;
  const visibleHistory = showAllHistory || historyRows.length <= HISTORY_COMPACT + 1
    ? historyRows
    : [...historyRows.slice(0, HISTORY_COMPACT), historyRows[historyRows.length - 1]];

  const HEAD_BTN = 'inline-flex h-[34px] w-[34px] items-center justify-center rounded-[8px] text-[var(--dash-icon)] transition-colors hover:bg-[#F0F2F5] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent';
  const SHELL = 'relative flex h-[42px] min-w-0 items-center gap-[9px] rounded-[9px] border border-[#DDE0E5] bg-white px-[12px] text-[14.5px] text-[var(--dash-text)]';
  const SHELL_EDIT = 'cursor-pointer transition-colors hover:border-[var(--border-strong)] focus-within:border-[var(--border-strong)] focus-within:ring-2 focus-within:ring-[var(--dash-red-soft)]';
  const LABEL = 'mb-[6px] block text-[13.5px] font-medium text-[var(--dash-text-label)]';
  const H3 = 'text-[17px] font-semibold text-[var(--dash-text)]';
  const BANNER = 'rounded-[10px] border px-[14px] py-[11px] text-[13.5px] leading-[19px]';
  const B_AMBER = `${BANNER} border-[var(--ws-attn-border)] bg-[var(--ws-attn-tint)] text-[var(--ws-attn-text)]`;
  const B_RED = `${BANNER} border-[var(--ws-crit-border)] bg-[var(--ws-crit-tint)] text-[var(--dash-red-text)]`;
  const B_GRAY = `${BANNER} border-[var(--dash-border)] bg-[var(--dash-table-head)] text-[var(--dash-text-label)]`;
  const BTN = 'inline-flex h-[34px] items-center justify-center gap-[6px] rounded-[8px] px-[13px] text-[13.5px] font-semibold transition-colors disabled:opacity-50';
  const DIVIDER = 'my-[22px] border-0 border-t border-[#E5E7EB]';

  function openDuePicker() {
    const el = dueInputRef.current;
    if (!el) return;
    try { el.showPicker(); } catch { el.focus(); }
  }

  const currentAssigneeMissing = !!task?.assigneeId && !userOptions.some((u) => u.id === task.assigneeId);

  const body = loading ? (
    <div aria-busy="true" aria-label="Loading task details" className="flex flex-col gap-[18px]">
      <div className="flex items-center justify-between gap-4">
        <span className="h-[30px] w-1/2 animate-pulse rounded-[7px] bg-[#F0F2F5]" />
        <span className="h-[38px] w-[150px] animate-pulse rounded-[9px] bg-[#F0F2F5]" />
      </div>
      <div className="grid grid-cols-3 gap-[12px]">
        {[0, 1, 2].map((i) => <span key={i} className="h-[62px] animate-pulse rounded-[9px] bg-[#F0F2F5]" />)}
      </div>
      <span className="h-[18px] w-2/3 animate-pulse rounded bg-[#F0F2F5]" />
      <span className="h-[84px] animate-pulse rounded-[11px] bg-[#F0F2F5]" />
      <span className="h-[84px] animate-pulse rounded-[11px] bg-[#F0F2F5]" />
    </div>
  ) : !task ? (
    <div role="alert" className="flex flex-col items-center px-[12px] py-[56px] text-center">
      <span className="mb-[14px] flex h-[48px] w-[48px] items-center justify-center rounded-full bg-[#F0F2F5] text-[var(--dash-icon)]">
        {loadError === 'forbidden' ? <ShieldAlert className="h-[22px] w-[22px]" /> : loadError === 'failed' ? <AlertCircle className="h-[22px] w-[22px]" /> : <FileQuestion className="h-[22px] w-[22px]" />}
      </span>
      <p className="text-[16px] font-semibold text-[var(--dash-text)]">
        {loadError === 'forbidden' ? 'You do not have access to this task' : loadError === 'failed' ? 'Task details could not be loaded' : 'This task is no longer available'}
      </p>
      <p className="mt-[4px] max-w-[340px] text-[14px] text-[var(--dash-text-secondary)]">
        {loadError === 'forbidden' ? 'Ask a workspace owner or manager if you need access.' : loadError === 'failed' ? 'Check your connection and try again.' : 'It may have been deleted, or the link is out of date.'}
      </p>
      <div className="mt-[16px] flex gap-[8px]">
        {loadError === 'failed' && (
          <button type="button" onClick={() => void load()} className={`${BTN} border border-[var(--dash-border)] bg-white text-[var(--dash-text)] hover:border-[var(--border-strong)]`}>
            <RefreshCw className="h-[14px] w-[14px]" />Retry
          </button>
        )}
        <button type="button" onClick={onClose} className={`${BTN} border border-[var(--dash-border)] bg-white text-[var(--dash-text)] hover:border-[var(--border-strong)]`}>Close</button>
      </div>
    </div>
  ) : (
    <>
      {/* ── Title · status · priority ─────────────────────────────────────── */}
      <div className="flex flex-wrap items-start gap-x-[16px] gap-y-[12px]">
        <div className="flex min-w-[min(220px,100%)] flex-1 items-start gap-[6px]">
          {editingTitle ? (
            <input
              autoFocus
              aria-label="Task title"
              value={draftTitle}
              onChange={(e) => { setDraftTitle(e.target.value); isDirtyRef.current = true; }}
              onBlur={() => void saveTitle()}
              onKeyDown={(e) => { if (e.key === 'Enter') void saveTitle(); if (e.key === 'Escape') { e.preventDefault(); setDraftTitle(task.title); setEditingTitle(false); } }}
              className="h-[44px] w-full rounded-[9px] border border-[var(--border-strong)] px-[12px] text-[22px] font-semibold text-[var(--dash-text)] outline-none focus:ring-2 focus:ring-[var(--dash-red-soft)]"
              maxLength={500}
            />
          ) : (
            <>
              <h3 className="min-w-0 break-words text-[27px] font-[650] leading-[34px] tracking-[-0.01em] text-[var(--dash-text)]">{task.title}</h3>
              {canUpdate && !isLocked && (
                <button type="button" onClick={() => { setDraftTitle(task.title); setEditingTitle(true); }}
                  className={`${HEAD_BTN} mt-[1px] h-[32px] w-[32px] text-[#8A909C]`} title="Edit title" aria-label="Edit task title">
                  <Pencil className="h-[16px] w-[16px]" strokeWidth={1.8} />
                </button>
              )}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-[10px]">
          <TaskBadgeSelect
            size="lg"
            value={displayStatus || task.status}
            options={statusOptions}
            onChange={handleDropdownChange}
            disabled={statusChanging}
            saving={statusChanging}
            readOnly={statusDropdownOptions.length === 0}
            menuWidth={230}
            ariaLabel="Task status"
          />
          {task.isReference ? (
            <span className="inline-flex h-[38px] items-center rounded-[9px] bg-[#F0F2F5] px-[12px] text-[14.5px] font-medium text-[var(--dash-text-label)]">Reference only</span>
          ) : (
            <TaskBadgeSelect
              size="lg"
              value={task.priority}
              options={PRIORITY_OPTIONS}
              onChange={(v) => void savePriority(v)}
              saving={prioritySaving}
              readOnly={!canUpdate || isLocked}
              menuWidth={180}
              ariaLabel="Task priority"
            />
          )}
        </div>
      </div>
      {statusError && !pendingStatus && <p role="alert" className="mt-[8px] text-[13px] text-[var(--dash-red-text)]">{statusError}</p>}
      {(task.approvalStatus === 'PENDING' || task.approvalStatus === 'RETURNED' || task.approvalStatus === 'REJECTED' || (task.recurrenceInterval && task.recurrenceInterval !== 'NONE')) && (
        <div className="mt-[10px] flex flex-wrap gap-[6px]">
          {task.approvalStatus === 'PENDING' && <span className="rounded-[6px] bg-[var(--dash-amber-soft)] px-[8px] py-[2px] text-[12.5px] font-medium text-[var(--dash-amber-text)]">Pending approval</span>}
          {task.approvalStatus === 'RETURNED' && <span className="rounded-[6px] bg-[var(--dash-amber-soft)] px-[8px] py-[2px] text-[12.5px] font-medium text-[var(--dash-amber-text)]">Returned for correction</span>}
          {task.approvalStatus === 'REJECTED' && <span className="rounded-[6px] bg-[var(--dash-red-soft)] px-[8px] py-[2px] text-[12.5px] font-medium text-[var(--dash-red-text)]">Request rejected</span>}
          {task.recurrenceInterval && task.recurrenceInterval !== 'NONE' && (
            <span className="inline-flex items-center gap-[4px] rounded-[6px] bg-[#F0F2F5] px-[8px] py-[2px] text-[12.5px] font-medium text-[var(--dash-text-label)]">
              <RefreshCw className="h-[12px] w-[12px]" />
              {{ MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', SEMIANNUAL: 'Every 6 months', ANNUAL: 'Annual' }[task.recurrenceInterval] ?? task.recurrenceInterval}
            </span>
          )}
        </div>
      )}

      {/* ── Workflow banners (existing rules, restyled) ───────────────────── */}
      <div className="mt-[16px] flex flex-col gap-[10px] empty:hidden">
        {conflict && (
          <div role="status" className={`${B_AMBER} flex items-center gap-[10px]`}>
            <AlertCircle className="h-[16px] w-[16px] shrink-0" />
            <span className="flex-1">Updated by another user. Your edits are not lost.</span>
            <button type="button" onClick={() => { setConflict(false); isDirtyRef.current = false; void load(); }} className="font-semibold underline">Refresh</button>
          </div>
        )}
        {isLocked && <div className={B_GRAY}>This task is {task.status.toLowerCase()}. Editing is restricted.</div>}

        {approvalStatus === 'PENDING' && isCreator && !isReviewer && (
          <div className={`${B_GRAY} flex items-start gap-[10px]`}>
            <Info className="mt-[2px] h-[15px] w-[15px] shrink-0" />
            <div>
              <p className="font-semibold text-[var(--dash-text)]">Pending approval</p>
              <p className="mt-[2px]">This task is private and awaiting review. You can continue working. It will become official once approved.</p>
              {task.approvalNote && <p className="mt-[4px]"><span className="font-medium">Your reason:</span> {task.approvalNote}</p>}
            </div>
          </div>
        )}

        {approvalStatus === 'RETURNED' && isCreator && (
          <div className={B_AMBER}>
            <div className="flex items-start gap-[10px]">
              <AlertCircle className="mt-[2px] h-[15px] w-[15px] shrink-0" />
              <div>
                <p className="font-semibold">Returned for correction</p>
                {task.approvalReviewNote && <p className="mt-[2px] text-[var(--dash-text-label)]"><span className="font-medium">Reviewer note:</span> {task.approvalReviewNote}</p>}
              </div>
            </div>
            <button type="button" onClick={() => void handleResubmitTask()} disabled={approvalLoading}
              className={`${BTN} mt-[10px] w-full bg-[var(--dash-amber-text)] text-white hover:brightness-95`}>
              {approvalLoading ? 'Resubmitting…' : 'Resubmit for approval'}
            </button>
            {approvalError && <p className="mt-[6px] text-[13px] text-[var(--dash-red-text)]">{approvalError}</p>}
          </div>
        )}

        {approvalStatus === 'REJECTED' && isCreator && (
          <div className={`${B_RED} flex items-start gap-[10px]`}>
            <AlertCircle className="mt-[2px] h-[15px] w-[15px] shrink-0" />
            <div>
              <p className="font-semibold">Request rejected</p>
              {task.approvalReviewNote && <p className="mt-[2px] text-[var(--dash-text-label)]"><span className="font-medium">Reason:</span> {task.approvalReviewNote}</p>}
              <p className="mt-[4px] text-[var(--dash-text-secondary)]">This task request is closed. No further changes can be made.</p>
            </div>
          </div>
        )}

        {approvalStatus === 'PENDING' && isReviewer && (
          <div className={`${B_GRAY} space-y-[10px]`}>
            <div>
              <p className="font-semibold text-[var(--dash-text)]">Task approval request</p>
              <dl className="mt-[6px] space-y-[2px]">
                <div><dt className="inline font-medium">Requested by: </dt><dd className="inline">{task.createdBy?.fullName || 'Unknown user'}</dd></div>
                <div><dt className="inline font-medium">Created: </dt><dd className="inline">{fmtKwDateTime(task.createdAt)}</dd></div>
                <div><dt className="inline font-medium">Work status: </dt><dd className="inline">{STATUS_UI[task.status]?.label ?? task.status}</dd></div>
                {task.approvalNote && <div><dt className="inline font-medium">Business reason: </dt><dd className="inline">{task.approvalNote}</dd></div>}
              </dl>
            </div>
            <textarea
              value={approvalReviewNote}
              onChange={(e) => { setApprovalReviewNote(e.target.value); setApprovalError(''); }}
              placeholder={approvalAction ? 'Reason required…' : 'Optional reviewer note…'}
              aria-label="Reviewer note"
              rows={2} maxLength={2000}
              className="w-full resize-none rounded-[8px] border border-[var(--dash-border)] bg-white px-[10px] py-[8px] text-[14px] text-[var(--dash-text)] outline-none focus:border-[var(--border-strong)]"
            />
            {!approvalAction ? (
              <div className="flex flex-wrap gap-[8px]">
                <button type="button" onClick={() => void handleApproveTask(false)} disabled={approvalLoading} className={`${BTN} flex-1 bg-[var(--chart-completed)] text-white hover:brightness-95`}>
                  {approvalLoading ? <Loader2 className="h-[14px] w-[14px] animate-spin" /> : 'Approve'}
                </button>
                <button type="button" onClick={() => void handleApproveTask(true)} disabled={approvalLoading} className={`${BTN} flex-1 bg-[var(--dash-accent)] text-white hover:bg-[var(--nav-active-hover)]`}>
                  Approve &amp; complete
                </button>
                <button type="button" onClick={() => { setApprovalAction('return'); setApprovalError(''); }} disabled={approvalLoading} className={`${BTN} flex-1 border border-[var(--ws-attn-border)] bg-white text-[var(--ws-attn-text)]`}>Return</button>
                <button type="button" onClick={() => { setApprovalAction('reject'); setApprovalError(''); }} disabled={approvalLoading} className={`${BTN} flex-1 border border-[var(--ws-crit-border)] bg-white text-[var(--dash-red-text)]`}>Reject</button>
              </div>
            ) : (
              <div className="space-y-[8px]">
                <p className={`font-medium ${approvalAction === 'reject' ? 'text-[var(--dash-red-text)]' : 'text-[var(--ws-attn-text)]'}`}>
                  {approvalAction === 'return' ? 'Return reason (required):' : 'Rejection reason (required):'}
                </p>
                <div className="flex gap-[8px]">
                  <button type="button" onClick={() => void handleApprovalWithNote(approvalAction)} disabled={approvalLoading || !approvalReviewNote.trim()}
                    className={`${BTN} text-white ${approvalAction === 'reject' ? 'bg-[var(--dash-red-text)]' : 'bg-[var(--dash-amber-text)]'}`}>
                    {approvalLoading ? <Loader2 className="h-[14px] w-[14px] animate-spin" /> : approvalAction === 'return' ? 'Confirm return' : 'Confirm reject'}
                  </button>
                  <button type="button" onClick={() => { setApprovalAction(null); setApprovalError(''); }} className={`${BTN} text-[var(--dash-text-secondary)]`}>Cancel</button>
                </div>
              </div>
            )}
            {approvalError && <p className="text-[13px] text-[var(--dash-red-text)]">{approvalError}</p>}
          </div>
        )}

        {task.status === 'WAITING_REVIEW' && (canUpdate || isElevated || isWsOwnerOrManager) && (() => {
          const submissionEvent = [...activity].reverse().find((a) => a.action === 'STATUS_CHANGED' && a.metadata?.newStatus === 'WAITING_REVIEW');
          const completionNote = submissionEvent?.metadata?.reason as string | null | undefined;
          const submittedAt    = submissionEvent?.createdAt;
          const submittedBy    = submissionEvent?.actor?.fullName ?? task.assignee?.fullName ?? 'Assignee';
          return (
            <div className={B_AMBER}>
              <p className="flex items-center gap-[8px] font-semibold"><Info className="h-[15px] w-[15px] shrink-0" />Work submitted for review</p>
              <div className="mt-[6px] space-y-[2px] text-[var(--dash-text-label)]">
                <p>Submitted by <strong>{submittedBy}</strong>{submittedAt ? ` · ${fmtKwDateTime(submittedAt)}` : ''}</p>
                {completionNote && <p className="italic">&ldquo;{completionNote}&rdquo;</p>}
              </div>
              <div className="mt-[10px] flex flex-wrap gap-[8px]">
                <button type="button"
                  onClick={() => { setDisplayStatus('COMPLETED'); if (STATUS_CONFIRM_CONFIG['COMPLETED']) { setPendingStatus('COMPLETED'); setStatusReason(''); setStatusError(''); } }}
                  className={`${BTN} bg-[var(--chart-completed)] text-white hover:brightness-95`}>
                  <Check className="h-[14px] w-[14px]" />Approve completion
                </button>
                <button type="button"
                  onClick={() => { setDisplayStatus('REJECTED'); if (STATUS_CONFIRM_CONFIG['REJECTED']) { setPendingStatus('REJECTED'); setStatusReason(''); setStatusError(''); } }}
                  className={`${BTN} border border-[var(--ws-crit-border)] bg-white text-[var(--dash-red-text)]`}>
                  <X className="h-[14px] w-[14px]" />Return for correction
                </button>
              </div>
            </div>
          );
        })()}

        {task.status === 'WAITING_REVIEW' && !canUpdate && !isElevated && !isWsOwnerOrManager && (() => {
          const submissionEvent = [...activity].reverse().find((a) => a.action === 'STATUS_CHANGED' && a.metadata?.newStatus === 'WAITING_REVIEW');
          const completionNote = submissionEvent?.metadata?.reason as string | null | undefined;
          return (
            <div className={B_AMBER}>
              <p className="font-semibold">Work submitted — awaiting review</p>
              {completionNote && <p className="mt-[2px] italic text-[var(--dash-text-label)]">&ldquo;{completionNote}&rdquo;</p>}
              <p className="mt-[2px] text-[var(--dash-text-secondary)]">A reviewer will approve or return this task.</p>
            </div>
          );
        })()}

        {task.isReference && (
          <div className={`${B_GRAY} flex items-start gap-[10px]`}>
            <Info className="mt-[2px] h-[15px] w-[15px] shrink-0" />
            <p><span className="font-semibold text-[var(--dash-text)]">Reference only.</span> Informational item — excluded from overdue and unassigned task alerts.</p>
          </div>
        )}
      </div>

      {/* ── Assignee · Due date · Task list ───────────────────────────────── */}
      <div className="mt-[20px] grid grid-cols-1 gap-[12px] @min-[340px]:grid-cols-2 @min-[540px]:grid-cols-3">
        <div className="min-w-0">
          <span className={LABEL} id={`lbl-assignee-${task.id}`}>Assignee</span>
          {fieldsEditable && userOptions.length > 0 ? (
            <div className={`${SHELL} ${SHELL_EDIT}`}>
              {task.assignee
                ? <Avatar name={task.assignee.fullName} size={26} />
                : <span aria-hidden className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border border-dashed border-[#B4BAC4] text-[#8A909C]"><UserRound className="h-[14px] w-[14px]" /></span>}
              <span className={`min-w-0 flex-1 truncate ${task.assignee ? '' : 'text-[var(--dash-text-secondary)]'}`}>{task.assignee?.fullName ?? 'Unassigned'}</span>
              <ChevronDown aria-hidden className="h-[16px] w-[16px] shrink-0 text-[var(--dash-icon)]" />
              <select aria-labelledby={`lbl-assignee-${task.id}`} value={task.assigneeId ?? ''}
                onChange={(e) => void saveField({ assigneeId: e.target.value || null })}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                <option value="">Unassigned</option>
                {currentAssigneeMissing && task.assignee && <option value={task.assigneeId!}>{task.assignee.fullName}</option>}
                {userOptions.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
              </select>
            </div>
          ) : (
            <div className={SHELL} aria-labelledby={`lbl-assignee-${task.id}`}>
              {task.assignee
                ? <Avatar name={task.assignee.fullName} size={26} />
                : <span aria-hidden className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border border-dashed border-[#B4BAC4] text-[#8A909C]"><UserRound className="h-[14px] w-[14px]" /></span>}
              <span className={`min-w-0 flex-1 truncate ${task.assignee ? '' : 'text-[var(--dash-text-secondary)]'}`}>{task.assignee?.fullName ?? 'Unassigned'}</span>
            </div>
          )}
        </div>

        <div className="min-w-0">
          <span className={LABEL} id={`lbl-due-${task.id}`}>{task.isReference ? 'Review date' : 'Due date'}</span>
          {fieldsEditable ? (
            <div className={`${SHELL} ${SHELL_EDIT}`} onClick={openDuePicker}>
              <CalendarDays aria-hidden className={`h-[17px] w-[17px] shrink-0 ${isOverdue ? 'text-[var(--dash-red-text)]' : 'text-[var(--dash-icon)]'}`} strokeWidth={1.8} />
              <span className={`min-w-0 flex-1 truncate ${!task.dueDate ? 'text-[var(--dash-text-secondary)]' : isOverdue ? 'font-medium text-[var(--dash-red-text)]' : ''}`}>
                {task.dueDate ? fmtKwDate(task.dueDate) : task.isReference ? 'Set review date' : 'Set due date'}
              </span>
              {isOverdue && <span className="sr-only">(overdue)</span>}
              {task.dueDate && (
                <button type="button" onClick={(e) => { e.stopPropagation(); void saveField({ dueDate: null }); }}
                  aria-label={task.isReference ? 'Clear review date' : 'Clear due date'} title="Clear date"
                  className="relative z-[1] -mr-[4px] inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-[6px] text-[#8A909C] hover:bg-[#F0F2F5] hover:text-[var(--dash-text)]">
                  <X className="h-[14px] w-[14px]" />
                </button>
              )}
              <input ref={dueInputRef} type="date" aria-labelledby={`lbl-due-${task.id}`}
                value={task.dueDate ? task.dueDate.slice(0, 10) : ''}
                onChange={(e) => void saveField({ dueDate: e.target.value || null })}
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-0 left-[12px] h-px w-px opacity-0" />
            </div>
          ) : (
            <div className={SHELL} aria-labelledby={`lbl-due-${task.id}`}>
              <CalendarDays aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.8} />
              <span className={`min-w-0 flex-1 truncate ${!task.dueDate ? 'text-[var(--dash-text-secondary)]' : isOverdue ? 'font-medium text-[var(--dash-red-text)]' : ''}`}>
                {task.dueDate ? fmtKwDate(task.dueDate) : 'Not set'}
              </span>
            </div>
          )}
        </div>

        <div className="min-w-0">
          <span className={LABEL} id={`lbl-list-${task.id}`}>Task list</span>
          {fieldsEditable && listOptions.length > 1 ? (
            <div className={`${SHELL} ${SHELL_EDIT}`}>
              <TaskListGlyph name={task.taskList.name} />
              <span className="min-w-0 flex-1 truncate">{task.taskList.name}</span>
              <ChevronDown aria-hidden className="h-[16px] w-[16px] shrink-0 text-[var(--dash-icon)]" />
              <select aria-labelledby={`lbl-list-${task.id}`} value={task.taskListId}
                onChange={(e) => void saveField({ taskListId: e.target.value })}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                {listOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          ) : (
            <div className={SHELL} aria-labelledby={`lbl-list-${task.id}`}>
              <TaskListGlyph name={task.taskList.name} />
              <span className="min-w-0 flex-1 truncate">{task.taskList.name}</span>
            </div>
          )}
        </div>
      </div>

      {/* ── Recurrence (existing) ─────────────────────────────────────────── */}
      {task.recurrenceInterval && task.recurrenceInterval !== 'NONE' && (
        <div className={`${B_GRAY} mt-[16px] flex items-start justify-between gap-[12px]`}>
          <div>
            <p className="font-semibold text-[var(--dash-text)]">Recurrence</p>
            <p className="mt-[2px]">
              Repeats {{ MONTHLY: 'every month', QUARTERLY: 'every 3 months', SEMIANNUAL: 'every 6 months', ANNUAL: 'every year' }[task.recurrenceInterval] ?? task.recurrenceInterval.toLowerCase()}
              {task.recurrenceEndDate ? ` · ends ${fmtKwDate(task.recurrenceEndDate)}` : ''}
            </p>
            {task.recurrenceSeriesId && <p className="mt-[2px] text-[12.5px] text-[var(--dash-text-secondary)]">Changes apply to this occurrence only.</p>}
          </div>
          {(canUpdate || isElevated) && (
            <button type="button"
              onClick={() => { if (confirm('Stop future recurrence? No additional occurrences will be created. Existing tasks are unaffected.')) void saveField({ stopRecurrence: true }); }}
              className={`${BTN} shrink-0 border border-[var(--ws-crit-border)] bg-white text-[var(--dash-red-text)]`}>Stop</button>
          )}
        </div>
      )}

      {/* ── Description ───────────────────────────────────────────────────── */}
      <section className="mt-[22px]" aria-labelledby={`desc-h-${task.id}`}>
        <div className="flex items-center justify-between gap-[10px]">
          <h3 id={`desc-h-${task.id}`} className="text-[16px] font-semibold text-[var(--dash-text)]">Description</h3>
          <div className="flex items-center gap-[8px]">
            <SaveIndicator status={descSaveStatus} />
            {fieldsEditable && !editingDesc && task.description && (
              <button type="button" onClick={() => setEditingDesc(true)} className={`${HEAD_BTN} h-[30px] w-[30px]`} title="Edit description" aria-label="Edit description">
                <Pencil className="h-[15px] w-[15px]" strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>
        {editingDesc ? (
          <textarea
            autoFocus
            aria-label="Description"
            value={draftDesc}
            onChange={(e) => { setDraftDesc(e.target.value); isDirtyRef.current = true; scheduleDescSave(); }}
            onBlur={() => void flushDesc().then(() => { setEditingDesc(false); isDirtyRef.current = false; })}
            rows={5}
            placeholder="Add a description..."
            className="mt-[8px] w-full resize-y rounded-[9px] border border-[var(--border-strong)] px-[12px] py-[10px] text-[14.5px] leading-[22px] text-[var(--dash-text)] outline-none focus:ring-2 focus:ring-[var(--dash-red-soft)]"
          />
        ) : task.description ? (
          <div onClick={() => fieldsEditable && setEditingDesc(true)}
            className={`mt-[8px] whitespace-pre-wrap break-words text-[14.5px] leading-[22px] text-[var(--dash-text-label)] ${fieldsEditable ? 'cursor-text' : ''}`}>
            {task.description}
          </div>
        ) : fieldsEditable ? (
          <button type="button" onClick={() => setEditingDesc(true)}
            className="mt-[8px] inline-flex items-center gap-[10px] rounded-[6px] text-[14.5px] text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
            <Pencil aria-hidden className="h-[16px] w-[16px] text-[#8A909C]" strokeWidth={1.8} />Add a description...
          </button>
        ) : (
          <p className="mt-[8px] text-[14px] text-[var(--dash-text-secondary)]">No description added.</p>
        )}
      </section>

      {/* ── Subtasks (existing) ───────────────────────────────────────────── */}
      {task.subtasks.length > 0 && (
        <section className="mt-[20px]" aria-label="Subtasks">
          <h3 className="text-[16px] font-semibold text-[var(--dash-text)]">Subtasks <span className="font-normal text-[var(--dash-text-secondary)]">({task.subtasks.length})</span></h3>
          <ul className="mt-[8px] flex flex-col gap-[6px]">
            {task.subtasks.map((st) => (
              <li key={st.id} className="flex items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] px-[12px] py-[8px] text-[14px]">
                <StatusBadge status={st.status} size="xs" />
                <span className="min-w-0 flex-1 truncate text-[var(--dash-text)]">{st.title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <hr className={DIVIDER} />

      {/* ── Attachments (file-granular cards) ─────────────────────────────── */}
      {highlightFileId && (
        <p role="status" className={`${B_AMBER} mb-[12px] py-[8px]`}>Opened from an expiry alert — the file is highlighted below.</p>
      )}
      <FileAttachmentSection
        variant="cards"
        entityType="TASK"
        entityId={task.id}
        uploadEndpoint={`/tasks/${task.id}/attachments`}
        listEndpoint={`/tasks/${task.id}/attachments`}
        canUpload={canUploadTaskFile}
        canDelete={canUpdate || isElevated}
        showExpiryTracking
        highlightId={highlightFileId}
        onChanged={onAttachmentsChanged}
        onOpenDocuments={onOpenDocuments ? () => void leave(onOpenDocuments) : undefined}
      />

      <hr className={DIVIDER} />

      {/* ── Task history (recorded activity only) ─────────────────────────── */}
      <section aria-labelledby={`hist-h-${task.id}`}>
        <h3 id={`hist-h-${task.id}`} className={H3}>Task history</h3>
        <ol className="mt-[14px]">
          {visibleHistory.map((r, i) => {
            const Icon = r.icon;
            const last = i === visibleHistory.length - 1;
            return (
              <li key={r.key} className="relative flex gap-[12px] pb-[16px] last:pb-0">
                {!last && <span aria-hidden className="absolute bottom-[2px] left-[13px] top-[30px] w-px bg-[#DDE0E5]" />}
                <span aria-hidden className="flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-full bg-[#F0F2F5] text-[var(--dash-icon)]">
                  <Icon className="h-[14px] w-[14px]" strokeWidth={1.9} />
                </span>
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px] pt-[4px]">
                  <p className="min-w-0 text-[14px] leading-[20px] text-[var(--dash-text)]">
                    <span className="font-medium">{r.title}</span>
                    {r.actor && <span className="text-[var(--dash-text-secondary)]"> by {r.actor}</span>}
                    {r.detail && <span className="mt-[1px] block text-[13px] text-[var(--dash-text-secondary)]">{r.detail}</span>}
                  </p>
                  <time dateTime={r.at} className="shrink-0 whitespace-nowrap text-[13.5px] tabular-nums text-[var(--dash-text-secondary)]">{fmtKwDateTime(r.at)}</time>
                </div>
              </li>
            );
          })}
        </ol>
        {historyRows.length > HISTORY_COMPACT + 1 && (
          <button type="button" onClick={() => setShowAllHistory((v) => !v)} aria-expanded={showAllHistory}
            className="mt-[12px] inline-flex items-center gap-[4px] text-[13.5px] font-semibold text-[var(--dash-text)] hover:text-[var(--dash-accent)]">
            {showAllHistory ? 'Show less' : `View full history (${historyRows.length} entries)`}
            {showAllHistory ? <ChevronUp className="h-[15px] w-[15px]" /> : <ChevronDown className="h-[15px] w-[15px]" />}
          </button>
        )}
      </section>

      {/* ── Linked records (existing) ─────────────────────────────────────── */}
      <hr className={DIVIDER} />
      <section aria-labelledby={`link-h-${task.id}`}>
        <div className="flex items-center justify-between gap-[10px]">
          <h3 id={`link-h-${task.id}`} className={H3}>Linked records <span className="text-[14px] font-normal text-[var(--dash-text-secondary)]">({linkedRecords.length})</span></h3>
          <button type="button"
            onClick={() => { setShowAddLink((p) => !p); setAddLinkError(''); setAddLinkResults([]); setAddLinkSelected(null); }}
            className={`${BTN} border border-[var(--dash-border)] bg-white text-[var(--dash-text)] hover:border-[var(--border-strong)]`}>
            <Link2 className="h-[14px] w-[14px]" />{showAddLink ? 'Cancel' : 'Add link'}
          </button>
        </div>
        {showAddLink && (
          <div className="mt-[10px] space-y-[8px] rounded-[11px] border border-[var(--dash-border)] bg-[var(--dash-table-head)] p-[12px]">
            <div className="flex flex-wrap gap-[8px]">
              <select value={addLinkType} aria-label="Record type"
                onChange={(e) => { setAddLinkType(e.target.value); setAddLinkResults([]); setAddLinkSelected(null); setAddLinkError(''); }}
                className="h-[36px] rounded-[8px] border border-[var(--dash-border)] bg-white px-[8px] text-[13.5px] text-[var(--dash-text)]">
                {(['TASK', 'PAGE', 'DOCUMENT', 'NCR_CAPA', 'CHECKLIST_ITEM'] as const).map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
              </select>
              <input type="text" value={addLinkSearch} aria-label="Search records"
                onChange={(e) => setAddLinkSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleSearchForLink(); }}
                placeholder="Search records…"
                className="h-[36px] min-w-[140px] flex-1 rounded-[8px] border border-[var(--dash-border)] bg-white px-[10px] text-[13.5px] text-[var(--dash-text)] outline-none focus:border-[var(--border-strong)]" />
              <button type="button" onClick={() => void handleSearchForLink()} disabled={addLinkSearching} className={`${BTN} bg-[var(--dash-accent)] text-white hover:bg-[var(--nav-active-hover)]`}>
                {addLinkSearching ? <Loader2 className="h-[14px] w-[14px] animate-spin" /> : 'Find'}
              </button>
            </div>
            {addLinkError && <p className="text-[13px] text-[var(--dash-red-text)]">{addLinkError}</p>}
            {addLinkResults.length > 0 && (
              <ul className="max-h-40 overflow-y-auto rounded-[8px] border border-[var(--dash-border)] bg-white p-[4px]">
                {addLinkResults.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => setAddLinkSelected(addLinkSelected === r.id ? null : r.id)} aria-pressed={addLinkSelected === r.id}
                      className={`w-full rounded-[6px] px-[8px] py-[6px] text-left text-[13.5px] ${addLinkSelected === r.id ? 'bg-[var(--dash-red-soft)] font-medium text-[var(--dash-red-text)]' : 'text-[var(--dash-text)] hover:bg-[var(--dash-table-head)]'}`}>
                      {r.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {addLinkSelected && (
              <div className="flex justify-end">
                <button type="button" onClick={() => void handleCreateLink()} disabled={addLinkSubmitting} className={`${BTN} bg-[var(--dash-accent)] text-white hover:bg-[var(--nav-active-hover)]`}>
                  {addLinkSubmitting && <Loader2 className="h-[14px] w-[14px] animate-spin" />}{addLinkSubmitting ? 'Linking…' : 'Add link'}
                </button>
              </div>
            )}
          </div>
        )}
        {linkedLoading ? (
          <p className="mt-[10px] flex items-center gap-[8px] text-[13.5px] text-[var(--dash-text-secondary)]"><Loader2 className="h-[14px] w-[14px] animate-spin" />Loading linked records…</p>
        ) : linkedRecords.length === 0 ? (
          <p className="mt-[8px] text-[13.5px] text-[var(--dash-text-secondary)]">No linked pages, documents or NCR/CAPA records.</p>
        ) : (
          <ul className="mt-[10px] flex flex-col gap-[6px]">
            {linkedRecords.map((r) => (
              <li key={r.id} className="flex items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] px-[12px] py-[8px]">
                <Link2 aria-hidden className="h-[15px] w-[15px] shrink-0 text-[var(--dash-icon)]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium text-[var(--dash-text)]">{r.targetTitle}</p>
                  <p className="text-[12.5px] text-[var(--dash-text-secondary)]">{r.targetType.replace('_', '/')} · linked by {r.createdBy.fullName}</p>
                </div>
                {(r.createdById === user?.id || canUpdate) && (
                  <button type="button" onClick={() => void handleDeleteLink(r.id)} title="Remove link" aria-label={`Remove link to ${r.targetTitle}`}
                    className={`${HEAD_BTN} h-[30px] w-[30px] hover:!bg-[var(--dash-red-soft)] hover:!text-[var(--dash-red-text)]`}>
                    <Link2Off className="h-[15px] w-[15px]" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Comments (existing history; composer is pinned below) ─────────── */}
      <hr className={DIVIDER} />
      <section aria-labelledby={`cmt-h-${task.id}`}>
        <h3 id={`cmt-h-${task.id}`} className={H3}>Comments <span className="text-[14px] font-normal text-[var(--dash-text-secondary)]">({comments.length})</span></h3>
        {comments.length === 0 ? (
          <p className="mt-[8px] text-[13.5px] text-[var(--dash-text-secondary)]">No comments yet.</p>
        ) : (
          <ul className="mt-[12px] flex flex-col gap-[14px]">
            {comments.map((c) => {
              const isAuthor   = c.authorId === user?.id;
              const canEditCmt = isAuthor || isElevated;
              const canDelCmt  = isAuthor || isElevated;
              const isEditing  = editingCmt === c.id;
              return (
                <li key={c.id} className="flex gap-[10px]">
                  <Avatar name={c.author.fullName} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-[8px]">
                      <span className="text-[14px] font-semibold text-[var(--dash-text)]">{c.author.fullName}</span>
                      <time dateTime={c.createdAt} className="text-[12.5px] text-[var(--dash-text-secondary)]">{fmtKwDateTime(c.createdAt)}</time>
                      {c.updatedAt !== c.createdAt && <span className="text-[12.5px] text-[var(--dash-text-secondary)]">(edited)</span>}
                      {(canEditCmt || canDelCmt) && !isEditing && (
                        <div className="relative ml-auto">
                          <button type="button" onClick={() => setCmtMenuOpen((prev) => prev === c.id ? null : c.id)}
                            aria-label="Comment actions" aria-haspopup="menu" aria-expanded={cmtMenuOpen === c.id} className={`${HEAD_BTN} h-[28px] w-[28px]`}>
                            <MoreHorizontal className="h-[16px] w-[16px]" />
                          </button>
                          {cmtMenuOpen === c.id && (
                            <div role="menu" className="absolute right-0 top-full z-10 mt-[4px] min-w-[130px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white py-[4px] shadow-[0_8px_24px_rgba(16,24,40,0.12)]">
                              {canEditCmt && (
                                <button type="button" role="menuitem" onClick={() => { setEditingCmt(c.id); setEditCmtBody(c.body); setCmtMenuOpen(null); }}
                                  className="flex h-[34px] w-full items-center gap-[8px] px-[12px] text-left text-[13.5px] text-[var(--dash-text)] hover:bg-[var(--dash-table-head)]">
                                  <Pencil className="h-[14px] w-[14px]" />Edit
                                </button>
                              )}
                              {canDelCmt && (
                                <button type="button" role="menuitem" onClick={() => void handleDeleteComment(c.id)}
                                  className="flex h-[34px] w-full items-center gap-[8px] px-[12px] text-left text-[13.5px] text-[var(--dash-red-text)] hover:bg-[var(--dash-red-soft)]">
                                  <Trash2 className="h-[14px] w-[14px]" />Delete
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {isEditing ? (
                      <div className="mt-[6px] flex flex-col gap-[8px]">
                        <textarea autoFocus value={editCmtBody} onChange={(e) => setEditCmtBody(e.target.value)} rows={2} aria-label="Edit comment"
                          className="w-full resize-none rounded-[9px] border border-[var(--border-strong)] px-[10px] py-[8px] text-[14px] text-[var(--dash-text)] outline-none"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void handleEditComment(c.id); }
                            if (e.key === 'Escape') { e.preventDefault(); setEditingCmt(null); }
                          }} />
                        <div className="flex gap-[8px]">
                          <button type="button" onClick={() => void handleEditComment(c.id)} className={`${BTN} bg-[var(--dash-accent)] text-white hover:bg-[var(--nav-active-hover)]`}>Save</button>
                          <button type="button" onClick={() => setEditingCmt(null)} className={`${BTN} border border-[var(--dash-border)] bg-white text-[var(--dash-text)]`}>Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-[3px] whitespace-pre-wrap break-words text-[14px] leading-[21px] text-[var(--dash-text-label)]">{c.body}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );

  return (
    <>
      {!docked && (
        <div aria-hidden className="fixed inset-0 z-[44] bg-[rgba(16,24,40,0.32)]" onClick={() => void leave(onClose)} />
      )}
      <aside
        aria-label="Task details"
        role={docked ? 'complementary' : 'dialog'}
        aria-modal={docked ? undefined : true}
        data-task-panel={docked ? 'docked' : expanded ? 'expanded' : 'overlay'}
        className={`font-brand fixed bottom-0 right-0 top-0 flex flex-col bg-white text-[var(--dash-text)] ${docked
          ? 'z-30 w-[var(--app-dock-w)] border-l border-[var(--dash-border)]'
          : `z-[45] w-full shadow-[-12px_0_32px_rgba(16,24,40,0.16)] ${expanded ? 'max-w-[1120px]' : 'max-w-[680px]'}`}`}
      >
        {/* Header */}
        <div className="flex h-[60px] shrink-0 items-center gap-[6px] border-b border-[#E5E7EB] pl-[16px] pr-[10px] sm:pl-[22px] sm:pr-[14px]">
          <PanelRight aria-hidden className="h-[19px] w-[19px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
          <h2 className="ml-[6px] min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--dash-text)]">Task details</h2>
          {navigation && navigation.total > 0 && (
            <div role="group" aria-label={`${noun === 'file' ? 'File' : 'Task'} navigation`} className="flex items-center">
              <button type="button" className={HEAD_BTN} disabled={!navigation.onPrev}
                onClick={() => { const go = navigation.onPrev; if (go) void leave(go); }}
                aria-label={`Previous ${noun}`} title={`Previous ${noun}`}>
                <ChevronUp className="h-[18px] w-[18px]" />
              </button>
              <span className="min-w-[54px] text-center text-[14px] tabular-nums text-[var(--dash-text-label)]" aria-live="polite"
                title={noun === 'file' ? 'Position in the expiry review' : 'Position in the current task view'}>
                {navigation.index} of {navigation.total}
              </span>
              <button type="button" className={HEAD_BTN} disabled={!navigation.onNext}
                onClick={() => { const go = navigation.onNext; if (go) void leave(go); }}
                aria-label={`Next ${noun}`} title={`Next ${noun}`}>
                <ChevronDown className="h-[18px] w-[18px]" />
              </button>
              <span aria-hidden className="mx-[6px] h-[22px] w-px bg-[#E5E7EB]" />
            </div>
          )}
          {onToggleExpand && (
            <button type="button" onClick={onToggleExpand} className={`${HEAD_BTN.replace('inline-flex ', '')} hidden md:inline-flex`}
              aria-label={expanded ? 'Restore side panel' : 'Expand task details'} title={expanded ? 'Restore side panel' : 'Expand'} aria-pressed={expanded}>
              {expanded ? <Minimize2 className="h-[17px] w-[17px]" /> : <Maximize2 className="h-[17px] w-[17px]" />}
            </button>
          )}
          {task && menuActions.length > 0 && (
            <div className="relative" ref={menuRef}>
              <button type="button" onClick={() => setMenuOpen((v) => !v)} className={HEAD_BTN}
                aria-label="Task actions" aria-haspopup="menu" aria-expanded={menuOpen} title="Task actions">
                <MoreHorizontal className="h-[19px] w-[19px]" />
              </button>
              {menuOpen && (
                <div role="menu" className="absolute right-0 top-full z-10 mt-[6px] min-w-[210px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white py-[6px] shadow-[0_8px_24px_rgba(16,24,40,0.12)]">
                  {menuActions.map(({ label, icon: Icon, onSelect, danger }) => (
                    <button key={label} type="button" role="menuitem" onClick={() => { setMenuOpen(false); onSelect(); }}
                      className={`flex h-[36px] w-full items-center gap-[10px] whitespace-nowrap px-[12px] text-left text-[14px] ${danger ? 'text-[var(--dash-red-text)] hover:bg-[var(--dash-red-soft)]' : 'text-[var(--dash-text)] hover:bg-[var(--dash-table-head)]'}`}>
                      <Icon className="h-[15px] w-[15px] shrink-0" strokeWidth={1.75} />{label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <button type="button" onClick={() => void leave(onClose)} className={HEAD_BTN} aria-label="Close task details" title="Close">
            <X className="h-[19px] w-[19px]" />
          </button>
        </div>

        {/* Scrollable content */}
        <div className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className={`px-[18px] pb-[28px] pt-[20px] sm:px-[24px] ${expanded ? 'mx-auto max-w-[960px]' : ''}`}>
            {body}
          </div>
        </div>

        {/* Pinned comment composer */}
        {task && !loading && (
          <div className="shrink-0 border-t border-[#E5E7EB] bg-white px-[16px] py-[14px] sm:px-[22px]">
            <form onSubmit={(e) => void handleAddComment(e)}
              className={`flex items-end gap-[10px] rounded-[12px] border border-[#DDE0E5] bg-white py-[8px] pl-[10px] pr-[8px] transition-colors focus-within:border-[var(--border-strong)] focus-within:ring-2 focus-within:ring-[var(--dash-red-soft)] ${expanded ? 'mx-auto max-w-[912px]' : ''}`}>
              <span aria-hidden className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-[var(--dash-red-soft)] text-[12.5px] font-semibold text-[var(--dash-red-text)]">
                {avatarInitials(user?.fullName ?? '?')}
              </span>
              <label htmlFor={`cmt-input-${task.id}`} className="sr-only">Add a comment</label>
              <textarea
                id={`cmt-input-${task.id}`}
                ref={commentRef}
                rows={1}
                value={newComment}
                onChange={(e) => {
                  setNewComment(e.target.value);
                  setCommentError('');
                  const el = e.currentTarget;
                  el.style.height = 'auto';
                  el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
                }}
                placeholder="Add a comment or @mention someone..."
                className="max-h-[132px] min-h-[34px] flex-1 resize-none bg-transparent py-[7px] text-[14px] leading-[20px] text-[var(--dash-text)] outline-none placeholder:text-[var(--dash-text-secondary)]"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void handleAddComment(e as unknown as FormEvent); }
                }}
              />
              <button type="submit" disabled={commentLoading || !newComment.trim()} aria-label="Send comment" title="Send comment"
                className={`flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[9px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:cursor-not-allowed ${newComment.trim() && !commentLoading ? 'bg-[var(--dash-accent)] text-white hover:bg-[var(--nav-active-hover)]' : 'bg-[#F0F2F5] text-[#8A909C]'}`}>
                {commentLoading ? <Loader2 className="h-[17px] w-[17px] animate-spin" /> : <SendHorizontal className="h-[17px] w-[17px]" strokeWidth={1.9} />}
              </button>
            </form>
            {commentError && <p role="alert" className="mt-[6px] text-[13px] text-[var(--dash-red-text)]">{commentError}</p>}
          </div>
        )}
      </aside>

      {/* Status change confirmation dialog (existing rules: confirmation + reason where required) */}
      {pendingStatus && (() => {
        const cfg = STATUS_CONFIRM_CONFIG[pendingStatus];
        if (!cfg) return null;
        const btnClass: Record<string, string> = {
          primary: 'bg-[var(--dash-accent)] hover:bg-[var(--nav-active-hover)]',
          danger:  'bg-[var(--dash-red-text)] hover:brightness-95',
          warning: 'bg-[var(--dash-amber-text)] hover:brightness-95',
        };
        return (
          <div className="font-brand fixed inset-0 z-50 flex items-center justify-center bg-[rgba(16,24,40,0.45)] p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="status-dlg-title"
              className="relative flex w-full max-w-md flex-col gap-[14px] rounded-[14px] border border-[var(--dash-border)] bg-white p-[22px] shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 id="status-dlg-title" className="text-[17px] font-semibold text-[var(--dash-text)]">{cfg.title}</h3>
                <button type="button" onClick={closeStatusDialog} className={HEAD_BTN} aria-label="Cancel"><X className="h-[17px] w-[17px]" /></button>
              </div>
              <p className="text-[14px] text-[var(--dash-text-label)]">{cfg.body}</p>
              {cfg.reasonLabel && (
                <div className="flex flex-col gap-[6px]">
                  <label htmlFor="status-reason" className="text-[13.5px] font-medium text-[var(--dash-text-label)]">{cfg.reasonLabel}</label>
                  <textarea id="status-reason" autoFocus rows={3} value={statusReason}
                    onChange={(e) => setStatusReason(e.target.value)} placeholder={cfg.reasonPlaceholder}
                    className="w-full resize-none rounded-[9px] border border-[var(--dash-border)] px-[12px] py-[9px] text-[14px] text-[var(--dash-text)] outline-none focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--dash-red-soft)]" />
                </div>
              )}
              {statusError && (
                <div role="alert" className="flex items-center gap-[8px] rounded-[9px] bg-[var(--dash-red-soft)] px-[12px] py-[8px] text-[13px] text-[var(--dash-red-text)]">
                  <AlertCircle className="h-[15px] w-[15px] shrink-0" />{statusError}
                </div>
              )}
              <div className="flex justify-end gap-[8px] pt-[2px]">
                <button type="button" onClick={closeStatusDialog} disabled={statusChanging}
                  className={`${BTN} h-[38px] border border-[var(--dash-border)] bg-white px-[16px] text-[var(--dash-text)] hover:border-[var(--border-strong)]`}>Cancel</button>
                <button type="button" onClick={() => void confirmStatusChange()} disabled={statusChanging || (cfg.reasonRequired && !statusReason.trim())}
                  className={`${BTN} h-[38px] px-[16px] text-white ${btnClass[cfg.confirmStyle] ?? btnClass.primary}`}>
                  {statusChanging && <Loader2 className="h-[14px] w-[14px] animate-spin" />}{cfg.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
