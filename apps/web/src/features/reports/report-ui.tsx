'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  CalendarDays, Building2, FolderOpen, ChevronDown, ChevronRight, SlidersHorizontal, Printer, FileSpreadsheet,
  Download, Loader2, AlertCircle, ShieldAlert, X,
} from 'lucide-react';
import { HeaderSlot } from '@/components/header-slot';
import { ReportIconTile, type ReportMeta } from './report-catalog';
import {
  PERIOD_LABEL, scopeDays, rangeLabel, scopeQuery, type PeriodPreset, type ReportScope, type ReportOptions,
} from './report-scope';
import { exportPdf, exportXlsx, displayCell, type ExportDoc } from './report-export';

export const CARD = 'rounded-[16px] border border-[#E0E2E6] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]';
const SHELL = 'relative flex h-[46px] min-w-0 items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] bg-white px-[14px] text-[15px] text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)]';
const LABEL = 'mb-[8px] block text-[14.5px] font-medium text-[var(--dash-text-label)]';
export const RED_BTN = 'inline-flex h-[46px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] bg-[var(--dash-accent)] px-[22px] text-[15.5px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:opacity-60';
export const WHITE_BTN = 'inline-flex h-[46px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] border border-[#DDE0E5] bg-white px-[20px] text-[15.5px] font-medium text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-50';

export function deptLabel(scope: ReportScope, opts: ReportOptions | null) {
  if (!scope.dept) return 'All departments';
  if (scope.dept === 'none') return 'No department';
  return opts?.departments.find((d) => d.id === scope.dept)?.name ?? 'Selected department';
}
export function wsLabel(scope: ReportScope, opts: ReportOptions | null) {
  if (!scope.ws) return 'All workspaces';
  return opts?.workspaces.find((w) => w.id === scope.ws)?.name ?? 'Selected workspace';
}

// ── Filter panel (Report Center + Edit filters) ───────────────────────────────
export function ReportFilterPanel({ value, options, onApply, compact = false, onCancel }: {
  value: ReportScope; options: ReportOptions | null; onApply: (s: ReportScope) => void; compact?: boolean; onCancel?: () => void;
}) {
  const [draft, setDraft] = useState<ReportScope>(value);
  const days = scopeDays(draft);
  const wsChoices = useMemo(() => (options?.workspaces ?? []).filter((w) => !draft.dept || (draft.dept === 'none' ? !w.departmentId : w.departmentId === draft.dept)), [options, draft.dept]);
  const pending = JSON.stringify(draft) !== JSON.stringify(value);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onApply(draft); }}
      className={`grid grid-cols-1 items-end gap-[16px] ${compact ? 'md:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)_auto]' : 'md:grid-cols-2 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.05fr)_auto]'}`}>
      <div className="min-w-0">
        <span className={LABEL} id="rf-period">Reporting period</span>
        <div className={SHELL}>
          <CalendarDays aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
          <span className="shrink-0">{PERIOD_LABEL[draft.period]}</span>
          <span aria-hidden className="h-[24px] w-px shrink-0 bg-[#DDE0E5]" />
          <span className="min-w-0 flex-1 truncate tabular-nums text-[var(--dash-text-label)]">{rangeLabel(days.fromYmd, days.toYmd)}</span>
          <ChevronDown aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" />
          <select aria-labelledby="rf-period" value={draft.period} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={(e) => { const p = e.target.value as PeriodPreset; setDraft((d) => ({ ...d, period: p, ...(p === 'custom' ? { from: days.fromYmd, to: days.toYmd } : { from: '', to: '' }) })); }}>
            {(Object.keys(PERIOD_LABEL) as PeriodPreset[]).map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
          </select>
        </div>
        {draft.period === 'custom' && (
          <div className="mt-[8px] flex flex-wrap items-center gap-[8px] text-[14px]">
            <label className="flex items-center gap-[6px]">From <input type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} className="h-[36px] rounded-[8px] border border-[#DDE0E5] px-[8px]" /></label>
            <label className="flex items-center gap-[6px]">To <input type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} className="h-[36px] rounded-[8px] border border-[#DDE0E5] px-[8px]" /></label>
          </div>
        )}
      </div>
      <div className="min-w-0">
        <span className={LABEL} id="rf-dept">Department</span>
        <div className={SHELL}>
          <Building2 aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate">{deptLabel(draft, options)}</span>
          <ChevronDown aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" />
          <select aria-labelledby="rf-dept" value={draft.dept} disabled={!options} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={(e) => { const dept = e.target.value; setDraft((d) => ({ ...d, dept, ws: d.ws && !(options?.workspaces ?? []).some((w) => w.id === d.ws && (!dept || (dept === 'none' ? !w.departmentId : w.departmentId === dept))) ? '' : d.ws })); }}>
            <option value="">All departments</option>
            {options?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            {options?.hasUnlinkedWorkspaces && <option value="none">No department (not linked)</option>}
          </select>
        </div>
      </div>
      <div className="min-w-0">
        <span className={LABEL} id="rf-ws">Workspace</span>
        <div className={SHELL}>
          <FolderOpen aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate">{wsLabel(draft, options)}</span>
          <ChevronDown aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" />
          <select aria-labelledby="rf-ws" value={draft.ws} disabled={!options} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={(e) => setDraft((d) => ({ ...d, ws: e.target.value }))}>
            <option value="">All workspaces</option>
            {wsChoices.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
      </div>
      <div className="flex gap-[10px]">
        {onCancel && <button type="button" onClick={onCancel} className={WHITE_BTN}>Cancel</button>}
        <button type="submit" className={`${RED_BTN} w-full md:w-auto`} aria-describedby={pending ? 'rf-pending' : undefined}>
          <SlidersHorizontal className="h-[18px] w-[18px]" strokeWidth={2} />Apply filters
        </button>
        {pending && <span id="rf-pending" className="sr-only">Filters changed — not applied yet</span>}
      </div>
    </form>
  );
}

