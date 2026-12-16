'use client';

/**
 * Workspace Activity tab (Unit 75). Read-only view of the workspace's recorded audit events.
 *
 * Data: GET /workspaces/:id/activity?paged=1 — the server applies the existing role tiers
 * (elevated + workspace MANAGER/OWNER: full workspace history; MEMBER/VIEWER: activity relevant
 * to them) and the filters (q, entityType, from/to, order) over the whole authorised history,
 * with keyset pagination on (createdAt, id). Days, times and date filters use Asia/Kuwait.
 * Events are only de-duplicated by event id (pagination overlap), never by text or time.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Search, X, SlidersHorizontal, CalendarDays, ChevronDown, ChevronUp, ChevronRight, RefreshCw, Download,
  Plus, ArrowRightLeft, Upload, Pencil, Trash2, UserPlus, UserMinus, UserCog, CircleCheck, Undo2, Archive,
  History, SquareCheck, FileText, AlertTriangle, File, Monitor, ArrowDownWideNarrow, ArrowUpNarrowWide, Loader2,
  AlertCircle, ShieldAlert, SearchX, Cog,
} from 'lucide-react';
import { apiGet, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { SelectButton } from './workspace-listing';
import { MemberAvatar } from './workspace-members-ui';
import type { WorkspaceActivityEntry } from './types';

export interface ActivityViewState {
  search: string;
  type: string;
  dateMode: 'all' | 'today' | '7d' | '30d' | 'date';
  date: string; // yyyy-mm-dd (Kuwait) when dateMode === 'date'
  order: 'desc' | 'asc';
}
export const DEFAULT_ACTIVITY_VIEW: ActivityViewState = { search: '', type: 'all', dateMode: 'all', date: '', order: 'desc' };

interface Props {
  workspaceId: string;
  workspaceName: string;
  view: ActivityViewState;
  onViewChange: (v: ActivityViewState) => void;
  /** Full workspace history (elevated / workspace manager / owner) vs. personally relevant activity. */
  fullHistory: boolean;
  canExport: boolean;
  /** Live update signal from the workspace socket (new activity recorded). */
  stale: boolean;
  onStaleCleared: () => void;
  onView: (e: WorkspaceActivityEntry) => void;
}

const PAGE = 50;
const EXPORT_CAP = 5000;
const KW = 3 * 3600_000; // Asia/Kuwait UTC+3, no DST
const DAY = 86_400_000;
const kwYmd = (iso: string | number) => new Date(new Date(iso).getTime() + KW).toISOString().slice(0, 10);
const kwStart = (ymd: string) => new Date(`${ymd}T00:00:00+03:00`);
const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const FULL = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', dateStyle: 'full', timeStyle: 'medium' });
const DAY_PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const SHORT = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
function dayHeading(ymd: string) {
  const p = Object.fromEntries(DAY_PARTS.formatToParts(new Date(`${ymd}T00:00:00Z`)).map((x) => [x.type, x.value]));
  return `${p.weekday}, ${p.day} ${p.month} ${p.year}`;
}

