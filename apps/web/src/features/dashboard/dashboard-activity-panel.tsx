'use client';

/**
 * Super User dashboard — "Business activity | Notifications" panel.
 *
 * Business activity: the authorised GET /reports/audit-activity feed (same access rule as the
 * workspace Activity tab and the Audit Activity report; optional workspace scope). Consecutive
 * events by the same actor, action, item type, workspace and Kuwait day are shown as one row —
 * presentation only: every event stays in the feed, multipliers count distinct event ids, and
 * the report / workspace Activity tab keep full event-level detail.
 *
 * Notifications: the signed-in user's own recent notifications (from the dashboard overview);
 * unread count from the shared provider. Opening one marks it read, like the inbox.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Cog, Loader2 } from 'lucide-react';
import { apiGet, apiPatchAuth } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useUnreadCount } from '@/lib/unread-count-context';
import { MemberAvatar } from '@/features/workspaces/workspace-members-ui';
import { describeAction, typeLabel } from '@/features/workspaces/workspace-activity-tab';
import type { WorkspaceActivityEntry } from '@/features/workspaces/types';
import { TONE, kindOf, destinationOf, type InboxItem } from '@/features/notifications/notification-ui';
import type { DashboardOverview } from './types';

type Entry = WorkspaceActivityEntry & { workspaceId: string | null; workspaceName: string | null };
interface Group { key: string; actor: Entry['actor']; label: string; entityType: string; workspaceId: string | null; workspaceName: string | null; at: string; events: Entry[]; items: Array<{ id: string; title: string; n: number }> }

const KW = 3 * 3600_000;
const kwDay = (iso: string) => new Date(new Date(iso).getTime() + KW).toISOString().slice(0, 10);
const NOUN: Record<string, [string, string]> = { TASK: ['task', 'tasks'], PAGE: ['page', 'pages'], DOCUMENT: ['document', 'documents'], NCR_CAPA: ['issue', 'issues'], PROJECT: ['workspace', 'workspaces'] };
const FULL = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', dateStyle: 'full', timeStyle: 'short' });

function ago(iso: string, now: number): string {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}

/** "created tasks", "changed status", "uploaded file" … (lower-case, plural noun when several items). */
function phrase(g: Group): string {
  const label = g.label.toLowerCase();
  const noun = NOUN[g.entityType];
  if (label.includes(' ') || !noun) return label;
  return `${label} ${g.items.length > 1 ? noun[1] : noun[0]}`;
}

export function groupActivity(entries: Entry[]): Group[] {
  const out: Group[] = [];
  for (const e of entries) {
    const label = describeAction(e).label;
    const g = out[out.length - 1];
    const same = g && g.actor?.id === e.actor?.id && g.label === label && g.entityType === e.entityType && g.workspaceId === e.workspaceId && kwDay(g.at) === kwDay(e.createdAt);
    const target = same ? g : (() => {
      const ng: Group = { key: e.id, actor: e.actor, label, entityType: e.entityType, workspaceId: e.workspaceId, workspaceName: e.workspaceName, at: e.createdAt, events: [], items: [] };
      out.push(ng); return ng;
    })();
    target.events.push(e);
    const id = e.entityId ?? e.id;
    const item = target.items.find((x) => x.id === id);
    if (item) item.n += 1; else target.items.push({ id, title: e.entityTitle ?? 'Unavailable item', n: 1 });
  }
  return out;
}

const PREVIEW = 4;

