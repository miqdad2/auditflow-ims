'use client';

import { createContext, useCallback, useContext, useState } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Shared sidebar state for the authenticated app shell (Unit 67).
 * - `collapsed`: desktop icon-rail mode (persisted per browser).
 * - `mobileOpen`: drawer state below the lg breakpoint (closes on navigation).
 */
interface SidebarState {
  collapsed: boolean;
  mobileOpen: boolean;
  toggleCollapsed: () => void;
  setMobileOpen: (open: boolean) => void;
  /** Header button: collapses on desktop, opens the drawer on small screens. */
  toggleFromHeader: () => void;
}

const SidebarContext = createContext<SidebarState | null>(null);
const STORAGE_KEY = 'auditflow_sidebar_collapsed';
const DESKTOP_QUERY = '(min-width: 1024px)';

export function SidebarProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // The authenticated shell only renders on the client after auth has resolved
  // (the layout shows a spinner first), so reading localStorage here is safe.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return typeof window !== 'undefined' && localStorage.getItem(STORAGE_KEY) === '1';
    } catch { return false; }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close the mobile drawer whenever the route changes (state adjusted during
  // render — React's recommended alternative to a setState-in-effect).
  const [drawerPath, setDrawerPath] = useState(pathname);
  if (drawerPath !== pathname) {
    setDrawerPath(pathname);
    setMobileOpen(false);
  }

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      try { localStorage.setItem(STORAGE_KEY, next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const toggleFromHeader = useCallback(() => {
    if (window.matchMedia(DESKTOP_QUERY).matches) toggleCollapsed();
    else setMobileOpen((o) => !o);
  }, [toggleCollapsed]);

  return (
    <SidebarContext.Provider value={{ collapsed, mobileOpen, toggleCollapsed, setMobileOpen, toggleFromHeader }}>
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar(): SidebarState {
  const ctx = useContext(SidebarContext);
  if (!ctx) throw new Error('useSidebar must be used inside SidebarProvider');
  return ctx;
}
