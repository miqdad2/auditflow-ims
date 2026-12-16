'use client';

/**
 * Super Admin dashboard (Unit 67) — presentation only.
 *
 * All values come from the existing endpoints already loaded by the dashboard
 * page: GET /dashboard/overview, plus the Requires Attention file counts (GET /reports/file-expiry,
 * see requires-attention.tsx). No metric is recomputed with a new business rule here:
 *  - "Open tasks" = taskSummary.total − COMPLETED (same as the previous KPI); the
 *    chart segments are the non-completed taskSummary.byStatus buckets, so the
 *    ring always sums to the KPI.
 *  - "Expired files" / "expiring" are file-granular (one per attachment) from the same source
 *    as Requires Attention and the workspace expiry review, so all three agree.
 *  - Workspace rows are workspaceStatusRows exactly as computed per workspace.
 */

import { RingChart, type RingSegment } from '@/components/ring-chart';
import { useEffect, useMemo, useRef, useState, type ElementType } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  FolderOpen, SquareCheckBig, Clock, ClockAlert, TriangleAlert, CalendarX,
  ClipboardCheck, ChevronRight, ArrowRight,
  RefreshCw, User, ChevronDown, Stamp,
} from 'lucide-react';
import { workspaceVisual } from '@/features/workspaces/workspace-visuals';
import { DashboardActivityPanel } from '@/features/dashboard/dashboard-activity-panel';
import { HeaderSlot } from '@/components/header-slot';
import type { DashboardOverview, WorkspaceStatusRow } from '@/features/dashboard/types';
import { RequiresAttention, fileTotals, type AttentionFiles } from '@/features/dashboard/requires-attention';

// ─── Shared helpers ───────────────────────────────────────────────────────────

const KUWAIT_TZ = 'Asia/Kuwait';

/** "23 Jun 2026" in Kuwait time (explicit parts: en-GB renders September as "Sept"). */
function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: KUWAIT_TZ, day: '2-digit', month: 'short', year: 'numeric' })
      .formatToParts(new Date(iso));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return `${get('day')} ${get('month')} ${get('year')}`;
  } catch { return '—'; }
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('en-US', { timeZone: KUWAIT_TZ, hour: '2-digit', minute: '2-digit', hour12: true });
  } catch { return ''; }
}

