'use client';

/**
 * Raise issue drawer (Unit 73) — the workspace Issues & Actions creation form.
 *
 * Uses only existing endpoints, in this order:
 *   1. POST  /ncr-capa                       (title, finding → description, owner, due date, workspace, type…)
 *   2. PATCH /ncr-capa/:id {correctiveAction} (the create DTO has no corrective-action field; the raiser may update)
 *   3. POST  /ncr-capa/:id/attachments        (one request per supporting file; server validates type/size/access)
 * The issue is created once. If step 2 or 3 fails, the drawer says so and retries only the failed parts.
 */
import { useState, useEffect, useRef, useCallback, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertTriangle, X, Plus, Loader2, CalendarDays, ChevronDown, History, Trash2,
  CheckCircle2, AlertCircle, UserRound, RefreshCw, Upload,
} from 'lucide-react';
import { apiGet, apiPostAuth, apiPatchAuth } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { FileTypeIcon } from '@/components/file-type-icon';
import { formatFileSize } from '@/features/file-attachments/types';
import { Avatar } from '@/features/workspaces/workspace-tasks-ui';
import type { NcrCapaSummary } from './types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
// Same accept list as the existing attachment picker; the server re-validates MIME type and size.
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.txt,.csv';
const ALLOWED_EXT = ACCEPT.split(',').map((e) => e.slice(1));
const MAX_BYTES = 50 * 1024 * 1024; // MAX_FILE_SIZE_BYTES (@auditflow/shared)

const KW_DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });

interface Option { id: string; fullName?: string; name?: string }
type FileState = { key: string; file: File; status: 'pending' | 'uploading' | 'done' | 'failed'; error?: string };

interface Props {
  workspaceId: string;
  workspaceName: string;
  onClose: () => void;
  /** Called once, as soon as the issue record exists (before optional follow-up steps). */
  onCreated: (record: NcrCapaSummary) => void;
  /** Called after the corrective-action / file steps ran (success or not), so the register can refresh. */
  onFollowUpsDone?: () => void;
}

function validateFile(f: File): string {
  const ext = f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase() : '';
  if (!ALLOWED_EXT.includes(ext)) return `"${f.name}": file type ${ext ? `.${ext}` : '(none)'} is not allowed.`;
  if (f.size > MAX_BYTES) return `"${f.name}" is larger than 50 MB.`;
  if (f.size === 0) return `"${f.name}" is empty.`;
  return '';
}

