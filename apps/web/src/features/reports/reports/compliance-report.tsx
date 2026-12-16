'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { CalendarX2, CalendarClock, Building2, Clock, AlertTriangle, FileWarning, FileClock, FolderOpen, CircleCheck, History, ArrowRight, ChevronDown } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { reportBySlug } from '../report-catalog';
import { CARD, ReportShell, ReportState, SectionHeading, StatusDot, TD, TH, deptLabel, wsLabel } from '../report-ui';
import { asOf, fmtDate, scopeDays, rangeLabel, scopeQuery, type ReportScope, type ReportOptions } from '../report-scope';
import { useReportData } from '../use-report';
import type { ExportDoc } from '../report-export';

interface WsRow {
  id: string; name: string; departmentId: string | null; department: string | null;
  openTasks: number; overdueTasks: number; openIssues: number; overdueIssues: number;
  expiredFiles: number; expiringFiles: number; docsUnderReview: number;
  operationalStatus: string; operationalStatusLabel: string;
}
interface ComplianceData {
  generatedAt: string;
  period: { from: string; to: string };
  workspaces: WsRow[];
  departments: Array<{ id: string; name: string }>;
  documents: { expired: number; underReview: number };
  periodActivity: { tasksCompleted: number; documentsApproved: number; filesRenewed: number; issuesRaised: number; issuesVerified: number; issuesClosed: number; expiredFilesExpiredBeforePeriod: number | null; expiredFilesNow: number };
}

const STATUS_TONE: Record<string, { label: string; tone: 'red' | 'amber' | 'green' | 'gray' | 'blue' }> = {
  CRITICAL: { label: 'Critical', tone: 'red' }, NEEDS_ATTENTION: { label: 'Needs attention', tone: 'amber' },
  SETUP_REQUIRED: { label: 'Setup required', tone: 'amber' }, IN_PROGRESS: { label: 'In progress', tone: 'blue' },
  HEALTHY: { label: 'Healthy', tone: 'green' }, INACTIVE: { label: 'Inactive', tone: 'gray' },
};
const RANK = ['CRITICAL', 'SETUP_REQUIRED', 'NEEDS_ATTENTION', 'IN_PROGRESS', 'HEALTHY', 'INACTIVE'];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Finding = { key: string; icon: LucideIcon; tone: 'red' | 'amber'; title: string; body: string; action?: { label: string; href: string } };

