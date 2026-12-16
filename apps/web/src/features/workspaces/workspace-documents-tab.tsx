'use client';

/**
 * Workspace Documents tab (Unit 71 redesign).
 *
 * Controlled documents only — GET /documents?workspaceId=… (the existing, role-scoped
 * list). Task attachments are a different dataset and are never counted here.
 * Upload / bulk upload / download reuse the existing modals and authorised endpoints.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowDown, ArrowRight, ArrowUp, ClipboardCopy, Download, ExternalLink, FileText, Files,
  Lock, Paperclip, RefreshCw, Search, SlidersHorizontal, TriangleAlert, Upload, X,
} from 'lucide-react';
import { apiGet, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useToast } from '@/lib/toast-provider';
import { UploadDocumentModal } from '@/features/documents/upload-document-modal';
import { BulkUploadModal } from '@/features/documents/bulk-upload-modal';
import type { DocumentSummary, DocumentListResponse } from '@/features/documents/types';
import { DOCUMENT_CATEGORIES, DOCUMENT_STATUSES } from '@/features/documents/types';
import { ActionMenu, SelectButton, type MenuAction } from './workspace-listing';
import { Avatar } from './workspace-tasks-ui';
import { DocumentsEmptyIllustration } from './documents-empty-illustration';
import { FileTypeIcon } from '@/components/file-type-icon';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const PAGE_SIZE = 50;
const DAY = 24 * 60 * 60 * 1000;

interface Props {
  workspaceId: string;
  workspaceName: string;
  refreshKey?: number;
  canCollaborate?: boolean;
  onGoToTasks?: () => void;
  /** Initial status filter (dashboard Requires Attention deep link, e.g. UNDER_REVIEW). */
  initialStatus?: string;
}

interface Department { id: string; name: string; code: string; }

// ── Presentation helpers ─────────────────────────────────────────────────────

const STATUS_UI: Record<string, { label: string; bg: string; fg: string; dot: string }> = {
  APPROVED:     { label: 'Approved',  bg: 'var(--dash-green-soft)', fg: 'var(--dash-green-text)', dot: 'var(--live-dot)' },
  UNDER_REVIEW: { label: 'In review', bg: 'var(--dash-amber-soft)', fg: 'var(--dash-amber-text)', dot: 'var(--dash-amber-dot)' },
  DRAFT:        { label: 'Draft',     bg: 'var(--dash-gray-soft)',  fg: 'var(--dash-gray-text)',  dot: 'var(--dash-gray-dot)' },
  REJECTED:     { label: 'Rejected',  bg: 'var(--dash-red-soft)',   fg: 'var(--dash-red-text)',   dot: 'var(--dash-red-dot)' },
  ARCHIVED:     { label: 'Archived',  bg: 'var(--dash-gray-soft)',  fg: 'var(--dash-gray-text)',  dot: 'var(--dash-gray-dot)' },
};

function StatusPill({ status }: { status: string }) {
  const s = STATUS_UI[status] ?? { label: status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' '), bg: 'var(--dash-gray-soft)', fg: 'var(--dash-gray-text)', dot: 'var(--dash-gray-dot)' };
  return (
    <span className="inline-flex h-[30px] items-center gap-[7px] whitespace-nowrap rounded-full px-[12px] text-[14px] font-medium" style={{ backgroundColor: s.bg, color: s.fg }}>
      <span aria-hidden className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: s.dot }} />{s.label}
    </span>
  );
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: '2-digit', month: 'short', year: 'numeric' });
const fmt = (iso?: string | null) => (iso ? dateFmt.format(new Date(iso)) : '—');

/**
 * Existing compliance rule (dashboard + reports): an APPROVED document is expired
 * when its expiry date has passed and expiring when it falls within 30 days. The
 * stored workflow status is never changed by this.
 */
