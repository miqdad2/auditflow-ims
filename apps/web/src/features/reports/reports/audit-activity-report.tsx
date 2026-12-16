'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, SlidersHorizontal, ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronDown, ChevronRight, Cog, Loader2 } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { SelectButton } from '@/features/workspaces/workspace-listing';
import { MemberAvatar } from '@/features/workspaces/workspace-members-ui';
import { describeAction, typeLabel, itemName } from '@/features/workspaces/workspace-activity-tab';
import type { WorkspaceActivityEntry } from '@/features/workspaces/types';
import { reportBySlug } from '../report-catalog';
import { CARD, ReportShell, ReportState, SectionHeading, TD, TH, deptLabel, wsLabel } from '../report-ui';
import { apiQuery, scopeDays, scopeKey, rangeLabel, type ReportScope, type ReportOptions } from '../report-scope';
import type { ExportDoc } from '../report-export';

type Entry = WorkspaceActivityEntry & { workspaceId: string | null; workspaceName: string | null };
type Page = { items: Entry[]; hasMore: boolean; nextCursor: string | null };
const KW = 3 * 3600_000;
const kwYmd = (iso: string) => new Date(new Date(iso).getTime() + KW).toISOString().slice(0, 10);
const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const FULL = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', dateStyle: 'full', timeStyle: 'medium' });
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dayHeading = (ymd: string) => { const p = Object.fromEntries(DAY.formatToParts(new Date(`${ymd}T00:00:00Z`)).map((x) => [x.type, x.value])); return `${p.weekday}, ${p.day} ${p.month} ${p.year}`; };
const EXPORT_CAP = 5000;

function viewHref(e: Entry): string | null {
  if (!e.entityId || !e.entityTitle || !e.workspaceId) return null;
  const att = e.newValue && typeof e.newValue.attachmentId === 'string' ? `&fileId=${e.newValue.attachmentId}` : '';
  if (e.entityType === 'TASK') return `/workspaces/${e.workspaceId}?task=${e.entityId}${att}`;
  if (e.entityType === 'NCR_CAPA') return `/workspaces/${e.workspaceId}?ncr=${e.entityId}`;
  if (e.entityType === 'DOCUMENT') return `/documents/${e.entityId}`;
  if (e.entityType === 'PROJECT') return `/workspaces/${e.workspaceId}`;
  return null;
}

