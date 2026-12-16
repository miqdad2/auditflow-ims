'use client';

/**
 * Workspace Tasks tab redesign (Unit 70) — presentation pieces.
 *
 * No data is fetched here. Progress is computed from the task rows the page has
 * already loaded for the selected scope (one list, or All Lists of this
 * workspace); expiry counts come from the page's workspace-scoped, file-granular
 * GET /file-attachments/expiring dataset (one entry per attachment).
 */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Award, CalendarClock, CalendarDays, CalendarX2, ChevronRight, Circle, CircleCheck,
  CircleDot, CircleSlash, ClipboardCheck, FileText, GraduationCap, HardHat, Layers,
  ListChecks, Loader2, RefreshCw, ShieldAlert, Undo2, Wrench,
} from 'lucide-react';
import { RingChart } from '@/components/ring-chart';
import { initialsOf } from '@/lib/role-label';
import type { ExpiryFileRow, TaskSummary } from './types';

// ── Task-list icon (presentation-only keyword map; no DB field) ───────────────

const LIST_RULES: Array<{ test: RegExp; icon: LucideIcon }> = [
  { test: /certif|iso\b|award|accredit/i,       icon: Award },
  { test: /audit|inspection|checklist/i,        icon: ClipboardCheck },
  { test: /risk|hazard|incident/i,              icon: ShieldAlert },
  { test: /training|competen|awareness/i,       icon: GraduationCap },
  { test: /maintenance|equipment|calibrat/i,    icon: Wrench },
  { test: /safety|hse|ppe/i,                    icon: HardHat },
  { test: /policy|procedure|document|record|manual/i, icon: FileText },
];

export function taskListIcon(name: string | null | undefined, all: boolean): LucideIcon {
  if (all) return Layers;
  return LIST_RULES.find((r) => r.test.test(name ?? ''))?.icon ?? ListChecks;
}

// ── Progress ─────────────────────────────────────────────────────────────────

export interface ListProgress {
  /** Tasks the percentage is based on: approved, non-reference, not cancelled. */
  eligible: number;
  completed: number;
  byStatus: Array<{ key: string; label: string; value: number; color: string }>;
  excluded: { reference: number; pendingApproval: number; cancelled: number };
}

const STATUS_SEGMENTS: Array<{ key: string; label: string; color: string }> = [
  { key: 'COMPLETED',      label: 'Completed',       color: 'var(--chart-completed)' },
  { key: 'TODO',           label: 'To do',           color: 'var(--chart-todo)' },
  { key: 'IN_PROGRESS',    label: 'In progress',     color: 'var(--chart-progress)' },
  { key: 'WAITING_REVIEW', label: 'Awaiting review', color: 'var(--chart-review)' },
  { key: 'REJECTED',       label: 'Returned',        color: 'var(--chart-rejected)' },
];

/**
 * Same eligibility the workspace metrics use (approved, non-reference; cancelled
 * excluded). Excluded items are counted and shown, never silently dropped.
 * Unassigned is not a status, so it is not a segment.
 */
export function computeListProgress(tasks: TaskSummary[]): ListProgress {
  const excluded = { reference: 0, pendingApproval: 0, cancelled: 0 };
  const counts: Record<string, number> = {};
  let eligible = 0;
  for (const t of tasks) {
    if (t.isReference) { excluded.reference += 1; continue; }
    if (t.approvalStatus && t.approvalStatus !== 'APPROVED') { excluded.pendingApproval += 1; continue; }
    if (t.status === 'CANCELLED') { excluded.cancelled += 1; continue; }
    eligible += 1;
    counts[t.status] = (counts[t.status] ?? 0) + 1;
  }
  const known = new Set(STATUS_SEGMENTS.map((s) => s.key));
  const byStatus = STATUS_SEGMENTS
    .filter((s) => s.key === 'COMPLETED' || s.key === 'TODO' || (counts[s.key] ?? 0) > 0)
    .map((s) => ({ ...s, value: counts[s.key] ?? 0 }));
  for (const [k, v] of Object.entries(counts)) {
    if (!known.has(k)) byStatus.push({ key: k, label: k.charAt(0) + k.slice(1).toLowerCase().replace(/_/g, ' '), value: v, color: 'var(--dash-gray-dot)' });
  }
  return { eligible, completed: counts.COMPLETED ?? 0, byStatus, excluded };
}

