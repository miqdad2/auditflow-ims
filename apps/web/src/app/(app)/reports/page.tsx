'use client';

/**
 * Report Center (Unit 76). Replaces the previous long Operations & Compliance page:
 * the landing page only sets the reporting scope and links to six dedicated reports.
 * No report data is fetched here.
 */
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Lock } from 'lucide-react';
import { REPORTS, ReportIconTile } from '@/features/reports/report-catalog';
import { CARD, ReportFilterPanel } from '@/features/reports/report-ui';
import { useReportOptions } from '@/features/reports/use-report';
import { parseScope, recallScope, rememberScope, scopeQuery, DEFAULT_SCOPE, type ReportScope } from '@/features/reports/report-scope';

function ReportCenter() {
  const sp = useSearchParams();
  const router = useRouter();
  const options = useReportOptions();
  const hasParams = !!sp && sp.toString().length > 0;
  const [applied, setApplied] = useState<ReportScope>(() => (hasParams ? parseScope(sp) : DEFAULT_SCOPE));
  // Restore the last applied scope of this browser session when arriving without parameters.
  useEffect(() => {
    if (hasParams) return;
    const r = recallScope();
    if (r && scopeQuery(r)) { setApplied(r); router.replace(`/reports${scopeQuery(r)}`); } // eslint-disable-line react-hooks/set-state-in-effect
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = (s: ReportScope) => { setApplied(s); rememberScope(s); router.replace(`/reports${scopeQuery(s)}`); };

  return (
    <div className="font-brand flex w-full min-w-0 flex-col text-[var(--dash-text)]">
      <div className="mb-[26px]">
        <h1 className="text-[clamp(26px,2.4vw,32px)] font-bold leading-[1.15] tracking-[-0.02em]">Report Center</h1>
        <p className="mt-[8px] text-[16.5px] text-[var(--dash-text-label)]">Choose a report to review performance or prepare for an ISO audit.</p>
      </div>

      <section aria-label="Reporting scope" className={`${CARD} mb-[34px] px-[24px] py-[22px]`}>
        <ReportFilterPanel key={JSON.stringify(applied)} value={applied} options={options} onApply={apply} />
      </section>

      <div className="mb-[18px] flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-[clamp(18px,1.5vw,20px)] font-semibold tracking-[-0.01em]">Available reports</h2>
        {/* True by construction: every report endpoint scopes to the user's authorised workspaces. */}
        <p className="flex items-center gap-[10px] text-[15px] text-[var(--dash-text-label)]">
          <Lock aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" strokeWidth={1.75} />Reports only include workspaces you can access.
        </p>
      </div>

      <ul className="grid grid-cols-1 gap-[22px] md:grid-cols-2 xl:grid-cols-3">
        {REPORTS.map((r) => (
          <li key={r.slug}>
            <Link href={`/reports/${r.slug}${scopeQuery(applied)}`}
              className={`${CARD} group flex h-full flex-col p-[24px] transition-colors hover:border-[#CBD0D7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]`}>
              <ReportIconTile meta={r} size={54} />
              <h3 className="mt-[20px] text-[clamp(19px,1.5vw,21px)] font-bold tracking-[-0.01em]">{r.card}</h3>
              <p className="mt-[8px] max-w-[460px] flex-1 text-[15.5px] leading-[23px] text-[var(--dash-text-label)]">{r.description}</p>
              <span className="mt-[22px] inline-flex items-center gap-[12px] text-[15.5px] font-semibold text-[var(--dash-accent)]">
                View report<ArrowRight aria-hidden className="h-[18px] w-[18px] transition-transform group-hover:translate-x-[3px]" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ReportsPage() {
  return <Suspense fallback={null}><ReportCenter /></Suspense>;
}
