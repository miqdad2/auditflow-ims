'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Search, X, ListChecks, FolderOpen, ExternalLink, Download, ArrowUp, ArrowDown, Info, History, ChevronDown, Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { FileTypeIcon } from '@/components/file-type-icon';
import { reportBySlug } from '../report-catalog';
import { CARD, ReportShell, ReportState, SectionHeading, StatusDot, TD, TH, deptLabel, wsLabel } from '../report-ui';
import { asOf, fmtDate, scopeDays, rangeLabel, type ReportScope, type ReportOptions } from '../report-scope';
import { useReportData } from '../use-report';
import type { ExportDoc } from '../report-export';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

type FileStatus = 'EXPIRED' | 'EXPIRING_SOON' | 'VALID' | 'MISSING_EXPIRY_DATE' | 'NO_EXPIRY';
interface Ref { task: { id: string; title: string; status: string; taskListId: string | null; taskListName: string | null } | null; workspace: { id: string; name: string; departmentId: string | null; department: string | null } | null; responsible: { id: string; name: string } | null }
interface FileRow extends Ref { id: string; name: string; originalFileName: string; mimeType: string; expiryDate: string | null; reminderDays: number | null; status: FileStatus; daysLeft: number | null; uploadedAt: string; uploadedBy: string | null }
interface Renewal extends Ref { id: string; name: string; previousName: string | null; previousExpiry: string | null; newExpiry: string | null; renewedBy: string | null; renewedAt: string }
interface ExpiryData { generatedAt: string; period: { from: string; to: string }; files: FileRow[]; renewals: Renewal[] }

const TABS: Array<{ key: Exclude<FileStatus, 'NO_EXPIRY'>; label: string }> = [
  { key: 'EXPIRED', label: 'Expired' }, { key: 'EXPIRING_SOON', label: 'Expiring soon' },
  { key: 'VALID', label: 'Valid' }, { key: 'MISSING_EXPIRY_DATE', label: 'Missing expiry date' },
];
const BADGE: Record<FileStatus, { label: string; tone: 'red' | 'amber' | 'green' | 'gray' }> = {
  EXPIRED: { label: 'Expired', tone: 'red' }, EXPIRING_SOON: { label: 'Expiring soon', tone: 'amber' }, VALID: { label: 'Valid', tone: 'green' },
  MISSING_EXPIRY_DATE: { label: 'Missing expiry date', tone: 'amber' }, NO_EXPIRY: { label: 'No expiry', tone: 'gray' },
};

