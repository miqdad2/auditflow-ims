'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Bell, LogOut, ChevronDown, WifiOff, RefreshCw, PanelLeft } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useSocket } from '@/lib/socket-provider';
import { useSidebar } from '@/lib/sidebar-context';
import { initialsOf, primaryRoleLabel } from '@/lib/role-label';
import { HEADER_SLOT_LEFT_ID, HEADER_SLOT_RIGHT_ID, HEADER_SLOT_TITLE_ID } from '@/components/header-slot';
import { useState, useEffect, useRef } from 'react';
import { useUnreadCount } from '@/lib/unread-count-context';

interface AppHeaderProps {
  title?: string;
}

export function AppHeader({ title }: AppHeaderProps) {
  const router   = useRouter();
  const pathname = usePathname();
  const { user, token, logout } = useAuth();
  const { connected, reconnecting, isConnecting } = useSocket();
  const { collapsed, mobileOpen, toggleFromHeader } = useSidebar();
  const [menuOpen, setMenuOpen]     = useState(false);
  // Shared, authoritative unread count (also drives the sidebar badge).
  const unreadCount = useUnreadCount().count ?? 0;
  // On the Notifications page the inbox itself is the destination, so the bell is not shown.
  const onNotifications = pathname === '/notifications';
  const menuRef = useRef<HTMLDivElement>(null);

  const currentPageTitle = title ?? getHeaderTitle(pathname);
  // Individual workspace pages render their own breadcrumb + identity into the
  // title slot (Unit 69); the plain title stays for screen readers only.
  const pageOwnsTitle = /^\/(workspaces|reports)\/[^/]+/.test(pathname);

  // Close the account menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);

  function handleLogout() {
    logout();
    router.replace('/login');
  }

  const toggleLabel = mobileOpen ? 'Close navigation' : collapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <header
      className="font-brand fixed right-[var(--app-dock-w,0px)] top-0 z-20 flex h-[var(--app-header-h)] items-center justify-between gap-3 border-b border-[var(--header-border)] bg-white px-4 transition-[left] duration-200 sm:px-6 lg:pl-[33px] lg:pr-8"
      style={{ left: 'var(--app-sidebar-w)' }}
    >
      <div className={`flex min-w-0 items-center gap-4 ${pageOwnsTitle ? 'flex-1' : ''}`}>
        <button
          type="button"
          onClick={toggleFromHeader}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-icon-box)] focus-visible:outline-2 focus-visible:outline-[var(--dash-accent)]"
          aria-label={toggleLabel}
          aria-controls="app-sidebar"
          aria-expanded={mobileOpen || !collapsed}
          title={toggleLabel}
        >
          <PanelLeft className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
        </button>
        <span aria-hidden="true" className="hidden h-8 w-px bg-[var(--header-border)] sm:block" />
        <h2 className={pageOwnsTitle ? 'sr-only' : 'min-w-0 truncate text-[20px] font-bold tracking-[-0.02em] text-[var(--dash-text)] lg:text-[26px]'}>
          {currentPageTitle}
        </h2>
        {/* @container: page title content adapts to the space actually available (e.g. beside the docked Task Details panel). */}
        <div id={HEADER_SLOT_TITLE_ID} className={pageOwnsTitle ? '@container flex min-w-0 flex-1 items-center' : 'hidden'} />
        {/* Page-provided controls (e.g. workspace scope on the dashboard) */}
        <div id={HEADER_SLOT_LEFT_ID} className="hidden min-w-0 items-center xl:flex" />
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        {/* Page-provided status (e.g. live/updated + refresh on the dashboard) */}
        <div id={HEADER_SLOT_RIGHT_ID} className="flex items-center" />

        {/* Connection status — hidden during initial connection attempt to avoid flickering */}
        {token && !connected && !isConnecting && (
          <div
            className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
            style={{ backgroundColor: 'var(--state-warning-soft)', color: 'var(--state-warning)' }}
          >
            {reconnecting ? (
              <><RefreshCw className="h-3 w-3 animate-spin" /> Reconnecting…</>
            ) : (
              <><WifiOff className="h-3 w-3" /> Disconnected</>
            )}
          </div>
        )}

        {/* Notification bell with badge (not shown on the Notifications page itself) */}
        {!onNotifications && <button
          type="button"
          onClick={() => router.push('/notifications')}
          className="relative flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-icon-box)]"
          aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        >
          <Bell className="h-5 w-5" strokeWidth={1.6} />
          {unreadCount > 0 && (
            <span
              className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
              style={{ backgroundColor: 'var(--state-error)' }}
            >
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>}

        <span aria-hidden="true" className="hidden h-8 w-px bg-[var(--header-border)] sm:block" />

        {/* User menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="flex items-center gap-2 rounded-full py-0.5 pl-0.5 pr-1.5 transition-colors hover:bg-[var(--dash-icon-box)]"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Account menu for ${user?.fullName ?? 'user'}`}
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--avatar-bg)] text-[13px] font-semibold text-[var(--avatar-text)]">
              {initialsOf(user?.fullName)}
            </span>
            <ChevronDown className="h-4 w-4 text-[var(--dash-icon)]" aria-hidden="true" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full z-30 mt-2 w-60 rounded-[10px] border border-[var(--dash-border)] bg-white py-1 shadow-lg"
            >
              <div className="px-3 py-2">
                <p className="truncate text-[14px] font-semibold text-[var(--dash-text)]">{user?.fullName}</p>
                <p className="truncate text-[12px] text-[var(--dash-text-secondary)]">{user?.email}</p>
                <p className="truncate text-[12px] text-[var(--dash-text-secondary)]">{primaryRoleLabel(user?.roles)}</p>
              </div>
              <div className="my-1 border-t border-[var(--dash-border)]" />
              <button
                type="button"
                role="menuitem"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-[var(--dash-red-soft)]"
                style={{ color: 'var(--state-error)' }}
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function getHeaderTitle(pathname: string): string {
  if (pathname.startsWith('/executive-dashboard')) return 'Executive Dashboard';
  if (pathname.startsWith('/workspaces')) return 'ISO Workspaces';
  if (pathname.startsWith('/tasks')) return 'Tasks';
  if (pathname.startsWith('/documents')) return 'Document Library';
  if (pathname.startsWith('/checklist')) return 'Audit Checklist';
  if (pathname.startsWith('/evidence')) return 'Evidence Review';
  if (pathname.startsWith('/ncr-capa')) return 'NCR / CAPA';
  if (pathname.startsWith('/notifications')) return 'Notifications';
  if (pathname.startsWith('/reports')) return 'Reports';
  if (pathname.startsWith('/departments')) return 'Departments';
  if (pathname.startsWith('/users')) return 'User Management';
  if (pathname.startsWith('/admin/system-health')) return 'System Health';
  if (pathname.startsWith('/admin/system-errors')) return 'System Errors';
  if (pathname.startsWith('/admin')) return 'Admin Settings';
  return 'Dashboard';
}