export function DashboardActivityPanel({ data, scope, refreshKey }: { data: DashboardOverview; scope: string; refreshKey: number }) {
  const { token } = useAuth();
  const router = useRouter();
  const unread = useUnreadCount();
  const [tab, setTab] = useState<'activity' | 'notifications'>('activity');
  const [feed, setFeed] = useState<{ key: string; entries: Entry[] } | null>(null);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const feedKey = `${scope}|${refreshKey}`;

  useEffect(() => {
    if (!token) return;
    let live = true;
    const to = Date.now();
    const q = new URLSearchParams({ from: new Date(to - 365 * 86_400_000).toISOString(), to: new Date(to).toISOString(), take: '40', ...(scope ? { workspaceId: scope } : {}) });
    apiGet<{ items: Entry[] }>(`/reports/audit-activity?${q}`, token)
      .then((r) => { if (live) { setFeed({ key: feedKey, entries: r.items }); setError(false); setNow(Date.now()); } })
      .catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [token, scope, feedKey]);

  const groups = useMemo(() => (feed ? groupActivity(feed.entries).slice(0, PREVIEW) : []), [feed]);
  const loading = !feed && !error;
  const notifs = data.notificationSummary.recent.slice(0, PREVIEW);
  const unreadCount = unread.count ?? data.notificationSummary.unread;
  const viewAll = tab === 'activity' ? `/reports/audit-activity?period=year${scope ? `&ws=${scope}` : ''}` : '/notifications';

  async function openNotification(n: InboxItem) {
    const dest = destinationOf(n);
    if (!n.readAt && token) { try { await apiPatchAuth(`/notifications/${n.id}/read`, {}, token); void unread.refresh(); } catch { /* opening still works */ } }
    if (dest && dest !== 'resolve-task') router.push(dest); else router.push('/notifications');
  }

  return (
    <section aria-label="Recent activity and notifications" className="mt-6 overflow-hidden rounded-[12px] border border-[var(--dash-border)] bg-[var(--dash-card)]">
      <div className="flex items-stretch justify-between gap-3 border-b border-[var(--dash-row-border)] pr-[23px]">
        <div role="tablist" aria-label="Activity" className="flex items-stretch gap-[10px] px-[13px]">
          {([['activity', 'Business activity'], ['notifications', 'Notifications']] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`relative flex h-[56px] items-center gap-[10px] whitespace-nowrap px-[10px] text-[16.5px] outline-none focus-visible:bg-[var(--dash-icon-box)] ${tab === k ? 'font-semibold text-[var(--dash-accent)]' : 'font-medium text-[var(--dash-text-label)] hover:text-[var(--dash-text)]'}`}>
              {l}
              {k === 'notifications' && unreadCount > 0 && (
                <span className="rounded-[6px] bg-[var(--dash-red-soft)] px-[8px] py-[1px] text-[14px] font-semibold text-[var(--dash-red-text)]" aria-label={`${unreadCount} unread`}>{unreadCount}</span>
              )}
              {tab === k && <span aria-hidden="true" className="absolute inset-x-[6px] bottom-[-1px] h-[3px] rounded-full bg-[var(--dash-accent)]" />}
            </button>
          ))}
        </div>
        <Link href={viewAll} className="inline-flex items-center gap-2 self-center text-[15px] font-medium hover:text-[var(--dash-accent)]">
          View all <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {tab === 'activity' ? (
        loading ? (
          <p className="flex items-center gap-2 px-[23px] py-[18px] text-[14px] text-[var(--dash-text-secondary)]"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Loading activity…</p>
        ) : error ? (
          <p role="alert" className="px-[23px] py-[18px] text-[14px] text-[var(--dash-red-text)]">Recent activity could not be loaded.</p>
        ) : groups.length === 0 ? (
          <p className="px-[23px] py-[18px] text-[14px] text-[var(--dash-text-secondary)]">No recent business activity{scope ? ' in this workspace' : ''}.</p>
        ) : (
          <ul>
            {groups.map((g, i) => {
              const href = g.workspaceId ? (g.items.length === 1 && g.entityType === 'TASK' && g.events[0].entityId ? `/workspaces/${g.workspaceId}?task=${g.items[0].id}` : `/workspaces/${g.workspaceId}?attention=activity`) : '/reports/audit-activity';
              const shown = g.items.slice(0, 4);
              return (
                <li key={g.key} className={i > 0 ? 'border-t border-[var(--dash-row-border)]' : ''}>
                  <Link href={href} className="flex min-h-[64px] items-center gap-[14px] px-[23px] py-[10px] outline-none transition-colors hover:bg-[var(--dash-table-head)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)]">
                    {g.actor ? <MemberAvatar id={g.actor.id} name={g.actor.fullName} size={36} /> : <span aria-hidden className="flex h-[36px] w-[36px] items-center justify-center rounded-full bg-[#EEF1F4] text-[var(--dash-icon)]"><Cog className="h-[17px] w-[17px]" /></span>}
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[14px] gap-y-[6px]">
                      <span className="text-[15.5px]"><b className="font-semibold">{g.actor?.fullName ?? 'System'}</b> <span className="text-[var(--dash-text-label)]">{phrase(g)}{g.workspaceName ? ` in ${g.workspaceName}` : ''}</span></span>
                      <span className="flex flex-wrap gap-[8px]">
                        {shown.map((it) => {
                          const Icon = describeAction(g.events[0]).icon;
                          return (
                            <span key={it.id} className="inline-flex h-[30px] max-w-[200px] items-center gap-[7px] rounded-[7px] border border-[var(--dash-border)] bg-white px-[10px] text-[14px]" title={`${typeLabel(g.entityType)}: ${it.title}${it.n > 1 ? ` (${it.n} events)` : ''}`}>
                              <Icon aria-hidden className="h-[14px] w-[14px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
                              <span className="truncate">{it.title}</span>
                              {it.n > 1 && <span className="shrink-0 text-[var(--dash-text-secondary)]">×{it.n}</span>}
                            </span>
                          );
                        })}
                        {g.items.length > shown.length && <span className="inline-flex h-[30px] items-center px-[4px] text-[14px] text-[var(--dash-text-secondary)]">+{g.items.length - shown.length} more</span>}
                      </span>
                    </span>
                    <time dateTime={g.at} title={FULL.format(new Date(g.at))} className="shrink-0 whitespace-nowrap text-[14.5px] text-[var(--dash-text-secondary)]">{ago(g.at, now)}</time>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--dash-icon)]" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )
      ) : notifs.length === 0 ? (
        <p className="px-[23px] py-[18px] text-[14px] text-[var(--dash-text-secondary)]">You have no notifications.</p>
      ) : (
        <ul>
          {notifs.map((raw, i) => {
            const r = raw;
            const n: InboxItem = { id: r.id, category: r.category, severity: r.severity ?? 'INFO', title: r.title, message: r.message, entityType: r.entityType ?? null, entityId: r.entityId ?? null, workspaceId: r.workspaceId ?? null, workspaceName: null, deepLink: r.deepLink ?? null, readAt: r.readAt ?? null, createdAt: r.createdAt, critical: r.severity === 'ERROR' || r.severity === 'CRITICAL' };
            const k = kindOf(n.category); const tone = TONE[k.tone]; const Icon = k.icon;
            return (
              <li key={n.id} className={i > 0 ? 'border-t border-[var(--dash-row-border)]' : ''}>
                <button type="button" onClick={() => void openNotification(n)} className={`flex min-h-[64px] w-full items-center gap-[14px] px-[23px] py-[10px] text-left outline-none transition-colors hover:bg-[var(--dash-table-head)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)] ${n.readAt ? '' : 'bg-[#FDF6F7]'}`}>
                  <span aria-hidden className="w-[8px] shrink-0">{!n.readAt && <span className="block h-[8px] w-[8px] rounded-full bg-[#E51B23]" />}</span>
                  <span aria-hidden className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[9px]" style={{ backgroundColor: tone.bg, color: tone.fg }}><Icon className="h-[18px] w-[18px]" strokeWidth={1.8} /></span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[15.5px] ${n.readAt ? 'font-medium' : 'font-semibold'}`}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>
                    <span className="block truncate text-[14px] text-[var(--dash-text-secondary)]">{n.message}</span>
                  </span>
                  <time dateTime={n.createdAt} title={FULL.format(new Date(n.createdAt))} className="shrink-0 whitespace-nowrap text-[14.5px] text-[var(--dash-text-secondary)]">{ago(n.createdAt, now)}</time>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--dash-icon)]" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
