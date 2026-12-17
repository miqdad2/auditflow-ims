'use client';

/**
 * Global notification center (Unit 81) — the header bell and its dropdown.
 *
 * The bell is the primary way into notifications on every authenticated page (Notifications
 * left the sidebar). It reuses the existing inbox API end to end:
 *   - list:   GET /notifications?paged=1&take=…&tab=unread (server filters, keyset paging,
 *             workspace names only where the reader can still see the workspace);
 *   - count:  the shared UnreadCountProvider (GET /notifications/unread-count + socket);
 *   - read:   PATCH /notifications/:id/read and /notifications/read-all.
 * A failed load shows an error with Retry — it is never presented as an empty inbox.
 * The full /notifications page remains the secondary history view ("View all notifications").
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Bell, CheckCheck, SlidersHorizontal, Loader2, AlertCircle, ArrowRight, BellOff } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useToast } from '@/lib/toast-provider';
import { useUnreadCount } from '@/lib/unread-count-context';
import { apiGet, apiPatchAuth } from '@/lib/api';
import { NotificationPreferencesDrawer } from './notification-preferences-drawer';
import { TONE, kindOf, destinationOf, kwYmd, fmtFull, type InboxItem, type InboxPage } from './notification-ui';

const TAKE = 20;

export const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

/** "Today" / "Yesterday" / "Earlier", by Kuwait calendar day. */
export function bucketOf(iso: string, now = Date.now()): 'Today' | 'Yesterday' | 'Earlier' {
  const d = kwYmd(iso);
  if (d === kwYmd(now)) return 'Today';
  if (d === kwYmd(now - 86_400_000)) return 'Yesterday';
  return 'Earlier';
}

export function relativeTime(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'Just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuwait' });
}

/** Expiry facts stated in the message (automatic reminders and the older manual-check wording). */
export function expiryChip(n: Pick<InboxItem, 'category' | 'message'>): { text: string; tone: 'red' | 'amber' } | null {
  if (n.category !== 'FILE_EXPIRED' && n.category !== 'FILE_EXPIRING') return null;
  const m = n.message;
  const ago = /expired on ([^()]+?)(?: \((\d+) days? ago\))?\.?$/.exec(m);
  if (ago) return { text: `Expired ${ago[1].trim()}`, tone: 'red' };
  if (/has expired/.test(m) || n.category === 'FILE_EXPIRED') return { text: 'Expired', tone: 'red' };
  if (/expires today/.test(m)) return { text: 'Expires today', tone: 'red' };
  if (/expires tomorrow/.test(m)) return { text: '1 day left', tone: 'red' };
  const days = /expire(?:s)? in (\d+) days?/.exec(m);
  if (days) { const d = Number(days[1]); return { text: `${d} day${d === 1 ? '' : 's'} left`, tone: d <= 7 ? 'red' : 'amber' }; }
  return { text: 'Expiring soon', tone: 'amber' };
}

type View = 'all' | 'unread';

