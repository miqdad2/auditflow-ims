'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import Image from 'next/image';
import {
  LayoutGrid,
  FolderOpen,
  Bell,
  ChartNoAxesColumn,
  Settings,
  Users,
  Activity,
  Bug,
  Building2,
  ChevronDown,
  ChevronUp,
  LogOut,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useSidebar } from '@/lib/sidebar-context';
import { useUnreadCount } from '@/lib/unread-count-context';
import { initialsOf, primaryRoleLabel } from '@/lib/role-label';

// ─── Role groups (UNCHANGED from the pre-Unit-67 sidebar — presentation only) ──
// Business-elevated: full workspace/doc/task/NCR access; no technical admin
const ELEVATED_ROLES = ['SUPER_ADMIN', 'IT_ADMIN', 'ISO_MANAGER', 'QHSE_USER', 'SUPER_USER'];
// Department roles: see most things except admin panel
const DEPT_ROLES = ['DEPARTMENT_MANAGER', 'DEPARTMENT_USER'];
// Technical admin roles: see Admin Settings, System Health, Error Logs
const ADMIN_ROLES = ['SUPER_ADMIN', 'IT_ADMIN'];
// Business power-user: sees User Management + Departments, but NOT technical admin pages
const BUSINESS_ADMIN_ROLES = ['SUPER_USER'];

type NavIcon = typeof FolderOpen;
interface NavEntry { label: string; href: string; icon: NavIcon }

// Unit 69: Tasks, Documents and Issues & Actions (and the STAFF "My Tasks" entry)
// were removed from the main navigation for every role. Their pages, routes,
// APIs and dashboard/notification links are unchanged; inside a workspace they
// are reached through the workspace tabs.
const ALL_NAV: NavEntry[] = [
  { label: 'Dashboard',        href: '/dashboard',     icon: LayoutGrid },
  { label: 'ISO Workspaces',   href: '/workspaces',    icon: FolderOpen },
  { label: 'Notifications',    href: '/notifications', icon: Bell },
  { label: 'Reports',          href: '/reports',       icon: ChartNoAxesColumn },
];

// STAFF and AUDITOR_VIEWER see a reduced set
const RESTRICTED_NAV: NavEntry[] = [
  { label: 'Dashboard',      href: '/dashboard',     icon: LayoutGrid },
  { label: 'ISO Workspaces', href: '/workspaces',    icon: FolderOpen },
  { label: 'Notifications',  href: '/notifications', icon: Bell },
];

// Executive users: Dashboard, ISO Workspaces, Notifications, Reports (same order as every role).
// Dashboard href is resolved dynamically to /executive-dashboard.
const EXECUTIVE_NAV: NavEntry[] = [
  { label: 'Dashboard',      href: '/dashboard',     icon: LayoutGrid },
  { label: 'ISO Workspaces', href: '/workspaces',    icon: FolderOpen },
  { label: 'Notifications',  href: '/notifications', icon: Bell },
  { label: 'Reports',        href: '/reports',       icon: ChartNoAxesColumn },
];

// DEPARTMENT roles see most items but not reports
const DEPT_NAV: NavEntry[] = [
  { label: 'Dashboard',        href: '/dashboard',     icon: LayoutGrid },
  { label: 'ISO Workspaces',   href: '/workspaces',    icon: FolderOpen },
  { label: 'Notifications',    href: '/notifications', icon: Bell },
];

// ─── Pieces ───────────────────────────────────────────────────────────────────

const ROW = 'group flex items-center rounded-[8px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--nav-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--nav-bg)]';

