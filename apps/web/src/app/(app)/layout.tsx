'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { AppSidebar } from '@/components/app-sidebar';
import { AppHeader } from '@/components/app-header';
import { SocketProvider } from '@/lib/socket-provider';
import { SidebarProvider, useSidebar } from '@/lib/sidebar-context';
import { ToastProvider } from '@/lib/toast-provider';
import { NotificationToastManager } from '@/features/notifications/notification-toast-manager';
import { UnreadCountProvider } from '@/lib/unread-count-context';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.replace('/login');
    } else if (user.mustChangePassword) {
      router.replace('/change-password');
    }
  }, [user, isLoading, router]);

  if (isLoading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center"
        style={{ backgroundColor: 'var(--bg-base)' }}
      >
        <div className="flex flex-col items-center gap-3">
          <div
            className="h-8 w-8 animate-spin rounded-full border-2 border-transparent"
            style={{
              borderTopColor: 'var(--accent-primary)',
              borderRightColor: 'var(--accent-primary)',
            }}
          />
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Loading…
          </p>
        </div>
      </div>
    );
  }

  if (!user || user.mustChangePassword) return null;

  return (
    <SocketProvider>
      <UnreadCountProvider>
        <ToastProvider>
          <SidebarProvider>
            <AppShell>{children}</AppShell>
          </SidebarProvider>
          {/* Rich notification toasts — outside main flow so they overlay everything */}
          <NotificationToastManager />
        </ToastProvider>
      </UnreadCountProvider>
    </SocketProvider>
  );
}

// Shell sizing comes from --app-sidebar-w / --app-header-h (globals.css), so the
// sidebar, fixed header and content offset always move together.
function AppShell({ children }: { children: React.ReactNode }) {
  const { collapsed } = useSidebar();
  return (
    <div
      className="app-shell flex min-h-screen"
      data-sidebar={collapsed ? 'collapsed' : 'expanded'}
      style={{ backgroundColor: 'var(--bg-base)' }}
    >
      <AppSidebar />
      <div
        className="flex min-w-0 flex-1 flex-col transition-[padding] duration-200"
        style={{ paddingLeft: 'var(--app-sidebar-w)', paddingRight: 'var(--app-dock-w, 0px)' }}
      >
        <AppHeader />
        <main
          className="min-w-0 flex-1 overflow-auto p-4 sm:p-6"
          style={{ paddingTop: 'calc(var(--app-header-h) + 1.5rem)' }}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
