/**
 * Report scope (Unit 76): reporting period + department + workspace, kept in the URL so a
 * report can be refreshed, shared internally and reopened from the Report Center.
 * Periods are Asia/Kuwait calendar days (UTC+3, no DST); the API receives an exact
 * [from, to) instant range. IDs from the URL only narrow the server-side authorised scope.
 */

export type PeriodPreset = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'custom';

export interface ReportScope {
  period: PeriodPreset;
  /** yyyy-mm-dd, only for custom */
  from: string;
  to: string;
  /** department id, 'none' (no department) or '' (all) */
  dept: string;
  /** workspace id or '' (all) */
  ws: string;
}

export const DEFAULT_SCOPE: ReportScope = { period: 'month', from: '', to: '', dept: '', ws: '' };
export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  today: 'Today', week: 'This week', month: 'This month', quarter: 'This quarter', year: 'This year', custom: 'Custom range',
};

const KW = 3 * 3600_000;
const DAY = 86_400_000;
const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
const idRe = /^[A-Za-z0-9_-]{1,64}$/;

export const kwYmd = (t: number | Date) => new Date((t instanceof Date ? t.getTime() : t) + KW).toISOString().slice(0, 10);
const kwStart = (ymd: string) => new Date(`${ymd}T00:00:00+03:00`);

/** Calendar days [fromYmd, toYmd] (inclusive) for a scope; presets end today (period-to-date). */
export function scopeDays(s: ReportScope, now = Date.now()): { fromYmd: string; toYmd: string } {
  const today = kwYmd(now);
  const [y, m, d] = today.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  switch (s.period) {
    case 'today': return { fromYmd: today, toYmd: today };
    case 'week': {
      // Monday-based week (existing Reports convention), in Kuwait days.
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
      const back = (dow + 6) % 7;
      return { fromYmd: kwYmd(kwStart(today).getTime() - back * DAY), toYmd: today };
    }
    case 'quarter': return { fromYmd: `${y}-${pad(Math.floor((m - 1) / 3) * 3 + 1)}-01`, toYmd: today };
    case 'year': return { fromYmd: `${y}-01-01`, toYmd: today };
    case 'custom': {
      const f = ymdRe.test(s.from) ? s.from : `${y}-${pad(m)}-01`;
      const t = ymdRe.test(s.to) ? s.to : today;
      return f <= t ? { fromYmd: f, toYmd: t } : { fromYmd: t, toYmd: f };
    }
    case 'month':
    default: return { fromYmd: `${y}-${pad(m)}-01`, toYmd: today };
  }
}

/** API instants: [start of first day, min(now, end of last day)). */
export function scopeRange(s: ReportScope, now = Date.now()): { from: string; to: string } {
  const { fromYmd, toYmd } = scopeDays(s, now);
  const end = Math.min(now, kwStart(toYmd).getTime() + DAY);
  const start = kwStart(fromYmd).getTime();
  return { from: new Date(start).toISOString(), to: new Date(Math.max(end, start + 1)).toISOString() };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "1–16 Dec 2026", "28 Nov – 3 Dec 2026", "30 Dec 2025 – 2 Jan 2026". */
export function rangeLabel(fromYmd: string, toYmd: string) {
  const [fy, fm, fd] = fromYmd.split('-').map(Number);
  const [ty, tm, td] = toYmd.split('-').map(Number);
  if (fromYmd === toYmd) return `${td} ${MON[tm - 1]} ${ty}`;
  if (fy === ty && fm === tm) return `${fd}–${td} ${MON[tm - 1]} ${ty}`;
  if (fy === ty) return `${fd} ${MON[fm - 1]} – ${td} ${MON[tm - 1]} ${ty}`;
  return `${fd} ${MON[fm - 1]} ${fy} – ${td} ${MON[tm - 1]} ${ty}`;
}
export const scopeLabel = (s: ReportScope) => { const d = scopeDays(s); return rangeLabel(d.fromYmd, d.toYmd); };

export function parseScope(sp: URLSearchParams | null): ReportScope {
  if (!sp) return DEFAULT_SCOPE;
  const p = sp.get('period') as PeriodPreset | null;
  const period: PeriodPreset = p && p in PERIOD_LABEL ? p : 'month';
  const from = sp.get('from') ?? '', to = sp.get('to') ?? '';
  const dept = sp.get('dept') ?? '', ws = sp.get('ws') ?? '';
  return {
    period,
    from: period === 'custom' && ymdRe.test(from) ? from : '',
    to: period === 'custom' && ymdRe.test(to) ? to : '',
    dept: dept === 'none' || idRe.test(dept) ? dept : '',
    ws: idRe.test(ws) ? ws : '',
  };
}

export function scopeQuery(s: ReportScope): string {
  const p = new URLSearchParams();
  if (s.period !== 'month') p.set('period', s.period);
  if (s.period === 'custom') { if (s.from) p.set('from', s.from); if (s.to) p.set('to', s.to); }
  if (s.dept) p.set('dept', s.dept);
  if (s.ws) p.set('ws', s.ws);
  const q = p.toString();
  return q ? `?${q}` : '';
}

/** Render-stable identity of a scope (Kuwait days + filters). Unlike apiQuery it does not
 *  embed the current instant, so it is safe as a fetch key / effect dependency. */
export function scopeKey(s: ReportScope): string {
  const d = scopeDays(s);
  return `${d.fromYmd}|${d.toYmd}|${s.dept}|${s.ws}`;
}

/** Query string for the report APIs. */
export function apiQuery(s: ReportScope, extra: Record<string, string> = {}): string {
  const r = scopeRange(s);
  const p = new URLSearchParams({ from: r.from, to: r.to, ...extra });
  if (s.dept) p.set('departmentId', s.dept);
  if (s.ws) p.set('workspaceId', s.ws);
  return p.toString();
}

export const sameScope = (a: ReportScope, b: ReportScope) => a.period === b.period && a.from === b.from && a.to === b.to && a.dept === b.dept && a.ws === b.ws;

const STORE = 'auditflow.reportScope';
export function rememberScope(s: ReportScope) { try { sessionStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private mode */ } }
export function recallScope(): ReportScope | null {
  try { const v = sessionStorage.getItem(STORE); if (!v) return null; return parseScope(new URLSearchParams(scopeQuery({ ...DEFAULT_SCOPE, ...JSON.parse(v) }).slice(1))); } catch { return null; }
}

export const KW_DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric' });
export const KW_DATETIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** "16 Dec 2026, 09:14" */
export const asOf = (iso: string) => KW_DATETIME.format(new Date(iso));
export const fmtDate = (iso: string | null | undefined) => (iso ? KW_DATE.format(new Date(iso)) : '—');

export interface ReportOptions {
  departments: Array<{ id: string; name: string }>;
  workspaces: Array<{ id: string; name: string; departmentId: string | null }>;
  hasUnlinkedWorkspaces: boolean;
}
