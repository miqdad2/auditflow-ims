/**
 * Human-readable label for a user's primary role (display only — never used
 * for authorization). Order = precedence when a user holds several roles.
 * STAFF is presented as "Normal User", matching the User Management access model.
 */
const ROLE_PRECEDENCE: Array<[role: string, label: string]> = [
  ['SUPER_ADMIN', 'Super Admin'],
  ['IT_ADMIN', 'IT Admin'],
  ['SUPER_USER', 'Super User'],
  ['ISO_MANAGER', 'ISO Manager'],
  ['QHSE_USER', 'QHSE User'],
  ['DEPARTMENT_MANAGER', 'Department Manager'],
  ['DEPARTMENT_USER', 'Department User'],
  ['AUDITOR_VIEWER', 'Auditor'],
  ['STAFF', 'Normal User'],
];

export function primaryRoleLabel(roles: string[] | undefined): string {
  if (!roles?.length) return '';
  for (const [role, label] of ROLE_PRECEDENCE) {
    if (roles.includes(role)) return label;
  }
  return roles[0].replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function initialsOf(name: string | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');
}
