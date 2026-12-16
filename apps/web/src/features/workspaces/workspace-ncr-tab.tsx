'use client';

/**
 * Workspace Issues & Actions tab (Unit 73 redesign).
 *
 * Data: GET /ncr-capa?workspaceId= (server applies workspace access + role visibility; no pagination).
 * Search, owner, overdue, status tabs and sorting run on that workspace-scoped list so every
 * count matches what is shown. Detail / workflow actions stay in the existing NcrDetailPanel;
 * creation uses RaiseIssueDrawer (same POST /ncr-capa endpoint as before).
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Plus, Search, X, RefreshCw, ExternalLink, UserRound, CalendarDays, ChevronRight, ChevronUp, ChevronDown,
  AlertCircle, ShieldAlert, SearchX,
} from 'lucide-react';
import Link from 'next/link';
import { apiGet, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { NcrDetailPanel } from '@/features/ncr-capa/ncr-detail-panel';
import { RaiseIssueDrawer } from '@/features/ncr-capa/raise-issue-drawer';
import type { NcrCapaSummary } from '@/features/ncr-capa/types';
import { SelectButton } from './workspace-listing';
import { Avatar } from './workspace-tasks-ui';
import { IssuesEmptyIllustration } from './issues-empty-illustration';

interface Props {
  workspaceId: string;
  workspaceName: string;
  refreshKey?: number;
  canCollaborate?: boolean;
  /** Raise-issue permission, decided by the page (ncr.create or elevated access — the server re-checks). */
  canCreate?: boolean;
  /** Incremented by Quick add → "Raise issue" to open the drawer. */
  raiseRequestKey?: number;
  /** Deep link (?ncr=:id) — opens that issue's detail panel once. */
  initialRecordId?: string | null;
  /** Called when the detail panel opened from initialRecordId closes. */
  onInitialRecordClosed?: () => void;
  /** Initial filters (dashboard Requires Attention deep link): overdue only, or one status tab. */
  initialOverdueOnly?: boolean;
  initialStatus?: string;
}

// ── Status presentation (labels map the existing enum; meanings unchanged) ─────
const STATUS_UI: Record<string, { label: string; bg: string; fg: string; dot: string }> = {
  OPEN:             { label: 'Open',                    bg: '#EEF1F4', fg: '#4A505C', dot: '#8A909C' },
  IN_PROGRESS:      { label: 'In progress',             bg: '#EEEBFA', fg: '#6555A0', dot: '#7B6BC4' },
  WAITING_EVIDENCE: { label: 'Waiting for information', bg: '#FFF1D4', fg: '#96610A', dot: '#E99A18' },
  SUBMITTED:        { label: 'Submitted',               bg: '#E7EFFA', fg: '#42668D', dot: '#4F7FC0' },
  VERIFIED:         { label: 'Verified',                bg: '#E5F5ED', fg: '#198C70', dot: '#1FA37F' },
  REJECTED:         { label: 'Returned',                bg: '#FCECEE', fg: '#C03A52', dot: '#E5323E' },
  CLOSED:           { label: 'Closed',                  bg: '#EFF1F5', fg: '#4A505C', dot: '#8A909C' },
  OVERDUE:          { label: 'Overdue',                 bg: '#FDEBEC', fg: '#BD1B29', dot: '#E5323E' },
};
const TAB_ORDER = ['OPEN', 'IN_PROGRESS', 'WAITING_EVIDENCE', 'SUBMITTED', 'VERIFIED', 'REJECTED', 'CLOSED'] as const;

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_UI[status] ?? { label: status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' '), bg: '#EEF1F4', fg: '#4A505C', dot: '#8A909C' };
  return (
    <span className="inline-flex h-[30px] items-center gap-[7px] whitespace-nowrap rounded-full px-[12px] text-[14px] font-medium" style={{ backgroundColor: s.bg, color: s.fg }}>
      <span aria-hidden className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ backgroundColor: s.dot }} />{s.label}
    </span>
  );
}