function NavLink({ entry, active, rail, badge }: { entry: NavEntry; active: boolean; rail: boolean; badge?: number }) {
  const Icon = entry.icon;
  const showBadge = !!badge && badge > 0;
  const badgeText = showBadge ? (badge > 99 ? '99+' : String(badge)) : '';
  return (
    <li>
      <Link
        href={entry.href}
        aria-current={active ? 'page' : undefined}
        title={rail ? entry.label : undefined}
        aria-label={rail || showBadge ? `${entry.label}${showBadge ? `, ${badge} unread` : ''}` : undefined}
        className={`${ROW} relative h-[46px] ${rail ? 'justify-center' : 'gap-[14px] px-[15px]'} ${
          active
            ? 'bg-[var(--nav-active)] text-[var(--nav-text-active)] hover:bg-[var(--nav-active-hover)]'
            : 'text-[var(--nav-text)] hover:bg-[var(--nav-hover)]'
        }`}
      >
        <Icon
          className={`h-[19px] w-[19px] shrink-0 ${active ? 'text-[var(--nav-text-active)]' : 'text-[var(--nav-icon)] group-hover:text-[var(--nav-text)]'}`}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        {!rail && (
          <span className={`truncate text-[15px] ${active ? 'font-semibold' : 'font-medium'}`}>{entry.label}</span>
        )}
        {showBadge && !rail && (
          <span aria-hidden="true" className={`ml-auto inline-flex h-[22px] min-w-[26px] items-center justify-center rounded-[6px] px-[7px] text-[12.5px] font-semibold tabular-nums ${active ? 'bg-[rgba(0,0,0,0.22)] text-white' : 'bg-[var(--nav-active)] text-white'}`}>{badgeText}</span>
        )}
        {showBadge && rail && (
          <span aria-hidden="true" className="absolute right-[10px] top-[8px] h-[8px] w-[8px] rounded-full bg-[var(--nav-active)] ring-2 ring-[var(--nav-bg)]" />
        )}
      </Link>
    </li>
  );
}

