/**
 * ISO Workspaces listing (Unit 68) — presentation-only helpers.
 *
 * Nothing here changes data or business rules: icons are a deterministic
 * name/department → icon mapping (no DB column), and health presentation is a
 * direct read of the backend `operationalStatus` + `operationalReasons`
 * computed by workspace-status.helper.ts.
 */
import type { LucideIcon } from 'lucide-react';
import {
  Building2, ChartColumnIncreasing, ClipboardCheck, Construction, Factory,
  FileText, FlaskConical, Folder, HardHat, Monitor, PencilRuler, ShieldCheck,
  ShoppingCart, Users, Wrench,
} from 'lucide-react';
import type { WorkspaceSummary } from './types';

export type WorkspaceTone = 'amber' | 'lavender' | 'blue' | 'teal' | 'rose' | 'gray';

// Order matters: more specific rules first (e.g. "Management Representative"
// before generic QHSE, "Quality Control & LAB" before QHSE, "Civil Engineering"
// before the generic engineering/design rule).
const ICON_RULES: Array<{ test: RegExp; icon: LucideIcon; tone: WorkspaceTone }> = [
  { test: /representative|\(mr\)/i,                 icon: ClipboardCheck,        tone: 'lavender' },
  { test: /quality control|\blab\b|laborator/i,     icon: FlaskConical,          tone: 'gray' },
  { test: /qhse|management system/i,                icon: ShieldCheck,           tone: 'lavender' },
  { test: /\bhse\b|health|safety/i,                 icon: HardHat,               tone: 'teal' },
  { test: /civil|contract/i,                        icon: Building2,             tone: 'amber' },
  { test: /operation|production|\brmc\b|plant/i,    icon: Factory,               tone: 'blue' },
  { test: /maintenance/i,                           icon: Wrench,                tone: 'gray' },
  { test: /design|drafting|drawing|engineering/i,   icon: PencilRuler,           tone: 'teal' },
  { test: /purchas|store|procure|supply/i,          icon: ShoppingCart,          tone: 'rose' },
  { test: /\bict\b|information tech/i,              icon: Monitor,               tone: 'blue' },
  { test: /estimat|tender/i,                        icon: FileText,              tone: 'gray' },
  { test: /\bhr\b|human resource|personnel/i,       icon: Users,                 tone: 'rose' },
  { test: /project site|\bsite\b|install|construction/i, icon: Construction,     tone: 'blue' },
  { test: /sales|marketing/i,                       icon: ChartColumnIncreasing, tone: 'teal' },
];

/** Icon for a workspace: matched on name, then department name; folder fallback. */
export function workspaceVisual(ws: Pick<WorkspaceSummary, 'name' | 'department'>): { icon: LucideIcon; tone: WorkspaceTone } {
  const candidates = [ws.name, ws.department?.name ?? ''];
  for (const text of candidates) {
    if (!text) continue;
    const rule = ICON_RULES.find((r) => r.test.test(text));
    if (rule) return { icon: rule.icon, tone: rule.tone };
  }
  return { icon: Folder, tone: 'gray' };
}

// ── Health presentation ──────────────────────────────────────────────────────

/** Backend statuses counted by the "Needs attention" summary + filter. */
export const ATTENTION_STATUSES = ['CRITICAL', 'NEEDS_ATTENTION', 'SETUP_REQUIRED'] as const;

export type HealthTone = 'critical' | 'warning' | 'neutral' | 'none';

export interface WorkspaceHealth {
  tone: HealthTone;
  /** Badge text; empty when no badge is shown (Healthy / In progress). */
  label: string;
  /** True when the list API returned no metrics for this workspace. */
  unknown: boolean;
  /** Human-readable reasons from the status engine (for tooltips). */
  reasons: string[];
}

function sentenceCase(s: string) {
  const lower = s.replace(/_/g, ' ').toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Fields the health helpers read — satisfied by both list items and workspace detail. */
export type HealthInput = Pick<WorkspaceSummary, 'metrics' | 'operationalStatus' | 'operationalStatusLabel' | 'operationalReasons' | 'status'>;

export function hasMetrics(ws: HealthInput): boolean {
  return ws.metrics != null && typeof ws.metrics.openTasks === 'number';
}

export function workspaceHealth(ws: HealthInput): WorkspaceHealth {
  const reasons = (ws.operationalReasons ?? []).map((r) => r.label);
  if (!hasMetrics(ws) || !ws.operationalStatus) {
    return { tone: 'neutral', label: 'Unknown', unknown: true, reasons };
  }
  const hasError = (ws.operationalReasons ?? []).some((r) => r.severity === 'ERROR');
  switch (ws.operationalStatus) {
    case 'CRITICAL':        return { tone: 'critical', label: 'Critical', unknown: false, reasons };
    case 'NEEDS_ATTENTION': return { tone: 'warning', label: 'Needs attention', unknown: false, reasons };
    // Setup-required workspaces can still carry critical business reasons
    // (e.g. expired files) — keep those visible with the critical tone.
    case 'SETUP_REQUIRED':  return { tone: hasError ? 'critical' : 'warning', label: 'Setup required', unknown: false, reasons };
    case 'INACTIVE':        return { tone: 'neutral', label: ws.status === 'ARCHIVED' ? 'Archived' : 'Inactive', unknown: false, reasons };
    case 'IN_PROGRESS':
    case 'HEALTHY':         return { tone: 'none', label: '', unknown: false, reasons };
    default:                return { tone: 'neutral', label: sentenceCase(ws.operationalStatusLabel || ws.operationalStatus), unknown: false, reasons };
  }
}

const TASK_REASONS  = ['UNASSIGNED_TASKS', 'OVERDUE_HIGH_TASKS', 'OVERDUE_TASKS', 'WAITING_REVIEW', 'RETURNED_TASKS'];
const ISSUE_REASONS = ['OVERDUE_ISSUES', 'ISSUES_WAITING_VERIFICATION', 'OPEN_ISSUES'];

/** Semantic emphasis for a card/row metric, driven by the status engine's reasons. */
export function metricTone(ws: HealthInput, metric: 'tasks' | 'issues'): 'critical' | 'warning' | 'none' {
  if (!(ATTENTION_STATUSES as readonly string[]).includes(ws.operationalStatus)) return 'none';
  const codes = metric === 'tasks' ? TASK_REASONS : ISSUE_REASONS;
  const relevant = (ws.operationalReasons ?? []).filter((r) => codes.includes(r.code));
  if (relevant.some((r) => r.severity === 'ERROR')) return 'critical';
  if (relevant.some((r) => r.severity === 'WARNING')) return 'warning';
  return 'none';
}

/** Metric values, or null when the list API did not provide them (rendered as an em dash). */
export function workspaceNumbers(ws: WorkspaceSummary): { openTasks: number | null; approvedDocs: number | null; openIssues: number | null } {
  const known = hasMetrics(ws);
  return {
    openTasks:    known ? ws.metrics.openTasks : null,
    approvedDocs: typeof ws.summary?.documents?.approved === 'number' ? ws.summary.documents.approved : null,
    openIssues:   known ? ws.metrics.openIssues : null,
  };
}
