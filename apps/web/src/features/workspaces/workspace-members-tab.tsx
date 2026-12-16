'use client';

/**
 * Workspace Members tab (Unit 74 redesign).
 * Data and live-refresh stay in the workspace page (GET /workspaces/:id/members).
 * Mutations use the existing endpoints and server permission checks:
 *   PATCH  /workspaces/:id/members/:memberId { roleInWorkspace }   (MEMBER_UPDATED audit)
 *   GET    /workspaces/:id/members/:memberId/impact                 (active-task check)
 *   DELETE /workspaces/:id/members/:memberId[?taskHandling=…]       (MEMBER_REMOVED audit)
 * UI rules kept from the previous tab: Owner rows are read-only and cannot be removed here;
 * the role selector offers Viewer / Member / Manager; actions only for membership managers.
 */
import { useMemo, useState } from 'react';
import {
  UserPlus, Search, X, SlidersHorizontal, Building2, BookOpen, ChevronDown, ChevronUp, Copy, Trash2,
  Lock, Building, Globe, Loader2, AlertCircle, ShieldAlert, Users, SearchX, AlertTriangle,
} from 'lucide-react';
import { apiGet, apiPatchAuth, apiDeleteAuth } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { primaryRoleLabel } from '@/lib/role-label';
import { SelectButton } from './workspace-listing';
import { AddMemberDrawer } from './add-member-drawer';
import { MemberAvatar, WS_ROLE_UI, type WorkspaceMember, type DirectoryUser } from './workspace-members-ui';

const ELEVATED = ['SUPER_ADMIN', 'IT_ADMIN', 'ISO_MANAGER', 'QHSE_USER', 'SUPER_USER'];
const EDITABLE_ROLES = ['VIEWER', 'MEMBER', 'MANAGER'];

interface Props {
  workspaceId: string;
  workspaceName: string;
  visibility: string;
  departmentName?: string | null;
  members: WorkspaceMember[];
  loading: boolean;
  loadError: 'none' | 'forbidden' | 'failed';
  onReload: () => void;
  /** After add / role change / removal: reload members + workspace metrics. */
  onChanged: () => void;
  canManage: boolean;
  users: DirectoryUser[] | null | 'error';
  onRetryUsers: () => void;
  showAdd: boolean;
  onShowAddChange: (open: boolean) => void;
  toast: (msg: string) => void;
}

const RED_BTN = 'inline-flex h-[44px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] bg-[var(--dash-accent)] px-[20px] text-[15.5px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2';
const WHITE_BTN = 'inline-flex h-[42px] shrink-0 items-center justify-center gap-[8px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[16px] text-[15px] font-medium text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-50';
const ICON_BTN = 'inline-flex h-[36px] w-[36px] items-center justify-center rounded-[8px] text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-gray-soft)] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-50';
const TH = 'h-[50px] whitespace-nowrap px-[14px] text-left text-[15px] font-medium text-[var(--dash-text-label)]';

