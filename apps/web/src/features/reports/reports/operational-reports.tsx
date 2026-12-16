'use client';

import { useMemo, useState } from 'react';
import { Building2, ChevronDown, FolderOpen, Search, X } from 'lucide-react';
import { reportBySlug } from '../report-catalog';
import { CARD, ReportShell, ReportState, SectionHeading, StatusDot, TD, TH, deptLabel, wsLabel } from '../report-ui';
import { asOf, fmtDate, scopeDays, rangeLabel, type ReportScope, type ReportOptions } from '../report-scope';
import { useReportData } from '../use-report';
import type { ExportDoc } from '../report-export';

type Props = { scope: ReportScope; setScope: (s: ReportScope) => void; options: ReportOptions | null };
const scopeRows = (scope: ReportScope, options: ReportOptions | null) => {
  const d = scopeDays(scope);
  return [{ label: 'Reporting period', value: rangeLabel(d.fromYmd, d.toYmd) }, { label: 'Department', value: deptLabel(scope, options) }, { label: 'Workspace', value: wsLabel(scope, options) }];
};
function Failed({ load }: { load: { state: string; error: string; retry: () => void } }) {
  return load.state === 'loading' ? <ReportState kind="loading" /> : <ReportState kind={load.state === 'forbidden' ? 'forbidden' : 'error'} body={load.state === 'error' ? load.error : undefined} onRetry={load.state === 'error' ? load.retry : undefined} />;
}
function GroupBy({ value, onChange }: { value: 'workspace' | 'department'; onChange: (v: 'workspace' | 'department') => void }) {
  return (
    <label className="flex items-center gap-[12px] text-[15.5px] text-[var(--dash-text-label)]">
      Group by
      <span className="relative flex h-[44px] w-[200px] items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] bg-white px-[14px] text-[var(--dash-text)] focus-within:ring-2 focus-within:ring-[var(--dash-accent)]">
        {value === 'workspace' ? <FolderOpen aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} /> : <Building2 aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} />}
        <span className="flex-1">{value === 'workspace' ? 'Workspace' : 'Department'}</span>
        <ChevronDown aria-hidden className="h-[17px] w-[17px] text-[var(--dash-icon)]" />
        <select aria-label="Group by" value={value} onChange={(e) => onChange(e.target.value as 'workspace' | 'department')} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
          <option value="workspace">Workspace</option><option value="department">Department</option>
        </select>
      </span>
    </label>
  );
}
function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="min-w-[150px]" title={hint}>
      <p className="text-[14px] text-[var(--dash-text-secondary)]">{label}</p>
      <p className="mt-[2px] text-[22px] font-semibold tabular-nums">{value}</p>
    </div>
  );
}
const days1 = (v: number | null) => (v === null ? '—' : v < 1 ? '< 1 day' : `${v.toFixed(v < 10 ? 1 : 0)} days`);

// ── Task Performance ──────────────────────────────────────────────────────────
interface Perf { created: number; completed: number; completedWithDue: number; completedOnTime: number; open: number; overdue: number; medianTurnaroundDays: number | null }
interface TaskPerfData { generatedAt: string; totals: Perf; workspaces: Array<Perf & { id: string; name: string; department: string | null }>; departments: Array<Perf & { id: string | null; name: string | null; linkedWorkspaces: number }> }
const onTime = (p: Perf) => (p.completedWithDue ? `${Math.round((p.completedOnTime / p.completedWithDue) * 100)}%` : '—');