function expiryState(doc: DocumentSummary, now: number): 'expired' | 'expiring' | 'none' {
  if (doc.status !== 'APPROVED' || !doc.expiryDate) return 'none';
  const t = new Date(doc.expiryDate).getTime();
  if (t < now) return 'expired';
  if (t <= now + 30 * DAY) return 'expiring';
  return 'none';
}

const RED_BTN = 'inline-flex h-[44px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] bg-[var(--dash-accent)] px-[20px] text-[15.5px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2';
const WHITE_BTN = 'inline-flex h-[44px] shrink-0 items-center justify-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[20px] text-[15.5px] font-medium text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]';
const ICON_BTN = 'inline-flex h-[36px] w-[36px] items-center justify-center rounded-[8px] text-[var(--dash-icon)] transition-colors hover:bg-[var(--dash-gray-soft)] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]';
// Download + menu share one cell pinned to the card's right edge when the table scrolls sideways.
const PIN_HEAD = 'sticky right-0 z-[2] min-w-[108px] bg-[var(--dash-table-head)] pl-[12px] shadow-[inset_1px_0_0_var(--dash-row-border),-10px_0_12px_-10px_rgba(16,24,40,0.22)]';
const PIN_CELL = 'sticky right-0 z-[2] min-w-[108px] bg-white pl-[12px] shadow-[inset_1px_0_0_var(--dash-row-border),-10px_0_12px_-10px_rgba(16,24,40,0.22)] group-hover:bg-[var(--dash-table-head)]';
const TH = 'h-[44px] whitespace-nowrap px-[12px] text-left text-[14px] font-medium text-[var(--dash-text-label)]';

// ── Component ────────────────────────────────────────────────────────────────