export function NotificationBell() {
  const { token } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const { count, refresh: refreshCount, tick } = useUnreadCount();
  const unread = count ?? 0;
  const panelId = useId();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('all');
  const [items, setItems] = useState<InboxItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [more, setMore] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const seq = useRef(0);
  // Clock for Today/Yesterday grouping and relative times: set on load, ticks each minute while open.
  const [now, setNow] = useState(0);

  const url = useCallback((extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ paged: '1', take: String(TAKE), ...(view === 'unread' ? { tab: 'unread' } : {}), ...extra });
    return `/notifications?${p.toString()}`;
  }, [view]);

  const load = useCallback(async (quiet: boolean) => {
    if (!token) return;
    const mine = ++seq.current;
    if (!quiet) setState('loading');
    try {
      const r = await apiGet<InboxPage>(url(), token);
      if (mine !== seq.current) return;
      setItems(r.items); setCursor(r.nextCursor); setHasMore(r.hasMore); setState('ready'); setNow(Date.now());
    } catch {
      if (mine !== seq.current) return;
      // Keep showing what was loaded if a background refresh fails; otherwise show the error state.
      setState((s) => (quiet && s === 'ready' ? s : 'error'));
    }
  }, [token, url]);

  // Load on open and when the filter changes; reload quietly on live changes while open.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void load(false), 0);
    return () => clearTimeout(t);
  }, [open, load]);
  const lastTick = useRef(tick);
  useEffect(() => {
    if (tick === lastTick.current) return;
    lastTick.current = tick;
    if (!open) return;
    const t = setTimeout(() => void load(true), 250);
    return () => clearTimeout(t);
  }, [tick, open, load]);

  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [open]);

  // Close on outside click / Escape (focus returns to the bell).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  async function loadMore() {
    if (!token || !cursor || more) return;
    setMore(true);
    const mine = seq.current;
    try {
      const r = await apiGet<InboxPage>(url({ cursor }), token);
      if (mine !== seq.current) return;
      setItems((p) => { const ids = new Set(p.map((x) => x.id)); return [...p, ...r.items.filter((x) => !ids.has(x.id))]; });
      setCursor(r.nextCursor); setHasMore(r.hasMore);
    } catch { showToast('More notifications could not be loaded. Try again.', 'error'); } finally { setMore(false); }
  }

  async function markAll() {
    if (!token || markingAll || unread === 0) return;
    setMarkingAll(true);
    try {
      await apiPatchAuth('/notifications/read-all', {}, token);
      const nowIso = new Date().toISOString();
      setItems((p) => (view === 'unread' ? [] : p.map((x) => (x.readAt ? x : { ...x, readAt: nowIso }))));
      if (view === 'unread') { setHasMore(false); setCursor(null); }
      void refreshCount();
    } catch { showToast('Notifications could not be marked as read. Try again.', 'error'); } finally { setMarkingAll(false); }
  }

  async function openItem(n: InboxItem) {
    const dest = destinationOf(n);
    if (!n.readAt && token) {
      setItems((p) => p.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      apiPatchAuth(`/notifications/${n.id}/read`, {}, token).then(() => refreshCount()).catch(() => {
        setItems((p) => p.map((x) => (x.id === n.id ? { ...x, readAt: null } : x)));
      });
    }
    if (!dest) return;
    setOpen(false);
    if (dest !== 'resolve-task') { router.push(dest); return; }
    try {
      const t = await apiGet<{ id: string; workspaceId: string | null }>(`/tasks/${n.entityId}`, token ?? '');
      if (t.workspaceId) router.push(`/workspaces/${t.workspaceId}?task=${t.id}`);
      else showToast('This item is no longer available.', 'error');
    } catch { showToast('This item is no longer available or you no longer have access to it.', 'error'); }
  }

  const groups = useMemo(() => {
    const out: Array<{ label: string; items: InboxItem[] }> = [];
    for (const n of items) {
      const label = bucketOf(n.createdAt, now);
      const g = out[out.length - 1];
      if (g && g.label === label) g.items.push(n); else out.push({ label, items: [n] });
    }
    return out;
  }, [items, now]);

  const label = `Notifications${unread > 0 ? ` (${unread} unread)` : ''}`;

  return (
    <div className="relative" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`relative flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-icon-box)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] ${open ? 'bg-[var(--dash-icon-box)]' : ''}`}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-testid="notification-bell"
      >
        <Bell className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
        {unread > 0 && (
          <span
            data-testid="notification-badge"
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-[var(--dash-accent)] px-1 text-[10px] font-bold leading-none text-white tabular-nums"
          >
            {badgeText(unread)}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Notifications"
          data-testid="notification-panel"
          className="font-brand z-40 flex flex-col overflow-hidden rounded-[12px] border border-[#E0E2E6] bg-white text-[#1C1D21] shadow-[0_12px_32px_rgba(16,24,40,0.14)] max-sm:fixed max-sm:inset-x-2 max-sm:top-[calc(var(--app-header-h)+6px)] sm:absolute sm:right-0 sm:top-[calc(100%+8px)] sm:w-[420px]"
          style={{ maxHeight: 'min(620px, calc(100vh - var(--app-header-h) - 24px))' }}
        >
          {/* Heading */}
          <div className="flex items-center justify-between gap-3 border-b border-[#EEF0F3] px-4 pb-3 pt-[14px]">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="text-[16px] font-semibold tracking-[-0.01em]">Notifications</h3>
              {unread > 0 && (
                <span className="whitespace-nowrap rounded-full bg-[#FCE7E9] px-2 py-[2px] text-[12px] font-semibold text-[#C51B28] tabular-nums" data-testid="notification-panel-unread">
                  {badgeText(unread)} unread
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={markAll}
                disabled={markingAll || unread === 0}
                className="inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2 text-[13px] font-medium text-[var(--dash-accent)] hover:bg-[#FCE7E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:cursor-default disabled:text-[#9AA0AA] disabled:hover:bg-transparent"
              >
                {markingAll ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCheck className="h-4 w-4" aria-hidden />}
                Mark all as read
              </button>
              <button
                type="button"
                onClick={() => { setPrefsOpen(true); setOpen(false); }}
                aria-label="Notification preferences"
                title="Notification preferences"
                className="flex h-8 w-8 items-center justify-center rounded-[7px] text-[var(--dash-icon)] hover:bg-[var(--dash-icon-box)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>

          {/* Filter */}
          <div className="flex gap-1 px-4 pt-3" role="tablist" aria-label="Filter notifications">
            {(['all', 'unread'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`h-8 rounded-full px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] ${view === v ? 'bg-[#1C1D21] text-white' : 'text-[#4A505C] hover:bg-[var(--dash-icon-box)]'}`}
              >
                {v === 'all' ? 'All' : `Unread${unread > 0 ? ` (${badgeText(unread)})` : ''}`}
              </button>
            ))}
          </div>

          {/* Body */}
          <div className="min-h-[120px] flex-1 overflow-y-auto overscroll-contain px-2 pb-2 pt-2" data-testid="notification-panel-body">
            {(state === 'loading' || state === 'idle') && (
              <ul aria-label="Loading notifications" className="space-y-1 px-2 py-1">
                {[0, 1, 2, 3].map((i) => (
                  <li key={i} className="flex gap-3 py-2">
                    <span className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-[#EEF0F3]" />
                    <span className="flex-1 space-y-2 pt-1">
                      <span className="block h-3 w-2/3 animate-pulse rounded bg-[#EEF0F3]" />
                      <span className="block h-3 w-full animate-pulse rounded bg-[#F3F4F6]" />
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {state === 'error' && (
              <div role="alert" className="flex flex-col items-center px-6 py-8 text-center" data-testid="notification-panel-error">
                <AlertCircle className="h-7 w-7 text-[var(--state-error)]" aria-hidden />
                <p className="mt-2 text-[14px] font-semibold">Notifications could not be loaded</p>
                <p className="mt-1 text-[13px] text-[#5B6270]">Your notifications are safe — this is a connection problem, not an empty inbox.</p>
                <button type="button" onClick={() => void load(false)} className="mt-3 h-8 rounded-[8px] border border-[#DDE0E5] px-3 text-[13px] font-medium hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
                  Retry
                </button>
              </div>
            )}

            {state === 'ready' && items.length === 0 && (
              <div className="flex flex-col items-center px-6 py-10 text-center" data-testid="notification-panel-empty">
                <BellOff className="h-7 w-7 text-[#9AA0AA]" aria-hidden />
                <p className="mt-2 text-[14px] font-semibold">{view === 'unread' ? 'You’re all caught up' : 'No notifications yet'}</p>
                <p className="mt-1 text-[13px] text-[#5B6270]">
                  {view === 'unread' ? 'There are no unread notifications.' : 'Task, document, approval and expiry alerts will appear here.'}
                </p>
              </div>
            )}

            {state === 'ready' && groups.map((g) => (
              <section key={g.label} aria-label={g.label}>
                <h4 className="px-2 pb-1 pt-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#7A808C]">{g.label}</h4>
                <ul>
                  {g.items.map((n) => {
                    const k = kindOf(n.category);
                    const Icon = k.icon;
                    const tone = TONE[k.tone];
                    const chip = expiryChip(n);
                    const isUnread = !n.readAt;
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => void openItem(n)}
                          data-testid="notification-item"
                          data-unread={isUnread ? 'true' : 'false'}
                          className={`group flex w-full gap-3 rounded-[9px] px-2 py-[10px] text-left transition-colors hover:bg-[#F5F6F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] ${isUnread ? 'bg-[#FFF8F8]' : ''}`}
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: tone.bg, color: tone.fg }}>
                            <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start gap-2">
                              <span className={`min-w-0 flex-1 text-[13.5px] leading-[1.35] ${isUnread ? 'font-semibold' : 'font-medium text-[#33373F]'}`}>{n.title}</span>
                              {isUnread && <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full bg-[var(--dash-accent)]" aria-label="Unread" />}
                            </span>
                            <span className="mt-[2px] line-clamp-2 block text-[13px] leading-[1.4] text-[#4A505C]">{n.message}</span>
                            <span className="mt-[6px] flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#6B7280]">
                              {chip && (
                                <span className="rounded-full px-2 py-[1px] font-semibold" style={{ backgroundColor: TONE[chip.tone].bg, color: TONE[chip.tone].fg }}>
                                  {chip.text}
                                </span>
                              )}
                              {n.workspaceName && <span className="max-w-[180px] truncate" title={n.workspaceName}>{n.workspaceName}</span>}
                              {n.workspaceName && <span aria-hidden>·</span>}
                              <time dateTime={n.createdAt} title={fmtFull(n.createdAt)}>{relativeTime(n.createdAt, now)}</time>
                              {destinationOf(n) && (
                                <span className="ml-auto hidden items-center gap-1 font-medium text-[var(--dash-accent)] group-hover:inline-flex group-focus-visible:inline-flex">
                                  {k.action}<ArrowRight className="h-3 w-3" aria-hidden />
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            {state === 'ready' && hasMore && (
              <div className="px-2 py-2">
                <button type="button" onClick={loadMore} disabled={more} className="flex h-8 w-full items-center justify-center gap-2 rounded-[8px] text-[13px] font-medium text-[#4A505C] hover:bg-[var(--dash-icon-box)] disabled:opacity-60">
                  {more && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Load older notifications
                </button>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-[#EEF0F3] p-2">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="flex h-9 items-center justify-center gap-1.5 rounded-[8px] text-[13.5px] font-semibold text-[var(--dash-accent)] hover:bg-[#FCE7E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
              data-testid="notification-view-all"
            >
              View all notifications <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>
      )}

      {/* The dropdown (the drawer's opener) is gone by now, so focus returns to the bell. */}
      {prefsOpen && <NotificationPreferencesDrawer onClose={() => { setPrefsOpen(false); setTimeout(() => buttonRef.current?.focus(), 0); }} />}
    </div>
  );
}