// ── Presentation of recorded actions / entity types (meaning unchanged) ─────────
type Look = { label: string; icon: LucideIcon; bg: string; fg: string };
const val = (o: unknown, k: string) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined);
const isFileEvent = (e: WorkspaceActivityEntry) => !!(val(e.newValue, 'attachmentId') || val(e.newValue, 'fileName') || val(e.previousValue, 'fileName'));
export function describeAction(e: WorkspaceActivityEntry): Look {
  switch (e.action) {
    case 'CREATED':           return { label: 'Created', icon: Plus, bg: '#E3F3EB', fg: '#198C70' };
    case 'STATUS_CHANGED':    return { label: 'Changed status', icon: ArrowRightLeft, bg: '#EEEBFA', fg: '#6555A0' };
    case 'UPLOADED':          return { label: 'Uploaded file', icon: Upload, bg: '#E7EFFA', fg: '#42668D' };
    case 'DOWNLOADED':        return { label: 'Downloaded file', icon: Download, bg: '#EEF1F4', fg: '#4A505C' };
    case 'UPDATED':           return { label: isFileEvent(e) ? 'Updated file details' : 'Updated', icon: Pencil, bg: '#FFF1D4', fg: '#96610A' };
    case 'DELETED':           return { label: isFileEvent(e) ? 'Deleted file' : 'Deleted', icon: Trash2, bg: '#FCECEE', fg: '#C03A52' };
    case 'MEMBER_ADDED':      return { label: 'Added member', icon: UserPlus, bg: '#E7EFFA', fg: '#42668D' };
    case 'MEMBER_REMOVED':    return { label: 'Removed member', icon: UserMinus, bg: '#FCECEE', fg: '#C03A52' };
    case 'MEMBER_UPDATED':    return { label: 'Changed workspace role', icon: UserCog, bg: '#EEEBFA', fg: '#6555A0' };
    case 'VERIFIED':          return { label: 'Verified', icon: CircleCheck, bg: '#E3F3EB', fg: '#198C70' };
    case 'REJECTED':          return { label: 'Returned', icon: Undo2, bg: '#FFF1D4', fg: '#96610A' };
    case 'CLOSED':            return { label: 'Closed', icon: CircleCheck, bg: '#EEF1F4', fg: '#4A505C' };
    case 'ARCHIVED':          return { label: 'Archived', icon: Archive, bg: '#EEF1F4', fg: '#4A505C' };
    case 'TASK_PERMANENTLY_DELETED':
    case 'TASK_LIST_PERMANENTLY_DELETED':
                              return { label: 'Permanently deleted', icon: Trash2, bg: '#FCECEE', fg: '#C03A52' };
    default: {
      const t = e.action.toLowerCase().replace(/_/g, ' ');
      return { label: t.charAt(0).toUpperCase() + t.slice(1), icon: History, bg: '#EEF1F4', fg: '#4A505C' };
    }
  }
}
const TYPE_UI: Record<string, { label: string; icon: LucideIcon }> = {
  TASK: { label: 'Task', icon: SquareCheck }, DOCUMENT: { label: 'Document', icon: FileText },
  NCR_CAPA: { label: 'Issue', icon: AlertTriangle }, PAGE: { label: 'Page', icon: File }, PROJECT: { label: 'Workspace', icon: Monitor },
};
export const typeLabel = (t: string) => TYPE_UI[t]?.label ?? t.charAt(0) + t.slice(1).toLowerCase().replace(/_/g, ' ');
/** Recorded item name; entityTitle is null when the entity no longer exists in this workspace. */
export function itemName(e: WorkspaceActivityEntry): { text: string; gone: boolean } {
  if (e.entityTitle) return { text: e.entityTitle, gone: false };
  const rec = val(e.newValue, 'title') ?? val(e.newValue, 'name') ?? val(e.previousValue, 'title') ?? val(e.previousValue, 'name');
  return { text: typeof rec === 'string' && rec ? rec : 'Unavailable item', gone: true };
}
export const canViewEntry = (e: WorkspaceActivityEntry) => !!e.entityId && !!e.entityTitle && ['TASK', 'DOCUMENT', 'NCR_CAPA', 'PROJECT'].includes(e.entityType);

// ── CSV (UTF-8, quoted, formula-safe) ─────────────────────────────────────────
function csvCell(v: unknown) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return `"${s.replace(/"/g, '""')}"`;
}

function rangeFor(v: ActivityViewState): { from?: string; to?: string } {
  const today = kwYmd(Date.now());
  if (v.dateMode === 'today') return { from: kwStart(today).toISOString() };
  if (v.dateMode === '7d') return { from: new Date(kwStart(today).getTime() - 6 * DAY).toISOString() };
  if (v.dateMode === '30d') return { from: new Date(kwStart(today).getTime() - 29 * DAY).toISOString() };
  if (v.dateMode === 'date' && v.date) return { from: kwStart(v.date).toISOString(), to: new Date(kwStart(v.date).getTime() + DAY).toISOString() };
  return {};
}

type PageResult = { items: WorkspaceActivityEntry[]; nextCursor: string | null; hasMore: boolean };
const WHITE_BTN = 'inline-flex h-[44px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[18px] text-[15.5px] font-medium text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-60';
const RED_BTN = 'inline-flex h-[44px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] bg-[var(--dash-accent)] px-[20px] text-[15.5px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:opacity-60';
const TH = 'h-[48px] whitespace-nowrap px-[12px] text-left text-[15px] font-medium text-[var(--dash-text-label)]';