// ── Shared individual report layout ───────────────────────────────────────────
export function ReportShell({ meta, scope, options, onScopeChange, buildExport, children }: {
  meta: ReportMeta; scope: ReportScope; options: ReportOptions | null; onScopeChange: (s: ReportScope) => void;
  /** null while loading / failed → export buttons disabled */
  buildExport: (() => ExportDoc | Promise<ExportDoc>) | null;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<'' | 'xlsx' | 'pdf' | 'print'>('');
  const [err, setErr] = useState('');
  const [printDoc, setPrintDoc] = useState<ExportDoc | null>(null);
  const days = scopeDays(scope);
  const backHref = `/reports${scopeQuery(scope)}`;

  useEffect(() => {
    if (!printDoc) return;
    const done = () => setPrintDoc(null);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done); };
  }, [printDoc]);

  async function run(kind: 'xlsx' | 'pdf' | 'print') {
    if (!buildExport || busy) return;
    setBusy(kind); setErr('');
    try { const d = await buildExport(); if (kind === 'print') setPrintDoc(d); else if (kind === 'xlsx') exportXlsx(d); else await exportPdf(d); }
    catch { setErr(`The ${kind === 'xlsx' ? 'Excel file' : kind === 'pdf' ? 'PDF' : 'print view'} could not be created. Your filters are unchanged — try again.`); }
    finally { setBusy(''); }
  }

  return (
    <div className="font-brand flex w-full min-w-0 flex-col text-[var(--dash-text)]">
      <HeaderSlot side="title">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-[14px] text-[clamp(18px,1.6vw,22px)]">
          <Link href={backHref} className="shrink-0 font-bold tracking-[-0.01em] text-[var(--dash-text)] hover:text-[var(--dash-accent)]">Reports</Link>
          <ChevronRight aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-text-secondary)]" />
          <Link href={backHref} className="truncate text-[17px] text-[var(--dash-text-label)] hover:text-[var(--dash-accent)]">Report Center</Link>
        </nav>
      </HeaderSlot>

      <div className="mb-[22px] flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 items-center gap-[18px]">
          <ReportIconTile meta={meta} size={56} />
          <div className="min-w-0">
            <h1 className="text-[clamp(24px,2.2vw,30px)] font-bold leading-[1.15] tracking-[-0.02em]">{meta.title}</h1>
            <p className="mt-[6px] text-[15px] text-[var(--dash-text-secondary)]">RECAFCO · Internal use only</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-[12px]">
          <button type="button" className={WHITE_BTN} disabled={!buildExport || !!busy} onClick={() => void run('print')} aria-busy={busy === 'print'}>
            {busy === 'print' ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Printer className="h-[18px] w-[18px]" strokeWidth={1.75} />}Print
          </button>
          <button type="button" className={WHITE_BTN} disabled={!buildExport || !!busy} onClick={() => void run('xlsx')} aria-busy={busy === 'xlsx'}>
            {busy === 'xlsx' ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <FileSpreadsheet className="h-[18px] w-[18px]" strokeWidth={1.75} />}Excel
          </button>
          <button type="button" className={RED_BTN} disabled={!buildExport || !!busy} onClick={() => void run('pdf')} aria-busy={busy === 'pdf'}>
            {busy === 'pdf' ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Download className="h-[18px] w-[18px]" strokeWidth={2} />}Export PDF
          </button>
        </div>
      </div>
      {err && (
        <div role="alert" className="mb-[14px] flex items-center gap-[10px] rounded-[10px] border border-[var(--ws-crit-border)] bg-[var(--ws-crit-tint)] px-[14px] py-[10px] text-[14px] text-[var(--dash-red-text)]">
          <AlertCircle className="h-[16px] w-[16px]" /><span className="flex-1">{err}</span>
          <button type="button" onClick={() => setErr('')} aria-label="Dismiss"><X className="h-[15px] w-[15px]" /></button>
        </div>
      )}

      <section aria-label="Applied filters" className={`${CARD} mb-[26px] px-[24px] py-[16px]`}>
        <div className="flex flex-wrap items-center gap-x-[28px] gap-y-[10px] text-[16px]">
          <span className="flex items-center gap-[12px]"><CalendarDays aria-hidden className="h-[19px] w-[19px] text-[var(--dash-icon)]" strokeWidth={1.75} /><span className="tabular-nums">{rangeLabel(days.fromYmd, days.toYmd)}</span></span>
          <span aria-hidden className="hidden h-[26px] w-px bg-[#DDE0E5] sm:block" />
          <span className="flex items-center gap-[12px]"><Building2 aria-hidden className="h-[19px] w-[19px] text-[var(--dash-icon)]" strokeWidth={1.75} />{deptLabel(scope, options)}</span>
          <span aria-hidden className="hidden h-[26px] w-px bg-[#DDE0E5] sm:block" />
          <span className="flex items-center gap-[12px]"><FolderOpen aria-hidden className="h-[19px] w-[19px] text-[var(--dash-icon)]" strokeWidth={1.75} />{wsLabel(scope, options)}</span>
          <button type="button" onClick={() => setEditing((v) => !v)} aria-expanded={editing}
            className="ml-auto inline-flex h-[38px] items-center gap-[10px] rounded-[8px] px-[8px] text-[16px] font-medium hover:text-[var(--dash-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
            <SlidersHorizontal aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />Edit filters
            <ChevronDown aria-hidden className={`h-[17px] w-[17px] transition-transform ${editing ? 'rotate-180' : ''}`} />
          </button>
        </div>
        {editing && (
          <div className="mt-[16px] border-t border-[#E5E7EB] pt-[16px]">
            <ReportFilterPanel key={JSON.stringify(scope)} value={scope} options={options} compact onCancel={() => setEditing(false)}
              onApply={(s) => { setEditing(false); onScopeChange(s); }} />
          </div>
        )}
      </section>

      {children}

      {printDoc && <PrintView doc={printDoc} />}
    </div>
  );
}