export function WorkspaceMembersTab({
  workspaceId, workspaceName, visibility, departmentName, members, loading, loadError, onReload, onChanged,
  canManage, users, onRetryUsers, showAdd, onShowAddChange, toast,
}: Props) {
  const { token } = useAuth();
  const [search, setSearch]   = useState('');
  const [roleF, setRoleF]     = useState('all');
  const [deptF, setDeptF]     = useState('all');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [guide, setGuide]     = useState(false);
  const [busyRole, setBusyRole] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ m: WorkspaceMember; activeTasks: number | null; busy: boolean; error: string } | null>(null);

  const depts = useMemo(() => {
    const m = new Map<string, string>(); let none = 0;
    for (const x of members) { if (x.user.department) m.set(x.user.department.id, x.user.department.name); else none += 1; }
    return { list: [...m.entries()].sort((a, b) => a[1].localeCompare(b[1])), none };
  }, [members]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members
      .filter((m) => !q || m.user.fullName.toLowerCase().includes(q) || (m.user.email ?? '').toLowerCase().includes(q))
      .filter((m) => roleF === 'all' || m.roleInWorkspace === roleF)
      .filter((m) => deptF === 'all' || (deptF === 'none' ? !m.user.department : m.user.department?.id === deptF))
      .sort((a, b) => {
        const c = a.user.fullName.localeCompare(b.user.fullName, undefined, { sensitivity: 'base' });
        return sortDir === 'asc' ? c : -c;
      });
  }, [members, search, roleF, deptF, sortDir]);
  const filtersActive = !!search.trim() || roleF !== 'all' || deptF !== 'all';
  const memberUserIds = useMemo(() => new Set(members.map((m) => m.user.id)), [members]);

  async function changeRole(m: WorkspaceMember, next: string) {
    if (!token || next === m.roleInWorkspace) return;
    setBusyRole(m.id);
    try {
      await apiPatchAuth(`/workspaces/${workspaceId}/members/${m.id}`, { roleInWorkspace: next }, token);
      toast(`${m.user.fullName} is now ${WS_ROLE_UI[next]?.label ?? next} in ${workspaceName}`);
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'The workspace role could not be updated. No changes were saved.');
    } finally { setBusyRole(null); }
  }

  async function askRemove(m: WorkspaceMember) {
    setRemoving({ m, activeTasks: null, busy: true, error: '' });
    let n: number | null = null;
    try {
      const impact = await apiGet<{ activeTaskCount: number }>(`/workspaces/${workspaceId}/members/${m.id}/impact`, token ?? '');
      n = impact.activeTaskCount;
    } catch { n = null; }
    setRemoving({ m, activeTasks: n, busy: false, error: '' });
  }

  async function confirmRemove() {
    if (!removing || !token) return;
    const { m, activeTasks } = removing;
    setRemoving({ ...removing, busy: true, error: '' });
    try {
      const url = activeTasks && activeTasks > 0
        ? `/workspaces/${workspaceId}/members/${m.id}?taskHandling=leave-unassigned`
        : `/workspaces/${workspaceId}/members/${m.id}`;
      const res = await apiDeleteAuth<{ activeTasksUnassigned?: number }>(url, token);
      setRemoving(null);
      toast(res?.activeTasksUnassigned ? `${m.user.fullName} removed — ${res.activeTasksUnassigned} task(s) left unassigned` : `${m.user.fullName} removed from ${workspaceName}`);
      onChanged();
    } catch (err) {
      setRemoving((r) => r && { ...r, busy: false, error: err instanceof Error ? err.message : 'The member could not be removed.' });
    }
  }

  const privacy = visibility === 'PRIVATE'
    ? { icon: Lock, title: 'Private workspace', body: `Members and authorized global business controllers can access ${workspaceName}. Users with elevated roles can view ${workspaceName} even if they are not listed here.` }
    : visibility === 'DEPARTMENT'
      ? { icon: Building, title: 'Department workspace', body: `Members of the ${departmentName ?? 'linked'} department and the people listed here can access ${workspaceName}. Users with elevated roles can view it even if they are not listed here.` }
      : { icon: Globe, title: 'Organization workspace', body: `${workspaceName} is visible across the organization. The people listed here hold an explicit workspace role; users with elevated roles can view it even if they are not listed here.` };

  return (
    <div className="font-brand flex w-full min-w-0 flex-col bg-[var(--dash-bg)] px-4 pb-8 pt-[24px] text-[var(--dash-text)] sm:px-6 lg:px-8">
      {/* Heading */}
      <div className="mb-[22px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-[12px] text-[26px] font-bold tracking-[-0.02em]">
            Workspace members
            {!loading && loadError === 'none' && (
              <span className="inline-flex h-[30px] min-w-[32px] items-center justify-center rounded-[8px] bg-[#EEF1F4] px-[9px] text-[15px] font-semibold tabular-nums text-[var(--dash-text-label)]"
                aria-label={`${members.length} explicit member${members.length === 1 ? '' : 's'}`}>{members.length}</span>
            )}
          </h2>
          <p className="mt-[4px] text-[15.5px] text-[var(--dash-text-secondary)]">Manage access to tasks, documents and issues in {workspaceName}.</p>
        </div>
        {canManage && loadError === 'none' && (
          <button type="button" onClick={() => onShowAddChange(true)} className={RED_BTN}><UserPlus className="h-[19px] w-[19px]" strokeWidth={2} />Add member</button>
        )}
      </div>

      {loadError !== 'none' ? (
        <div role="alert" className="flex flex-col items-center gap-[8px] rounded-[16px] border border-[var(--dash-border)] bg-white px-6 py-16 text-center">
          <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
            {loadError === 'forbidden' ? <ShieldAlert className="h-[22px] w-[22px]" /> : <AlertCircle className="h-[22px] w-[22px]" />}
          </span>
          <p className="text-[16px] font-semibold">{loadError === 'forbidden' ? 'You do not have access to this member list' : 'Members could not be loaded'}</p>
          {loadError === 'failed' && <button type="button" onClick={onReload} className={`${WHITE_BTN} mt-[8px]`}>Retry</button>}
        </div>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-[16px] border border-[var(--dash-border)] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-[12px] px-[20px] py-[16px] sm:px-[24px]">
            <label className="flex h-[44px] w-full min-w-0 items-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[14px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:w-[320px] xl:w-[460px]">
              <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" aria-label="Search by name or email"
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--dash-text-secondary)]" />
              {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="text-[var(--dash-icon)]"><X className="h-[15px] w-[15px]" /></button>}
            </label>
            <div className="[&>label]:h-[44px]">
              <SelectButton icon={SlidersHorizontal} ariaLabel="Filter by workspace role" value={roleF} onChange={setRoleF}
                options={[{ value: 'all', label: 'All roles' }, ...['OWNER', 'MANAGER', 'MEMBER', 'VIEWER'].map((r) => ({ value: r, label: WS_ROLE_UI[r].label }))]} />
            </div>
            {(depts.list.length + (depts.none > 0 ? 1 : 0)) > 1 && (
              <div className="[&>label]:h-[44px]">
                <SelectButton icon={Building2} ariaLabel="Filter by department" value={deptF} onChange={setDeptF}
                  options={[{ value: 'all', label: 'All departments' }, ...depts.list.map(([id, name]) => ({ value: id, label: name })), ...(depts.none > 0 ? [{ value: 'none', label: 'No department' }] : [])]} />
              </div>
            )}
            <button type="button" onClick={() => setGuide((v) => !v)} aria-expanded={guide} aria-controls="ws-role-guide"
              className="ml-auto inline-flex h-[40px] items-center gap-[10px] rounded-[8px] px-[8px] text-[15.5px] font-medium hover:text-[var(--dash-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
              <BookOpen aria-hidden className="h-[19px] w-[19px]" strokeWidth={1.75} />Role guide
              {guide ? <ChevronUp aria-hidden className="h-[17px] w-[17px]" /> : <ChevronDown aria-hidden className="h-[17px] w-[17px]" />}
            </button>
          </div>

          {/* Table */}
          <div className="relative overflow-x-auto border-t border-[var(--dash-row-border)]">
            {loading && members.length === 0 ? (
              <div aria-busy="true" aria-label="Loading members" className="divide-y divide-[var(--dash-row-border)]">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-[18px] px-[24px] py-[16px]">
                    <span className="h-[40px] w-[40px] animate-pulse rounded-full bg-[#EEF0F3]" />
                    <span className="h-[14px] w-[26%] animate-pulse rounded bg-[#EEF0F3]" />
                    <span className="h-[14px] w-[12%] animate-pulse rounded bg-[#EEF0F3]" />
                    <span className="h-[28px] w-[150px] animate-pulse rounded-[8px] bg-[#EEF0F3]" />
                  </div>
                ))}
              </div>
            ) : members.length === 0 ? (
              <div className="flex flex-col items-center gap-[8px] px-6 py-14 text-center">
                <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]"><Users className="h-[22px] w-[22px]" /></span>
                <p className="text-[16px] font-semibold">No members in {workspaceName} yet</p>
                <p className="max-w-[460px] text-[14.5px] text-[var(--dash-text-secondary)]">Add at least one Member or Manager so people can work on tasks, documents and issues here.</p>
                {canManage && <button type="button" onClick={() => onShowAddChange(true)} className={`${RED_BTN} mt-[10px]`}><UserPlus className="h-[18px] w-[18px]" />Add member</button>}
              </div>
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center gap-[8px] px-6 py-14 text-center">
                <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]"><SearchX className="h-[22px] w-[22px]" /></span>
                <p className="text-[16px] font-semibold">No matching members</p>
                <button type="button" onClick={() => { setSearch(''); setRoleF('all'); setDeptF('all'); }} className={`${WHITE_BTN} mt-[6px]`}><X className="h-[15px] w-[15px]" />Clear search and filters</button>
              </div>
            ) : (
              <table className="w-full min-w-[860px] border-collapse">
                <thead className="bg-[var(--dash-table-head)]">
                  <tr className="border-b border-[var(--dash-row-border)]">
                    <th scope="col" className={`${TH} w-[34%] pl-[24px]`} aria-sort={sortDir === 'asc' ? 'ascending' : 'descending'}>
                      <button type="button" onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                        className="inline-flex items-center gap-[8px] rounded hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
                        title={sortDir === 'asc' ? 'A to Z — click for Z to A' : 'Z to A — click for A to Z'}>
                        Member{sortDir === 'asc' ? <ChevronUp className="h-[16px] w-[16px]" /> : <ChevronDown className="h-[16px] w-[16px]" />}
                      </button>
                    </th>
                    <th scope="col" className={`${TH} w-[17%]`}>Department</th>
                    <th scope="col" className={`${TH} w-[16%]`}>System access</th>
                    <th scope="col" className={TH}>Workspace role</th>
                    {canManage && <th scope="col" className={`${TH} w-[120px] pr-[24px] text-right`}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((m) => {
                    const ui = WS_ROLE_UI[m.roleInWorkspace] ?? { label: m.roleInWorkspace, icon: Users, bg: '#EEF1F4', fg: '#4A505C' };
                    const editable = canManage && m.roleInWorkspace !== 'OWNER';
                    const access = primaryRoleLabel(m.user.userRoles.map((r) => r.role.name));
                    return (
                      <tr key={m.id} className="border-b border-[var(--dash-row-border)] last:border-b-0 hover:bg-[var(--dash-table-head)]">
                        <td className="py-[11px] pl-[24px] pr-[14px]">
                          <div className="flex min-w-0 items-center gap-[14px]">
                            <MemberAvatar id={m.user.id} name={m.user.fullName} size={42} />
                            <div className="min-w-0">
                              <p className="truncate text-[15.5px] font-semibold" title={m.user.fullName}>{m.user.fullName}</p>
                              {m.user.email && <p className="truncate text-[14px] text-[var(--dash-text-secondary)]" title={m.user.email}>{m.user.email}</p>}
                            </div>
                          </div>
                        </td>
                        <td className="px-[14px] py-[11px] text-[15px]">{m.user.department?.name ?? <span className="text-[var(--dash-text-secondary)]">—</span>}</td>
                        <td className="px-[14px] py-[11px]">
                          {access
                            ? <span className="inline-flex h-[30px] items-center whitespace-nowrap rounded-[7px] bg-[#EEF1F4] px-[12px] text-[14px] font-medium text-[var(--dash-text-label)]" title="System access — managed in User Management">{access}</span>
                            : <span className="text-[var(--dash-text-secondary)]">—</span>}
                        </td>
                        <td className="px-[14px] py-[11px]">
                          <div className={`relative flex h-[44px] w-[200px] items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] bg-white px-[14px] text-[15px] ${editable ? 'hover:border-[var(--border-strong)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)]' : ''}`}>
                            <ui.icon aria-hidden className="h-[18px] w-[18px] shrink-0" style={{ color: m.roleInWorkspace === 'OWNER' ? '#96610A' : 'var(--dash-icon)' }} strokeWidth={1.8} />
                            <span className="flex-1 truncate">{ui.label}</span>
                            {busyRole === m.id ? <Loader2 aria-hidden className="h-[16px] w-[16px] animate-spin text-[var(--dash-icon)]" />
                              : editable && <ChevronDown aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" />}
                            {editable && (
                              <select aria-label={`Workspace role for ${m.user.fullName}`} value={m.roleInWorkspace} disabled={busyRole === m.id}
                                onChange={(e) => void changeRole(m, e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                                {EDITABLE_ROLES.map((r) => <option key={r} value={r}>{WS_ROLE_UI[r].label}</option>)}
                              </select>
                            )}
                          </div>
                        </td>
                        {canManage && (
                          <td className="pr-[24px] text-right">
                            <div className="inline-flex items-center">
                              <button type="button" onClick={() => { void navigator.clipboard.writeText(m.user.email); toast('Email copied'); }}
                                className={ICON_BTN} title="Copy email address" aria-label={`Copy email address of ${m.user.fullName}`} disabled={!m.user.email}>
                                <Copy className="h-[18px] w-[18px]" strokeWidth={1.75} />
                              </button>
                              <span aria-hidden className="mx-[6px] h-[22px] w-px bg-[var(--dash-border)]" />
                              {m.roleInWorkspace !== 'OWNER' ? (
                                <button type="button" onClick={() => void askRemove(m)} className={`${ICON_BTN} hover:!bg-[var(--dash-red-soft)] hover:!text-[var(--dash-red-text)]`}
                                  title="Remove from workspace" aria-label={`Remove ${m.user.fullName} from ${workspaceName}`}>
                                  <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
                                </button>
                              ) : (
                                <span className="inline-flex h-[36px] w-[36px] items-center justify-center text-[#C9CED6]" title="The workspace owner cannot be removed here">
                                  <Trash2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} /><span className="sr-only">Owner cannot be removed here</span>
                                </span>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {filtersActive && members.length > 0 && (
            <p role="status" className="border-t border-[var(--dash-row-border)] px-[24px] py-[12px] text-[14.5px] text-[var(--dash-text-label)]">
              Showing {visible.length} of {members.length} members
            </p>
          )}

          {/* Privacy strip */}
          <div className="flex items-start gap-[16px] border-t border-[var(--dash-row-border)] bg-[var(--dash-table-head)] px-[24px] py-[18px]">
            <span aria-hidden className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[10px] bg-[#EEF1F4] text-[var(--dash-icon)]">
              <privacy.icon className="h-[20px] w-[20px]" strokeWidth={1.75} />
            </span>
            <div>
              <p className="text-[16px] font-semibold">{privacy.title}</p>
              <p className="mt-[2px] text-[15px] leading-[22px] text-[var(--dash-text-label)]">{privacy.body}</p>
            </div>
          </div>
        </div>
      )}

      {/* Role guide */}
      {guide && (
        <section id="ws-role-guide" aria-labelledby="ws-role-guide-h" className="mt-[24px] rounded-[16px] border border-[var(--dash-border)] bg-white px-[24px] py-[24px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:px-[32px]">
          <h3 id="ws-role-guide-h" className="text-[20px] font-bold tracking-[-0.01em]">Workspace roles</h3>
          <p className="mt-[4px] text-[15.5px] text-[var(--dash-text-label)]">These roles control what members can do in the {workspaceName} workspace.</p>
          <ul className="mt-[20px] grid grid-cols-1 gap-y-[18px] sm:grid-cols-2 xl:grid-cols-4">
            {['VIEWER', 'MEMBER', 'MANAGER', 'OWNER'].map((r, i) => {
              const ui = WS_ROLE_UI[r];
              return (
                <li key={r} className={`flex gap-[14px] pr-[18px] ${i > 0 ? 'xl:border-l xl:border-[var(--dash-row-border)] xl:pl-[24px]' : ''} ${i % 2 === 1 ? 'sm:border-l sm:border-[var(--dash-row-border)] sm:pl-[24px]' : ''}`}>
                  <span aria-hidden className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[10px]" style={{ backgroundColor: ui.bg, color: ui.fg }}>
                    <ui.icon className="h-[20px] w-[20px]" strokeWidth={1.8} />
                  </span>
                  <div>
                    <p className="text-[17px] font-semibold">{ui.label}</p>
                    <p className="mt-[3px] text-[15px] leading-[22px] text-[var(--dash-text-label)]">{ui.guide}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-[18px] text-[13.5px] text-[var(--dash-text-secondary)]">Workspace roles apply to {workspaceName} only. They never change a person&apos;s system access, which is managed in User Management.</p>
        </section>
      )}

      {showAdd && canManage && (
        <AddMemberDrawer
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          users={users}
          memberUserIds={memberUserIds}
          onRetryUsers={onRetryUsers}
          onClose={() => onShowAddChange(false)}
          onAdded={(name, roleLabel) => { toast(`${name} added to ${workspaceName} as ${roleLabel}`); onChanged(); }}
        />
      )}

      {/* Remove confirmation */}
      {removing && (
        <div className="font-brand fixed inset-0 z-50 flex items-center justify-center bg-[rgba(16,24,40,0.45)] p-4"
          onKeyDown={(e) => { if (e.key === 'Escape' && !removing.busy) setRemoving(null); }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="rm-title" aria-describedby="rm-body"
            className="w-full max-w-[480px] rounded-[14px] border border-[var(--dash-border)] bg-white p-[24px] text-[var(--dash-text)] shadow-2xl">
            <h3 id="rm-title" className="text-[18px] font-bold">Remove {removing.m.user.fullName} from {workspaceName}?</h3>
            <div id="rm-body" className="mt-[10px] space-y-[8px] text-[14.5px] leading-[21px] text-[var(--dash-text-label)]">
              <p>Their {WS_ROLE_UI[removing.m.roleInWorkspace]?.label ?? ''} role in {workspaceName} will be removed. Their user account, system access, department, other workspace memberships and past activity stay unchanged.</p>
              {removing.m.user.userRoles.some((r) => ELEVATED.includes(r.role.name)) && (
                <p>Their system role ({primaryRoleLabel(removing.m.user.userRoles.map((r) => r.role.name))}) still lets them view {workspaceName} after removal.</p>
              )}
              {removing.busy && removing.activeTasks === null && <p className="flex items-center gap-[8px]"><Loader2 className="h-[14px] w-[14px] animate-spin" />Checking assigned tasks…</p>}
              {!!removing.activeTasks && (
                <p className="flex items-start gap-[8px] rounded-[9px] border border-[var(--ws-attn-border)] bg-[var(--ws-attn-tint)] px-[12px] py-[8px] text-[var(--ws-attn-text)]">
                  <AlertTriangle className="mt-[2px] h-[15px] w-[15px] shrink-0" />
                  {removing.activeTasks} active task{removing.activeTasks === 1 ? ' is' : 's are'} assigned to them and will be left unassigned.
                </p>
              )}
              {removing.error && <p role="alert" className="text-[var(--dash-red-text)]">{removing.error}</p>}
            </div>
            <div className="mt-[20px] flex justify-end gap-[10px]">
              <button type="button" autoFocus onClick={() => setRemoving(null)} disabled={removing.busy && removing.activeTasks !== null} className={WHITE_BTN}>Cancel</button>
              <button type="button" onClick={() => void confirmRemove()} disabled={removing.busy}
                className="inline-flex h-[42px] items-center gap-[8px] rounded-[9px] bg-[var(--dash-red-text)] px-[16px] text-[15px] font-semibold text-white hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:opacity-50">
                {removing.busy && removing.activeTasks !== null && <Loader2 className="h-[15px] w-[15px] animate-spin" />}Remove member
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
