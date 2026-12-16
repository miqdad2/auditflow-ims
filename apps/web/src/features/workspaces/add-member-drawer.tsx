'use client';

/**
 * Add member drawer (Unit 74). Uses the existing POST /workspaces/:id/members
 * { userId, roleInWorkspace } — the server checks MANAGER/OWNER/elevated rights,
 * rejects duplicates (409) and writes the MEMBER_ADDED audit entry. Only the
 * workspace membership is created: system access, department and other
 * workspace memberships are never touched.
 */
import { useState, useEffect, useRef, useMemo, useCallback, type KeyboardEvent } from 'react';
import { UserPlus, X, Search, ChevronDown, Loader2, Lock, AlertCircle, Check } from 'lucide-react';
import { apiPostAuth, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { primaryRoleLabel } from '@/lib/role-label';
import { MemberAvatar, WS_ROLE_UI, type DirectoryUser } from './workspace-members-ui';

interface Props {
  workspaceId: string;
  workspaceName: string;
  /** Active users from GET /users/search (null while loading, 'error' if it failed). */
  users: DirectoryUser[] | null | 'error';
  /** User ids that already hold a membership here — never offered again. */
  memberUserIds: Set<string>;
  onRetryUsers: () => void;
  onClose: () => void;
  onAdded: (name: string, roleLabel: string) => void;
}

// Roles this form can assign — the same three the previous form offered. Ownership is not assigned here.
const ASSIGNABLE = ['VIEWER', 'MEMBER', 'MANAGER'] as const;
const ROLE_ORDER = ['VIEWER', 'MEMBER', 'MANAGER', 'OWNER'] as const;

export function AddMemberDrawer({ workspaceId, workspaceName, users, memberUserIds, onRetryUsers, onClose, onAdded }: Props) {
  const { token } = useAuth();
  const panelRef  = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const [userId, setUserId]     = useState('');
  const [picking, setPicking]   = useState(true);
  const [query, setQuery]       = useState('');
  const [active, setActive]     = useState(0);
  const [role, setRole]         = useState<string>('MEMBER'); // existing default of the previous form
  const [saving, setSaving]     = useState(false);
  const [error, setError]       = useState('');
  const [pickError, setPickError] = useState('');
  const lock = useRef(false);

  const list = useMemo(() => (Array.isArray(users) ? users : []), [users]);
  const eligible = useMemo(() => list.filter((u) => !memberUserIds.has(u.id)), [list, memberUserIds]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q ? eligible.filter((u) => u.fullName.toLowerCase().includes(q) || (u.email ?? '').toLowerCase().includes(q) || (u.username ?? '').toLowerCase().includes(q)) : eligible;
    return base.slice(0, 50);
  }, [eligible, query]);
  const selected = list.find((u) => u.id === userId) ?? null;
  const accessLabel = selected ? primaryRoleLabel(selected.userRoles?.map((r) => r.role.name)) || '—' : '';
  const firstName = selected?.fullName.trim().split(/\s+/)[0] ?? '';

  useEffect(() => {
    openerRef.current = document.activeElement as HTMLElement | null;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    searchRef.current?.focus();
    return () => { document.body.style.overflow = prev; openerRef.current?.focus?.(); };
  }, []);

  const requestClose = useCallback(() => { if (!saving) onClose(); }, [saving, onClose]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (picking && selected) { setPicking(false); return; } // Escape closes the employee search first
      requestClose(); return;
    }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const nodes = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]')]
      .filter((n) => n.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function choose(id: string) {
    setUserId(id); setPicking(false); setQuery(''); setPickError(''); setError('');
  }

  async function submit() {
    if (lock.current) return;
    if (!selected) { setPickError('Select an employee.'); setPicking(true); searchRef.current?.focus(); return; }
    if (!(ASSIGNABLE as readonly string[]).includes(role)) { setError('Select a workspace role.'); return; }
    lock.current = true; setSaving(true); setError('');
    try {
      await apiPostAuth(`/workspaces/${workspaceId}/members`, { userId: selected.id, roleInWorkspace: role }, token ?? '');
      onAdded(selected.fullName, WS_ROLE_UI[role].label);
      onClose();
    } catch (err) {
      const code = err instanceof ApiError ? err.statusCode : 0;
      setError(code === 409 ? `${selected.fullName} is already a member of ${workspaceName}.`
        : code === 403 ? 'You do not have permission to add members to this workspace.'
        : err instanceof Error ? err.message : 'The member could not be added. Try again.');
    } finally {
      lock.current = false; setSaving(false);
    }
  }

  return (
    <div className="font-brand fixed inset-0 z-50 flex justify-end" onKeyDown={onKeyDown}>
      <div aria-hidden className="absolute inset-0 bg-[rgba(16,24,40,0.32)]" onClick={requestClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="add-member-title" aria-describedby="add-member-ws"
        className="relative flex h-full w-full max-w-[600px] flex-col bg-white text-[var(--dash-text)] shadow-[-16px_0_40px_rgba(16,24,40,0.16)]">

        {/* Header */}
        <div className="flex shrink-0 items-start gap-[14px] border-b border-[#E5E7EB] px-[20px] pb-[18px] pt-[22px] sm:px-[28px]">
          <span aria-hidden className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[11px] bg-[var(--dash-red-soft)] text-[var(--dash-accent)]">
            <UserPlus className="h-[22px] w-[22px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="add-member-title" className="text-[22px] font-bold leading-[28px] tracking-[-0.01em]">Add member</h2>
            <p id="add-member-ws" className="mt-[2px] truncate text-[14px] text-[var(--dash-text-secondary)]">{workspaceName} workspace</p>
          </div>
          <button type="button" onClick={requestClose} disabled={saving} aria-label="Close" title="Close"
            className="-mr-[6px] inline-flex h-[38px] w-[38px] items-center justify-center rounded-[8px] text-[var(--dash-icon)] hover:bg-[#F0F2F5] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-40">
            <X className="h-[20px] w-[20px]" />
          </button>
        </div>

        {/* Content */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[20px] pb-[24px] pt-[22px] sm:px-[28px]">
          {error && (
            <div role="alert" className="mb-[16px] flex items-start gap-[8px] rounded-[10px] border border-[var(--ws-crit-border)] bg-[var(--ws-crit-tint)] px-[14px] py-[10px] text-[14px] text-[var(--dash-red-text)]">
              <AlertCircle className="mt-[2px] h-[16px] w-[16px] shrink-0" />{error}
            </div>
          )}

          <h3 className="mb-[10px] text-[17px] font-semibold" id="am-emp-lbl">Employee</h3>
          {selected && !picking ? (
            <div className="flex items-center gap-[14px] rounded-[12px] border border-[#DDE0E5] px-[16px] py-[14px]">
              <MemberAvatar id={selected.id} name={selected.fullName} size={44} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px] font-semibold">{selected.fullName}</p>
                {selected.email && <p className="truncate text-[14px] text-[var(--dash-text-secondary)]">{selected.email}</p>}
              </div>
              <button type="button" onClick={() => { setPicking(true); setTimeout(() => searchRef.current?.focus(), 0); }} disabled={saving}
                className="inline-flex h-[36px] items-center gap-[6px] rounded-[8px] px-[10px] text-[15px] font-medium text-[var(--dash-text-label)] hover:bg-[#F0F2F5] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]"
                aria-label={`Change employee (currently ${selected.fullName})`}>
                Change<ChevronDown className="h-[17px] w-[17px]" />
              </button>
            </div>
          ) : (
            <div className="rounded-[12px] border border-[#DDE0E5]">
              <label className="flex h-[48px] items-center gap-[10px] border-b border-[#E5E7EB] px-[14px]">
                <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
                <input ref={searchRef} type="search" value={query} placeholder="Search by name or email" aria-label="Search employees"
                  role="combobox" aria-expanded="true" aria-controls="am-results" aria-activedescendant={results[active] ? `am-opt-${results[active].id}` : undefined}
                  onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
                    else if (e.key === 'Enter') { e.preventDefault(); if (results[active]) choose(results[active].id); }
                  }}
                  className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--dash-text-secondary)]" />
                {selected && <button type="button" onClick={() => setPicking(false)} className="text-[14px] font-medium text-[var(--dash-text-label)] hover:text-[var(--dash-text)]">Cancel</button>}
              </label>
              {users === null ? (
                <p className="flex items-center gap-[8px] px-[16px] py-[18px] text-[14px] text-[var(--dash-text-secondary)]"><Loader2 className="h-[15px] w-[15px] animate-spin" />Loading employees…</p>
              ) : users === 'error' ? (
                <p className="px-[16px] py-[16px] text-[14px] text-[var(--dash-red-text)]">Employees could not be loaded. <button type="button" onClick={onRetryUsers} className="font-semibold underline">Retry</button></p>
              ) : eligible.length === 0 ? (
                <p className="px-[16px] py-[16px] text-[14px] text-[var(--dash-text-secondary)]">Every active employee is already a member of {workspaceName}.</p>
              ) : results.length === 0 ? (
                <p className="px-[16px] py-[16px] text-[14px] text-[var(--dash-text-secondary)]">No employee matches “{query}”. Existing members are not listed.</p>
              ) : (
                <ul id="am-results" role="listbox" aria-labelledby="am-emp-lbl" className="max-h-[280px] overflow-y-auto py-[6px]">
                  {results.map((u, i) => (
                    <li key={u.id} id={`am-opt-${u.id}`} role="option" aria-selected={u.id === userId}
                      onMouseEnter={() => setActive(i)} onClick={() => choose(u.id)}
                      className={`flex cursor-pointer items-center gap-[12px] px-[14px] py-[9px] ${i === active ? 'bg-[var(--dash-table-head)]' : ''}`}>
                      <MemberAvatar id={u.id} name={u.fullName} size={34} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-medium">{u.fullName}</p>
                        <p className="truncate text-[13px] text-[var(--dash-text-secondary)]">{[u.email, u.department?.name].filter(Boolean).join(' · ')}</p>
                      </div>
                      {u.id === userId && <Check aria-hidden className="h-[16px] w-[16px] text-[var(--dash-accent)]" />}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {pickError && <p role="alert" className="mt-[6px] text-[13.5px] text-[var(--dash-red-text)]">{pickError}</p>}

          {selected && (
            <dl className="mt-[16px] flex flex-wrap items-center gap-x-[16px] gap-y-[8px] text-[15px]">
              <dt className="text-[var(--dash-text-secondary)]">Department</dt>
              <dd className="font-semibold">{selected.department?.name ?? '—'}</dd>
              <span aria-hidden className="h-[20px] w-px bg-[#DDE0E5]" />
              <dt className="text-[var(--dash-text-secondary)]">System access</dt>
              <dd><span className="inline-flex h-[30px] items-center rounded-[7px] bg-[#EEF1F4] px-[12px] text-[14px] font-medium text-[var(--dash-text-label)]">{accessLabel}</span></dd>
            </dl>
          )}

          <hr className="my-[22px] border-0 border-t border-[#E5E7EB]" />

          <h3 className="text-[17px] font-semibold" id="am-role-lbl">Workspace role</h3>
          <p className="mt-[4px] text-[15px] text-[var(--dash-text-label)]">
            Choose what {firstName || 'this employee'} can do in {workspaceName}.
          </p>
          <div role="radiogroup" aria-labelledby="am-role-lbl" className="mt-[14px] flex flex-col gap-[10px]">
            {ROLE_ORDER.map((r) => {
              const ui = WS_ROLE_UI[r];
              const assignable = (ASSIGNABLE as readonly string[]).includes(r);
              const checked = role === r;
              return (
                <label key={r}
                  className={`flex items-center gap-[14px] rounded-[12px] border px-[16px] py-[13px] transition-colors ${!assignable ? 'cursor-not-allowed border-[#E5E7EB] bg-[var(--dash-table-head)] opacity-70' : checked ? 'cursor-pointer border-[var(--dash-accent)] bg-[#FDF4F5]' : 'cursor-pointer border-[#DDE0E5] bg-white hover:border-[var(--border-strong)]'} focus-within:ring-2 focus-within:ring-[var(--dash-accent)] focus-within:ring-offset-1`}>
                  <span aria-hidden className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[10px]" style={{ backgroundColor: ui.bg, color: ui.fg }}>
                    <ui.icon className="h-[20px] w-[20px]" strokeWidth={1.8} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold">{ui.label}</span>
                    <span className="block text-[14px] text-[var(--dash-text-label)]">
                      {assignable ? ui.card : 'Has full control of the workspace. Ownership cannot be assigned from this form.'}
                    </span>
                  </span>
                  <input type="radio" name="am-role" value={r} checked={checked} disabled={!assignable || saving}
                    onChange={() => { setRole(r); setError(''); }} className="peer sr-only" />
                  <span aria-hidden className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${checked ? 'border-[var(--dash-accent)]' : 'border-[#B4BAC4]'}`}>
                    {checked && <span className="h-[10px] w-[10px] rounded-full bg-[var(--dash-accent)]" />}
                  </span>
                </label>
              );
            })}
          </div>

          {selected && (
            <p className="mt-[20px] flex items-center gap-[10px] text-[14.5px] text-[var(--dash-text-label)]">
              <Lock aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
              Adding {firstName} to {workspaceName} keeps their system access set to {accessLabel}.
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-[12px] border-t border-[#E5E7EB] px-[20px] py-[16px] sm:px-[28px]">
          <button type="button" onClick={requestClose} disabled={saving}
            className="inline-flex h-[46px] items-center rounded-[9px] border border-[var(--dash-border)] bg-white px-[22px] text-[15px] font-medium hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-50">
            Cancel
          </button>
          <button type="button" onClick={() => void submit()} disabled={saving || !selected} aria-busy={saving}
            className="inline-flex h-[46px] items-center gap-[8px] rounded-[9px] bg-[var(--dash-accent)] px-[22px] text-[15px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? <Loader2 className="h-[17px] w-[17px] animate-spin" /> : <UserPlus className="h-[18px] w-[18px]" strokeWidth={2} />}
            {saving ? 'Adding…' : 'Add member'}
          </button>
        </div>
      </div>
    </div>
  );
}