export function SectionHeading({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="mb-[14px] flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 className="text-[clamp(18px,1.5vw,20px)] font-semibold tracking-[-0.01em]">{title}</h2>
      {right && <span className="text-[15.5px] text-[var(--dash-text-label)]">{right}</span>}
    </div>
  );
}

export function ReportState({ kind, title, body, onRetry }: { kind: 'loading' | 'error' | 'forbidden' | 'empty'; title?: string; body?: string; onRetry?: () => void }) {
  if (kind === 'loading') {
    return (
      <div aria-busy="true" aria-label="Loading report" className={`${CARD} space-y-[14px] p-[24px]`}>
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-[18px] animate-pulse rounded bg-[#EEF0F3]" style={{ width: `${90 - i * 14}%` }} />)}
      </div>
    );
  }
  return (
    <div role={kind === 'empty' ? undefined : 'alert'} className={`${CARD} flex flex-col items-center gap-[8px] px-6 py-14 text-center`}>
      <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
        {kind === 'forbidden' ? <ShieldAlert className="h-[22px] w-[22px]" /> : <AlertCircle className="h-[22px] w-[22px]" />}
      </span>
      <p className="text-[16px] font-semibold">{title ?? (kind === 'forbidden' ? 'You do not have access to this report' : kind === 'error' ? 'The report could not be loaded' : 'Nothing to report')}</p>
      {body && <p className="max-w-[520px] text-[14.5px] text-[var(--dash-text-secondary)]">{body}</p>}
      {onRetry && <button type="button" onClick={onRetry} className={`${WHITE_BTN} mt-[8px] h-[40px]`}>Retry</button>}
    </div>
  );
}

export const TH = 'h-[50px] whitespace-nowrap px-[16px] text-left text-[15px] font-medium text-[var(--dash-text-label)]';
export const TD = 'px-[16px] py-[14px] align-middle text-[15.5px]';

export function StatusDot({ label, tone }: { label: string; tone: 'red' | 'amber' | 'green' | 'gray' | 'blue' | 'purple' }) {
  const t = { red: ['#FCE7E9', '#C51B28', '#E5323E'], amber: ['#FFF1D4', '#96610A', '#E99A18'], green: ['#E5F5ED', '#198C70', '#1FA37F'], gray: ['#EEF1F4', '#4A505C', '#8A909C'], blue: ['#E7EFFA', '#42668D', '#4F7FC0'], purple: ['#EEEBFA', '#6555A0', '#7B6BC4'] }[tone];
  return (
    <span className="inline-flex h-[32px] items-center gap-[8px] whitespace-nowrap rounded-full px-[14px] text-[15px] font-medium" style={{ backgroundColor: t[0], color: t[1] }}>
      <span aria-hidden className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: t[2] }} />{label}
    </span>
  );
}

