'use client';

/**
 * Dedicated report pages (Unit 76): /reports/{slug}. Scope (period, department, workspace)
 * comes from the URL; every report endpoint re-checks access on the backend, so an ID in
 * the URL never widens what the user can see.
 */
import { Suspense } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FileQuestion } from 'lucide-react';
import { reportBySlug, type ReportSlug } from '@/features/reports/report-catalog';
import { CARD, WHITE_BTN } from '@/features/reports/report-ui';
import { useReportOptions, useReportScope } from '@/features/reports/use-report';
import type { ReportOptions, ReportScope } from '@/features/reports/report-scope';
import { ComplianceReport } from '@/features/reports/reports/compliance-report';
import { FileExpiryReport } from '@/features/reports/reports/file-expiry-report';
import { TaskPerformanceReport, ControlledDocumentsReport, CorrectiveActionsReport } from '@/features/reports/reports/operational-reports';
import { AuditActivityReport } from '@/features/reports/reports/audit-activity-report';

type ReportProps = { scope: ReportScope; setScope: (s: ReportScope) => void; options: ReportOptions | null };
const VIEWS: Record<ReportSlug, (p: ReportProps) => React.ReactNode> = {
  'compliance': ComplianceReport,
  'task-performance': TaskPerformanceReport,
  'file-expiry': FileExpiryReport,
  'controlled-documents': ControlledDocumentsReport,
  'corrective-actions': CorrectiveActionsReport,
  'audit-activity': AuditActivityReport,
};

function ReportPage({ slug }: { slug: ReportSlug }) {
  const [scope, setScope] = useReportScope(`/reports/${slug}`);
  const options = useReportOptions();
  const View = VIEWS[slug];
  return (
    <div className="font-brand flex w-full min-w-0 flex-col text-[var(--dash-text)]">
      <View scope={scope} setScope={setScope} options={options} />
    </div>
  );
}

export default function Page() {
  const params = useParams<{ report: string }>();
  const slug = params?.report ?? '';
  const meta = reportBySlug(slug);
  if (!meta) {
    return (
      <div className={`${CARD} font-brand mx-auto mt-[40px] flex max-w-[560px] flex-col items-center gap-[10px] px-6 py-14 text-center text-[var(--dash-text)]`}>
        <span className="flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]"><FileQuestion className="h-[22px] w-[22px]" /></span>
        <h1 className="text-[18px] font-semibold">Report not found</h1>
        <p className="text-[14.5px] text-[var(--dash-text-secondary)]">This report does not exist. Choose one from the Report Center.</p>
        <Link href="/reports" className={`${WHITE_BTN} mt-[6px] h-[40px]`}>Back to Report Center</Link>
      </div>
    );
  }
  return (
    <Suspense fallback={null}>
      <ReportPage key={meta.slug} slug={meta.slug} />
    </Suspense>
  );
}