function timeAgo(d: Date, now: number): string {
  const mins = Math.floor((now - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function sentenceCase(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;
}


type Tone = 'red' | 'amber' | 'gray' | 'green';

const TONE: Record<Tone, { text: string; soft: string; dot: string }> = {
  red:   { text: 'var(--dash-red-text)',   soft: 'var(--dash-red-soft)',   dot: 'var(--dash-red-dot)' },
  amber: { text: 'var(--dash-amber-text)', soft: 'var(--dash-amber-soft)', dot: 'var(--dash-amber-dot)' },
  gray:  { text: 'var(--dash-gray-text)',  soft: 'var(--dash-gray-soft)',  dot: 'var(--dash-gray-dot)' },
  green: { text: 'var(--dash-green-text)', soft: 'var(--dash-green-soft)', dot: 'var(--live-dot)' },
};

function StatusBadge({ label, tone }: { label: string; tone: Tone }) {
  const t = TONE[tone];
  return (
    <span
      className="inline-flex h-[26px] items-center gap-[7px] whitespace-nowrap rounded-full px-[11px] text-[13px] font-medium"
      style={{ color: t.text, backgroundColor: t.soft }}
    >
      <span aria-hidden="true" className="h-[6px] w-[6px] shrink-0 rounded-full" style={{ backgroundColor: t.dot }} />
      {label}
    </span>
  );
}

const CARD = 'rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)]';

// ─── KPI card ─────────────────────────────────────────────────────────────────

function KpiCard({ label, value, sub, icon: Icon, tone, href }: {
  label: string; value: number | string; sub?: string; icon: ElementType; tone?: Tone; href: string;
}) {
  const numColor = tone === 'red' ? 'var(--dash-red-text)' : tone === 'amber' ? 'var(--dash-amber-text)' : 'var(--dash-text)';
  const boxBg    = tone ? TONE[tone].soft : 'var(--dash-icon-box)';
  const boxFg    = tone === 'red' ? 'var(--dash-accent)' : tone === 'amber' ? 'var(--dash-amber-text)' : 'var(--dash-icon)';
  return (
    <Link
      href={href}
      className={`${CARD} group flex min-h-[108px] flex-col justify-between px-[18px] pb-[16px] pt-[16px] @max-[1240px]:px-[14px] outline-none transition-colors hover:border-[var(--border-strong)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]`}
    >
      <span className="truncate text-[15px] font-medium text-[var(--dash-text-label)] @max-[1240px]:text-[14px]">{label}</span>
      <span className="mt-2 flex items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-[10px] gap-y-[2px]">
          <span className="text-[40px] font-[650] leading-none tracking-[-0.02em] @max-[1240px]:text-[34px]" style={{ color: numColor }}>{value}</span>
          {sub && <span className="whitespace-nowrap text-[13.5px] text-[var(--dash-text-secondary)] @max-[1240px]:text-[12.5px]">{sub}</span>}
        </span>
        <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[9px] @max-[1240px]:h-[34px] @max-[1240px]:w-[34px]" style={{ backgroundColor: boxBg, color: boxFg }}>
          <Icon className="h-[19px] w-[19px]" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}

const TASK_STATUS_LABEL: Record<string, string> = {
  TODO: 'To do', IN_PROGRESS: 'In progress', WAITING_REVIEW: 'Awaiting review',
  REJECTED: 'Rejected', CANCELLED: 'Cancelled', COMPLETED: 'Completed',
};

function humanize(s: string): string {
  return TASK_STATUS_LABEL[s] ?? s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

// ─── Task status chart ────────────────────────────────────────────────────────

const STATUS_ORDER = ['TODO', 'IN_PROGRESS', 'WAITING_REVIEW', 'REJECTED', 'CANCELLED'];
const ALWAYS_SHOWN = new Set(['TODO', 'IN_PROGRESS', 'WAITING_REVIEW']);
const STATUS_COLOR: Record<string, string> = {
  TODO: 'var(--chart-todo)',
  IN_PROGRESS: 'var(--chart-progress)',
  WAITING_REVIEW: 'var(--chart-review)',
  REJECTED: 'var(--chart-rejected)',
  CANCELLED: 'var(--chart-cancelled)',
};

type Segment = RingSegment;

/** Open = every status except COMPLETED (identical to the KPI's total − completed). */
function openTaskSegments(byStatus: Record<string, number>): Segment[] {
  const keys = Object.keys(byStatus).filter((k) => k !== 'COMPLETED');
  const ordered = [
    ...STATUS_ORDER.filter((k) => ALWAYS_SHOWN.has(k) || (byStatus[k] ?? 0) > 0),
    ...keys.filter((k) => !STATUS_ORDER.includes(k) && (byStatus[k] ?? 0) > 0).sort(),
  ];
  return ordered.map((k) => ({
    key: k,
    label: humanize(k),
    value: byStatus[k] ?? 0,
    color: STATUS_COLOR[k] ?? 'var(--dash-gray-dot)',
  }));
}

function Donut({ segments, total, compact = false }: { segments: Segment[]; total: number; compact?: boolean }) {
  return <RingChart segments={segments} total={total} size={compact ? 136 : 164} stroke={compact ? 13 : 15} centerLabel="Open tasks" ariaLabelPrefix="Open tasks by status" />;
}

// ─── Workspace health ─────────────────────────────────────────────────────────

const WS_STATUS_TONE: Record<WorkspaceStatusRow['operationalStatus'], Tone> = {
  CRITICAL: 'red',
  NEEDS_ATTENTION: 'amber',
  SETUP_REQUIRED: 'amber',
  IN_PROGRESS: 'gray',
  HEALTHY: 'green',
  INACTIVE: 'gray',
};
// Existing operationalStatus severity, most urgent first (presentation ordering only).
const WS_STATUS_RANK: Record<WorkspaceStatusRow['operationalStatus'], number> = {
  CRITICAL: 0, NEEDS_ATTENTION: 1, SETUP_REQUIRED: 2, IN_PROGRESS: 3, HEALTHY: 4, INACTIVE: 5,
};

function usePreviewRowCount(): number {
  const [n, setN] = useState(4);
  useEffect(() => {
    const calc = () => setN(window.innerHeight >= 1000 ? 5 : window.innerHeight >= 820 ? 4 : 3);
    calc();
    window.addEventListener('resize', calc);
    return () => window.removeEventListener('resize', calc);
  }, []);
  return n;
}

// ─── Component ────────────────────────────────────────────────────────────────

export interface SuperAdminDashboardProps {
  data: DashboardOverview;
  /** File-granular expiry counts for Requires Attention and the Expired files KPI. */
  files: AttentionFiles;
  /** project.update — offers "Add members" / "Assign department" in Requires Attention. */
  canManage: boolean;
  loading: boolean;
  connected: boolean;
  lastRefresh: Date | null;
  onRefresh: () => void;
  /**
   * 'super-user' = Super User dashboard reference (workspace scope selector, Live label,
   * "Needs attention", 2×2 My work, activity/notifications panel). Default renders the
   * Super Admin dashboard exactly as before.
   */
  variant?: 'super-admin' | 'super-user';
  /** Super User scope: '' = all authorised workspaces, else a workspace id. */
  scope?: string;
  scopeOptions?: Array<{ id: string; name: string }>;
  onScopeChange?: (id: string) => void;
}

export function SuperAdminDashboard({
  data, files, canManage, loading, connected, lastRefresh, onRefresh,
  variant = 'super-admin', scope = '', scopeOptions = [], onScopeChange,
}: SuperAdminDashboardProps) {
  const su = variant === 'super-user';
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const actionCardRef = useRef<HTMLDivElement>(null);
  const wsPreviewCount = usePreviewRowCount();

  // Re-render the "Updated … ago" label periodically.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const {
    taskSummary, ncrCapaSummary, overdueSummary, taskFileSummary,
    myWorkspacesCount, workspaceStatusRows = [],
  } = data;

  // ── KPIs (same sources as the previous dashboard) ──
  const segments = useMemo(() => openTaskSegments(taskSummary.byStatus ?? {}), [taskSummary.byStatus]);
  const openTasks = segments.reduce((s, x) => s + x.value, 0); // === total − completed
  const awaiting = taskSummary.waitingReview ?? 0;
  const overdue = overdueSummary.overdueTasks;
  const openIssues = ncrCapaSummary.open + ncrCapaSummary.inProgress + ncrCapaSummary.overdue;
  // File-granular counts (same source as Requires Attention / the workspace expiry review).
  // Falls back to the overview's taskFileSummary only if that request failed.
  const ft = fileTotals(files, workspaceStatusRows);
  const expired = ft ? ft.expired : files.error ? (taskFileSummary?.expired ?? 0) : null;
  const expiring = ft ? ft.expiring : files.error ? (taskFileSummary?.expiringSoon ?? 0) : null;

  // ── My work (myAssignments is capped by the API, so show "8+" at the cap) ──
  // My work — personal and independent of the workspace scope (server: data.myWork).
  // Review / approval counts = tasks this user is PERMITTED to act on under the workflow's own
  // rules; the work is shared with other eligible reviewers / approvers, hence "available".
  // Each link opens the Tasks view that lists exactly those tasks.
  const mw = data.myWork;
  const fmt = (v: number | undefined) => (v === undefined ? '—' : String(v));
  const assignedLabel = fmt(mw?.assignedOpen);
  const myReviewable = mw?.reviewable ?? 0;
  const myApprovable = mw?.approvable ?? 0;
  const myOverdue = mw?.overdue ?? 0;
  const SHARED_TIP = 'Shared with other users who are permitted to do the same; not assigned to you alone.';

  // ── Workspace health preview ──
  const wsSorted = useMemo(() => [...workspaceStatusRows].sort((a, b) => {
    const r = WS_STATUS_RANK[a.operationalStatus] - WS_STATUS_RANK[b.operationalStatus];
    if (r !== 0) return r;
    const urgency = (w: WorkspaceStatusRow) => w.expiredFiles + w.overdueTasks + w.overdueIssues;
    const u = urgency(b) - urgency(a);
    if (u !== 0) return u;
    return a.name.localeCompare(b.name);
  }), [workspaceStatusRows]);
  const wsShown = wsSorted.slice(0, wsPreviewCount);
  const wsTotal = workspaceStatusRows.length;
  const wsViewAllLabel = su ? 'All workspaces' : wsTotal === 2 ? 'View both workspaces' : `View all ${wsTotal} workspaces`;
  // Super User scope: workspace-specific destinations when one workspace is selected.
  const wsHref = (kind?: string) => (scope ? `/workspaces/${scope}${kind ? `?attention=${kind}` : ''}` : null);
  const activeWorkspaces = su && scope ? workspaceStatusRows.length : myWorkspacesCount;

  interface MyWorkRow { label: string; value: string; icon: ElementType; href?: string; showsApprovals?: boolean; tone?: Tone; tip?: string }
  const myWorkRows: MyWorkRow[] = [
    { label: 'Assigned to me', value: assignedLabel, icon: User, href: '/tasks?view=my-open' },
    { label: 'Available for my review', value: fmt(mw?.reviewable), icon: ClipboardCheck, href: '/tasks?view=awaiting-review', tone: myReviewable > 0 ? 'amber' : undefined, tip: SHARED_TIP },
    { label: 'Approvals available', value: fmt(mw?.approvable), icon: Clock, href: '/tasks?view=pending-approval', tone: myApprovable > 0 ? 'amber' : undefined, tip: SHARED_TIP },
    { label: 'Overdue (mine)', value: fmt(mw?.overdue), icon: ClockAlert, href: '/tasks?view=my-overdue', tone: myOverdue > 0 ? 'red' : undefined },
  ];

  return (
    <div className="font-brand @container -mx-4 -mb-4 -mt-6 min-h-[calc(100vh-var(--app-header-h))] bg-[var(--dash-bg)] px-4 pb-6 pt-6 text-[var(--dash-text)] sm:-mx-6 sm:-mb-6 sm:px-6 lg:px-8">
      {/* ── Header controls (rendered into the shared AppHeader) ── */}
      <HeaderSlot side="left">
        {su ? (
          <label className="relative ml-2 inline-flex h-[42px] items-center gap-[10px] whitespace-nowrap rounded-[9px] border border-[var(--dash-border)] bg-white pl-[14px] pr-[12px] text-[15px] font-medium text-[var(--dash-text)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)]">
            <FolderOpen className="h-[17px] w-[17px] text-[var(--dash-icon)]" strokeWidth={1.75} aria-hidden="true" />
            <span className="max-w-[220px] truncate">{scope ? scopeOptions.find((o) => o.id === scope)?.name ?? 'Workspace' : 'All workspaces'}</span>
            <ChevronDown className="ml-[18px] h-[16px] w-[16px] text-[var(--dash-icon)]" aria-hidden="true" />
            <select aria-label="Dashboard workspace scope" value={scope} onChange={(e) => onScopeChange?.(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0">
              <option value="">All workspaces</option>
              {scopeOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
        ) : <span
          className="ml-2 inline-flex h-9 items-center gap-[10px] whitespace-nowrap rounded-[8px] border border-[var(--dash-border)] bg-white px-[13px] text-[15px] font-medium text-[var(--dash-text)]"
          title="The dashboard shows every workspace you can access. Per-workspace filtering is not available yet."
        >
          <FolderOpen className="h-[17px] w-[17px] text-[var(--dash-icon)]" strokeWidth={1.75} aria-hidden="true" />
          All workspaces
        </span>}
      </HeaderSlot>
      <HeaderSlot side="right">
        <div className="flex items-center gap-1 sm:gap-2">
          <span className="hidden items-center gap-2 text-[14px] text-[var(--dash-text-secondary)] sm:inline-flex" aria-live="polite">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: connected ? 'var(--live-dot)' : 'var(--dash-gray-dot)' }}
            />
            {su ? <span className={connected ? 'mr-[10px] font-medium text-[var(--dash-green-text)]' : 'mr-[10px] font-medium text-[var(--dash-text-label)]'}>{connected ? 'Live' : 'Offline'}</span> : (connected ? '' : 'Offline · ')}
            {lastRefresh ? `Updated ${timeAgo(lastRefresh, now)}` : 'Updating…'}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-icon-box)] disabled:opacity-60"
            aria-label="Refresh dashboard"
            title="Refresh dashboard"
          >
            <RefreshCw className={`h-[18px] w-[18px] ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
          </button>
        </div>
      </HeaderSlot>

      {/* Super User: the header's scope slot is hidden below 1280px, so offer the same selector here. */}
      {su && (
        <label className="relative mb-[16px] flex h-[44px] w-full items-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white pl-[14px] pr-[12px] text-[15px] font-medium focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:w-[300px] xl:hidden">
          <FolderOpen className="h-[17px] w-[17px] text-[var(--dash-icon)]" strokeWidth={1.75} aria-hidden="true" />
          <span className="flex-1 truncate">{scope ? scopeOptions.find((o) => o.id === scope)?.name ?? 'Workspace' : 'All workspaces'}</span>
          <ChevronDown className="h-[16px] w-[16px] text-[var(--dash-icon)]" aria-hidden="true" />
          <select aria-label="Dashboard workspace scope (compact)" value={scope} onChange={(e) => onScopeChange?.(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0">
            <option value="">All workspaces</option>
            {scopeOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
      )}

      {/* ── KPI cards ── */}
      <section aria-label="Key metrics" className="@container grid grid-cols-2 gap-[18px] @max-[1240px]:gap-[14px] @min-[620px]:grid-cols-3 @min-[1000px]:grid-cols-6">
        <KpiCard label="Active workspaces" value={activeWorkspaces} icon={FolderOpen} href={wsHref() ?? '/workspaces'} />
        <KpiCard label="Open tasks" value={openTasks} icon={SquareCheckBig} href={wsHref('tasks') ?? '/tasks?view=open'} />
        <KpiCard label="Awaiting review" value={awaiting} icon={Clock} tone={awaiting > 0 ? 'amber' : undefined} href={wsHref('awaiting-review') ?? '/tasks?view=awaiting-review'} />
        <KpiCard label="Overdue tasks" value={overdue} icon={ClockAlert} tone={overdue > 0 ? 'red' : undefined} href={wsHref('overdue-tasks') ?? '/tasks?view=overdue'} />
        <KpiCard
          label="Open issues"
          value={openIssues}
          icon={TriangleAlert}
          tone={ncrCapaSummary.overdue > 0 ? 'red' : openIssues > 0 ? 'amber' : undefined}
          href={wsHref('issues') ?? '/ncr-capa'}
        />
        <KpiCard
          label="Expired files"
          value={expired ?? '…'}
          sub={expiring === null ? undefined : `${expiring} expiring`}
          icon={CalendarX}
          tone={(expired ?? 0) > 0 ? 'red' : (expiring ?? 0) > 0 ? 'amber' : undefined}
          href={wsHref('expired-files') ?? '/reports/file-expiry'}
        />
      </section>

      {/* ── Requires Attention + right column ── */}
      <div className="mt-6 grid grid-cols-1 gap-6 @min-[1100px]:grid-cols-[minmax(0,2.14fr)_minmax(0,1fr)]">
        <div ref={actionCardRef} className="flex min-w-0 scroll-mt-6 flex-col">
          <RequiresAttention rows={workspaceStatusRows} files={files} canManage={canManage} className="flex-1" variant={su ? 'super-user' : 'default'} />
        </div>

        {/* Right column */}
        <div className="grid min-w-0 grid-cols-1 gap-6 @min-[700px]:grid-cols-2 @min-[1100px]:flex @min-[1100px]:flex-col">
          {/* Task status */}
          <section aria-labelledby="dash-task-status" className={`${CARD} flex flex-col px-[23px] pb-[20px] pt-[20px] @min-[1100px]:flex-1`}>
            <h2 id="dash-task-status" className="text-[21px] font-[650] tracking-[-0.015em]">Task status</h2>
            <div className={`mt-[14px] flex flex-1 flex-wrap items-center gap-y-4 ${su ? 'gap-x-5' : 'gap-x-7'}`}>
              <Donut segments={segments} total={openTasks} compact={su} />
              <ul className={`flex-1 ${su ? 'min-w-[140px]' : 'min-w-[160px]'}`}>
                {segments.map((s, i) => (
                  <li
                    key={s.key}
                    className={`flex items-center gap-3 text-[15px] ${su ? 'h-[42px]' : 'h-[44px]'} ${i > 0 ? 'border-t border-[var(--dash-row-border)]' : ''}`}
                  >
                    <span aria-hidden="true" className="h-[9px] w-[9px] shrink-0 rounded-full" style={{ backgroundColor: s.color, boxShadow: s.key === 'CANCELLED' ? 'inset 0 0 0 1px var(--dash-border)' : undefined }} />
                    <span className="flex-1 truncate">{s.label}</span>
                    <span className="font-semibold tabular-nums">{s.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* My work */}
          <section aria-labelledby="dash-my-work" className={`${CARD} px-[23px] pb-[12px] pt-[18px]`}>
            <div className="flex items-center justify-between">
              <h2 id="dash-my-work" className="text-[21px] font-[650] tracking-[-0.015em]">My work</h2>
              <Link href="/tasks" className="inline-flex items-center gap-2 text-[15px] font-medium hover:text-[var(--dash-accent)]">
                View tasks <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            {su ? (
              <ul className="mt-[10px] grid grid-cols-1 border-t border-[var(--dash-row-border)] @min-[520px]:grid-cols-2">
                {([
                  { label: 'Assigned to me', value: assignedLabel, icon: User, href: '/tasks?view=my-open' },
                  { label: 'Available for my review', value: fmt(mw?.reviewable), icon: ClipboardCheck, href: '/tasks?view=awaiting-review', tone: myReviewable > 0 ? 'amber' : undefined, tip: SHARED_TIP },
                  { label: 'Approvals available', value: fmt(mw?.approvable), icon: Stamp, href: '/tasks?view=pending-approval', tone: myApprovable > 0 ? 'amber' : undefined, tip: SHARED_TIP },
                  { label: 'Overdue', value: fmt(mw?.overdue), icon: ClockAlert, href: '/tasks?view=my-overdue', tone: myOverdue > 0 ? 'red' : undefined },
                ] as Array<{ label: string; value: string; icon: ElementType; href?: string; tone?: Tone; tip?: string }>).map((row, i) => {
                  const Icon = row.icon;
                  const inner = (
                    <>
                      <Icon className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} aria-hidden="true" />
                      <span className="line-clamp-2 flex-1 text-[14px] leading-[1.25]" title={row.tip ? `${row.label} — ${row.tip}` : row.label}>{row.label}</span>
                      <span className="text-[17px] font-semibold tabular-nums" style={{ color: row.tone === 'red' ? 'var(--dash-red-text)' : row.tone === 'amber' ? 'var(--dash-amber-text)' : 'var(--dash-text)' }}>{row.value}</span>
                    </>
                  );
                  const cls = 'flex h-[56px] w-full items-center gap-[9px] px-[2px] text-left outline-none transition-colors hover:bg-[var(--dash-table-head)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]';
                  return (
                    <li key={row.label} className={`${i >= 2 ? 'border-t border-[var(--dash-row-border)]' : i === 1 ? 'border-t border-[var(--dash-row-border)] @min-[520px]:border-t-0' : ''} ${i % 2 === 1 ? '@min-[520px]:border-l @min-[520px]:border-[var(--dash-row-border)] @min-[520px]:pl-[10px]' : '@min-[520px]:pr-[10px]'}`}>
                      {row.href ? <Link href={row.href} className={cls}>{inner}</Link>
                        : <button type="button" className={cls} title="Pending approvals are listed per workspace in Needs attention" onClick={() => actionCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{inner}</button>}
                    </li>
                  );
                })}
              </ul>
            ) : (
            <ul className="mt-[8px]">
              {myWorkRows.map((row, i) => {
                const Icon = row.icon;
                const inner = (
                  <>
                    <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[8px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
                      <Icon className="h-[17px] w-[17px]" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="flex-1 truncate text-[15px]" title={row.tip}>{row.label}</span>
                    <span
                      className="text-[19px] font-semibold tabular-nums"
                      style={{ color: row.tone === 'red' ? 'var(--dash-red-text)' : row.tone === 'amber' ? 'var(--dash-amber-text)' : 'var(--dash-text)' }}
                    >
                      {row.value}
                    </span>
                  </>
                );
                const cls = 'flex h-[48px] w-full items-center gap-[14px] rounded-[6px] text-left outline-none transition-colors hover:bg-[var(--dash-table-head)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]';
                return (
                  <li key={row.label} className={i > 0 ? 'border-t border-[var(--dash-row-border)]' : ''}>
                    {row.showsApprovals ? (
                      <button
                        type="button"
                        className={cls}
                        onClick={() => {
                          // Pending approvals are listed per workspace in Requires Attention.
                          actionCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                      >
                        {inner}
                      </button>
                    ) : (
                      <Link href={row.href ?? '/tasks'} className={cls}>{inner}</Link>
                    )}
                  </li>
                );
              })}
            </ul>
            )}
          </section>
        </div>
      </div>

      {/* ── Workspace health ── */}
      {wsTotal > 0 && (
        <section aria-labelledby="dash-ws-health" className={`${CARD} mt-6 overflow-hidden`}>
          <div className="flex items-center justify-between gap-3 px-[23px] py-[16px]">
            <h2 id="dash-ws-health" className="text-[21px] font-[650] tracking-[-0.015em]">Workspace health</h2>
            <Link href="/workspaces" className="inline-flex items-center gap-2 text-[15px] font-medium hover:text-[var(--dash-accent)]">
              {wsViewAllLabel} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left">
              <thead>
                <tr className="border-t border-[var(--dash-row-border)] bg-[var(--dash-table-head)] text-[13px] text-[var(--dash-text-secondary)]">
                  <th scope="col" className="h-[38px] pl-[23px] font-medium">Workspace</th>
                  <th scope="col" className="font-medium">Status</th>
                  {['Open tasks', 'Awaiting review', 'Overdue', 'Issues', 'Expired files', 'Members'].map((h) => (
                    <th key={h} scope="col" className="px-2 text-center font-medium">{h}</th>
                  ))}
                  <th scope="col" className="pl-4 font-medium">Last updated</th>
                  <th scope="col" className="w-[52px]"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {wsShown.map((ws) => {
                  const href = `/workspaces/${ws.id}`;
                  const num = (v: number, color?: string) => (
                    <td className="px-2 text-center text-[15px] tabular-nums" style={{ color: v > 0 && color ? color : undefined }}>{v}</td>
                  );
                  return (
                    <tr
                      key={ws.id}
                      onClick={() => router.push(href)}
                      className="cursor-pointer border-t border-[var(--dash-row-border)] transition-colors hover:bg-[var(--dash-table-head)]"
                    >
                      <td className="h-[60px] pl-[23px] pr-3">
                        <div className="flex min-w-0 items-center gap-[14px]">
                          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[8px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
                            {(() => { const WsIcon = su ? workspaceVisual({ name: ws.name, department: ws.department ? { id: '', name: ws.department } : null } as never).icon : FolderOpen; return <WsIcon className="h-[17px] w-[17px]" strokeWidth={1.75} aria-hidden="true" />; })()}
                          </span>
                          <span className="min-w-0">
                            <Link
                              href={href}
                              onClick={(e) => e.stopPropagation()}
                              className="block truncate text-[15px] font-semibold outline-none hover:text-[var(--dash-accent)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
                            >
                              {ws.name}
                            </Link>
                            {ws.department && <span className="block truncate text-[13px] text-[var(--dash-text-secondary)]">{ws.department}</span>}
                          </span>
                        </div>
                      </td>
                      <td className="pr-3"><StatusBadge label={sentenceCase(ws.operationalStatusLabel)} tone={WS_STATUS_TONE[ws.operationalStatus] ?? 'gray'} /></td>
                      {num(ws.openTasks)}
                      {num(ws.waitingReviewTasks, 'var(--dash-amber-text)')}
                      {num(ws.overdueTasks, 'var(--dash-red-text)')}
                      {num(ws.openIssues, 'var(--dash-red-text)')}
                      {num(ws.reviewFiles?.expired ?? ws.expiredFiles, 'var(--dash-red-text)')}
                      {num(ws.memberCount)}
                      <td className="whitespace-nowrap pl-4 text-[14px] leading-[1.35]">
                        {ws.lastActivity ? (
                          <>
                            <span className="block">{fmtDate(ws.lastActivity)}</span>
                            <span className="block text-[13px] text-[var(--dash-text-secondary)]">{fmtTime(ws.lastActivity)}</span>
                          </>
                        ) : (
                          <span className="text-[var(--dash-text-secondary)]">—</span>
                        )}
                      </td>
                      <td className="pr-[18px] text-right">
                        <ChevronRight className="ml-auto h-4 w-4 text-[var(--dash-icon)]" aria-hidden="true" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {su && wsTotal > wsShown.length && (
            <p className="border-t border-[var(--dash-row-border)] px-[23px] py-[12px] text-[14px] text-[var(--dash-text-secondary)]">
              Showing the {wsShown.length} most urgent of {wsTotal} active workspaces. <Link href="/workspaces" className="font-medium text-[var(--dash-text)] hover:text-[var(--dash-accent)]">See all workspaces</Link>
            </p>
          )}
        </section>
      )}

      {su && <DashboardActivityPanel data={data} scope={scope} refreshKey={lastRefresh?.getTime() ?? 0} />}
    </div>
  );
}