export function ListProgressPanel({ progress, loading }: { progress: ListProgress; loading: boolean }) {
  const pct = progress.eligible > 0 ? Math.round((progress.completed / progress.eligible) * 100) : 0;
  const ex = progress.excluded;
  const exParts = [
    ex.reference > 0 ? `${ex.reference} reference` : '',
    ex.pendingApproval > 0 ? `${ex.pendingApproval} not yet approved` : '',
    ex.cancelled > 0 ? `${ex.cancelled} cancelled` : '',
  ].filter(Boolean);
  return (
    <section aria-labelledby="tl-progress" className="border-t border-[var(--dash-border)] pt-[18px]">
      <h3 id="tl-progress" className="px-[4px] text-[15.5px] font-semibold text-[var(--dash-text)]">List progress</h3>
      {loading ? (
        <div className="flex h-[150px] items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-[var(--dash-text-secondary)]" /></div>
      ) : progress.eligible === 0 ? (
        <p className="px-[4px] py-[16px] text-[13.5px] text-[var(--dash-text-secondary)]">No tasks yet.</p>
      ) : (
        <>
          <div className="flex justify-center py-[14px]">
            <RingChart
              segments={[
                { key: 'done', label: 'Completed', value: progress.completed, color: 'var(--chart-completed)' },
                { key: 'rest', label: 'Remaining', value: progress.eligible - progress.completed, color: 'var(--chart-todo)' },
              ]}
              total={progress.eligible} size={128} stroke={11} centerSize="sm"
              centerValue={`${pct}%`} centerLabel="Complete" ariaLabelPrefix={`List progress ${pct}% complete`}
              centerTitle={`${progress.completed} of ${progress.eligible} tasks completed (reference, cancelled and not-yet-approved tasks are not counted)`} />
          </div>
          <ul className="space-y-[2px]">
            {progress.byStatus.map((s) => (
              <li key={s.key} className="flex h-[30px] items-center gap-[10px] px-[4px] text-[14px]">
                <span aria-hidden className="h-[9px] w-[9px] shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="flex-1 text-[var(--dash-text)]">{s.label}</span>
                <span className="font-semibold tabular-nums text-[var(--dash-text)]">{s.value}</span>
              </li>
            ))}
          </ul>
          {exParts.length > 0 && (
            <p className="mt-[6px] px-[4px] text-[12.5px] leading-[17px] text-[var(--dash-text-secondary)]">Not counted: {exParts.join(' · ')}</p>
          )}
        </>
      )}
    </section>
  );
}

// ── Expiry summary ───────────────────────────────────────────────────────────

export type ExpiryKind = 'expired' | 'expiring_soon' | 'missing';

export function countExpiry(files: ExpiryFileRow[]) {
  let expired = 0, expiring = 0, missing = 0, valid = 0;
  for (const f of files) {
    if (f.status === 'EXPIRED') expired += 1;
    else if (f.status === 'EXPIRING_SOON') expiring += 1;
    else if (f.status === 'MISSING_EXPIRY_DATE') missing += 1;
    else if (f.status === 'VALID') valid += 1;
  }
  return { expired, expiring, missing, valid, total: files.length };
}