export function TaskPerformanceReport({ scope, setScope, options }: Props) {
  const meta = reportBySlug('task-performance')!;
  const load = useReportData<TaskPerfData>('/reports/task-performance', scope);
  const [groupBy, setGroupBy] = useState<'workspace' | 'department'>('workspace');
  const d = load.state === 'ready' ? load.data : null;
  const days = scopeDays(scope);
  const rows = d ? (groupBy === 'workspace' ? d.workspaces.map((w) => ({ ...w, key: w.id, name: w.name, sub: w.department ?? 'Not linked' })) : d.departments.map((x) => ({ ...x, key: x.id ?? 'none', name: x.name ?? 'Not linked to a department', sub: `${x.linkedWorkspaces} ${x.linkedWorkspaces === 1 ? 'workspace' : 'workspaces'}` }))) : [];
  const note = 'Created and completed are recorded timestamps in the selected period. Completed counts tasks that are still completed (reopening a task clears its completion time). On time = completed on or before the due date (Kuwait day), among completed tasks that had a due date. Turnaround = median days from creation to completion. Reference-only, cancelled and not-yet-approved tasks are excluded. Open and overdue are the current snapshot.';
  const buildExport = d ? (): ExportDoc => ({
    title: meta.title, fileBase: 'auditflow-task-performance-report', generatedAt: d.generatedAt, snapshotAt: d.generatedAt, scope: scopeRows(scope, options),
    contents: 'Task creation, completion, on-time share and turnaround in the selected period (recorded timestamps), with open and overdue work as a current snapshot. Authorised workspaces only; no individual rankings.',
    summary: [{ label: 'Created in period', value: d.totals.created }, { label: 'Completed in period', value: d.totals.completed }, { label: 'Completed on time', value: onTime(d.totals) }, { label: 'Median turnaround', value: days1(d.totals.medianTurnaroundDays) }, { label: 'Open now', value: d.totals.open }, { label: 'Overdue now', value: d.totals.overdue }],
    sections: [{ title: groupBy === 'workspace' ? 'Performance by workspace' : 'Performance by department', kind: 'period', note,
      columns: [{ key: 'name', label: groupBy === 'workspace' ? 'Workspace' : 'Department', width: 2 }, { key: 'sub', label: groupBy === 'workspace' ? 'Department' : 'Linked workspaces', width: 1.4 }, { key: 'created', label: 'Created', type: 'number', align: 'right' }, { key: 'completed', label: 'Completed', type: 'number', align: 'right' }, { key: 'ontime', label: 'On time', align: 'right' }, { key: 'tat', label: 'Median turnaround', align: 'right', width: 1.2 }, { key: 'open', label: 'Open now', type: 'number', align: 'right' }, { key: 'overdue', label: 'Overdue now', type: 'number', align: 'right' }],
      rows: rows.map((r) => ({ name: r.name, sub: r.sub, created: r.created, completed: r.completed, ontime: onTime(r), tat: days1(r.medianTurnaroundDays), open: r.open, overdue: r.overdue })), empty: 'No authorised workspaces in this scope.' }],
  }) : null;
  return (
    <ReportShell meta={meta} scope={scope} options={options} onScopeChange={setScope} buildExport={buildExport}>
      {!d ? <Failed load={load} /> : (
        <>
          <SectionHeading title="Period performance" right={rangeLabel(days.fromYmd, days.toYmd)} />
          <section className={`${CARD} mb-[24px] flex flex-wrap gap-x-[40px] gap-y-[16px] px-[24px] py-[20px]`} aria-label="Totals">
            <Stat label="Created" value={d.totals.created} /><Stat label="Completed" value={d.totals.completed} />
            <Stat label="Completed on time" value={onTime(d.totals)} hint="Among completed tasks that had a due date" />
            <Stat label="Median turnaround" value={days1(d.totals.medianTurnaroundDays)} />
            <span aria-hidden className="hidden w-px self-stretch bg-[#E5E7EB] md:block" />
            <Stat label={`Open now (as of ${asOf(d.generatedAt)})`} value={d.totals.open} /><Stat label="Overdue now" value={d.totals.overdue} />
          </section>
          <section className={`${CARD} overflow-hidden`} aria-labelledby="tp-h">
            <div className="flex flex-wrap items-center justify-between gap-[12px] px-[24px] py-[16px]">
              <h2 id="tp-h" className="text-[clamp(18px,1.5vw,20px)] font-semibold">{groupBy === 'workspace' ? 'Workspace breakdown' : 'Department breakdown'}</h2>
              <GroupBy value={groupBy} onChange={setGroupBy} />
            </div>
            <div className="relative overflow-x-auto border-t border-[#E5E7EB]">
              {rows.length === 0 ? <p className="px-[24px] py-[22px] text-[15px] text-[var(--dash-text-secondary)]">No authorised workspaces in this scope.</p> : (
                <table className="w-full min-w-[980px] border-collapse">
                  <thead className="bg-[#F7F8FA]"><tr className="border-b border-[#E5E7EB]">
                    <th scope="col" className={`${TH} pl-[24px]`}>{groupBy === 'workspace' ? 'Workspace' : 'Department'}</th>
                    {['Created', 'Completed', 'On time', 'Median turnaround', 'Open now', 'Overdue now'].map((h) => <th key={h} scope="col" className={`${TH} text-center`}>{h}</th>)}
                  </tr></thead>
                  <tbody>{rows.map((r) => (
                    <tr key={r.key} className="border-b border-[#E5E7EB] last:border-b-0">
                      <td className={`${TD} pl-[24px]`}><p className="font-medium">{r.name}</p><p className="text-[14px] text-[var(--dash-text-secondary)]">{r.sub}</p></td>
                      <td className={`${TD} text-center tabular-nums`}>{r.created}</td><td className={`${TD} text-center tabular-nums`}>{r.completed}</td>
                      <td className={`${TD} text-center tabular-nums`}>{onTime(r)}</td><td className={`${TD} text-center tabular-nums`}>{days1(r.medianTurnaroundDays)}</td>
                      <td className={`${TD} text-center tabular-nums`}>{r.open}</td><td className={`${TD} text-center tabular-nums ${r.overdue ? 'font-semibold text-[#C51B28]' : ''}`}>{r.overdue}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
            <p className="border-t border-[#E5E7EB] px-[24px] py-[12px] text-[14px] leading-[20px] text-[var(--dash-text-secondary)]">{note}</p>
          </section>
        </>
      )}
    </ReportShell>
  );
}

// ── Controlled Documents ──────────────────────────────────────────────────────
interface DocRow { id: string; title: string; documentNumber: string | null; category: string; status: string; version: number | null; owner: string | null; workspace: string | null; expiryDate: string | null; reviewDate: string | null; updatedAt: string; expiryState: 'EXPIRED' | 'EXPIRING' | 'VALID' | null }
interface DocData { generatedAt: string; documents: DocRow[]; approvedInPeriod: Array<{ documentId: string; title: string | null; at: string; by: string | null }>; revisionsInPeriod: Array<{ documentId: string; title: string | null; version: number; at: string; by: string | null }> }
const DOC_STATUS: Record<string, { label: string; tone: 'green' | 'amber' | 'gray' | 'red' }> = { APPROVED: { label: 'Approved', tone: 'green' }, UNDER_REVIEW: { label: 'In review', tone: 'amber' }, DRAFT: { label: 'Draft', tone: 'gray' }, REJECTED: { label: 'Rejected', tone: 'red' }, ARCHIVED: { label: 'Archived', tone: 'gray' } };
const cat = (c: string) => c.charAt(0) + c.slice(1).toLowerCase().replace(/_/g, ' ');

export function ControlledDocumentsReport({ scope, setScope, options }: Props) {
  const meta = reportBySlug('controlled-documents')!;
  const load = useReportData<DocData>('/reports/documents', scope);
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const d = load.state === 'ready' ? load.data : null;
  const days = scopeDays(scope);
  const rows = useMemo(() => (d?.documents ?? []).filter((x) => (status === 'all' ? true : status === 'EXPIRED' ? x.expiryState === 'EXPIRED' : status === 'EXPIRING' ? x.expiryState === 'EXPIRING' : x.status === status))
    .filter((x) => !q.trim() || `${x.title} ${x.documentNumber ?? ''} ${x.owner ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [d, status, q]);
  const count = (k: string) => (d?.documents ?? []).filter((x) => (k === 'EXPIRED' ? x.expiryState === 'EXPIRED' : k === 'EXPIRING' ? x.expiryState === 'EXPIRING' : x.status === k)).length;
  const filters = [['all', 'All'], ['APPROVED', 'Approved'], ['UNDER_REVIEW', 'In review'], ['DRAFT', 'Draft'], ['EXPIRED', 'Expired'], ['EXPIRING', 'Expiring within 30 days']] as const;
  const buildExport = d ? (): ExportDoc => ({
    title: meta.title, fileBase: 'auditflow-controlled-documents-report', generatedAt: d.generatedAt, snapshotAt: d.generatedAt,
    scope: [...scopeRows(scope, options), { label: 'Status', value: filters.find((f) => f[0] === status)![1] }, ...(q.trim() ? [{ label: 'Search', value: q.trim() }] : [])],
    contents: 'Current register of official controlled documents matching the filters (supporting task files are not included), plus approvals and revisions recorded in the selected period.',
    summary: filters.slice(1).map(([k, l]) => ({ label: l, value: count(k) })),
    sections: [
      { title: 'Document register', kind: 'snapshot', columns: [{ key: 't', label: 'Document', width: 2.4 }, { key: 'n', label: 'ID', width: 1.1 }, { key: 'c', label: 'Category' }, { key: 'v', label: 'Version', align: 'right', width: 0.7 }, { key: 's', label: 'Status' }, { key: 'o', label: 'Owner', width: 1.2 }, { key: 'w', label: 'Workspace', width: 1.2 }, { key: 'e', label: 'Expiry date', type: 'date' }],
        rows: rows.map((x) => ({ t: x.title, n: x.documentNumber, c: cat(x.category), v: x.version ? `v${x.version}` : null, s: DOC_STATUS[x.status]?.label ?? x.status, o: x.owner, w: x.workspace ?? 'Organisation-wide', e: x.expiryDate })), empty: 'No controlled documents match.' },
      { title: 'Approved in period', kind: 'period', columns: [{ key: 't', label: 'Document', width: 3 }, { key: 'by', label: 'Approved by', width: 1.4 }, { key: 'at', label: 'Approved on', type: 'datetime', width: 1.3 }], rows: d.approvedInPeriod.map((x) => ({ t: x.title, by: x.by, at: x.at })), empty: 'No approvals were recorded in this period.' },
      { title: 'Revisions in period', kind: 'period', columns: [{ key: 't', label: 'Document', width: 3 }, { key: 'v', label: 'Version', align: 'right' }, { key: 'by', label: 'Uploaded by', width: 1.4 }, { key: 'at', label: 'Uploaded on', type: 'datetime', width: 1.3 }], rows: d.revisionsInPeriod.map((x) => ({ t: x.title, v: `v${x.version}`, by: x.by, at: x.at })), empty: 'No new revisions were uploaded in this period.' },
    ],
  }) : null;
  return (
    <ReportShell meta={meta} scope={scope} options={options} onScopeChange={setScope} buildExport={buildExport}>
      {!d ? <Failed load={load} /> : (
        <>
          <SectionHeading title="Current snapshot" right={`As of ${asOf(d.generatedAt)}`} />
          <section className={`${CARD} mb-[24px] overflow-hidden`} aria-label="Document register">
            <div className="flex flex-wrap items-center gap-[12px] px-[24px] py-[14px]">
              <div role="tablist" aria-label="Document status" className="flex min-w-0 flex-1 flex-wrap gap-[8px]">
                {filters.map(([k, l]) => (
                  <button key={k} type="button" role="tab" aria-selected={status === k} onClick={() => setStatus(k)}
                    className={`inline-flex h-[38px] items-center gap-[8px] rounded-[8px] border px-[12px] text-[15px] ${status === k ? 'border-[var(--dash-accent)] bg-[var(--dash-red-soft)] font-semibold text-[var(--dash-red-text)]' : 'border-[#DDE0E5] bg-white text-[var(--dash-text-label)] hover:border-[var(--border-strong)]'}`}>
                    {l}<span className="tabular-nums">{k === 'all' ? d.documents.length : count(k)}</span>
                  </button>
                ))}
              </div>
              <label className="flex h-[44px] w-full items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] px-[14px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] md:w-[300px]">
                <Search aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} />
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, ID or owner" aria-label="Search documents" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--dash-text-secondary)]" />
                {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X className="h-[15px] w-[15px] text-[var(--dash-icon)]" /></button>}
              </label>
            </div>
            <div className="relative overflow-x-auto border-t border-[#E5E7EB]">
              {d.documents.length === 0 ? <p className="px-[24px] py-[22px] text-[15px] text-[var(--dash-text-secondary)]">No controlled documents in this scope. Supporting task files are reported in the File Expiry report.</p>
                : rows.length === 0 ? <p className="px-[24px] py-[22px] text-[15px] text-[var(--dash-text-secondary)]">No documents match the current status and search.</p> : (
                <table className="w-full min-w-[1000px] border-collapse">
                  <thead className="bg-[#F7F8FA]"><tr className="border-b border-[#E5E7EB]">{['Document', 'Category', 'Version', 'Status', 'Owner', 'Workspace', 'Expiry date'].map((h, i) => <th key={h} scope="col" className={`${TH} ${i === 0 ? 'pl-[24px]' : ''}`}>{h}</th>)}</tr></thead>
                  <tbody>{rows.map((x) => (
                    <tr key={x.id} className="border-b border-[#E5E7EB] last:border-b-0">
                      <td className={`${TD} pl-[24px]`}><p className="font-semibold">{x.title}</p>{x.documentNumber && <p className="text-[14px] text-[var(--dash-text-secondary)]">{x.documentNumber}</p>}</td>
                      <td className={TD}>{cat(x.category)}</td><td className={`${TD} tabular-nums`}>{x.version ? `v${x.version}` : '—'}</td>
                      <td className={TD}><StatusDot label={DOC_STATUS[x.status]?.label ?? x.status} tone={DOC_STATUS[x.status]?.tone ?? 'gray'} /></td>
                      <td className={TD}>{x.owner ?? '—'}</td><td className={TD}>{x.workspace ?? <span className="text-[var(--dash-text-secondary)]">Organisation-wide</span>}</td>
                      <td className={`${TD} whitespace-nowrap`}><span className="tabular-nums">{fmtDate(x.expiryDate)}</span>{x.expiryState === 'EXPIRED' && <span className="block text-[14px] font-medium text-[#C51B28]">Expired</span>}{x.expiryState === 'EXPIRING' && <span className="block text-[14px] font-medium text-[#96610A]">Expiring soon</span>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
          </section>
          <section className={`${CARD} px-[24px] pb-[20px] pt-[18px]`} aria-labelledby="dp-h">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E5E7EB] pb-[14px]">
              <h2 id="dp-h" className="text-[clamp(18px,1.5vw,20px)] font-semibold">Period activity</h2>
              <span className="text-[15.5px] tabular-nums text-[var(--dash-text-label)]">{rangeLabel(days.fromYmd, days.toYmd)}</span>
            </div>
            {d.approvedInPeriod.length === 0 && d.revisionsInPeriod.length === 0 ? <p className="mt-[14px] text-[15.5px] text-[var(--dash-text-label)]">No document approvals or revisions were recorded in this period.</p> : (
              <ul className="mt-[12px] divide-y divide-[#E5E7EB]">
                {[...d.approvedInPeriod.map((x) => ({ k: `a${x.documentId}${x.at}`, at: x.at, text: `Approved: ${x.title ?? 'Document'}`, by: x.by })), ...d.revisionsInPeriod.map((x) => ({ k: `r${x.documentId}${x.version}`, at: x.at, text: `Revision v${x.version}: ${x.title ?? 'Document'}`, by: x.by }))]
                  .sort((a, b) => b.at.localeCompare(a.at)).map((x) => (
                    <li key={x.k} className="flex flex-wrap justify-between gap-2 py-[10px] text-[15.5px]"><span>{x.text}{x.by ? <span className="text-[var(--dash-text-secondary)]"> · {x.by}</span> : null}</span><span className="tabular-nums text-[var(--dash-text-label)]">{fmtDate(x.at)}</span></li>
                  ))}
              </ul>
            )}
          </section>
        </>
      )}
    </ReportShell>
  );
}

// ── Issues & Corrective Actions ───────────────────────────────────────────────
interface IssueRow { id: string; ncrNumber: string | null; title: string; status: string; severity: string; workspaceId: string | null; workspace: string | null; department: string | null; owner: string | null; dueDate: string | null; createdAt: string; verifiedAt: string | null; closedAt: string | null; overdue: boolean }
interface IssueData { generatedAt: string; current: { byStatus: Record<string, number>; open: number; overdue: number }; periodActivity: { raised: number; submitted: number; verified: number; closed: number; medianDaysToClose: number | null }; issues: IssueRow[] }
const ISSUE: Record<string, { label: string; tone: 'gray' | 'purple' | 'amber' | 'blue' | 'green' | 'red' }> = {
  OPEN: { label: 'Open', tone: 'gray' }, IN_PROGRESS: { label: 'In progress', tone: 'purple' }, WAITING_EVIDENCE: { label: 'Waiting for information', tone: 'amber' },
  SUBMITTED: { label: 'Submitted', tone: 'blue' }, VERIFIED: { label: 'Verified', tone: 'green' }, REJECTED: { label: 'Returned', tone: 'red' }, CLOSED: { label: 'Closed', tone: 'gray' }, OVERDUE: { label: 'Overdue', tone: 'red' },
};

export function CorrectiveActionsReport({ scope, setScope, options }: Props) {
  const meta = reportBySlug('corrective-actions')!;
  const load = useReportData<IssueData>('/reports/issues', scope);
  const [show, setShow] = useState<'open' | 'all'>('open');
  const d = load.state === 'ready' ? load.data : null;
  const days = scopeDays(scope);
  const OPEN = ['OPEN', 'IN_PROGRESS', 'WAITING_EVIDENCE', 'SUBMITTED', 'REJECTED', 'OVERDUE'];
  const rows = (d?.issues ?? []).filter((x) => show === 'all' || OPEN.includes(x.status));
  const buildExport = d ? (): ExportDoc => ({
    title: meta.title, fileBase: 'auditflow-corrective-actions-report', generatedAt: d.generatedAt, snapshotAt: d.generatedAt,
    scope: [...scopeRows(scope, options), { label: 'Issues shown', value: show === 'open' ? 'Not yet verified or closed' : 'All statuses' }],
    contents: 'Current issues and corrective actions (state at generation time) plus lifecycle events recorded in the selected period: raised (creation), submitted (status change event), verified and closed (recorded dates).',
    summary: [{ label: 'Open now', value: d.current.open }, { label: 'Overdue now', value: d.current.overdue }, { label: 'Raised in period', value: d.periodActivity.raised }, { label: 'Submitted in period', value: d.periodActivity.submitted }, { label: 'Verified in period', value: d.periodActivity.verified }, { label: 'Closed in period', value: d.periodActivity.closed }, { label: 'Median days to close', value: d.periodActivity.medianDaysToClose === null ? '—' : d.periodActivity.medianDaysToClose.toFixed(1) }],
    sections: [{ title: show === 'open' ? 'Outstanding issues' : 'All issues', kind: 'snapshot', columns: [{ key: 't', label: 'Issue', width: 2.4 }, { key: 'n', label: 'ID' }, { key: 'w', label: 'Workspace', width: 1.2 }, { key: 'o', label: 'Owner', width: 1.2 }, { key: 's', label: 'Status', width: 1.3 }, { key: 'due', label: 'Due date', type: 'date' }, { key: 'od', label: 'Overdue' }],
      rows: rows.map((x) => ({ t: x.title, n: x.ncrNumber, w: x.workspace ?? 'Organisation-wide', o: x.owner ?? 'Unassigned', s: ISSUE[x.status]?.label ?? x.status, due: x.dueDate, od: x.overdue ? 'Yes' : 'No' })), empty: 'No issues match.' }],
  }) : null;
  return (
    <ReportShell meta={meta} scope={scope} options={options} onScopeChange={setScope} buildExport={buildExport}>
      {!d ? <Failed load={load} /> : (
        <>
          <SectionHeading title="Current snapshot" right={`As of ${asOf(d.generatedAt)}`} />
          <section className={`${CARD} mb-[24px] overflow-hidden`} aria-label="Issues">
            <div className="flex flex-wrap items-center gap-x-[36px] gap-y-[12px] px-[24px] py-[18px]">
              <Stat label="Open (not yet verified or closed)" value={d.current.open} /><Stat label="Overdue" value={d.current.overdue} hint="Due before today (Kuwait) and not verified, returned or closed, or marked Overdue" />
              <div className="ml-auto flex rounded-[10px] border border-[#DDE0E5] bg-[#F3F4F6] p-[4px]" role="group" aria-label="Issues shown">
                {([['open', 'Outstanding'], ['all', 'All statuses']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} className={`h-[36px] rounded-[7px] px-[14px] text-[15px] ${show === k ? 'bg-white font-semibold shadow-[0_1px_2px_rgba(16,24,40,0.08)]' : 'text-[var(--dash-text-label)]'}`}>{l}</button>)}
              </div>
            </div>
            <div className="relative overflow-x-auto border-t border-[#E5E7EB]">
              {rows.length === 0 ? <p className="px-[24px] py-[22px] text-[15px] text-[var(--dash-text-secondary)]">{d.issues.length === 0 ? 'No issues have been raised in this scope.' : 'No outstanding issues — every issue is verified or closed.'}</p> : (
                <table className="w-full min-w-[960px] border-collapse">
                  <thead className="bg-[#F7F8FA]"><tr className="border-b border-[#E5E7EB]">{['Issue', 'Workspace', 'Owner', 'Status', 'Due date'].map((h, i) => <th key={h} scope="col" className={`${TH} ${i === 0 ? 'pl-[24px]' : ''}`}>{h}</th>)}</tr></thead>
                  <tbody>{rows.map((x) => (
                    <tr key={x.id} className="border-b border-[#E5E7EB] last:border-b-0">
                      <td className={`${TD} pl-[24px]`}><p className="font-semibold">{x.title}</p>{x.ncrNumber && <p className="text-[14px] text-[var(--dash-text-secondary)]">{x.ncrNumber}</p>}</td>
                      <td className={TD}>{x.workspace ?? <span className="text-[var(--dash-text-secondary)]">Organisation-wide</span>}</td>
                      <td className={TD}>{x.owner ?? <span className="text-[var(--dash-text-secondary)]">Unassigned</span>}</td>
                      <td className={TD}><StatusDot label={ISSUE[x.status]?.label ?? x.status} tone={ISSUE[x.status]?.tone ?? 'gray'} /></td>
                      <td className={`${TD} whitespace-nowrap`}><span className="tabular-nums">{fmtDate(x.dueDate)}</span>{x.overdue && <span className="block text-[14px] font-medium text-[#C51B28]">Overdue</span>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
          </section>
          <section className={`${CARD} px-[24px] pb-[20px] pt-[18px]`} aria-labelledby="ip-h">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E5E7EB] pb-[14px]">
              <h2 id="ip-h" className="text-[clamp(18px,1.5vw,20px)] font-semibold">Period activity</h2>
              <span className="text-[15.5px] tabular-nums text-[var(--dash-text-label)]">{rangeLabel(days.fromYmd, days.toYmd)}</span>
            </div>
            <div className="mt-[14px] flex flex-wrap gap-x-[40px] gap-y-[14px]">
              <Stat label="Raised" value={d.periodActivity.raised} /><Stat label="Submitted for verification" value={d.periodActivity.submitted} />
              <Stat label="Verified" value={d.periodActivity.verified} /><Stat label="Closed" value={d.periodActivity.closed} />
              <Stat label="Median days to close" value={d.periodActivity.medianDaysToClose === null ? '—' : d.periodActivity.medianDaysToClose.toFixed(1)} hint="From raised to closed, for issues closed in this period" />
            </div>
            <p className="mt-[14px] text-[14px] text-[var(--dash-text-secondary)]">Submitted counts recorded status-change events; verified and closed use the recorded verification and closure dates.</p>
          </section>
        </>
      )}
    </ReportShell>
  );
}
