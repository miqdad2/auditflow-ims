'use client';

/**
 * Single source for the signed-in user's unread notification count (Notifications redesign).
 * Authoritative value: GET /notifications/unread-count (the whole inbox, not a loaded page).
 * Shared by the sidebar badge, the header bell and the Notifications page so they never drift.
 *
 *  - fetched on mount, every 60s, and on socket reconnect (same cadence the header used);
 *  - live `notification.created` events increment it, de-duplicated by notification id;
 *  - pages that change read state call refresh() after the server confirms.
 *  - Unit 81: `notification.read_state` (emitted to the reader's own room when any of their tabs
 *    marks read/unread/all) re-syncs the count, so every open tab agrees; the window regaining
 *    focus also re-syncs (polling fallback when the socket is down). `tick` changes whenever
 *    something may have changed, so the header dropdown can reload while it is open.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiGet } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useSocket } from '@/lib/socket-provider';

interface UnreadCountValue {
  /** null until the first response — never shown as 0 while unknown. */
  count: number | null;
  refresh: () => Promise<void>;
  /** Increments on every live create/read-state event and reconnect. */
  tick: number;
}

const Ctx = createContext<UnreadCountValue>({ count: null, refresh: async () => {}, tick: 0 });

export function UnreadCountProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const { socket, connected } = useSocket();
  const [count, setCount] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const seen = useRef<Set<string>>(new Set());
  const seq = useRef(0);
  const prevConnected = useRef(false);

  const refresh = useCallback(async () => {
    if (!token) return;
    const mine = ++seq.current;
    try {
      const d = await apiGet<{ count: number }>('/notifications/unread-count', token);
      if (mine === seq.current) setCount(d.count);
    } catch { /* non-critical: keep the last known value */ }
  }, [token]);

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const id = setInterval(() => void refresh(), 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(first); clearInterval(id);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  // Reconcile anything that arrived while disconnected.
  useEffect(() => {
    if (connected && !prevConnected.current) { const t = setTimeout(() => { void refresh(); setTick((x) => x + 1); }, 0); prevConnected.current = connected; return () => clearTimeout(t); }
    prevConnected.current = connected;
  }, [connected, refresh]);

  useEffect(() => {
    if (!socket) return;
    const handler = (data: unknown) => {
      const id = (data as { id?: string })?.id;
      if (id) {
        if (seen.current.has(id)) return;
        seen.current.add(id);
        setTimeout(() => seen.current.delete(id), 60_000);
      }
      seq.current += 1; // a fetch already in flight is older than this event
      setCount((c) => (c === null ? c : c + 1));
      setTick((x) => x + 1);
    };
    // Another tab (or this one) changed read state — the server count is the truth.
    const onReadState = () => { void refresh(); setTick((x) => x + 1); };
    socket.on('notification.created', handler);
    socket.on('notification.read_state', onReadState);
    return () => { socket.off('notification.created', handler); socket.off('notification.read_state', onReadState); };
  }, [socket, refresh]);

  return <Ctx.Provider value={{ count, refresh, tick }}>{children}</Ctx.Provider>;
}

export const useUnreadCount = () => useContext(Ctx);