// ── Overdue — the existing business rule (business-actions OVERDUE_ISSUE):
// due date before end of today (Kuwait) and status not VERIFIED / CLOSED / REJECTED,
// plus records the workflow has already set to OVERDUE.
const DAY = 86_400_000;
const KW_OFFSET = 3 * 3_600_000; // Asia/Kuwait, UTC+3, no DST
const kwDay = (t: number) => Math.floor((t + KW_OFFSET) / DAY);
const NOT_OVERDUE = new Set(['VERIFIED', 'CLOSED', 'REJECTED', 'CANCELLED']);
function overdueDays(r: NcrCapaSummary, now: number): number | null {
  if (r.status === 'OVERDUE') return r.dueDate ? Math.max(0, kwDay(now) - kwDay(Date.parse(r.dueDate))) : 0;
  if (!r.dueDate || NOT_OVERDUE.has(r.status)) return null;
  const d = kwDay(now) - kwDay(Date.parse(r.dueDate));
  return d >= 0 ? d : null;
}
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric' });

const RED_BTN = 'inline-flex h-[44px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] bg-[var(--dash-accent)] px-[20px] text-[15.5px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2';
const WHITE_BTN = 'inline-flex h-[44px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[18px] text-[15.5px] font-medium text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]';
const ICON_BTN = 'inline-flex h-[40px] w-[40px] items-center justify-center rounded-[8px] text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-gray-soft)] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-50';
const TH = 'h-[48px] whitespace-nowrap px-[14px] text-left text-[14px] font-medium text-[var(--dash-text-label)]';

