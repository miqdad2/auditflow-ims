'use client';

/**
 * ISO Workspaces listing (Unit 68) — presentation components.
 *
 * Grid and List views render the SAME filtered/sorted collection passed in by
 * the page; no metric is computed here beyond reading workspace-visuals.ts.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowDown, ChevronDown, ChevronRight, CircleAlert, Loader2, MoreHorizontal,
  Settings2, TriangleAlert, UserRound,
} from 'lucide-react';
import type { WorkspaceSummary } from './types';
import {
  metricTone, workspaceHealth, workspaceNumbers, workspaceVisual,
  type WorkspaceHealth, type WorkspaceTone,
} from './workspace-visuals';

// ── Shared atoms ─────────────────────────────────────────────────────────────

const TONE_STYLE: Record<WorkspaceTone, { bg: string; fg: string }> = {
  amber:    { bg: 'var(--tone-amber-bg)',    fg: 'var(--tone-amber-fg)' },
  lavender: { bg: 'var(--tone-lavender-bg)', fg: 'var(--tone-lavender-fg)' },
  blue:     { bg: 'var(--tone-blue-bg)',     fg: 'var(--tone-blue-fg)' },
  teal:     { bg: 'var(--tone-teal-bg)',     fg: 'var(--tone-teal-fg)' },
  rose:     { bg: 'var(--tone-rose-bg)',     fg: 'var(--tone-rose-fg)' },
  gray:     { bg: 'var(--tone-gray-bg)',     fg: 'var(--tone-gray-fg)' },
};

export function WorkspaceIcon({ ws, size }: { ws: Pick<WorkspaceSummary, 'name' | 'department'>; size: 'card' | 'row' }) {
  const { icon: Icon, tone } = workspaceVisual(ws);
  const t = TONE_STYLE[tone];
  const box = size === 'card' ? 'h-[36px] w-[36px] rounded-[9px]' : 'h-[28px] w-[28px] rounded-[7px]';
  const glyph = size === 'card' ? 'h-[19px] w-[19px]' : 'h-[16px] w-[16px]';
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center ${box}`} style={{ backgroundColor: t.bg, color: t.fg }}>
      <Icon className={glyph} strokeWidth={1.75} />
    </span>
  );
}

export function HealthBadge({ health }: { health: WorkspaceHealth }) {
  if (!health.label) return null;
  const tooltip = health.reasons.length > 0 ? `${health.label}: ${health.reasons.join('; ')}` : health.label;
  let style: { bg: string; fg: string };
  let icon: ReactNode;
  if (health.unknown || health.tone === 'neutral') {
    style = { bg: 'var(--dash-gray-soft)', fg: 'var(--dash-gray-text)' };
    icon = <span aria-hidden className="h-[6px] w-[6px] rounded-full" style={{ backgroundColor: 'var(--dash-gray-dot)' }} />;
  } else if (health.tone === 'critical') {
    style = { bg: 'var(--dash-red-soft)', fg: 'var(--dash-red-text)' };
    icon = <CircleAlert aria-hidden className="h-[14px] w-[14px]" strokeWidth={2} />;
  } else {
    style = { bg: 'var(--ws-attn-badge)', fg: 'var(--ws-attn-text)' };
    icon = health.label === 'Setup required'
      ? <Settings2 aria-hidden className="h-[14px] w-[14px]" strokeWidth={2} />
      : <TriangleAlert aria-hidden className="h-[14px] w-[14px]" strokeWidth={2} />;
  }
  return (
    <span title={tooltip}
      className="inline-flex h-[24px] shrink-0 items-center gap-[6px] whitespace-nowrap rounded-full px-[10px] text-[13px] font-medium"
      style={{ backgroundColor: style.bg, color: style.fg }}>
      {icon}
      {health.label}
      {health.reasons.length > 0 && <span className="sr-only"> — {health.reasons.join('; ')}</span>}
    </span>
  );
}

function toneColor(tone: 'critical' | 'warning' | 'none'): string {
  if (tone === 'critical') return 'var(--dash-red-text)';
  if (tone === 'warning') return 'var(--dash-amber-text)';
  return 'var(--dash-text)';
}

const DASH = '—';

// ── Select button (native <select> overlaid for accessibility) ───────────────

export interface SelectOption { value: string; label: string; group?: string }

export function SelectButton({
  icon: Icon, value, options, onChange, ariaLabel, iconOnly = false,
}: {
  icon: LucideIcon; value: string; options: SelectOption[];
  onChange: (v: string) => void; ariaLabel: string;
  /** Compact square control (Unit 72, beside the Task Details panel); the label becomes a tooltip. */
  iconOnly?: boolean;
}) {
  const current = options.find((o) => o.value === value)?.label ?? '';
  const groups: Array<{ name: string | undefined; items: SelectOption[] }> = [];
  for (const o of options) {
    const last = groups[groups.length - 1];
    if (last && last.name === o.group) last.items.push(o);
    else groups.push({ name: o.group, items: [o] });
  }
  return (
    <label title={iconOnly ? `${ariaLabel}: ${current}` : undefined}
      className={`relative flex h-[40px] min-w-0 shrink-0 cursor-pointer items-center rounded-[9px] border border-[var(--dash-border)] bg-[var(--dash-card)] text-[14.5px] text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] ${iconOnly ? 'w-[40px] justify-center' : 'gap-[9px] pl-[13px] pr-[11px]'}`}>
      <Icon aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
      <span className={iconOnly ? 'sr-only' : 'truncate'}>{current}</span>
      {!iconOnly && <ChevronDown aria-hidden className="ml-[14px] h-[16px] w-[16px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />}
      <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        {groups.map((g, i) => g.name
          ? <optgroup key={`${g.name}-${i}`} label={g.name}>{g.items.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>
          : g.items.map((o) => <option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
    </label>
  );
}

// ── Summary strip ────────────────────────────────────────────────────────────

export interface WorkspaceTotals {
  total: number;
  openTasks: number;
  withOpenTasks: number;
  metricsUnavailable: number;
  critical: number;
  needsAttention: number;
  setupRequired: number;
}

function StripIcon({ icon: Icon, amber }: { icon: LucideIcon; amber?: boolean }) {
  return (
    <span aria-hidden className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[9px]"
      style={{ backgroundColor: amber ? 'var(--dash-amber-soft)' : 'var(--dash-icon-box)', color: amber ? 'var(--dash-amber-text)' : 'var(--dash-icon)' }}>
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
    </span>
  );
}

function StripSkeleton() {
  return <span className="inline-block h-[22px] w-[34px] animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" />;
}

export function SummaryStrip({
  totals, loading, icons, onAttention, attentionActive,
}: {
  totals: WorkspaceTotals; loading: boolean;
  icons: { total: LucideIcon; tasks: LucideIcon; attention: LucideIcon };
  onAttention: () => void; attentionActive: boolean;
}) {
  const attention = totals.critical + totals.needsAttention + totals.setupRequired;
  const breakdown: string[] = [];
  if (totals.critical > 0) breakdown.push(`${totals.critical} critical`);
  if (totals.needsAttention > 0 && (totals.critical > 0 || totals.setupRequired > 0)) breakdown.push(`${totals.needsAttention} needs attention`);
  if (totals.setupRequired > 0) breakdown.push(`${totals.setupRequired} setup required`);
  const attentionColor = attention === 0 ? 'var(--dash-text)' : totals.critical > 0 ? 'var(--dash-red-text)' : 'var(--dash-amber-text)';
  const tasksSub = totals.total > 0
    ? `(${totals.withOpenTasks} of ${totals.total} workspace${totals.total === 1 ? '' : 's'}${totals.metricsUnavailable > 0 ? ` · ${totals.metricsUnavailable} unavailable` : ''})`
    : '';

  // Label + supporting text sit inline on wide strips (as in the reference) and
  // stack on narrower ones instead of truncating the supporting text.
  const STACK = 'flex min-w-0 flex-col leading-tight @min-[1400px]:flex-row @min-[1400px]:items-baseline @min-[1400px]:gap-[12px] @max-[859px]:flex-row @max-[859px]:items-baseline @max-[859px]:gap-[8px] @max-[480px]:flex-col @max-[480px]:gap-0';
  const SUB = 'min-w-0 truncate text-[13.5px] text-[var(--dash-text-secondary)] @min-[1400px]:text-[14px]';
  const num = 'text-[26px] font-[650] leading-none tabular-nums tracking-[-0.01em]';
  const label = 'text-[15px] text-[var(--dash-text)]';
  return (
    <section aria-label="Workspace summary"
      className="grid rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)] @min-[860px]:h-[68px] @min-[860px]:grid-cols-[minmax(0,0.95fr)_minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 items-center gap-[14px] px-[20px] py-[14px] @min-[860px]:py-0">
        <StripIcon icon={icons.total} />
        <span className={num}>{loading ? <StripSkeleton /> : totals.total}</span>
        <span className={label}>Total workspaces</span>
      </div>
      <div className="flex min-w-0 items-center gap-[14px] border-t border-[var(--dash-row-border)] px-[20px] py-[14px] @min-[860px]:my-[12px] @min-[860px]:border-l @min-[860px]:border-t-0 @min-[860px]:border-[var(--dash-border)] @min-[860px]:py-0 @min-[860px]:pl-[24px]">
        <StripIcon icon={icons.tasks} />
        <span className={num}>{loading ? <StripSkeleton /> : totals.openTasks}</span>
        <span className={STACK}>
          <span className={`${label} whitespace-nowrap`}>Open tasks</span>
          {!loading && tasksSub && (
            <span className={SUB} title="Workspaces with at least one open task, out of all workspaces you can access">
              {tasksSub}
            </span>
          )}
        </span>
      </div>
      <button type="button" onClick={onAttention} aria-pressed={attentionActive}
        title="Show workspaces that are Critical, Need attention or require setup"
        className="group flex min-w-0 items-center gap-[14px] rounded-b-[12px] border-t border-[var(--dash-row-border)] px-[20px] py-[14px] text-left transition-colors hover:bg-[var(--dash-table-head)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)] @min-[860px]:rounded-b-none @min-[860px]:rounded-r-[12px] @min-[860px]:border-t-0 @min-[860px]:py-0 @min-[860px]:pl-[24px]">
        <span className="flex min-w-0 items-center gap-[14px] @min-[860px]:-ml-[24px] @min-[860px]:h-[44px] @min-[860px]:border-l @min-[860px]:border-[var(--dash-border)] @min-[860px]:pl-[24px]">
          <StripIcon icon={icons.attention} amber />
          <span className={num} style={{ color: loading ? undefined : attentionColor }}>{loading ? <StripSkeleton /> : attention}</span>
          <span className={STACK}>
            <span className={`${label} whitespace-nowrap`}>Needs attention</span>
            {!loading && breakdown.length > 0 && (
              <span className={SUB}>({breakdown.join(' · ')})</span>
            )}
          </span>
        </span>
        <ChevronRight aria-hidden className="ml-auto h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)] transition-transform group-hover:translate-x-[2px]" strokeWidth={1.75} />
      </button>
    </section>
  );
}

// ── Action menu (fixed-position, portalled — never clipped, never navigates) ─

export interface MenuAction {
  key: string; label: string; icon: LucideIcon; onSelect: () => void;
  color?: string; separatorBefore?: boolean;
}

export function WorkspaceMenu({ ws, actions, busy }: { ws: WorkspaceSummary; actions: MenuAction[]; busy?: boolean }) {
  return <ActionMenu name={ws.name} actions={actions} busy={busy} />;
}

/** Generic portalled "…" menu (Unit 71: also used by the workspace Documents register). */
export function ActionMenu({ name, actions, busy }: { name: string; actions: MenuAction[]; busy?: boolean }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); btnRef.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);

  function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (pos) { setPos(null); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const menuH = actions.length * 38 + 12 + actions.filter((a) => a.separatorBefore).length * 9;
    const up = r.bottom + menuH + 8 > window.innerHeight && r.top - menuH - 4 > 0;
    setPos({ top: up ? r.top - menuH - 4 : r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) });
  }

  return (
    <>
      <button ref={btnRef} type="button" onClick={toggle} disabled={busy}
        aria-label={`Actions for ${name}`} aria-haspopup="menu" aria-expanded={pos !== null}
        className="relative z-[2] flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[7px] text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-gray-soft)] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
        {busy ? <Loader2 className="h-[16px] w-[16px] animate-spin" /> : <MoreHorizontal className="h-[18px] w-[18px]" strokeWidth={2} />}
      </button>
      {pos && typeof document !== 'undefined' && createPortal(
        <div ref={menuRef} role="menu" aria-label={`Actions for ${name}`}
          onClick={(e) => e.stopPropagation()}
          className="font-brand fixed z-[60] w-[188px] rounded-[10px] border border-[var(--dash-border)] bg-[var(--dash-card)] py-[6px] shadow-[0_8px_24px_rgba(16,24,40,0.12)]"
          style={{ top: pos.top, right: pos.right }}>
          {actions.map((a) => (
            <div key={a.key}>
              {a.separatorBefore && <div className="mx-[8px] my-[4px] h-px bg-[var(--dash-row-border)]" />}
              <button type="button" role="menuitem"
                onClick={() => { setPos(null); a.onSelect(); }}
                className="flex h-[38px] w-full items-center gap-[10px] px-[12px] text-left text-[14px] transition-colors hover:bg-[var(--dash-table-head)] focus-visible:bg-[var(--dash-table-head)] focus-visible:outline-none"
                style={{ color: a.color ?? 'var(--dash-text)' }}>
                <a.icon aria-hidden className="h-[16px] w-[16px]" strokeWidth={1.75} />
                {a.label}
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

// ── Grid view ────────────────────────────────────────────────────────────────

function OwnerChip({ ws, withLabel }: { ws: WorkspaceSummary; withLabel: boolean }) {
  const name = ws.owner?.fullName?.trim();
  return (
    <span className="flex min-w-0 items-center gap-[8px]">
      <span aria-hidden className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full bg-[var(--dash-gray-soft)] text-[var(--dash-icon)]">
        <UserRound className="h-[14px] w-[14px]" strokeWidth={1.75} />
      </span>
      {withLabel && <span className="shrink-0 text-[13.5px] text-[var(--dash-text-secondary)]">Owner</span>}
      <span className={`truncate text-[var(--dash-text)] ${withLabel ? 'text-[13.5px] font-medium' : 'text-[14.5px]'}`} title={name || undefined}>
        {name || DASH}
      </span>
    </span>
  );
}

const GRID_COLS = 'grid grid-cols-1 gap-[16px] @min-[560px]:grid-cols-2 @min-[900px]:grid-cols-3 @min-[1300px]:grid-cols-4 @min-[1300px]:gap-[18px] @min-[1300px]:gap-y-[17px]';

export function WorkspaceGrid({
  workspaces, menuFor, busyId,
}: {
  workspaces: WorkspaceSummary[];
  menuFor: (ws: WorkspaceSummary) => MenuAction[];
  busyId: string | null;
}) {
  return (
    <ul className={GRID_COLS} aria-label="Workspaces">
      {workspaces.map((ws) => {
        const health = workspaceHealth(ws);
        const n = workspaceNumbers(ws);
        const border = health.tone === 'critical' ? 'var(--ws-crit-border)' : health.tone === 'warning' ? 'var(--ws-attn-border)' : 'var(--dash-border)';
        const footerBg = health.tone === 'critical' ? 'var(--ws-crit-tint)' : health.tone === 'warning' ? 'var(--ws-attn-tint)' : 'var(--ws-footer-bg)';
        const metrics: Array<{ key: string; value: number | null; label: string; color: string }> = [
          { key: 'tasks',  value: n.openTasks,    label: 'Open tasks',         color: toneColor(metricTone(ws, 'tasks')) },
          { key: 'docs',   value: n.approvedDocs, label: 'Approved documents', color: 'var(--dash-text)' },
          { key: 'issues', value: n.openIssues,   label: 'Open issues',        color: toneColor(metricTone(ws, 'issues')) },
        ];
        return (
          <li key={ws.id}
            className="@container group relative flex flex-col overflow-hidden rounded-[12px] border bg-[var(--dash-card)] transition-shadow hover:shadow-[0_2px_10px_rgba(16,24,40,0.07)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)]"
            style={{ borderColor: border }}>
            {/* Top: icon · name · menu. The name link stretches over the whole card. */}
            {/* Fixed two-line name area keeps metrics aligned across a row (as in the reference). */}
            <div className="flex min-h-[52px] items-center gap-[12px] pl-[16px] pr-[10px] pt-[6px]">
              <WorkspaceIcon ws={ws} size="card" />
              <h3 className="min-w-0 flex-1 text-[16px] font-semibold leading-[20px] text-[var(--dash-text)]">
                <Link href={`/workspaces/${ws.id}`} className="outline-none after:absolute after:inset-0 after:z-[1] after:content-['']">
                  {ws.name}
                </Link>
              </h3>
              <WorkspaceMenu ws={ws} actions={menuFor(ws)} busy={busyId === ws.id} />
            </div>
            {/* Middle: three metrics */}
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_minmax(0,1fr)] px-[6px] pb-[5px] pt-[5px] @max-[359px]:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_minmax(0,1fr)] @max-[359px]:px-[2px]">
              {metrics.map((m, i) => (
                <div key={m.key} className={`flex min-w-0 flex-col-reverse items-center justify-end px-[4px] text-center ${i > 0 ? 'border-l border-[var(--dash-row-border)]' : ''}`}>
                  <dt className="mt-[2px] whitespace-nowrap text-[13px] leading-[16px] text-[var(--dash-text-secondary)] @max-[359px]:text-[12px] @max-[300px]:whitespace-normal">{m.label}</dt>
                  <dd className="text-[22px] font-semibold leading-[26px] tabular-nums" style={{ color: m.value === null ? 'var(--dash-text-secondary)' : m.color }}>
                    {m.value === null ? DASH : m.value}
                  </dd>
                </div>
              ))}
            </dl>
            {/* Footer: owner · health */}
            <div className="mt-auto flex h-[40px] items-center gap-[8px] border-t px-[16px]"
              style={{ backgroundColor: footerBg, borderColor: health.tone === 'none' || health.tone === 'neutral' ? 'var(--dash-row-border)' : border }}>
              <OwnerChip ws={ws} withLabel />
              <span className="relative z-[2] ml-auto"><HealthBadge health={health} /></span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ── List view ────────────────────────────────────────────────────────────────

export type ListSortKey = 'NAME' | 'MOST_TASKS';

export function WorkspaceTable({
  workspaces, menuFor, busyId, sortMode, onSort, onOpen,
}: {
  workspaces: WorkspaceSummary[];
  menuFor: (ws: WorkspaceSummary) => MenuAction[];
  busyId: string | null;
  sortMode: string;
  onSort: (key: ListSortKey) => void;
  onOpen: (ws: WorkspaceSummary) => void;
}) {
  const th = 'h-[40px] px-[16px] text-[14px] font-medium text-[var(--dash-text-label)] whitespace-nowrap';
  const sortHead = (key: ListSortKey, label: string, align: 'left' | 'center') => {
    const active = sortMode === key;
    return (
      <th scope="col" className={`${th} ${align === 'center' ? 'text-center' : 'text-left'}`}
        aria-sort={active ? (key === 'NAME' ? 'ascending' : 'descending') : 'none'}>
        <button type="button" onClick={() => onSort(key)}
          title={key === 'NAME' ? 'Sort by name (A–Z)' : 'Sort by most open tasks'}
          className={`inline-flex items-center gap-[6px] rounded-[4px] outline-none hover:text-[var(--dash-text)] focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] ${active ? 'font-semibold text-[var(--dash-text)]' : ''}`}>
          {label}
          {active && <ArrowDown aria-hidden className="h-[15px] w-[15px]" strokeWidth={2} />}
        </button>
      </th>
    );
  };

  return (
    <div className="relative overflow-x-auto rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)]">
      <table className="w-full min-w-[680px] table-fixed border-collapse">
        <colgroup>
          <col className="w-[39%]" />
          <col className="w-[13%]" />
          <col className="w-[14%]" />
          <col className="w-[13%]" />
          <col />
          <col className="w-[52px]" />
          <col className="w-[48px]" />
        </colgroup>
        <thead className="bg-[var(--dash-table-head)]">
          <tr className="border-b border-[var(--dash-row-border)]">
            {sortHead('NAME', 'Workspace', 'left')}
            {sortHead('MOST_TASKS', 'Open tasks', 'center')}
            <th scope="col" className={`${th} text-center`}>Approved documents</th>
            <th scope="col" className={`${th} text-center`}>Open issues</th>
            <th scope="col" className={`${th} text-left`}>Owner</th>
            <th scope="col" className={th}><span className="sr-only">Actions</span></th>
            <th scope="col" className={th}><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody>
          {workspaces.map((ws) => {
            const health = workspaceHealth(ws);
            const n = workspaceNumbers(ws);
            const tint = health.tone === 'critical' ? 'var(--ws-crit-tint)' : health.tone === 'warning' ? 'var(--ws-attn-tint)' : undefined;
            const accent = health.tone === 'critical' ? 'var(--dash-red-dot)' : health.tone === 'warning' ? 'var(--dash-amber-dot)' : undefined;
            // Non-zero counts semibold; zeros and unavailable values recede (reference styling).
            const num = (v: number | null, color = 'var(--dash-text)') => (
              <td className={`px-[16px] text-center text-[15px] tabular-nums ${v ? 'font-semibold' : ''}`}
                style={{ color: v === null || v === 0 ? 'var(--dash-text-secondary)' : color }}>
                {v === null ? DASH : v}
              </td>
            );
            const tasksTone = metricTone(ws, 'tasks');
            return (
              <tr key={ws.id} onClick={() => onOpen(ws)}
                className="h-[43px] cursor-pointer border-t border-[var(--dash-row-border)] transition-colors first:border-t-0 hover:bg-[var(--dash-table-head)]"
                style={{ backgroundColor: tint }}>
                <td className="px-[16px]" style={accent ? { boxShadow: `inset 3px 0 0 ${accent}` } : undefined}>
                  <span className="flex min-w-0 items-center gap-[14px]">
                    <WorkspaceIcon ws={ws} size="row" />
                    <Link href={`/workspaces/${ws.id}`} onClick={(e) => e.stopPropagation()}
                      className="min-w-0 truncate text-[15px] font-medium text-[var(--dash-text)] outline-none hover:underline focus-visible:underline" title={ws.name}>
                      {ws.name}
                    </Link>
                    <span className="ml-[10px] shrink-0"><HealthBadge health={health} /></span>
                  </span>
                </td>
                {num(n.openTasks, tasksTone === 'none' ? 'var(--dash-text)' : toneColor(tasksTone))}
                {num(n.approvedDocs)}
                {num(n.openIssues, toneColor(metricTone(ws, 'issues')))}
                <td className="px-[16px]"><OwnerChip ws={ws} withLabel={false} /></td>
                <td className="px-[8px]" onClick={(e) => e.stopPropagation()}>
                  <span className="flex justify-center"><WorkspaceMenu ws={ws} actions={menuFor(ws)} busy={busyId === ws.id} /></span>
                </td>
                <td className="pr-[16px] text-right">
                  <ChevronRight aria-hidden className="ml-auto h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Loading / empty / error ──────────────────────────────────────────────────

function Bar({ w, h = 12 }: { w: number | string; h?: number }) {
  return <span className="block animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" style={{ width: w, height: h }} />;
}

export function GridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul className={GRID_COLS} aria-busy="true" aria-label="Loading workspaces">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex h-[146px] flex-col overflow-hidden rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)]">
          <div className="flex items-center gap-[12px] px-[16px] pt-[10px]">
            <span className="h-[36px] w-[36px] animate-pulse rounded-[9px] bg-[var(--dash-gray-soft)]" />
            <Bar w="55%" h={14} />
          </div>
          <div className="flex flex-1 items-center justify-around px-[16px]">
            <Bar w={36} h={20} /><Bar w={36} h={20} /><Bar w={36} h={20} />
          </div>
          <div className="flex h-[40px] items-center border-t border-[var(--dash-row-border)] bg-[var(--ws-footer-bg)] px-[16px]"><Bar w={110} /></div>
        </li>
      ))}
    </ul>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)]" aria-busy="true" aria-label="Loading workspaces">
      <div className="h-[40px] border-b border-[var(--dash-row-border)] bg-[var(--dash-table-head)]" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-[43px] items-center gap-[14px] border-t border-[var(--dash-row-border)] px-[16px] first:border-t-0">
          <span className="h-[28px] w-[28px] animate-pulse rounded-[7px] bg-[var(--dash-gray-soft)]" />
          <Bar w="28%" />
        </div>
      ))}
    </div>
  );
}

export function StatePanel({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-[8px] rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)] px-6 py-16 text-center">
      <span className="mb-[4px] flex h-[44px] w-[44px] items-center justify-center rounded-[11px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
        <Icon aria-hidden className="h-[22px] w-[22px]" strokeWidth={1.75} />
      </span>
      <p className="text-[15px] font-semibold text-[var(--dash-text)]">{title}</p>
      {body && <p className="max-w-[420px] text-[14px] text-[var(--dash-text-secondary)]">{body}</p>}
      {action && <div className="mt-[8px]">{action}</div>}
    </div>
  );
}
