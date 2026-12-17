'use client';

/**
 * Notifications (redesign). Personal inbox of the signed-in user only.
 * Data: GET /notifications?paged=1 (server-side tab / workspace / search / order / keyset paging;
 * inbox-wide counts). Read state: the existing PATCH /notifications/:id/read|unread and /read-all.
 * Live: the existing `notification.created` socket event. Unread count: shared provider
 * (sidebar + header use the same authoritative /notifications/unread-count).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search, X, FolderOpen, ChevronDown, CheckCheck, RefreshCw, SlidersHorizontal, ArrowDownWideNarrow, ArrowUpNarrowWide,
  ArrowRight, MoreHorizontal, CircleAlert, Loader2, AlertCircle, Mail, MailOpen, Inbox,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useSocket } from '@/lib/socket-provider';
import { useToast } from '@/lib/toast-provider';
import { useUnreadCount } from '@/lib/unread-count-context';
import { apiGet, apiPatchAuth } from '@/lib/api';
import { HeaderSlot } from '@/components/header-slot';
import { EmptyInboxIllustration } from '@/features/notifications/empty-inbox-illustration';
import { NotificationPreferencesDrawer } from '@/features/notifications/notification-preferences-drawer';
import {
  TABS, TONE, kindOf, destinationOf, dayHeading, fmtTime, fmtFull, kwYmd, matchesView, isCriticalSeverity,
  type InboxItem, type InboxPage, type InboxTab,
} from '@/features/notifications/notification-ui';

const TAKE = 30;
const CARD = 'rounded-[15px] border border-[#E0E2E6] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]';
const GRID = 'md:grid md:grid-cols-[16px_44px_minmax(0,1fr)_minmax(150px,220px)_96px_minmax(150px,190px)_40px] md:items-center md:gap-x-[18px]';

export default function NotificationsPage() {
  const { token } = useAuth();
  const router = useRouter();
  const { socket } = useSocket();
  const { showToast } = useToast();
  const unreadCtx = useUnreadCount();

  const [tab, setTab] = useState<InboxTab>('all');
  const [ws, setWs] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [order, setOrder] = useState<'desc' | 'asc'>('desc');

  const [items, setItems] = useState<InboxItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [counts, setCounts] = useState<InboxPage['counts'] | null>(null);
  const [workspaces, setWorkspaces] = useState<InboxPage['workspaces']>([]);
  const [hasGeneral, setHasGeneral] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(false);
  const [moreErr, setMoreErr] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  const pending = useRef<Set<string>>(new Set()); // ids with an in-flight read-state change

  useEffect(() => { const t = setTimeout(() => setSearch(searchInput.trim()), 300); return () => clearTimeout(t); }, [searchInput]);

  const query = useCallback((extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ paged: '1', take: String(TAKE), order, ...(tab !== 'all' ? { tab } : {}), ...(ws ? { workspaceId: ws } : {}), ...(search ? { q: search } : {}), ...extra });
    return `/notifications?${p.toString()}`;
  }, [order, tab, ws, search]);

  const key = `${tab}|${ws}|${search}|${order}`;
  const [lastKey, setLastKey] = useState(key);
  if (lastKey !== key) { setLastKey(key); setState('loading'); }

  useEffect(() => {
    if (!token) return;
    const mine = ++seq.current;
    apiGet<InboxPage>(query(), token)
      .then((r) => {
        if (mine !== seq.current) return;
        setItems(r.items); setCursor(r.nextCursor); setHasMore(r.hasMore); setCounts(r.counts);
        setWorkspaces(r.workspaces); setHasGeneral(r.hasGeneral); setState('ready'); setMoreErr('');
      })
      .catch(() => { if (mine === seq.current) setState('error'); })
      .finally(() => { if (mine === seq.current) setRefreshing(false); });
  }, [token, query, nonce]);

  const refresh = () => { if (refreshing || state === 'loading') return; setRefreshing(true); setNonce((n) => n + 1); void unreadCtx.refresh(); };

  async function loadMore() {
    if (!token || !cursor || more) return;
    setMore(true); setMoreErr('');
    const mine = seq.current;
    try {
      const r = await apiGet<InboxPage>(query({ cursor }), token);
      if (mine !== seq.current) return;
      setItems((p) => { const ids = new Set(p.map((x) => x.id)); return [...p, ...r.items.filter((x) => !ids.has(x.id))]; });
      setCursor(r.nextCursor); setHasMore(r.hasMore); setCounts(r.counts);
    } catch { setMoreErr('More notifications could not be loaded.'); } finally { setMore(false); }
  }

  // ── Live delivery (existing socket event) ──
  const wsNames = useMemo(() => new Map(workspaces.map((w) => [w.id, w.name])), [workspaces]);
  const viewRef = useRef({ tab, ws, search, order, hasMore, wsNames });
  useEffect(() => { viewRef.current = { tab, ws, search, order, hasMore, wsNames }; });
  // Ids already shown or counted — the same notification id is never added or counted twice.
  const knownIds = useRef<Set<string>>(new Set());
  useEffect(() => { for (const x of items) knownIds.current.add(x.id); }, [items]);
  useEffect(() => {
    if (!socket) return;
    const handler = (data: unknown) => {
      const d = data as Partial<InboxItem> & { id?: string };
      if (!d?.id || !d.createdAt) return;
      const v = viewRef.current;
      const n: InboxItem = {
        id: d.id, category: d.category ?? 'SYSTEM', severity: d.severity ?? 'INFO', title: d.title ?? '', message: d.message ?? '',
        entityType: d.entityType ?? null, entityId: d.entityId ?? null, workspaceId: d.workspaceId ?? null,
        workspaceName: d.workspaceId ? v.wsNames.get(d.workspaceId) ?? null : null, deepLink: d.deepLink ?? null,
        readAt: null, createdAt: d.createdAt, critical: isCriticalSeverity(d.severity ?? ''),
      };
      if (knownIds.current.has(n.id)) return;
      knownIds.current.add(n.id);
      // Counts are inbox-wide, so they move even when the item is outside this view.
      setCounts((c) => c && { total: c.total + 1, unread: c.unread + 1, criticalUnread: c.criticalUnread + (n.critical ? 1 : 0) });
      if (!matchesView(n, v.tab, v.ws, v.search)) return;
      if (v.order === 'desc') setItems((p) => (p.some((x) => x.id === n.id) ? p : [n, ...p]));
      else if (!v.hasMore) setItems((p) => (p.some((x) => x.id === n.id) ? p : [...p, n])); // oldest-first: only when the end is loaded
    };
    // Unit 81: read state changed in another tab / the header dropdown — mirror it here.
    const onReadState = (data: unknown) => {
      const d = data as { id?: string; all?: boolean; isRead?: boolean };
      const nowIso = new Date().toISOString();
      if (d?.all) {
        setItems((p) => p.map((x) => (x.readAt ? x : { ...x, readAt: nowIso })));
        setCounts((c) => c && { ...c, unread: 0, criticalUnread: 0 });
        return;
      }
      if (!d?.id || pending.current.has(d.id)) return;
      setItems((p) => {
        const hit = p.find((x) => x.id === d.id);
        if (!hit || !!hit.readAt === !!d.isRead) return p;
        const delta = d.isRead ? -1 : 1;
        setCounts((c) => c && { ...c, unread: c.unread + delta, criticalUnread: c.criticalUnread + (hit.critical ? delta : 0) });
        return p.map((x) => (x.id === d.id ? { ...x, readAt: d.isRead ? nowIso : null } : x));
      });
    };
    socket.on('notification.created', handler);
    socket.on('notification.read_state', onReadState);
    return () => { socket.off('notification.created', handler); socket.off('notification.read_state', onReadState); };
  }, [socket]);

  // ── Read state ──
  async function setRead(n: InboxItem, read: boolean, quiet = false) {
    if (!token || pending.current.has(n.id) || !!n.readAt === read) return;
    pending.current.add(n.id);
    const prevReadAt = n.readAt;
    const nowIso = new Date().toISOString();
    const delta = read ? -1 : 1;
    setItems((p) => p.map((x) => (x.id === n.id ? { ...x, readAt: read ? nowIso : null } : x)));
    setCounts((c) => c && { ...c, unread: c.unread + delta, criticalUnread: c.criticalUnread + (n.critical ? delta : 0) });
    try {
      await apiPatchAuth(`/notifications/${n.id}/${read ? 'read' : 'unread'}`, {}, token);
      void unreadCtx.refresh();
    } catch {
      setItems((p) => p.map((x) => (x.id === n.id ? { ...x, readAt: prevReadAt } : x)));
      setCounts((c) => c && { ...c, unread: c.unread - delta, criticalUnread: c.criticalUnread - (n.critical ? delta : 0) });
      if (!quiet) showToast(`The notification could not be marked as ${read ? 'read' : 'unread'}. Try again.`, 'error');
    } finally { pending.current.delete(n.id); }
  }

  async function markAll() {
    if (!token || markingAll || !counts?.unread) return;
    setMarkingAll(true);
    try {
      await apiPatchAuth('/notifications/read-all', {}, token);
      const nowIso = new Date().toISOString();
      setItems((p) => p.map((x) => (x.readAt ? x : { ...x, readAt: nowIso })));
      setCounts((c) => c && { ...c, unread: 0, criticalUnread: 0 });
      void unreadCtx.refresh();
      showToast('All notifications marked as read', 'success');
      if (tab === 'unread') setNonce((x) => x + 1);
    } catch { showToast('Notifications could not be marked as read. Try again.', 'error'); } finally { setMarkingAll(false); }
  }

  async function open(n: InboxItem) {
    const dest = destinationOf(n);
    if (!dest) return;
    void setRead(n, true, true); // existing behaviour: opening a notification marks it read (never changes the item itself)
    if (dest !== 'resolve-task') { router.push(dest); return; }
    try {
      const t = await apiGet<{ id: string; workspaceId: string | null }>(`/tasks/${n.entityId}`, token ?? '');
      if (t.workspaceId) router.push(`/workspaces/${t.workspaceId}?task=${t.id}`);
      else showToast('This item is no longer available.', 'error');
    } catch { showToast('This item is no longer available or you no longer have access to it.', 'error'); }
  }

  // ── Grouping ──
  const groups = useMemo(() => {
    const out: Array<{ key: string; items: InboxItem[] }> = [];
    for (const n of items) { const k = kwYmd(n.createdAt); const g = out[out.length - 1]; if (g && g.key === k) g.items.push(n); else out.push({ key: k, items: [n] }); }
    return out;
  }, [items]);

  const filtered = tab !== 'all' || !!ws || !!search;
  const genuinelyEmpty = state === 'ready' && counts?.total === 0;
  const clearFilters = () => { setTab('all'); setWs(''); setSearchInput(''); setSearch(''); };
  const wsLabel = ws === '' ? 'All workspaces' : ws === 'none' ? 'General' : wsNames.get(ws) ?? 'Workspace';

  return (
    <div className="font-brand -mx-4 -mb-4 -mt-6 min-h-[calc(100vh-var(--app-header-h))] bg-[#F3F4F6] px-4 pb-8 pt-6 text-[#1C1D21] sm:-mx-6 sm:-mb-6 sm:px-6 lg:px-[30px] lg:pt-[30px]">
      <HeaderSlot side="right">
        <div className="flex items-center gap-[10px] sm:gap-[14px]">
          <button type="button" onClick={refresh} disabled={refreshing || state === 'loading'} aria-label="Refresh notifications"
            className="inline-flex h-[42px] items-center gap-[9px] rounded-[9px] px-[10px] text-[15.5px] font-medium text-[#1C1D21] hover:bg-[var(--dash-icon-box)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-60">
            <RefreshCw aria-hidden className={`h-[18px] w-[18px] text-[var(--dash-icon)] ${refreshing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          {!genuinelyEmpty && (
            <button type="button" onClick={() => setPrefsOpen(true)} aria-label="Notification preferences"
              className="inline-flex h-[44px] items-center gap-[9px] rounded-[10px] border border-[#DDE0E5] bg-white px-[12px] text-[15.5px] font-medium text-[#1C1D21] hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] sm:px-[18px]">
              <SlidersHorizontal aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} />
              <span className="hidden sm:inline">Preferences</span>
            </button>
          )}
        </div>
      </HeaderSlot>

      {genuinelyEmpty ? (
        <section className={`${CARD} flex min-h-[calc(100vh-var(--app-header-h)-64px)] flex-col items-center justify-center px-6 py-14 text-center`}>
          <EmptyInboxIllustration className="h-auto w-[min(360px,80vw)]" />
          <h2 className="mt-[26px] text-[clamp(24px,2vw,28px)] font-bold tracking-[-0.02em]">No notifications yet</h2>
          <p className="mt-[12px] max-w-[560px] text-[16px] text-[#626874]">Assignments, review requests and expiry reminders will appear here.</p>
          <button type="button" onClick={() => setPrefsOpen(true)}
            className="mt-[30px] inline-flex h-[54px] items-center gap-[12px] rounded-[10px] bg-[#E51B23] px-[30px] text-[16.5px] font-semibold text-white hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2">
            <SlidersHorizontal aria-hidden className="h-[19px] w-[19px]" strokeWidth={2} />Notification preferences
          </button>
        </section>
      ) : (
        <>
          {/* Toolbar */}
          <div className="mb-[22px] flex flex-wrap items-center gap-[12px] sm:gap-[18px]">
            <label className="flex h-[50px] w-full min-w-0 items-center gap-[12px] rounded-[10px] border border-[#DDE0E5] bg-white px-[16px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:w-[360px] xl:w-[430px]">
              <Search aria-hidden className="h-[19px] w-[19px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
              <input type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search notifications" aria-label="Search notifications"
                className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#626874] [&::-webkit-search-cancel-button]:hidden" />
              {searchInput && <button type="button" onClick={() => setSearchInput('')} aria-label="Clear search" className="text-[var(--dash-icon)] hover:text-[#1C1D21]"><X className="h-[17px] w-[17px]" /></button>}
            </label>
            <label className="relative flex h-[50px] w-full min-w-0 items-center gap-[12px] rounded-[10px] border border-[#DDE0E5] bg-white pl-[16px] pr-[14px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:w-[240px]">
              <FolderOpen aria-hidden className="h-[19px] w-[19px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
              <span className="flex-1 truncate text-[16px] font-medium">{wsLabel}</span>
              <ChevronDown aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" />
              <select aria-label="Filter by workspace" value={ws} onChange={(e) => setWs(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                <option value="">All workspaces</option>
                {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                {(hasGeneral || ws === 'none') && <option value="none">General (no workspace)</option>}
              </select>
            </label>
            <button type="button" onClick={() => void markAll()} disabled={markingAll || !counts?.unread}
              title="Marks every unread notification in your inbox as read, including ones outside the current filters."
              className="inline-flex h-[50px] items-center gap-[10px] rounded-[10px] border border-[#DDE0E5] bg-white px-[20px] text-[16px] font-medium hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:cursor-not-allowed disabled:opacity-55 sm:ml-auto">
              {markingAll ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <CheckCheck aria-hidden className="h-[19px] w-[19px]" strokeWidth={1.9} />}
              Mark all as read
            </button>
          </div>

          <section className={`${CARD} overflow-hidden`} aria-label="Notifications">
            {/* Tabs + sort */}
            <div className="flex items-stretch gap-[12px] border-b border-[#E5E7EB] pr-[18px] sm:pr-[30px]">
              <div role="tablist" aria-label="Notification categories" className="flex min-w-0 flex-1 items-stretch overflow-x-auto px-[12px] [scrollbar-width:none] sm:px-[26px]">
                {TABS.map((t, i) => {
                  const active = tab === t.key;
                  const count = t.key === 'unread' ? counts?.unread : t.key === 'critical' ? counts?.criticalUnread : undefined;
                  return (
                    <span key={t.key} className="flex shrink-0 items-stretch">
                      {i === 3 && <span aria-hidden className="mx-[14px] my-[22px] w-px bg-[#DDE0E5]" />}
                      <button type="button" role="tab" aria-selected={active} onClick={() => setTab(t.key)}
                        title={t.key === 'critical' ? 'Badge: unread critical notifications' : undefined}
                        className={`relative flex h-[66px] items-center gap-[9px] whitespace-nowrap px-[12px] text-[16px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)] sm:px-[18px] ${active ? 'font-semibold text-[#E51B23]' : 'font-medium text-[#626874] hover:text-[#1C1D21]'}`}>
                        {t.label}
                        {count !== undefined && count > 0 && (
                          <span className={`rounded-[6px] px-[8px] py-[2px] text-[13.5px] font-semibold tabular-nums ${t.key === 'critical' ? 'bg-[#FCE7E9] text-[#C51B28]' : 'bg-[#EEF1F4] text-[#454B56]'}`}>{count}</span>
                        )}
                        {active && <span aria-hidden className="absolute inset-x-[8px] bottom-0 h-[3px] rounded-full bg-[#E51B23]" />}
                      </button>
                    </span>
                  );
                })}
              </div>
              <label className="relative my-auto hidden h-[40px] shrink-0 items-center gap-[10px] rounded-[8px] px-[8px] text-[15.5px] text-[#454B56] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:flex">
                {order === 'desc' ? <ArrowDownWideNarrow aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} /> : <ArrowUpNarrowWide aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />}
                {order === 'desc' ? 'Newest first' : 'Oldest first'}
                <ChevronDown aria-hidden className="h-[17px] w-[17px]" />
                <select aria-label="Sort notifications" value={order} onChange={(e) => setOrder(e.target.value as 'desc' | 'asc')} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                  <option value="desc">Newest first</option><option value="asc">Oldest first</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end border-b border-[#E5E7EB] px-[18px] py-[8px] sm:hidden">
              <label className="relative flex h-[38px] items-center gap-[8px] text-[14.5px] text-[#454B56]">
                <ArrowDownWideNarrow aria-hidden className="h-[17px] w-[17px]" />{order === 'desc' ? 'Newest first' : 'Oldest first'}<ChevronDown aria-hidden className="h-[16px] w-[16px]" />
                <select aria-label="Sort notifications (mobile)" value={order} onChange={(e) => setOrder(e.target.value as 'desc' | 'asc')} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                  <option value="desc">Newest first</option><option value="asc">Oldest first</option>
                </select>
              </label>
            </div>

            {state === 'loading' ? (
              <div aria-busy="true" aria-label="Loading notifications" className="divide-y divide-[#E5E7EB]">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-[18px] px-[30px] py-[22px]">
                    <div className="h-[44px] w-[44px] animate-pulse rounded-[11px] bg-[#EEF1F4]" />
                    <div className="flex-1 space-y-[8px]"><div className="h-[14px] w-[38%] animate-pulse rounded bg-[#EEF1F4]" /><div className="h-[12px] w-[62%] animate-pulse rounded bg-[#F3F4F6]" /></div>
                  </div>
                ))}
              </div>
            ) : state === 'error' ? (
              <div role="alert" className="flex flex-col items-center gap-[10px] px-6 py-14 text-center">
                <AlertCircle className="h-[26px] w-[26px] text-[var(--dash-red-text)]" />
                <p className="text-[16px] font-semibold">Notifications could not be loaded</p>
                <p className="text-[14.5px] text-[#626874]">Your filters are kept. Check your connection and try again.</p>
                <button type="button" onClick={() => { setState('loading'); setNonce((n) => n + 1); }} className="mt-[4px] inline-flex h-[40px] items-center rounded-[9px] border border-[#DDE0E5] bg-white px-[18px] text-[15px] font-medium hover:border-[var(--border-strong)]">Retry</button>
              </div>
            ) : items.length === 0 ? (
              <FilteredEmpty tab={tab} filtered={filtered} onClear={clearFilters} />
            ) : (
              <div>
                {groups.map((g) => (
                  <div key={g.key} role="group" aria-label={dayHeading(g.key)}>
                    <h3 className="flex h-[50px] items-center border-b border-[#E5E7EB] bg-[#F5F6F8] px-[22px] text-[15.5px] font-semibold sm:px-[36px]">{dayHeading(g.key)}</h3>
                    <ul>
                      {g.items.map((n, i) => (
                        <Row key={n.id} n={n} last={i === g.items.length - 1} onOpen={() => void open(n)} onRead={(r) => void setRead(n, r)} />
                      ))}
                    </ul>
                  </div>
                ))}
                <div className="flex min-h-[56px] flex-wrap items-center gap-[12px] border-t border-[#E5E7EB] px-[22px] text-[14.5px] text-[#626874] sm:px-[36px]">
                  <span role="status" className="flex-1">Showing {items.length} {items.length === 1 ? 'notification' : 'notifications'}{hasMore ? ` · more ${order === 'desc' ? 'older' : 'newer'} notifications available` : ''}</span>
                  {moreErr && <span role="alert" className="text-[var(--dash-red-text)]">{moreErr}</span>}
                  {hasMore && (
                    <button type="button" onClick={() => void loadMore()} disabled={more} className="inline-flex items-center gap-[8px] font-medium text-[#1C1D21] hover:text-[var(--dash-accent)] disabled:opacity-60">
                      {more && <Loader2 className="h-[16px] w-[16px] animate-spin" />}Load more notifications{!more && <ChevronDown className="h-[17px] w-[17px]" />}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {prefsOpen && <NotificationPreferencesDrawer onClose={() => setPrefsOpen(false)} />}
    </div>
  );
}

function FilteredEmpty({ tab, filtered, onClear }: { tab: InboxTab; filtered: boolean; onClear: () => void }) {
  const [title, body] = tab === 'unread' && filtered ? ['No unread notifications', "You're all caught up."]
    : tab === 'critical' ? ['No critical notifications', 'There are no matching critical alerts.']
    : ['No matching notifications', 'Try changing your search or filters.'];
  return (
    <div className="flex flex-col items-center gap-[8px] px-6 py-16 text-center">
      <span aria-hidden className="mb-[6px] flex h-[48px] w-[48px] items-center justify-center rounded-[12px] bg-[#EEF1F4] text-[var(--dash-icon)]"><Inbox className="h-[22px] w-[22px]" strokeWidth={1.75} /></span>
      <p className="text-[17px] font-semibold">{title}</p>
      <p className="text-[15px] text-[#626874]">{body}</p>
      {filtered && <button type="button" onClick={onClear} className="mt-[8px] inline-flex h-[40px] items-center gap-[8px] rounded-[9px] border border-[#DDE0E5] bg-white px-[18px] text-[15px] font-medium hover:border-[var(--border-strong)]"><X className="h-[15px] w-[15px]" />Clear filters</button>}
    </div>
  );
}

function Row({ n, last, onOpen, onRead }: { n: InboxItem; last: boolean; onOpen: () => void; onRead: (read: boolean) => void }) {
  const k = kindOf(n.category);
  const tone = TONE[k.tone];
  const unread = !n.readAt;
  const dest = destinationOf(n);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', esc); };
  }, [menu]);
  const Icon = k.icon;
  return (
    <li className={`relative px-[18px] py-[16px] sm:px-[36px] md:py-[18px] ${unread ? 'bg-[#FDF6F7]' : 'bg-white'} ${last ? '' : 'after:absolute after:inset-x-[18px] after:bottom-0 after:h-px after:bg-[#E5E7EB] sm:after:inset-x-[32px]'}`}>
      <div className={`flex items-start gap-[14px] ${GRID}`}>
        <span className="hidden md:flex md:justify-center">{unread && <span aria-hidden className="h-[10px] w-[10px] rounded-full bg-[#E51B23]" />}</span>
        <span aria-hidden className="relative flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[11px]" style={{ backgroundColor: tone.bg, color: tone.fg }}>
          <Icon className="h-[21px] w-[21px]" strokeWidth={1.8} />
          {unread && <span className="absolute -left-[5px] -top-[5px] h-[10px] w-[10px] rounded-full bg-[#E51B23] ring-2 ring-white md:hidden" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px]">
            <span className={`text-[16px] leading-[1.35] ${unread ? 'font-semibold' : 'font-medium'} text-[#1C1D21]`}>{n.title}</span>
            {unread && <span className="sr-only">(unread)</span>}
            {n.critical && (
              <span className="inline-flex h-[26px] items-center gap-[6px] rounded-[6px] bg-[#FCE7E9] px-[9px] text-[13.5px] font-medium text-[#C51B28]">
                <CircleAlert aria-hidden className="h-[14px] w-[14px]" strokeWidth={2} />Critical
              </span>
            )}
          </p>
          <p className="mt-[4px] line-clamp-2 text-[15px] leading-[1.45] text-[#626874]" title={n.message}>{n.message}</p>
          {/* Mobile meta line */}
          <p className="mt-[8px] flex flex-wrap items-center gap-x-[14px] gap-y-[4px] text-[13.5px] text-[#626874] md:hidden">
            <span className="inline-flex items-center gap-[6px]"><FolderOpen aria-hidden className="h-[15px] w-[15px]" strokeWidth={1.75} />{n.workspaceName ?? (n.workspaceId ? 'Workspace unavailable' : 'General')}</span>
            <time dateTime={n.createdAt} title={fmtFull(n.createdAt)}>{fmtTime(n.createdAt)}</time>
          </p>
          {dest && (
            <button type="button" onClick={onOpen} className={`mt-[8px] inline-flex items-center gap-[8px] text-[15px] font-medium md:hidden ${n.critical ? 'text-[#C51B28]' : 'text-[#1C1D21]'}`}>
              {k.action}<ArrowRight aria-hidden className="h-[16px] w-[16px]" />
            </button>
          )}
        </div>
        <span className="hidden min-w-0 items-center gap-[10px] text-[15.5px] text-[#454B56] md:flex">
          <FolderOpen aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
          <span className="truncate" title={n.workspaceName ?? undefined}>{n.workspaceName ?? (n.workspaceId ? <span className="text-[#8A909C]">Workspace unavailable</span> : <span className="text-[#626874]">General</span>)}</span>
        </span>
        <time dateTime={n.createdAt} title={fmtFull(n.createdAt)} className="hidden text-right text-[15.5px] tabular-nums text-[#454B56] md:block">{fmtTime(n.createdAt)}</time>
        <span className="hidden justify-end md:flex">
          {dest ? (
            <button type="button" onClick={onOpen} aria-label={`${k.action}: ${n.title}`}
              className={`inline-flex items-center gap-[10px] rounded-[6px] py-[4px] text-[15.5px] font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] ${n.critical ? 'text-[#C51B28]' : 'text-[#1C1D21]'}`}>
              {k.action}<ArrowRight aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.9} />
            </button>
          ) : <span className="text-[14px] text-[#8A909C]">—</span>}
        </span>
        <div ref={menuRef} className="relative shrink-0">
          <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu} aria-label={`More actions for ${n.title}`}
            className="inline-flex h-[36px] w-[36px] items-center justify-center rounded-[8px] text-[#454B56] hover:bg-[#EEF1F4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
            <MoreHorizontal className="h-[20px] w-[20px]" />
          </button>
          {menu && (
            <div role="menu" className="absolute right-0 top-[40px] z-20 w-[220px] overflow-hidden rounded-[10px] border border-[#E0E2E6] bg-white py-[6px] shadow-[0_10px_30px_rgba(16,24,40,0.12)]">
              <button type="button" role="menuitem" autoFocus onClick={() => { setMenu(false); onRead(unread); }} className="flex w-full items-center gap-[10px] px-[14px] py-[10px] text-left text-[15px] hover:bg-[#F5F6F8] focus:bg-[#F5F6F8] focus:outline-none">
                {unread ? <MailOpen aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" /> : <Mail aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" />}
                {unread ? 'Mark as read' : 'Mark as unread'}
              </button>
              {dest && (
                <button type="button" role="menuitem" onClick={() => { setMenu(false); onOpen(); }} className="flex w-full items-center gap-[10px] px-[14px] py-[10px] text-left text-[15px] hover:bg-[#F5F6F8] focus:bg-[#F5F6F8] focus:outline-none">
                  <ArrowRight aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" />Open related item
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
