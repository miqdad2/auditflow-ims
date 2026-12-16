'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus, Loader2, FolderOpen, Pencil, Archive, RotateCcw, Trash2, Search,
  LayoutGrid, List, Users, ShieldAlert, SquareCheckBig, TriangleAlert,
  SlidersHorizontal, ArrowDownWideNarrow, ExternalLink, RefreshCw, X,
} from 'lucide-react';
import { apiGet, apiPatchAuth, apiDeleteAuth } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useSocket } from '@/lib/socket-provider';
import { CreateWorkspaceModal } from '@/features/workspaces/create-workspace-modal';
import { EditWorkspaceModal } from '@/features/workspaces/edit-workspace-modal';
import { EditWorkspaceAccessModal } from '@/features/workspaces/edit-workspace-access-modal';
import type { WorkspaceSummary, WorkspaceDetail } from '@/features/workspaces/types';
import { ATTENTION_STATUSES, hasMetrics } from '@/features/workspaces/workspace-visuals';
import {
  GridSkeleton, SelectButton, StatePanel, SummaryStrip, TableSkeleton,
  WorkspaceGrid, WorkspaceTable,
  type MenuAction, type SelectOption, type WorkspaceTotals,
} from '@/features/workspaces/workspace-listing';

// Roles that see all workspaces and get the business control view
const ELEVATED_ROLES = ['SUPER_ADMIN', 'IT_ADMIN', 'ISO_MANAGER', 'QHSE_USER', 'SUPER_USER'];

// Events that carry a workspaceId → trigger targeted single-workspace refresh
// Events without workspaceId → trigger debounced full-list refresh
const STALE_EVENTS = [
  'task.created', 'task.updated', 'task.deleted',
  'document.created', 'document.updated',
  'ncr.created', 'ncr.updated',
  'attachment.created',
  'workspace.member.added', 'workspace.member.removed',
  'workspace.updated',
] as const;

// ── Filter / sort definitions (Unit 68) ──────────────────────────────────────
// One "All statuses" control combines the previous lifecycle filter, the
// backend health categories and the previous "Has …" attention filters.
type StatusFilter =
  | 'ALL' | 'ATTENTION'
  | 'CRITICAL' | 'NEEDS_ATTENTION' | 'SETUP_REQUIRED' | 'IN_PROGRESS' | 'HEALTHY' | 'INACTIVE'
  | 'ACTIVE' | 'ARCHIVED'
  | 'OVERDUE' | 'ISSUES' | 'DOCS_REVIEW';

const STATUS_OPTIONS: SelectOption[] = [
  { value: 'ALL',             label: 'All statuses' },
  { value: 'ATTENTION',       label: 'Requires attention', group: 'Health' },
  { value: 'CRITICAL',        label: 'Critical',           group: 'Health' },
  { value: 'NEEDS_ATTENTION', label: 'Needs attention',    group: 'Health' },
  { value: 'SETUP_REQUIRED',  label: 'Setup required',     group: 'Health' },
  { value: 'IN_PROGRESS',     label: 'In progress',        group: 'Health' },
  { value: 'HEALTHY',         label: 'Healthy',            group: 'Health' },
  { value: 'INACTIVE',        label: 'Inactive',           group: 'Health' },
  { value: 'ACTIVE',          label: 'Active',             group: 'Lifecycle' },
  { value: 'ARCHIVED',        label: 'Archived',           group: 'Lifecycle' },
  { value: 'OVERDUE',         label: 'Has overdue tasks',     group: 'Contains' },
  { value: 'ISSUES',          label: 'Has open issues',       group: 'Contains' },
  { value: 'DOCS_REVIEW',     label: 'Has docs under review', group: 'Contains' },
];

type SortMode = 'MOST_TASKS' | 'ATTENTION' | 'RECENT' | 'NAME';
const SORT_OPTIONS: SelectOption[] = [
  { value: 'MOST_TASKS', label: 'Most open tasks' },
  { value: 'ATTENTION',  label: 'Needs attention' },
  { value: 'RECENT',     label: 'Recent activity' },
  { value: 'NAME',       label: 'Name (A–Z)' },
];