export function WorkspaceActivityTab({ workspaceId, workspaceName, view, onViewChange, fullHistory, canExport, stale, onStaleCleared, onView }: Props) {
  const { token } = useAuth();
  const [searchInput, setSearchInput] = useState(view.search);
  const [items, setItems]       = useState<WorkspaceActivityEntry[]>([]);
  const [cursor, setCursor]     = useState<string | null>(null);
  const [hasMore, setHasMore]   = useState(false);
  const [loading, setLoading]   = useState(true);
  const [more, setMore]         = useState(false);
  const [moreError, setMoreError] = useState('');
  const [error, setError]       = useState<'none' | 'forbidden' | 'failed'>('none');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const seq = useRef(0);
  const dateRef = useRef<HTMLInputElement>(null);
  const [todayYmd] = useState(() => kwYmd(Date.now()));

  const set = useCallback((patch: Partial<ActivityViewState>) => { setLoading(true); onViewChange({ ...view, ...patch }); }, [view, onViewChange]);

  // Debounced search → server query
  useEffect(() => {
    if (searchInput === view.search) return;
    const t = setTimeout(() => set({ search: searchInput }), 300);
    return () => clearTimeout(t);
  }, [searchInput, view.search, set]);

  const buildParams = useCallback((v: ActivityViewState, take: number, cur: string | null) => {
    const p = new URLSearchParams({ paged: '1', take: String(take), order: v.order });
    if (v.search.trim()) p.set('q', v.search.trim());
    if (v.type !== 'all') p.set('entityType', v.type);
    const r = rangeFor(v);
    if (r.from) p.set('from', r.from);
    if (r.to) p.set('to', r.to);
    if (cur) p.set('cursor', cur);
    return p;
  }, []);

  const fetchFirst = useCallback(async () => {
    if (!token) return;
    const mine = ++seq.current;
    try {
      const r = await apiGet<PageResult>(`/workspaces/${workspaceId}/activity?${buildParams(view, PAGE, null)}`, token);
      if (mine !== seq.current) return; // stale (filters changed meanwhile)
      setItems(r.items); setCursor(r.nextCursor); setHasMore(r.hasMore); setError('none'); setMoreError('');
      onStaleCleared();
    } catch (err) {
      if (mine !== seq.current) return;
      setError(err instanceof ApiError && err.statusCode === 403 ? 'forbidden' : 'failed');
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [token, workspaceId, view, buildParams, onStaleCleared]);

  useEffect(() => { void fetchFirst(); }, [fetchFirst]);
  const refresh = () => { if (loading) return; setLoading(true); void fetchFirst(); };

  async function loadMore() {
    if (!token || !cursor || more) return;
    setMore(true); setMoreError('');
    const mine = seq.current;
    try {
      const r = await apiGet<PageResult>(`/workspaces/${workspaceId}/activity?${buildParams(view, PAGE, cursor)}`, token);
      if (mine !== seq.current) return;
      setItems((prev) => { const ids = new Set(prev.map((e) => e.id)); return [...prev, ...r.items.filter((e) => !ids.has(e.id))]; });
      setCursor(r.nextCursor); setHasMore(r.hasMore);
    } catch {
      setMoreError('Older activity could not be loaded. Try again.');
    } finally { setMore(false); }
  }

  async function exportCsv() {
    if (!token || exporting) return;
    setExporting(true); setExportMsg(null);
    try {
      const all: WorkspaceActivityEntry[] = []; const seen = new Set<string>();
      let cur: string | null = null; let more_ = true;
      while (more_ && all.length < EXPORT_CAP) {
        const r: PageResult = await apiGet<PageResult>(`/workspaces/${workspaceId}/activity?${buildParams(view, 100, cur)}`, token);
        for (const e of r.items) if (!seen.has(e.id)) { seen.add(e.id); all.push(e); }
        cur = r.nextCursor; more_ = r.hasMore && !!cur;
      }
      const rows = all.slice(0, EXPORT_CAP);
      const header = ['Date', 'Time (Kuwait)', 'Activity', 'Type', 'Item', 'File', 'Performed by', 'Event ID'];
      const lines = [header.map(csvCell).join(',')];
      for (const e of rows) {
        const fileName = val(e.newValue, 'fileName') ?? val(e.previousValue, 'fileName') ?? '';
        lines.push([kwYmd(e.createdAt), TIME.format(new Date(e.createdAt)), describeAction(e).label, typeLabel(e.entityType),
          itemName(e).text, fileName, e.actor?.fullName ?? 'System', e.id].map(csvCell).join(','));
      }
      const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = workspaceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
      a.href = url; a.download = `auditflow-${slug}-activity-${kwYmd(Date.now())}.csv`; a.click();
      URL.revokeObjectURL(url);
      const capped = more_ || all.length > EXPORT_CAP;
      setExportMsg({ ok: true, text: capped
        ? `Exported the first ${EXPORT_CAP.toLocaleString('en-GB')} matching events. Narrow the date or type filter to export the rest.`
        : `Exported ${rows.length.toLocaleString('en-GB')} ${rows.length === 1 ? 'event' : 'events'}${filtersActive ? ' matching the current filters' : ''}.` });
    } catch {
      setExportMsg({ ok: false, text: 'The activity log could not be exported. Your filters are unchanged — try again.' });
    } finally { setExporting(false); }
  }

  // Group by Kuwait calendar day; order follows the server order (desc or asc) within and across groups.
  const groups = useMemo(() => {
    const out: Array<{ key: string; items: WorkspaceActivityEntry[] }> = [];
    for (const e of items) {
      const k = kwYmd(e.createdAt);
      const g = out[out.length - 1];
      if (g && g.key === k) g.items.push(e); else out.push({ key: k, items: [e] });
    }
    return out;
  }, [items]);

  const filtersActive = !!view.search.trim() || view.type !== 'all' || view.dateMode !== 'all';
  const clearFilters = () => { setSearchInput(''); setLoading(true); onViewChange({ ...DEFAULT_ACTIVITY_VIEW, order: view.order }); };
  const dateLabel = view.dateMode === 'all' ? 'All dates' : view.dateMode === 'today' ? 'Today' : view.dateMode === '7d' ? 'Last 7 days' : view.dateMode === '30d' ? 'Last 30 days' : view.date ? SHORT.format(new Date(`${view.date}T00:00:00Z`)) : 'Specific date';

  return (
    <div className="font-brand flex w-full min-w-0 flex-col bg-[var(--dash-bg)] px-4 pb-8 pt-[24px] text-[var(--dash-text)] sm:px-6 lg:px-8">
      {/* Heading */}
      <div className="mb-[22px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-[26px] font-bold tracking-[-0.02em]">Workspace activity</h2>
          <p className="mt-[4px] text-[15.5px] text-[var(--dash-text-secondary)]">
            Track changes to tasks, files and workspace settings in {workspaceName}.
            {!fullHistory && <span> You see activity on your own work and on tasks assigned to you.</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[12px]">
          <button type="button" onClick={refresh} disabled={loading} className={WHITE_BTN}>
            <RefreshCw className={`h-[18px] w-[18px] ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />Refresh
          </button>
          {canExport && error === 'none' && (
            <button type="button" onClick={() => void exportCsv()} disabled={exporting || loading} className={RED_BTN} aria-busy={exporting}>
              {exporting ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Download className="h-[18px] w-[18px]" strokeWidth={2} />}
              {exporting ? 'Exporting…' : 'Export log'}
            </button>
          )}
        </div>
      </div>

      {exportMsg && (
        <div role={exportMsg.ok ? 'status' : 'alert'} className={`mb-[14px] flex items-start gap-[10px] rounded-[10px] border px-[14px] py-[10px] text-[14px] ${exportMsg.ok ? 'border-[var(--dash-border)] bg-white text-[var(--dash-text-label)]' : 'border-[var(--ws-crit-border)] bg-[var(--ws-crit-tint)] text-[var(--dash-red-text)]'}`}>
          <span className="flex-1">{exportMsg.text}</span>
          <button type="button" onClick={() => setExportMsg(null)} aria-label="Dismiss"><X className="h-[15px] w-[15px]" /></button>
        </div>
      )}
      {stale && !loading && error === 'none' && (
        <div role="status" className="mb-[14px] flex items-center gap-[10px] rounded-[10px] border border-[var(--dash-border)] bg-white px-[14px] py-[10px] text-[14px] text-[var(--dash-text-label)]">
          <History className="h-[16px] w-[16px] text-[var(--dash-icon)]" />
          <span className="flex-1">New activity has been recorded in {workspaceName}.</span>
          <button type="button" onClick={refresh} className="font-semibold text-[var(--dash-accent)] hover:underline">Refresh</button>
        </div>
      )}

      {error !== 'none' ? (
        <div role="alert" className="flex flex-col items-center gap-[8px] rounded-[16px] border border-[var(--dash-border)] bg-white px-6 py-16 text-center">
          <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
            {error === 'forbidden' ? <ShieldAlert className="h-[22px] w-[22px]" /> : <AlertCircle className="h-[22px] w-[22px]" />}
          </span>
          <p className="text-[16px] font-semibold">{error === 'forbidden' ? 'You do not have access to this activity' : 'Activity could not be loaded'}</p>
          {error === 'failed' && <button type="button" onClick={refresh} className={`${WHITE_BTN} mt-[8px] h-[40px]`}>Retry</button>}
        </div>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-[16px] border border-[var(--dash-border)] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-[12px] px-[20px] py-[14px] sm:px-[24px]">
            <label className="flex h-[44px] w-full min-w-0 items-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[14px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:w-[300px] xl:w-[400px]">
              <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
              <input type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search by person or item" aria-label="Search by person or item"
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--dash-text-secondary)]" />
              {searchInput && <button type="button" onClick={() => { setSearchInput(''); set({ search: '' }); }} aria-label="Clear search" className="text-[var(--dash-icon)]"><X className="h-[16px] w-[16px]" /></button>}
            </label>
            <div className="[&>label]:h-[44px]">
              <SelectButton icon={SlidersHorizontal} ariaLabel="Filter by type" value={view.type} onChange={(v) => set({ type: v })}
                options={[{ value: 'all', label: 'All types' }, { value: 'TASK', label: 'Tasks' }, { value: 'DOCUMENT', label: 'Documents' }, { value: 'NCR_CAPA', label: 'Issues & Actions' }, { value: 'PAGE', label: 'Pages' }, { value: 'PROJECT', label: 'Workspace' }]} />
            </div>
            <label className="relative flex h-[44px] min-w-0 shrink-0 cursor-pointer items-center gap-[9px] rounded-[9px] border border-[var(--dash-border)] bg-white pl-[13px] pr-[11px] text-[14.5px] hover:border-[var(--border-strong)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)]">
              <CalendarDays aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" strokeWidth={1.75} />
              <span className="truncate">{dateLabel}</span>
              <ChevronDown aria-hidden className="ml-[14px] h-[16px] w-[16px] text-[var(--dash-icon)]" strokeWidth={1.75} />
              <select aria-label="Filter by date" value={view.dateMode}
                onChange={(e) => {
                  const m = e.target.value as ActivityViewState['dateMode'];
                  if (m === 'date') { set({ dateMode: 'date', date: view.date || kwYmd(Date.now()) }); setTimeout(() => { try { dateRef.current?.showPicker(); } catch { dateRef.current?.focus(); } }, 0); }
                  else set({ dateMode: m });
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                <option value="all">All dates</option>
                <option value="today">Today</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
                <option value="date">{view.dateMode === 'date' && view.date ? `${SHORT.format(new Date(`${view.date}T00:00:00Z`))} (choose another)` : 'Specific date…'}</option>
              </select>
              <input ref={dateRef} type="date" aria-label="Choose a date" value={view.date} max={todayYmd} tabIndex={-1}
                onChange={(e) => { if (e.target.value) set({ dateMode: 'date', date: e.target.value }); }}
                className="pointer-events-none absolute bottom-0 left-[13px] h-px w-px opacity-0" />
            </label>
            {filtersActive && (
              <button type="button" onClick={clearFilters} className="h-[40px] rounded-[8px] px-[8px] text-[15.5px] font-medium text-[var(--dash-accent)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">Clear filters</button>
            )}
            <div className="ml-auto [&>label]:h-[44px]">
              <SelectButton icon={view.order === 'desc' ? ArrowDownWideNarrow : ArrowUpNarrowWide} ariaLabel="Sort activity" value={view.order} onChange={(v) => set({ order: v as 'asc' | 'desc' })}
                options={[{ value: 'desc', label: 'Newest first' }, { value: 'asc', label: 'Oldest first' }]} />
            </div>
          </div>

          <div className="relative overflow-x-auto border-t border-[var(--dash-row-border)]">
            {loading && items.length === 0 ? (
              <div aria-busy="true" aria-label="Loading activity" className="divide-y divide-[var(--dash-row-border)]">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="flex items-center gap-[24px] px-[24px] py-[14px]">
                    <span className="h-[13px] w-[44px] animate-pulse rounded bg-[#EEF0F3]" />
                    <span className="h-[28px] w-[28px] animate-pulse rounded-full bg-[#EEF0F3]" />
                    <span className="h-[13px] w-[18%] animate-pulse rounded bg-[#EEF0F3]" />
                    <span className="h-[13px] w-[12%] animate-pulse rounded bg-[#EEF0F3]" />
                    <span className="h-[13px] w-[14%] animate-pulse rounded bg-[#EEF0F3]" />
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-[8px] px-6 py-14 text-center">
                <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
                  {filtersActive ? <SearchX className="h-[22px] w-[22px]" /> : <History className="h-[22px] w-[22px]" />}
                </span>
                <p className="text-[16px] font-semibold">{filtersActive ? 'No matching activity.' : 'No activity recorded yet.'}</p>
                <p className="text-[14.5px] text-[var(--dash-text-secondary)]">{filtersActive ? 'No recorded event matches the current search and filters.' : 'Changes to this workspace will appear here.'}</p>
                {filtersActive && <button type="button" onClick={clearFilters} className={`${WHITE_BTN} mt-[8px] h-[40px]`}><X className="h-[15px] w-[15px]" />Clear filters</button>}
              </div>
            ) : (
              <table className="w-full min-w-[920px] border-collapse">
                <thead className="bg-[var(--dash-table-head)]">
                  <tr className="border-b border-[var(--dash-row-border)]">
                    <th scope="col" className={`${TH} w-[150px] pl-[28px]`} aria-sort={view.order === 'desc' ? 'descending' : 'ascending'}>
                      <button type="button" onClick={() => set({ order: view.order === 'desc' ? 'asc' : 'desc' })}
                        className="inline-flex items-center gap-[8px] rounded hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
                        title={view.order === 'desc' ? 'Newest first — click for oldest first' : 'Oldest first — click for newest first'}>
                        Time{view.order === 'desc' ? <ChevronDown className="h-[16px] w-[16px]" /> : <ChevronUp className="h-[16px] w-[16px]" />}
                      </button>
                    </th>
                    <th scope="col" className={`${TH} w-[27%]`}>Activity</th>
                    <th scope="col" className={`${TH} w-[16%]`}>Type</th>
                    <th scope="col" className={`${TH} w-[16%]`}>Item</th>
                    <th scope="col" className={TH}>Performed by</th>
                    <th scope="col" className="w-[96px]"><span className="sr-only">View</span></th>
                  </tr>
                </thead>
                {groups.map((g, gi) => {
                  const open = !collapsed.has(g.key);
                  const partial = hasMore && gi === groups.length - 1;
                  return (
                    <tbody key={g.key} className="border-b border-[var(--dash-row-border)] last:border-b-0">
                      <tr>
                        <td colSpan={6} className="p-0">
                          <button type="button" onClick={() => setCollapsed((p) => { const n = new Set(p); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}
                            aria-expanded={open} className="flex h-[48px] w-full items-center gap-[12px] pl-[24px] pr-[28px] text-left hover:bg-[var(--dash-table-head)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)]">
                            <ChevronDown aria-hidden className={`h-[17px] w-[17px] text-[var(--dash-icon)] transition-transform ${open ? '' : '-rotate-90'}`} />
                            <span className="flex-1 text-[15.5px] font-semibold">{dayHeading(g.key)}</span>
                            <span className="text-[14px] text-[var(--dash-text-secondary)]">{g.items.length} {g.items.length === 1 ? 'event' : 'events'}{partial ? ' loaded' : ''}</span>
                          </button>
                        </td>
                      </tr>
                      {open && g.items.map((e, i) => {
                        const a = describeAction(e);
                        const t = TYPE_UI[e.entityType];
                        const TypeIcon = t?.icon ?? History;
                        const it = itemName(e);
                        const fileName = val(e.newValue, 'fileName') ?? val(e.previousValue, 'fileName');
                        const last = i === g.items.length - 1;
                        return (
                          <tr key={e.id} className={`${last ? '' : 'border-b border-[var(--dash-row-border)]'} hover:bg-[#FAFBFC]`}>
                            <td className="py-[9px] pl-[28px] pr-[12px] text-[15px] tabular-nums text-[var(--dash-text-label)]">
                              <time dateTime={e.createdAt} title={FULL.format(new Date(e.createdAt))}>{TIME.format(new Date(e.createdAt))}</time>
                            </td>
                            <td className="relative px-[12px] py-[9px]">
                              {!last && <span aria-hidden className="absolute left-[27px] top-[calc(50%+15px)] h-[calc(100%-30px)] w-px bg-[#DDE2E8]" />}
                              <span className="flex items-center gap-[12px]">
                                <span aria-hidden className="relative flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: a.bg, color: a.fg }}>
                                  <a.icon className="h-[16px] w-[16px]" strokeWidth={2} />
                                </span>
                                <span className="text-[15.5px]">{a.label}</span>
                              </span>
                            </td>
                            <td className="px-[12px] py-[9px]">
                              <span className="inline-flex items-center gap-[10px] text-[15px] text-[var(--dash-text-label)]">
                                <TypeIcon aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" strokeWidth={1.75} />{typeLabel(e.entityType)}
                              </span>
                            </td>
                            <td className="max-w-[260px] px-[12px] py-[9px]">
                              <p className={`truncate text-[15.5px] ${it.gone ? 'italic text-[var(--dash-text-secondary)]' : 'font-semibold'}`} title={it.gone ? `${it.text} — no longer available` : it.text}>{it.text}</p>
                              {typeof fileName === 'string' && fileName && <p className="truncate text-[13px] text-[var(--dash-text-secondary)]" title={fileName}>{fileName}</p>}
                            </td>
                            <td className="px-[12px] py-[9px]">
                              {e.actor ? (
                                <span className="flex min-w-0 items-center gap-[10px]">
                                  <MemberAvatar id={e.actor.id} name={e.actor.fullName} size={32} />
                                  <span className="truncate text-[15.5px]">{e.actor.fullName}</span>
                                </span>
                              ) : (
                                <span className="flex items-center gap-[10px] text-[15px] text-[var(--dash-text-secondary)]">
                                  <span aria-hidden className="flex h-[32px] w-[32px] items-center justify-center rounded-full bg-[#EEF1F4]"><Cog className="h-[15px] w-[15px]" /></span>System
                                </span>
                              )}
                            </td>
                            <td className="pr-[24px] text-right">
                              {canViewEntry(e) ? (
                                <button type="button" onClick={() => onView(e)} aria-label={`View ${typeLabel(e.entityType).toLowerCase()} ${it.text}`}
                                  className="inline-flex h-[34px] items-center gap-[6px] rounded-[7px] px-[8px] text-[15px] font-medium text-[var(--dash-text-label)] hover:bg-[var(--dash-gray-soft)] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
                                  View<ChevronRight aria-hidden className="h-[17px] w-[17px]" />
                                </button>
                              ) : (
                                <span className="text-[13px] text-[var(--dash-text-secondary)]" title={it.gone ? 'This item no longer exists' : 'No detail view for this item'}>—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  );
                })}
              </table>
            )}
          </div>

          {/* Footer */}
          {!loading && items.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[8px] border-t border-[var(--dash-row-border)] px-[24px] py-[14px] text-[15px] text-[var(--dash-text-label)]">
              <span role="status" className="flex-1">
                {filtersActive ? `${items.length} matching ${items.length === 1 ? 'event' : 'events'}${hasMore ? ' loaded' : ''}` : `Showing ${items.length} ${items.length === 1 ? 'event' : 'events'}`}
                {hasMore && <span className="text-[var(--dash-text-secondary)]"> · more {view.order === 'desc' ? 'older' : 'newer'} activity available</span>}
              </span>
              {moreError && <span role="alert" className="text-[var(--dash-red-text)]">{moreError}</span>}
              {hasMore && (
                <button type="button" onClick={() => void loadMore()} disabled={more}
                  className="inline-flex h-[36px] items-center gap-[8px] rounded-[8px] px-[8px] font-medium text-[var(--dash-text)] hover:text-[var(--dash-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-60">
                  {more ? <Loader2 className="h-[16px] w-[16px] animate-spin" /> : null}
                  {view.order === 'desc' ? 'Load older activity' : 'Load newer activity'}
                  {!more && <ChevronDown className="h-[17px] w-[17px]" />}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
