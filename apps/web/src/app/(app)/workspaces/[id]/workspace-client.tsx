'use client';

import { useState, useEffect, useCallback, useMemo, useRef, use } from 'react';
import {
  Plus, Loader2, ArrowLeft, ListTodo, CheckSquare, FileText, Users,
  Trash2, X, MoreHorizontal, Copy, ClipboardCopy, Move, Eye,
  LayoutGrid, ListChecks, History, ChevronDown, ChevronUp, ChevronsUp, ChevronsDown,
  Search,
  AlertTriangle, AlertCircle, Clock, FileCheck, RefreshCw,
  ShieldAlert, UserCircle, Pencil, Settings,
  MessageSquare, GitBranch, Download,
  Layers, Check, GripVertical, ArrowDownWideNarrow, CalendarDays, ChevronRight,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiGet, apiPostAuth, apiPatchAuth, apiDeleteAuth, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useWorkspaceSocket, useSocket } from '@/lib/socket-provider';
import { useToast } from '@/lib/toast-provider';
import type { FileExpiryStatus } from '@/components/status-badge';
import { CreateTaskListModal } from '@/features/workspaces/create-task-list-modal';
import { HeaderSlot } from '@/components/header-slot';
import {
  WorkspaceHeaderIdentity, NeedsAttentionPanel, TaskSummaryPanel, RecentActivityPanel,
  WorkspaceDetailsPanel, OverviewSkeleton, OverviewError, type OverviewAction,
} from '@/features/workspaces/workspace-overview';
import { SelectButton } from '@/features/workspaces/workspace-listing';
import {
  taskListIcon, computeListProgress, countExpiry, ListProgressPanel, ExpirySummaryPanel,
  TaskStatusPill, PriorityBars, Avatar, ExpiryIndicator, DaysLeft, FilterTab, EmptyState,
  TableSkeleton, TH, TD, type ExpiryKind,
} from '@/features/workspaces/workspace-tasks-ui';
import { CreateTaskModal } from '@/features/workspaces/create-task-modal';
import { WorkspaceMembersTab } from '@/features/workspaces/workspace-members-tab';
import { WorkspaceActivityTab, DEFAULT_ACTIVITY_VIEW, type ActivityViewState } from '@/features/workspaces/workspace-activity-tab';
import type { WorkspaceMember, DirectoryUser } from '@/features/workspaces/workspace-members-ui';
import { TaskDetailPanel, type TaskPanelNavigation, type TaskPanelMenuAction } from '@/features/workspaces/task-detail-panel';
import { WorkspaceDocumentsTab } from '@/features/workspaces/workspace-documents-tab';
import { WorkspaceNcrTab } from '@/features/workspaces/workspace-ncr-tab';
import type {
  WorkspaceDetail, TaskListSummary, TaskSummary,
  WorkspaceOverviewData, ExpiryFileRow,
} from '@/features/workspaces/types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

type WorkspaceTab = 'overview' | 'tasks' | 'members' | 'activity' | 'documents' | 'ncr';
// Unit 70 — Tasks tab chrome
const RED_BTN = 'inline-flex h-[42px] shrink-0 items-center justify-center gap-[8px] rounded-[9px] bg-[var(--dash-accent)] px-[18px] text-[15px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2';
const GHOST_BTN = 'inline-flex h-[38px] items-center gap-[8px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[14px] text-[14px] font-medium text-[var(--dash-text)] hover:border-[var(--border-strong)]';
const ICON_BTN = 'inline-flex h-[32px] w-[32px] items-center justify-center rounded-[7px] text-[var(--dash-icon)] transition-colors hover:bg-white hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]';
const NOTE = 'mb-[12px] flex items-center justify-between gap-3 rounded-[10px] border border-[var(--dash-border)] bg-white px-[14px] py-[9px] text-[13.5px] text-[var(--dash-text-label)]';
// Unit 70b — sticky actions column (solid background so scrolled cells never show through)
const STICKY_HEAD = 'sticky right-0 z-[2] bg-[var(--dash-table-head)] shadow-[-10px_0_10px_-10px_rgba(16,24,40,0.18)]';
const STICKY_CELL = 'sticky right-0 z-[2] bg-white shadow-[-10px_0_10px_-10px_rgba(16,24,40,0.18)] group-hover:bg-[var(--dash-table-head)]';
const TAG = 'inline-flex shrink-0 items-center rounded-[6px] px-[7px] py-[1px] text-[11.5px] font-medium';
const CHIP = (active: boolean) => `inline-flex h-[28px] items-center rounded-full px-[11px] text-[12.5px] font-medium transition-colors ${active ? 'bg-[var(--dash-red-soft)] text-[var(--dash-red-text)]' : 'border border-[var(--dash-border)] bg-white text-[var(--dash-text-label)] hover:border-[var(--border-strong)]'}`;

type TaskFilter = 'all' | 'mine' | 'overdue' | 'unassigned' | 'waiting_review' | 'returned' | 'reference' | 'completed' | 'pending_approval';

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

/** Format a UTC ISO string for Kuwait time (UTC+3, no DST) for tooltip display. */
function formatKuwaitTooltip(iso: string | null | undefined): string {
  if (!iso) return 'Not available';
  try {
    return new Date(iso).toLocaleString('en-GB', {
      timeZone: 'Asia/Kuwait',
      day: '2-digit', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
    });
  } catch { return iso; }
}

/** Kuwait date: "23 Jun 2026" */
function formatKuwaitDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      timeZone: 'Asia/Kuwait',
      day: '2-digit', month: 'short', year: 'numeric',
    });
  } catch { return iso; }
}

/** Kuwait time: "12:42 PM" */
function formatKuwaitTime(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kuwait',
      hour: '2-digit', minute: '2-digit', hour12: true,
    });
  } catch { return ''; }
}

type TaskSort = 'manual' | 'newest-created' | 'oldest-created' | 'recently-updated' | 'oldest-updated' | 'expiry-urgency';
// Independent filter dimension — combined (AND) with TaskFilter/search. Separate from Due Date.
type ExpiryFilter = 'all' | 'expired' | 'expiring_soon' | 'missing';

const EXPIRY_RANK: Record<FileExpiryStatus, number> = {
  EXPIRED: 0, EXPIRING_SOON: 1, VALID: 2, MISSING_EXPIRY_DATE: 3,
};

// Sentinel for selectedListId meaning "every task list in this workspace" — distinct from
// the real `null` transient-state used before a workspace has finished loading. Truthy, so
// existing `if (listId)`/`if (selectedListId)` guards keep working unmodified.
const ALL_LISTS_ID = '__ALL__';

export interface WorkspaceClientProps { params: Promise<{ id: string }>; }

