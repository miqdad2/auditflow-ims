'use client';

/**
 * Notification preferences drawer (Notifications redesign).
 * In-app preferences are personal and persisted on the server (GET/PUT /notifications/preferences):
 * they control FUTURE delivery of optional notification groups only. History, read state and
 * business detection (expiry, overdue, approvals) are never affected. Critical notifications
 * (severity ERROR/CRITICAL) are always delivered — there is no policy allowing them to be muted,
 * so that switch is shown locked on.
 * "Alerts on this device" keeps the existing browser-only pop-up / sound / desktop settings.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  SlidersHorizontal, X, SquareCheckBig, FileText, TriangleAlert, CalendarDays, UserPlus, MessageSquareText,
  CircleAlert, Lock, Loader2, AlertCircle, ChevronDown, MonitorSmartphone,
} from 'lucide-react';
import { apiGet, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useToast } from '@/lib/toast-provider';
import { loadNotificationPrefs, saveNotificationPrefs, type NotificationPrefs, type SoundPref } from './notification-prefs';
import { getDesktopPermission, requestDesktopPermission } from './desktop-notifications';

type Group = 'tasks' | 'documents' | 'issues' | 'expiry' | 'requests' | 'mentions';
const ROWS: Array<{ key: Group; title: string; desc: string; icon: typeof FileText }> = [
  { key: 'tasks',     title: 'Task assignments',            desc: 'A task is assigned to you.',                         icon: SquareCheckBig },
  { key: 'documents', title: 'Documents',                   desc: 'A document needs your review or receives approval.', icon: FileText },
  { key: 'issues',    title: 'Issues & corrective actions', desc: 'A finding is assigned, verified or closed.',          icon: TriangleAlert },
  { key: 'expiry',    title: 'Expiry reminders',            desc: 'A file you manage is nearing its expiry date.',       icon: CalendarDays },
  // Workspace access requests do not exist in AuditFlow ISO; approval requests do.
  { key: 'requests',  title: 'Requests',                    desc: 'Someone needs your approval on a task request.',     icon: UserPlus },
  { key: 'mentions',  title: 'Mentions',                    desc: 'Someone mentions you in a comment.',                 icon: MessageSquareText },
];
type Prefs = Record<Group, boolean>;

async function putPrefs(groups: Prefs, token: string): Promise<{ groups: Prefs }> {
  const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
  const r = await fetch(`${API_URL}/notifications/preferences`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ groups }) });
  if (!r.ok) { const b = await r.json().catch(() => ({})); throw new ApiError((b as { message?: string }).message ?? 'Save failed', r.status); }
  return r.json();
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange?: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange?.(!on)}
      className={`relative inline-flex h-[30px] w-[54px] shrink-0 items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed ${on ? 'bg-[#E51B23]' : 'bg-[#B8BFC8]'} ${disabled ? 'opacity-80' : ''}`}>
      <span aria-hidden className={`absolute left-[3px] h-[24px] w-[24px] rounded-full bg-white shadow-[0_1px_2px_rgba(16,24,40,0.25)] transition-transform duration-150 ${on ? 'translate-x-[24px]' : ''}`} />
    </button>
  );
}

export function NotificationPreferencesDrawer({ onClose }: { onClose: () => void }) {
  const { token } = useAuth();
  const { showToast } = useToast();
  const panelRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [saved, setSaved] = useState<Prefs | null>(null);
  const [draft, setDraft] = useState<Prefs | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const [deviceOpen, setDeviceOpen] = useState(false);

  useEffect(() => {
    openerRef.current = document.activeElement as HTMLElement | null;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setTimeout(() => panelRef.current?.querySelector<HTMLElement>('button[aria-label="Close"]')?.focus(), 0);
    return () => { document.body.style.overflow = prev; openerRef.current?.focus?.(); };
  }, []);

  useEffect(() => {
    if (!token) return;
    let live = true;
    apiGet<{ groups: Prefs }>('/notifications/preferences', token)
      .then((r) => { if (live) { setSaved(r.groups); setDraft(r.groups); setLoadState('ready'); } })
      .catch(() => { if (live) setLoadState('error'); });
    return () => { live = false; };
  }, [token, nonce]);

  const dirty = !!saved && !!draft && ROWS.some((r) => saved[r.key] !== draft[r.key]);

  const close = useCallback(() => { if (!saving) onClose(); }, [saving, onClose]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const f = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  async function save() {
    if (!draft || !token || saving) return;
    setSaving(true); setError('');
    try {
      const r = await putPrefs(draft, token);
      setSaved(r.groups); setDraft(r.groups);
      showToast('Notification preferences saved', 'success');
      onClose();
    } catch (e) {
      setError(e instanceof ApiError && e.statusCode === 400 ? 'These preferences could not be saved. Refresh and try again.' : 'Your preferences were not saved. Check your connection and try again.');
    } finally { setSaving(false); }
  }

  return (
    <div className="font-brand fixed inset-0 z-50 flex justify-end" onKeyDown={onKeyDown}>
      <div aria-hidden className="absolute inset-0 bg-[rgba(17,20,26,0.42)]" onClick={close} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="np-title" aria-describedby="np-sub"
        className="relative flex h-full w-full max-w-[600px] flex-col bg-white text-[var(--dash-text)] shadow-[-16px_0_40px_rgba(16,24,40,0.16)]">
        <header className="flex items-center gap-[16px] border-b border-[#E5E7EB] px-[24px] py-[20px] sm:px-[36px] sm:py-[24px]">
          <span aria-hidden className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-[11px] bg-[var(--dash-red-soft)] text-[var(--dash-accent)]">
            <SlidersHorizontal className="h-[22px] w-[22px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="np-title" className="text-[21px] font-bold leading-tight tracking-[-0.015em]">Notification preferences</h2>
            <p id="np-sub" className="mt-[3px] text-[15px] text-[var(--dash-text-secondary)]">Personal settings</p>
          </div>
          <button type="button" onClick={close} aria-label="Close" disabled={saving}
            className="-mr-[6px] inline-flex h-[38px] w-[38px] items-center justify-center rounded-[8px] text-[var(--dash-icon)] hover:bg-[#F0F2F5] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-40">
            <X className="h-[21px] w-[21px]" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-[24px] pb-[28px] pt-[30px] sm:px-[36px]">
          <h3 className="text-[19px] font-semibold tracking-[-0.01em]">In-app notifications</h3>
          <p className="mt-[8px] text-[15px] text-[var(--dash-text-secondary)]">Choose which updates appear in your inbox across all workspaces.</p>

          {loadState === 'loading' && (
            <div aria-busy="true" aria-label="Loading preferences" className="mt-[24px] space-y-[18px]">
              {ROWS.map((r) => <div key={r.key} className="h-[58px] animate-pulse rounded-[10px] bg-[#F1F3F6]" />)}
            </div>
          )}
          {loadState === 'error' && (
            <div role="alert" className="mt-[24px] flex items-center gap-[10px] rounded-[10px] border border-[var(--ws-crit-border)] bg-[var(--ws-crit-tint)] px-[14px] py-[12px] text-[14.5px] text-[var(--dash-red-text)]">
              <AlertCircle className="h-[17px] w-[17px] shrink-0" /><span className="flex-1">Your preferences could not be loaded.</span>
              <button type="button" onClick={() => { setLoadState('loading'); setNonce((n) => n + 1); }} className="font-semibold underline">Retry</button>
            </div>
          )}
          {loadState === 'ready' && draft && (
            <ul className="mt-[18px]">
              {ROWS.map((r, i) => (
                <li key={r.key} className={`flex items-center gap-[18px] py-[18px] ${i < ROWS.length - 1 ? 'border-b border-[#E5E7EB]' : ''}`}>
                  <span aria-hidden className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[10px] bg-[#F1F3F6] text-[var(--dash-icon)]">
                    <r.icon className="h-[21px] w-[21px]" strokeWidth={1.7} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span id={`np-${r.key}`} className="block text-[16px] font-semibold">{r.title}</span>
                    <span className="mt-[2px] block text-[14.5px] text-[var(--dash-text-secondary)]">{r.desc}</span>
                  </span>
                  <Switch on={draft[r.key]} label={r.title} disabled={saving} onChange={(v) => setDraft((d) => (d ? { ...d, [r.key]: v } : d))} />
                </li>
              ))}
            </ul>
          )}

          {/* Critical alerts — always delivered (locked) */}
          <div className="mt-[22px] flex items-start gap-[14px] rounded-[12px] border border-[#E0E2E6] bg-[#F7F8FA] px-[20px] py-[18px]">
            <CircleAlert aria-hidden className="mt-[2px] h-[20px] w-[20px] shrink-0 text-[var(--dash-accent)]" strokeWidth={2} />
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-semibold">Always show critical alerts</span>
              <span className="mt-[3px] block text-[14.5px] text-[var(--dash-text-secondary)]">Include critical alerts even when their category is off.</span>
              <span className="mt-[8px] flex items-center gap-[6px] text-[13.5px] text-[var(--dash-text-label)]">
                <Lock aria-hidden className="h-[14px] w-[14px]" />Required for ISO compliance — expired files, overdue tasks and rejected items are always delivered.
              </span>
            </span>
            <Switch on label="Always show critical alerts (required, cannot be turned off)" disabled />
          </div>

          <p className="mt-[16px] text-[13.5px] leading-[1.5] text-[var(--dash-text-secondary)]">
            Turning a category off stops new in-app notifications of that type. Existing notifications stay in your inbox, and tasks, files and issues are still tracked in their workspaces and reports. Email settings are not changed here.
          </p>

          <DeviceAlerts open={deviceOpen} onToggle={() => setDeviceOpen((v) => !v)} />
        </div>

        <footer className="border-t border-[#E5E7EB] px-[24px] py-[18px] sm:px-[36px]">
          {error && (
            <p role="alert" className="mb-[12px] flex items-center gap-[8px] text-[14px] text-[var(--dash-red-text)]"><AlertCircle className="h-[16px] w-[16px] shrink-0" />{error}</p>
          )}
          <div className="flex items-center justify-end gap-[14px]">
            <button type="button" onClick={close} disabled={saving}
              className="inline-flex h-[50px] items-center rounded-[10px] border border-[var(--dash-border)] bg-white px-[30px] text-[16px] font-medium hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-50">
              Cancel
            </button>
            <button type="button" onClick={() => void save()} disabled={!dirty || saving || loadState !== 'ready'}
              className="inline-flex h-[50px] items-center gap-[8px] rounded-[10px] bg-[#E51B23] px-[30px] text-[16px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60">
              {saving && <Loader2 className="h-[17px] w-[17px] animate-spin" />}{saving ? 'Saving…' : 'Save preferences'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

// ── Existing browser-only alert settings (unchanged storage: localStorage) ─────
function DeviceAlerts({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const [p, setP] = useState<NotificationPrefs>(loadNotificationPrefs);
  const [perm, setPerm] = useState(getDesktopPermission);
  const set = (u: Partial<NotificationPrefs>) => { const n = { ...p, ...u }; setP(n); saveNotificationPrefs(n); };
  const SOUND: Array<{ v: SoundPref; l: string }> = [{ v: 'OFF', l: 'Off' }, { v: 'CRITICAL', l: 'Critical only' }, { v: 'IMPORTANT', l: 'Important' }, { v: 'ALL', l: 'All notifications' }];
  return (
    <div className="mt-[22px] rounded-[12px] border border-[#E0E2E6]">
      <button type="button" onClick={onToggle} aria-expanded={open}
        className="flex w-full items-center gap-[12px] px-[18px] py-[14px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)]">
        <MonitorSmartphone aria-hidden className="h-[19px] w-[19px] text-[var(--dash-icon)]" strokeWidth={1.75} />
        <span className="flex-1">
          <span className="block text-[15px] font-semibold">Alerts on this device</span>
          <span className="block text-[13.5px] text-[var(--dash-text-secondary)]">Pop-ups, sound and desktop alerts — saved instantly in this browser only.</span>
        </span>
        <ChevronDown aria-hidden className={`h-[18px] w-[18px] text-[var(--dash-icon)] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-[14px] border-t border-[#E5E7EB] px-[18px] py-[16px] text-[14.5px]">
          <div className="flex items-center justify-between gap-3"><span>Pop-up alerts for new notifications</span><Switch on={p.popups} label="Pop-up alerts" onChange={(v) => set({ popups: v })} /></div>
          <label className="flex items-center justify-between gap-3"><span>Sound</span>
            <select value={p.sound} onChange={(e) => set({ sound: e.target.value as SoundPref })} className="h-[38px] rounded-[8px] border border-[#DDE0E5] bg-white px-[10px]">
              {SOUND.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
            </select>
          </label>
          <div className="flex items-center justify-between gap-3">
            <span>Desktop alerts when this tab is in the background</span>
            {perm === 'granted' ? <Switch on={p.desktop === 'ENABLED'} label="Desktop alerts" onChange={(v) => set({ desktop: v ? 'ENABLED' : 'DISABLED' })} />
              : perm === 'unavailable' ? <span className="text-[13.5px] text-[var(--dash-text-secondary)]">Not supported</span>
              : perm === 'denied' ? <span className="text-[13.5px] text-[var(--dash-red-text)]">Blocked in browser settings</span>
              : <button type="button" onClick={async () => { const r = await requestDesktopPermission(); setPerm(r); if (r === 'granted') set({ desktop: 'ENABLED' }); }} className="font-medium text-[var(--dash-accent)] hover:underline">Allow</button>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3"><span>Quiet hours for sound</span>
            <span className="flex items-center gap-[8px]">
              <input type="time" aria-label="Quiet hours from" value={p.quietStart ?? ''} onChange={(e) => set({ quietStart: e.target.value || null })} className="h-[38px] rounded-[8px] border border-[#DDE0E5] px-[8px]" />
              <span className="text-[var(--dash-text-secondary)]">to</span>
              <input type="time" aria-label="Quiet hours until" value={p.quietEnd ?? ''} onChange={(e) => set({ quietEnd: e.target.value || null })} className="h-[38px] rounded-[8px] border border-[#DDE0E5] px-[8px]" />
            </span>
          </div>
          {p.mutedCategories.length > 0 && (
            <div className="flex items-center justify-between gap-3 text-[13.5px] text-[var(--dash-text-label)]">
              <span>Pop-ups are muted for {p.mutedCategories.length} {p.mutedCategories.length === 1 ? 'category' : 'categories'} on this device.</span>
              <button type="button" onClick={() => set({ mutedCategories: [] })} className="shrink-0 font-medium text-[var(--dash-accent)] hover:underline">Unmute all</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