export function ExpirySummaryPanel({
  counts, loading, error, onRetry, onOpen, active,
}: {
  counts: ReturnType<typeof countExpiry>; loading: boolean; error: boolean;
  onRetry: () => void; onOpen: (k: ExpiryKind) => void; active: ExpiryKind | 'all';
}) {
  const rows: Array<{ k: ExpiryKind; n: number; label: string; icon: LucideIcon; bg: string; fg: string }> = [];
  if (counts.expired > 0)  rows.push({ k: 'expired',       n: counts.expired,  label: counts.expired === 1 ? 'expired file' : 'expired files', icon: CalendarX2,    bg: 'var(--dash-red-soft)',   fg: 'var(--dash-red-text)' });
  if (counts.expiring > 0) rows.push({ k: 'expiring_soon', n: counts.expiring, label: 'expiring soon',                                         icon: CalendarClock, bg: 'var(--dash-amber-soft)', fg: 'var(--dash-amber-text)' });
  if (counts.missing > 0)  rows.push({ k: 'missing',       n: counts.missing,  label: counts.missing === 1 ? 'missing date' : 'missing dates', icon: CalendarDays,  bg: 'var(--ws-attn-tint)',    fg: 'var(--ws-attn-text)' });
  return (
    <section aria-labelledby="tl-expiry" className="border-t border-[var(--dash-border)] pt-[18px]">
      <h3 id="tl-expiry" className="px-[4px] text-[15.5px] font-semibold text-[var(--dash-text)]">Expiry dates</h3>
      <div className="mt-[10px] space-y-[8px]">
        {loading ? (
          <p className="flex items-center gap-[8px] px-[4px] text-[13.5px] text-[var(--dash-text-secondary)]"><Loader2 className="h-4 w-4 animate-spin" />Checking files…</p>
        ) : error ? (
          <div className="px-[4px] text-[13.5px] text-[var(--dash-text-secondary)]">
            Expiry data is unavailable.{' '}
            <button type="button" onClick={onRetry} className="inline-flex items-center gap-[4px] font-medium text-[var(--dash-text)] hover:text-[var(--dash-accent)]">
              <RefreshCw className="h-3.5 w-3.5" />Retry
            </button>
          </div>
        ) : rows.length === 0 ? (
          <p className="px-[4px] text-[13.5px] leading-[19px] text-[var(--dash-text-secondary)]">
            {counts.total === 0 ? 'No attached files to track.' : `${counts.valid} attached file${counts.valid === 1 ? '' : 's'}, all with valid expiry dates.`}
          </p>
        ) : rows.map((r) => (
          <button key={r.k} type="button" onClick={() => onOpen(r.k)} aria-pressed={active === r.k}
            className="flex min-h-[44px] w-full items-center gap-[10px] rounded-[9px] px-[12px] text-left text-[14.5px] font-medium outline-none transition-[filter] hover:brightness-[0.97] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
            style={{ backgroundColor: r.bg, color: r.fg, boxShadow: active === r.k ? `inset 0 0 0 1.5px ${r.fg}` : undefined }}>
            <r.icon aria-hidden className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
            <span className="flex-1">{r.n} {r.label}</span>
            <ChevronRight aria-hidden className="h-[16px] w-[16px] shrink-0" strokeWidth={2} />
          </button>
        ))}
      </div>
    </section>
  );
}

// ── Table cells ──────────────────────────────────────────────────────────────

export const STATUS_UI: Record<string, { label: string; icon: LucideIcon; fg: string; bg?: string }> = {
  COMPLETED:      { label: 'Completed',       icon: CircleCheck, fg: 'var(--dash-green-text)' },
  TODO:           { label: 'To do',           icon: Circle,      fg: 'var(--tone-blue-fg)',  bg: 'var(--tone-blue-bg)' },
  IN_PROGRESS:    { label: 'In progress',     icon: CircleDot,   fg: 'var(--tone-lavender-fg)', bg: 'var(--tone-lavender-bg)' },
  WAITING_REVIEW: { label: 'Awaiting review', icon: ClipboardCheck, fg: 'var(--dash-amber-text)', bg: 'var(--dash-amber-soft)' },
  REJECTED:       { label: 'Returned',        icon: Undo2,       fg: 'var(--dash-red-text)', bg: 'var(--dash-red-soft)' },
  CANCELLED:      { label: 'Cancelled',       icon: CircleSlash, fg: 'var(--dash-gray-text)', bg: 'var(--dash-gray-soft)' },
};

