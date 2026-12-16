'use client';

/**
 * Workspace Overview redesign (Unit 69) — presentation components.
 *
 * Data sources (no new endpoints, no new business rules):
 *  - workspace.operationalStatus / operationalReasons / metrics  → GET /workspaces/:id
 *    (same status engine and file-granular expiry counts used everywhere else)
 *  - overview.documents / ncrCapa / members / memberPreview / myWork / recentActivity
 *    → GET /workspaces/:id/overview
 * Every action delegates to the page through `onAction`, which reuses the page's
 * existing workflows (openExpiryReview, task filters, tabs, assign-department modal).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight, ArrowRightLeft, Building2, CalendarClock, CalendarX2, Check, ChevronDown,
  ChevronRight, CircleCheck, ClipboardCheck, Clock, FileClock, FileSearch, FileText,
  Flag, Globe, History, Loader2, Lock, MessageSquare, RefreshCw, Search, ShieldCheck,
  SquareCheckBig, Trash2, TriangleAlert, Undo2, Upload, UserMinus, UserPlus, Users,
} from 'lucide-react';
import { apiGet } from '@/lib/api';
import { RingChart, type RingSegment } from '@/components/ring-chart';
import type { WorkspaceDetail, WorkspaceOverviewData, WorkspaceActivityEntry, WorkspaceSummary } from './types';
import { HealthBadge, WorkspaceIcon } from './workspace-listing';
import { workspaceHealth } from './workspace-visuals';

// ── Shared types ─────────────────────────────────────────────────────────────

export type OverviewTaskFilter = 'all' | 'mine' | 'overdue' | 'unassigned' | 'waiting_review' | 'returned' | 'pending_approval';

export type OverviewAction =
  | { kind: 'expiry'; status: 'expired' | 'expiring_soon' }
  | { kind: 'tasks'; filter: OverviewTaskFilter; allLists: boolean }
  | { kind: 'tab'; tab: 'documents' | 'ncr' | 'members' | 'activity' }
  | { kind: 'assign-dept' };

export interface OverviewPerms {
  canManageWs: boolean;
  canAssignTasks: boolean;
  canUploadDocument: boolean;
  canSeeMembers: boolean;
}

type Tone = 'red' | 'amber' | 'lavender' | 'blue' | 'gray' | 'green';
const TONE: Record<Tone, { bg: string; fg: string }> = {
  red:      { bg: 'var(--dash-red-soft)',     fg: 'var(--dash-red-text)' },
  amber:    { bg: 'var(--dash-amber-soft)',   fg: 'var(--dash-amber-text)' },
  lavender: { bg: 'var(--tone-lavender-bg)',  fg: 'var(--tone-lavender-fg)' },
  blue:     { bg: 'var(--tone-blue-bg)',      fg: 'var(--tone-blue-fg)' },
  gray:     { bg: 'var(--dash-icon-box)',     fg: 'var(--dash-icon)' },
  green:    { bg: 'var(--dash-green-soft)',   fg: 'var(--dash-green-text)' },
};

const CARD = 'flex min-w-0 flex-col rounded-[14px] border border-[var(--dash-border)] bg-[var(--dash-card)]';
const KUWAIT_TZ = 'Asia/Kuwait';

function plural(n: number, one: string, many?: string) {
  return `${n} ${n === 1 ? one : (many ?? `${one}s`)}`;
}

function IconBox({ icon: Icon, tone, size = 36 }: { icon: LucideIcon; tone: Tone; size?: number }) {
  const t = TONE[tone];
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-[9px]"
      style={{ width: size, height: size, backgroundColor: t.bg, color: t.fg }}>
      <Icon className="h-[19px] w-[19px]" strokeWidth={1.75} />
    </span>
  );
}

function ActionLink({ label, onClick, ariaLabel }: { label: string; onClick: () => void; ariaLabel?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={ariaLabel}
      className="group inline-flex shrink-0 items-center gap-[8px] rounded-[6px] text-[15px] font-medium text-[var(--dash-text)] outline-none transition-colors hover:text-[var(--dash-accent)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
      {label}
      <ArrowRight aria-hidden className="h-[17px] w-[17px] transition-transform group-hover:translate-x-[2px]" strokeWidth={1.75} />
    </button>
  );
}

// ── Header identity (rendered into the shared header's title slot) ────────────

const VISIBILITY: Record<string, { label: string; icon: LucideIcon; title: string }> = {
  PRIVATE:      { label: 'Private',      icon: Lock,      title: 'Only workspace members and elevated roles can open this workspace' },
  DEPARTMENT:   { label: 'Department',   icon: Building2, title: 'Visible to members of the assigned department' },
  ORGANIZATION: { label: 'Organization', icon: Globe,     title: 'Visible across the organization' },
};

export function WorkspaceHeaderIdentity({
  workspace, token, isElevatedAccess, myWsRole,
}: {
  workspace: WorkspaceDetail; token: string | null; isElevatedAccess: boolean; myWsRole: string | null;
}) {
  const vis = VISIBILITY[workspace.visibility] ?? { label: workspace.visibility, icon: Lock, title: workspace.visibility };
  const active = workspace.status === 'ACTIVE';
  const chip = 'inline-flex shrink-0 items-center gap-[7px] whitespace-nowrap text-[15px] font-medium';
  return (
    <div className="flex min-w-0 flex-1 items-center gap-[14px]">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-[12px]">
        <Link href="/workspaces"
          className="hidden shrink-0 rounded-[4px] text-[16px] text-[var(--dash-text-label)] outline-none hover:text-[var(--dash-text)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] @min-[360px]:inline">
          ISO Workspaces
        </Link>
        <ChevronRight aria-hidden className="hidden h-[17px] w-[17px] shrink-0 text-[var(--dash-text-secondary)] @min-[360px]:block" strokeWidth={1.75} />
        <WorkspaceSwitcher workspace={workspace} token={token} />
      </nav>
      <span aria-hidden className="hidden h-8 w-px shrink-0 bg-[var(--header-border)] @min-[500px]:block" />
      <div className="hidden min-w-0 items-center gap-[22px] @min-[500px]:flex">
        <span className={chip} style={{ color: active ? 'var(--dash-green-text)' : 'var(--dash-gray-text)' }}
          title={`Lifecycle status: ${active ? 'Active' : 'Archived'}`}>
          <span aria-hidden className="h-[8px] w-[8px] rounded-full" style={{ backgroundColor: active ? 'var(--live-dot)' : 'var(--dash-gray-dot)' }} />
          {active ? 'Active' : workspace.status === 'ARCHIVED' ? 'Archived' : workspace.status}
        </span>
        <span className={`${chip} text-[var(--dash-text-label)]`} title={vis.title}>
          <vis.icon aria-hidden className="h-[17px] w-[17px]" strokeWidth={1.75} />{vis.label}
        </span>
        {isElevatedAccess ? (
          <span className={`${chip} hidden h-[32px] rounded-[8px] px-[12px] @min-[690px]:inline-flex`}
            style={{ backgroundColor: 'var(--tone-lavender-bg)', color: 'var(--tone-lavender-fg)' }}
            title="Your system role grants elevated access to all workspaces without requiring explicit membership. Actions you take are still audited.">
            <ShieldCheck aria-hidden className="h-[17px] w-[17px]" strokeWidth={1.75} />Elevated access
          </span>
        ) : myWsRole ? (
          <span className={`${chip} hidden h-[32px] rounded-[8px] bg-[var(--dash-gray-soft)] px-[12px] text-[var(--dash-text-label)] @min-[690px]:inline-flex`}>
            {myWsRole === 'MEMBER' ? 'Member · Can collaborate' : myWsRole === 'VIEWER' ? 'Viewer · Read-only' : myWsRole === 'OWNER' ? 'Owner' : myWsRole === 'MANAGER' ? 'Manager' : myWsRole}
          </span>
        ) : null}
        {workspace.department && (
          <span className={`${chip} hidden text-[var(--dash-text-label)] @min-[860px]:inline-flex`} title="Assigned department">
            <Building2 aria-hidden className="h-[17px] w-[17px]" strokeWidth={1.75} />{workspace.department.name}
          </span>
        )}
      </div>
    </div>
  );
}

/** Workspace switcher — lists only what GET /workspaces returns for this user. */
function WorkspaceSwitcher({ workspace, token }: { workspace: WorkspaceDetail; token: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<WorkspaceSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && items === null && token) {
      setFailed(false);
      apiGet<WorkspaceSummary[]>('/workspaces', token)
        .then((data) => setItems([...data].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))))
        .catch(() => setFailed(true));
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? []).filter((w) => !q || w.name.toLowerCase().includes(q));
  }, [items, query]);

  return (
    <div ref={boxRef} className="relative min-w-0">
      <button ref={btnRef} type="button" onClick={toggle} aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${workspace.name} — switch workspace`} title={workspace.name}
        className="flex min-w-0 items-center gap-[12px] rounded-[10px] py-[2px] pr-[6px] outline-none transition-colors hover:bg-[var(--dash-table-head)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
        <WorkspaceIcon ws={workspace} size="card" />
        <span className="min-w-0 truncate text-[20px] font-bold tracking-[-0.02em] text-[var(--dash-text)] lg:max-w-[min(30vw,460px)] lg:text-[26px]">
          {workspace.name}
        </span>
        <ChevronDown aria-hidden className={`h-[18px] w-[18px] shrink-0 text-[var(--dash-text)] transition-transform ${open ? 'rotate-180' : ''}`} strokeWidth={2} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-[8px] w-[min(360px,calc(100vw-32px))] rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)] p-[6px] shadow-[0_12px_32px_rgba(16,24,40,0.14)]">
          {items && items.length > 8 && (
            <label className="mb-[6px] flex h-[38px] items-center gap-[8px] rounded-[8px] border border-[var(--dash-border)] px-[10px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)]">
              <Search aria-hidden className="h-[16px] w-[16px] text-[var(--dash-icon)]" />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search workspaces"
                aria-label="Search workspaces" className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-[var(--dash-text-secondary)]" />
            </label>
          )}
          {failed ? (
            <p className="px-[10px] py-[12px] text-[14px] text-[var(--dash-text-secondary)]">Workspaces could not be loaded.</p>
          ) : items === null ? (
            <p className="flex items-center gap-[8px] px-[10px] py-[12px] text-[14px] text-[var(--dash-text-secondary)]">
              <Loader2 className="h-[15px] w-[15px] animate-spin" />Loading workspaces…
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-[10px] py-[12px] text-[14px] text-[var(--dash-text-secondary)]">No matching workspaces.</p>
          ) : (
            <ul role="listbox" aria-label="Workspaces" className="max-h-[min(380px,60vh)] overflow-y-auto">
              {filtered.map((w) => {
                const current = w.id === workspace.id;
                return (
                  <li key={w.id} role="option" aria-selected={current}>
                    <button type="button"
                      onClick={() => { setOpen(false); if (!current) router.push(`/workspaces/${w.id}`); }}
                      className={`flex w-full items-center gap-[10px] rounded-[8px] px-[8px] py-[7px] text-left text-[14.5px] outline-none transition-colors hover:bg-[var(--dash-table-head)] focus-visible:bg-[var(--dash-table-head)] ${current ? 'font-semibold' : ''}`}>
                      <WorkspaceIcon ws={w} size="row" />
                      <span className="min-w-0 flex-1 truncate text-[var(--dash-text)]">{w.name}</span>
                      {current && <Check aria-hidden className="h-[16px] w-[16px] text-[var(--dash-accent)]" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ── Needs attention ──────────────────────────────────────────────────────────

interface AttentionRow {
  key: string; icon: LucideIcon; tone: Tone; text: string; badge?: string;
  action?: { label: string; act: OverviewAction };
}

/**
 * Builds the rows from the backend status engine's reasons (counts are the
 * engine's own — expiry counts are per file attachment). Order follows the
 * approved priority: expired files, overdue, expiring, unassigned, review,
 * approvals/returned/issues/documents, then setup requirements.
 */
export function attentionRows(workspace: WorkspaceDetail, overview: WorkspaceOverviewData | null, perms: OverviewPerms): AttentionRow[] {
  const reasons = workspace.operationalReasons ?? [];
  const by = (code: string) => reasons.find((r) => r.code === code);
  const n = (code: string) => by(code)?.count ?? 0;
  const rows: AttentionRow[] = [];
  const tasks = (filter: OverviewTaskFilter): OverviewAction => ({ kind: 'tasks', filter, allLists: true });

  if (by('EXPIRED_FILES')) rows.push({ key: 'EXPIRED_FILES', icon: CalendarX2, tone: 'red', text: plural(n('EXPIRED_FILES'), 'expired file'), action: { label: 'Review files', act: { kind: 'expiry', status: 'expired' } } });
  if (by('OVERDUE_HIGH_TASKS')) rows.push({ key: 'OVERDUE_HIGH_TASKS', icon: Clock, tone: 'red', text: `${plural(n('OVERDUE_HIGH_TASKS'), 'high-priority task')} overdue`, action: { label: 'Review tasks', act: tasks('overdue') } });
  if (by('OVERDUE_TASKS')) rows.push({ key: 'OVERDUE_TASKS', icon: Clock, tone: 'amber', text: plural(n('OVERDUE_TASKS'), 'overdue task'), action: { label: 'Review tasks', act: tasks('overdue') } });
  if (!perms.canManageWs && overview && overview.myWork.overdueTasks > 0) {
    rows.push({ key: 'MY_OVERDUE', icon: Clock, tone: 'red', text: `${plural(overview.myWork.overdueTasks, 'of your tasks is', 'of your tasks are')} overdue`, action: { label: 'View my tasks', act: { kind: 'tasks', filter: 'mine', allLists: true } } });
  }
  if (by('EXPIRING_FILES')) rows.push({ key: 'EXPIRING_FILES', icon: CalendarClock, tone: 'amber', text: `${plural(n('EXPIRING_FILES'), 'file')} expiring soon`, action: { label: 'Review files', act: { kind: 'expiry', status: 'expiring_soon' } } });
  if (by('UNASSIGNED_TASKS')) rows.push({ key: 'UNASSIGNED_TASKS', icon: UserPlus, tone: 'amber', text: plural(n('UNASSIGNED_TASKS'), 'unassigned task'), action: { label: perms.canAssignTasks ? 'Assign owners' : 'View tasks', act: tasks('unassigned') } });
  if (by('WAITING_REVIEW')) rows.push({ key: 'WAITING_REVIEW', icon: ClipboardCheck, tone: 'lavender', text: `${plural(n('WAITING_REVIEW'), 'task')} awaiting review`, action: { label: n('WAITING_REVIEW') === 1 ? 'Review task' : 'Review tasks', act: tasks('waiting_review') } });
  if (perms.canManageWs && (workspace.metrics?.pendingApprovalTasks ?? 0) > 0) {
    const p = workspace.metrics.pendingApprovalTasks;
    rows.push({ key: 'PENDING_APPROVAL', icon: FileClock, tone: 'lavender', text: `${plural(p, 'task')} pending approval`, action: { label: 'Review approvals', act: tasks('pending_approval') } });
  }
  if (by('RETURNED_TASKS')) rows.push({ key: 'RETURNED_TASKS', icon: Undo2, tone: 'amber', text: `${plural(n('RETURNED_TASKS'), 'returned task')} ${n('RETURNED_TASKS') === 1 ? 'needs' : 'need'} correction`, action: { label: 'Review tasks', act: tasks('returned') } });
  if (by('OVERDUE_ISSUES')) rows.push({ key: 'OVERDUE_ISSUES', icon: TriangleAlert, tone: 'red', text: plural(n('OVERDUE_ISSUES'), 'overdue issue'), action: { label: 'View issues', act: { kind: 'tab', tab: 'ncr' } } });
  if (by('ISSUES_WAITING_VERIFICATION')) rows.push({ key: 'ISSUES_WAITING_VERIFICATION', icon: ShieldCheck, tone: 'lavender', text: `${plural(n('ISSUES_WAITING_VERIFICATION'), 'issue')} awaiting verification`, action: { label: 'View issues', act: { kind: 'tab', tab: 'ncr' } } });
  if (by('OPEN_ISSUES')) rows.push({ key: 'OPEN_ISSUES', icon: Flag, tone: 'amber', text: `${plural(n('OPEN_ISSUES'), 'open issue')} need follow-up`, action: { label: 'View issues', act: { kind: 'tab', tab: 'ncr' } } });
  if (by('DOCS_UNDER_REVIEW')) rows.push({ key: 'DOCS_UNDER_REVIEW', icon: FileSearch, tone: 'blue', text: `${plural(n('DOCS_UNDER_REVIEW'), 'document')} under review`, action: { label: 'Review documents', act: { kind: 'tab', tab: 'documents' } } });
  if (!perms.canManageWs && overview && overview.myWork.openTasks > 0) {
    rows.push({ key: 'MY_OPEN', icon: SquareCheckBig, tone: 'blue', text: `${plural(overview.myWork.openTasks, 'open task')} assigned to you`, action: { label: 'View my tasks', act: { kind: 'tasks', filter: 'mine', allLists: true } } });
  }
  // Setup requirements last (shown with a badge), actions only where the old panel allowed them.
  if (by('DEPARTMENT_NOT_ASSIGNED')) rows.push({ key: 'DEPARTMENT_NOT_ASSIGNED', icon: Building2, tone: 'gray', text: 'No department assigned', badge: 'Setup required', action: perms.canManageWs ? { label: 'Assign department', act: { kind: 'assign-dept' } } : undefined });
  if (by('DEPARTMENT_INACTIVE')) rows.push({ key: 'DEPARTMENT_INACTIVE', icon: Building2, tone: 'gray', text: 'Assigned department is inactive', badge: 'Setup required', action: perms.canManageWs ? { label: 'Change department', act: { kind: 'assign-dept' } } : undefined });
  if (by('NO_OPERATIONAL_MEMBERS')) rows.push({ key: 'NO_OPERATIONAL_MEMBERS', icon: Users, tone: 'gray', text: 'No operational members assigned', badge: 'Setup required', action: perms.canSeeMembers ? { label: perms.canManageWs ? 'Add members' : 'View members', act: { kind: 'tab', tab: 'members' } } : undefined });

  // Any future engine reason not mapped above is still shown (never silently dropped).
  const known = new Set(rows.map((r) => r.key).concat(['TASKS_IN_PROGRESS']));
  for (const r of reasons) {
    if (!known.has(r.code)) rows.push({ key: r.code, icon: TriangleAlert, tone: r.severity === 'ERROR' ? 'red' : r.severity === 'WARNING' ? 'amber' : 'gray', text: r.label });
  }
  return rows;
}

export function NeedsAttentionPanel({
  workspace, overview, perms, onAction,
}: {
  workspace: WorkspaceDetail; overview: WorkspaceOverviewData | null; perms: OverviewPerms; onAction: (a: OverviewAction) => void;
}) {
  const rows = attentionRows(workspace, overview, perms);
  const health = workspaceHealth(workspace);
  const archived = workspace.operationalStatus === 'INACTIVE';
  return (
    <section aria-labelledby="ov-attention" className={`${CARD} @container`}>
      <div className="flex min-h-[62px] items-center justify-between gap-3 border-b border-[var(--dash-row-border)] px-[24px] py-[10px]">
        <h2 id="ov-attention" className="text-[20px] font-semibold tracking-[-0.01em] text-[var(--dash-text)]">Needs attention</h2>
        {/* Setup-required items carry their own row badge; Critical / Needs attention get a header badge. */}
        {(workspace.operationalStatus === 'CRITICAL' || workspace.operationalStatus === 'NEEDS_ATTENTION') && <HealthBadge health={{ ...health, reasons: [] }} />}
      </div>
      {archived ? (
        <div className="mx-[24px] flex min-h-[66px] items-center gap-[16px]">
          <IconBox icon={History} tone="gray" />
          <p className="text-[16px] font-medium text-[var(--dash-text)]">This workspace is archived. Reactivate it to resume work.</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="mx-[24px] flex min-h-[86px] items-center gap-[16px]">
          <IconBox icon={CircleCheck} tone="green" />
          <div>
            <p className="text-[16px] font-semibold text-[var(--dash-text)]">Everything is up to date</p>
            <p className="text-[14px] text-[var(--dash-text-secondary)]">No items currently require attention in this workspace.</p>
          </div>
        </div>
      ) : (
        <ul className="pb-[2px]">
          {rows.map((r) => (
            <li key={r.key} className="mx-[24px] flex min-h-[66px] flex-wrap items-center gap-x-[16px] gap-y-[6px] @max-[480px]:mx-[16px] border-t border-[var(--dash-row-border)] py-[8px] first:border-t-0">
              <IconBox icon={r.icon} tone={r.tone} />
              <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[14px] gap-y-[4px] text-[16px] font-medium text-[var(--dash-text)]">
                <span className="min-w-0">{r.text}</span>
                {r.badge && (
                  <span className="inline-flex h-[28px] items-center whitespace-nowrap rounded-[7px] px-[10px] text-[14px] font-medium"
                    style={{ backgroundColor: 'var(--ws-attn-badge)', color: 'var(--ws-attn-text)' }}>{r.badge}</span>
                )}
              </p>
              {r.action && (
                <span className="shrink-0 @max-[480px]:w-full @max-[480px]:pl-[52px]">
                  <ActionLink label={r.action.label} ariaLabel={`${r.action.label}: ${r.text}`} onClick={() => onAction(r.action!.act)} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Task summary ─────────────────────────────────────────────────────────────

/**
 * Total = metrics.totalTasks (= openTasks + completedTasks: approved, non-reference,
 * top-level tasks; CANCELLED excluded) — the backend's existing definition.
 * Segments are mutually exclusive slices of that total, so they always sum to it.
 */
export function taskSegments(m: WorkspaceDetail['metrics']): RingSegment[] {
  const toDo = Math.max(0, m.openTasks - m.inProgressTasks - m.waitingReviewTasks - m.returnedTasks);
  const segs: RingSegment[] = [
    { key: 'TODO',           label: 'To do',           value: toDo,                 color: 'var(--chart-todo)' },
    { key: 'IN_PROGRESS',    label: 'In progress',     value: m.inProgressTasks,    color: 'var(--chart-progress)' },
    { key: 'WAITING_REVIEW', label: 'Awaiting review', value: m.waitingReviewTasks, color: 'var(--chart-review)' },
  ];
  if (m.returnedTasks > 0) segs.push({ key: 'RETURNED', label: 'Returned', value: m.returnedTasks, color: 'var(--chart-rejected)' });
  segs.push({ key: 'COMPLETED', label: 'Completed', value: m.completedTasks, color: 'var(--chart-completed)' });
  return segs;
}

export function TaskSummaryPanel({
  workspace, perms, onAction,
}: {
  workspace: WorkspaceDetail; perms: OverviewPerms; onAction: (a: OverviewAction) => void;
}) {
  const m = workspace.metrics;
  const segments = m ? taskSegments(m) : [];
  const total = segments.reduce((s, x) => s + x.value, 0);
  return (
    <section aria-labelledby="ov-tasks" className={CARD}>
      <div className="flex min-h-[62px] items-center justify-between gap-3 border-b border-[var(--dash-row-border)] px-[24px] py-[10px]">
        <h2 id="ov-tasks" className="text-[20px] font-semibold tracking-[-0.01em] text-[var(--dash-text)]">Task summary</h2>
        <ActionLink label="View tasks" onClick={() => onAction({ kind: 'tasks', filter: perms.canManageWs ? 'all' : 'mine', allLists: true })} />
      </div>
      {!m ? (
        <p className="px-[24px] py-[28px] text-[15px] text-[var(--dash-text-secondary)]">Task data is unavailable.</p>
      ) : (
        <>
          <div className="flex flex-1 flex-wrap items-center justify-center gap-x-[28px] gap-y-[20px] px-[20px] py-[22px] @min-[1300px]:justify-start @min-[1300px]:gap-x-[44px] @min-[1300px]:pl-[34px]">
            <RingChart segments={segments} total={total} size={168} stroke={18} centerSize="lg"
              centerLabel={total === 1 ? 'Total task' : 'Total tasks'} ariaLabelPrefix="Workspace tasks by status"
              centerTitle="Approved, non-reference tasks in this workspace (cancelled tasks are not counted)" />
            <div className="min-w-[150px] flex-1">
              <ul>
                {segments.map((s) => (
                  <li key={s.key} className="flex h-[39px] items-center gap-[12px] text-[16px]">
                    <span aria-hidden className="h-[10px] w-[10px] shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                    <span className="flex-1 text-[var(--dash-text)]">{s.label}</span>
                    <span className="font-semibold tabular-nums text-[var(--dash-text)]">{s.value}</span>
                  </li>
                ))}
              </ul>
              {m.pendingApprovalTasks > 0 && (
                <p className="mt-[6px] text-[13px] text-[var(--dash-text-secondary)]">
                  {plural(m.pendingApprovalTasks, 'task')} pending approval {m.pendingApprovalTasks === 1 ? 'is' : 'are'} not counted until approved.
                </p>
              )}
            </div>
          </div>
          <div className="mx-[24px] flex min-h-[58px] flex-wrap items-center justify-between gap-x-4 border-t border-[var(--dash-row-border)] py-[8px] text-[16px] text-[var(--dash-text)]">
            <span className="inline-flex items-center gap-[12px]">
              <SquareCheckBig aria-hidden className="h-[19px] w-[19px] text-[var(--dash-icon)]" strokeWidth={1.75} />
              {plural(m.openTasks, 'open task')}
            </span>
            <span className="inline-flex items-center gap-[12px]" style={{ color: m.overdueTasks > 0 ? 'var(--dash-red-text)' : undefined }}>
              <Clock aria-hidden className="h-[19px] w-[19px]" style={{ color: m.overdueTasks > 0 ? 'var(--dash-red-text)' : 'var(--dash-icon)' }} strokeWidth={1.75} />
              {plural(m.overdueTasks, 'overdue task')}
            </span>
          </div>
        </>
      )}
    </section>
  );
}

// ── Recent activity ──────────────────────────────────────────────────────────

const ENTITY_NOUN: Record<string, string> = {
  PROJECT: 'workspace', TASK: 'task', PAGE: 'page', DOCUMENT: 'document',
  NCR_CAPA: 'issue', FILE_ATTACHMENT: 'file', TASK_LIST: 'task list',
};
const VERB: Record<string, string> = {
  CREATE: 'created', CREATED: 'created', UPDATE: 'updated', UPDATED: 'updated',
  DELETE: 'deleted', DELETED: 'deleted', APPROVE: 'approved', APPROVED: 'approved',
  REJECT: 'rejected', REJECTED: 'rejected', SUBMITTED: 'submitted', VERIFIED: 'verified',
  CLOSED: 'closed', UPLOADED: 'uploaded', DOWNLOADED: 'downloaded', ARCHIVED: 'archived',
  STATUS_CHANGED: 'changed the status of',
};

function activityIcon(e: WorkspaceActivityEntry): LucideIcon {
  if (e.action === 'STATUS_CHANGED') return ArrowRightLeft;
  if (e.action === 'MEMBER_ADDED') return UserPlus;
  if (e.action === 'MEMBER_REMOVED') return UserMinus;
  if (e.action.startsWith('MEMBER_')) return Users;
  if (e.action === 'UPLOADED') return Upload;
  if (e.action === 'APPROVED' || e.action === 'VERIFIED' || e.action === 'CLOSED') return CircleCheck;
  if (e.action === 'REJECTED') return Undo2;
  if (e.action.includes('DELETED')) return Trash2;
  if (e.entityType === 'TASK') return SquareCheckBig;
  if (e.entityType === 'DOCUMENT') return FileText;
  if (e.entityType === 'NCR_CAPA') return TriangleAlert;
  if (e.entityType === 'FILE_ATTACHMENT') return FileText;
  if (e.entityType === 'COMMENT') return MessageSquare;
  return History;
}

function describe(e: WorkspaceActivityEntry): { verb: string; title: string | null } {
  const title = e.entityTitle ? e.entityTitle.replace(/\[SAMPLE\]\s*/g, '') : null;
  const noun = ENTITY_NOUN[e.entityType] ?? e.entityType.toLowerCase().replace(/_/g, ' ');
  if (e.action === 'MEMBER_ADDED')   return { verb: 'added a member to the workspace', title: null };
  if (e.action === 'MEMBER_REMOVED') return { verb: 'removed a member from the workspace', title: null };
  if (e.action === 'MEMBER_UPDATED') return { verb: 'changed a member role', title: null };
  if (e.action === 'STATUS_CHANGED') return { verb: title ? 'changed the status of' : `changed the status of a ${noun}`, title };
  const verb = VERB[e.action] ?? e.action.toLowerCase().replace(/_/g, ' ');
  return { verb: title ? `${verb} ${noun}` : `${verb} a ${noun}`, title };
}

const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: KUWAIT_TZ, day: 'numeric', month: 'short' });
const fullFmt = new Intl.DateTimeFormat('en-GB', { timeZone: KUWAIT_TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function RecentActivityPanel({
  entries, onViewAll,
}: {
  entries: WorkspaceActivityEntry[]; onViewAll: () => void;
}) {
  const list = entries.slice(0, 5);
  return (
    <section aria-labelledby="ov-activity" className={CARD}>
      <div className="flex min-h-[62px] items-center justify-between gap-3 border-b border-[var(--dash-row-border)] px-[24px] py-[10px]">
        <h2 id="ov-activity" className="text-[20px] font-semibold tracking-[-0.01em] text-[var(--dash-text)]">Recent activity</h2>
        <ActionLink label="View all" ariaLabel="View all activity" onClick={onViewAll} />
      </div>
      {list.length === 0 ? (
        <p className="px-[24px] py-[26px] text-[15px] text-[var(--dash-text-secondary)]">No recent activity.</p>
      ) : (
        <ol>
          {list.map((e, i) => {
            const Icon = activityIcon(e);
            const d = describe(e);
            const when = new Date(e.createdAt);
            return (
              <li key={e.id} className="relative flex min-h-[56px] items-center gap-[14px] px-[24px] py-[6px]">
                {i < list.length - 1 && (
                  <span aria-hidden className="absolute bottom-[calc(-50%+17px)] left-[38.5px] top-[calc(50%+17px)] w-[1.5px] bg-[var(--chart-todo)]" />
                )}
                <span aria-hidden className="relative flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
                  <Icon className="h-[16px] w-[16px]" strokeWidth={1.75} />
                </span>
                <p className="min-w-0 flex-1 truncate text-[15px] text-[var(--dash-text)]" title={`${e.actor?.fullName ?? 'System'} ${d.verb}${d.title ? ` ${d.title}` : ''}`}>
                  <span className="font-semibold">{e.actor?.fullName ?? 'System'}</span>{' '}
                  <span className="text-[var(--dash-text-secondary)]">{d.verb}</span>
                  {d.title && <>{' '}<span className="font-semibold">{d.title}</span></>}
                </p>
                <time dateTime={e.createdAt} title={fullFmt.format(when)} className="shrink-0 text-[15px] tabular-nums text-[var(--dash-text-secondary)]">
                  {dayFmt.format(when)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// ── Workspace details ────────────────────────────────────────────────────────

function DetailRow({ icon, tone, title, sub, subTitle, action }: {
  icon: LucideIcon; tone: Tone; title: string; sub: ReactNode; subTitle?: string;
  action?: { label: string; onClick: () => void; aria: string };
}) {
  return (
    <li className="mx-[24px] flex min-h-[92px] items-center gap-[16px] border-t border-[var(--dash-row-border)] py-[10px] first:border-t-0">
      <IconBox icon={icon} tone={tone} size={38} />
      <div className="min-w-0 flex-1">
        <p className="text-[17px] font-semibold text-[var(--dash-text)]">{title}</p>
        <p className="mt-[2px] truncate text-[15px] text-[var(--dash-text-secondary)]" title={subTitle}>{sub}</p>
      </div>
      {action && <ActionLink label={action.label} ariaLabel={action.aria} onClick={action.onClick} />}
    </li>
  );
}

export function WorkspaceDetailsPanel({
  workspace, overview, perms, onAction,
}: {
  workspace: WorkspaceDetail; overview: WorkspaceOverviewData; perms: OverviewPerms; onAction: (a: OverviewAction) => void;
}) {
  const docs = overview.documents;
  const docParts: string[] = [];
  if (docs.total > 0) {
    docParts.push(plural(docs.total, 'controlled document'));
    if (docs.approved > 0) docParts.push(`${docs.approved} approved`);
    if (docs.underReview > 0) docParts.push(`${docs.underReview} under review`);
    if (docs.rejected > 0) docParts.push(`${docs.rejected} need attention`);
  }
  const docSub = docs.total === 0 ? 'No documents uploaded' : docParts.join(' · ');
  const docAction = docs.total === 0 && perms.canUploadDocument
    ? { label: 'Upload', aria: 'Upload a controlled document', onClick: () => onAction({ kind: 'tab', tab: 'documents' }) }
    : { label: 'View documents', aria: 'View controlled documents', onClick: () => onAction({ kind: 'tab', tab: 'documents' }) };

  const ncr = overview.ncrCapa;
  const issueSub = ncr.open === 0 && ncr.closed === 0
    ? 'No issues reported'
    : ncr.open === 0
      ? `No open issues · ${ncr.closed} closed`
      : `${plural(ncr.open, 'open issue')}${ncr.overdue > 0 ? ` · ${ncr.overdue} overdue` : ''}`;

  const total = overview.members;
  const operational = workspace.metrics?.operationalMembers ?? null;
  const viewOnly = operational !== null ? Math.max(0, total - operational) : 0;
  const names = overview.memberPreview.map((p) => p.user.fullName);
  const preview = names.slice(0, 2).join(', ') + (total > 2 ? ` +${total - 2}` : '');
  const teamSub = total === 0 ? 'No members added' : (
    <>
      {plural(total, 'member')}
      {operational !== null && viewOnly > 0 && ` · ${operational} operational, ${viewOnly} view-only`}
      {preview && <><span aria-hidden className="mx-[8px]">•</span><span className="text-[var(--dash-text)]">{preview}</span></>}
    </>
  );
  const teamTitle = total === 0 ? undefined : names.join(', ');

  return (
    <section aria-labelledby="ov-details" className={CARD}>
      <CardHeaderWithId id="ov-details" title="Workspace details" />
      <ul className="pb-[2px]">
        <DetailRow icon={FileText} tone="blue" title="Controlled documents" sub={docSub} action={docAction} />
        <DetailRow icon={Flag} tone="gray" title="Issues & actions" sub={issueSub}
          action={{ label: 'View issues', aria: 'View issues and actions', onClick: () => onAction({ kind: 'tab', tab: 'ncr' }) }} />
        <DetailRow icon={Users} tone="lavender" title="Team" sub={teamSub} subTitle={teamTitle}
          action={perms.canSeeMembers ? { label: perms.canManageWs ? 'Manage' : 'View members', aria: perms.canManageWs ? 'Manage members' : 'View members', onClick: () => onAction({ kind: 'tab', tab: 'members' }) } : undefined} />
      </ul>
    </section>
  );
}

function CardHeaderWithId({ id, title }: { id: string; title: string }) {
  return (
    <div className="flex min-h-[62px] items-center border-b border-[var(--dash-row-border)] px-[24px] py-[10px]">
      <h2 id={id} className="text-[20px] font-semibold tracking-[-0.01em] text-[var(--dash-text)]">{title}</h2>
    </div>
  );
}

// ── Loading / error ──────────────────────────────────────────────────────────

export function OverviewSkeleton() {
  const block = (rows: number, key: string) => (
    <div key={key} className={`${CARD} min-h-[300px]`} aria-hidden>
      <div className="flex min-h-[62px] items-center border-b border-[var(--dash-row-border)] px-[24px]">
        <span className="h-[16px] w-[150px] animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="mx-[24px] flex min-h-[60px] items-center gap-[16px]">
          <span className="h-[36px] w-[36px] animate-pulse rounded-[9px] bg-[var(--dash-gray-soft)]" />
          <span className="h-[12px] w-[45%] animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" />
        </div>
      ))}
    </div>
  );
  return <>{block(4, 'a')}{block(4, 'b')}{block(5, 'c')}{block(3, 'd')}</>;
}

export function OverviewError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={`${CARD} items-center justify-center gap-[10px] px-6 py-14 text-center @min-[900px]:col-span-2`}>
      <IconBox icon={TriangleAlert} tone="amber" size={44} />
      <p className="text-[16px] font-semibold text-[var(--dash-text)]">The overview could not be loaded</p>
      <p className="text-[14px] text-[var(--dash-text-secondary)]">Check your connection and try again.</p>
      <button type="button" onClick={onRetry}
        className="mt-[4px] inline-flex h-[38px] items-center gap-[8px] rounded-[9px] border border-[var(--dash-border)] px-[14px] text-[14px] font-medium text-[var(--dash-text)] hover:border-[var(--border-strong)]">
        <RefreshCw className="h-[15px] w-[15px]" />Retry
      </button>
    </div>
  );
}
