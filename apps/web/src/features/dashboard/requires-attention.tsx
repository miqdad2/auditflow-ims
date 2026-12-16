'use client';

/**
 * Dashboard "Requires Attention" (replaces the retired Action Center section).
 *
 * No new business rules — every count comes from an existing authoritative source:
 *  - Task / document / issue / setup counts: GET /dashboard/overview → workspaceStatusRows
 *    (per workspace, already scoped to the user and already used by Workspace Health).
 *  - File counts: rows[].reviewFiles, computed by the API for every authorised workspace —
 *    tasks, classified with the server's classifyFileExpiry; the same population and rule as
 *    the workspace expiry review the "Review files" action opens, so the count shown here is
 *    the number of rows the user will see there.
 *
 * Rows are grouped by workspace + category (one row per pair, never one per task). Every
 * action deep-links into the workspace (?attention=<kind>), which applies the existing
 * filter / review mode; the server re-checks permissions for anything the user then does.
 */

import Link from 'next/link';
import { useMemo, useState, type ElementType } from 'react';
import {
  CalendarX, CalendarClock, CalendarOff, ClockAlert, UserX, Clock, ClipboardCheck, FileText,
  TriangleAlert, ShieldCheck, Users, Building2, ChevronRight, CircleCheck, Loader2, ArrowDownWideNarrow, ChevronDown,
} from 'lucide-react';
import type { WorkspaceStatusRow } from './types';

// ── File-granular expiry counts ───────────────────────────────────────────────

export interface FileCounts { expired: number; expiring: number; missing: number }
export interface AttentionFiles {
  /** null until the first response; never treated as zero while unknown. */
  byWs: Record<string, FileCounts> | null;
  error: boolean;
  reload: () => void;
}

/**
 * File-granular counts per workspace, computed by the API for EVERY authorised workspace
 * (rows[].reviewFiles — same classifier and population as the workspace expiry review).
 * Release blocker fix: replaces the browser download of every file row from /reports/file-expiry.
 */
export function filesFromRows(rows: WorkspaceStatusRow[] | undefined, reload: () => void = () => {}): AttentionFiles {
  if (!rows) return { byWs: null, error: false, reload };
  const byWs: Record<string, FileCounts> = {};
  for (const r of rows) if (r.reviewFiles) byWs[r.id] = r.reviewFiles;
  return { byWs, error: false, reload };
}

/** File totals across the given workspaces, or null while unknown. */
export function fileTotals(files: AttentionFiles, rows: WorkspaceStatusRow[]): FileCounts | null {
  if (!files.byWs) return null;
  const t = { expired: 0, expiring: 0, missing: 0 };
  for (const w of rows) { const c = files.byWs[w.id]; if (c) { t.expired += c.expired; t.expiring += c.expiring; t.missing += c.missing; } }
  return t;
}

// ── Categories ────────────────────────────────────────────────────────────────

type Kind =
  | 'expired-files' | 'overdue-tasks' | 'overdue-issues' | 'pending-approval' | 'awaiting-review'
  | 'issues-verification' | 'documents-review' | 'expiring-files' | 'unassigned-tasks' | 'missing-expiry'
  | 'no-members' | 'no-department';
type Tone = 'red' | 'amber';