const ATTENTION_WEIGHT: Record<string, number> = {
  CRITICAL: 5, NEEDS_ATTENTION: 4, SETUP_REQUIRED: 3, IN_PROGRESS: 2, HEALTHY: 1, INACTIVE: 0,
};

export default function WorkspacesPage() {
  const router = useRouter();
  const { token, user } = useAuth();
  const { socket } = useSocket();

  const [workspaces, setWorkspaces]         = useState<WorkspaceSummary[]>([]);
  const [loading, setLoading]               = useState(true);
  const [loadError, setLoadError]           = useState(false);
  // globalRefreshTimer: used when an event has no workspaceId (e.g. workspace.updated)
  const globalRefreshTimer                  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showCreate, setShowCreate]         = useState(false);
  const [editTarget, setEditTarget]         = useState<WorkspaceSummary | null>(null);
  const [accessTarget, setAccessTarget]     = useState<WorkspaceSummary | null>(null);
  const [statusLoading, setStatusLoading]   = useState<string | null>(null);
  const [query, setQuery]                   = useState('');
  const [statusFilter, setStatusFilter]     = useState<StatusFilter>('ALL');
  const [sortMode, setSortMode]             = useState<SortMode>('MOST_TASKS');
  // Grid is the default on every fresh visit (intentionally not persisted).
  const [viewMode, setViewMode]             = useState<'GRID' | 'LIST'>('GRID');
  // Per-workspace debounce timers for targeted realtime refresh
  const wsRefreshTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const tokenRef = useRef(token);
  useEffect(() => { tokenRef.current = token; }, [token]);

  const roles    = user?.roles ?? [];
  const isElevated = roles.some((r) => ELEVATED_ROLES.includes(r));
  const canCreate = user?.permissions?.includes('project.create') ?? false;
  const canUpdate = user?.permissions?.includes('project.update') ?? false;
  const canDelete = roles.some((r) => ['SUPER_ADMIN', 'IT_ADMIN'].includes(r));

  const [deleteTarget, setDeleteTarget]         = useState<WorkspaceSummary | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteLoading, setDeleteLoading]       = useState(false);
  const [deleteError, setDeleteError]           = useState('');

  // ── Data load ─────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const data = await apiGet<WorkspaceSummary[]>('/workspaces', token);
      setWorkspaces(data);
      setLoadError(false);
    } catch (err) {
      console.error(err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  // ── Realtime: per-workspace debounced patch ───────────────────────────────

  function scheduleWorkspaceRefresh(wsId: string) {
    if (wsRefreshTimers.current[wsId]) clearTimeout(wsRefreshTimers.current[wsId]);
    wsRefreshTimers.current[wsId] = setTimeout(async () => {
      const tok = tokenRef.current;
      if (!tok) return;
      try {
        const updated = await apiGet<WorkspaceDetail>(`/workspaces/${wsId}`, tok);
        setWorkspaces((prev) => prev.map((w) => {
          if (w.id !== wsId) return w;
          return {
            ...w,
            operationalStatus:      updated.operationalStatus,
            operationalStatusLabel: updated.operationalStatusLabel,
            operationalReasons:     updated.operationalReasons,
            metrics:                updated.metrics,
            status:                 updated.status,
            name:                   updated.name,
            description:            updated.description,
            updatedAt:              updated.updatedAt,
            summary:                updated.summary,
            department:             updated.department,
            departmentId:           updated.departmentId,
          };
        }));
      } catch { /* workspace deleted or access revoked — ignore */ }
      delete wsRefreshTimers.current[wsId];
    }, 400);
  }

  useEffect(() => {
    if (!socket) return;
    const handler = (data: Record<string, unknown>) => {
      const wsId = (data as { workspaceId?: string }).workspaceId;
      if (wsId) {
        // Targeted patch — update only the affected workspace card
        scheduleWorkspaceRefresh(wsId);
      } else {
        // No workspaceId (e.g. workspace.updated global event) → debounced full refresh
        if (globalRefreshTimer.current) clearTimeout(globalRefreshTimer.current);
        globalRefreshTimer.current = setTimeout(() => void load(), 800);
      }
    };
    STALE_EVENTS.forEach((e) => socket.on(e, handler));
    return () => {
      STALE_EVENTS.forEach((e) => socket.off(e, handler));
      if (globalRefreshTimer.current) clearTimeout(globalRefreshTimer.current);
    };
  // scheduleWorkspaceRefresh is defined in component scope and stable
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, load]);

  // ── Filtered + sorted workspaces (shared by Grid and List) ────────────────

  const filteredWorkspaces = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const openTasksOf = (ws: WorkspaceSummary) => (hasMetrics(ws) ? ws.metrics.openTasks : null);
    const byName = (a: WorkspaceSummary, b: WorkspaceSummary) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    return [...workspaces]
      .filter((ws) => {
        const matchesQuery = !normalized
          || ws.name.toLowerCase().includes(normalized)
          || (ws.description ?? '').toLowerCase().includes(normalized)
          || (ws.owner?.fullName ?? '').toLowerCase().includes(normalized);
        if (!matchesQuery) return false;
        switch (statusFilter) {
          case 'ALL':         return true;
          case 'ATTENTION':   return (ATTENTION_STATUSES as readonly string[]).includes(ws.operationalStatus);
          case 'ACTIVE':
          case 'ARCHIVED':    return ws.status === statusFilter;
          case 'OVERDUE':     return (ws.summary?.tasks.overdue ?? 0) > 0;
          case 'ISSUES':      return (ws.summary?.ncrCapa.open ?? 0) > 0;
          case 'DOCS_REVIEW': return (ws.summary?.documents.underReview ?? 0) > 0;
          default:            return ws.operationalStatus === statusFilter;
        }
      })
      .sort((a, b) => {
        if (sortMode === 'NAME') return byName(a, b);
        if (sortMode === 'ATTENTION') {
          return ((ATTENTION_WEIGHT[b.operationalStatus] ?? 0) - (ATTENTION_WEIGHT[a.operationalStatus] ?? 0)) || byName(a, b);
        }
        if (sortMode === 'MOST_TASKS') {
          const ta = openTasksOf(a);
          const tb = openTasksOf(b);
          // Unknown metrics are not treated as zero: they sort after every known value.
          if (ta === null && tb === null) return byName(a, b);
          if (ta === null) return 1;
          if (tb === null) return -1;
          return (tb - ta) || byName(a, b);
        }
        return (new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()) || byName(a, b);
      });
  }, [query, sortMode, statusFilter, workspaces]);

  // ── Page-level summary (accessible scope = everything /workspaces returned) ─

  const totals = useMemo<WorkspaceTotals>(() => {
    const known = workspaces.filter(hasMetrics);
    return {
      total:              workspaces.length,
      openTasks:          known.reduce((s, ws) => s + ws.metrics.openTasks, 0),
      withOpenTasks:      known.filter((ws) => ws.metrics.openTasks > 0).length,
      metricsUnavailable: workspaces.length - known.length,
      critical:           workspaces.filter((ws) => ws.operationalStatus === 'CRITICAL').length,
      needsAttention:     workspaces.filter((ws) => ws.operationalStatus === 'NEEDS_ATTENTION').length,
      setupRequired:      workspaces.filter((ws) => ws.operationalStatus === 'SETUP_REQUIRED').length,
    };
  }, [workspaces]);

  // ── Actions ───────────────────────────────────────────────────────────────

  async function handleStatusChange(ws: WorkspaceSummary, newStatus: 'ACTIVE' | 'ARCHIVED') {
    setStatusLoading(ws.id);
    try {
      const updated = await apiPatchAuth<WorkspaceSummary>(`/workspaces/${ws.id}`, { status: newStatus }, token!);
      setWorkspaces((prev) => prev.map((w) => (w.id === ws.id ? { ...w, ...updated } : w)));
    } catch (err) {
      console.error('Failed to update workspace status', err);
    } finally {
      setStatusLoading(null);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    setDeleteError('');
    try {
      await apiDeleteAuth(`/workspaces/${deleteTarget.id}`, token!);
      setWorkspaces((prev) => prev.filter((w) => w.id !== deleteTarget.id));
      setDeleteTarget(null);
      setDeleteConfirmName('');
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete workspace.');
    } finally {
      setDeleteLoading(false);
    }
  }

  // Menu actions: "Open workspace" for everyone; management actions keep the
  // exact visibility rules of the previous page (elevated + project.update;
  // Edit Access / Delete for SUPER_ADMIN / IT_ADMIN). Backend still enforces.
  function menuFor(ws: WorkspaceSummary): MenuAction[] {
    const actions: MenuAction[] = [
      { key: 'open', label: 'Open workspace', icon: ExternalLink, onSelect: () => router.push(`/workspaces/${ws.id}`) },
    ];
    if (isElevated && canUpdate) {
      actions.push({ key: 'edit', label: 'Edit', icon: Pencil, onSelect: () => setEditTarget(ws), separatorBefore: true });
      if (canDelete) actions.push({ key: 'access', label: 'Edit access', icon: Users, onSelect: () => setAccessTarget(ws) });
      actions.push(ws.status === 'ACTIVE'
        ? { key: 'archive', label: 'Archive', icon: Archive, onSelect: () => void handleStatusChange(ws, 'ARCHIVED'), color: 'var(--dash-amber-text)' }
        : { key: 'reactivate', label: 'Reactivate', icon: RotateCcw, onSelect: () => void handleStatusChange(ws, 'ACTIVE'), color: 'var(--dash-green-text)' });
      if (canDelete) {
        actions.push({
          key: 'delete', label: 'Delete', icon: Trash2, color: 'var(--dash-red-text)', separatorBefore: true,
          onSelect: () => { setDeleteTarget(ws); setDeleteConfirmName(''); setDeleteError(''); },
        });
      }
    }
    return actions;
  }

  const filtersActive = query.trim() !== '' || statusFilter !== 'ALL';
  function clearFilters() { setQuery(''); setStatusFilter('ALL'); }

  // ── Render ────────────────────────────────────────────────────────────────

  const primaryBtn = 'inline-flex h-[40px] shrink-0 items-center justify-center gap-[9px] rounded-[9px] bg-[var(--dash-accent)] px-[18px] text-[14.5px] font-medium text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2';
  const secondaryBtn = 'inline-flex h-[38px] items-center gap-[8px] rounded-[9px] border border-[var(--dash-border)] bg-[var(--dash-card)] px-[14px] text-[14px] font-medium text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)]';
  const viewBtn = (active: boolean) =>
    `flex h-[30px] w-[37px] items-center justify-center rounded-[7px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] ${active ? 'bg-[var(--dash-red-soft)] text-[var(--dash-accent)]' : 'text-[var(--dash-icon)] hover:bg-[var(--dash-gray-soft)]'}`;

  let content: React.ReactNode;
  if (loading && workspaces.length === 0) {
    content = viewMode === 'GRID' ? <GridSkeleton /> : <TableSkeleton />;
  } else if (loadError && workspaces.length === 0) {
    content = (
      <StatePanel icon={TriangleAlert} title="Workspaces could not be loaded"
        body="The workspace list is temporarily unavailable. Check your connection and try again."
        action={<button type="button" onClick={() => void load()} className={secondaryBtn}><RefreshCw className="h-[15px] w-[15px]" />Retry</button>} />
    );
  } else if (workspaces.length === 0) {
    content = canCreate ? (
      <StatePanel icon={FolderOpen} title="No workspaces yet" body="Create the first ISO workspace to start organising tasks, documents and evidence."
        action={<button type="button" onClick={() => setShowCreate(true)} className={primaryBtn}><Plus className="h-[17px] w-[17px]" />New workspace</button>} />
    ) : (
      <StatePanel icon={ShieldAlert} title="You are not added to any workspace yet"
        body="Please contact your administrator or manager to be added as a workspace member." />
    );
  } else if (filteredWorkspaces.length === 0) {
    content = (
      <StatePanel icon={Search} title="No matching workspaces" body="No workspace matches the current search and status filter."
        action={<button type="button" onClick={clearFilters} className={secondaryBtn}><X className="h-[15px] w-[15px]" />Clear search and filters</button>} />
    );
  } else if (viewMode === 'LIST') {
    content = (
      <WorkspaceTable workspaces={filteredWorkspaces} menuFor={menuFor} busyId={statusLoading}
        sortMode={sortMode} onSort={(k) => setSortMode(k)} onOpen={(ws) => router.push(`/workspaces/${ws.id}`)} />
    );
  } else {
    content = <WorkspaceGrid workspaces={filteredWorkspaces} menuFor={menuFor} busyId={statusLoading} />;
  }

  return (
    <div className="font-brand @container -mx-4 -mb-4 -mt-6 flex min-h-[calc(100vh-var(--app-header-h))] flex-col gap-[20px] bg-[var(--dash-bg)] px-4 pb-6 pt-6 text-[var(--dash-text)] sm:-mx-6 sm:-mb-6 sm:px-6 lg:px-8">
      <h1 className="sr-only">ISO Workspaces</h1>

      {/* ── Summary strip ─────────────────────────────────────────────────── */}
      <SummaryStrip totals={totals} loading={loading && workspaces.length === 0}
        icons={{ total: FolderOpen, tasks: SquareCheckBig, attention: TriangleAlert }}
        attentionActive={statusFilter === 'ATTENTION'}
        onAttention={() => setStatusFilter((f) => (f === 'ATTENTION' ? 'ALL' : 'ATTENTION'))} />

      {/* ── Toolbar ───────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-[12px]">
        <label className="relative flex h-[40px] w-full min-w-0 items-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-[var(--dash-card)] px-[13px] transition-colors focus-within:border-[var(--border-strong)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] @min-[700px]:w-[min(425px,34%)] @max-[1100px]:@min-[700px]:w-[260px]">
          <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search workspaces" aria-label="Search workspaces"
            className="min-w-0 flex-1 bg-transparent text-[14.5px] text-[var(--dash-text)] outline-none placeholder:text-[var(--dash-text-secondary)]" />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search"
              className="flex h-[22px] w-[22px] items-center justify-center rounded-full text-[var(--dash-icon)] hover:bg-[var(--dash-gray-soft)]">
              <X className="h-[14px] w-[14px]" />
            </button>
          )}
        </label>
        <SelectButton icon={SlidersHorizontal} ariaLabel="Filter by status" value={statusFilter}
          options={STATUS_OPTIONS} onChange={(v) => setStatusFilter(v as StatusFilter)} />
        <SelectButton icon={ArrowDownWideNarrow} ariaLabel="Sort workspaces" value={sortMode}
          options={SORT_OPTIONS} onChange={(v) => setSortMode(v as SortMode)} />

        <div className="ml-auto flex items-center gap-[13px]">
          {loading && workspaces.length > 0 && (
            <Loader2 aria-label="Refreshing" className="h-[16px] w-[16px] animate-spin text-[var(--dash-text-secondary)]" />
          )}
          <div role="group" aria-label="View"
            className="flex h-[40px] items-center gap-[2px] rounded-[9px] border border-[var(--dash-border)] bg-[var(--dash-card)] p-[4px]">
            <button type="button" aria-label="Grid view" title="Grid view" aria-pressed={viewMode === 'GRID'}
              onClick={() => setViewMode('GRID')} className={viewBtn(viewMode === 'GRID')}>
              <LayoutGrid className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
            <button type="button" aria-label="List view" title="List view" aria-pressed={viewMode === 'LIST'}
              onClick={() => setViewMode('LIST')} className={viewBtn(viewMode === 'LIST')}>
              <List className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
          </div>
          {canCreate && (
            <button type="button" onClick={() => setShowCreate(true)} className={`${primaryBtn} @min-[1300px]:min-w-[189px]`}>
              <Plus className="h-[18px] w-[18px]" strokeWidth={2} />New workspace
            </button>
          )}
        </div>
      </div>

      {/* ── Content ───────────────────────────────────────────────────────── */}
      {filtersActive && !loading && filteredWorkspaces.length > 0 && (
        <p className="-mt-[8px] text-[13.5px] text-[var(--dash-text-secondary)]" aria-live="polite">
          Showing {filteredWorkspaces.length} of {workspaces.length} workspaces ·{' '}
          <button type="button" onClick={clearFilters} className="font-medium text-[var(--dash-red-text)] hover:underline">Clear filters</button>
        </p>
      )}
      {content}

      {/* ── Modals ──────────────────────────────────────────────────────── */}
      {showCreate && (
        <CreateWorkspaceModal onClose={() => setShowCreate(false)}
          onCreated={(ws) => { setWorkspaces((p) => [ws, ...p]); setShowCreate(false); }} />
      )}
      {editTarget && (
        <EditWorkspaceModal workspace={editTarget} onClose={() => setEditTarget(null)}
          onUpdated={(u) => { setWorkspaces((p) => p.map((w) => (w.id === u.id ? { ...w, ...u } : w))); setEditTarget(null); }} />
      )}
      {accessTarget && (
        <EditWorkspaceAccessModal workspace={accessTarget} onClose={() => setAccessTarget(null)}
          onUpdated={(u) => { setWorkspaces((p) => p.map((w) => (w.id === u.id ? { ...w, ...u } : w))); setAccessTarget(null); }} />
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div className="w-full max-w-md rounded-2xl p-6 shadow-xl" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--state-error-soft)' }}>
              <Trash2 className="h-5 w-5" style={{ color: 'var(--state-error)' }} />
            </div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Delete Workspace</h2>
            <p className="mt-1.5 text-sm" style={{ color: 'var(--text-muted)' }}>
              This will permanently delete <strong style={{ color: 'var(--text-primary)' }}>{deleteTarget.name}</strong> and all its task lists and tasks. Documents and issues linked to this workspace will be unlinked but not deleted.
            </p>
            <p className="mt-3 text-sm" style={{ color: 'var(--text-muted)' }}>
              Type <strong style={{ color: 'var(--text-primary)' }}>{deleteTarget.name}</strong> to confirm:
            </p>
            <input type="text" value={deleteConfirmName} onChange={(e) => setDeleteConfirmName(e.target.value)}
              placeholder={deleteTarget.name} autoFocus
              className="mt-2 w-full rounded-lg px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
              onFocus={(e) => (e.currentTarget.style.borderColor = 'var(--state-error)')}
              onBlur={(e) => (e.currentTarget.style.borderColor = 'var(--border-default)')} />
            {deleteError && <p className="mt-2 text-sm" style={{ color: 'var(--state-error)' }}>{deleteError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => { setDeleteTarget(null); setDeleteConfirmName(''); setDeleteError(''); }}
                className="rounded-lg px-4 py-2 text-sm"
                style={{ border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>Cancel</button>
              <button type="button" disabled={deleteConfirmName !== deleteTarget.name || deleteLoading}
                onClick={() => void handleDelete()}
                className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
                style={{ backgroundColor: 'var(--state-error)' }}>
                {deleteLoading ? <><Loader2 className="h-4 w-4 animate-spin" />Deleting…</> : <><Trash2 className="h-4 w-4" />Delete Workspace</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