export function ComplianceReport({ scope, setScope, options }: { scope: ReportScope; setScope: (s: ReportScope) => void; options: ReportOptions | null }) {
  const meta = reportBySlug('compliance')!;
  const { user } = useAuth();
  const load = useReportData<ComplianceData>('/reports/compliance', scope);
  const [groupBy, setGroupBy] = useState<'workspace' | 'department'>('workspace');
  const d = load.state === 'ready' ? load.data : null;
  const days = scopeDays(scope);
  const q = (patch: Partial<ReportScope>) => scopeQuery({ ...scope, ...patch });
  const roles = (user?.roles as string[] | undefined) ?? [];
  const canSeeDepartments = roles.includes('SUPER_ADMIN') || roles.includes('SUPER_USER');

  const findings = useMemo<Finding[]>(() => {
    if (!d) return [];
    const out: Finding[] = [];
    const ws = d.workspaces;
    const expiredWs = ws.filter((w) => w.expiredFiles > 0);
    const expired = expiredWs.reduce((s, w) => s + w.expiredFiles, 0);
    if (expired > 0) {
      const one = expiredWs.length === 1 ? expiredWs[0] : null;
      out.push({ key: 'expired', icon: CalendarX2, tone: 'red', title: one ? `${plural(expired, 'expired task file')} in ${one.name}` : `${plural(expired, 'expired task file')} across ${plural(expiredWs.length, 'workspace')}`,
        body: `Check the expiry dates and confirm who will renew ${expired === 1 ? 'the file' : 'each file'}.`, action: { label: 'View file expiry', href: `/reports/file-expiry${q(one ? { ws: one.id } : {})}` } });
    }
    const expiring = ws.reduce((s, w) => s + w.expiringFiles, 0);
    if (expiring > 0) out.push({ key: 'expiring', icon: CalendarClock, tone: 'amber', title: `${plural(expiring, 'task file')} expiring soon`, body: 'Renewals are due within each file’s reminder period.', action: { label: 'View file expiry', href: `/reports/file-expiry${q({})}` } });
    if (d.documents.expired > 0) out.push({ key: 'docexp', icon: FileWarning, tone: 'red', title: `${plural(d.documents.expired, 'approved controlled document')} past expiry`, body: 'Revise or re-approve these documents before relying on them as evidence.', action: { label: 'View controlled documents', href: `/reports/controlled-documents${q({})}` } });
    if (d.documents.underReview > 0) out.push({ key: 'docrev', icon: FileClock, tone: 'amber', title: `${plural(d.documents.underReview, 'controlled document')} awaiting review`, body: 'These documents are not approved yet.', action: { label: 'View controlled documents', href: `/reports/controlled-documents${q({})}` } });
    const overdueIssues = ws.reduce((s, w) => s + w.overdueIssues, 0);
    if (overdueIssues > 0) out.push({ key: 'issues', icon: AlertTriangle, tone: 'red', title: `${plural(overdueIssues, 'overdue corrective action')}`, body: 'Follow up with the owners and agree new completion dates.', action: { label: 'View corrective actions', href: `/reports/corrective-actions${q({})}` } });
    const overdueTasks = ws.reduce((s, w) => s + w.overdueTasks, 0);
    if (overdueTasks > 0) out.push({ key: 'tasks', icon: Clock, tone: 'amber', title: `${plural(overdueTasks, 'overdue task')}`, body: 'Due dates have passed for open work.', action: { label: 'View task performance', href: `/reports/task-performance${q({})}` } });
    // Department coverage — only meaningful when the scope is not narrowed to one workspace.
    if (!scope.ws && d.departments.length > 0) {
      const linked = new Set(ws.map((w) => w.departmentId).filter(Boolean));
      const unlinked = d.departments.filter((x) => !linked.has(x.id)).length;
      if (unlinked === d.departments.length) out.push({ key: 'dept', icon: Building2, tone: 'amber', title: 'No workspaces linked to departments', body: `${unlinked === 1 ? 'The department lacks' : `All ${unlinked} departments lack`} data for a compliance assessment.`, action: canSeeDepartments ? { label: 'View departments', href: '/departments' } : undefined });
      else if (unlinked > 0) out.push({ key: 'dept', icon: Building2, tone: 'amber', title: `${plural(unlinked, 'department')} without a linked workspace`, body: `${unlinked} of ${d.departments.length} departments have no workspace data to assess.`, action: canSeeDepartments ? { label: 'View departments', href: '/departments' } : undefined });
    }
    return out;
  }, [d, scope, canSeeDepartments]); // eslint-disable-line react-hooks/exhaustive-deps

  const deptRows = useMemo(() => {
    if (!d) return [];
    const keys = new Map<string, { id: string | null; name: string; ws: WsRow[] }>();
    for (const dep of d.departments) keys.set(dep.id, { id: dep.id, name: dep.name, ws: [] });
    for (const w of d.workspaces) {
      const k = w.departmentId ?? '__none__';
      if (!keys.has(k)) keys.set(k, { id: w.departmentId, name: w.department ?? 'Not linked to a department', ws: [] });
      keys.get(k)!.ws.push(w);
    }
    return [...keys.values()].map((g) => ({
      ...g,
      openTasks: g.ws.reduce((s, w) => s + w.openTasks, 0), overdueTasks: g.ws.reduce((s, w) => s + w.overdueTasks, 0),
      openIssues: g.ws.reduce((s, w) => s + w.openIssues, 0), expiredFiles: g.ws.reduce((s, w) => s + w.expiredFiles, 0),
      worst: g.ws.map((w) => w.operationalStatus).sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0] ?? null,
    })).sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : (b.ws.length - a.ws.length) || a.name.localeCompare(b.name)));
  }, [d]);

  const periodLines = d ? [
    [d.periodActivity.tasksCompleted, 'task completed', 'tasks completed'],
    [d.periodActivity.documentsApproved, 'document approved', 'documents approved'],
    [d.periodActivity.filesRenewed, 'file renewed', 'files renewed'],
    [d.periodActivity.issuesRaised, 'issue raised', 'issues raised'],
    [d.periodActivity.issuesVerified, 'corrective action verified', 'corrective actions verified'],
    [d.periodActivity.issuesClosed, 'issue closed', 'issues closed'],
  ] as Array<[number, string, string]> : [];
  const anyActivity = periodLines.some(([n]) => n > 0);
  const allBefore = d && d.periodActivity.expiredFilesNow > 0 && d.periodActivity.expiredFilesExpiredBeforePeriod === d.periodActivity.expiredFilesNow;

  const buildExport = d ? (): ExportDoc => ({
    title: meta.title, fileBase: 'auditflow-iso-compliance-report', generatedAt: d.generatedAt, snapshotAt: d.generatedAt,
    scope: [{ label: 'Reporting period', value: rangeLabel(days.fromYmd, days.toYmd) }, { label: 'Department', value: deptLabel(scope, options) }, { label: 'Workspace', value: wsLabel(scope, options) }],
    contents: 'Current snapshot of compliance findings and the workspace/department breakdown (state at generation time), plus period activity recorded in the selected period. Authorised workspaces only. Not a certification of ISO compliance.',
    sections: [
      { title: 'Compliance findings', kind: 'snapshot', columns: [{ key: 'title', label: 'Finding', width: 2 }, { key: 'body', label: 'Detail', width: 3 }], rows: findings.map((f) => ({ title: f.title, body: f.body })), empty: 'No tracked compliance concerns identified.' },
      groupBy === 'workspace'
        ? { title: 'Workspace breakdown', kind: 'snapshot', columns: [{ key: 'name', label: 'Workspace', width: 2 }, { key: 'dept', label: 'Department', width: 1.5 }, { key: 'open', label: 'Open tasks', type: 'number', align: 'right' }, { key: 'ovd', label: 'Overdue tasks', type: 'number', align: 'right' }, { key: 'iss', label: 'Open issues', type: 'number', align: 'right' }, { key: 'exp', label: 'Expired files', type: 'number', align: 'right' }, { key: 'status', label: 'Setup status', width: 1.3 }],
            rows: d.workspaces.map((w) => ({ name: w.name, dept: w.department ?? 'Not linked', open: w.openTasks, ovd: w.overdueTasks, iss: w.openIssues, exp: w.expiredFiles, status: STATUS_TONE[w.operationalStatus]?.label ?? w.operationalStatusLabel })), empty: 'No authorised workspaces in this scope.' }
        : { title: 'Department breakdown', kind: 'snapshot', columns: [{ key: 'name', label: 'Department', width: 2 }, { key: 'ws', label: 'Linked workspaces', type: 'number', align: 'right' }, { key: 'open', label: 'Open tasks', type: 'number', align: 'right' }, { key: 'ovd', label: 'Overdue tasks', type: 'number', align: 'right' }, { key: 'iss', label: 'Open issues', type: 'number', align: 'right' }, { key: 'exp', label: 'Expired files', type: 'number', align: 'right' }, { key: 'status', label: 'Data coverage', width: 1.4 }],
            rows: deptRows.map((g) => ({ name: g.name, ws: g.ws.length, open: g.ws.length ? g.openTasks : null, ovd: g.ws.length ? g.overdueTasks : null, iss: g.ws.length ? g.openIssues : null, exp: g.ws.length ? g.expiredFiles : null, status: g.ws.length ? (STATUS_TONE[g.worst ?? '']?.label ?? '—') : 'No linked workspaces' })) },
      { title: 'Period activity', kind: 'period', columns: [{ key: 'item', label: 'Recorded activity', width: 3 }, { key: 'n', label: 'Count', type: 'number', align: 'right' }], rows: periodLines.map(([n, , many]) => ({ item: many.charAt(0).toUpperCase() + many.slice(1), n })),
        note: 'Tasks completed counts tasks that are still completed and whose completion was recorded in the period. Documents approved and corrective actions verified/closed come from recorded events.' },
    ],
  }) : null;

  return (
    <ReportShell meta={meta} scope={scope} options={options} onScopeChange={setScope} buildExport={buildExport}>
      {load.state === 'loading' ? <ReportState kind="loading" /> : load.state !== 'ready' || !d ? (
        <ReportState kind={load.state === 'forbidden' ? 'forbidden' : 'error'} body={load.state === 'error' ? load.error : undefined} onRetry={load.state === 'error' ? load.retry : undefined} />
      ) : (
        <>
          <SectionHeading title="Current snapshot" right={`As of ${asOf(d.generatedAt)}`} />
          {findings.length === 0 ? (
            <div className={`${CARD} mb-[24px] flex items-start gap-[16px] p-[22px]`}>
              <span aria-hidden className="flex h-[42px] w-[42px] items-center justify-center rounded-[11px] bg-[#E5F5ED] text-[#198C70]"><CircleCheck className="h-[21px] w-[21px]" /></span>
              <div><p className="text-[18px] font-semibold">No tracked compliance concerns identified.</p><p className="mt-[4px] text-[15px] text-[var(--dash-text-label)]">Based on tasks, files, documents and corrective actions recorded in AuditFlow ISO — not a certification of ISO compliance.</p></div>
            </div>
          ) : (
            <ul className="mb-[24px] grid grid-cols-1 gap-[20px] lg:grid-cols-2">
              {findings.map((f) => (
                <li key={f.key} className={`${CARD} flex items-start gap-[18px] p-[24px]`}>
                  <span aria-hidden className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[11px]" style={{ backgroundColor: f.tone === 'red' ? '#FCE7E9' : '#FFF1D4', color: f.tone === 'red' ? '#C51B28' : '#96610A' }}>
                    <f.icon className="h-[22px] w-[22px]" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[clamp(17px,1.4vw,19px)] font-semibold leading-[1.3]">{f.title}</h3>
                    <p className="mt-[6px] text-[15.5px] text-[var(--dash-text-label)]">{f.body}</p>
                    {f.action && (
                      <Link href={f.action.href} className="mt-[18px] inline-flex items-center gap-[12px] text-[15.5px] font-semibold text-[var(--dash-accent)] hover:underline">
                        {f.action.label}<ArrowRight aria-hidden className="h-[18px] w-[18px]" />
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <section className={`${CARD} mb-[24px] overflow-hidden`} aria-labelledby="cb-h">
            <div className="flex flex-wrap items-center justify-between gap-[12px] px-[24px] py-[16px]">
              <h2 id="cb-h" className="text-[clamp(18px,1.5vw,20px)] font-semibold">{groupBy === 'workspace' ? 'Workspace breakdown' : 'Department breakdown'}</h2>
              <label className="flex items-center gap-[12px] text-[15.5px] text-[var(--dash-text-label)]">
                Group by
                <span className="relative flex h-[44px] w-[200px] items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] bg-white px-[14px] text-[15.5px] text-[var(--dash-text)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)]">
                  {groupBy === 'workspace' ? <FolderOpen aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} /> : <Building2 aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} />}
                  <span className="flex-1">{groupBy === 'workspace' ? 'Workspace' : 'Department'}</span>
                  <ChevronDown aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" />
                  <select aria-label="Group by" value={groupBy} onChange={(e) => setGroupBy(e.target.value as 'workspace' | 'department')} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                    <option value="workspace">Workspace</option><option value="department">Department</option>
                  </select>
                </span>
              </label>
            </div>
            <div className="relative overflow-x-auto border-t border-[#E5E7EB]">
              {groupBy === 'workspace' ? (
                d.workspaces.length === 0 ? <p className="px-[24px] py-[22px] text-[15px] text-[var(--dash-text-secondary)]">No authorised workspaces in this scope.</p> : (
                  <table className="w-full min-w-[860px] border-collapse">
                    <thead className="bg-[#F7F8FA]"><tr className="border-b border-[#E5E7EB]">
                      <th scope="col" className={`${TH} pl-[24px]`}>Workspace</th><th scope="col" className={TH}>Department</th>
                      <th scope="col" className={`${TH} text-center`}>Open tasks</th><th scope="col" className={`${TH} text-center`}>Overdue tasks</th>
                      <th scope="col" className={`${TH} text-center`}>Open issues</th><th scope="col" className={`${TH} text-center`}>Expired files</th><th scope="col" className={TH}>Setup status</th>
                    </tr></thead>
                    <tbody>{d.workspaces.map((w) => (
                      <tr key={w.id} className="border-b border-[#E5E7EB] last:border-b-0">
                        <td className={`${TD} pl-[24px]`}><span className="flex items-center gap-[12px] font-medium"><FolderOpen aria-hidden className="h-[19px] w-[19px] text-[var(--dash-icon)]" strokeWidth={1.75} />{w.name}</span></td>
                        <td className={`${TD} text-[var(--dash-text-label)]`}>{w.department ?? 'Not linked'}</td>
                        <td className={`${TD} text-center tabular-nums`}>{w.openTasks}</td>
                        <td className={`${TD} text-center tabular-nums ${w.overdueTasks ? 'font-semibold text-[#C51B28]' : ''}`}>{w.overdueTasks}</td>
                        <td className={`${TD} text-center tabular-nums`}>{w.openIssues}</td>
                        <td className={`${TD} text-center tabular-nums ${w.expiredFiles ? 'font-semibold text-[#C51B28]' : ''}`}>{w.expiredFiles || '—'}</td>
                        <td className={TD}><StatusDot label={STATUS_TONE[w.operationalStatus]?.label ?? w.operationalStatusLabel} tone={STATUS_TONE[w.operationalStatus]?.tone ?? 'gray'} /></td>
                      </tr>
                    ))}</tbody>
                  </table>
                )
              ) : (
                <table className="w-full min-w-[860px] border-collapse">
                  <thead className="bg-[#F7F8FA]"><tr className="border-b border-[#E5E7EB]">
                    <th scope="col" className={`${TH} pl-[24px]`}>Department</th><th scope="col" className={`${TH} text-center`}>Linked workspaces</th>
                    <th scope="col" className={`${TH} text-center`}>Open tasks</th><th scope="col" className={`${TH} text-center`}>Overdue tasks</th>
                    <th scope="col" className={`${TH} text-center`}>Open issues</th><th scope="col" className={`${TH} text-center`}>Expired files</th><th scope="col" className={TH}>Data coverage</th>
                  </tr></thead>
                  <tbody>{deptRows.map((g) => (
                    <tr key={g.id ?? 'none'} className="border-b border-[#E5E7EB] last:border-b-0">
                      <td className={`${TD} pl-[24px]`}><span className={`flex items-center gap-[12px] font-medium ${g.id ? '' : 'italic text-[var(--dash-text-label)]'}`}><Building2 aria-hidden className="h-[19px] w-[19px] text-[var(--dash-icon)]" strokeWidth={1.75} />{g.name}</span></td>
                      <td className={`${TD} text-center tabular-nums`}>{g.ws.length}</td>
                      {g.ws.length ? <>
                        <td className={`${TD} text-center tabular-nums`}>{g.openTasks}</td>
                        <td className={`${TD} text-center tabular-nums ${g.overdueTasks ? 'font-semibold text-[#C51B28]' : ''}`}>{g.overdueTasks}</td>
                        <td className={`${TD} text-center tabular-nums`}>{g.openIssues}</td>
                        <td className={`${TD} text-center tabular-nums ${g.expiredFiles ? 'font-semibold text-[#C51B28]' : ''}`}>{g.expiredFiles || '—'}</td>
                        <td className={TD}><StatusDot label={STATUS_TONE[g.worst ?? '']?.label ?? '—'} tone={STATUS_TONE[g.worst ?? '']?.tone ?? 'gray'} /></td>
                      </> : <>
                        {[0, 1, 2, 3].map((i) => <td key={i} className={`${TD} text-center text-[var(--dash-text-secondary)]`}>—</td>)}
                        <td className={TD}><StatusDot label="No linked workspaces" tone="gray" /></td>
                      </>}
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
            {groupBy === 'department' && <p className="border-t border-[#E5E7EB] px-[24px] py-[12px] text-[14px] text-[var(--dash-text-secondary)]">Departments without linked workspaces have no data to assess — they are not counted as healthy. Data coverage shows the most serious workspace status in each department.</p>}
          </section>

          <section className={`${CARD} px-[24px] pb-[22px] pt-[18px]`} aria-labelledby="pa-h">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E5E7EB] pb-[14px]">
              <h2 id="pa-h" className="text-[clamp(18px,1.5vw,20px)] font-semibold">Period activity</h2>
              <span className="text-[15.5px] tabular-nums text-[var(--dash-text-label)]">{rangeLabel(days.fromYmd, days.toYmd)}</span>
            </div>
            {anyActivity ? (
              <ul className="mt-[14px] grid grid-cols-1 gap-x-[24px] gap-y-[10px] sm:grid-cols-2 xl:grid-cols-3">
                {periodLines.filter(([n]) => n > 0).map(([n, one, many]) => <li key={many} className="text-[15.5px]"><strong className="tabular-nums">{n}</strong> {n === 1 ? one : many}</li>)}
              </ul>
            ) : (
              <p className="mt-[16px] flex items-start gap-[12px] text-[15.5px] text-[var(--dash-text-label)]">
                <History aria-hidden className="mt-[2px] h-[19px] w-[19px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
                <span>No business activity was recorded for this period.{allBefore ? ` ${d.periodActivity.expiredFilesNow === 1 ? 'The expired file' : d.periodActivity.expiredFilesNow === 2 ? 'Both expired files' : `All ${d.periodActivity.expiredFilesNow} expired files`} expired before ${fmtDate(d.period.from)}.` : ''}</span>
              </p>
            )}
          </section>
        </>
      )}
    </ReportShell>
  );
}
