'use client';

/**
 * Single source for the signed-in user's unread notification count (Notifications redesign).
 * Authoritative value: GET /notifications/unread-count (the whole inbox, not a loaded page).
 * Shared by the sidebar badge, the header bell and the Notifications page so they never drift.
 *
 *  - fetched on mount, every 60s, and on socket reconnect (same cadence the header used);
 *  - live `notification.created` events increment it, de-duplicated by notification id;
 *  - pages that change read state call refresh() after the server confirms.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiGet } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useSocket } from '@/lib/socket-provider';

interface UnreadCountValue {
  /** null until the first response — never shown as 0 while unknown. */
  count: number | null;
  refresh: () => Promise<void>;
}

const Ctx = createContext<UnreadCountValue>({ count: null, refresh: async () => {} });

export function UnreadCountProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const { socket, connected } = useSocket();
  const [count, setCount] = useState<number | null>(null);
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
    return () => { clearTimeout(first); clearInterval(id); };
  }, [refresh]);

  // Reconcile anything that arrived while disconnected.
  useEffect(() => {
    if (connected && !prevConnected.current) { const t = setTimeout(() => void refresh(), 0); prevConnected.current = connected; return () => clearTimeout(t); }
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
    };
    socket.on('notification.created', handler);
    return () => { socket.off('notification.created', handler); };
  }, [socket]);

  return <Ctx.Provider value={{ count, refresh }}>{children}</Ctx.Provider>;
}

export const useUnreadCount = () => useContext(Ctx);