export function TaskStatusPill({ status }: { status: string }) {
  const s = STATUS_UI[status] ?? { label: status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' '), icon: Circle, fg: 'var(--dash-gray-text)', bg: 'var(--dash-gray-soft)' };
  if (!s.bg) {
    return (
      <span className="inline-flex items-center gap-[7px] whitespace-nowrap text-[14px] font-medium" style={{ color: s.fg }}>
        <s.icon aria-hidden className="h-[18px] w-[18px]" style={{ fill: s.fg, color: 'white' }} strokeWidth={2.25} />{s.label}
      </span>
    );
  }
  return (
    <span className="inline-flex h-[28px] items-center gap-[6px] whitespace-nowrap rounded-full px-[10px] text-[13.5px] font-medium" style={{ backgroundColor: s.bg, color: s.fg }}>
      <s.icon aria-hidden className="h-[15px] w-[15px]" strokeWidth={2} />{s.label}
    </span>
  );
}

const PRIORITY_LEVEL: Record<string, { n: number; label: string; color: string }> = {
  LOW:      { n: 1, label: 'Low',      color: 'var(--dash-icon)' },
  MEDIUM:   { n: 2, label: 'Medium',   color: 'var(--dash-icon)' },
  HIGH:     { n: 3, label: 'High',     color: 'var(--dash-amber-text)' },
  CRITICAL: { n: 3, label: 'Critical', color: 'var(--dash-red-text)' },
};

export function PriorityBars({ priority }: { priority: string }) {
  const p = PRIORITY_LEVEL[priority] ?? { n: 0, label: priority, color: 'var(--dash-icon)' };
  return (
    <span className="inline-flex items-center gap-[8px] whitespace-nowrap text-[14px] text-[var(--dash-text)]">
      <span aria-hidden className="flex h-[12px] items-end gap-[2px]">
        {[5, 8, 12].map((h, i) => (
          <span key={h} className="w-[3px] rounded-[1px]" style={{ height: h, backgroundColor: i < p.n ? p.color : 'var(--chart-todo)' }} />
        ))}
      </span>
      <span style={{ color: p.n === 3 ? p.color : undefined }}>{p.label}</span>
    </span>
  );
}

/** Two letters for single-word names ("Ola" → "OL"), as in the approved references. */
export function avatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return initialsOf(name);
}

export function Avatar({ name, size = 26 }: { name: string; size?: number }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full bg-[var(--tone-lavender-bg)] text-[11px] font-semibold text-[var(--tone-lavender-fg)]"
      style={{ width: size, height: size }}>
      {avatarInitials(name)}
    </span>
  );
}

export function ExpiryIndicator({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-[var(--dash-text-secondary)]">—</span>;
  if (status === 'MISSING_EXPIRY_DATE') {
    return (
      <span className="inline-flex items-center gap-[7px] whitespace-nowrap text-[14px] text-[var(--dash-text-label)]">
        <CalendarDays aria-hidden className="h-[16px] w-[16px] text-[var(--dash-amber-text)]" strokeWidth={1.75} />Missing expiry date
      </span>
    );
  }
  const map: Record<string, { label: string; bg: string; fg: string; dot: string }> = {
    VALID:         { label: 'Valid',         bg: 'var(--dash-green-soft)', fg: 'var(--dash-green-text)', dot: 'var(--live-dot)' },
    EXPIRED:       { label: 'Expired',       bg: 'var(--dash-red-soft)',   fg: 'var(--dash-red-text)',   dot: 'var(--dash-red-dot)' },
    EXPIRING_SOON: { label: 'Expiring soon', bg: 'var(--dash-amber-soft)', fg: 'var(--dash-amber-text)', dot: 'var(--dash-amber-dot)' },
  };
  const m = map[status] ?? { label: status, bg: 'var(--dash-gray-soft)', fg: 'var(--dash-gray-text)', dot: 'var(--dash-gray-dot)' };
  return (
    <span className="inline-flex h-[28px] items-center gap-[7px] whitespace-nowrap rounded-full px-[11px] text-[13.5px] font-medium" style={{ backgroundColor: m.bg, color: m.fg }}>
      <span aria-hidden className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: m.dot }} />{m.label}
    </span>
  );
}