export function AuditActivityReport({ scope, setScope, options }: { scope: ReportScope; setScope: (s: ReportScope) => void; options: ReportOptions | null }) {
  const meta = reportBySlug('audit-activity')!;
  const { token } = useAuth();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [order, setOrder] = useState<'desc' | 'asc'>('desc');
  const [items, setItems] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'forbidden'>('loading');
  const [more, setMore] = useState(false);
  const [moreErr, setMoreErr] = useState('');
  const [generatedAt, setGeneratedAt] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  const days = scopeDays(scope);

  useEffect(() => { const t = setTimeout(() => setSearch(searchInput.trim()), 300); return () => clearTimeout(t); }, [searchInput]);
  const extra = useMemo(() => ({ take: '50', order, ...(type !== 'all' ? { entityType: type } : {}), ...(search ? { q: search } : {}) }), [order, type, search]);
  // Stable key (apiQuery embeds "now" for to-date presets). The window is frozen when the first
  // page is requested; Load more and Export reuse that exact from/to so every page reads the same set.
  const key = `${scopeKey(scope)}|${new URLSearchParams(extra).toString()}`;
  const [lastKey, setLastKey] = useState(key);
  if (lastKey !== key) { setLastKey(key); setState('loading'); }
  const latest = useRef({ scope, extra });
  useEffect(() => { latest.current = { scope, extra }; });
  const frozen = useRef<Record<string, string>>({});
  const pageUrl = (p: Record<string, string>) => `/reports/audit-activity?${new URLSearchParams({ ...frozen.current, ...p }).toString()}`;

  useEffect(() => {
    if (!token) return;
    const mine = ++seq.current;
    frozen.current = Object.fromEntries(new URLSearchParams(apiQuery(latest.current.scope, latest.current.extra)));
    apiGet<Page>(pageUrl({}), token).then((r) => {
      if (mine !== seq.current) return;
      setItems(r.items); setCursor(r.nextCursor); setHasMore(r.hasMore); setState('ready'); setMoreErr(''); setGeneratedAt(new Date().toISOString());
    }).catch((e) => { if (mine === seq.current) setState(e?.statusCode === 403 ? 'forbidden' : 'error'); });
  }, [key, token, nonce]);

  async function loadMore() {
    if (!token || !cursor || more) return;
    setMore(true); setMoreErr('');
    const mine = seq.current;
    try {
      const r = await apiGet<Page>(pageUrl({ cursor }), token);
      if (mine !== seq.current) return;
      setItems((p) => { const ids = new Set(p.map((x) => x.id)); return [...p, ...r.items.filter((x) => !ids.has(x.id))]; });
      setCursor(r.nextCursor); setHasMore(r.hasMore);
    } catch { setMoreErr('More activity could not be loaded. Try again.'); } finally { setMore(false); }
  }

  const groups = useMemo(() => {
    const out: Array<{ key: string; items: Entry[] }> = [];
    for (const e of items) { const k = kwYmd(e.createdAt); const g = out[out.length - 1]; if (g && g.key === k) g.items.push(e); else out.push({ key: k, items: [e] }); }
    return out;
  }, [items]);
  const filtered = !!search || type !== 'all';

  // Export pages through every matching event (same endpoint, same filters), capped at 5,000.
  const buildAll = async (): Promise<{ rows: Entry[]; capped: boolean }> => {
    const all: Entry[] = []; const seen = new Set<string>(); let c: string | null = null; let go = true;
    while (go && all.length < EXPORT_CAP) {
      const r: Page = await apiGet<Page>(pageUrl({ take: '100', ...(c ? { cursor: c } : {}) }), token ?? '');
      for (const e of r.items) if (!seen.has(e.id)) { seen.add(e.id); all.push(e); }
      c = r.nextCursor; go = r.hasMore && !!c;
    }
    return { rows: all.slice(0, EXPORT_CAP), capped: go || all.length > EXPORT_CAP };
  };
  // Print / Excel / PDF fetch every matching event when clicked — not only the rows loaded on screen.
  const buildExport = state === 'ready' ? async (): Promise<ExportDoc> => { const allRows = await buildAll(); return {
    title: meta.title, fileBase: 'auditflow-audit-activity-report', generatedAt: generatedAt || new Date().toISOString(),
    scope: [{ label: 'Reporting period', value: rangeLabel(days.fromYmd, days.toYmd) }, { label: 'Department', value: deptLabel(scope, options) }, { label: 'Workspace', value: wsLabel(scope, options) },
      { label: 'Type', value: type === 'all' ? 'All types' : typeLabel(type) }, ...(search ? [{ label: 'Search', value: search }] : []), { label: 'Order', value: order === 'desc' ? 'Newest first' : 'Oldest first' }],
    contents: `Recorded business activity (workspace, task, page, document and issue events) in the selected period for authorised workspaces — ${allRows.rows.length} matching events${allRows.capped ? `, limited to the first ${EXPORT_CAP.toLocaleString('en-GB')}` : ''}. Times are Kuwait time. This is the business activity log, not the full technical audit trail.`,
    sections: [{ title: 'Activity', kind: 'period', columns: [{ key: 'at', label: 'Date & time', type: 'datetime', width: 1.3 }, { key: 'a', label: 'Activity', width: 1.4 }, { key: 't', label: 'Type' }, { key: 'i', label: 'Item', width: 2 }, { key: 'w', label: 'Workspace', width: 1.2 }, { key: 'by', label: 'Performed by', width: 1.3 }, { key: 'id', label: 'Event ID', width: 1.6 }],
      rows: allRows.rows.map((e) => ({ at: e.createdAt, a: describeAction(e).label, t: typeLabel(e.entityType), i: itemName(e).text, w: e.workspaceName, by: e.actor?.fullName ?? 'System', id: e.id })), empty: 'No recorded activity matches.' }],
  }; } : null;

  return (
    <ReportShell meta={meta} scope={scope} options={options} onScopeChange={setScope} buildExport={buildExport}>
      {state === 'loading' && items.length === 0 ? <ReportState kind="loading" /> : state === 'error' || state === 'forbidden' ? (
        <ReportState kind={state === 'forbidden' ? 'forbidden' : 'error'} onRetry={state === 'error' ? () => { setState('loading'); setNonce((n) => n + 1); } : undefined} />
      ) : (
        <>
          <SectionHeading title="Period activity" right={rangeLabel(days.fromYmd, days.toYmd)} />
          <section className={`${CARD} overflow-hidden`} aria-label="Activity log">
            <div className="flex flex-wrap items-center gap-[12px] px-[24px] py-[14px]">
              <label className="flex h-[44px] w-full min-w-0 items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] px-[14px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:w-[300px] xl:w-[400px]">
                <Search aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} />
                <input type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search by person or item" aria-label="Search by person or item" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--dash-text-secondary)]" />
                {searchInput && <button type="button" onClick={() => setSearchInput('')} aria-label="Clear search"><X className="h-[16px] w-[16px] text-[var(--dash-icon)]" /></button>}
              </label>
              <div className="[&>label]:h-[44px]">
                <SelectButton icon={SlidersHorizontal} ariaLabel="Filter by type" value={type} onChange={setType}
                  options={[{ value: 'all', label: 'All types' }, { value: 'TASK', label: 'Tasks' }, { value: 'DOCUMENT', label: 'Documents' }, { value: 'NCR_CAPA', label: 'Issues & Actions' }, { value: 'PAGE', label: 'Pages' }, { value: 'PROJECT', label: 'Workspace' }]} />
              </div>
              {filtered && <button type="button" onClick={() => { setSearchInput(''); setType('all'); }} className="px-[6px] text-[15.5px] font-medium text-[var(--dash-accent)] hover:underline">Clear filters</button>}
              <div className="ml-auto [&>label]:h-[44px]">
                <SelectButton icon={order === 'desc' ? ArrowDownWideNarrow : ArrowUpNarrowWide} ariaLabel="Sort activity" value={order} onChange={(v) => setOrder(v as 'desc' | 'asc')}
                  options={[{ value: 'desc', label: 'Newest first' }, { value: 'asc', label: 'Oldest first' }]} />
              </div>
            </div>
            <div className="relative overflow-x-auto border-t border-[#E5E7EB]">
              {state === 'loading' ? <div className="px-[24px] py-[20px]"><Loader2 className="h-[18px] w-[18px] animate-spin text-[var(--dash-icon)]" /></div>
                : items.length === 0 ? <p className="px-[24px] py-[22px] text-[15.5px] text-[var(--dash-text-secondary)]">{filtered ? 'No matching activity in this period.' : 'No business activity was recorded in this period.'}</p> : (
                <table className="w-full min-w-[1040px] border-collapse">
                  <thead className="bg-[#F7F8FA]"><tr className="border-b border-[#E5E7EB]">
                    {['Time', 'Activity', 'Type', 'Item', 'Workspace', 'Performed by'].map((h, i) => <th key={h} scope="col" className={`${TH} ${i === 0 ? 'w-[110px] pl-[28px]' : ''}`}>{h}</th>)}
                    <th scope="col" className="w-[90px]"><span className="sr-only">View</span></th>
                  </tr></thead>
                  {groups.map((g, gi) => {
                    const open = !closed.has(g.key);
                    return (
                      <tbody key={g.key} className="border-b border-[#E5E7EB] last:border-b-0">
                        <tr><td colSpan={7} className="p-0">
                          <button type="button" aria-expanded={open} onClick={() => setClosed((p) => { const n = new Set(p); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}
                            className="flex h-[48px] w-full items-center gap-[12px] pl-[24px] pr-[28px] text-left hover:bg-[#F7F8FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)]">
                            <ChevronDown aria-hidden className={`h-[17px] w-[17px] text-[var(--dash-icon)] transition-transform ${open ? '' : '-rotate-90'}`} />
                            <span className="flex-1 text-[15.5px] font-semibold">{dayHeading(g.key)}</span>
                            <span className="text-[14px] text-[var(--dash-text-secondary)]">{g.items.length} {g.items.length === 1 ? 'event' : 'events'}{hasMore && gi === groups.length - 1 ? ' loaded' : ''}</span>
                          </button>
                        </td></tr>
                        {open && g.items.map((e, i) => {
                          const a = describeAction(e); const it = itemName(e); const href = viewHref(e); const last = i === g.items.length - 1;
                          return (
                            <tr key={e.id} className={last ? '' : 'border-b border-[#E5E7EB]'}>
                              <td className={`${TD} py-[9px] pl-[28px] tabular-nums text-[var(--dash-text-label)]`}><time dateTime={e.createdAt} title={FULL.format(new Date(e.createdAt))}>{TIME.format(new Date(e.createdAt))}</time></td>
                              <td className={`${TD} relative py-[9px]`}>
                                {!last && <span aria-hidden className="absolute left-[31px] top-[calc(50%+15px)] h-[calc(100%-30px)] w-px bg-[#DDE2E8]" />}
                                <span className="flex items-center gap-[12px]"><span aria-hidden className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: a.bg, color: a.fg }}><a.icon className="h-[16px] w-[16px]" strokeWidth={2} /></span>{a.label}</span>
                              </td>
                              <td className={`${TD} py-[9px] text-[var(--dash-text-label)]`}>{typeLabel(e.entityType)}</td>
                              <td className={`${TD} max-w-[280px] py-[9px]`}><p className={`truncate ${it.gone ? 'italic text-[var(--dash-text-secondary)]' : 'font-semibold'}`} title={it.text}>{it.text}</p></td>
                              <td className={`${TD} py-[9px]`}>{e.workspaceName ?? '—'}</td>
                              <td className={`${TD} py-[9px]`}>{e.actor ? <span className="flex items-center gap-[10px]"><MemberAvatar id={e.actor.id} name={e.actor.fullName} size={30} /><span className="truncate">{e.actor.fullName}</span></span>
                                : <span className="flex items-center gap-[10px] text-[var(--dash-text-secondary)]"><span aria-hidden className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-[#EEF1F4]"><Cog className="h-[15px] w-[15px]" /></span>System</span>}</td>
                              <td className="pr-[24px] text-right">{href ? <Link href={href} className="inline-flex h-[34px] items-center gap-[6px] rounded-[7px] px-[8px] font-medium text-[var(--dash-text-label)] hover:bg-[var(--dash-gray-soft)] hover:text-[var(--dash-text)]" aria-label={`View ${typeLabel(e.entityType).toLowerCase()} ${it.text}`}>View<ChevronRight aria-hidden className="h-[17px] w-[17px]" /></Link> : <span className="text-[13px] text-[var(--dash-text-secondary)]" title={it.gone ? 'This item no longer exists' : 'No detail view'}>—</span>}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    );
                  })}
                </table>
              )}
            </div>
            {state === 'ready' && items.length > 0 && (
              <div className="flex flex-wrap items-center gap-[12px] border-t border-[#E5E7EB] px-[24px] py-[14px] text-[15px] text-[var(--dash-text-label)]">
                <span role="status" className="flex-1">{filtered ? `${items.length} matching ${items.length === 1 ? 'event' : 'events'}${hasMore ? ' loaded' : ''}` : `Showing ${items.length} ${items.length === 1 ? 'event' : 'events'}`}{hasMore && <span className="text-[var(--dash-text-secondary)]"> · more {order === 'desc' ? 'older' : 'newer'} activity available</span>}</span>
                {moreErr && <span role="alert" className="text-[var(--dash-red-text)]">{moreErr}</span>}
                {hasMore && <button type="button" onClick={() => void loadMore()} disabled={more} className="inline-flex items-center gap-[8px] font-medium hover:text-[var(--dash-accent)] disabled:opacity-60">{more && <Loader2 className="h-[16px] w-[16px] animate-spin" />}{order === 'desc' ? 'Load older activity' : 'Load newer activity'}{!more && <ChevronDown className="h-[17px] w-[17px]" />}</button>}
              </div>
            )}
          </section>
          <p className="mt-[12px] text-[14px] text-[var(--dash-text-secondary)]">Business activity log for authorised workspaces. For workspaces where you are not an owner or manager, only your own actions and activity on tasks assigned to you are shown — the same rule as the workspace Activity tab. Print, Excel and PDF include every matching event (up to {EXPORT_CAP.toLocaleString('en-GB')}), not only the rows loaded on screen.</p>
        </>
      )}
    </ReportShell>
  );
}