export function RaiseIssueDrawer({ workspaceId, workspaceName, onClose, onCreated, onFollowUpsDone }: Props) {
  const { token } = useAuth();
  const panelRef  = useRef<HTMLDivElement>(null);
  const titleRef  = useRef<HTMLInputElement>(null);
  const fileRef   = useRef<HTMLInputElement>(null);
  const dueRef    = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const [title, setTitle]           = useState('');
  const [finding, setFinding]       = useState('');
  const [corrective, setCorrective] = useState('');
  const [ownerId, setOwnerId]       = useState('');
  const [dueDate, setDueDate]       = useState('');
  const [showMore, setShowMore]     = useState(false);
  const [type, setType]             = useState<'NCR' | 'CAPA' | 'OBSERVATION'>('NCR');
  const [severity, setSeverity]     = useState<'MINOR' | 'MAJOR' | 'CRITICAL' | 'OBSERVATION'>('MINOR');
  const [isoClause, setIsoClause]   = useState('');
  const [ncrNumber, setNcrNumber]   = useState('');
  const [departmentId, setDeptId]   = useState('');
  const [files, setFiles]           = useState<FileState[]>([]);
  const [fileError, setFileError]   = useState('');
  const [dragOver, setDragOver]     = useState(false);

  const [owners, setOwners]         = useState<Option[] | null>(null);
  const [departments, setDepts]     = useState<Option[]>([]);
  const [titleError, setTitleError] = useState('');
  const [formError, setFormError]   = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated]       = useState<NcrCapaSummary | null>(null);
  const [caState, setCaState]       = useState<'none' | 'saved' | 'failed'>('none');
  const submitLock = useRef(false);

  // Owners = the workspace's eligible assignees (active OWNER / MANAGER / MEMBER), as for tasks.
  useEffect(() => {
    if (!token) return;
    apiGet<Option[]>(`/workspaces/${workspaceId}/members/eligible`, token).then(setOwners).catch(() => setOwners([]));
    apiGet<Option[]>('/departments', token).then((d) => setDepts(Array.isArray(d) ? d : [])).catch(() => {});
  }, [token, workspaceId]);

  // Modal behaviour: lock page scroll, focus the first field, restore focus on close.
  useEffect(() => {
    openerRef.current = document.activeElement as HTMLElement | null;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    titleRef.current?.focus();
    return () => { document.body.style.overflow = prev; openerRef.current?.focus?.(); };
  }, []);

  const dirty = !created && (!!title.trim() || !!finding.trim() || !!corrective.trim() || !!ownerId || !!dueDate || files.length > 0
    || !!isoClause.trim() || !!ncrNumber.trim() || !!departmentId);
  const busy = submitting;

  const requestClose = useCallback(() => {
    if (busy) return;
    if (dirty && !confirm('Discard this issue? The details you entered will be lost.')) return;
    onClose();
  }, [busy, dirty, onClose]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') { e.stopPropagation(); requestClose(); return; }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const nodes = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]), select:not([disabled]), a[href]')]
      .filter((n) => n.offsetParent !== null || n === document.activeElement);
    if (nodes.length === 0) return;
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function addFiles(list: FileList | File[]) {
    const errors: string[] = [];
    const next: FileState[] = [];
    for (const f of Array.from(list)) {
      const err = validateFile(f);
      if (err) { errors.push(err); continue; }
      next.push({ key: `${f.name}-${f.size}-${f.lastModified}-${Math.random().toString(36).slice(2, 7)}`, file: f, status: 'pending' });
    }
    setFileError(errors.join(' '));
    if (next.length) setFiles((prev) => [...prev, ...next]);
  }

  async function uploadOne(id: string, fs: FileState): Promise<FileState> {
    try {
      const fd = new FormData();
      fd.append('file', fs.file);
      const res = await fetch(`${API_URL}/ncr-capa/${id}/attachments`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { message?: string | string[] };
        const msg = Array.isArray(body.message) ? body.message.join('; ') : body.message;
        return { ...fs, status: 'failed', error: msg || 'Upload failed.' };
      }
      return { ...fs, status: 'done', error: undefined };
    } catch {
      return { ...fs, status: 'failed', error: 'Upload failed — check your connection.' };
    }
  }

  /** Steps 2 and 3 for an existing record; only parts that are not yet saved run again. */
  async function completeFollowUps(record: NcrCapaSummary, caNow: typeof caState, current: FileState[]) {
    let caResult = caNow;
    if (corrective.trim() && caNow !== 'saved') {
      try {
        await apiPatchAuth(`/ncr-capa/${record.id}`, { correctiveAction: corrective.trim() }, token ?? '');
        caResult = 'saved';
      } catch { caResult = 'failed'; }
      setCaState(caResult);
    }
    let list = current;
    for (const fs of current) {
      if (fs.status === 'done') continue;
      list = list.map((x) => (x.key === fs.key ? { ...x, status: 'uploading', error: undefined } : x));
      setFiles(list);
      const out = await uploadOne(record.id, fs);
      list = list.map((x) => (x.key === fs.key ? out : x));
      setFiles(list);
    }
    const ok = (!corrective.trim() || caResult === 'saved') && list.every((f) => f.status === 'done');
    if (corrective.trim() || current.length > 0) onFollowUpsDone?.();
    if (ok) onClose();
  }

  async function handleSubmit(e?: FormEvent) {
    e?.preventDefault();
    if (submitLock.current) return; // duplicate-submission guard
    if (created) { // follow-up retry only — never create a second issue
      submitLock.current = true; setSubmitting(true);
      try { await completeFollowUps(created, caState, files); } finally { submitLock.current = false; setSubmitting(false); }
      return;
    }
    if (!title.trim()) { setTitleError('Enter an issue title.'); titleRef.current?.focus(); return; }
    setTitleError(''); setFormError('');
    submitLock.current = true; setSubmitting(true);
    try {
      const record = await apiPostAuth<NcrCapaSummary>('/ncr-capa', {
        title:        title.trim(),
        description:  finding.trim() || undefined,
        type,
        severity,
        isoClause:    isoClause.trim() || undefined,
        ncrNumber:    ncrNumber.trim() || undefined,
        departmentId: departmentId || undefined,
        workspaceId,
        assignedToId: ownerId || undefined,
        dueDate:      dueDate || undefined,
      }, token ?? '');
      setCreated(record);
      onCreated(record);
      await completeFollowUps(record, 'none', files);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'The issue could not be raised. Try again.');
    } finally {
      submitLock.current = false; setSubmitting(false);
    }
  }

  const owner = owners?.find((o) => o.id === ownerId) ?? null;
  const failedFiles = files.filter((f) => f.status === 'failed');
  const partial = !!created && (caState === 'failed' || failedFiles.length > 0) && !submitting;

  const LABEL = 'mb-[8px] block text-[15px] font-semibold text-[var(--dash-text)]';
  const FIELD = 'w-full rounded-[9px] border border-[#DDE0E5] bg-white px-[16px] text-[15px] text-[var(--dash-text)] outline-none transition-colors placeholder:text-[var(--dash-text-secondary)] hover:border-[var(--border-strong)] focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--dash-red-soft)] disabled:bg-[var(--dash-table-head)] disabled:text-[var(--dash-text-label)]';
  const SHELL = 'relative flex h-[48px] items-center gap-[10px] rounded-[9px] border border-[#DDE0E5] bg-white px-[14px] text-[15px] text-[var(--dash-text)] transition-colors hover:border-[var(--border-strong)] focus-within:border-[var(--border-strong)] focus-within:ring-2 focus-within:ring-[var(--dash-red-soft)]';
  const locked = !!created || submitting;

  return (
    <div className="font-brand fixed inset-0 z-50 flex justify-end" onKeyDown={onKeyDown}>
      <div aria-hidden className="absolute inset-0 bg-[rgba(16,24,40,0.32)]" onClick={requestClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="raise-issue-title" aria-describedby="raise-issue-ws"
        className="relative flex h-full w-full max-w-[620px] flex-col bg-white text-[var(--dash-text)] shadow-[-16px_0_40px_rgba(16,24,40,0.16)]">

        {/* Header */}
        <div className="flex shrink-0 items-start gap-[14px] border-b border-[#E5E7EB] px-[20px] pb-[18px] pt-[22px] sm:px-[28px]">
          <span aria-hidden className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[11px] bg-[var(--dash-red-soft)] text-[var(--dash-accent)]">
            <AlertTriangle className="h-[22px] w-[22px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="raise-issue-title" className="text-[22px] font-bold leading-[28px] tracking-[-0.01em]">Raise issue</h2>
            <p id="raise-issue-ws" className="mt-[2px] truncate text-[14px] text-[var(--dash-text-secondary)]">{workspaceName} workspace</p>
          </div>
          <button type="button" onClick={requestClose} disabled={busy} aria-label="Close" title="Close"
            className="-mr-[6px] inline-flex h-[38px] w-[38px] items-center justify-center rounded-[8px] text-[var(--dash-icon)] hover:bg-[#F0F2F5] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-40">
            <X className="h-[20px] w-[20px]" />
          </button>
        </div>

        {/* Form */}
        <form id="raise-issue-form" noValidate onSubmit={(e) => void handleSubmit(e)} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[20px] pb-[24px] pt-[22px] sm:px-[28px]">
          {formError && (
            <div role="alert" className="mb-[16px] flex items-start gap-[8px] rounded-[10px] border border-[var(--ws-crit-border)] bg-[var(--ws-crit-tint)] px-[14px] py-[10px] text-[14px] text-[var(--dash-red-text)]">
              <AlertCircle className="mt-[2px] h-[16px] w-[16px] shrink-0" />{formError}
            </div>
          )}
          {partial && (
            <div role="alert" className="mb-[16px] rounded-[10px] border border-[var(--ws-attn-border)] bg-[var(--ws-attn-tint)] px-[14px] py-[11px] text-[14px] text-[var(--ws-attn-text)]">
              <p className="flex items-center gap-[8px] font-semibold"><CheckCircle2 className="h-[16px] w-[16px]" />Issue raised{created?.ncrNumber ? ` (${created.ncrNumber})` : ''} — some details were not saved</p>
              <ul className="mt-[4px] list-disc pl-[22px] text-[var(--dash-text-label)]">
                {caState === 'failed' && <li>The corrective action could not be saved.</li>}
                {failedFiles.length > 0 && <li>{failedFiles.length} supporting file{failedFiles.length === 1 ? '' : 's'} could not be uploaded.</li>}
              </ul>
              <p className="mt-[4px] text-[var(--dash-text-label)]">Retry saves only the missing parts — the issue will not be raised twice. You can also add them later from the issue.</p>
            </div>
          )}

          <div className="flex flex-col gap-[22px]">
            <div>
              <label htmlFor="ri-title" className={LABEL}>Issue title</label>
              <input id="ri-title" ref={titleRef} type="text" value={title} maxLength={300} disabled={locked}
                onChange={(e) => { setTitle(e.target.value); if (titleError) setTitleError(''); }}
                aria-invalid={!!titleError} aria-describedby={titleError ? 'ri-title-err' : undefined}
                className={`${FIELD} h-[48px] ${titleError ? '!border-[var(--dash-red-text)]' : ''}`} />
              {titleError && <p id="ri-title-err" role="alert" className="mt-[6px] text-[13.5px] text-[var(--dash-red-text)]">{titleError}</p>}
            </div>

            <div>
              <label htmlFor="ri-finding" className={LABEL}>Finding</label>
              <textarea id="ri-finding" value={finding} rows={3} disabled={locked}
                onChange={(e) => setFinding(e.target.value)}
                placeholder="What was found during the audit, inspection or review?"
                className={`${FIELD} min-h-[112px] resize-y py-[12px] leading-[23px]`} />
            </div>

            <div>
              <label htmlFor="ri-ca" className={LABEL}>Corrective action</label>
              <textarea id="ri-ca" value={corrective} rows={3} disabled={locked && caState !== 'failed'}
                onChange={(e) => setCorrective(e.target.value)}
                placeholder="What should be done to correct it? (can be added later)"
                className={`${FIELD} min-h-[112px] resize-y py-[12px] leading-[23px]`} />
              {caState === 'saved' && <p className="mt-[6px] flex items-center gap-[6px] text-[13.5px] text-[var(--chart-completed)]"><CheckCircle2 className="h-[14px] w-[14px]" />Saved</p>}
            </div>

            <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2">
              <div className="min-w-0">
                <span id="ri-owner-lbl" className={LABEL}>Owner</span>
                <div className={`${SHELL} ${locked ? 'pointer-events-none bg-[var(--dash-table-head)]' : 'cursor-pointer'}`}>
                  {owner?.fullName
                    ? <Avatar name={owner.fullName} size={30} />
                    : <span aria-hidden className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-dashed border-[#B4BAC4] text-[#8A909C]"><UserRound className="h-[15px] w-[15px]" /></span>}
                  <span className={`min-w-0 flex-1 truncate ${owner ? '' : 'text-[var(--dash-text-secondary)]'}`}>
                    {owners === null ? 'Loading members…' : owner?.fullName ?? 'Unassigned'}
                  </span>
                  <ChevronDown aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" />
                  <select aria-labelledby="ri-owner-lbl" value={ownerId} disabled={locked || owners === null}
                    onChange={(e) => setOwnerId(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                    <option value="">Unassigned</option>
                    {(owners ?? []).map((o) => <option key={o.id} value={o.id}>{o.fullName}</option>)}
                  </select>
                </div>
                {owners !== null && owners.length === 0 && <p className="mt-[6px] text-[13px] text-[var(--dash-text-secondary)]">No eligible workspace members to assign.</p>}
              </div>
              <div className="min-w-0">
                <span id="ri-due-lbl" className={LABEL}>Due date</span>
                <div className={`${SHELL} ${locked ? 'pointer-events-none bg-[var(--dash-table-head)]' : 'cursor-pointer'}`}
                  onClick={() => { try { dueRef.current?.showPicker(); } catch { dueRef.current?.focus(); } }}>
                  <CalendarDays aria-hidden className="h-[19px] w-[19px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
                  <span className={`min-w-0 flex-1 truncate ${dueDate ? '' : 'text-[var(--dash-text-secondary)]'}`}>
                    {dueDate ? KW_DATE.format(new Date(`${dueDate}T00:00:00Z`)) : 'Select due date'}
                  </span>
                  {dueDate && !locked && (
                    <button type="button" aria-label="Clear due date" onClick={(e) => { e.stopPropagation(); setDueDate(''); }}
                      className="relative z-[1] inline-flex h-[26px] w-[26px] items-center justify-center rounded-[6px] text-[#8A909C] hover:bg-[#F0F2F5]">
                      <X className="h-[15px] w-[15px]" />
                    </button>
                  )}
                  <input ref={dueRef} type="date" aria-labelledby="ri-due-lbl" value={dueDate} disabled={locked}
                    onChange={(e) => setDueDate(e.target.value)} onClick={(e) => e.stopPropagation()}
                    className="absolute bottom-0 left-[14px] h-px w-px opacity-0" />
                </div>
              </div>
            </div>

            {/* Existing optional fields from the previous form — kept, collapsed */}
            <div>
              <button type="button" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore} aria-controls="ri-more"
                className="inline-flex items-center gap-[6px] rounded text-[14px] font-semibold text-[var(--dash-text)] hover:text-[var(--dash-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
                <ChevronDown aria-hidden className={`h-[16px] w-[16px] transition-transform ${showMore ? 'rotate-180' : ''}`} />
                More details
                <span className="font-normal text-[var(--dash-text-secondary)]">
                  — {{ NCR: 'Non-conformity', CAPA: 'Corrective action', OBSERVATION: 'Observation' }[type]} · {{ MINOR: 'Minor', MAJOR: 'Major', CRITICAL: 'Critical', OBSERVATION: 'Observation' }[severity]} priority
                </span>
              </button>
              {showMore && (
                <div id="ri-more" className="mt-[12px] grid grid-cols-1 gap-[14px] rounded-[11px] border border-[#E5E7EB] bg-[var(--dash-table-head)] p-[14px] sm:grid-cols-2">
                  <div>
                    <label htmlFor="ri-type" className="mb-[6px] block text-[13.5px] font-medium text-[var(--dash-text-label)]">Type</label>
                    <select id="ri-type" value={type} disabled={locked} onChange={(e) => setType(e.target.value as typeof type)} className={`${FIELD} h-[42px] px-[10px]`}>
                      <option value="NCR">Non-Conformity (NCR)</option>
                      <option value="CAPA">Corrective Action (CAPA)</option>
                      <option value="OBSERVATION">Observation</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ri-sev" className="mb-[6px] block text-[13.5px] font-medium text-[var(--dash-text-label)]">Priority</label>
                    <select id="ri-sev" value={severity} disabled={locked} onChange={(e) => setSeverity(e.target.value as typeof severity)} className={`${FIELD} h-[42px] px-[10px]`}>
                      <option value="OBSERVATION">Observation</option>
                      <option value="MINOR">Minor</option>
                      <option value="MAJOR">Major</option>
                      <option value="CRITICAL">Critical</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ri-clause" className="mb-[6px] block text-[13.5px] font-medium text-[var(--dash-text-label)]">ISO clause (optional)</label>
                    <input id="ri-clause" type="text" value={isoClause} disabled={locked} onChange={(e) => setIsoClause(e.target.value)} placeholder="e.g. 8.4.1" className={`${FIELD} h-[42px] px-[12px]`} />
                  </div>
                  <div>
                    <label htmlFor="ri-ref" className="mb-[6px] block text-[13.5px] font-medium text-[var(--dash-text-label)]">Issue reference (optional)</label>
                    <input id="ri-ref" type="text" value={ncrNumber} disabled={locked} onChange={(e) => setNcrNumber(e.target.value)} placeholder="e.g. ISSUE-2026-001" className={`${FIELD} h-[42px] px-[12px]`} />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="ri-dept" className="mb-[6px] block text-[13.5px] font-medium text-[var(--dash-text-label)]">Department</label>
                    <select id="ri-dept" value={departmentId} disabled={locked} onChange={(e) => setDeptId(e.target.value)} className={`${FIELD} h-[42px] px-[10px]`}>
                      <option value="">— None —</option>
                      {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Supporting files — existing NCR/CAPA attachment endpoint, uploaded after the issue exists */}
            <div>
              <p className={LABEL}>Supporting files <span className="ml-[6px] text-[14px] font-normal text-[var(--dash-text-secondary)]">(optional)</span></p>
              {!created && (
                <div
                  onDragOver={(e: DragEvent) => { e.preventDefault(); if (!locked) setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e: DragEvent) => { e.preventDefault(); setDragOver(false); if (!locked && e.dataTransfer.files?.length) addFiles(e.dataTransfer.files); }}
                  className={`flex flex-col items-center justify-center gap-[10px] rounded-[10px] border-2 border-dashed px-[16px] py-[22px] text-center transition-colors ${dragOver ? 'border-[var(--dash-accent)] bg-[var(--dash-red-soft)]' : 'border-[#D4D8DE] bg-[#F8F9FA]'}`}>
                  <Upload aria-hidden className="h-[24px] w-[24px] text-[var(--dash-icon)]" strokeWidth={1.6} />
                  <p className="text-[15px] text-[var(--dash-text-label)]">
                    Drop files here or{' '}
                    <button type="button" disabled={locked} onClick={() => fileRef.current?.click()}
                      className="font-semibold text-[var(--dash-accent)] hover:underline focus-visible:underline focus-visible:outline-none">browse files</button>
                  </p>
                  <p className="text-[12.5px] text-[var(--dash-text-secondary)]">PDF, Word, Excel, PowerPoint, JPG, PNG, TXT or CSV · up to 50 MB each</p>
                  <input ref={fileRef} type="file" multiple accept={ACCEPT} className="hidden" tabIndex={-1}
                    onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
                </div>
              )}
              {fileError && <p role="alert" className="mt-[8px] text-[13.5px] text-[var(--dash-red-text)]">{fileError}</p>}
              {files.length > 0 && (
                <ul className="mt-[10px] flex flex-col gap-[8px]" aria-label="Selected files">
                  {files.map((f) => (
                    <li key={f.key} className="flex items-center gap-[12px] rounded-[10px] border border-[#DDE0E5] bg-white px-[12px] py-[9px]">
                      <FileTypeIcon fileName={f.file.name} mimeType={f.file.type} label="ext" width={24} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium" title={f.file.name}>{f.file.name}</p>
                        <p className={`text-[12.5px] ${f.status === 'failed' ? 'text-[var(--dash-red-text)]' : 'text-[var(--dash-text-secondary)]'}`}>
                          {formatFileSize(f.file.size)}
                          {f.status === 'uploading' && ' · Uploading…'}
                          {f.status === 'done' && ' · Uploaded'}
                          {f.status === 'failed' && ` · ${f.error ?? 'Upload failed'}`}
                        </p>
                      </div>
                      {f.status === 'uploading' && <Loader2 aria-label="Uploading" className="h-[16px] w-[16px] animate-spin text-[var(--dash-icon)]" />}
                      {f.status === 'done' && <CheckCircle2 aria-label="Uploaded" className="h-[17px] w-[17px] text-[var(--chart-completed)]" />}
                      {(f.status === 'pending' || f.status === 'failed') && !submitting && (
                        <button type="button" onClick={() => setFiles((prev) => prev.filter((x) => x.key !== f.key))}
                          aria-label={`Remove ${f.file.name}`} title="Remove"
                          className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-[7px] text-[#747C89] hover:bg-[var(--dash-red-soft)] hover:text-[var(--dash-red-text)]">
                          <Trash2 className="h-[15px] w-[15px]" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* The create endpoint writes an audit-log entry (actor + timestamp). */}
            <p className="flex items-center gap-[10px] text-[14px] text-[var(--dash-text-label)]">
              <History aria-hidden className="h-[17px] w-[17px] shrink-0 text-[var(--dash-icon)]" strokeWidth={1.75} />
              The issue history will record who raised it and when.
            </p>
          </div>
        </form>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-[12px] border-t border-[#E5E7EB] px-[20px] py-[16px] sm:px-[28px]">
          {partial ? (
            <>
              <button type="button" onClick={onClose}
                className="inline-flex h-[46px] items-center rounded-[9px] border border-[var(--dash-border)] bg-white px-[20px] text-[15px] font-medium hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)]">
                Done
              </button>
              <button type="submit" form="raise-issue-form" disabled={submitting}
                className="inline-flex h-[46px] items-center gap-[8px] rounded-[9px] bg-[var(--dash-accent)] px-[20px] text-[15px] font-semibold text-white hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:opacity-60">
                <RefreshCw className="h-[17px] w-[17px]" />Retry
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={requestClose} disabled={busy}
                className="inline-flex h-[46px] items-center rounded-[9px] border border-[var(--dash-border)] bg-white px-[22px] text-[15px] font-medium hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-50">
                Cancel
              </button>
              <button type="submit" form="raise-issue-form" disabled={submitting} aria-busy={submitting}
                className="inline-flex h-[46px] items-center gap-[8px] rounded-[9px] bg-[var(--dash-accent)] px-[22px] text-[15px] font-semibold text-white transition-colors hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:opacity-60">
                {submitting ? <Loader2 className="h-[17px] w-[17px] animate-spin" /> : <Plus className="h-[18px] w-[18px]" strokeWidth={2.2} />}
                {submitting ? 'Raising…' : 'Raise issue'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