const KINDS: Record<Kind, { label: string; icon: ElementType; tone: Tone; action: string; manageAction?: string }> = {
  'expired-files':       { label: 'Expired files',                icon: CalendarX,      tone: 'red',   action: 'Review files' },
  'overdue-tasks':       { label: 'Overdue tasks',                icon: ClockAlert,     tone: 'red',   action: 'Review tasks' },
  'overdue-issues':      { label: 'Overdue issues',               icon: TriangleAlert,  tone: 'red',   action: 'Review issues' },
  'pending-approval':    { label: 'Tasks pending approval',       icon: ClipboardCheck, tone: 'amber', action: 'Review approvals' },
  'awaiting-review':     { label: 'Tasks awaiting review',        icon: Clock,          tone: 'amber', action: 'Review tasks' },
  'issues-verification': { label: 'Issues awaiting verification', icon: ShieldCheck,    tone: 'amber', action: 'Review issues' },
  'documents-review':    { label: 'Documents under review',       icon: FileText,       tone: 'amber', action: 'Review documents' },
  'expiring-files':      { label: 'Files expiring soon',          icon: CalendarClock,  tone: 'amber', action: 'Review files' },
  'unassigned-tasks':    { label: 'Unassigned tasks',             icon: UserX,          tone: 'amber', action: 'Assign users' },
  'missing-expiry':      { label: 'Files missing an expiry date', icon: CalendarOff,    tone: 'amber', action: 'Review expiry dates' },
  'no-members':          { label: 'No members assigned',          icon: Users,          tone: 'amber', action: 'View members',   manageAction: 'Add members' },
  'no-department':       { label: 'No department linked',         icon: Building2,      tone: 'amber', action: 'View workspace', manageAction: 'Assign department' },
};
const ORDER = Object.keys(KINDS) as Kind[];

export interface AttentionRow { key: string; kind: Kind; workspaceId: string; workspace: string; count: number }

export function buildAttentionRows(rows: WorkspaceStatusRow[], files: AttentionFiles): AttentionRow[] {
  const out: AttentionRow[] = [];
  for (const w of rows) {
    if (w.operationalStatus === 'INACTIVE') continue;
    const f = files.byWs?.[w.id];
    const counts: Partial<Record<Kind, number>> = {
      'expired-files': f?.expired ?? 0,
      'overdue-tasks': w.overdueTasks,
      'overdue-issues': w.overdueIssues,
      'pending-approval': w.pendingApprovalTasks ?? 0,
      'awaiting-review': w.waitingReviewTasks,
      'issues-verification': w.issuesWaitingVerification,
      'documents-review': w.docsUnderReview,
      'expiring-files': f?.expiring ?? 0,
      'unassigned-tasks': w.unassignedTasks,
      'missing-expiry': f?.missing ?? 0,
      'no-members': w.memberCount === 0 ? 1 : 0,
      'no-department': w.department ? 0 : 1,
    };
    for (const k of ORDER) {
      const n = counts[k] ?? 0;
      if (n > 0) out.push({ key: `${w.id}:${k}`, kind: k, workspaceId: w.id, workspace: w.name, count: n });
    }
  }
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.count - a.count || a.workspace.localeCompare(b.workspace));
}

// ── Section ───────────────────────────────────────────────────────────────────

const CARD = 'rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)]';
const PREVIEW = 8;
const NEUTRAL = { fg: 'var(--dash-icon)', bg: 'var(--dash-icon-box)', num: 'var(--dash-text)' };
const TONE: Record<Tone, { fg: string; bg: string; num: string }> = {
  red:   { fg: 'var(--dash-accent)',      bg: 'var(--dash-red-soft)',   num: 'var(--dash-red-text)' },
  amber: { fg: 'var(--dash-amber-text)',  bg: 'var(--dash-amber-soft)', num: 'var(--dash-amber-text)' },
};

type SortMode = 'priority' | 'count' | 'workspace';
const SORT_LABEL: Record<SortMode, string> = { priority: 'Priority first', count: 'Highest count', workspace: 'Workspace name' };