export default function WorkspaceDetailClient({ params }: WorkspaceClientProps) {
  const { id: workspaceId } = use(params);
  const { token, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  // URL-driven task open: ?task=:taskId&fileId=:attachmentId
  const urlTaskId  = searchParams.get('task');
  const urlFileId  = searchParams.get('fileId');
  // URL-driven Issues & Actions tab: ?ncr=:id (from notification deep-link)
  const urlNcrId   = searchParams.get('ncr');
  // Dashboard "Requires Attention" deep link: ?attention=<kind> — applied once, through the
  // same handlers the Overview's Workspace Status actions use (no new workflow).
  const urlAttention = searchParams.get('attention');

  // Core
  const [workspace, setWorkspace] = useState<WorkspaceDetail | null>(null);
  const [loading, setLoading]     = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');

  // Tasks
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  // Stable ref — always holds the latest selectedListId without being captured in closures.
  // Used by socket handlers and stable callbacks that are registered once but need current values.
  const selectedListIdRef = useRef<string | null>(null);
  selectedListIdRef.current = selectedListId;

  const [tasks, setTasks]           = useState<TaskSummary[]>([]);
  const [, setTasksLoading] = useState(false); // loading view now keyed on tasksLoadedFor (Unit 70)
  const [tasksError, setTasksError]     = useState('');
  // Default filter: My Tasks for non-elevated/non-manager users (Part 25); managers/elevated default to All
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all'); // adjusted after auth loads
  const [taskSearch, setTaskSearch] = useState('');
  const [taskSort, setTaskSort]     = useState<TaskSort>('manual');
  // Expiry review — independent filter dimension for task-linked file expiry (separate from Due Date)
  const [expiryFilter, setExpiryFilter] = useState<ExpiryFilter>('all');
  const [showExpiryBanner, setShowExpiryBanner] = useState(false);
  // Task-list breakdown chip sub-filter — only meaningful when selectedListId === ALL_LISTS_ID.
  // null = no sub-filter (show all lists' matches). Purely client-side over the already-loaded
  // all-lists dataset — never triggers a refetch, so counts always match visible rows.
  const [expiryListScope, setExpiryListScope] = useState<string | null>(null);
  // Flat, one-row-per-FileAttachment expiry review data — fetched only while expiryFilter !== 'all'.
  // Replaces the task-row table in that mode so the row count matches Workspace Status's file count
  // exactly (a task can carry multiple expired files; the main task table only shows one per task).
  const [expiryFiles, setExpiryFiles]           = useState<ExpiryFileRow[]>([]);
  const [expiryFilesLoading, setExpiryFilesLoading] = useState(false);
  const [expiryFilesError, setExpiryFilesError]     = useState('');
  const [createTaskInitialTitle, setCreateTaskInitialTitle] = useState<string | undefined>(undefined);
  // Unit 70: explicit target list for task creation (All Lists has no single list)
  const [createTaskListId, setCreateTaskListId] = useState<string | null>(null);
  const [showListPicker, setShowListPicker]       = useState(false);
  const [showListHeaderMenu, setShowListHeaderMenu] = useState(false);
  const [expiryFilesLoaded, setExpiryFilesLoaded] = useState(false);
  const [tasksLoadedFor, setTasksLoadedFor]       = useState<string | null>(null);
  const listPickerRef     = useRef<HTMLDivElement | null>(null);
  const listHeaderMenuRef = useRef<HTMLDivElement | null>(null);
  const taskSearchRef     = useRef<HTMLInputElement | null>(null);
  const [openMenuId, setOpenMenuId]         = useState<string | null>(null);
  const [moveTaskId, setMoveTaskId]         = useState<string | null>(null);
  const [moveTargetListId, setMoveTargetListId] = useState('');
  const [moveLoading, setMoveLoading]       = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [selectedTaskId, setSelectedTaskId]     = useState<string | null>(null);
  // Unit 72: Task Details presentation. Expanded = wide overlay; otherwise the panel docks
  // beside the table from 1280px (same breakpoint as TaskDetailPanel's DOCK_QUERY).
  const [taskPanelExpanded, setTaskPanelExpanded] = useState(false);
  const [isDockWide, setIsDockWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const onChange = () => setIsDockWide(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  // Stable ref for selectedTaskId — same pattern as selectedListIdRef
  const selectedTaskIdRef = useRef<string | null>(null);
  selectedTaskIdRef.current = selectedTaskId;
  const [taskUpdateKeys, setTaskUpdateKeys]     = useState<Record<string, number>>({});
  const [linkedRecordsUpdateKeys, setLinkedRecordsUpdateKeys] = useState<Record<string, number>>({});
  const [showCreateList, setShowCreateList] = useState(false);
  const [showCreateTask, setShowCreateTask] = useState(false);

  // Members
  const [members, setMembers]           = useState<WorkspaceMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<'none' | 'forbidden' | 'failed'>('none');
  // Unit 74: active users for the Add member drawer (null = loading, 'error' = failed).
  const [allUsers, setAllUsers]         = useState<DirectoryUser[] | null | 'error'>(null);
  const [showAddMember, setShowAddMember] = useState(false);

  // Department assignment modal (for DEPARTMENT_NOT_ASSIGNED setup reason)
  const [showAssignDeptModal, setShowAssignDeptModal]     = useState(false);
  const [availableDepts, setAvailableDepts]               = useState<{id: string; name: string; code: string}[]>([]);
  const [selectedDeptId, setSelectedDeptId]               = useState('');
  const [assignDeptLoading, setAssignDeptLoading]         = useState(false);
  const [assignDeptError, setAssignDeptError]             = useState('');

  // Overview
  const [overview, setOverview]           = useState<WorkspaceOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewStale, setOverviewStale] = useState(false);
  const [overviewError, setOverviewError] = useState(false);

  // Activity
  // Unit 75: the Activity tab loads its own paged data; the page keeps its filters (so View → back
  // returns to the same view) and the live "new activity" flag set by workspace socket events.
  const [activityView, setActivityView]       = useState<ActivityViewState>(DEFAULT_ACTIVITY_VIEW);
  const [activityStale, setActivityStale]     = useState(false);
  const clearActivityStale = useCallback(() => setActivityStale(false), []);
  // Issue opened from Activity → View (consumed when its detail panel closes)
  const [ncrOpenId, setNcrOpenId]             = useState<string | null>(null);

  // Member search / filter

  // Task-list rename
  const [renamingListId, setRenamingListId] = useState<string | null>(null);
  const [renameValue, setRenameValue]       = useState('');

  // Task-list context menu
  const [openListMenuId, setOpenListMenuId] = useState<string | null>(null);
  const listMenuRef = useRef<HTMLDivElement | null>(null);

  // Delete confirmation modals (task + task list) — require typing "DELETE"
  const [deleteTaskModalId, setDeleteTaskModalId]       = useState<string | null>(null);
  const [deleteTaskConfirmText, setDeleteTaskConfirmText] = useState('');
  const [deleteTaskLoading, setDeleteTaskLoading]       = useState(false);
  const [deleteListModalId, setDeleteListModalId]       = useState<string | null>(null);
  const [deleteListConfirmText, setDeleteListConfirmText] = useState('');
  const [deleteListLoading, setDeleteListLoading]       = useState(false);

  // Quick Add dropdown
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const quickAddRef = useRef<HTMLDivElement | null>(null);

  // Workspace settings dropdown
  const [showWsSettings, setShowWsSettings] = useState(false);
  const wsSettingsRef = useRef<HTMLDivElement | null>(null);

  // Tab refresh keys and stale indicators
  const [docsRefreshKey, setDocsRefreshKey] = useState(0);
  const [docsStale, setDocsStale]           = useState(false);
  const [ncrRefreshKey, setNcrRefreshKey]   = useState(0);
  // Unit 73: Quick add → Raise issue opens the Issues tab's drawer.
  const [raiseIssueKey, setRaiseIssueKey]   = useState(0);
  const [ncrStale, setNcrStale]             = useState(false);

  // Debounced workspace refresh — keeps workspace.metrics and header chips fresh
  const wsRefreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Inline assignee dropdown (lazy-loaded eligible users, one fetch per workspace)
  interface EligibleUser { id: string; fullName: string; email: string; department: { id: string; name: string } | null; roleInWorkspace: string; }
  const [eligibleUsers, setEligibleUsers]       = useState<EligibleUser[]>([]);
  const [eligibleUsersLoading, setEligibleUsersLoading] = useState(false);
  const [eligibleUsersError, setEligibleUsersError]     = useState('');
  const [openAssigneeDropdownId, setOpenAssigneeDropdownId] = useState<string | null>(null);
  const [assigneeUpdating, setAssigneeUpdating] = useState<Set<string>>(new Set());
  const [assigneeSearch, setAssigneeSearch]     = useState('');
  const assigneeDropdownRef = useRef<HTMLDivElement | null>(null);

  // Local task list order (overrides workspace.taskLists for display after reorder)
  const [localListOrder, setLocalListOrder] = useState<string[] | null>(null);
  const [listReorderSaving, setListReorderSaving] = useState(false);
  // Task reorder
  const [taskReorderSaving, setTaskReorderSaving] = useState(false);
  // Drag-and-drop state
  const [dragTaskId, setDragTaskId]       = useState<string | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Permissions — incorporate workspace-member role
  const myWsRole         = workspace?.myRole ?? null;
  const myWsAccess       = workspace?.myAccess ?? null;
  const isElevatedAccess = myWsAccess === 'elevated';
  const canCollaborate   = isElevatedAccess || ['OWNER', 'MANAGER', 'MEMBER'].includes(myWsRole ?? '');
  const canManageWs      = isElevatedAccess || ['OWNER', 'MANAGER'].includes(myWsRole ?? '');

  const isSuperAdmin     = (user?.roles as string[] | undefined)?.includes('SUPER_ADMIN') ?? false;
  const canManageMembers = (user?.permissions?.includes('project.update') ?? false) || canManageWs;
  // Permanent deletion is SUPER_ADMIN only — backend enforces this; frontend mirrors for UX
  const canDeleteTask    = isSuperAdmin;
  // Inline assignee control: Super User/Admin or workspace Manager/Owner
  const canAssignTasks   = canManageWs || isElevatedAccess;

  // Fine-grained action permissions — used to show/hide UI controls accurately (Part 15-17, 19)
  // canCreateOfficialTask: elevated/manager path — task goes live immediately with full options
  const canCreateOfficialTask = (user?.permissions?.includes('tasks.create') ?? false) || isElevatedAccess || canManageWs;
  // canCreatePendingTask: workspace MEMBER path — task is created PENDING and goes live after approval
  const canCreatePendingTask  = myWsRole === 'MEMBER' && !isElevatedAccess;
  // canAddTask: combined gate for the Add Task button (both paths lead to same modal)
  const canAddTask             = canCreateOfficialTask || canCreatePendingTask;
  const canCreateTask          = canCreateOfficialTask; // retained for reference-items / task-list features
  const canCreateTaskList  = (user?.permissions?.includes('project.create') ?? false) || isElevatedAccess || canManageWs;
  const canUploadDocument  = (user?.permissions?.includes('documents.create') ?? false) || isElevatedAccess;
  const canCreateIssue     = (user?.permissions?.includes('ncr.create') ?? false) || isElevatedAccess;

  const { showToast } = useToast();
  const { connected, reconnecting } = useSocket();
  const [lastOverviewRefresh, setLastOverviewRefresh] = useState<Date | null>(null);
  const nowRef = useRef(new Date());
  // Highlighted file from expiry alert deep-link
  const [highlightedFileId, setHighlightedFileId] = useState<string | null>(urlFileId);
  // Whether we've already applied the URL task / NCR deep-link (to run only once)
  const urlTaskAppliedRef = useRef(false);
  const urlNcrAppliedRef  = useRef(false);
  const urlAttentionAppliedRef = useRef(false);
  // Initial filters handed to the Documents / Issues tabs by an ?attention= deep link.
  const [attentionDocStatus, setAttentionDocStatus] = useState<string | undefined>(undefined);
  const [attentionIssueFilter, setAttentionIssueFilter] = useState<{ overdueOnly: boolean; status: string } | null>(null);

  // Close menus on outside click
  useEffect(() => {
    if (!openMenuId) return;
    const h = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpenMenuId(null);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [openMenuId]);

  useEffect(() => {
    if (!showQuickAdd) return;
    const h = (e: MouseEvent) => {
      if (quickAddRef.current && !quickAddRef.current.contains(e.target as Node)) setShowQuickAdd(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [showQuickAdd]);

  useEffect(() => {
    if (!openListMenuId) return;
    const h = (e: MouseEvent) => {
      if (listMenuRef.current && !listMenuRef.current.contains(e.target as Node)) setOpenListMenuId(null);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [openListMenuId]);

  useEffect(() => {
    if (!showWsSettings) return;
    const h = (e: MouseEvent) => {
      if (wsSettingsRef.current && !wsSettingsRef.current.contains(e.target as Node)) setShowWsSettings(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [showWsSettings]);

  useEffect(() => {
    if (!openAssigneeDropdownId) return;
    const h = (e: MouseEvent) => {
      if (assigneeDropdownRef.current && !assigneeDropdownRef.current.contains(e.target as Node)) {
        setOpenAssigneeDropdownId(null);
        setAssigneeSearch('');
      }
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [openAssigneeDropdownId]);

  // ── Loaders ──────────────────────────────────────────────────────────────────

  const loadWorkspace = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const ws = await apiGet<WorkspaceDetail>(`/workspaces/${workspaceId}`, token);
      setWorkspace(ws);
      // Preserve the current selection if it still exists; only fall back to the first
      // list when no valid selection is held. Using the functional form of setSelectedListId
      // ensures we read the CURRENT state at update time, not a stale closure value.
      setSelectedListId((currentId) => {
        if (currentId && (currentId === ALL_LISTS_ID || ws.taskLists.some((tl) => tl.id === currentId))) return currentId;
        return ws.taskLists[0]?.id ?? null;
      });
    } catch (err) {
      if (err instanceof ApiError && (err.statusCode === 403 || err.statusCode === 404)) {
        setAccessDenied(true);
      }
    }
    finally { setLoading(false); }
  // selectedListId removed from deps: functional setSelectedListId reads current state at update time.
  // This makes loadWorkspace stable so socket handlers registered once always call the correct version.
  }, [token, workspaceId]);

  // Background workspace refresh — same selection-preservation logic but no loading spinner.
  // Used by debouncedRefreshWorkspace and realtime handlers to update counts without disrupting UX.
  const refreshWorkspaceQuiet = useCallback(async () => {
    if (!token) return;
    try {
      const ws = await apiGet<WorkspaceDetail>(`/workspaces/${workspaceId}`, token);
      setWorkspace(ws);
      setSelectedListId((currentId) => {
        if (currentId && (currentId === ALL_LISTS_ID || ws.taskLists.some((tl) => tl.id === currentId))) return currentId;
        return ws.taskLists[0]?.id ?? null;
      });
    } catch { /* non-critical: realtime refresh failure is silent */ }
  }, [token, workspaceId]);

  const loadTasks = useCallback(async () => {
    // Read the ref so this stable callback always fetches the CURRENTLY selected list,
    // even when called from a stale socket handler closure.
    const listId = selectedListIdRef.current;
    if (!token || !listId) return;
    setTasksLoading(true);
    setTasksError('');
    try {
      // Include workspaceId so the backend applies workspace-access checks (not the global STAFF filter).
      // Policy Option A: workspace members can see all tasks in the list; personal "My Tasks" filter
      // applied client-side as the default view.
      // ALL_LISTS_ID omits taskListId entirely — the backend already returns every root task
      // across all lists in the workspace when taskListId is not provided.
      const listQuery = listId === ALL_LISTS_ID ? '' : `&taskListId=${listId}`;
      const data = await apiGet<TaskSummary[]>(
        `/tasks?workspaceId=${workspaceId}${listQuery}`,
        token,
      );
      // Discard stale responses: if the user switched lists while this request was in flight,
      // applying the response would show the wrong tasks.
      if (selectedListIdRef.current !== listId) return;
      // Root tasks only — subtasks are displayed inside their parent task detail panel.
      setTasks(data.filter((t) => t.parentTaskId === null));
      setTasksLoadedFor(listId);
    } catch (err) {
      if (selectedListIdRef.current === listId) {
        setTasksError(err instanceof Error ? err.message : 'Failed to load tasks.');
      }
    }
    finally {
      if (selectedListIdRef.current === listId) setTasksLoading(false);
    }
  // selectedListId removed from deps: uses selectedListIdRef.current so the callback is stable.
  // selectedListId kept in the effect below so the effect still fires on list-click.
  }, [token, workspaceId]);

  // Flat, workspace-scoped, one-row-per-file expiry data — powers the expiry-review table
  // whenever expiryFilter !== 'all'. Always workspace-wide (never taskListId-scoped); list
  // scoping is applied client-side (same pattern as expiryListScope), so switching lists
  // while reviewing doesn't require a refetch.
  const loadExpiryFiles = useCallback(async () => {
    if (!token) return;
    setExpiryFilesLoading(true);
    setExpiryFilesError('');
    try {
      const data = await apiGet<ExpiryFileRow[]>(
        `/file-attachments/expiring?workspaceId=${workspaceId}`,
        token,
      );
      setExpiryFiles(data);
      setExpiryFilesLoaded(true);
    } catch (err) {
      setExpiryFilesError(err instanceof Error ? err.message : 'Failed to load expiry review data.');
    } finally {
      setExpiryFilesLoading(false);
    }
  }, [token, workspaceId]);

  const loadMembers = useCallback(async () => {
    if (!token) return;
    setMembersLoading(true);
    try {
      const data = await apiGet<WorkspaceMember[]>(`/workspaces/${workspaceId}/members`, token);
      setMembers(data);
      setMembersError('none');
    } catch (err) {
      // A failed load is an error state, never an empty member list.
      setMembersError(err instanceof ApiError && err.statusCode === 403 ? 'forbidden' : 'failed');
    }
    finally { setMembersLoading(false); }
  }, [token, workspaceId]);

  const loadDirectoryUsers = useCallback(() => {
    if (!token) return;
    setAllUsers(null);
    apiGet<DirectoryUser[]>('/users/search?isActive=true', token).then(setAllUsers).catch(() => setAllUsers('error'));
  }, [token]);

  const loadOverview = useCallback(async () => {
    if (!token) return;
    setOverviewLoading(true);
    setOverviewStale(false);
    try {
      const data = await apiGet<WorkspaceOverviewData>(`/workspaces/${workspaceId}/overview`, token);
      setOverview(data);
      setOverviewError(false);
      setLastOverviewRefresh(new Date());
    } catch { setOverviewError(true); }
    finally { setOverviewLoading(false); }
  }, [token, workspaceId]);

  // Debounced workspace refresh — prevents N+1 on rapid events (spec Parts 10-12).
  // Uses refreshWorkspaceQuiet (no loading spinner) so the UI is not disrupted during background refresh.
  const debouncedRefreshWorkspace = useCallback(() => {
    if (wsRefreshDebounceRef.current) clearTimeout(wsRefreshDebounceRef.current);
    wsRefreshDebounceRef.current = setTimeout(() => {
      void refreshWorkspaceQuiet();
      wsRefreshDebounceRef.current = null;
    }, 350);
  }, [refreshWorkspaceQuiet]);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);
  useEffect(() => { if (selectedListId) void loadTasks(); }, [loadTasks, selectedListId]);
  // Fetch the flat expiry-file list only while actually reviewing expiry — avoids an extra
  // request on every normal Tasks-tab visit. Independent of selectedListId (always workspace-wide).
  // Unit 70: also load while the Tasks tab is open (Expiry dates summary), and refresh
  // whenever the workspace summary refreshes (uploads/renewals change expiry state).
  useEffect(() => { if (activeTab === 'tasks' || expiryFilter !== 'all') void loadExpiryFiles(); }, [loadExpiryFiles, expiryFilter, activeTab, workspace]);
  // "/" focuses task search (ignored while typing in any field).
  useEffect(() => {
    if (activeTab !== 'tasks') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      e.preventDefault();
      taskSearchRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [activeTab]);
  useEffect(() => {
    if (!showListPicker && !showListHeaderMenu) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (listPickerRef.current && !listPickerRef.current.contains(t)) setShowListPicker(false);
      if (listHeaderMenuRef.current && !listHeaderMenuRef.current.contains(t)) setShowListHeaderMenu(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setShowListPicker(false); setShowListHeaderMenu(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [showListPicker, showListHeaderMenu]);

  // Set default task filter based on role: Members default to "My Tasks"; elevated/managers default to "All".
  // Only set on initial workspace load (once workspace.myRole is known) and not when a URL deep-link overrides.
  useEffect(() => {
    if (!workspace) return;
    if (urlTaskId) return; // deep-link: keep 'all' so the specific task list is visible
    if (urlAttention) return; // ?attention= sets its own filter
    const defaultFilter = (!isElevatedAccess && myWsRole === 'MEMBER') ? 'mine' : 'all';
    setTaskFilter(defaultFilter);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace?.id, isElevatedAccess, myWsRole]);

  // Auto-open task from URL deep-link (?task=:id&fileId=:id)
  useEffect(() => {
    if (!urlTaskId || !token || !workspace || urlTaskAppliedRef.current) return;
    urlTaskAppliedRef.current = true;
    setActiveTab('tasks');
    setSelectedTaskId(urlTaskId);
    if (urlFileId) setHighlightedFileId(urlFileId);
    // Resolve task's list so the left sidebar highlights correctly
    apiGet<{ taskListId: string }>(`/tasks/${urlTaskId}`, token)
      .then((task) => { if (task?.taskListId) setSelectedListId(task.taskListId); })
      .catch(() => {}); // graceful — task detail still opens even if list select fails
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace, urlTaskId, token]);
  // Apply a dashboard Requires Attention deep link (?attention=<kind>) once the workspace is known.
  // UI permissions are checked here only for presentation; the server re-checks every action.
  useEffect(() => {
    if (!urlAttention || !workspace || urlAttentionAppliedRef.current) return;
    urlAttentionAppliedRef.current = true;
    const taskView = (filter: Extract<OverviewAction, { kind: 'tasks' }>['filter']) => handleOverviewAction({ kind: 'tasks', filter, allLists: true });
    switch (urlAttention) {
      case 'expired-files':      openExpiryReview('expired'); break;
      case 'expiring-files':     openExpiryReview('expiring_soon'); break;
      case 'missing-expiry':     openExpiryReview('missing'); break;
      case 'overdue-tasks':      taskView('overdue'); break;
      case 'unassigned-tasks':   taskView('unassigned'); break;
      case 'awaiting-review':    taskView('waiting_review'); break;
      case 'pending-approval':   taskView('pending_approval'); break;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- applies a one-time URL deep link, like ?task= / ?ncr=
      case 'documents-review':   setAttentionDocStatus('UNDER_REVIEW'); setActiveTab('documents'); break;
      case 'overdue-issues':     setAttentionIssueFilter({ overdueOnly: true, status: '' }); setActiveTab('ncr'); break;
      case 'issues-verification': setAttentionIssueFilter({ overdueOnly: false, status: 'SUBMITTED' }); setActiveTab('ncr'); break;
      case 'no-members':         setActiveTab('members'); break;
      // Super User dashboard (scoped KPIs / activity rows): open the tab, existing default filters.
      case 'tasks':              taskView('all'); break;
      case 'issues':             handleOverviewAction({ kind: 'tab', tab: 'ncr' }); break;
      case 'activity':           handleOverviewAction({ kind: 'tab', tab: 'activity' }); break;
      case 'no-department':      if (canManageWs) handleOverviewAction({ kind: 'assign-dept' }); break;
      default: break; // unknown value: stay on Overview
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace, urlAttention]);
  // Auto-switch to Issues tab from URL deep-link (?ncr=:id)
  useEffect(() => {
    if (!urlNcrId || !workspace || urlNcrAppliedRef.current) return;
    urlNcrAppliedRef.current = true;
    setActiveTab('ncr');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace, urlNcrId]);

  useEffect(() => { if (activeTab === 'overview') void loadOverview(); }, [activeTab, loadOverview]);
  useEffect(() => {
    if (activeTab === 'members') {
      void loadMembers();
      if (canManageMembers && token)
        loadDirectoryUsers();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Reorder is only available when the full unfiltered manual-order list is visible
  const isReorderEnabled = canCollaborate && taskFilter === 'all' && !taskSearch.trim() && taskSort === 'manual' && expiryFilter === 'all' && selectedListId !== ALL_LISTS_ID;

  // ── Filtered tasks ────────────────────────────────────────────────────────────

  const filteredTasks = useMemo(() => {
    const now = nowRef.current;
    let list = tasks;
    if (taskFilter === 'mine')           list = list.filter((t) => t.assigneeId === user?.id);
    if (taskFilter === 'overdue')        list = list.filter((t) => !t.isReference && t.dueDate && new Date(t.dueDate) < now && t.status !== 'COMPLETED' && t.status !== 'CANCELLED');
    if (taskFilter === 'unassigned')     list = list.filter((t) => !t.assigneeId);
    if (taskFilter === 'completed')      list = list.filter((t) => t.status === 'COMPLETED');
    if (taskFilter === 'waiting_review') list = list.filter((t) => t.status === 'WAITING_REVIEW');
    if (taskFilter === 'returned')       list = list.filter((t) => t.status === 'REJECTED');
    if (taskFilter === 'reference')        list = list.filter((t) => t.isReference === true);
    if (taskFilter === 'pending_approval') list = list.filter((t) => t.approvalStatus === 'PENDING');
    // Expiry filter — independent dimension, AND-combined with the status filter above
    if (expiryFilter === 'expired')       list = list.filter((t) => t.fileExpiry?.status === 'EXPIRED');
    if (expiryFilter === 'expiring_soon') list = list.filter((t) => t.fileExpiry?.status === 'EXPIRING_SOON');
    if (expiryFilter === 'missing')       list = list.filter((t) => t.fileExpiry?.status === 'MISSING_EXPIRY_DATE');
    // Breakdown-chip sub-filter — only applies in All Lists mode with an expiry filter active
    if (selectedListId === ALL_LISTS_ID && expiryListScope) list = list.filter((t) => t.taskList.id === expiryListScope);
    if (taskSearch.trim()) list = list.filter((t) => t.title.toLowerCase().includes(taskSearch.toLowerCase()));
    // Apply sort — manual = preserve sortOrder from backend
    if (taskSort === 'newest-created')   return [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    if (taskSort === 'oldest-created')   return [...list].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (taskSort === 'recently-updated') return [...list].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    if (taskSort === 'oldest-updated')   return [...list].sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());
    if (taskSort === 'expiry-urgency')   return [...list].sort((a, b) => {
      const ar = a.fileExpiry ? EXPIRY_RANK[a.fileExpiry.status] : 4;
      const br = b.fileExpiry ? EXPIRY_RANK[b.fileExpiry.status] : 4;
      if (ar !== br) return ar - br;
      return (a.fileExpiry?.daysLeft ?? Infinity) - (b.fileExpiry?.daysLeft ?? Infinity);
    });
    return list;
  }, [tasks, taskFilter, taskSearch, taskSort, expiryFilter, selectedListId, expiryListScope, user?.id]);


  // ── Task Details panel (Unit 72) ───────────────────────────────────────────
  // The panel belongs to the Tasks tab — it is only rendered there (see the mount below).
  /** Docked beside the table: the table shows its compact column set (restored on close). */
  const compactTable = !!selectedTaskId && activeTab === 'tasks' && isDockWide && !taskPanelExpanded;

  // Task-list breakdown for the expiry review chips (req. #8) — counts FILES, not tasks,
  // from the flat expiryFiles dataset, so "LAB: 18" means 18 files, matching Workspace
  // Status's file-granular count exactly (a task can carry multiple expired files).
  const expiryListBreakdown = useMemo(() => {
    if (selectedListId !== ALL_LISTS_ID || expiryFilter === 'all') return [];
    const statusMatch = (f: ExpiryFileRow) =>
      expiryFilter === 'expired' ? f.status === 'EXPIRED' :
      expiryFilter === 'expiring_soon' ? f.status === 'EXPIRING_SOON' :
      f.status === 'MISSING_EXPIRY_DATE';
    const counts = new Map<string, { name: string; count: number }>();
    for (const f of expiryFiles) {
      if (!f.task?.taskList || !statusMatch(f)) continue;
      const entry = counts.get(f.task.taskList.id) ?? { name: f.task.taskList.name, count: 0 };
      entry.count += 1;
      counts.set(f.task.taskList.id, entry);
    }
    return Array.from(counts.entries())
      .map(([id, v]) => ({ id, name: v.name, count: v.count }))
      .sort((a, b) => b.count - a.count);
  }, [expiryFiles, selectedListId, expiryFilter]);

  // Filtered, list-scoped expiry file rows for the review table itself — same list-scoping
  // pattern already used for the (now-unused-in-this-mode) task rows.
  const filteredExpiryFiles = useMemo(() => {
    let list = expiryFiles.filter((f) => {
      if (expiryFilter === 'expired')       return f.status === 'EXPIRED';
      if (expiryFilter === 'expiring_soon') return f.status === 'EXPIRING_SOON';
      if (expiryFilter === 'missing')       return f.status === 'MISSING_EXPIRY_DATE';
      return true;
    });
    if (selectedListId === ALL_LISTS_ID) {
      if (expiryListScope) list = list.filter((f) => f.task?.taskList?.id === expiryListScope);
    } else if (selectedListId) {
      list = list.filter((f) => f.task?.taskList?.id === selectedListId);
    }
    if (taskSearch.trim()) {
      const q = taskSearch.toLowerCase();
      list = list.filter((f) =>
        (f.displayName ?? f.originalFileName).toLowerCase().includes(q) ||
        (f.task?.title ?? '').toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => {
      const rank = (s: string) => s === 'EXPIRED' ? 0 : s === 'EXPIRING_SOON' ? 1 : s === 'VALID' ? 2 : 3;
      const r = rank(a.status) - rank(b.status);
      if (r !== 0) return r;
      return (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity);
    });
  }, [expiryFiles, expiryFilter, selectedListId, expiryListScope, taskSearch]);

  // Unit 70 — left-panel data. Progress uses the loaded rows for the selected scope
  // (never search/filter results); expiry counts use the same file rows as the review.
  const listProgress = useMemo(() => computeListProgress(tasks), [tasks]);
  const scopeExpiryCounts = useMemo(() => countExpiry(
    selectedListId === ALL_LISTS_ID ? expiryFiles : expiryFiles.filter((f) => f.task?.taskList?.id === selectedListId),
  ), [expiryFiles, selectedListId]);

  function filterCount(f: TaskFilter) {
    const now = nowRef.current;
    if (f === 'mine')           return tasks.filter((t) => t.assigneeId === user?.id).length;
    if (f === 'overdue')        return tasks.filter((t) => !t.isReference && t.dueDate && new Date(t.dueDate) < now && t.status !== 'COMPLETED' && t.status !== 'CANCELLED').length;
    if (f === 'unassigned')     return tasks.filter((t) => !t.assigneeId).length;
    if (f === 'completed')      return tasks.filter((t) => t.status === 'COMPLETED').length;
    if (f === 'waiting_review') return tasks.filter((t) => t.status === 'WAITING_REVIEW').length;
    if (f === 'returned')       return tasks.filter((t) => t.status === 'REJECTED').length;
    if (f === 'reference')        return tasks.filter((t) => t.isReference === true).length;
    if (f === 'pending_approval') return tasks.filter((t) => t.approvalStatus === 'PENDING').length;
    return tasks.length;
  }

  // ── Socket handlers ───────────────────────────────────────────────────────────

  const socketHandlers = useMemo(() => ({
    'task.created': (data: Record<string, unknown>) => {
      if (data.workspaceId === workspaceId) {
        void loadTasks();
        setOverviewStale(true);
        setActivityStale(true); // new task may be relevant to current user
        debouncedRefreshWorkspace(); // refresh workspace.metrics for header + Task Summary
      }
    },
    'task.updated': (data: Record<string, unknown>) => {
      if (data.workspaceId !== workspaceId) return;
      const tid = data.id as string | undefined;
      const incomingUpdatedAt = data.updatedAt as string | undefined;
      const newStatus = data.newStatus as string | undefined;
      const completedAt = data.completedAt as string | null | undefined;
      // Apply status + timestamp directly to local state (stale-safe, avoids full refetch lag)
      if (tid && incomingUpdatedAt) {
        setTasks((prev) => prev.map((t) => {
          if (t.id !== tid) return t;
          if (t.updatedAt && incomingUpdatedAt <= t.updatedAt) return t; // stale-event protection
          return {
            ...t,
            updatedAt: incomingUpdatedAt,
            ...(newStatus ? { status: newStatus } : {}),
            ...(completedAt !== undefined ? { completedAt } : {}),
          };
        }));
      }
      void loadTasks(); // full refetch for other field changes
      setOverviewStale(true);
      setActivityStale(true); // task update may appear in activity feed
      debouncedRefreshWorkspace(); // keep header chips + Task Summary current
      // Use ref so this handler — registered once at socket connect — reads the current task ID
      if (tid && tid === selectedTaskIdRef.current) setTaskUpdateKeys((p) => ({ ...p, [tid]: (p[tid] ?? 0) + 1 }));
    },
    'task.deleted': (data: Record<string, unknown>) => {
      if (data.workspaceId !== workspaceId) return;
      const tid = data.id as string | undefined;
      if (tid) setTasks((prev) => prev.filter((t) => t.id !== tid));
      // Use ref so this handler reads the current selected task even with a stale closure
      if (tid === selectedTaskIdRef.current) { setSelectedTaskId(null); showToast('This task was deleted by another user.'); }
      setOverviewStale(true);
      debouncedRefreshWorkspace();
    },
    'workspace.member.added': () => {
      void loadMembers();
      setOverviewStale(true);
      setActivityStale(true); // membership event may be relevant to current user
      debouncedRefreshWorkspace(); // operationalMembers chip needs refresh
      showToast('Workspace member added by another user');
    },
    'workspace.member.removed': () => {
      void loadMembers();
      setOverviewStale(true);
      setActivityStale(true);
      debouncedRefreshWorkspace();
      showToast('Workspace member removed by another user');
    },
    'workspace.access.removed': (data: Record<string, unknown>) => {
      if (data.workspaceId === workspaceId) { showToast('Your access to this workspace has been removed.'); router.push('/workspaces'); }
    },
    'comment.created': (data: Record<string, unknown>) => {
      const taskId = data.taskId as string | undefined;
      // Use ref so registered-once handler reads the currently open task, not the initial value
      if (taskId && taskId === selectedTaskIdRef.current) {
        setTaskUpdateKeys((p) => ({ ...p, [taskId]: (p[taskId] ?? 0) + 1 }));
      }
    },
    'comment.updated': () => showToast('Task comment updated by another user'),
    'comment.deleted': () => showToast('Task comment deleted by another user'),
    'attachment.created': (data: Record<string, unknown>) => {
      if (data.workspaceId === workspaceId || !data.workspaceId) {
        setOverviewStale(true);
        setActivityStale(true); // file upload on assigned task appears in activity
        debouncedRefreshWorkspace(); // expiry data may change workspace status
        showToast('Attachment added by another user');
      }
    },
    'attachment.updated': (data: Record<string, unknown>) => {
      if (data.workspaceId === workspaceId || !data.workspaceId) {
        setOverviewStale(true);
        setActivityStale(true);
        debouncedRefreshWorkspace(); // renewal may remove CRITICAL status
      }
    },
    'attachment.deleted': () => showToast('Attachment removed by another user'),
    'document.created': () => { setOverviewStale(true); setDocsRefreshKey((k) => k + 1); setDocsStale(true); debouncedRefreshWorkspace(); showToast('A new document was uploaded by another user'); },
    'document.updated': () => { setOverviewStale(true); setDocsRefreshKey((k) => k + 1); setDocsStale(true); debouncedRefreshWorkspace(); },
    'evidence.updated': () => { setOverviewStale(true); },
    'ncr.created': () => { setOverviewStale(true); setNcrRefreshKey((k) => k + 1); setNcrStale(true); debouncedRefreshWorkspace(); showToast('A new issue was raised by another user'); },
    'ncr.updated': () => { setOverviewStale(true); setNcrRefreshKey((k) => k + 1); setNcrStale(true); debouncedRefreshWorkspace(); },
    'task.moved': (data: Record<string, unknown>) => {
      if (data.workspaceId === workspaceId) { void loadTasks(); setOverviewStale(true); debouncedRefreshWorkspace(); }
    },
    'linked_record.created': (data: Record<string, unknown>) => {
      const sourceId = data.sourceId as string | undefined;
      if (sourceId && sourceId === selectedTaskIdRef.current) {
        setLinkedRecordsUpdateKeys((p) => ({ ...p, [sourceId]: (p[sourceId] ?? 0) + 1 }));
        showToast('Linked records updated by another user');
      }
    },
    'linked_record.deleted': (data: Record<string, unknown>) => {
      const sourceId = data.sourceId as string | undefined;
      if (sourceId && sourceId === selectedTaskIdRef.current) {
        setLinkedRecordsUpdateKeys((p) => ({ ...p, [sourceId]: (p[sourceId] ?? 0) + 1 }));
        showToast('A linked record was removed by another user');
      }
    },
    // Reorder events: quiet refresh preserves selection; no loading spinner
    'task_list.reordered': () => {
      setLocalListOrder(null); // clear local override so fresh workspace data takes effect
      void refreshWorkspaceQuiet();
    },
    'task.reordered': (data: Record<string, unknown>) => {
      // Use ref so this check works even with a stale socket handler closure
      if ((data.taskListId as string | undefined) === selectedListIdRef.current) {
        void loadTasks();
      }
    },
  // Refs (selectedListIdRef, selectedTaskIdRef) are captured once and always hold current values.
  // loadTasks, debouncedRefreshWorkspace, refreshWorkspaceQuiet are stable (no selectedListId dep).
  // Removing selectedListId/selectedTaskId/loadWorkspace from deps since they're handled via refs/stable fns.
  }), [workspaceId, loadTasks, loadMembers, refreshWorkspaceQuiet, debouncedRefreshWorkspace, showToast, router]);

  useWorkspaceSocket(workspaceId, socketHandlers, () => {
    // On socket reconnect: if on overview tab, refresh immediately; otherwise mark stale
    if (activeTab === 'overview') void loadOverview();
    else setOverviewStale(true);
  });

  // ── Actions ───────────────────────────────────────────────────────────────────

  async function handleDuplicate(taskId: string) {
    if (!token) return;
    setOpenMenuId(null);
    try {
      const copy = await apiPostAuth<TaskSummary>(`/tasks/${taskId}/duplicate`, {}, token);
      setTasks((prev) => [...prev, copy]);
      showToast('Task duplicated');
    } catch { showToast('Failed to duplicate task'); }
  }

  function handleDeleteTask(taskId: string) {
    setOpenMenuId(null);
    setDeleteTaskModalId(taskId);
    setDeleteTaskConfirmText('');
  }

  async function handleConfirmDeleteTask() {
    if (!token || !deleteTaskModalId || deleteTaskConfirmText !== 'DELETE') return;
    setDeleteTaskLoading(true);
    try {
      await apiDeleteAuth(`/tasks/${deleteTaskModalId}`, token);
      setTasks((prev) => prev.filter((t) => t.id !== deleteTaskModalId));
      if (selectedTaskId === deleteTaskModalId) setSelectedTaskId(null);
      showToast('Task permanently deleted');
      setDeleteTaskModalId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete task');
    } finally {
      setDeleteTaskLoading(false);
    }
  }

  function handleDeleteTaskList(listId: string) {
    setOpenListMenuId(null);
    setDeleteListModalId(listId);
    setDeleteListConfirmText('');
  }

  async function handleConfirmDeleteTaskList() {
    if (!token || !deleteListModalId || deleteListConfirmText !== 'DELETE') return;
    setDeleteListLoading(true);
    try {
      await apiDeleteAuth(`/task-lists/${deleteListModalId}`, token);
      setWorkspace((prev) => prev ? {
        ...prev,
        taskLists: prev.taskLists.filter((l) => l.id !== deleteListModalId),
      } : prev);
      if (selectedListId === deleteListModalId) setSelectedListId(null);
      showToast('Task list permanently deleted');
      setDeleteListModalId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete task list');
    } finally {
      setDeleteListLoading(false);
    }
  }

  async function handleMoveTask() {
    if (!token || !moveTaskId || !moveTargetListId) return;
    setMoveLoading(true);
    try {
      const updated = await apiPatchAuth<TaskSummary>(`/tasks/${moveTaskId}`, { taskListId: moveTargetListId }, token);
      setTasks((prev) => prev.filter((t) => t.id !== moveTaskId));
      if (selectedTaskId === moveTaskId) setSelectedTaskId(null);
      showToast(`Moved to "${updated.taskList.name}"`);
    } catch { showToast('Failed to move task'); }
    finally { setMoveLoading(false); setMoveTaskId(null); setMoveTargetListId(''); }
  }

  function copyTaskLink(taskId: string) {
    void navigator.clipboard.writeText(`${window.location.origin}/workspaces/${workspaceId}?task=${taskId}`);
    showToast('Link copied to clipboard');
    setOpenMenuId(null);
  }

  async function loadEligibleUsers() {
    if (!token || eligibleUsers.length > 0 || eligibleUsersLoading) return;
    setEligibleUsersLoading(true);
    setEligibleUsersError('');
    try {
      const data = await apiGet<Array<{ id: string; fullName: string; email: string; department: { id: string; name: string } | null; roleInWorkspace: string }>>(`/workspaces/${workspaceId}/members/eligible`, token);
      setEligibleUsers(data);
    } catch {
      setEligibleUsersError('Unable to load eligible users. Retry.');
    } finally {
      setEligibleUsersLoading(false);
    }
  }

  async function handleInlineAssign(taskId: string, newAssigneeId: string | null) {
    if (!token || assigneeUpdating.has(taskId)) return;
    // Confirm unassign for in-progress/waiting-review tasks
    if (newAssigneeId === null) {
      const t = tasks.find((t) => t.id === taskId);
      if (t && ['IN_PROGRESS', 'WAITING_REVIEW'].includes(t.status)) {
        if (!confirm('Unassign this task?\n\nThe task will remain open and appear in the Unassigned queue.')) return;
      }
    }
    setAssigneeUpdating((prev) => new Set([...prev, taskId]));
    setOpenAssigneeDropdownId(null);
    setAssigneeSearch('');
    try {
      const updated = await apiPatchAuth<TaskSummary>(`/tasks/${taskId}`, { assigneeId: newAssigneeId }, token);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...updated } : t)));
      debouncedRefreshWorkspace();
      if (newAssigneeId === null) {
        showToast('Task unassigned.');
      } else {
        const eu = eligibleUsers.find((u) => u.id === newAssigneeId);
        showToast(`Task assigned to ${eu?.fullName ?? 'user'}.`);
      }
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        showToast('This task was updated by another user. Refresh before assigning.');
      } else {
        showToast(err instanceof Error ? err.message : 'The task could not be assigned. No changes were saved.');
      }
    } finally {
      setAssigneeUpdating((prev) => { const next = new Set(prev); next.delete(taskId); return next; });
    }
  }

  async function handleAssignDepartment(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !selectedDeptId) return;
    setAssignDeptLoading(true);
    setAssignDeptError('');
    try {
      const updated = await apiPatchAuth<WorkspaceDetail>(`/workspaces/${workspaceId}`, { departmentId: selectedDeptId }, token);
      setWorkspace((prev) => prev ? { ...prev, departmentId: updated.departmentId, department: updated.department, operationalStatus: updated.operationalStatus, operationalStatusLabel: updated.operationalStatusLabel, operationalReasons: updated.operationalReasons, metrics: updated.metrics } : null);
      setShowAssignDeptModal(false);
      showToast('Department assigned successfully');
      // Refresh overview and workspace summary
      void loadOverview();
      debouncedRefreshWorkspace();
    } catch (err) {
      setAssignDeptError(err instanceof Error ? err.message : 'Failed to assign department.');
    } finally {
      setAssignDeptLoading(false);
    }
  }

  async function handleRenameList() {
    if (!token || !renamingListId || !renameValue.trim()) return;
    const trimmedName = renameValue.trim();
    try {
      const updated = await apiPatchAuth<TaskListSummary>(`/task-lists/${renamingListId}`, { name: trimmedName }, token);
      setWorkspace((prev) => prev ? {
        ...prev,
        taskLists: prev.taskLists.map((tl) => tl.id === renamingListId ? { ...tl, name: updated.name } : tl),
      } : null);
      setRenamingListId(null);
      setRenameValue('');
      showToast('Task list renamed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to rename task list');
    }
  }

  // ── Reorder helpers ──────────────────────────────────────────────────────

  // Get the currently displayed task list order (local override or workspace order)
  const displayedTaskLists = workspace
    ? (localListOrder
        ? localListOrder.map((id) => workspace.taskLists.find((tl) => tl.id === id)!).filter(Boolean)
        : workspace.taskLists)
    : [];

  async function moveListUp(listId: string) {
    if (!token || !workspace) return;
    const order = displayedTaskLists.map((tl) => tl.id);
    const idx = order.indexOf(listId);
    if (idx <= 0) return;
    const newOrder = [...order];
    [newOrder[idx - 1], newOrder[idx]] = [newOrder[idx], newOrder[idx - 1]];
    setLocalListOrder(newOrder);
    setListReorderSaving(true);
    try {
      await apiPatchAuth(`/workspaces/${workspaceId}/task-lists/reorder`, { orderedIds: newOrder }, token);
    } catch { setLocalListOrder(null); showToast('Failed to save list order'); }
    finally { setListReorderSaving(false); }
  }

  async function moveListDown(listId: string) {
    if (!token || !workspace) return;
    const order = displayedTaskLists.map((tl) => tl.id);
    const idx = order.indexOf(listId);
    if (idx < 0 || idx >= order.length - 1) return;
    const newOrder = [...order];
    [newOrder[idx], newOrder[idx + 1]] = [newOrder[idx + 1], newOrder[idx]];
    setLocalListOrder(newOrder);
    setListReorderSaving(true);
    try {
      await apiPatchAuth(`/workspaces/${workspaceId}/task-lists/reorder`, { orderedIds: newOrder }, token);
    } catch { setLocalListOrder(null); showToast('Failed to save list order'); }
    finally { setListReorderSaving(false); }
  }

  // ── Shared reorder function — all four actions + drag share this ─────────────

  async function performReorder(newTasks: typeof tasks) {
    if (!token || !selectedListId) return;
    const previousTasks = tasks;
    setTasks(newTasks);
    setTaskReorderSaving(true);
    try {
      // Send only root-task IDs — backend validates against root tasks only (parentTaskId: null).
      // Subtasks embedded in their parent are ordered within the parent context, not here.
      await apiPatchAuth(
        `/task-lists/${selectedListId}/tasks/reorder`,
        { orderedIds: newTasks.filter((t) => t.parentTaskId === null).map((t) => t.id) },
        token,
      );
    } catch {
      setTasks(previousTasks); // instant rollback
      showToast('Task order could not be saved. The previous order has been restored.');
    } finally {
      setTaskReorderSaving(false);
    }
  }

  function moveTaskToTop(taskId: string) {
    const idx = tasks.findIndex((t) => t.id === taskId);
    if (idx <= 0) return;
    const newTasks = [...tasks];
    newTasks.splice(idx, 1);
    newTasks.unshift(tasks[idx]);
    void performReorder(newTasks);
  }

  function moveTaskUp(taskId: string) {
    const idx = tasks.findIndex((t) => t.id === taskId);
    if (idx <= 0) return;
    const newTasks = [...tasks];
    [newTasks[idx - 1], newTasks[idx]] = [newTasks[idx], newTasks[idx - 1]];
    void performReorder(newTasks);
  }

  function moveTaskDown(taskId: string) {
    const idx = tasks.findIndex((t) => t.id === taskId);
    if (idx < 0 || idx >= tasks.length - 1) return;
    const newTasks = [...tasks];
    [newTasks[idx], newTasks[idx + 1]] = [newTasks[idx + 1], newTasks[idx]];
    void performReorder(newTasks);
  }

  function moveTaskToBottom(taskId: string) {
    const idx = tasks.findIndex((t) => t.id === taskId);
    if (idx < 0 || idx === tasks.length - 1) return;
    const newTasks = [...tasks];
    newTasks.splice(idx, 1);
    newTasks.push(tasks[idx]);
    void performReorder(newTasks);
  }

  // ── Drag-and-drop handlers ────────────────────────────────────────────────────

  function handleDragStart(e: React.DragEvent, taskId: string) {
    setDragTaskId(taskId);
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleDragOver(e: React.DragEvent, index: number) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverIndex(index);
  }

  function handleDrop(dropIndex: number) {
    if (dragTaskId === null) return;
    const fromIdx = tasks.findIndex((t) => t.id === dragTaskId);
    setDragTaskId(null);
    setDragOverIndex(null);
    if (fromIdx < 0 || fromIdx === dropIndex) return;
    const newTasks = [...tasks];
    const [removed] = newTasks.splice(fromIdx, 1);
    newTasks.splice(dropIndex, 0, removed);
    void performReorder(newTasks);
  }

  function handleDragEnd() {
    setDragTaskId(null);
    setDragOverIndex(null);
  }

  function formatDate(iso: string | null) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }


  // Root-cause fix for the Workspace Status "Review" action and the "Files" summary chip:
  // both previously just switched tabs with no filter applied — and even then, the Tasks tab
  // stayed scoped to whichever single task list happened to be selected (often the first list),
  // so a workspace-wide "18 files expired" could show 0 results. Forcing ALL_LISTS_ID here is
  // what actually fixes the mismatch — expiry filter/sort/banner alone were not enough.
  function listMenuItems(tl: TaskListSummary, idx: number) {
    const items: Array<{ label: string; icon: React.ElementType; act: () => void; danger?: boolean; disabled?: boolean }> = [
      { label: 'Rename', icon: Pencil, act: () => { setRenamingListId(tl.id); setRenameValue(tl.name); setOpenListMenuId(null); } },
    ];
    if (displayedTaskLists.length > 1 && idx > 0) items.push({ label: 'Move up', icon: ChevronUp, disabled: listReorderSaving, act: () => { setOpenListMenuId(null); void moveListUp(tl.id); } });
    if (displayedTaskLists.length > 1 && idx >= 0 && idx < displayedTaskLists.length - 1) items.push({ label: 'Move down', icon: ChevronDown, disabled: listReorderSaving, act: () => { setOpenListMenuId(null); void moveListDown(tl.id); } });
    if (isSuperAdmin) items.push({ label: 'Delete list', icon: Trash2, danger: true, act: () => { setOpenListMenuId(null); handleDeleteTaskList(tl.id); } });
    return items;
  }

  function openExpiryReview(status: 'expired' | 'expiring_soon' | 'missing') {
    setActiveTab('tasks');
    setSelectedListId(ALL_LISTS_ID);
    setExpiryListScope(null);
    setExpiryFilter(status);
    setTaskSort('expiry-urgency');
    setShowExpiryBanner(true);
  }

  // Overview actions (Unit 69) — every action reuses an existing workflow.
  // Task-count actions open All Lists so the results match the workspace-wide
  // counts shown on the Overview (same reasoning as openExpiryReview above).
  const overviewPerms = {
    canManageWs,
    canAssignTasks,
    canUploadDocument,
    canSeeMembers: isElevatedAccess || !!myWsRole,
  };
  function handleOverviewAction(a: OverviewAction) {
    if (a.kind === 'expiry') { openExpiryReview(a.status); return; }
    if (a.kind === 'assign-dept') {
      setSelectedDeptId('');
      setAssignDeptError('');
      const currentDeptId = workspace?.departmentId;
      if (token)
        apiGet<{ id: string; name: string; code: string }[]>('/departments', token)
          .then((d) => setAvailableDepts(d.filter((x) => x.id !== currentDeptId)))
          .catch(() => {});
      setShowAssignDeptModal(true);
      return;
    }
    if (a.kind === 'tab') {
      if (a.tab === 'documents') setDocsStale(false);
      if (a.tab === 'ncr') setNcrStale(false);
      setActiveTab(a.tab);
      return;
    }
    setExpiryFilter('all');
    setExpiryListScope(null);
    setShowExpiryBanner(false);
    if (a.allLists) setSelectedListId(ALL_LISTS_ID);
    setTaskFilter(a.filter);
    setActiveTab('tasks');
  }

  // Same pattern as FileAttachmentSection.downloadAttachment — the download endpoint is
  // JWT-protected, so it can't be a plain <a href>; fetch with the auth header and save as a blob.
  function downloadExpiryFile(fileId: string, filename: string) {
    if (!token) return;
    fetch(`${API_URL}/attachments/${fileId}/download`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => res.blob())
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      })
      .catch(() => showToast('Failed to download file.'));
  }

  const selectedList = workspace?.taskLists.find((tl) => tl.id === selectedListId) ?? null;
  const otherLists   = workspace?.taskLists.filter((tl) => tl.id !== selectedListId) ?? [];

  // Previous / next inside the collection the user is looking at — the filtered, sorted,
  // list-scoped task rows, or (in expiry review) the file-granular rows, one per attachment.
  const panelNavigation: TaskPanelNavigation | null = (() => {
    if (!selectedTaskId) return null;
    if (expiryFilter !== 'all') {
      const idx = highlightedFileId ? filteredExpiryFiles.findIndex((f) => f.id === highlightedFileId) : -1;
      if (idx < 0) return null;
      const goTo = (i: number) => {
        const f = filteredExpiryFiles[i];
        if (!f?.task) return undefined;
        return () => { setHighlightedFileId(f.id); setSelectedTaskId(f.task!.id); };
      };
      return { index: idx + 1, total: filteredExpiryFiles.length, noun: 'file', onPrev: idx > 0 ? goTo(idx - 1) : undefined, onNext: goTo(idx + 1) };
    }
    const idx = filteredTasks.findIndex((t) => t.id === selectedTaskId);
    if (idx < 0) return null;
    const goTo = (i: number) => {
      const t = filteredTasks[i];
      return t ? () => { setHighlightedFileId(null); setSelectedTaskId(t.id); } : undefined;
    };
    return { index: idx + 1, total: filteredTasks.length, noun: 'task', onPrev: idx > 0 ? goTo(idx - 1) : undefined, onNext: goTo(idx + 1) };
  })();

  // The panel's "…" menu reuses the row menu's existing actions and permission gates.
  const selectedTaskRow = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null;
  const panelMenuActions: TaskPanelMenuAction[] = selectedTaskId ? [
    { icon: ClipboardCopy, label: 'Copy link', onSelect: () => copyTaskLink(selectedTaskId) },
    ...(canAddTask ? [{ icon: Copy, label: 'Duplicate', onSelect: () => void handleDuplicate(selectedTaskId) }] : []),
    ...(canAddTask && selectedTaskRow?.fileExpiry ? [{ icon: Plus, label: 'Create renewal task', onSelect: () => {
      setCreateTaskListId(selectedTaskRow.taskList.id);
      setCreateTaskInitialTitle(`Renew: ${selectedTaskRow.fileExpiry?.fileName ?? selectedTaskRow.title}`);
      setShowCreateTask(true);
    } }] : []),
    ...(canDeleteTask ? [{ icon: Trash2, label: 'Delete task', danger: true, onSelect: () => void handleDeleteTask(selectedTaskId) }] : []),
  ] : [];
  const memberCount  = workspace?._count?.members ?? overview?.members ?? members.length;

  // ── Loading / not found ───────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: 'var(--accent-primary)' }} />
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6">
        <div
          className="flex h-16 w-16 items-center justify-center rounded-full"
          style={{ backgroundColor: 'var(--state-error-soft, #FEE2E2)' }}
        >
          <ShieldAlert className="h-8 w-8" style={{ color: 'var(--state-error, #DC2626)' }} />
        </div>
        <div className="text-center">
          <p className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            {accessDenied ? 'Access Denied' : 'Workspace Not Found'}
          </p>
          <p className="mt-1 text-sm max-w-sm" style={{ color: 'var(--text-muted)' }}>
            {accessDenied
              ? 'You do not have access to this workspace. Please contact your administrator to be added as a member.'
              : 'This workspace does not exist or has been removed.'}
          </p>
        </div>
        <Link
          href="/workspaces"
          className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        >
          <ArrowLeft className="h-4 w-4" />
          Go to My Workspaces
        </Link>
      </div>
    );
  }

  return (
    <div className="-mx-4 -mb-4 -mt-6 flex min-h-[calc(100vh-var(--app-header-h))] flex-col overflow-hidden sm:-mx-6 sm:-mb-6">

      {/* ── Workspace identity + live status in the shared header (Unit 69) ── */}
      <HeaderSlot side="title">
        <WorkspaceHeaderIdentity workspace={workspace} token={token} isElevatedAccess={isElevatedAccess} myWsRole={myWsRole} />
      </HeaderSlot>
      <HeaderSlot side="right">
        {connected && !reconnecting && (
          <span className="mr-[6px] hidden items-center gap-[10px] whitespace-nowrap text-[15px] md:inline-flex">
            <span className="inline-flex items-center gap-[8px] font-medium text-[var(--dash-green-text)]">
              <span aria-hidden className="h-[8px] w-[8px] rounded-full bg-[var(--live-dot)]" />Live
            </span>
            {lastOverviewRefresh && activeTab === 'overview' && (
              <span className="hidden text-[var(--dash-text-secondary)] 2xl:inline" title={formatKuwaitTooltip(lastOverviewRefresh.toISOString())}>
                Updated {relativeTime(lastOverviewRefresh.toISOString())}
              </span>
            )}
          </span>
        )}
      </HeaderSlot>

      {/* ── Workspace tabs + Quick add + settings (Unit 69) ──────────────────── */}
      <div className="font-brand flex min-h-[68px] items-stretch gap-3 border-b border-[var(--header-border)] bg-white pl-1 pr-4 sm:pl-3 sm:pr-6 lg:pl-[26px] lg:pr-8">
        <div role="tablist" aria-label="Workspace sections" className="flex min-w-0 flex-1 items-stretch gap-[4px] overflow-x-auto lg:gap-[6px] 2xl:gap-[22px]">
          {([
            { key: 'overview',  label: 'Overview',         Icon: LayoutGrid,      stale: overviewStale, onOpen: () => {},                  show: true },
            { key: 'tasks',     label: 'Tasks',            Icon: ListChecks,      stale: false,         onOpen: () => {},                  show: true },
            { key: 'documents', label: 'Documents',        Icon: FileText,        stale: docsStale,     onOpen: () => setDocsStale(false), show: true },
            { key: 'ncr',       label: 'Issues & Actions', Icon: AlertTriangle,   stale: ncrStale,      onOpen: () => setNcrStale(false),  show: true },
            { key: 'members',   label: 'Members',          Icon: Users,           stale: false,         onOpen: () => {},                  show: isElevatedAccess || !!myWsRole },
            { key: 'activity',  label: 'Activity',         Icon: History,         stale: false,         onOpen: () => {},                  show: true },
          ] as Array<{ key: WorkspaceTab; label: string; Icon: React.ElementType; stale: boolean; onOpen: () => void; show: boolean }>)
          .filter((t) => t.show)
          .map(({ key, label, Icon, stale, onOpen }) => {
            const active = activeTab === key;
            return (
              <button key={key} type="button" role="tab" aria-selected={active}
                onClick={() => { setActiveTab(key); onOpen(); }}
                className={`relative flex shrink-0 items-center gap-[10px] px-[6px] text-[15.5px] 2xl:px-[8px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)] ${
                  active ? 'font-semibold text-[var(--dash-accent)]' : 'font-medium text-[var(--dash-text-label)] hover:text-[var(--dash-text)]'}`}>
                <Icon aria-hidden className="h-[19px] w-[19px]" strokeWidth={1.75} />{label}
                {stale && !active && (
                  <span aria-label="Updated" className="h-[7px] w-[7px] rounded-full bg-[var(--dash-accent)]" />
                )}
                {active && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--dash-accent)]" />}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-[12px]">
          {/* Quick add — same actions and permission gates as before; hidden when the user has none */}
          {activeTab !== 'tasks' && (canAddTask || canCreateTask || canCreateTaskList || canUploadDocument || canCreateIssue || canManageMembers) && (
          <div className="relative" ref={quickAddRef}>
            <button type="button" onClick={() => setShowQuickAdd((v) => !v)} aria-haspopup="menu" aria-expanded={showQuickAdd}
              aria-label="Quick add"
              className={`inline-flex h-[40px] items-center gap-[10px] rounded-[9px] px-[12px] text-[15.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 sm:px-[16px] ${activeTab === 'documents' || activeTab === 'ncr' || activeTab === 'members' || activeTab === 'activity'
                ? 'border border-[var(--dash-border)] bg-white text-[var(--dash-text)] hover:border-[var(--border-strong)]' // secondary here: Upload document is the primary action
                : 'bg-[var(--dash-accent)] text-white hover:bg-[var(--nav-active-hover)]'}`}>
              <Plus aria-hidden className="h-[18px] w-[18px]" strokeWidth={2} />
              <span className="hidden sm:inline">Quick add</span>
              <ChevronDown aria-hidden className="h-[16px] w-[16px]" strokeWidth={2} />
            </button>
            {showQuickAdd && (
              <div role="menu" className="absolute right-0 top-full z-30 mt-[6px] min-w-[210px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white py-[6px] shadow-[0_8px_24px_rgba(16,24,40,0.12)]">
                {([
                  // Add Task needs a real list: hidden while "All Lists" is selected.
                  ...(canAddTask && selectedListId && selectedListId !== ALL_LISTS_ID ? [{ label: 'Add Task', Icon: CheckSquare, act: () => { setActiveTab('tasks'); setShowCreateTask(true); setShowQuickAdd(false); } }] : []),
                  ...(canCreateTask && selectedListId && selectedListId !== ALL_LISTS_ID ? [{ label: 'Add Reference Item', Icon: FileText, act: () => { setActiveTab('tasks'); setShowCreateTask(true); setShowQuickAdd(false); } }] : []),
                  ...(canCreateTaskList ? [{ label: 'Add Task List', Icon: ListTodo, act: () => { setActiveTab('tasks'); setShowCreateList(true); setShowQuickAdd(false); } }] : []),
                  ...(canUploadDocument ? [{ label: 'Upload Document', Icon: FileCheck, act: () => { setActiveTab('documents'); setShowQuickAdd(false); } }] : []),
                  ...(canCreateIssue ? [{ label: 'Raise Issue', Icon: AlertTriangle, act: () => { setActiveTab('ncr'); setRaiseIssueKey((k) => k + 1); setShowQuickAdd(false); } }] : []),
                  ...(canManageMembers ? [{ label: 'Add Member', Icon: Users, act: () => { setActiveTab('members'); setShowAddMember(true); setShowQuickAdd(false); } }] : []),
                ] as Array<{ label: string; Icon: React.ElementType; act: () => void }>).map(({ label, Icon, act }) => (
                  <button key={label} type="button" role="menuitem" onClick={act}
                    className="flex h-[38px] w-full items-center gap-[10px] px-[14px] text-left text-[14.5px] text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-table-head)] focus-visible:bg-[var(--dash-table-head)] focus-visible:outline-none">
                    <Icon aria-hidden className="h-[16px] w-[16px] shrink-0 text-[var(--dash-icon)]" />
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          )}

          {/* Workspace settings — same items as before */}
          <div className="relative" ref={wsSettingsRef}>
            <button type="button" onClick={() => setShowWsSettings((v) => !v)} aria-haspopup="menu" aria-expanded={showWsSettings}
              aria-label="Workspace settings" title="Workspace settings"
              className="flex h-[40px] w-[40px] items-center justify-center rounded-[9px] border border-[var(--dash-border)] bg-white text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-table-head)] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
              <Settings aria-hidden className="h-[19px] w-[19px]" strokeWidth={1.75} />
            </button>
            {showWsSettings && (
              <div role="menu" className="absolute right-0 top-full z-30 mt-[6px] min-w-[200px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white py-[6px] shadow-[0_8px_24px_rgba(16,24,40,0.12)]">
                {([
                  { label: 'Copy Workspace Link', Icon: Copy, act: () => { void navigator.clipboard.writeText(window.location.href); showToast('Link copied'); setShowWsSettings(false); } },
                  ...(canManageWs ? [{ label: 'Manage Members', Icon: Users, act: () => { setActiveTab('members'); setShowWsSettings(false); } }] : []),
                  ...(canManageWs && memberCount === 0 ? [{ label: 'Add First Member', Icon: Users, act: () => { setActiveTab('members'); setShowAddMember(true); setShowWsSettings(false); } }] : []),
                ] as Array<{ label: string; Icon: React.ElementType; act: () => void }>).map(({ label, Icon, act }) => (
                  <button key={label} type="button" role="menuitem" onClick={act}
                    className="flex h-[38px] w-full items-center gap-[10px] px-[14px] text-left text-[14.5px] text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-table-head)] focus-visible:bg-[var(--dash-table-head)] focus-visible:outline-none">
                    <Icon aria-hidden className="h-[16px] w-[16px] shrink-0 text-[var(--dash-icon)]" />
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── OVERVIEW TAB (Unit 69: two-column, four-panel layout) ────────────── */}
      {activeTab === 'overview' && (
        <div className="font-brand @container flex-1 bg-[var(--dash-bg)] px-4 py-5 text-[var(--dash-text)] sm:px-6 lg:px-8 lg:py-6">
          {overviewStale && !overviewLoading && (
            <div className="mb-[16px] flex items-center justify-between gap-3 rounded-[12px] border border-[var(--dash-border)] bg-white px-[16px] py-[10px]">
              <span className="text-[14.5px] text-[var(--dash-text)]">Workspace data has changed since the last load.</span>
              <button type="button" onClick={() => void loadOverview()}
                className="inline-flex h-[34px] items-center gap-[8px] rounded-[8px] bg-[var(--dash-accent)] px-[12px] text-[14px] font-medium text-white hover:bg-[var(--nav-active-hover)]">
                <RefreshCw className="h-[15px] w-[15px]" />Refresh
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 gap-[20px] @min-[900px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] @min-[1000px]:grid-cols-[minmax(0,1.52fr)_minmax(0,1fr)]">
            {overviewLoading && !overview ? (
              <OverviewSkeleton />
            ) : !overview ? (
              overviewError ? <OverviewError onRetry={() => void loadOverview()} /> : <OverviewSkeleton />
            ) : (
              <>
                <NeedsAttentionPanel workspace={workspace} overview={overview} perms={overviewPerms} onAction={handleOverviewAction} />
                <TaskSummaryPanel workspace={workspace} perms={overviewPerms} onAction={handleOverviewAction} />
                <RecentActivityPanel entries={overview.recentActivity} onViewAll={() => setActiveTab('activity')} />
                <WorkspaceDetailsPanel workspace={workspace} overview={overview} perms={overviewPerms} onAction={handleOverviewAction} />
              </>
            )}
          </div>
        </div>
      )}

      {/* ── MEMBERS TAB ──────────────────────────────────────────────────────── */}
      {activeTab === 'members' && (
        <div className="flex min-w-0 flex-1 bg-[var(--dash-bg)]">
          <WorkspaceMembersTab
            workspaceId={workspaceId}
            workspaceName={workspace.name}
            visibility={workspace.visibility}
            departmentName={workspace.department?.name ?? null}
            members={members}
            loading={membersLoading}
            loadError={membersError}
            onReload={() => void loadMembers()}
            onChanged={() => { void loadMembers(); setOverviewStale(true); setActivityStale(true); debouncedRefreshWorkspace(); }}
            canManage={canManageMembers}
            users={allUsers}
            onRetryUsers={loadDirectoryUsers}
            showAdd={showAddMember}
            onShowAddChange={setShowAddMember}
            toast={showToast}
          />
        </div>
      )}

      {/* ── DOCUMENTS TAB ────────────────────────────────────────────────────── */}
      {activeTab === 'documents' && (
        <div className="flex flex-1 bg-[var(--dash-bg)]">
          <WorkspaceDocumentsTab
            workspaceId={workspaceId}
            workspaceName={workspace.name}
            refreshKey={docsRefreshKey}
            canCollaborate={canCollaborate}
            onGoToTasks={() => setActiveTab('tasks')}
            initialStatus={attentionDocStatus}
          />
        </div>
      )}

      {/* ── NCR/CAPA TAB ─────────────────────────────────────────────────────── */}
      {activeTab === 'ncr' && (
        <div className="flex min-w-0 flex-1 bg-[var(--dash-bg)]">
          <WorkspaceNcrTab
            workspaceId={workspaceId}
            workspaceName={workspace.name}
            refreshKey={ncrRefreshKey}
            canCollaborate={canCollaborate}
            canCreate={canCreateIssue}
            raiseRequestKey={raiseIssueKey}
            initialRecordId={ncrOpenId ?? urlNcrId}
            onInitialRecordClosed={() => setNcrOpenId(null)}
            initialOverdueOnly={attentionIssueFilter?.overdueOnly}
            initialStatus={attentionIssueFilter?.status}
          />
        </div>
      )}

      {/* ── ACTIVITY TAB ─────────────────────────────────────────────────────── */}
      {activeTab === 'activity' && (
        <div className="flex min-w-0 flex-1 bg-[var(--dash-bg)]">
          <WorkspaceActivityTab
            workspaceId={workspaceId}
            workspaceName={workspace.name}
            view={activityView}
            onViewChange={setActivityView}
            fullHistory={isElevatedAccess || myWsRole === 'MANAGER' || myWsRole === 'OWNER'}
            canExport={canManageWs}
            stale={activityStale}
            onStaleCleared={clearActivityStale}
            onView={(e) => {
              // Existing destinations only; permissions are re-checked by each destination's API.
              const attachmentId = e.newValue && typeof e.newValue.attachmentId === 'string' ? e.newValue.attachmentId : null;
              if (e.entityType === 'TASK' && e.entityId) {
                const taskId = e.entityId;
                setActiveTab('tasks');
                setHighlightedFileId(attachmentId);
                setSelectedTaskId(taskId);
                if (token) apiGet<{ taskListId: string }>(`/tasks/${taskId}`, token)
                  .then((t) => { if (t?.taskListId) setSelectedListId(t.taskListId); }).catch(() => {});
              } else if (e.entityType === 'DOCUMENT' && e.entityId) {
                router.push(`/documents/${e.entityId}`);
              } else if (e.entityType === 'NCR_CAPA' && e.entityId) {
                setNcrOpenId(e.entityId);
                setActiveTab('ncr');
              } else if (e.entityType === 'PROJECT') {
                setActiveTab(e.action.startsWith('MEMBER_') ? 'members' : 'overview');
              }
            }}
          />
        </div>
      )}

      {/* ── TASKS TAB (Unit 70 redesign — same data, handlers and permission gates) ── */}
      {activeTab === 'tasks' && (
        <div className="font-brand flex flex-1 flex-col bg-[var(--dash-bg)] text-[var(--dash-text)] lg:flex-row">
          {/* ── Task-list navigation panel ─────────────────────────────────────── */}
          <aside aria-label="Task lists" className={`flex w-full shrink-0 flex-col gap-[18px] border-b border-[var(--dash-border)] bg-[var(--ws-panel-bg)] px-[16px] pb-[22px] pt-[22px] lg:border-b-0 lg:border-r lg:px-[14px] ${compactTable ? 'lg:w-[220px] max-[1679px]:hidden' : 'lg:w-[236px]'}`}>
            <section aria-labelledby="tl-lists">
              <div className="flex items-center justify-between px-[4px] pb-[12px]">
                <h3 id="tl-lists" className="text-[17px] font-semibold text-[var(--dash-text)]">Task lists</h3>
                {canCreateTaskList && (
                  <button type="button" onClick={() => setShowCreateList(true)} title="New task list" aria-label="New task list"
                    className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[var(--dash-border)] bg-white text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
                    <Plus className="h-[17px] w-[17px]" strokeWidth={1.75} />
                  </button>
                )}
              </div>
              <nav className="flex flex-col gap-[3px] lg:max-h-[42vh] lg:overflow-y-auto max-lg:max-h-[220px] max-lg:overflow-y-auto">
                {displayedTaskLists.length > 0 && (() => {
                  const active = selectedListId === ALL_LISTS_ID;
                  return (
                    <button type="button" onClick={() => setSelectedListId(ALL_LISTS_ID)} aria-current={active ? 'true' : undefined}
                      className={`relative flex min-h-[40px] items-center gap-[10px] rounded-[9px] pl-[12px] pr-[8px] text-left text-[14.5px] transition-colors ${active ? 'bg-[var(--dash-red-soft)] font-semibold text-[var(--dash-red-text)]' : 'text-[var(--dash-text)] hover:bg-[var(--dash-gray-soft)]'}`}>
                      {active && <span aria-hidden className="absolute bottom-[8px] left-0 top-[8px] w-[3px] rounded-r-[2px] bg-[var(--dash-accent)]" />}
                      <Layers className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
                      <span className="flex-1 truncate">All lists</span>
                      <span className={`rounded-[6px] px-[7px] py-[1px] text-[12.5px] font-medium tabular-nums ${active ? 'bg-white/70' : 'bg-[var(--dash-gray-soft)] text-[var(--dash-text-label)]'}`}>
                        {displayedTaskLists.reduce((sum, tl) => sum + tl._count.tasks, 0)}
                      </span>
                    </button>
                  );
                })()}
                {displayedTaskLists.length === 0 && (
                  <p className="px-[4px] py-[10px] text-[13.5px] text-[var(--dash-text-secondary)]">No task lists yet</p>
                )}
                {displayedTaskLists.map((tl, idx) => {
                  const active = selectedListId === tl.id;
                  const ListIcon = taskListIcon(tl.name, false);
                  return (
                    <div key={tl.id} className="group relative flex items-center">
                      {renamingListId === tl.id ? (
                        <div className="flex flex-1 items-center gap-[4px] py-[4px]">
                          <input autoFocus type="text" value={renameValue} aria-label="Task list name"
                            onChange={(e) => setRenameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleRenameList();
                              if (e.key === 'Escape') { setRenamingListId(null); setRenameValue(''); }
                            }}
                            className="min-w-0 flex-1 rounded-[7px] border border-[var(--dash-accent)] bg-white px-[8px] py-[6px] text-[13.5px] outline-none" />
                          <button type="button" onClick={() => void handleRenameList()} title="Save" aria-label="Save name"
                            className="rounded-[6px] p-[4px] text-[var(--dash-green-text)] hover:bg-[var(--dash-gray-soft)]"><Check className="h-[15px] w-[15px]" /></button>
                          <button type="button" onClick={() => { setRenamingListId(null); setRenameValue(''); }} title="Cancel" aria-label="Cancel rename"
                            className="rounded-[6px] p-[4px] text-[var(--dash-icon)] hover:bg-[var(--dash-gray-soft)]"><X className="h-[15px] w-[15px]" /></button>
                        </div>
                      ) : (
                        <>
                          <button type="button" onClick={() => setSelectedListId(tl.id)} aria-current={active ? 'true' : undefined}
                            className={`relative flex min-h-[40px] min-w-0 flex-1 items-center gap-[10px] rounded-[9px] pl-[12px] pr-[8px] text-left text-[14.5px] transition-colors ${active ? 'bg-[var(--dash-red-soft)] font-semibold text-[var(--dash-red-text)]' : 'text-[var(--dash-text)] hover:bg-[var(--dash-gray-soft)]'}`}>
                            {active && <span aria-hidden className="absolute bottom-[8px] left-0 top-[8px] w-[3px] rounded-r-[2px] bg-[var(--dash-accent)]" />}
                            <ListIcon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
                            <span className="flex-1 truncate" title={tl.name}>{tl.name}</span>
                            <span className={`rounded-[6px] px-[7px] py-[1px] text-[12.5px] font-medium tabular-nums ${active ? 'bg-white/70' : 'bg-[var(--dash-gray-soft)] text-[var(--dash-text-label)]'} ${canManageWs ? 'group-hover:opacity-0 group-focus-within:opacity-0' : ''}`}>{tl._count.tasks}</span>
                          </button>
                          {canManageWs && (
                            <div className="absolute right-[4px] flex-shrink-0" ref={openListMenuId === tl.id ? listMenuRef : null}>
                              <button type="button" aria-label={`Actions for ${tl.name}`} title="List actions"
                                onClick={(e) => { e.stopPropagation(); setOpenListMenuId((p) => p === tl.id ? null : tl.id); }}
                                className={`rounded-[6px] p-[4px] text-[var(--dash-icon)] transition-opacity hover:bg-white focus-visible:opacity-100 ${openListMenuId === tl.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                                <MoreHorizontal className="h-[16px] w-[16px]" />
                              </button>
                              {openListMenuId === tl.id && (
                                <div role="menu" className="absolute right-0 top-full z-30 mt-[4px] min-w-[170px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white py-[6px] shadow-[0_8px_24px_rgba(16,24,40,0.12)]">
                                  {listMenuItems(tl, idx).map((it) => (
                                    <button key={it.label} type="button" role="menuitem" disabled={it.disabled} onClick={it.act}
                                      className="flex h-[36px] w-full items-center gap-[10px] px-[12px] text-left text-[14px] transition-colors hover:bg-[var(--dash-table-head)] disabled:opacity-40"
                                      style={{ color: it.danger ? 'var(--dash-red-text)' : 'var(--dash-text)' }}>
                                      <it.icon className="h-[15px] w-[15px] shrink-0" strokeWidth={1.75} />{it.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
                {listReorderSaving && <p className="px-[12px] py-[4px] text-[12px] text-[var(--dash-text-secondary)]">Saving order…</p>}
              </nav>
            </section>

            {selectedListId && (
              <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-1">
                <ListProgressPanel progress={listProgress} loading={tasksLoadedFor !== selectedListId && !tasksError} />
                <ExpirySummaryPanel counts={scopeExpiryCounts} loading={expiryFilesLoading && !expiryFilesLoaded}
                  error={!!expiryFilesError && !expiryFilesLoaded} onRetry={() => void loadExpiryFiles()}
                  active={expiryFilter === 'all' ? 'all' : expiryFilter as ExpiryKind}
                  onOpen={(k) => { setExpiryListScope(null); setExpiryFilter(k); setShowExpiryBanner(false); }} />
              </div>
            )}
          </aside>

          {/* ── Main task area ─────────────────────────────────────────────────── */}
          <main className={`flex min-w-0 flex-1 flex-col px-4 pb-6 pt-[22px] sm:px-6 ${compactTable ? 'lg:px-[16px]' : 'lg:px-[26px]'}`}>
            {!selectedListId ? (
              <EmptyState icon={ListChecks} title={displayedTaskLists.length === 0 ? 'Create a task list to get started' : 'Select a task list'}>
                {canCreateTaskList && displayedTaskLists.length === 0 && (
                  <button type="button" onClick={() => setShowCreateList(true)} className={RED_BTN}>
                    <Plus className="h-[17px] w-[17px]" />New task list
                  </button>
                )}
              </EmptyState>
            ) : (
              <>
                {/* Header: icon · name · list menu | search · sort · add */}
                <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[12px] pb-[18px]">
                  <div className={`flex flex-1 items-center gap-[14px] ${compactTable ? 'min-w-[170px]' : 'min-w-0'}`}>
                    {(() => {
                      const all = selectedListId === ALL_LISTS_ID;
                      const HeadIcon = taskListIcon(selectedList?.name, all);
                      return (
                        <span aria-hidden className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[11px] bg-[var(--dash-red-soft)] text-[var(--dash-red-text)]">
                          <HeadIcon className="h-[22px] w-[22px]" strokeWidth={1.75} />
                        </span>
                      );
                    })()}
                    <div className="min-w-0">
                      <h2 className="truncate text-[24px] font-bold tracking-[-0.02em] text-[var(--dash-text)]" title={selectedList?.name}>
                        {selectedListId === ALL_LISTS_ID ? 'All lists' : selectedList?.name}
                      </h2>
                      {selectedListId === ALL_LISTS_ID ? (
                        <p className="text-[13.5px] text-[var(--dash-text-secondary)]">Tasks and files across every task list in this workspace</p>
                      ) : selectedList?.description ? (
                        <p className="truncate text-[13.5px] text-[var(--dash-text-secondary)]">{selectedList.description}</p>
                      ) : null}
                    </div>
                    {selectedListId !== ALL_LISTS_ID && selectedList && canManageWs && (() => {
                      const idx = displayedTaskLists.findIndex((tl) => tl.id === selectedList.id);
                      return (
                        <div className="relative shrink-0" ref={listHeaderMenuRef}>
                          <button type="button" aria-label={`Actions for ${selectedList.name}`} aria-haspopup="menu" aria-expanded={showListHeaderMenu}
                            onClick={() => setShowListHeaderMenu((v) => !v)}
                            className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] text-[var(--dash-icon)] hover:bg-white">
                            <MoreHorizontal className="h-[19px] w-[19px]" />
                          </button>
                          {showListHeaderMenu && (
                            <div role="menu" className="absolute left-0 top-full z-30 mt-[4px] min-w-[180px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white py-[6px] shadow-[0_8px_24px_rgba(16,24,40,0.12)]">
                              {listMenuItems(selectedList, idx).map((it) => (
                                <button key={it.label} type="button" role="menuitem" disabled={it.disabled}
                                  onClick={() => { setShowListHeaderMenu(false); it.act(); }}
                                  className="flex h-[36px] w-full items-center gap-[10px] px-[12px] text-left text-[14px] transition-colors hover:bg-[var(--dash-table-head)] disabled:opacity-40"
                                  style={{ color: it.danger ? 'var(--dash-red-text)' : 'var(--dash-text)' }}>
                                  <it.icon className="h-[15px] w-[15px] shrink-0" strokeWidth={1.75} />{it.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex flex-wrap items-center gap-[10px]">
                    <label className={`flex h-[42px] w-full min-w-0 items-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[13px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] ${compactTable ? 'sm:w-[180px] 2xl:w-[220px]' : 'sm:w-[260px] 2xl:w-[290px]'}`}>
                      <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
                      <input ref={taskSearchRef} type="search" placeholder="Search tasks" aria-label="Search tasks" value={taskSearch}
                        onChange={(e) => setTaskSearch(e.target.value)}
                        className="min-w-0 flex-1 bg-transparent text-[14.5px] text-[var(--dash-text)] outline-none placeholder:text-[var(--dash-text-secondary)]" />
                      {taskSearch ? (
                        <button type="button" onClick={() => setTaskSearch('')} aria-label="Clear search" className="text-[var(--dash-icon)]"><X className="h-[15px] w-[15px]" /></button>
                      ) : (
                        <kbd className="hidden h-[22px] min-w-[22px] items-center justify-center rounded-[5px] border border-[var(--dash-border)] px-[6px] font-sans text-[12px] text-[var(--dash-text-secondary)] sm:inline-flex" title="Press / to search">/</kbd>
                      )}
                    </label>
                    {/* Beside the docked panel the expiry filter moves here (icon-only) to keep the filter tabs on one row. */}
                    {compactTable && (
                      <SelectButton icon={CalendarDays} ariaLabel="Filter by file expiry" value={expiryFilter} iconOnly={compactTable}
                        onChange={(v) => { const x = v as ExpiryFilter; setExpiryFilter(x); if (x === 'all') setShowExpiryBanner(false); }}
                        options={[
                          { value: 'all',           label: 'Expiry: All' },
                          { value: 'expired',       label: `Expired files (${scopeExpiryCounts.expired})` },
                          { value: 'expiring_soon', label: `Expiring soon (${scopeExpiryCounts.expiring})` },
                          { value: 'missing',       label: `Missing expiry date (${scopeExpiryCounts.missing})` },
                        ]} />
                    )}
                    <SelectButton icon={ArrowDownWideNarrow} ariaLabel="Sort tasks" value={taskSort} iconOnly={compactTable}
                      onChange={(v) => setTaskSort(v as TaskSort)}
                      options={[
                        { value: 'manual',           label: 'Manual order' },
                        { value: 'newest-created',   label: 'Newest first' },
                        { value: 'oldest-created',   label: 'Oldest first' },
                        { value: 'recently-updated', label: 'Recently updated' },
                        { value: 'oldest-updated',   label: 'Least recently updated' },
                        { value: 'expiry-urgency',   label: 'Expiry urgency' },
                      ]} />
                    {canAddTask && (
                      <div className="relative" ref={listPickerRef}>
                        <button type="button" className={compactTable ? `${RED_BTN} !w-[42px] !px-0` : RED_BTN} aria-haspopup={selectedListId === ALL_LISTS_ID ? 'menu' : undefined}
                          aria-label={compactTable ? 'Add task' : undefined} title={compactTable ? 'Add task' : undefined}
                          onClick={() => {
                            // All Lists has no single target list: ask which list instead of guessing.
                            if (selectedListId === ALL_LISTS_ID) { setShowListPicker((v) => !v); return; }
                            setCreateTaskListId(null); setShowCreateTask(true);
                          }}>
                          <Plus className="h-[18px] w-[18px]" strokeWidth={2} />{!compactTable && 'Add task'}
                        </button>
                        {showListPicker && (
                          <div role="menu" aria-label="Add task to list" className="absolute right-0 top-full z-30 mt-[6px] w-[250px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white py-[6px] shadow-[0_8px_24px_rgba(16,24,40,0.12)]">
                            <p className="px-[12px] pb-[6px] pt-[2px] text-[12.5px] font-medium text-[var(--dash-text-secondary)]">Add task to which list?</p>
                            <div className="max-h-[260px] overflow-y-auto">
                              {displayedTaskLists.map((tl) => {
                                const I = taskListIcon(tl.name, false);
                                return (
                                  <button key={tl.id} type="button" role="menuitem"
                                    onClick={() => { setShowListPicker(false); setCreateTaskListId(tl.id); setShowCreateTask(true); }}
                                    className="flex h-[38px] w-full items-center gap-[10px] px-[12px] text-left text-[14px] text-[var(--dash-text)] hover:bg-[var(--dash-table-head)]">
                                    <I className="h-[15px] w-[15px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
                                    <span className="truncate">{tl.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Context notes (expiry deep-link, single-list scope, ordering) */}
                {showExpiryBanner && (
                  <div className={NOTE}>
                    <p>Showing expired files/documents across this workspace. Task due dates and document expiry dates are separate.</p>
                    <button type="button" onClick={() => setShowExpiryBanner(false)} className="shrink-0 text-[var(--dash-icon)]" aria-label="Dismiss"><X className="h-[15px] w-[15px]" /></button>
                  </div>
                )}
                {selectedListId !== ALL_LISTS_ID && expiryFilter !== 'all' && filteredExpiryFiles.length > 0 && (() => {
                  const wsTotal = expiryFilter === 'expired' ? (workspace.metrics?.expiredFiles ?? 0)
                    : expiryFilter === 'expiring_soon' ? (workspace.metrics?.expiringFiles ?? 0)
                    : null;
                  const label = expiryFilter === 'expired' ? 'expired' : expiryFilter === 'expiring_soon' ? 'expiring' : 'missing-expiry';
                  return (
                    <div className={NOTE}>
                      <p>
                        Showing {filteredExpiryFiles.length} {label} file{filteredExpiryFiles.length !== 1 ? 's' : ''} in {selectedList?.name ?? 'this list'}.
                        {wsTotal !== null && ` ${wsTotal} ${label} file${wsTotal !== 1 ? 's' : ''} exist across this workspace.`}
                      </p>
                      <button type="button" onClick={() => setSelectedListId(ALL_LISTS_ID)} className="shrink-0 font-medium text-[var(--dash-red-text)] hover:underline">View all lists</button>
                    </div>
                  );
                })()}
                {taskReorderSaving && (
                  <div className={NOTE}><p className="flex items-center gap-[8px]"><Loader2 className="h-[14px] w-[14px] animate-spin" />Saving order…</p></div>
                )}

                {/* Table card */}
                <div className="min-w-0 overflow-hidden rounded-[14px] border border-[var(--dash-border)] bg-white">
                  {/* Status filters + expiry filter */}
                  <div className="flex items-stretch gap-[12px] border-b border-[var(--dash-row-border)] pl-[20px] pr-[14px]">
                    <div role="tablist" aria-label="Task filters" className={`flex min-w-0 flex-1 items-stretch ${compactTable ? 'flex-nowrap gap-x-[10px] overflow-x-auto [scrollbar-width:none]' : 'flex-wrap gap-x-[12px] 2xl:gap-x-[22px]'}`}>
                      {(() => { const defs = ([
                        { key: 'all',              label: 'All',              show: true },
                        { key: 'mine',             label: 'My tasks',         show: true },
                        { key: 'pending_approval', label: 'Pending approval', show: canManageWs },
                        { key: 'unassigned',       label: 'Unassigned',       show: true },
                        { key: 'overdue',          label: 'Overdue',          show: true },
                        { key: 'waiting_review',   label: 'In review',        show: true },
                        { key: 'returned',         label: 'Returned',         show: true },
                        { key: 'reference',        label: 'Reference only',   show: true },
                        { key: 'completed',        label: 'Completed',        show: true },
                      ] as Array<{ key: TaskFilter; label: string; show: boolean }>).filter((f) => f.show);
                      // Beside the docked panel: the reference's primary tabs + "More" (same filters, same counts).
                      const PRIMARY: TaskFilter[] = ['all', 'mine', 'unassigned', 'waiting_review', 'overdue'];
                      const shown = compactTable ? defs.filter((f) => PRIMARY.includes(f.key)) : defs;
                      const more = compactTable ? defs.filter((f) => !PRIMARY.includes(f.key)) : [];
                      const activeMore = more.find((f) => f.key === taskFilter);
                      return <>
                        {shown.map((f) => (
                          <FilterTab key={f.key} label={f.label} count={filterCount(f.key)} active={taskFilter === f.key} onClick={() => setTaskFilter(f.key)} />
                        ))}
                        {more.length > 0 && (
                          <label className={`relative flex h-[56px] shrink-0 cursor-pointer items-center gap-[5px] px-[3px] text-[14px] focus-within:ring-2 focus-within:ring-inset focus-within:ring-[var(--dash-accent)] ${activeMore ? 'font-semibold text-[var(--dash-accent)]' : 'font-medium text-[var(--dash-text-label)] hover:text-[var(--dash-text)]'}`}>
                            {activeMore ? activeMore.label : 'More'}
                            {activeMore && filterCount(activeMore.key) > 0 && (
                              <span className="inline-flex h-[22px] min-w-[24px] items-center justify-center rounded-[6px] bg-[var(--dash-red-soft)] px-[6px] text-[12.5px] font-semibold tabular-nums text-[var(--dash-red-text)]">{filterCount(activeMore.key)}</span>
                            )}
                            <ChevronDown aria-hidden className="h-[15px] w-[15px]" />
                            {activeMore && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--dash-accent)]" />}
                            <select aria-label="More task filters" value={activeMore ? activeMore.key : ''}
                              onChange={(e) => { if (e.target.value) setTaskFilter(e.target.value as TaskFilter); }}
                              className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                              <option value="" disabled>More filters</option>
                              {more.map((f) => <option key={f.key} value={f.key}>{f.label}{filterCount(f.key) > 0 ? ` (${filterCount(f.key)})` : ''}</option>)}
                            </select>
                          </label>
                        )}
                      </>; })()}
                    </div>
                    {!compactTable && (
                    <div className="flex shrink-0 items-start pt-[9px]">
                      {/* File counts for the selected scope — the same file-granular rows the review shows */}
                      <SelectButton icon={CalendarDays} ariaLabel="Filter by file expiry" value={expiryFilter} iconOnly={compactTable}
                        onChange={(v) => { const x = v as ExpiryFilter; setExpiryFilter(x); if (x === 'all') setShowExpiryBanner(false); }}
                        options={[
                          { value: 'all',           label: 'Expiry: All' },
                          { value: 'expired',       label: `Expired files (${scopeExpiryCounts.expired})` },
                          { value: 'expiring_soon', label: `Expiring soon (${scopeExpiryCounts.expiring})` },
                          { value: 'missing',       label: `Missing expiry date (${scopeExpiryCounts.missing})` },
                        ]} />
                    </div>
                    )}
                  </div>

                  {/* File-review mode banner + task-list breakdown (counts FILES) */}
                  {expiryFilter !== 'all' && (
                    <div className="flex flex-wrap items-center gap-[8px] border-b border-[var(--dash-row-border)] bg-[var(--dash-table-head)] px-[20px] py-[10px] text-[13.5px]">
                      <span className="inline-flex items-center gap-[6px] font-semibold text-[var(--dash-text)]">
                        <FileText className="h-[15px] w-[15px] text-[var(--dash-icon)]" />File expiry review
                      </span>
                      <span className="text-[var(--dash-text-secondary)]">— one row per attached file</span>
                      {selectedListId === ALL_LISTS_ID && expiryListBreakdown.length > 0 && (
                        <span className="ml-auto flex flex-wrap items-center gap-[6px]">
                          <button type="button" onClick={() => setExpiryListScope(null)} className={CHIP(!expiryListScope)}>
                            All {expiryFilter === 'expired' ? 'expired' : expiryFilter === 'expiring_soon' ? 'expiring' : 'missing expiry'}: {expiryListBreakdown.reduce((s, l) => s + l.count, 0)}
                          </button>
                          {expiryListBreakdown.map((l) => (
                            <button key={l.id} type="button" onClick={() => setExpiryListScope(l.id)} className={CHIP(expiryListScope === l.id)}>
                              {l.name}: {l.count}
                            </button>
                          ))}
                        </span>
                      )}
                      <button type="button" onClick={() => { setExpiryFilter('all'); setShowExpiryBanner(false); }}
                        className={`${selectedListId === ALL_LISTS_ID && expiryListBreakdown.length > 0 ? '' : 'ml-auto'} inline-flex items-center gap-[4px] font-medium text-[var(--dash-text)] hover:text-[var(--dash-accent)]`}>
                        <X className="h-[14px] w-[14px]" />Back to tasks
                      </button>
                    </div>
                  )}
                  {canCollaborate && !isReorderEnabled && expiryFilter === 'all' && tasks.length > 1 && taskSort === 'manual' && (taskFilter !== 'all' || taskSearch.trim() || selectedListId === ALL_LISTS_ID) && (
                    <p className="border-b border-[var(--dash-row-border)] px-[20px] py-[7px] text-[12.5px] text-[var(--dash-text-secondary)]">
                      Drag to reorder is available in a single list with <strong>All</strong>, <strong>Manual order</strong> and no search.
                    </p>
                  )}

                  <div className="relative overflow-x-auto">
                    {expiryFilter !== 'all' ? (
                      expiryFilesLoading && !expiryFilesLoaded ? (
                        <TableSkeleton />
                      ) : expiryFilesError ? (
                        <EmptyState icon={AlertCircle} title="Expiry data could not be loaded" body={expiryFilesError}>
                          <button type="button" onClick={() => void loadExpiryFiles()} className={GHOST_BTN}><RefreshCw className="h-[15px] w-[15px]" />Retry</button>
                        </EmptyState>
                      ) : filteredExpiryFiles.length === 0 ? (
                        <EmptyState icon={CheckSquare}
                          title={`No ${expiryFilter === 'expired' ? 'expired' : expiryFilter === 'expiring_soon' ? 'expiring' : 'missing-expiry'} files ${selectedListId === ALL_LISTS_ID ? 'across this workspace' : `in ${selectedList?.name ?? 'this list'}`}`}
                          body={taskSearch ? 'No file matches the current search.' : undefined}>
                          {selectedListId !== ALL_LISTS_ID && (
                            <button type="button" onClick={() => setSelectedListId(ALL_LISTS_ID)} className={GHOST_BTN}>View all lists</button>
                          )}
                          {taskSearch && <button type="button" onClick={() => setTaskSearch('')} className={GHOST_BTN}>Clear search</button>}
                        </EmptyState>
                      ) : (
                        <table className={`w-full border-collapse ${compactTable ? 'min-w-[560px]' : 'min-w-[960px]'}`}>
                          <thead className="bg-[var(--dash-table-head)]">
                            <tr className="border-b border-[var(--dash-row-border)]">
                              {/* Beside the docked panel: the file, its task and its expiry — the panel shows the rest. */}
                              {(compactTable
                                ? ['File', 'Linked task', 'Expiry status', 'Expiry date', 'Days left / overdue']
                                : ['File', 'Linked task', 'Task list', 'Expiry status', 'Expiry date', 'Days left / overdue', 'Uploaded by', 'Created']).map((h, i) => (
                                <th key={h} scope="col" className={`${TH} ${i === 0 ? 'pl-[20px]' : ''}`}>{h}</th>
                              ))}
                              <th scope="col" className={`${TH} ${STICKY_HEAD}`}><span className="sr-only">Actions</span></th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredExpiryFiles.map((f) => {
                              const accent = f.status === 'EXPIRED' ? 'var(--dash-red-dot)' : f.status === 'EXPIRING_SOON' ? 'var(--dash-amber-dot)' : f.status === 'MISSING_EXPIRY_DATE' ? 'var(--chart-todo)' : undefined;
                              const fileName = f.displayName ?? f.originalFileName;
                              return (
                                <tr key={f.id} aria-selected={selectedTaskId && highlightedFileId === f.id ? true : undefined}
                                  className={`group border-t border-[var(--dash-row-border)] first:border-t-0 ${selectedTaskId && highlightedFileId === f.id ? 'bg-[var(--task-selected-bg)]' : 'hover:bg-[var(--dash-table-head)]'}`}>
                                  <td className={`${TD} max-w-[240px] pl-[20px] text-[14.5px] font-medium`} style={accent ? { boxShadow: `inset 3px 0 0 ${accent}` } : undefined}>
                                    <span className="line-clamp-1" title={fileName}>{fileName}</span>
                                  </td>
                                  <td className={`${TD} max-w-[200px] text-[14px]`}>
                                    {f.task ? (
                                      <button type="button" onClick={() => { setHighlightedFileId(f.id); setSelectedTaskId(f.task!.id); }}
                                        className="line-clamp-1 text-left text-[var(--dash-text)] hover:text-[var(--dash-accent)] hover:underline" title={f.task.title}>
                                        {f.task.title}
                                      </button>
                                    ) : <span className="text-[var(--dash-text-secondary)]">—</span>}
                                  </td>
                                  {!compactTable && <td className={`${TD} text-[14px] text-[var(--dash-text-label)]`}>{f.task?.taskList?.name ?? '—'}</td>}
                                  <td className={TD}><ExpiryIndicator status={f.status} /></td>
                                  <td className={`${TD} whitespace-nowrap text-[14px]`}>{formatDate(f.expiryDate)}</td>
                                  <td className={TD}><DaysLeft status={f.status} daysLeft={f.daysLeft} /></td>
                                  {!compactTable && <>
                                  <td className={`${TD} text-[14px] text-[var(--dash-text-label)]`}>{f.uploadedBy?.fullName ?? '—'}</td>
                                  <td className={`${TD} whitespace-nowrap text-[14px] text-[var(--dash-text-label)]`}>{formatDate(f.createdAt)}</td>
                                  </>}
                                  <td className={`${TD} ${STICKY_CELL} pr-[14px] text-right`}>
                                    <div className="flex items-center justify-end gap-[2px]">
                                      {f.task && (
                                        <button type="button" title="View linked task" aria-label={`View task for ${fileName}`}
                                          onClick={() => { setHighlightedFileId(f.id); setSelectedTaskId(f.task!.id); }} className={ICON_BTN}><Eye className="h-[16px] w-[16px]" /></button>
                                      )}
                                      <button type="button" title="Download file" aria-label={`Download ${fileName}`} onClick={() => downloadExpiryFile(f.id, fileName)} className={ICON_BTN}>
                                        <Download className="h-[16px] w-[16px]" />
                                      </button>
                                      {f.task && (
                                        <>
                                          <button type="button" title="Renew / Set expiry date" aria-label={`Renew ${fileName}`}
                                            onClick={() => { setHighlightedFileId(f.id); setSelectedTaskId(f.task!.id); }} className={ICON_BTN}><RefreshCw className="h-[16px] w-[16px]" /></button>
                                          <button type="button" title="Create renewal task" aria-label={`Create renewal task for ${fileName}`}
                                            onClick={() => { setCreateTaskListId(f.task?.taskList?.id ?? null); setCreateTaskInitialTitle(`Renew: ${fileName}`); setShowCreateTask(true); }} className={ICON_BTN}><Plus className="h-[16px] w-[16px]" /></button>
                                        </>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )
                    ) : tasksLoadedFor !== selectedListId && !tasksError ? (
                      <TableSkeleton />
                    ) : tasksError ? (
                      <EmptyState icon={AlertCircle} title="Tasks could not be loaded" body={tasksError}>
                        <button type="button" onClick={() => void loadTasks()} className={GHOST_BTN}><RefreshCw className="h-[15px] w-[15px]" />Retry</button>
                      </EmptyState>
                    ) : tasks.length === 0 ? (
                      <EmptyState icon={ListChecks} title="No tasks yet" body={selectedListId === ALL_LISTS_ID ? 'None of the task lists in this workspace has tasks yet.' : 'This task list does not have any tasks yet.'}>
                        {canAddTask && selectedListId !== ALL_LISTS_ID && (
                          <button type="button" onClick={() => { setCreateTaskListId(null); setShowCreateTask(true); }} className={RED_BTN}><Plus className="h-[17px] w-[17px]" />Add task</button>
                        )}
                      </EmptyState>
                    ) : filteredTasks.length === 0 ? (
                      <EmptyState icon={Search} title="No matching tasks"
                        body={taskSearch ? 'No task matches the current search and filter.' : taskFilter === 'mine' ? 'No tasks are assigned to you here.' : 'No task matches the current filter.'}>
                        <button type="button" onClick={() => { setTaskSearch(''); setTaskFilter('all'); }} className={GHOST_BTN}><X className="h-[15px] w-[15px]" />Clear search and filters</button>
                      </EmptyState>
                    ) : (
                      <table className={`w-full border-collapse ${compactTable ? 'min-w-[540px] [&_td:not(:first-child)]:px-[5px] [&_th:not(:first-child)]:px-[5px]' : 'min-w-[1020px]'}`}>
                        <thead className="bg-[var(--dash-table-head)]">
                          <tr className="border-b border-[var(--dash-row-border)]">
                            {compactTable
                              ? <th scope="col" className={`${TH} pl-[16px]`}>Title</th>
                              : <><th scope="col" className="w-[34px] pl-[10px]"><span className="sr-only">Reorder</span></th>
                                <th scope="col" className={`${TH} pl-[6px]`}>Title</th></>}
                            {selectedListId === ALL_LISTS_ID && !compactTable && <th scope="col" className={TH}>Task list</th>}
                            {(compactTable
                              ? ['Status', 'Priority', 'Assignee', 'Due date']
                              : ['Status', 'Priority', 'Assignee', 'Due date', 'Expiry status', 'Expiry date', 'Days left / overdue', 'Created', 'Updated']).map((h) => (
                              <th key={h} scope="col" className={TH}>{h}</th>
                            ))}
                            {compactTable
                              ? <th scope="col" className="w-[28px]"><span className="sr-only">Open</span></th>
                              : <th scope="col" className={`${TH} ${STICKY_HEAD}`}><span className="sr-only">Actions</span></th>}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredTasks.map((task, taskIdx) => {
                            // Menus near the bottom of a long table open upwards so they are never clipped.
                            const openUp = filteredTasks.length > 4 && taskIdx >= filteredTasks.length - 3;
                            const isOverdue = !task.isReference && task.dueDate && new Date(task.dueDate) < new Date() && task.status !== 'COMPLETED' && task.status !== 'CANCELLED';
                            return (
                              <tr key={task.id}
                                aria-selected={selectedTaskId === task.id ? true : undefined}
                                className={`group cursor-pointer border-t border-[var(--dash-row-border)] transition-colors first:border-t-0 ${selectedTaskId === task.id ? 'bg-[var(--task-selected-bg)]' : 'hover:bg-[var(--dash-table-head)]'}`}
                                draggable={isReorderEnabled}
                                style={{
                                  opacity: dragTaskId === task.id ? 0.4 : 1,
                                  outline: dragOverIndex === taskIdx && dragTaskId !== task.id ? '2px solid var(--dash-accent)' : 'none',
                                  outlineOffset: '-1px',
                                }}
                                onClick={() => { if (dragTaskId) return; setHighlightedFileId(null); setSelectedTaskId(task.id); }}
                                onDragStart={isReorderEnabled ? (e) => handleDragStart(e, task.id) : undefined}
                                onDragOver={isReorderEnabled ? (e) => handleDragOver(e, taskIdx) : undefined}
                                onDrop={isReorderEnabled ? () => handleDrop(taskIdx) : undefined}
                                onDragEnd={isReorderEnabled ? handleDragEnd : undefined}>
                                {!compactTable && <td className="w-[34px] pl-[10px] text-center" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
                                  style={selectedTaskId === task.id ? { boxShadow: 'inset 3px 0 0 var(--dash-accent)' } : undefined}>
                                  {isReorderEnabled && (
                                    <span className="inline-flex cursor-grab text-[var(--dash-gray-dot)] hover:text-[var(--dash-icon)]" title="Drag to reorder" aria-label="Drag to reorder">
                                      <GripVertical className="h-[17px] w-[17px]" strokeWidth={1.75} />
                                    </span>
                                  )}
                                </td>}
                                <td className={`${TD} ${compactTable ? 'min-w-[120px] max-w-[240px] pl-[16px]' : 'min-w-[170px] max-w-[300px] pl-[6px]'}`}
                                  style={compactTable && selectedTaskId === task.id ? { boxShadow: 'inset 3px 0 0 var(--dash-accent)' } : undefined}>
                                  <div className="flex min-w-0 items-center gap-[7px]">
                                    <span className="line-clamp-1 text-[15px] font-medium text-[var(--dash-text)]" title={task.title}>{task.title}</span>
                                    {task.isReference && <span className={TAG} style={{ backgroundColor: 'var(--dash-gray-soft)', color: 'var(--dash-gray-text)' }}>Reference</span>}
                                    {task.approvalStatus === 'PENDING' && <span className={TAG} title="Pending approval" style={{ backgroundColor: 'var(--dash-amber-soft)', color: 'var(--dash-amber-text)' }}>Pending approval</span>}
                                    {task.approvalStatus === 'RETURNED' && <span className={TAG} title="Returned for correction" style={{ backgroundColor: 'var(--dash-amber-soft)', color: 'var(--dash-amber-text)' }}>Returned</span>}
                                    {task.approvalStatus === 'REJECTED' && <span className={TAG} title="Task request rejected" style={{ backgroundColor: 'var(--dash-red-soft)', color: 'var(--dash-red-text)' }}>Rejected</span>}
                                    {task.recurrenceInterval && task.recurrenceInterval !== 'NONE' && (
                                      <span className="shrink-0 text-[12px] text-[var(--dash-text-secondary)]" title={`Recurring: ${task.recurrenceInterval}`}>↻</span>
                                    )}
                                    {(task._count.comments > 0 || task._count.subtasks > 0) && (
                                      <span className="inline-flex shrink-0 items-center gap-[8px] text-[12px] text-[var(--dash-text-secondary)]">
                                        {task._count.comments > 0 && (
                                          <span className="inline-flex items-center gap-[3px]" title={`${task._count.comments} comment${task._count.comments !== 1 ? 's' : ''}`}>
                                            <MessageSquare className="h-[13px] w-[13px]" />{task._count.comments}
                                          </span>
                                        )}
                                        {task._count.subtasks > 0 && (
                                          <span className="inline-flex items-center gap-[3px]" title={`${task._count.subtasks} subtask${task._count.subtasks !== 1 ? 's' : ''}`}>
                                            <GitBranch className="h-[13px] w-[13px]" />{task._count.subtasks}
                                          </span>
                                        )}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                {selectedListId === ALL_LISTS_ID && !compactTable && (
                                  <td className={`${TD} text-[14px] text-[var(--dash-text-label)]`}>
                                    <span className="block max-w-[150px] truncate" title={task.taskList.name}>{task.taskList.name}</span>
                                  </td>
                                )}
                                <td className={TD}><TaskStatusPill status={task.status} /></td>
                                <td className={TD}>
                                  {task.isReference ? <span className="text-[14px] text-[var(--dash-text-secondary)]">Reference</span> : <PriorityBars priority={task.priority} />}
                                </td>

                                {/* Assignee — interactive for canAssignTasks (unchanged rules), read-only otherwise */}
                                <td className={`${TD} text-[14px]`} onClick={(e) => e.stopPropagation()}>
                                  {canAssignTasks && task.status !== 'COMPLETED' && task.status !== 'CANCELLED' ? (
                                    <div className="relative" ref={openAssigneeDropdownId === task.id ? assigneeDropdownRef : null}>
                                      {assigneeUpdating.has(task.id) ? (
                                        <Loader2 className="h-[16px] w-[16px] animate-spin text-[var(--dash-icon)]" />
                                      ) : task.approvalStatus === 'PENDING' ? (
                                        <div className="flex cursor-not-allowed items-center gap-[8px] opacity-60" title="Assignment can be changed after task approval.">
                                          {task.assignee ? <><Avatar name={task.assignee.fullName} /><span className="max-w-[110px] truncate">{task.assignee.fullName}</span></> : <span className="text-[var(--dash-text-secondary)]">Unassigned</span>}
                                        </div>
                                      ) : (
                                        <button type="button"
                                          onClick={() => {
                                            if (openAssigneeDropdownId === task.id) { setOpenAssigneeDropdownId(null); setAssigneeSearch(''); }
                                            else { setOpenAssigneeDropdownId(task.id); setAssigneeSearch(''); void loadEligibleUsers(); }
                                          }}
                                          className="-mx-[4px] flex items-center gap-[8px] rounded-[7px] px-[4px] py-[2px] transition-colors hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
                                          aria-haspopup="listbox" aria-expanded={openAssigneeDropdownId === task.id}
                                          aria-label={task.assignee ? `Assigned to ${task.assignee.fullName} — click to change` : 'Unassigned — click to assign'}>
                                          {task.assignee ? (
                                            <><Avatar name={task.assignee.fullName} /><span className="max-w-[110px] truncate text-[var(--dash-text)]">{task.assignee.fullName}</span></>
                                          ) : (
                                            <span className="inline-flex items-center gap-[6px] text-[var(--dash-text-secondary)]">
                                              <span aria-hidden className="flex h-[26px] w-[26px] items-center justify-center rounded-full border border-dashed border-[var(--dash-gray-dot)]"><Plus className="h-[13px] w-[13px]" /></span>Unassigned
                                            </span>
                                          )}
                                        </button>
                                      )}
                                      {openAssigneeDropdownId === task.id && (
                                        <div className={`absolute left-0 z-30 w-[240px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white shadow-[0_8px_24px_rgba(16,24,40,0.12)] ${openUp ? 'bottom-full mb-[4px]' : 'top-full mt-[4px]'}`}
                                          role="listbox" aria-label="Select assignee">
                                          <div className="border-b border-[var(--dash-row-border)] p-[8px]">
                                            <label className="flex h-[34px] items-center gap-[8px] rounded-[7px] border border-[var(--dash-border)] px-[8px]">
                                              <Search className="h-[14px] w-[14px] shrink-0 text-[var(--dash-icon)]" />
                                              <input type="text" placeholder="Search eligible users" value={assigneeSearch} onChange={(e) => setAssigneeSearch(e.target.value)}
                                                className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none" autoFocus aria-label="Search eligible users" />
                                            </label>
                                          </div>
                                          <div className="max-h-48 overflow-y-auto py-[4px]">
                                            {eligibleUsersLoading ? (
                                              <div className="flex justify-center py-[14px]"><Loader2 className="h-4 w-4 animate-spin text-[var(--dash-icon)]" /></div>
                                            ) : eligibleUsersError ? (
                                              <div className="px-[12px] py-[8px] text-[13px] text-[var(--dash-red-text)]">
                                                {eligibleUsersError}
                                                <button type="button" onClick={() => { setEligibleUsersError(''); void loadEligibleUsers(); }} className="ml-2 underline">Retry</button>
                                              </div>
                                            ) : (() => {
                                              const list = eligibleUsers.filter((u) => !assigneeSearch.trim() || u.fullName.toLowerCase().includes(assigneeSearch.toLowerCase()) || u.email.toLowerCase().includes(assigneeSearch.toLowerCase()));
                                              if (list.length === 0) return <div className="px-[12px] py-[8px] text-[13px] text-[var(--dash-text-secondary)]">No eligible users found.</div>;
                                              return list.map((u) => (
                                                <button key={u.id} type="button" onClick={() => void handleInlineAssign(task.id, u.id)} disabled={u.id === task.assigneeId}
                                                  role="option" aria-selected={u.id === task.assigneeId}
                                                  className="flex w-full items-center gap-[8px] px-[12px] py-[7px] text-left text-[13.5px] text-[var(--dash-text)] hover:bg-[var(--dash-table-head)] disabled:cursor-default disabled:opacity-60">
                                                  <Avatar name={u.fullName || u.email} size={24} />
                                                  <span className="flex-1 truncate">{u.fullName || u.email || 'Unknown user'}</span>
                                                  {u.id === task.assigneeId && <Check className="h-[14px] w-[14px] text-[var(--dash-accent)]" />}
                                                </button>
                                              ));
                                            })()}
                                          </div>
                                          {task.assigneeId && (
                                            <div className="border-t border-[var(--dash-row-border)] py-[4px]">
                                              <button type="button" onClick={() => void handleInlineAssign(task.id, null)}
                                                className="flex w-full items-center gap-[8px] px-[12px] py-[7px] text-left text-[13.5px] text-[var(--dash-amber-text)] hover:bg-[var(--dash-amber-soft)]">
                                                <UserCircle className="h-[15px] w-[15px] shrink-0" />Unassign
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  ) : task.assignee ? (
                                    <div className="flex items-center gap-[8px]"><Avatar name={task.assignee.fullName} /><span className="max-w-[110px] truncate text-[var(--dash-text)]">{task.assignee.fullName}</span></div>
                                  ) : <span className="text-[var(--dash-text-secondary)]">Unassigned</span>}
                                </td>

                                <td className={`${TD} whitespace-nowrap text-[14px]`}>
                                  <span className="inline-flex items-center gap-[5px]" style={{ color: isOverdue ? 'var(--dash-red-text)' : task.dueDate ? 'var(--dash-text)' : 'var(--dash-text-secondary)' }}>
                                    {isOverdue && <Clock className="h-[14px] w-[14px] shrink-0" />}{formatDate(task.dueDate)}
                                  </span>
                                </td>
                                {compactTable ? (
                                  <td className="w-[28px] pr-[8px] text-right text-[var(--dash-accent)]">
                                    {selectedTaskId === task.id && <ChevronRight aria-hidden className="ml-auto h-[18px] w-[18px]" />}
                                  </td>
                                ) : <>
                                <td className={TD}><ExpiryIndicator status={task.fileExpiry?.status} /></td>
                                <td className={`${TD} whitespace-nowrap text-[14px]`}>{formatDate(task.fileExpiry?.expiryDate ?? null)}</td>
                                <td className={TD}><DaysLeft status={task.fileExpiry?.status} daysLeft={task.fileExpiry?.daysLeft} /></td>
                                <td className={`${TD} whitespace-nowrap text-[14px] text-[var(--dash-text-label)]`}>
                                  {task.createdAt ? <span title={formatKuwaitTooltip(task.createdAt)}>{formatKuwaitDate(task.createdAt)}</span> : '—'}
                                </td>
                                <td className={`${TD} whitespace-nowrap`}>
                                  {task.updatedAt ? (
                                    <div className="flex flex-col leading-[18px]" title={relativeTime(task.updatedAt)}>
                                      <span className="text-[14px] text-[var(--dash-text)]">{formatKuwaitDate(task.updatedAt)}</span>
                                      <span className="text-[12.5px] text-[var(--dash-text-secondary)]">{formatKuwaitTime(task.updatedAt)}</span>
                                    </div>
                                  ) : '—'}
                                </td>

                                <td className={`${TD} ${STICKY_CELL} pr-[14px] text-right`} style={openMenuId === task.id ? { zIndex: 20 } : undefined} onClick={(e) => e.stopPropagation()}>
                                  <div className="relative inline-block" ref={openMenuId === task.id ? menuRef : null}>
                                    <button type="button" onClick={() => setOpenMenuId((prev) => prev === task.id ? null : task.id)}
                                      aria-label={`Actions for ${task.title}`} aria-haspopup="menu" aria-expanded={openMenuId === task.id} className={ICON_BTN}>
                                      <MoreHorizontal className="h-[18px] w-[18px]" />
                                    </button>
                                    {openMenuId === task.id && (
                                      <div role="menu" className={`absolute right-0 z-30 min-w-[200px] overflow-hidden rounded-[10px] border border-[var(--dash-border)] bg-white py-[6px] text-left shadow-[0_8px_24px_rgba(16,24,40,0.12)] ${openUp ? 'bottom-full mb-[4px]' : 'top-full mt-[4px]'}`}>
                                        {(() => {
                                          const taskIdx2 = tasks.findIndex((t) => t.id === task.id);
                                          const isFirst  = taskIdx2 === 0;
                                          const isLast   = taskIdx2 === tasks.length - 1;
                                          return [
                                            { icon: Eye,          label: 'Open task',    action: () => { setHighlightedFileId(null); setSelectedTaskId(task.id); setOpenMenuId(null); }, del: false },
                                            { icon: ClipboardCopy,label: 'Copy link',    action: () => copyTaskLink(task.id), del: false },
                                            { icon: Copy,         label: 'Duplicate',    action: () => void handleDuplicate(task.id), del: false },
                                            ...(task.fileExpiry ? [{ icon: RefreshCw, label: 'Renew / Upload Revision', action: () => { setHighlightedFileId(task.fileExpiry?.attachmentId ?? null); setSelectedTaskId(task.id); setOpenMenuId(null); }, del: false }] : []),
                                            ...(task.fileExpiry ? [{ icon: Pencil,    label: 'Set Expiry Date',         action: () => { setHighlightedFileId(task.fileExpiry?.attachmentId ?? null); setSelectedTaskId(task.id); setOpenMenuId(null); }, del: false }] : []),
                                            ...(task.fileExpiry ? [{ icon: Plus,      label: 'Create Renewal Task',     action: () => { setCreateTaskListId(task.taskList.id); setCreateTaskInitialTitle(`Renew: ${task.fileExpiry?.fileName ?? task.title}`); setShowCreateTask(true); setOpenMenuId(null); }, del: false }] : []),
                                            ...(isReorderEnabled && !isFirst  ? [{ icon: ChevronsUp,  label: 'Move to top',    action: () => { setOpenMenuId(null); moveTaskToTop(task.id); },    del: false }] : []),
                                            ...(isReorderEnabled && !isFirst  ? [{ icon: ChevronUp,   label: 'Move up',         action: () => { setOpenMenuId(null); moveTaskUp(task.id); },        del: false }] : []),
                                            ...(isReorderEnabled && !isLast   ? [{ icon: ChevronDown, label: 'Move down',        action: () => { setOpenMenuId(null); moveTaskDown(task.id); },      del: false }] : []),
                                            ...(isReorderEnabled && !isLast   ? [{ icon: ChevronsDown,label: 'Move to bottom',  action: () => { setOpenMenuId(null); moveTaskToBottom(task.id); }, del: false }] : []),
                                            ...(otherLists.length > 0 ? [{ icon: Move, label: 'Move to list…', action: () => { setMoveTaskId(task.id); setMoveTargetListId(otherLists[0]?.id ?? ''); setOpenMenuId(null); }, del: false }] : []),
                                            ...(canDeleteTask ? [{ icon: Trash2, label: 'Delete task', action: () => void handleDeleteTask(task.id), del: true }] : []),
                                          ];
                                        })().map(({ icon: Icon, label, action, del }) => (
                                          <button key={label} type="button" role="menuitem" onClick={action}
                                            className={`flex h-[36px] w-full items-center gap-[10px] whitespace-nowrap px-[12px] text-left text-[14px] ${del ? 'text-[var(--dash-red-text)] hover:bg-[var(--dash-red-soft)]' : 'text-[var(--dash-text)] hover:bg-[var(--dash-table-head)]'}`}>
                                            <Icon className="h-[15px] w-[15px] shrink-0" strokeWidth={1.75} />{label}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </td>
                                </>}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </>
            )}
          </main>
        </div>
      )}

      {/* ── Modals ───────────────────────────────────────────────────────────── */}

      {showCreateList && (
        <CreateTaskListModal workspaceId={workspaceId} onClose={() => setShowCreateList(false)}
          onCreated={(tl) => {
            setWorkspace((prev) => prev ? { ...prev, taskLists: [...prev.taskLists, tl] } : null);
            setSelectedListId(tl.id);
            setShowCreateList(false);
          }} />
      )}

      {showCreateTask && selectedListId && (
        <CreateTaskModal workspaceId={workspaceId} taskListId={createTaskListId ?? selectedListId}
          initialTitle={createTaskInitialTitle}
          onClose={() => { setShowCreateTask(false); setCreateTaskInitialTitle(undefined); setCreateTaskListId(null); }}
          onCreated={(task) => {
            setTasks((prev) => [...prev, task]);
            setWorkspace((prev) => {
              if (!prev) return null;
              const target = createTaskListId ?? selectedListId;
              return { ...prev, taskLists: prev.taskLists.map((tl) => tl.id === target ? { ...tl, _count: { tasks: tl._count.tasks + 1 } } : tl) };
            });
            if (task.approvalStatus === 'PENDING') {
              showToast('Task created and submitted for approval.');
            }
            setShowCreateTask(false);
            setCreateTaskInitialTitle(undefined);
          }} />
      )}

      {/* Move task modal */}
      {moveTaskId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-sm rounded-xl border shadow-xl p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Move Task to List</h3>
              <button type="button" onClick={() => setMoveTaskId(null)} style={{ color: 'var(--text-muted)' }}><X className="h-4 w-4" /></button>
            </div>
            <select value={moveTargetListId} onChange={(e) => setMoveTargetListId(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm mb-4"
              style={{ borderColor: 'var(--border-default)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
              {otherLists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMoveTaskId(null)}
                className="rounded-lg border px-4 py-1.5 text-sm"
                style={{ borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }}>Cancel</button>
              <button type="button" disabled={moveLoading || !moveTargetListId} onClick={() => void handleMoveTask()}
                className="flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent-primary)' }}>
                {moveLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Move
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedTaskId && activeTab === 'tasks' && (
        <TaskDetailPanel key={selectedTaskId} taskId={selectedTaskId}
          onClose={() => { setSelectedTaskId(null); setHighlightedFileId(null); setTaskPanelExpanded(false); }}
          navigation={panelNavigation}
          expanded={taskPanelExpanded}
          onToggleExpand={() => setTaskPanelExpanded((v) => !v)}
          menuActions={panelMenuActions}
          onOpenDocuments={() => { setSelectedTaskId(null); setHighlightedFileId(null); setTaskPanelExpanded(false); setActiveTab('documents'); }}
          onAttachmentsChanged={() => { void loadExpiryFiles(); void loadTasks(); }}
          onUpdated={(updated) => { setTasks((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t))); }}
          onDeleted={() => { setTasks((prev) => prev.filter((t) => t.id !== selectedTaskId)); setSelectedTaskId(null); }}
          externalUpdateKey={taskUpdateKeys[selectedTaskId] ?? 0}
          linkedRecordsUpdateKey={linkedRecordsUpdateKeys[selectedTaskId] ?? 0}
          highlightFileId={highlightedFileId ?? undefined} />
      )}

      {/* ── Delete Task Confirmation Modal ───────────────────────────────────── */}
      {deleteTaskModalId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-sm rounded-xl border shadow-xl p-6" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold" style={{ color: 'var(--state-error)' }}>Permanently Delete Task</h3>
              <button type="button" onClick={() => setDeleteTaskModalId(null)} style={{ color: 'var(--text-muted)' }}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-4 text-xs" style={{ color: 'var(--text-muted)' }}>
              This action is <strong>irreversible</strong>. The task and its comments will be permanently removed.
              Tasks with subtasks, file attachments, or linked records cannot be deleted.
            </p>
            <p className="mb-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Type <strong>DELETE</strong> to confirm:
            </p>
            <input
              type="text"
              value={deleteTaskConfirmText}
              onChange={(e) => setDeleteTaskConfirmText(e.target.value)}
              placeholder="DELETE"
              className="mb-4 w-full rounded-lg border px-3 py-1.5 text-sm"
              style={{ borderColor: 'var(--border-default)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTaskModalId(null)}
                className="rounded-lg border px-4 py-1.5 text-sm"
                style={{ borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }}>Cancel</button>
              <button type="button"
                disabled={deleteTaskConfirmText !== 'DELETE' || deleteTaskLoading}
                onClick={() => void handleConfirmDeleteTask()}
                className="flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
                style={{ backgroundColor: 'var(--state-error)' }}>
                {deleteTaskLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete Task List Confirmation Modal ───────────────────────────────── */}
      {deleteListModalId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-sm rounded-xl border shadow-xl p-6" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold" style={{ color: 'var(--state-error)' }}>Permanently Delete Task List</h3>
              <button type="button" onClick={() => setDeleteListModalId(null)} style={{ color: 'var(--text-muted)' }}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-4 text-xs" style={{ color: 'var(--text-muted)' }}>
              This action is <strong>irreversible</strong>. The task list will be permanently removed.
              Task lists that still contain tasks cannot be deleted — move or delete all tasks first.
            </p>
            <p className="mb-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Type <strong>DELETE</strong> to confirm:
            </p>
            <input
              type="text"
              value={deleteListConfirmText}
              onChange={(e) => setDeleteListConfirmText(e.target.value)}
              placeholder="DELETE"
              className="mb-4 w-full rounded-lg border px-3 py-1.5 text-sm"
              style={{ borderColor: 'var(--border-default)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteListModalId(null)}
                className="rounded-lg border px-4 py-1.5 text-sm"
                style={{ borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }}>Cancel</button>
              <button type="button"
                disabled={deleteListConfirmText !== 'DELETE' || deleteListLoading}
                onClick={() => void handleConfirmDeleteTaskList()}
                className="flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
                style={{ backgroundColor: 'var(--state-error)' }}>
                {deleteListLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Assign Department Modal ───────────────────────────────────────────── */}
      {showAssignDeptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-sm rounded-xl border shadow-xl p-6" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Assign Department</h3>
              <button type="button" onClick={() => setShowAssignDeptModal(false)} style={{ color: 'var(--text-muted)' }}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-4 text-xs" style={{ color: 'var(--text-muted)' }}>
              Assigning a department links this workspace to a specific department for reporting, filtering, and operational status tracking.
              This does not automatically add department members to the workspace.
            </p>
            <form onSubmit={(e) => void handleAssignDepartment(e)} className="flex flex-col gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Department *</label>
                <select required value={selectedDeptId} onChange={(e) => setSelectedDeptId(e.target.value)}
                  className="w-full rounded-lg border px-3 py-1.5 text-sm"
                  style={{ borderColor: 'var(--border-default)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
                  <option value="">Select a department…</option>
                  {availableDepts.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                  ))}
                </select>
              </div>
              {assignDeptError && (
                <p className="text-xs" style={{ color: 'var(--state-error)' }}>{assignDeptError}</p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setShowAssignDeptModal(false)}
                  className="rounded-lg border px-4 py-1.5 text-sm"
                  style={{ borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }}>Cancel</button>
                <button type="submit" disabled={assignDeptLoading || !selectedDeptId}
                  className="flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent-primary)' }}>
                  {assignDeptLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Assign Department
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