function SubNavLink({ entry, active }: { entry: NavEntry; active: boolean }) {
  const Icon = entry.icon;
  return (
    <li className="relative">
      {/* tree tick from the vertical guide to the item */}
      <span aria-hidden="true" className="absolute left-[24px] top-1/2 h-px w-[10px] bg-[var(--nav-tree)]" />
      <Link
        href={entry.href}
        aria-current={active ? 'page' : undefined}
        className={`${ROW} ml-[38px] h-[42px] gap-[12px] px-[10px] ${
          active
            ? 'bg-[var(--nav-active)] text-[var(--nav-text-active)] hover:bg-[var(--nav-active-hover)]'
            : 'text-[var(--nav-text)] hover:bg-[var(--nav-hover)]'
        }`}
      >
        <Icon
          className={`h-[17px] w-[17px] shrink-0 ${active ? 'text-[var(--nav-text-active)]' : 'text-[var(--nav-icon)] group-hover:text-[var(--nav-text)]'}`}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span className={`truncate text-[14px] ${active ? 'font-semibold' : 'font-medium'}`}>{entry.label}</span>
      </Link>
    </li>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

export function AppSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { collapsed, mobileOpen, setMobileOpen } = useSidebar();
  const unread = useUnreadCount().count;

  const roles = user?.roles ?? [];
  const isElevated = roles.some((r) => ELEVATED_ROLES.includes(r));
  const isDept = roles.some((r) => DEPT_ROLES.includes(r));
  const isAdmin = roles.some((r) => ADMIN_ROLES.includes(r));
  const isSuperAdmin = roles.includes('SUPER_ADMIN');
  const isBusinessAdmin = roles.some((r) => BUSINESS_ADMIN_ROLES.includes(r));
  // User Management: SUPER_ADMIN, IT_ADMIN, SUPER_USER
  const canManageUsers = isAdmin || isBusinessAdmin;
  // Departments: SUPER_ADMIN and SUPER_USER only — IT_ADMIN manages system, not business master data
  const canManageDepts = isSuperAdmin || isBusinessAdmin;
  // Executive Dashboard: any user with dashboardExperience === EXECUTIVE (no role requirement)
  const isExecutiveDashboard = user?.dashboardExperience === 'EXECUTIVE';
  const dashboardHref = isExecutiveDashboard ? '/executive-dashboard' : '/dashboard';
  const displayName = user?.fullName ?? 'User';

  const baseNav = isExecutiveDashboard
    ? EXECUTIVE_NAV
    : isElevated
      ? ALL_NAV
      : isDept
        ? DEPT_NAV
        : RESTRICTED_NAV; // STAFF, AUDITOR_VIEWER

  const mainNav: NavEntry[] = baseNav.map((e) => (e.href === '/dashboard' ? { ...e, href: dashboardHref } : e));

  // Administration group — grouping is presentation only; each child keeps its own role gate.
  const adminChildren: NavEntry[] = [];
  if (canManageUsers) adminChildren.push({ label: 'User Management', href: '/users', icon: Users });
  if (canManageDepts) adminChildren.push({ label: 'Departments', href: '/departments', icon: Building2 });
  if (isAdmin) {
    adminChildren.push({ label: 'System Health', href: '/admin/system-health', icon: Activity });
    adminChildren.push({ label: 'System Errors', href: '/admin/system-errors', icon: Bug });
  }
  // Only technical admins may open the Admin Settings page itself; business admins
  // (Super User) get a plain "Administration" group header instead of a link.
  const groupHasPage = isAdmin;
  const groupLabel = groupHasPage ? 'Admin Settings' : 'Administration';
  const showGroup = groupHasPage || adminChildren.length > 0;

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const groupPageActive = pathname === '/admin/settings';
  const childActive = adminChildren.some((c) => isActive(c.href));

  const [groupOpen, setGroupOpen] = useState(true);
  // Auto-expand when navigation lands on a child route (or the settings page).
  // Adjusted during render on route change, so the user can still collapse it afterwards.
  const [groupPath, setGroupPath] = useState(pathname);
  if (groupPath !== pathname) {
    setGroupPath(pathname);
    if (childActive || groupPageActive) setGroupOpen(true);
  }

  // Profile menu
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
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

  // The rail (icon-only) layout applies on desktop when collapsed; the mobile
  // drawer is always shown full width.
  const rail = collapsed && !mobileOpen;

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="app-sidebar"
        aria-label="Main navigation"
        className={`font-brand fixed inset-y-0 left-0 z-40 flex w-[min(300px,85vw)] flex-col bg-[var(--nav-bg)] transition-transform duration-200 lg:translate-x-0 lg:transition-[width] ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'lg:w-[76px]' : 'lg:w-[264px]'}`}
      >
        {/* Brand */}
        <div
          className={`flex h-[var(--app-header-h,72px)] shrink-0 items-center border-b border-[var(--nav-divider)] ${rail ? 'justify-center px-2' : 'gap-[14px] px-5'}`}
        >
          <Link
            href={dashboardHref}
            className="flex min-w-0 items-center gap-[14px] rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--nav-focus)]"
            aria-label="AuditFlow ISO home"
          >
            <span className="relative flex h-[50px] w-[56px] shrink-0 items-center justify-center overflow-hidden rounded-[11px] bg-white">
              <Image
                src="/recafco-logo.png"
                alt="RECAFCO"
                fill
                sizes="104px"
                className="scale-[1.18] object-contain object-[50%_60%]"
              />
            </span>
            {!rail && (
              <span className="truncate text-[20px] font-bold leading-none tracking-[-0.015em] text-white">
                AuditFlow ISO
              </span>
            )}
          </Link>
          {mobileOpen && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--nav-icon)] hover:bg-[var(--nav-hover)] lg:hidden"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation (scrolls independently of the profile block) */}
        <nav className={`min-h-0 flex-1 overflow-y-auto py-5 ${rail ? 'px-3' : 'px-4'}`}>
          <ul className="flex flex-col gap-[5px]">
            {mainNav.map((entry) => (
              <NavLink key={entry.href} entry={entry} active={isActive(entry.href)} rail={rail} badge={entry.href === '/notifications' ? unread ?? 0 : undefined} />
            ))}
          </ul>

          {showGroup && (
            <>
              <div aria-hidden="true" className={`my-4 h-px bg-[var(--nav-divider)] ${rail ? 'mx-1' : 'mx-[3px]'}`} />

              {rail ? (
                // Icon rail: the group is flattened into individual icons.
                <ul className="flex flex-col gap-[5px]">
                  {groupHasPage && (
                    <NavLink
                      entry={{ label: 'Admin Settings', href: '/admin/settings', icon: Settings }}
                      active={groupPageActive}
                      rail
                    />
                  )}
                  {adminChildren.map((entry) => (
                    <NavLink key={entry.href} entry={entry} active={isActive(entry.href)} rail />
                  ))}
                </ul>
              ) : (
                <div>
                  {/* Group header: page link (admins) + separate expand toggle */}
                  <div
                    className={`flex h-[46px] items-center rounded-[8px] ${
                      groupPageActive ? 'bg-[var(--nav-active)] hover:bg-[var(--nav-active-hover)]' : 'hover:bg-[var(--nav-hover)]'
                    }`}
                  >
                    {groupHasPage ? (
                      <Link
                        href="/admin/settings"
                        aria-current={groupPageActive ? 'page' : undefined}
                        className="flex h-full min-w-0 flex-1 items-center gap-[14px] rounded-[8px] pl-[15px] text-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--nav-focus)]"
                      >
                        <Settings className="h-[19px] w-[19px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span className="truncate text-[15px] font-semibold">{groupLabel}</span>
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setGroupOpen((o) => !o)}
                        className="flex h-full min-w-0 flex-1 items-center gap-[14px] rounded-[8px] pl-[15px] text-left text-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--nav-focus)]"
                        aria-expanded={groupOpen}
                        aria-controls="nav-admin-group"
                      >
                        <Settings className="h-[19px] w-[19px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span className="truncate text-[15px] font-semibold">{groupLabel}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setGroupOpen((o) => !o)}
                      className="mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-[var(--nav-text)] outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-[var(--nav-focus)]"
                      aria-expanded={groupOpen}
                      aria-controls="nav-admin-group"
                      aria-label={`${groupOpen ? 'Collapse' : 'Expand'} ${groupLabel}`}
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${groupOpen ? '' : '-rotate-90'}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {groupOpen && adminChildren.length > 0 && (
                    <ul id="nav-admin-group" className="relative mt-[4px] flex flex-col gap-[4px]">
                      {/* vertical tree guide */}
                      <span
                        aria-hidden="true"
                        className="absolute bottom-[21px] left-[24px] top-[-4px] w-px bg-[var(--nav-tree)]"
                      />
                      {adminChildren.map((entry) => (
                        <SubNavLink key={entry.href} entry={entry} active={isActive(entry.href)} />
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </nav>

        {/* Profile — anchored to the bottom */}
        <div className={`relative shrink-0 border-t border-[var(--nav-divider)] ${rail ? 'p-3' : 'px-3 py-4'}`} ref={menuRef}>
          {menuOpen && (
            <div
              role="menu"
              className={`absolute bottom-full z-50 mb-2 overflow-hidden rounded-[10px] border border-[var(--nav-divider)] bg-[var(--nav-profile)] py-1 shadow-lg ${
                rail ? 'left-3 w-56' : 'left-3 right-3'
              }`}
            >
              <div className="px-3 py-2 text-[12px] text-[var(--nav-text-secondary)]">
                <p className="truncate font-medium text-white">{displayName}</p>
                <p className="truncate">{user?.email}</p>
              </div>
              <div className="my-1 h-px bg-[var(--nav-divider)]" />
              <button
                type="button"
                role="menuitem"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 px-3 py-2 text-[14px] text-[var(--nav-text)] hover:bg-[var(--nav-hover)] hover:text-white"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={rail ? `Account menu for ${displayName}` : undefined}
            title={rail ? displayName : undefined}
            className={`flex w-full items-center rounded-[12px] bg-[var(--nav-profile)] text-left outline-none transition-colors hover:bg-[var(--nav-hover)] focus-visible:ring-2 focus-visible:ring-[var(--nav-focus)] ${
              rail ? 'justify-center p-2' : 'gap-[10px] px-[10px] py-[11px]'
            }`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--avatar-bg)] text-[13px] font-semibold text-[var(--avatar-text)]">
              {initialsOf(displayName)}
            </span>
            {!rail && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold leading-tight text-white">{displayName}</span>
                  <span className="mt-[3px] block truncate text-[13px] leading-tight text-[var(--nav-text-secondary)]">
                    {primaryRoleLabel(roles)}
                  </span>
                </span>
                <ChevronUp
                  className={`h-4 w-4 shrink-0 text-[var(--nav-text-secondary)] transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
