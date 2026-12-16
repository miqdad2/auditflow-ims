/**
 * Workspace Members (Unit 74) — shared presentation pieces.
 * Workspace roles are per-workspace only; system access comes from the user's
 * system roles and is never changed from here.
 */
import type { LucideIcon } from 'lucide-react';
import { Eye, Users, ShieldCheck, Crown } from 'lucide-react';
import { initialsOf } from '@/lib/role-label';

export interface WorkspaceMember {
  id: string;
  roleInWorkspace: string;
  createdAt: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    department: { id: string; name: string } | null;
    userRoles: Array<{ role: { name: string; displayName: string } }>;
  };
}

/** Active user as returned by GET /users/search (subset used here). */
export interface DirectoryUser {
  id: string;
  fullName: string;
  email?: string | null;
  username?: string | null;
  department?: { id: string; name: string } | null;
  userRoles?: Array<{ role: { name: string; displayName?: string } }>;
}

/** Descriptions mirror the existing role rules (read-only / collaborate / manage work + members / full workspace control). */
export const WS_ROLE_UI: Record<string, { label: string; icon: LucideIcon; bg: string; fg: string; guide: string; card: string }> = {
  VIEWER:  { label: 'Viewer',  icon: Eye,         bg: '#EEF1F4', fg: '#4A505C', guide: 'Read-only access to workspace content.',       card: 'Can view workspace content without making changes.' },
  MEMBER:  { label: 'Member',  icon: Users,       bg: '#E7EFFA', fg: '#42668D', guide: 'Collaborate on tasks, documents and issues.',  card: 'Can collaborate on tasks, documents and issues.' },
  MANAGER: { label: 'Manager', icon: ShieldCheck, bg: '#EEEBFA', fg: '#6555A0', guide: 'Manage workspace activity and members.',        card: 'Can manage workspace activity and members.' },
  OWNER:   { label: 'Owner',   icon: Crown,       bg: '#FFF1D4', fg: '#96610A', guide: 'Full control of the workspace.',                card: 'Has full control of the workspace.' },
};

const AVATAR_TONES: Array<[string, string]> = [
  ['#E3F3EE', '#1D7560'], ['#FDF1DE', '#A8640C'], ['#E9F0FA', '#3466AD'],
  ['#FCECEE', '#C03A52'], ['#EFEEFB', '#5853C2'], ['#E5F5ED', '#198C70'],
];

function avatarText(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length === 1 ? parts[0].slice(0, 1).toUpperCase() : initialsOf(name);
}

/** Deterministic pastel avatar (same user → same colour everywhere). */
export function MemberAvatar({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [bg, fg] = AVATAR_TONES[h % AVATAR_TONES.length];
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full font-semibold"
      style={{ width: size, height: size, backgroundColor: bg, color: fg, fontSize: Math.round(size * 0.36) }}>
      {avatarText(name)}
    </span>
  );
}