// ── Print layout (portal into <body>; only this node prints) ──────────────────
function PrintView({ doc }: { doc: ExportDoc }) {
  return createPortal(
    <div className="report-print-root font-brand text-[#1C1D21]">
      <header className="mb-[14px] flex items-center gap-[14px] border-b border-[#E0E2E6] pb-[10px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/recafco-logo.png" alt="RECAFCO" className="h-[38px] w-auto" />
        <div className="flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#626874]">AuditFlow ISO</p>
          <h1 className="text-[20px] font-bold">{doc.title}</h1>
        </div>
        <div className="text-right text-[10.5px] text-[#626874]">
          <p>Generated {displayCell(doc.generatedAt, 'datetime')}</p>
          {doc.snapshotAt && <p>Current snapshot as of {displayCell(doc.snapshotAt, 'datetime')}</p>}
        </div>
      </header>
      <p className="mb-[4px] text-[11px]">{doc.scope.map((s) => `${s.label}: ${s.value}`).join('   ·   ')}</p>
      <p className="mb-[12px] text-[10.5px] text-[#626874]">{doc.contents}</p>
      {doc.summary?.length ? (
        <div className="mb-[14px] grid grid-cols-3 gap-x-[18px] gap-y-[4px] text-[11px]">
          {doc.summary.map((s) => <p key={s.label}><span className="text-[#626874]">{s.label}: </span><strong>{s.value}</strong></p>)}
        </div>
      ) : null}
      {doc.sections.map((sec) => (
        <section key={sec.title} className="mb-[16px] break-inside-auto">
          <h2 className="mb-[2px] text-[13.5px] font-bold">{sec.title}</h2>
          <p className="mb-[6px] text-[9.5px] text-[#626874]">{sec.kind === 'period' ? 'Period activity — recorded events in the selected period' : sec.kind === 'snapshot' ? 'Current snapshot — state when the report was generated' : 'Detailed records'}</p>
          {sec.rows.length === 0 ? <p className="text-[11px] text-[#626874]">{sec.empty ?? 'No records.'}</p> : (
            <table className="w-full border-collapse text-[10.5px]">
              <thead className="table-header-group"><tr>{sec.columns.map((c) => <th key={c.key} className={`border-b border-[#E0E2E6] bg-[#F7F8FA] px-[6px] py-[5px] font-semibold text-[#454B56] ${c.align === 'right' ? 'text-right' : 'text-left'}`}>{c.label}</th>)}</tr></thead>
              <tbody>{sec.rows.map((r, i) => <tr key={i} className="break-inside-avoid">{sec.columns.map((c) => <td key={c.key} className={`border-b border-[#ECEEF2] px-[6px] py-[4px] align-top ${c.align === 'right' ? 'text-right' : ''}`}>{displayCell(r[c.key], c.type)}</td>)}</tr>)}</tbody>
            </table>
          )}
          {sec.note && <p className="mt-[4px] text-[9.5px] text-[#626874]">{sec.note}</p>}
        </section>
      ))}
      <footer className="mt-[10px] border-t border-[#E0E2E6] pt-[6px] text-[9.5px] text-[#626874]">RECAFCO · AuditFlow ISO · Internal use only</footer>
    </div>,
    document.body,
  );
}
