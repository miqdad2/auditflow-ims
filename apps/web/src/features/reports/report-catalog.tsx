import type { LucideIcon } from 'lucide-react';
import { ShieldCheck, ChartColumnIncreasing, CalendarClock, FileLock, ClipboardCheck, History, Search } from 'lucide-react';

export type ReportSlug = 'compliance' | 'task-performance' | 'file-expiry' | 'controlled-documents' | 'corrective-actions' | 'audit-activity';

export interface ReportMeta {
  slug: ReportSlug;
  card: string;
  title: string;
  description: string;
  icon: LucideIcon;
  bg: string;
  fg: string;
}

/** Card order and wording follow the approved Report Center reference. */
export const REPORTS: ReportMeta[] = [
  { slug: 'compliance', card: 'ISO Compliance', title: 'ISO Compliance Report', description: 'Review audit findings, evidence validity and outstanding corrective actions.', icon: ShieldCheck, bg: '#FCE7E9', fg: '#C51B28' },
  { slug: 'task-performance', card: 'Task Performance', title: 'Task Performance Report', description: 'Compare completion rates, overdue tasks and turnaround times across teams.', icon: ChartColumnIncreasing, bg: '#E7EFFA', fg: '#3466AD' },
  { slug: 'file-expiry', card: 'File Expiry', title: 'File Expiry Report', description: 'Identify expired files, upcoming renewals and missing expiry dates.', icon: CalendarClock, bg: '#FFF1D4', fg: '#A8640C' },
  { slug: 'controlled-documents', card: 'Controlled Documents', title: 'Controlled Documents Report', description: 'Check approvals, revisions, document owners and validity dates.', icon: FileLock, bg: '#E3F3EE', fg: '#1D7560' },
  { slug: 'corrective-actions', card: 'Issues & Corrective Actions', title: 'Issues & Corrective Actions Report', description: 'Track findings from initial review through verification and closure.', icon: ClipboardCheck, bg: '#EEEBFA', fg: '#6555A0' },
  { slug: 'audit-activity', card: 'Audit Activity', title: 'Audit Activity Report', description: 'Trace who changed what, when it happened and which workspace was affected.', icon: History, bg: '#E9EDF2', fg: '#3F4F63' },
];

export const reportBySlug = (s: string) => REPORTS.find((r) => r.slug === s) ?? null;

/** Pastel rounded-square icon tile used on cards and report headings. */
export function ReportIconTile({ meta, size = 52 }: { meta: ReportMeta; size?: number }) {
  const Icon = meta.icon;
  const icon = Math.round(size * 0.52);
  return (
    <span aria-hidden className="relative flex shrink-0 items-center justify-center rounded-[12px]" style={{ width: size, height: size, backgroundColor: meta.bg, color: meta.fg }}>
      <Icon style={{ width: icon, height: icon }} strokeWidth={1.8} />
      {meta.slug === 'audit-activity' && (
        <span className="absolute flex items-center justify-center rounded-full" style={{ right: size * 0.16, bottom: size * 0.16, width: size * 0.34, height: size * 0.34, backgroundColor: meta.bg }}>
          <Search style={{ width: size * 0.26, height: size * 0.26 }} strokeWidth={2.2} />
        </span>
      )}
    </span>
  );
}