export function RequiresAttention({ rows, files, canManage, className = '', variant = 'default' }: {
  rows: WorkspaceStatusRow[];
  files: AttentionFiles;
  /** project.update holders get "Add members" / "Assign department"; others get read-only views. */
  canManage: boolean;
  className?: string;
  /**
   * 'super-user' (Super User dashboard reference): "Needs attention" title, sort control,
   * neutral icons for setup rows, separate chevron column. 'default' is unchanged.
   */
  variant?: 'default' | 'super-user';
}) {
  const su = variant === 'super-user';
  const [sort, setSort] = useState<SortMode>('priority');
  const items = useMemo(() => {
    const base = buildAttentionRows(rows, files); // priority order
    if (sort === 'count') return [...base].sort((a, b) => b.count - a.count || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    if (sort === 'workspace') return [...base].sort((a, b) => a.workspace.localeCompare(b.workspace) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    return base;
  }, [rows, files, sort]);
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, PREVIEW);
  const total = items.reduce((s, r) => s + r.count, 0);
  const filesPending = !files.byWs && !files.error;

  return (
    <section aria-labelledby="dash-requires-attention" className={`${CARD} flex min-w-0 flex-col overflow-hidden ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-[23px] pb-[14px] pt-[18px]">
        <div className="flex items-center gap-3">
          <h2 id="dash-requires-attention" className="whitespace-nowrap text-[21px] font-[650] tracking-[-0.015em]">{su ? 'Needs attention' : 'Requires Attention'}</h2>
          <span
            className="rounded-[7px] bg-[var(--dash-gray-soft)] px-[9px] py-[3px] text-[14px] font-semibold tabular-nums text-[var(--dash-text-label)]"
            title="Sum of the counts below. A task can appear in more than one category, so this is not a count of unique tasks or files."
          >
            {filesPending ? '…' : total}
          </span>
        </div>
        {su ? (
          <label className="relative inline-flex h-[40px] items-center gap-[10px] rounded-[8px] border border-[var(--dash-border)] bg-white pl-[13px] pr-[11px] text-[15px] font-medium focus-within:ring-2 focus-within:ring-[var(--dash-accent)]">
            <ArrowDownWideNarrow className="h-[17px] w-[17px] text-[var(--dash-icon)]" strokeWidth={1.75} aria-hidden="true" />
            <span className="whitespace-nowrap">{SORT_LABEL[sort]}</span>
            <ChevronDown className="ml-[14px] h-[16px] w-[16px] text-[var(--dash-icon)]" aria-hidden="true" />
            <select aria-label="Sort attention items" value={sort} onChange={(e) => setSort(e.target.value as SortMode)} className="absolute inset-0 cursor-pointer opacity-0">
              {(Object.keys(SORT_LABEL) as SortMode[]).map((m) => <option key={m} value={m}>{SORT_LABEL[m]}</option>)}
            </select>
          </label>
        ) : <span className="text-[13.5px] text-[var(--dash-text-secondary)]">Grouped by workspace</span>}
      </div>

      <div className="relative min-h-0 flex-1 overflow-x-auto border-t border-[var(--dash-row-border)]">
        {/* Narrow screens: three columns, workspace shown under the label. */}
        <table className="w-full table-auto border-collapse text-left sm:table-fixed">
          <thead>
            <tr className="bg-[var(--dash-table-head)] text-[13px] font-medium text-[var(--dash-text-secondary)]">
              <th scope="col" className="h-[38px] pl-[16px] font-medium sm:w-[42%] sm:pl-[23px]">{su ? 'Item' : 'Attention required'}</th>
              <th scope="col" className="hidden font-medium sm:table-cell sm:w-[24%]">Workspace</th>
              <th scope="col" className={`pr-[12px] font-medium sm:w-[12%] ${su ? 'text-center' : 'text-right sm:pr-[18px]'}`}>Count</th>
              <th scope="col" className="pr-[16px] font-medium sm:w-[22%] sm:pr-[23px]"><span className="sr-only sm:not-sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const k = KINDS[r.kind];
              // Super User reference: setup rows (no members / no department) use neutral icons and counts.
              const setup = su && (r.kind === 'no-members' || r.kind === 'no-department');
              const t = setup ? NEUTRAL : TONE[k.tone];
              const Icon = k.icon;
              const managed = !!k.manageAction && canManage;
              const label = managed ? k.manageAction! : su && r.count === 1 && k.action === 'Review tasks' ? 'Review task' : k.action;
              // Read-only users go to the workspace without opening a management dialog.
              const href = r.kind === 'no-department' && !canManage ? `/workspaces/${r.workspaceId}` : `/workspaces/${r.workspaceId}?attention=${r.kind}`;
              return (
                <tr key={r.key} className="border-t border-[var(--dash-row-border)] transition-colors first:border-t-0 hover:bg-[var(--dash-table-head)]">
                  <td className="h-[52px] py-[6px] pl-[16px] pr-3 sm:pl-[23px]">
                    <span className="flex min-w-0 items-center gap-[12px]">
                      <span aria-hidden="true" className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px]" style={{ backgroundColor: t.bg, color: t.fg }}>
                        <Icon className="h-[16px] w-[16px]" strokeWidth={1.9} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-medium" title={k.label}>{k.label}</span>
                        <span className="block truncate text-[13px] text-[var(--dash-text-secondary)] sm:hidden">{r.workspace}</span>
                      </span>
                    </span>
                  </td>
                  <td className="hidden truncate pr-3 text-[15px] sm:table-cell" title={r.workspace}>{r.workspace}</td>
                  <td className={`pr-[12px] text-[16px] font-semibold tabular-nums ${su ? 'text-center' : 'text-right sm:pr-[18px]'}`} style={{ color: t.num }}>{r.count}</td>
                  <td className="pr-[12px] sm:pr-[18px]">
                    <Link href={href} aria-label={`${label}: ${k.label} in ${r.workspace}`}
                      className="flex min-h-[36px] items-center justify-end gap-2 rounded-[6px] py-1 text-[15px] font-medium outline-none hover:text-[var(--dash-accent)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] sm:justify-between">
                      <span className="hidden truncate sm:block" style={su && k.tone === 'red' && !setup ? { color: 'var(--dash-red-text)' } : undefined}>{label}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--dash-icon)]" aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              );
            })}
            {filesPending && (
              <tr className="border-t border-[var(--dash-row-border)] first:border-t-0">
                <td colSpan={4} className="h-[48px] px-[23px] text-[14px] text-[var(--dash-text-secondary)]">
                  <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Checking file expiry…</span>
                </td>
              </tr>
            )}
            {files.error && (
              <tr className="border-t border-[var(--dash-row-border)] first:border-t-0">
                <td colSpan={4} className="px-[23px] py-3">
                  <div role="alert" className="flex items-center justify-between gap-3 rounded-[8px] bg-[var(--dash-red-soft)] px-4 py-2.5 text-[14px] text-[var(--dash-red-text)]">
                    File expiry counts could not be loaded, so expired and expiring files are not shown.
                    <button type="button" onClick={files.reload} className="shrink-0 font-semibold underline">Retry</button>
                  </div>
                </td>
              </tr>
            )}
            {items.length === 0 && !filesPending && (
              <tr>
                <td colSpan={4} className="px-[23px] py-10">
                  <span className="flex items-center justify-center gap-2 text-[14px] text-[var(--dash-text-secondary)]">
                    <CircleCheck className="h-5 w-5 text-[var(--live-dot)]" aria-hidden="true" />
                    {files.error ? 'No other items require attention.' : 'Nothing requires attention in your workspaces.'}
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {items.length > PREVIEW && (
        <div className="flex min-h-[50px] items-center justify-between gap-3 border-t border-[var(--dash-row-border)] px-[23px]">
          <span className="text-[14px] text-[var(--dash-text-secondary)]">{expanded ? `Showing all ${items.length}` : `Showing ${PREVIEW} of ${items.length}`}</span>
          <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}
            className="text-[15px] font-medium outline-none hover:text-[var(--dash-accent)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
            {expanded ? 'Show fewer' : 'Show all'}
          </button>
        </div>
      )}
    </section>
  );
}