export function WorkspaceDocumentsTab({ workspaceId, workspaceName, refreshKey, onGoToTasks, initialStatus }: Props) {
  const { token, user } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [total, setTotal]         = useState(0);
  const [page, setPage]           = useState(1);
  const [pages, setPages]         = useState(1);
  const [loading, setLoading]     = useState(true);
  const [loadError, setLoadError] = useState<'none' | 'forbidden' | 'failed'>('none');
  /** Workspace document count without any search/filter (decides "empty workspace"). */
  const [unfilteredTotal, setUnfilteredTotal] = useState<number | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch]           = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatus ?? '');   // stored status, or 'EXPIRED' (computed)
  const [typeFilter, setTypeFilter]     = useState('');
  const [sortDir, setSortDir]           = useState<'desc' | 'asc'>('desc');
  const [showUpload, setShowUpload]     = useState(false);
  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [droppedFile, setDroppedFile]   = useState<File | null>(null);
  const [dragOver, setDragOver]         = useState(false);
  const [dropNote, setDropNote]         = useState('');
  const [now] = useState(() => Date.now());
  const requestSeq = useRef(0);

  // Controlled-document upload requires documents.create specifically (unchanged).
  const canCreate   = user?.permissions?.includes('documents.create') ?? false;
  const canDownload = user?.permissions?.includes('documents.download') ?? false;

  // Debounce typed search so every keystroke does not hit the API.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const filtersActive = !!(search || statusFilter || typeFilter);

  const loadDocuments = useCallback(async (p = 1) => {
    if (!token) return;
    const seq = ++requestSeq.current;
    setLoading(true);
    try {
      // "Expired" is a computed condition on APPROVED documents, not a stored status:
      // ask the server for APPROVED (largest page) and narrow by expiry date below.
      const expiredMode = statusFilter === 'EXPIRED';
      const params = new URLSearchParams({ page: String(expiredMode ? 1 : p), limit: String(expiredMode ? 100 : PAGE_SIZE), workspaceId });
      if (search) params.set('search', search);
      if (statusFilter) params.set('status', expiredMode ? 'APPROVED' : statusFilter);
      if (typeFilter) params.set('category', typeFilter);
      const res = await apiGet<DocumentListResponse>(`/documents?${params}`, token);
      if (seq !== requestSeq.current) return; // a newer request superseded this one
      const items = expiredMode ? res.items.filter((d) => expiryState(d, Date.now()) === 'expired') : res.items;
      setDocuments(items);
      setTotal(expiredMode ? items.length : res.total);
      setPage(expiredMode ? 1 : res.page);
      setPages(expiredMode ? 1 : res.pages);
      setLoadError('none');
      if (!search && !statusFilter && !typeFilter) setUnfilteredTotal(res.total);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setLoadError(err instanceof ApiError && err.statusCode === 403 ? 'forbidden' : 'failed');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [token, workspaceId, search, statusFilter, typeFilter]);

  useEffect(() => {
    if (!token) return;
    apiGet<Department[]>('/departments', token).then(setDepartments).catch(() => {});
  }, [token]);

  useEffect(() => { void loadDocuments(1); }, [loadDocuments]);
  useEffect(() => { if (refreshKey !== undefined && refreshKey > 0) void loadDocuments(page); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Latest-updated first by default; the header toggles direction (applies to the loaded page).
  const rows = useMemo(() => [...documents].sort((a, b) => {
    const d = new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    return sortDir === 'desc' ? d : -d;
  }), [documents, sortDir]);

  function clearFilters() { setSearchInput(''); setSearch(''); setStatusFilter(''); setTypeFilter(''); }

  function downloadDocument(doc: DocumentSummary) {
    if (!token) return;
    const name = doc.versions[0]?.originalFileName ?? doc.title;
    fetch(`${API_URL}/documents/${doc.id}/download`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => { if (!res.ok) throw new Error(String(res.status)); return res.blob(); })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name; a.click();
        URL.revokeObjectURL(url);
      })
      .catch(() => showToast('The document could not be downloaded.'));
  }

  function menuFor(doc: DocumentSummary): MenuAction[] {
    const items: MenuAction[] = [
      { key: 'open', label: 'Open document', icon: ExternalLink, onSelect: () => router.push(`/documents/${doc.id}`) },
    ];
    if (canDownload && doc.versions[0]) items.push({ key: 'dl', label: 'Download latest version', icon: Download, onSelect: () => downloadDocument(doc) });
    items.push({ key: 'copy', label: 'Copy link', icon: ClipboardCopy, onSelect: () => { void navigator.clipboard.writeText(`${window.location.origin}/documents/${doc.id}`); showToast('Link copied'); } });
    return items;
  }

  // Drag-and-drop only feeds the existing upload form (metadata + server validation still apply).
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (!canCreate) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;
    setDropNote(files.length > 1 ? 'Only the first file was added. Use Bulk upload for several files.' : '');
    setDroppedFile(files[0]);
    setShowUpload(true);
  }

  const genuinelyEmpty = !loading && loadError === 'none' && unfilteredTotal === 0 && !filtersActive;
  const statusOptions = [
    { value: '', label: 'All statuses' },
    ...DOCUMENT_STATUSES.map((s) => ({ value: s.value, label: STATUS_UI[s.value]?.label ?? s.label, group: 'Workflow status' })),
    { value: 'EXPIRED', label: 'Expired (approved, past expiry date)', group: 'Expiry' },
  ];
  const typeOptions = [{ value: '', label: 'All types' }, ...DOCUMENT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))];
  const categoryLabel = (v: string) => DOCUMENT_CATEGORIES.find((c) => c.value === v)?.label ?? v;

  const refreshAndAll = (
    <div className="flex items-center gap-[14px]">
      <button type="button" onClick={() => void loadDocuments(page)} className={ICON_BTN} title="Refresh" aria-label="Refresh documents">
        <RefreshCw className={`h-[19px] w-[19px] ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
      </button>
      <span aria-hidden className="h-[28px] w-px bg-[var(--dash-border)]" />
      <Link href={`/documents?workspaceId=${workspaceId}`}
        className="inline-flex h-[40px] items-center gap-[10px] rounded-[9px] px-[6px] text-[15.5px] font-medium text-[var(--dash-text)] hover:text-[var(--dash-accent)]">
        <ExternalLink className="h-[18px] w-[18px]" strokeWidth={1.75} />All documents
      </Link>
    </div>
  );

  const supportingFooter = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-[14px]">
        <span aria-hidden className="flex h-[34px] w-[34px] items-center justify-center rounded-[9px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
          <Paperclip className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </span>
        <p className="text-[15px] text-[var(--dash-text-secondary)]">
          <span className="mr-[14px] font-semibold text-[var(--dash-text)]">Supporting files</span>Attach these to the relevant task.
        </p>
      </div>
      {onGoToTasks && (
        <button type="button" onClick={onGoToTasks} className="inline-flex items-center gap-[8px] text-[15px] font-medium text-[var(--dash-text)] hover:text-[var(--dash-accent)]">
          Go to tasks<ArrowRight className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </button>
      )}
    </div>
  );

  return (
    <div className="font-brand flex w-full flex-col bg-[var(--dash-bg)] px-4 pb-8 pt-[24px] text-[var(--dash-text)] sm:px-6 lg:px-8">
      {/* Heading */}
      <div className="mb-[22px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-[26px] font-bold tracking-[-0.02em]">Workspace documents</h2>
          <p className="mt-[4px] text-[15.5px] text-[var(--dash-text-secondary)]">Controlled documents and official records for {workspaceName}</p>
        </div>
        {genuinelyEmpty || loadError !== 'none' ? (
          refreshAndAll
        ) : canCreate ? (
          <div className="flex flex-wrap items-center gap-[12px]">
            <button type="button" onClick={() => setShowBulkUpload(true)} className={WHITE_BTN}><Files className="h-[18px] w-[18px]" strokeWidth={1.75} />Bulk upload</button>
            <button type="button" onClick={() => { setDroppedFile(null); setShowUpload(true); }} className={RED_BTN}><Upload className="h-[18px] w-[18px]" strokeWidth={2} />Upload document</button>
          </div>
        ) : null}
      </div>

      {loadError === 'forbidden' ? (
        <StateCard icon={Lock} title="You do not have access to controlled documents" body="Your account does not include permission to view documents in this workspace. Contact your administrator if you need access." />
      ) : loadError === 'failed' && documents.length === 0 ? (
        <StateCard icon={TriangleAlert} title="Documents could not be loaded" body="The document register is temporarily unavailable. Check your connection and try again.">
          <button type="button" onClick={() => void loadDocuments(page)} className={WHITE_BTN}><RefreshCw className="h-[17px] w-[17px]" />Retry</button>
        </StateCard>
      ) : genuinelyEmpty ? (
        /* ── Empty workspace ─────────────────────────────────────────────── */
        <div className="rounded-[16px] border border-[var(--dash-border)] bg-white p-[22px]">
          <div
            onDragOver={canCreate ? (e) => { e.preventDefault(); setDragOver(true); } : undefined}
            onDragLeave={canCreate ? () => setDragOver(false) : undefined}
            onDrop={canCreate ? onDrop : undefined}
            className="flex min-h-[420px] flex-col items-center justify-center rounded-[14px] border-2 border-dashed px-6 py-12 text-center transition-colors"
            style={{ borderColor: dragOver ? 'var(--dash-accent)' : '#CBD0D7', backgroundColor: dragOver ? 'var(--dash-red-soft)' : '#F8F9FA' }}>
            <DocumentsEmptyIllustration className="h-auto w-[min(360px,78vw)]" />
            {canCreate ? (
              <>
                <h3 className="mt-[18px] text-[26px] font-bold tracking-[-0.02em]">Add your first document</h3>
                <p className="mt-[8px] text-[15.5px] text-[var(--dash-text-secondary)]">Drag and drop a document here, or choose a file from your device.</p>
                <div className="mt-[26px] flex flex-wrap items-center justify-center gap-[12px]">
                  <button type="button" onClick={() => setShowBulkUpload(true)} className={WHITE_BTN}><Files className="h-[18px] w-[18px]" strokeWidth={1.75} />Bulk upload</button>
                  <button type="button" onClick={() => { setDroppedFile(null); setShowUpload(true); }} className={RED_BTN}><Upload className="h-[18px] w-[18px]" strokeWidth={2} />Upload document</button>
                </div>
              </>
            ) : (
              <>
                <h3 className="mt-[18px] text-[24px] font-bold tracking-[-0.02em]">No controlled documents yet</h3>
                <p className="mt-[8px] text-[15.5px] text-[var(--dash-text-secondary)]">No controlled documents have been uploaded to this workspace.</p>
              </>
            )}
          </div>
          <div className="px-[2px] pt-[22px]">{supportingFooter}</div>
        </div>
      ) : (
        /* ── Register ────────────────────────────────────────────────────── */
        <div className="overflow-hidden rounded-[16px] border border-[var(--dash-border)] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 px-[22px] py-[18px]">
            <div className="flex min-w-0 flex-wrap items-center gap-[12px]">
              <label className="flex h-[42px] w-full min-w-0 items-center gap-[10px] rounded-[9px] border border-[var(--dash-border)] bg-white px-[13px] focus-within:ring-2 focus-within:ring-[var(--dash-accent)] sm:w-[340px] 2xl:w-[380px]">
                <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
                <input type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search by document name or ID" aria-label="Search by document name or ID"
                  className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--dash-text-secondary)]" />
                {searchInput && (
                  <button type="button" onClick={() => { setSearchInput(''); setSearch(''); }} aria-label="Clear search" className="text-[var(--dash-icon)]"><X className="h-[15px] w-[15px]" /></button>
                )}
              </label>
              <SelectButton icon={SlidersHorizontal} ariaLabel="Filter by status" value={statusFilter} options={statusOptions} onChange={setStatusFilter} />
              <SelectButton icon={FileText} ariaLabel="Filter by type" value={typeFilter} options={typeOptions} onChange={setTypeFilter} />
            </div>
            {refreshAndAll}
          </div>

          <div className="relative overflow-x-auto">
            {loading && documents.length === 0 ? (
              <div aria-busy="true" aria-label="Loading documents">
                <div className="h-[44px] border-y border-[var(--dash-row-border)] bg-[var(--dash-table-head)]" />
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="mx-[22px] flex h-[70px] items-center gap-[16px] border-t border-[var(--dash-row-border)] first:border-t-0">
                    <span className="h-[40px] w-[32px] animate-pulse rounded-[6px] bg-[var(--dash-gray-soft)]" />
                    <span className="h-[12px] w-[30%] animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" />
                    <span className="h-[12px] w-[12%] animate-pulse rounded-[5px] bg-[var(--dash-gray-soft)]" />
                  </div>
                ))}
              </div>
            ) : rows.length === 0 ? (
              <StateCard flat icon={Search} title="No matching documents" body="No controlled document matches the current search and filters.">
                <button type="button" onClick={clearFilters} className={WHITE_BTN}><X className="h-[16px] w-[16px]" />Clear search and filters</button>
              </StateCard>
            ) : (
              <table className="w-full min-w-[980px] border-collapse">
                <thead className="bg-[var(--dash-table-head)]">
                  <tr className="border-y border-[var(--dash-row-border)]">
                    <th scope="col" className={`${TH} pl-[34px]`}>Document</th>
                    <th scope="col" className={TH}>Type</th>
                    <th scope="col" className={TH}>Version</th>
                    <th scope="col" className={TH}>Status</th>
                    <th scope="col" className={TH}>Owner</th>
                    <th scope="col" className={TH}>Expiry date</th>
                    <th scope="col" className={TH} aria-sort={sortDir === 'desc' ? 'descending' : 'ascending'}>
                      <button type="button" onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                        title={sortDir === 'desc' ? 'Newest first — click for oldest first' : 'Oldest first — click for newest first'}
                        className="inline-flex items-center gap-[6px] hover:text-[var(--dash-text)]">
                        Updated{sortDir === 'desc' ? <ArrowDown className="h-[15px] w-[15px]" /> : <ArrowUp className="h-[15px] w-[15px]" />}
                      </button>
                    </th>
                    <th scope="col" className={`w-[104px] pr-[18px] ${PIN_HEAD}`}><span className="sr-only">Download and actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((doc) => {
                    const lv = doc.versions[0];
                    const ex = expiryState(doc, now);
                    return (
                      <tr key={doc.id} onClick={() => router.push(`/documents/${doc.id}`)}
                        className="group cursor-pointer border-t border-[var(--dash-row-border)] transition-colors first:border-t-0 hover:bg-[var(--dash-table-head)]">
                        <td className="min-w-[270px] py-[14px] pl-[34px] pr-[12px]">
                          <div className="flex min-w-0 items-center gap-[16px]">
                            <FileTypeIcon fileName={lv?.originalFileName} mimeType={lv?.mimeType} />
                            <div className="min-w-0">
                              <Link href={`/documents/${doc.id}`} onClick={(e) => e.stopPropagation()}
                                className="line-clamp-1 text-[16px] font-medium text-[var(--dash-text)] hover:underline" title={doc.title}>{doc.title}</Link>
                              {doc.documentNumber && <p className="mt-[2px] whitespace-nowrap text-[14px] tracking-[0.04em] text-[var(--dash-text-secondary)]">{doc.documentNumber}</p>}
                            </div>
                          </div>
                        </td>
                        <td className="px-[12px] text-[15px]">{categoryLabel(doc.category)}</td>
                        <td className="px-[12px] text-[15px] tabular-nums">{lv ? `v${lv.versionNumber}` : '—'}</td>
                        <td className="px-[12px]"><StatusPill status={doc.status} /></td>
                        <td className="px-[12px]">
                          <span className="flex items-center gap-[10px] text-[15px]"><Avatar name={doc.owner.fullName} size={28} /><span className="max-w-[140px] truncate">{doc.owner.fullName}</span></span>
                        </td>
                        <td className="px-[12px] text-[15px]">
                          {doc.expiryDate ? (
                            <span title={ex === 'expired' ? 'Expired — approved document past its expiry date' : ex === 'expiring' ? 'Expires within 30 days' : undefined}
                              className="flex flex-col leading-[19px]"
                              style={{ color: ex === 'expired' ? 'var(--dash-red-text)' : ex === 'expiring' ? 'var(--dash-amber-text)' : undefined }}>
                              <span className="whitespace-nowrap">{fmt(doc.expiryDate)}</span>
                              {ex !== 'none' && <span className="text-[12.5px] font-medium">{ex === 'expired' ? 'Expired' : 'Expiring soon'}</span>}
                            </span>
                          ) : <span className="text-[var(--dash-text-secondary)]">—</span>}
                        </td>
                        <td className="whitespace-nowrap px-[12px] text-[15px] text-[var(--dash-text-label)]">{fmt(doc.updatedAt)}</td>
                        <td className={`w-[104px] pr-[18px] ${PIN_CELL}`} onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-[6px]">
                            {canDownload && lv && (
                              <button type="button" onClick={() => downloadDocument(doc)} className={ICON_BTN} title="Download" aria-label={`Download ${doc.title}`}>
                                <Download className="h-[18px] w-[18px]" strokeWidth={1.75} />
                              </button>
                            )}
                            <ActionMenu name={doc.title} actions={menuFor(doc)} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--dash-row-border)] px-[34px] py-[16px]">
            <div className="flex flex-wrap items-center gap-[14px] text-[15px] text-[var(--dash-text-label)]">
              <span aria-live="polite">
                {loading && documents.length === 0 ? 'Loading…'
                  : filtersActive && unfilteredTotal !== null ? `${total} of ${unfilteredTotal} document${unfilteredTotal === 1 ? '' : 's'} match`
                  : `${total} document${total === 1 ? '' : 's'}`}
              </span>
              {filtersActive && <button type="button" onClick={clearFilters} className="font-medium text-[var(--dash-red-text)] hover:underline">Clear filters</button>}
              {pages > 1 && (
                <span className="flex items-center gap-[8px]">
                  <span className="text-[var(--dash-text-secondary)]">Page {page} of {pages}</span>
                  <button type="button" onClick={() => void loadDocuments(page - 1)} disabled={page <= 1} className="rounded-[7px] border border-[var(--dash-border)] px-[10px] py-[3px] text-[13.5px] disabled:opacity-40">Previous</button>
                  <button type="button" onClick={() => void loadDocuments(page + 1)} disabled={page >= pages} className="rounded-[7px] border border-[var(--dash-border)] px-[10px] py-[3px] text-[13.5px] disabled:opacity-40">Next</button>
                </span>
              )}
            </div>
            {onGoToTasks && (
              <div className="flex items-center gap-[14px] text-[15px]">
                <span className="inline-flex items-center gap-[8px] text-[var(--dash-text-secondary)]">
                  <Paperclip className="h-[17px] w-[17px]" strokeWidth={1.75} />Attach supporting files to tasks.
                </span>
                <button type="button" onClick={onGoToTasks} className="inline-flex items-center gap-[8px] font-medium text-[var(--dash-text)] hover:text-[var(--dash-accent)]">
                  Go to tasks<ArrowRight className="h-[17px] w-[17px]" strokeWidth={1.75} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {loading && documents.length > 0 && (
        <span className="sr-only" aria-live="polite">Refreshing documents</span>
      )}

      {showUpload && (
        <>
          {dropNote && (
            <div role="status" className="fixed left-1/2 top-[18px] z-[60] -translate-x-1/2 rounded-[9px] bg-[var(--nav-bg)] px-[14px] py-[8px] text-[13.5px] text-white">{dropNote}</div>
          )}
          <UploadDocumentModal
            departments={departments}
            workspaces={[{ id: workspaceId, name: workspaceName }]}
            defaultWorkspaceId={workspaceId}
            initialFile={droppedFile}
            onClose={() => { setShowUpload(false); setDroppedFile(null); setDropNote(''); }}
            onCreated={() => {
              setShowUpload(false); setDroppedFile(null); setDropNote('');
              void loadDocuments(1); // reload so the register shows server data (and leaves the empty state)
            }}
          />
        </>
      )}

      {showBulkUpload && (
        <BulkUploadModal
          departments={departments}
          workspaces={[{ id: workspaceId, name: workspaceName }]}
          defaultWorkspaceId={workspaceId}
          onClose={() => setShowBulkUpload(false)}
          onCompleted={(successCount) => {
            setShowBulkUpload(false);
            if (successCount > 0) void loadDocuments(1);
          }}
        />
      )}
    </div>
  );
}

function StateCard({ icon: Icon, title, body, children, flat }: { icon: typeof Lock; title: string; body?: string; children?: React.ReactNode; flat?: boolean }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-[8px] px-6 py-16 text-center ${flat ? '' : 'rounded-[16px] border border-[var(--dash-border)] bg-white'}`}>
      <span className="mb-[4px] flex h-[46px] w-[46px] items-center justify-center rounded-[12px] bg-[var(--dash-icon-box)] text-[var(--dash-icon)]">
        <Icon aria-hidden className="h-[22px] w-[22px]" strokeWidth={1.75} />
      </span>
      <p className="text-[16px] font-semibold text-[var(--dash-text)]">{title}</p>
      {body && <p className="max-w-[460px] text-[14.5px] text-[var(--dash-text-secondary)]">{body}</p>}
      {children && <div className="mt-[8px]">{children}</div>}
    </div>
  );
}