export function FileExpiryReport({ scope, setScope, options }: { scope: ReportScope; setScope: (s: ReportScope) => void; options: ReportOptions | null }) {
  const meta = reportBySlug('file-expiry')!;
  const { token } = useAuth();
  const load = useReportData<ExpiryData>('/reports/file-expiry', scope);
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('EXPIRED');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'list' | 'workspace'>('list');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [dl, setDl] = useState<{ id: string; error?: string } | null>(null);
  const d = load.state === 'ready' ? load.data : null;
  const days = scopeDays(scope);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of d?.files ?? []) c[f.status] = (c[f.status] ?? 0) + 1;
    return c;
  }, [d]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (d?.files ?? [])
      .filter((f) => f.status === tab)
      .filter((f) => !q || f.name.toLowerCase().includes(q) || f.originalFileName.toLowerCase().includes(q) || (f.responsible?.name ?? '').toLowerCase().includes(q) || (f.task?.title ?? '').toLowerCase().includes(q))
      .sort((a, b) => {
        const x = a.expiryDate ? Date.parse(a.expiryDate) : Infinity, y = b.expiryDate ? Date.parse(b.expiryDate) : Infinity;
        if (x !== y) return dir === 'asc' ? x - y : y - x;
        return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      });
  }, [d, tab, search, dir]);
  const groups = useMemo(() => {
    const m = new Map<string, { id: string; name: string; rows: FileRow[] }>();
    for (const r of rows) { const k = r.workspace?.id ?? '—'; if (!m.has(k)) m.set(k, { id: k, name: r.workspace?.name ?? 'Workspace unavailable', rows: [] }); m.get(k)!.rows.push(r); }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);
  const unassigned = rows.filter((r) => !r.responsible).length;

  async function download(f: FileRow) {
    setDl({ id: f.id });
    try {
      const res = await fetch(`${API_URL}/attachments/${f.id}/download`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a'); a.href = url; a.download = f.originalFileName; a.click(); URL.revokeObjectURL(url);
      setDl(null);
    } catch { setDl({ id: f.id, error: `"${f.name}" could not be downloaded.` }); }
  }

  const tabLabel = TABS.find((t) => t.key === tab)!.label;
  const buildExport = d ? (): ExportDoc => ({
    title: meta.title, fileBase: 'auditflow-file-expiry-report', generatedAt: d.generatedAt, snapshotAt: d.generatedAt,
    scope: [{ label: 'Reporting period', value: rangeLabel(days.fromYmd, days.toYmd) }, { label: 'Department', value: deptLabel(scope, options) }, { label: 'Workspace', value: wsLabel(scope, options) }, { label: 'Expiry status', value: tabLabel }, ...(search.trim() ? [{ label: 'Search', value: search.trim() }] : [])],
    contents: `Current snapshot of supporting task files with status "${tabLabel}"${search.trim() ? ` matching "${search.trim()}"` : ''} — every matching file, one row per file — plus renewals recorded in the selected period. Controlled documents are covered by the Controlled Documents report.`,
    summary: TABS.map((t) => ({ label: t.label, value: counts[t.key] ?? 0 })),
    sections: [
      { title: `${tabLabel} files`, kind: 'snapshot', columns: [{ key: 'name', label: 'File name', width: 2.4 }, { key: 'task', label: 'Task', width: 1.6 }, { key: 'ws', label: 'Workspace', width: 1.2 }, { key: 'resp', label: 'Responsible', width: 1.2 }, { key: 'exp', label: 'Expiry date', type: 'date' }, { key: 'status', label: 'Status' }],
        rows: rows.map((r) => ({ name: r.name, task: r.task?.title ?? null, ws: r.workspace?.name ?? null, resp: r.responsible?.name ?? 'Unassigned', exp: r.expiryDate, status: BADGE[r.status].label })), empty: `No ${tabLabel.toLowerCase()} files in this scope.` },
      { title: 'Renewal history', kind: 'period', columns: [{ key: 'name', label: 'File', width: 2.2 }, { key: 'ws', label: 'Workspace', width: 1.2 }, { key: 'prev', label: 'Previous expiry', type: 'date' }, { key: 'next', label: 'New expiry', type: 'date' }, { key: 'by', label: 'Renewed by', width: 1.2 }, { key: 'at', label: 'Renewed on', type: 'date' }],
        rows: d.renewals.map((r) => ({ name: r.name, ws: r.workspace?.name ?? null, prev: r.previousExpiry, next: r.newExpiry, by: r.renewedBy, at: r.renewedAt })), empty: 'No file renewals were recorded in this period.' },
    ],
  }) : null;

  const row = (f: FileRow) => (
    <tr key={f.id} className="border-b border-[#E5E7EB] last:border-b-0">
      <td className={`${TD} pl-[24px]`}>
        <span className="flex min-w-0 items-center gap-[14px]">
          <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[10px] bg-[#F3F4F6]"><FileTypeIcon fileName={f.originalFileName} mimeType={f.mimeType} label="ext" width={22} /></span>
          <span className="min-w-0">
            <span className="block break-words font-semibold leading-[1.35]" title={f.originalFileName}>{f.name}</span>
            <span className="block truncate text-[14px] text-[var(--dash-text-secondary)]" title={f.task?.title}>Task file{f.task ? ` · ${f.task.title}` : ''}</span>
          </span>
        </span>
      </td>
      <td className={TD}>{f.workspace?.name ?? <span className="text-[var(--dash-text-secondary)]">—</span>}</td>
      <td className={TD}>{f.responsible?.name ?? <span className="text-[var(--dash-text-secondary)]">Unassigned</span>}</td>
      <td className={`${TD} whitespace-nowrap tabular-nums`}>{fmtDate(f.expiryDate)}</td>
      <td className={TD}><StatusDot label={BADGE[f.status].label} tone={BADGE[f.status].tone} /></td>
      <td className={`${TD} whitespace-nowrap pr-[24px]`}>
        <span className="flex items-center gap-[6px]">
          {f.task && f.workspace ? (
            <Link href={`/workspaces/${f.workspace.id}?task=${f.task.id}&fileId=${f.id}`} className="inline-flex h-[36px] items-center gap-[10px] rounded-[7px] px-[6px] font-medium hover:text-[var(--dash-accent)]" title="Open the task with this file highlighted">
              Open task<ExternalLink aria-hidden className="h-[17px] w-[17px]" strokeWidth={1.75} />
            </Link>
          ) : <span className="text-[var(--dash-text-secondary)]">—</span>}
          <span aria-hidden className="mx-[10px] h-[26px] w-px bg-[#E5E7EB]" />
          <button type="button" onClick={() => void download(f)} disabled={dl?.id === f.id && !dl.error} title="Download" aria-label={`Download ${f.name}`}
            className="inline-flex h-[36px] w-[36px] items-center justify-center rounded-[7px] text-[var(--dash-icon)] hover:bg-[var(--dash-gray-soft)] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
            {dl?.id === f.id && !dl.error ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Download className="h-[19px] w-[19px]" strokeWidth={1.75} />}
          </button>
        </span>
      </td>
    </tr>
  );

  return (
    <ReportShell meta={meta} scope={scope} options={options} onScopeChange={setScope} buildExport={buildExport}>
      {load.state === 'loading' ? <ReportState kind="loading" /> : load.state !== 'ready' || !d ? (
        <ReportState kind={load.state === 'forbidden' ? 'forbidden' : 'error'} body={load.state === 'error' ? load.error : undefined} onRetry={load.state === 'error' ? load.retry : undefined} />
      ) : (
        <>
          <SectionHeading title="Current snapshot" right={`As of ${asOf(d.generatedAt)}`} />
          <section className={`${CARD} mb-[24px] overflow-hidden`} aria-label="Task files by expiry status">
            <div className="flex flex-wrap items-center gap-x-[20px] gap-y-[12px] px-[24px] pt-[14px]">
              <div role="tablist" aria-label="Expiry status" className="flex min-w-0 flex-auto items-stretch gap-x-[34px] overflow-x-auto">
                {TABS.map((t) => {
                  const active = tab === t.key; const n = counts[t.key] ?? 0;
                  return (
                    <button key={t.key} type="button" role="tab" aria-selected={active} onClick={() => setTab(t.key)}
                      className={`relative flex h-[58px] shrink-0 items-center gap-[10px] whitespace-nowrap px-[3px] text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)] ${active ? 'font-semibold text-[var(--dash-accent)]' : 'font-medium text-[var(--dash-text-label)] hover:text-[var(--dash-text)]'}`}>
                      {t.label}
                      <span className="inline-flex h-[26px] min-w-[28px] items-center justify-center rounded-[7px] px-[7px] text-[14px] font-semibold tabular-nums" style={{ backgroundColor: active ? 'var(--dash-red-soft)' : 'var(--dash-gray-soft)', color: active ? 'var(--dash-red-text)' : 'var(--dash-text-label)' }}>{n}</span>
                      {active && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--dash-accent)]" />}
                    </button>
                  );
                })}
              </div>
              <label className="mb-[10px] flex h-[46px] w-full min-w-0 items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] bg-white px-[14px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] md:w-[320px] 2xl:w-[400px]">
                <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search files or owners" aria-label="Search files or owners" className="min-w-0 flex-1 bg-transparent text-[15.5px] outline-none placeholder:text-[var(--dash-text-secondary)]" />
                {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="text-[var(--dash-icon)]"><X className="h-[16px] w-[16px]" /></button>}
              </label>
              <div role="group" aria-label="View" className="mb-[10px] flex h-[46px] items-center rounded-[10px] border border-[#DDE0E5] bg-[#F3F4F6] p-[4px]">
                {([['list', 'File list', ListChecks], ['workspace', 'By workspace', FolderOpen]] as const).map(([k, label, Icon]) => (
                  <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
                    className={`inline-flex h-full items-center gap-[10px] whitespace-nowrap rounded-[7px] px-[16px] text-[15.5px] ${view === k ? 'bg-white font-semibold shadow-[0_1px_2px_rgba(16,24,40,0.08)]' : 'text-[var(--dash-text-label)] hover:text-[var(--dash-text)]'}`}>
                    <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.75} />{label}
                  </button>
                ))}
              </div>
            </div>
            {dl?.error && <p role="alert" className="px-[24px] pb-[6px] text-[14px] text-[var(--dash-red-text)]">{dl.error}</p>}
            <div className="relative overflow-x-auto border-t border-[#E5E7EB]">
              {rows.length === 0 ? (
                <p className="px-[24px] py-[24px] text-[15.5px] text-[var(--dash-text-secondary)]">
                  {search.trim() ? `No ${tabLabel.toLowerCase()} file matches “${search.trim()}”.` : tab === 'EXPIRED' ? 'No expired files in this scope.' : tab === 'EXPIRING_SOON' ? 'No files are within their reminder period.' : tab === 'VALID' ? 'No valid files with an expiry date in this scope.' : 'Every tracked file in this scope has an expiry date.'}
                </p>
              ) : (
                <table className="w-full min-w-[980px] border-collapse">
                  <thead className="bg-[#F7F8FA]"><tr className="border-b border-[#E5E7EB]">
                    <th scope="col" className={`${TH} pl-[24px]`}>File name</th><th scope="col" className={TH}>Workspace</th><th scope="col" className={TH}>Responsible</th>
                    <th scope="col" className={TH} aria-sort={dir === 'asc' ? 'ascending' : 'descending'}>
                      <button type="button" onClick={() => setDir((x) => (x === 'asc' ? 'desc' : 'asc'))} className="inline-flex items-center gap-[10px] hover:text-[var(--dash-text)]" title={dir === 'asc' ? 'Earliest first — click for latest first' : 'Latest first — click for earliest first'}>
                        Expiry date{dir === 'asc' ? <ArrowUp className="h-[16px] w-[16px]" /> : <ArrowDown className="h-[16px] w-[16px]" />}
                      </button>
                    </th>
                    <th scope="col" className={TH}>Status</th><th scope="col" className={`${TH} pr-[24px]`}>Actions</th>
                  </tr></thead>
                  {view === 'list' ? <tbody>{rows.map(row)}</tbody> : groups.map((g) => {
                    const open = !closed.has(g.id);
                    return (
                      <tbody key={g.id} className="border-b border-[#E5E7EB] last:border-b-0">
                        <tr className="bg-[#FAFBFC]"><td colSpan={6} className="p-0">
                          <button type="button" aria-expanded={open} onClick={() => setClosed((p) => { const n = new Set(p); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}
                            className="flex h-[48px] w-full items-center gap-[12px] px-[24px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--dash-accent)]">
                            <ChevronDown aria-hidden className={`h-[17px] w-[17px] text-[var(--dash-icon)] transition-transform ${open ? '' : '-rotate-90'}`} />
                            <FolderOpen aria-hidden className="h-[18px] w-[18px] text-[var(--dash-icon)]" strokeWidth={1.75} />
                            <span className="flex-1 text-[15.5px] font-semibold">{g.name}</span>
                            <span className="text-[14.5px] text-[var(--dash-text-secondary)]">{g.rows.length} {g.rows.length === 1 ? 'file' : 'files'}</span>
                          </button>
                        </td></tr>
                        {open && g.rows.map(row)}
                      </tbody>
                    );
                  })}
                </table>
              )}
            </div>
            {(unassigned > 0 || (counts.NO_EXPIRY ?? 0) > 0) && (
              <div className="space-y-[6px] border-t border-[#E5E7EB] px-[24px] py-[16px] text-[15px] text-[var(--dash-text-label)]">
                {unassigned > 0 && <p className="flex items-start gap-[12px]"><Info aria-hidden className="mt-[2px] h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />{unassigned === 1 ? 'One file has' : `${unassigned} files have`} no responsible person because {unassigned === 1 ? 'its task is' : 'their tasks are'} unassigned. Assign the task to confirm who will renew {unassigned === 1 ? 'it' : 'them'}.</p>}
                {(counts.NO_EXPIRY ?? 0) > 0 && <p className="flex items-start gap-[12px]"><Info aria-hidden className="mt-[2px] h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />{counts.NO_EXPIRY === 1 ? 'One file was' : `${counts.NO_EXPIRY} files were`} uploaded with validity “No Expiry” and {counts.NO_EXPIRY === 1 ? 'is' : 'are'} not counted as missing an expiry date.</p>}
              </div>
            )}
          </section>

          <section className={`${CARD} overflow-hidden`} aria-labelledby="rh-h">
            <div className="flex flex-wrap items-center gap-[18px] px-[24px] py-[20px]">
              <History aria-hidden className="h-[24px] w-[24px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
              <div className="min-w-0 flex-1">
                <h2 id="rh-h" className="text-[clamp(18px,1.5vw,20px)] font-semibold">Renewal history</h2>
                {d.renewals.length === 0 && <p className="mt-[2px] text-[15.5px] text-[var(--dash-text-label)]">No file renewals were recorded in this period.</p>}
              </div>
              <span className="text-[15.5px] tabular-nums text-[var(--dash-text-label)]">{rangeLabel(days.fromYmd, days.toYmd)}</span>
            </div>
            {d.renewals.length > 0 && (
              <div className="relative overflow-x-auto border-t border-[#E5E7EB]">
                <table className="w-full min-w-[860px] border-collapse">
                  <thead className="bg-[#F7F8FA]"><tr className="border-b border-[#E5E7EB]">
                    {['File', 'Workspace', 'Previous expiry', 'New expiry', 'Renewed by', 'Renewed on'].map((h, i) => <th key={h} scope="col" className={`${TH} ${i === 0 ? 'pl-[24px]' : ''}`}>{h}</th>)}
                  </tr></thead>
                  <tbody>{d.renewals.map((r) => (
                    <tr key={r.id} className="border-b border-[#E5E7EB] last:border-b-0">
                      <td className={`${TD} pl-[24px] font-semibold`}>{r.name}</td><td className={TD}>{r.workspace?.name ?? '—'}</td>
                      <td className={`${TD} tabular-nums`}>{fmtDate(r.previousExpiry)}</td><td className={`${TD} tabular-nums`}>{fmtDate(r.newExpiry)}</td>
                      <td className={TD}>{r.renewedBy ?? '—'}</td><td className={`${TD} tabular-nums`}>{fmtDate(r.renewedAt)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </ReportShell>
  );
}