/** "192 days left" / "Expires today" / "Expired 49 days ago" with semantic colour. */
export function DaysLeft({ status, daysLeft }: { status: string | null | undefined; daysLeft: number | null | undefined }) {
  if (daysLeft === null || daysLeft === undefined) return <span className="text-[var(--dash-text-secondary)]">—</span>;
  const text = daysLeft < 0 ? `Expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago`
    : daysLeft === 0 ? 'Expires today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
  const color = status === 'EXPIRED' ? 'var(--dash-red-text)' : status === 'EXPIRING_SOON' ? 'var(--dash-amber-text)' : status === 'VALID' ? 'var(--dash-green-text)' : 'var(--dash-text-secondary)';
  return <span className="block max-w-[118px] text-[14px] leading-[18px]" style={{ color }}>{text}</span>;
}

// ── Filter tab ───────────────────────────────────────────────────────────────

export function FilterTab({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick}
      className={`relative flex h-[56px] shrink-0 items-center gap-[7px] px-[3px] text-[14px] 2xl:gap-[8px] 2xl:px-[4px] 2xl:text-[14.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)] ${
        active ? 'font-semibold text-[var(--dash-accent)]' : 'font-medium text-[var(--dash-text-label)] hover:text-[var(--dash-text)]'}`}>
      {label}
      {count > 0 && (
        <span className="inline-flex h-[22px] min-w-[24px] items-center justify-center rounded-[6px] px-[6px] text-[12.5px] font-semibold tabular-nums"
          style={{ backgroundColor: active ? 'var(--dash-red-soft)' : 'var(--dash-gray-soft)', color: active ? 'var(--dash-red-text)' : 'var(--dash-text-label)' }}>
          {count}
        </span>
      )}
      {active && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--dash-accent)]" />}
    </button>
  );
}

// ── Table chrome ─────────────────────────────────────────────────────────────

export const TH = 'h-[46px] px-[7px] py-[6px] text-left leading-[17px] 2xl:px-[12px] text-[13.5px] font-medium text-[var(--dash-text-label)]';
export const TD = 'px-[7px] py-[8px] align-middle 2xl:px-[12px]';

export function EmptyState({ icon: Icon, title, body, children }: { icon: LucideIcon; title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-[8px] px-6 py-16 text-center">
      <span className="mb-[4px] flex h-[44px] w-[44px] items-center justify-center rounded-[11px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
        <Icon aria-hidden className="h-[22px] w-[22px]" strokeWidth={1.75} />
      </span>
      <p className="text-[15px] font-semibold text-[var(--dash-text)]">{title}</p>
      {body && <p className="max-w-[440px] text-[14px] text-[var(--dash-text-secondary)]">{body}</p>}
      {children && <div className="mt-[6px] flex flex-wrap items-center justify-center gap-[8px]">{children}</div>}
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="h-[46px] border-b border-[var(--dash-row-border)] bg-[var(--dash-table-head)]" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-[54px] items-center gap-[16px] border-t border-[var(--dash-row-border)] px-[20px] first:border-t-0">
          <span className="h-[12px] w-[28%] animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" />
          <span className="h-[12px] w-[12%] animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" />
          <span className="h-[12px] w-[10%] animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" />
        </div>
      ))}
    </div>
  );
}