export function WorkspaceNcrTab({ workspaceId, workspaceName, refreshKey, canCreate = false, raiseRequestKey, initialRecordId, onInitialRecordClosed, initialOverdueOnly = false, initialStatus = '' }: Props) {
  const { token } = useAuth();

  const [records, setRecords]     = useState<NcrCapaSummary[]>([]);
  const [loading, setLoading]     = useState(true);
  const [loadError, setLoadError] = useState<'none' | 'forbidden' | 'failed'>('none');
  const [errorText, setErrorText] = useState('');
  const [search, setSearch]       = useState('');
  const [owner, setOwner]         = useState('all');
  const [overdueOnly, setOverdueOnly] = useState(initialOverdueOnly);
  const [statusTab, setStatusTab] = useState(initialStatus);
  const [sortDir, setSortDir]     = useState<'asc' | 'desc'>('asc');
  const [showCreate, setShowCreate] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialRecordId ?? null);
  const seq = useRef(0);
  const [now, setNow] = useState(() => Date.now());

  const fetchRecords = useCallback(async () => {
    if (!token) return;
    const mine = ++seq.current;
    try {
      const data = await apiGet<NcrCapaSummary[] | { items?: NcrCapaSummary[] }>(`/ncr-capa?workspaceId=${encodeURIComponent(workspaceId)}`, token);
      if (mine !== seq.current) return; // stale response
      // Server scopes by workspace; keep the client strictly on this workspace too.
      const list = (Array.isArray(data) ? data : data.items ?? []).filter((r) => !r.workspaceId || r.workspaceId === workspaceId);
      setNow(Date.now());
      setRecords(list);
      setLoadError('none');
    } catch (err) {
      if (mine !== seq.current) return;
      const code = err instanceof ApiError ? err.statusCode : 0;
      setLoadError(code === 403 ? 'forbidden' : 'failed');
      setErrorText(err instanceof Error ? err.message : 'Issues could not be loaded.');
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [token, workspaceId]);

  const reload = useCallback(() => { setLoading(true); void fetchRecords(); }, [fetchRecords]);

  useEffect(() => { void fetchRecords(); }, [fetchRecords]);
  useEffect(() => { if (refreshKey !== undefined && refreshKey > 0) void fetchRecords(); }, [refreshKey, fetchRecords]);
  // Quick add → Raise issue: open the drawer when the request key changes (state adjusted during render).
  const [seenRaise, setSeenRaise] = useState(raiseRequestKey ?? 0);
  if (raiseRequestKey !== undefined && raiseRequestKey !== seenRaise) {
    setSeenRaise(raiseRequestKey);
    if (canCreate) setShowCreate(true);
  }

  // ── Derived collections ─────────────────────────────────────────────────────
  const ownerOptions = useMemo(() => {
    const m = new Map<string, string>();
    let unassigned = 0;
    for (const r of records) { if (r.assignedTo) m.set(r.assignedTo.id, r.assignedTo.fullName); else unassigned += 1; }
    return { list: [...m.entries()].sort((a, b) => a[1].localeCompare(b[1])), unassigned };
  }, [records]);

  /** Search + owner + overdue (the status tabs count within this set). */
  const scoped = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (q && !r.title.toLowerCase().includes(q) && !(r.ncrNumber ?? '').toLowerCase().includes(q)) return false;
      if (owner === 'unassigned' ? !!r.assignedTo : owner !== 'all' && r.assignedTo?.id !== owner) return false;
      if (overdueOnly && overdueDays(r, now) === null) return false;
      return true;
    });
  }, [records, search, owner, overdueOnly, now]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of scoped) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [scoped]);
  const overdueCount = useMemo(() => records.filter((r) => overdueDays(r, now) !== null).length, [records, now]);

  const visible = useMemo(() => {
    const list = statusTab ? scoped.filter((r) => r.status === statusTab) : scoped;
    // Due date ascending (no date last), then newest raised, then id — deterministic.
    return [...list].sort((a, b) => {
      const ad = a.dueDate ? Date.parse(a.dueDate) : null, bd = b.dueDate ? Date.parse(b.dueDate) : null;
      if (ad !== bd) {
        if (ad === null) return 1;
        if (bd === null) return -1;
        return sortDir === 'asc' ? ad - bd : bd - ad;
      }
      const c = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return c !== 0 ? c : a.id.localeCompare(b.id);
    });
  }, [scoped, statusTab, sortDir]);

  const filtersActive = !!search.trim() || owner !== 'all' || overdueOnly || !!statusTab;
  const genuinelyEmpty = !loading && loadError === 'none' && records.length === 0;
  const clearFilters = () => { setSearch(''); setOwner('all'); setOverdueOnly(false); setStatusTab(''); };

  const tabs = [
    { key: '', label: 'All', count: scoped.length },
    ...TAB_ORDER.map((k) => ({ key: k as string, label: STATUS_UI[k].label, count: counts[k] ?? 0 })),
    // OVERDUE is a supported stored status; its tab appears when any record carries it.
    ...((counts.OVERDUE ?? 0) > 0 || statusTab === 'OVERDUE' ? [{ key: 'OVERDUE', label: 'Overdue', count: counts.OVERDUE ?? 0 }] : []),
  ];

  const allIssuesHref = `/ncr-capa?workspaceId=${encodeURIComponent(workspaceId)}`;
  const headerSide = genuinelyEmpty || loadError !== 'none' ? (
    <div className="flex items-center gap-[10px]">
      <button type="button" onClick={reload} disabled={loading} className={ICON_BTN} aria-label="Refresh issues" title="Refresh">
        <RefreshCw className={`h-[19px] w-[19px] ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
      </button>
      <Link href={allIssuesHref} className={WHITE_BTN}><ExternalLink className="h-[18px] w-[18px]" strokeWidth={1.75} />All issues</Link>
    </div>
  ) : canCreate && !loading ? (
    <button type="button" onClick={() => setShowCreate(true)} className={RED_BTN}><Plus className="h-[19px] w-[19px]" strokeWidth={2.2} />Raise issue</button>
  ) : null;

  return (
    <div className="font-brand flex w-full min-w-0 flex-col bg-[var(--dash-bg)] px-4 pb-8 pt-[24px] text-[var(--dash-text)] sm:px-6 lg:px-8">
      {/* Heading */}
      <div className="mb-[22px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-[26px] font-bold tracking-[-0.02em]">Issues &amp; corrective actions</h2>
          <p className="mt-[4px] text-[15.5px] text-[var(--dash-text-secondary)]">Track issues, assign owners and verify corrective actions in {workspaceName}.</p>
        </div>
        {headerSide}
      </div>

      {loadError === 'forbidden' ? (
        <StateCard icon={ShieldAlert} title="You do not have access to these issues" body="Ask a workspace owner or manager if you need access." />
      ) : loadError === 'failed' ? (
        <StateCard icon={AlertCircle} title="Issues could not be loaded" body={errorText || 'Check your connection and try again.'}>
          <button type="button" onClick={reload} className={WHITE_BTN}><RefreshCw className="h-[17px] w-[17px]" />Retry</button>
        </StateCard>
      ) : genuinelyEmpty ? (
        <div className="flex min-h-[560px] flex-col items-center justify-center rounded-[16px] border border-[var(--dash-border)] bg-white px-6 py-14 text-center shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <IssuesEmptyIllustration className="w-[min(380px,82vw)]" />
          <h3 className="mt-[22px] text-[26px] font-bold tracking-[-0.02em]">No issues in {workspaceName} yet</h3>
          {canCreate ? (
            <>
              <p className="mt-[8px] text-[16px] text-[var(--dash-text-label)]">Raise an issue to record a finding and assign a corrective action.</p>
              <button type="button" onClick={() => setShowCreate(true)} className={`${RED_BTN} mt-[26px] h-[48px] px-[24px] text-[16px]`}>
                <Plus className="h-[19px] w-[19px]" strokeWidth={2.2} />Raise issue
              </button>
            </>
          ) : (
            <p className="mt-[8px] text-[16px] text-[var(--dash-text-label)]">No findings or corrective actions have been recorded for this workspace.</p>
          )}
        </div>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-[16px] border border-[var(--dash-border)] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-[12px] px-[20px] pb-[10px] pt-[16px] sm:px-[24px]">
            <label className="flex h-[44px] w-full min-w-0 items-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[14px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:w-[300px] xl:w-[420px]">
              <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by issue or ID" aria-label="Search by issue or ID"
                className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--dash-text)] outline-none placeholder:text-[var(--dash-text-secondary)]" />
              {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="text-[var(--dash-icon)]"><X className="h-[15px] w-[15px]" /></button>}
            </label>
            <div className="[&>label]:h-[44px]">
              <SelectButton icon={UserRound} ariaLabel="Filter by owner" value={owner} onChange={setOwner}
                options={[
                  { value: 'all', label: 'All owners' },
                  ...ownerOptions.list.map(([id, name]) => ({ value: id, label: name })),
                  ...(ownerOptions.unassigned > 0 ? [{ value: 'unassigned', label: 'Unassigned' }] : []),
                ]} />
            </div>
            <button type="button" onClick={() => setOverdueOnly((v) => !v)} aria-pressed={overdueOnly}
              title="Due date passed and not yet verified, returned or closed"
              className={`inline-flex h-[44px] items-center gap-[10px] rounded-[9px] border px-[14px] text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] ${overdueOnly ? 'border-[var(--dash-accent)] bg-[var(--dash-red-soft)] text-[var(--dash-red-text)]' : 'border-[var(--dash-border)] bg-white text-[var(--dash-text)] hover:border-[var(--border-strong)]'}`}>
              <CalendarDays aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />Overdue
              {loading ? null : (
                <span className={`inline-flex h-[24px] min-w-[26px] items-center justify-center rounded-[6px] px-[6px] text-[13px] font-semibold tabular-nums ${overdueCount > 0 ? 'bg-[var(--dash-red-soft)] text-[var(--dash-red-text)]' : 'bg-[var(--dash-gray-soft)] text-[var(--dash-text-label)]'}`}>{overdueCount}</span>
              )}
            </button>
            <div className="ml-auto flex items-center gap-[6px]">
              <button type="button" onClick={reload} disabled={loading} className={ICON_BTN} aria-label="Refresh issues" title="Refresh">
                <RefreshCw className={`h-[19px] w-[19px] ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
              </button>
              <span aria-hidden className="mx-[6px] h-[26px] w-px bg-[var(--dash-border)]" />
              <Link href={allIssuesHref} className="inline-flex h-[40px] items-center gap-[9px] rounded-[8px] px-[8px] text-[15.5px] font-medium text-[var(--dash-text)] hover:text-[var(--dash-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
                <ExternalLink className="h-[18px] w-[18px]" strokeWidth={1.75} />All issues
              </Link>
            </div>
          </div>

          {/* Status tabs */}
          <div role="tablist" aria-label="Issue status" className="flex items-stretch gap-x-[22px] overflow-x-auto border-b border-[var(--dash-row-border)] px-[20px] [scrollbar-width:thin] sm:px-[24px] 2xl:gap-x-[40px]">
            {tabs.map((t) => {
              const active = statusTab === t.key;
              return (
                <button key={t.key || 'all'} type="button" role="tab" aria-selected={active} onClick={() => setStatusTab(t.key)}
                  className={`relative flex h-[54px] shrink-0 items-center gap-[8px] whitespace-nowrap px-[3px] text-[15px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)] ${active ? 'font-semibold text-[var(--dash-accent)]' : 'font-medium text-[var(--dash-text-label)] hover:text-[var(--dash-text)]'}`}>
                  {t.label}
                  {!loading && (
                    <span className="inline-flex h-[24px] min-w-[26px] items-center justify-center rounded-[6px] px-[6px] text-[13px] font-semibold tabular-nums"
                      style={{ backgroundColor: active ? 'var(--dash-red-soft)' : 'var(--dash-gray-soft)', color: active ? 'var(--dash-red-text)' : 'var(--dash-text-label)' }}>
                      {t.count}
                    </span>
                  )}
                  {active && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--dash-accent)]" />}
                </button>
              );
            })}
          </div>

          {/* Table — relative so absolutely positioned descendants (sr-only labels) stay inside the scroll clip */}
          <div className="relative overflow-x-auto">
            {loading ? (
              <div aria-busy="true" aria-label="Loading issues" className="divide-y divide-[var(--dash-row-border)]">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="flex items-center gap-[24px] px-[24px] py-[18px]">
                    <span className="h-[14px] w-[24%] animate-pulse rounded bg-[#EEF0F3]" />
                    <span className="h-[14px] w-[22%] animate-pulse rounded bg-[#EEF0F3]" />
                    <span className="h-[14px] w-[12%] animate-pulse rounded bg-[#EEF0F3]" />
                    <span className="h-[26px] w-[110px] animate-pulse rounded-full bg-[#EEF0F3]" />
                    <span className="h-[14px] w-[90px] animate-pulse rounded bg-[#EEF0F3]" />
                  </div>
                ))}
              </div>
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center gap-[8px] px-6 py-16 text-center">
                <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
                  {overdueOnly ? <CalendarDays className="h-[22px] w-[22px]" /> : <SearchX className="h-[22px] w-[22px]" />}
                </span>
                <p className="text-[16px] font-semibold">{overdueOnly && !search && owner === 'all' && !statusTab ? 'No overdue issues' : 'No matching issues'}</p>
                <p className="max-w-[440px] text-[14.5px] text-[var(--dash-text-secondary)]">
                  {overdueOnly && !search && owner === 'all' && !statusTab ? `Every issue in ${workspaceName} is on schedule.` : 'No issue matches the current search and filters.'}
                </p>
                <button type="button" onClick={clearFilters} className={`${WHITE_BTN} mt-[8px] h-[40px] text-[14.5px]`}><X className="h-[15px] w-[15px]" />Clear search and filters</button>
              </div>
            ) : (
              <table className="w-full min-w-[900px] border-collapse">
                <thead className="bg-[var(--dash-table-head)]">
                  <tr className="border-y border-[var(--dash-row-border)]">
                    <th scope="col" className={`${TH} w-[30%] pl-[24px]`}>Issue</th>
                    <th scope="col" className={`${TH} w-[27%]`}>Corrective action</th>
                    <th scope="col" className={`${TH} w-[14%]`}>Owner</th>
                    <th scope="col" className={`${TH} w-[16%]`}>Status</th>
                    <th scope="col" className={TH} aria-sort={sortDir === 'asc' ? 'ascending' : 'descending'}>
                      <button type="button" onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                        className="inline-flex items-center gap-[8px] rounded hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
                        title={sortDir === 'asc' ? 'Earliest due first — click for latest first' : 'Latest due first — click for earliest first'}>
                        Due date{sortDir === 'asc' ? <ChevronUp className="h-[16px] w-[16px]" /> : <ChevronDown className="h-[16px] w-[16px]" />}
                      </button>
                    </th>
                    <th scope="col" className="w-[52px]"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => {
                    const od = overdueDays(r, now);
                    return (
                      <tr key={r.id} tabIndex={0} aria-label={`Open issue ${r.title}`}
                        onClick={() => setSelectedId(r.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(r.id); } }}
                        className="group cursor-pointer border-b border-[var(--dash-row-border)] outline-none transition-colors last:border-b-0 hover:bg-[var(--dash-table-head)] focus-visible:bg-[var(--dash-table-head)] focus-visible:shadow-[inset_3px_0_0_var(--dash-accent)]">
                        <td className="py-[12px] pl-[24px] pr-[14px] align-middle">
                          <p className="line-clamp-2 break-words text-[15px] font-semibold leading-[21px]" title={r.title}>{r.title}</p>
                          {r.ncrNumber && <p className="mt-[2px] text-[13.5px] tracking-[0.02em] text-[var(--dash-text-secondary)]">{r.ncrNumber}</p>}
                        </td>
                        <td className="px-[14px] py-[12px] align-middle">
                          {r.correctiveAction
                            ? <p className="line-clamp-2 break-words text-[15px] leading-[21px] text-[var(--dash-text)]" title={r.correctiveAction}>{r.correctiveAction}</p>
                            : <span className="text-[14.5px] text-[var(--dash-text-secondary)]">Not defined yet</span>}
                        </td>
                        <td className="px-[14px] py-[12px] align-middle">
                          {r.assignedTo ? (
                            <span className="flex min-w-0 items-center gap-[10px]">
                              <Avatar name={r.assignedTo.fullName} size={32} />
                              <span className="truncate text-[15px]" title={r.assignedTo.fullName}>{r.assignedTo.fullName}</span>
                            </span>
                          ) : (
                            <span className="flex items-center gap-[10px] text-[15px] text-[var(--dash-text-secondary)]">
                              <span aria-hidden className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full border border-dashed border-[#B4BAC4]"><UserRound className="h-[15px] w-[15px]" /></span>
                              Unassigned
                            </span>
                          )}
                        </td>
                        <td className="px-[14px] py-[12px] align-middle"><StatusBadge status={r.status} /></td>
                        <td className="whitespace-nowrap px-[14px] py-[12px] align-middle">
                          {r.dueDate ? (
                            <>
                              <p className="text-[15px] tabular-nums">{dateFmt.format(new Date(r.dueDate))}</p>
                              {od !== null && <p className="text-[14px] font-medium text-[#C51B28]">{od === 0 ? 'Due today' : `${od} day${od === 1 ? '' : 's'} overdue`}</p>}
                            </>
                          ) : (
                            <>
                              <span className="text-[15px] text-[var(--dash-text-secondary)]">—</span>
                              {od !== null && <p className="text-[14px] font-medium text-[#C51B28]">Overdue</p>}
                            </>
                          )}
                        </td>
                        <td className="pr-[20px] text-right align-middle text-[var(--dash-icon)] group-hover:text-[var(--dash-text)]">
                          <ChevronRight aria-hidden className="ml-auto h-[20px] w-[20px]" strokeWidth={1.75} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Footer */}
          {!loading && (
            <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px] border-t border-[var(--dash-row-border)] px-[24px] py-[16px] text-[15px] text-[var(--dash-text-label)]">
              <span role="status">
                {filtersActive ? `Showing ${visible.length} of ${records.length} issue${records.length === 1 ? '' : 's'}` : `Showing all ${records.length} issue${records.length === 1 ? '' : 's'}`}
              </span>
              {filtersActive && (
                <button type="button" onClick={clearFilters} className="font-medium text-[var(--dash-text)] underline-offset-2 hover:text-[var(--dash-accent)] hover:underline">Clear filters</button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Existing detail + workflow panel */}
      {selectedId && (
        <NcrDetailPanel recordId={selectedId} onClose={() => { if (selectedId === initialRecordId) onInitialRecordClosed?.(); setSelectedId(null); }} onUpdated={() => void fetchRecords()} />
      )}

      {showCreate && (
        <RaiseIssueDrawer
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          onClose={() => setShowCreate(false)}
          onCreated={(record) => {
            setRecords((prev) => (prev.some((r) => r.id === record.id) ? prev : [record, ...prev]));
            void fetchRecords();
          }}
          onFollowUpsDone={() => void fetchRecords()}
        />
      )}
    </div>
  );
}

function StateCard({ icon: Icon, title, body, children }: { icon: typeof AlertCircle; title: string; body?: string; children?: React.ReactNode }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-[8px] rounded-[16px] border border-[var(--dash-border)] bg-white px-6 py-16 text-center">
      <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
        <Icon aria-hidden className="h-[22px] w-[22px]" strokeWidth={1.75} />
      </span>
      <p className="text-[16px] font-semibold">{title}</p>
      {body && <p className="max-w-[460px] text-[14.5px] text-[var(--dash-text-secondary)]">{body}</p>}
      {children && <div className="mt-[8px]">{children}</div>}
    </div>
  );
}
