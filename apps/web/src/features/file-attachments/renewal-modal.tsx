'use client';

/**
 * Upload renewal — centered modal (Unit 83).
 *
 * Replaces the inline renewal form that opened at the top of the Attachments section (users
 * renewing a file near the bottom of a long list had to scroll back up to find it). Rendered
 * into document.body so it sits above the task drawer (z-[45]) and is never clipped by it.
 *
 * Backend unchanged: POST /attachments/:id/renew with the same multipart fields
 * (file, displayName, validityPeriod, reminderDays). The server still computes the new expiry
 * date from the chosen validity period and the renewal date, keeps the old file as renewal
 * history (isSuperseded) and enforces file type, size and permissions.
 */
import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CalendarDays, FileUp, History, Loader2, RefreshCw, X } from 'lucide-react';
import type { DocumentValidityPeriod, FileAttachment } from './types';
import { formatFileSize, getExpiryStatus, NEW_UPLOAD_VALIDITY_OPTIONS, VALIDITY_PERIOD_LABELS } from './types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Same list as the attachment pickers; the server remains the authority on type and size. */
export const ACCEPTED_EXTENSIONS = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.jpg', '.jpeg', '.png', '.txt', '.csv'];
const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(',');

/** New uploads offer 7 or 14 days; older files may keep a legacy value (15/30/60/90). */
const REMINDER_OPTIONS = [7, 14];
const STANDARD_PERIODS: Array<{ value: DocumentValidityPeriod; days: number }> = [
  { value: 'ONE_MONTH', days: 30 },
  { value: 'THREE_MONTHS', days: 91 },
  { value: 'SIX_MONTHS', days: 182 },
  { value: 'ONE_YEAR', days: 365 },
];

const KW_DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric' });

export interface RenewalDefaults {
  validityPeriod: DocumentValidityPeriod;
  /** true when the period was derived from a legacy / custom validity rather than copied */
  suggested: boolean;
  /** Initial reminder choice: 'keep' = the file's current effective setting (see keep). */
  reminder: ReminderChoice;
  /**
   * "Keep current" option, offered when the file's setting is not one of the standard choices:
   *  - no setting (legacy rows): reminders are sent from 30 days before (the monitor's window for
   *    files without a setting) — kept by sending no reminder value, so nothing changes;
   *  - a legacy value (15/30/60/90): kept by sending that value.
   */
  keep: { days: number; send: number | null } | null;
  displayName: string;
}

export type ReminderChoice = 'keep' | number;

/** Window used for files without an explicit reminder setting (matches the expiry monitor). */
export const UNSET_REMINDER_WINDOW_DAYS = 30;

/**
 * Defaults inherited from the file being renewed. A file that had an expiry never defaults to
 * "No Expiry"; a legacy custom validity is mapped to the nearest standard period. The old
 * expiry date itself is never reused — the server computes the new one from the renewal date.
 */
export function renewalDefaults(att: FileAttachment): RenewalDefaults {
  let validityPeriod: DocumentValidityPeriod;
  let suggested = false;
  if (att.validityPeriod && STANDARD_PERIODS.some((p) => p.value === att.validityPeriod)) {
    validityPeriod = att.validityPeriod;
  } else {
    suggested = true;
    const start = att.validityStartDate ?? att.issueDate ?? att.createdAt;
    const days = att.expiryDate && start ? (new Date(att.expiryDate).getTime() - new Date(start).getTime()) / 86_400_000 : NaN;
    validityPeriod = Number.isFinite(days) && days > 0
      ? STANDARD_PERIODS.reduce((best, p) => (Math.abs(p.days - days) < Math.abs(best.days - days) ? p : best)).value
      : 'ONE_YEAR';
  }
  const r = att.reminderDays ?? null;
  const keep = r === null
    ? { days: UNSET_REMINDER_WINDOW_DAYS, send: null }
    : !REMINDER_OPTIONS.includes(r) ? { days: r, send: r } : null;
  return {
    validityPeriod,
    suggested,
    reminder: keep ? 'keep' : (r as number),
    keep,
    displayName: att.displayName?.trim() ?? '',
  };
}

export function isAcceptedFile(f: File): string | null {
  const ext = f.name.includes('.') ? f.name.slice(f.name.lastIndexOf('.')).toLowerCase() : '';
  if (!ACCEPTED_EXTENSIONS.includes(ext)) return `This file type is not allowed. Use ${ACCEPTED_EXTENSIONS.join(', ')}.`;
  if (f.size === 0) return 'The selected file is empty.';
  return null;
}

interface Props {
  attachment: FileAttachment;
  token: string;
  /** Element that opened the modal — focus returns here when the modal is dismissed. */
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  onRenewed: (renewed: FileAttachment) => void;
}

export function RenewalModal({ attachment, token, returnFocusTo, onClose, onRenewed }: Props) {
  const defaults = useMemo(() => renewalDefaults(attachment), [attachment]);
  const [displayName, setDisplayName] = useState(defaults.displayName);
  const [validity, setValidity] = useState<DocumentValidityPeriod>(defaults.validityPeriod);
  const [reminder, setReminder] = useState<ReminderChoice>(defaults.reminder);
  // Legacy (custom) validity: the suggested period must be confirmed explicitly before upload.
  const [validityConfirmed, setValidityConfirmed] = useState(false);
  const needsConfirmation = defaults.suggested;
  const [file, setFile] = useState<File | null>(null);
  const canSubmit = !!file && (!needsConfirmation || validityConfirmed);
  const [fileError, setFileError] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<number | null>(null); // null = idle
  const [dragOver, setDragOver] = useState(false);
  const uploading = progress !== null;
  const uploadingRef = useRef(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const ids = useId();
  const titleId = `${ids}-title`;
  const descId = `${ids}-desc`;

  const originalName = attachment.displayName?.trim() || attachment.originalFileName;
  const currentValidity = attachment.validityPeriod ? VALIDITY_PERIOD_LABELS[attachment.validityPeriod] ?? attachment.validityPeriod : 'Not set';
  const status = getExpiryStatus(attachment);

  const dismiss = () => {
    if (uploadingRef.current) return;
    onClose();
    // Return focus to the renewal button that opened the modal (no scroll jump).
    requestAnimationFrame(() => returnFocusTo?.focus({ preventScroll: true }));
  };

  // Initial focus inside the dialog; abort an in-flight request if the component unmounts.
  useEffect(() => {
    const t = requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true }));
    return () => { cancelAnimationFrame(t); xhrRef.current?.abort(); };
  }, []);

  // Escape: handled here first (capture), so the task drawer underneath never sees it.
  // During an upload Escape does nothing at all — neither the modal nor the drawer closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // Keep keyboard focus inside the dialog.
  const onDialogKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true' && el.offsetParent !== null);
    // During an upload every control is disabled: keep focus on the dialog itself.
    if (!items.length || uploadingRef.current) { e.preventDefault(); dialogRef.current.focus({ preventScroll: true }); return; }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const pick = (f: File | undefined | null) => {
    setError('');
    if (!f) return;
    const problem = isAcceptedFile(f);
    setFileError(problem ?? '');
    setFile(problem ? null : f);
  };

  const onDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (!uploading) pick(e.dataTransfer.files?.[0]);
  };

  const submit = () => {
    if (!file || !canSubmit || uploadingRef.current) return; // duplicate-submission guard
    uploadingRef.current = true;
    // The submit button is about to be disabled; move focus to the dialog so it never falls
    // back to the page behind the modal.
    dialogRef.current?.focus({ preventScroll: true });
    setError('');
    setProgress(0);
    const fd = new FormData();
    fd.append('file', file);
    if (displayName.trim()) fd.append('displayName', displayName.trim());
    fd.append('validityPeriod', validity);
    if (validity !== 'NONE') {
      const send = reminder === 'keep' ? defaults.keep?.send ?? null : reminder;
      if (send !== null) fd.append('reminderDays', String(send)); // none = keep the 30-day window
    }

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open('POST', `${API_URL}/attachments/${attachment.id}/renew`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) setProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100))); };
    const fail = (msg: string) => { uploadingRef.current = false; xhrRef.current = null; setProgress(null); setError(msg); };
    xhr.onerror = () => fail('The renewal could not be uploaded. Check your connection and try again.');
    xhr.onabort = () => { uploadingRef.current = false; xhrRef.current = null; };
    xhr.onload = () => {
      let body: unknown = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300 && body && typeof body === 'object' && 'id' in body) {
        uploadingRef.current = false;
        xhrRef.current = null;
        setProgress(100);
        onRenewed(body as FileAttachment); // parent closes the modal and refreshes the list in place
        return;
      }
      const msg = (body as { message?: string | string[] } | null)?.message;
      fail(Array.isArray(msg) ? msg.join(' ') : msg || (xhr.status === 403 ? 'You do not have permission to renew this file.' : 'The renewal could not be uploaded. Try again.'));
    };
    xhr.send(fd);
  };

  const LABEL = 'mb-[6px] block text-[13px] font-medium text-[var(--dash-text-label)]';
  const FIELD = 'h-[40px] w-full rounded-[8px] border border-[var(--dash-border)] bg-white px-[11px] text-[14px] text-[var(--dash-text)] outline-none focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--dash-red-soft)] disabled:bg-[#F7F8FA]';
  const statusText =
    !attachment.expiryDate ? 'No expiry date'
      : status.status === 'EXPIRED' ? `Expired ${KW_DATE.format(new Date(attachment.expiryDate))}`
        : status.status === 'EXPIRING_SOON' ? `Expires ${KW_DATE.format(new Date(attachment.expiryDate))} · ${status.daysLeft === 0 ? 'today' : `${status.daysLeft} day${status.daysLeft === 1 ? '' : 's'} left`}`
          : `Valid until ${KW_DATE.format(new Date(attachment.expiryDate))}`;
  const statusTone =
    status.status === 'EXPIRED' ? 'bg-[#FCE7E9] text-[#C51B28]'
      : status.status === 'EXPIRING_SOON' ? 'bg-[#FFF1D4] text-[#96610A]'
        : status.status === 'VALID' ? 'bg-[#E5F5ED] text-[#198C70]' : 'bg-[#EEF1F4] text-[#5B6270]';

  return createPortal(
    <div
      className="font-brand fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(16,24,40,0.5)] p-[12px] sm:p-[24px]"
      onMouseDown={(e) => { if (e.target === e.currentTarget) dismiss(); }}
      data-testid="renewal-overlay"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        aria-busy={uploading}
        tabIndex={-1}
        onKeyDown={onDialogKeyDown}
        data-testid="renewal-modal"
        className="flex max-h-[calc(100dvh-24px)] w-full max-w-[560px] flex-col overflow-hidden rounded-[14px] bg-white outline-none text-[var(--dash-text)] shadow-[0_24px_64px_rgba(16,24,40,0.28)] sm:max-h-[calc(100dvh-48px)]"
      >
        {/* Header */}
        <div className="flex items-start gap-[12px] border-b border-[#EEF0F3] px-[20px] pb-[14px] pt-[18px] sm:px-[24px]">
          <span className="mt-[2px] flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full bg-[#FCE7E9] text-[#C51B28]">
            <RefreshCw aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-[18px] font-semibold leading-[24px]">Upload renewal</h2>
            <p className="mt-[2px] text-[13.5px] leading-[19px] text-[var(--dash-text-secondary)] [overflow-wrap:anywhere]" title={attachment.originalFileName}>
              {originalName}
            </p>
          </div>
          <button type="button" onClick={dismiss} disabled={uploading} aria-label="Close"
            className="-mr-[6px] inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[8px] text-[#747C89] hover:bg-[#F0F2F5] hover:text-[var(--dash-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-40">
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[20px] py-[16px] sm:px-[24px]">
          {/* Current file */}
          <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] px-[14px] py-[12px]">
            <p className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[#7A808C]">Current file</p>
            <dl className="mt-[6px] grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-[14px] gap-y-[5px] text-[13.5px]">
              <dt className="text-[var(--dash-text-secondary)]">File</dt>
              <dd className="min-w-0 font-medium [overflow-wrap:anywhere]" data-testid="renewal-original-name">{attachment.originalFileName}</dd>
              <dt className="text-[var(--dash-text-secondary)]">Validity</dt>
              <dd className="font-medium" data-testid="renewal-current-validity">{currentValidity}</dd>
              <dt className="text-[var(--dash-text-secondary)]">Expiry</dt>
              <dd>
                <span className={`inline-flex items-center gap-[5px] rounded-full px-[8px] py-[1px] text-[12.5px] font-semibold ${statusTone}`} data-testid="renewal-current-status">
                  <CalendarDays aria-hidden className="h-[13px] w-[13px]" />{statusText}
                </span>
              </dd>
            </dl>
          </div>

          <p id={descId} className="mt-[12px] flex items-start gap-[8px] text-[13px] leading-[18px] text-[var(--dash-text-secondary)]">
            <History aria-hidden className="mt-[1px] h-[15px] w-[15px] shrink-0" />
            The existing file will be preserved in renewal history.
          </p>

          <div className="mt-[16px] flex flex-col gap-[14px]">
            <div>
              <label className={LABEL} htmlFor={`${ids}-name`}>Display name (optional)</label>
              <input id={`${ids}-name`} type="text" value={displayName} disabled={uploading} maxLength={255}
                onChange={(e) => setDisplayName(e.target.value)} placeholder="Name for the renewed file" className={FIELD} />
            </div>

            <div>
              <label className={LABEL} htmlFor={`${ids}-validity`}>Validity period</label>
              <select id={`${ids}-validity`} value={validity} disabled={uploading}
                onChange={(e) => { setValidity(e.target.value as DocumentValidityPeriod); setValidityConfirmed(false); }} className={`${FIELD} cursor-pointer`} data-testid="renewal-validity">
                {NEW_UPLOAD_VALIDITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <p className="mt-[5px] text-[12.5px] text-[var(--dash-text-secondary)]">
                {validity === 'NONE'
                  ? 'The renewed file will not expire and will not receive expiry reminders.'
                  : defaults.suggested && validity === defaults.validityPeriod
                    ? `Suggested from the previous validity. The new expiry date is calculated from today.`
                    : 'The new expiry date is calculated from today.'}
              </p>
              {needsConfirmation && (
                <label className="mt-[8px] flex cursor-pointer items-start gap-[9px] rounded-[9px] border border-[#F2D7A6] bg-[#FFF8EB] px-[12px] py-[10px] text-[13.5px] leading-[19px] text-[#6B4A0B]" data-testid="renewal-confirm">
                  <input type="checkbox" checked={validityConfirmed} disabled={uploading}
                    onChange={(e) => setValidityConfirmed(e.target.checked)} className="mt-[2px] h-[16px] w-[16px] shrink-0 accent-[var(--dash-accent)]" />
                  <span>
                    The current file uses a custom (legacy) validity. I confirm the renewed file&apos;s validity:{' '}
                    <strong>{VALIDITY_PERIOD_LABELS[validity] ?? validity}</strong>.
                  </span>
                </label>
              )}
            </div>

            {validity !== 'NONE' && (
              <fieldset disabled={uploading}>
                <legend className={LABEL}>Reminder before expiry</legend>
                <div className="flex flex-wrap gap-x-[18px] gap-y-[8px]" data-testid="renewal-reminder">
                  {defaults.keep && (
                    <label className="flex cursor-pointer items-center gap-[7px] text-[14px]">
                      <input type="radio" name={`${ids}-reminder`} checked={reminder === 'keep'}
                        onChange={() => setReminder('keep')} className="accent-[var(--dash-accent)]" />
                      Keep current ({defaults.keep.days} days before)
                    </label>
                  )}
                  {REMINDER_OPTIONS.map((d) => (
                    <label key={d} className="flex cursor-pointer items-center gap-[7px] text-[14px]">
                      <input type="radio" name={`${ids}-reminder`} checked={reminder === d} onChange={() => setReminder(d)} className="accent-[var(--dash-accent)]" />
                      {d} days before
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <div>
              <span className={LABEL} id={`${ids}-file-label`}>Renewal file</span>
              <input ref={fileInputRef} type="file" accept={ACCEPT_ATTR} className="hidden" aria-hidden="true" tabIndex={-1}
                onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} data-testid="renewal-file-input" />
              <button
                type="button"
                data-autofocus
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); if (!uploading) setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                aria-labelledby={`${ids}-file-label ${ids}-file-state`}
                className={`flex w-full items-center gap-[12px] rounded-[10px] border-2 border-dashed px-[14px] py-[14px] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:cursor-not-allowed ${dragOver ? 'border-[var(--dash-accent)] bg-[#FFF5F5]' : file ? 'border-[#B7DCC9] bg-[#F4FBF7]' : 'border-[#D5D9E0] bg-white hover:border-[#B4BAC4]'}`}
              >
                <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[9px] ${file ? 'bg-[#E5F5ED] text-[#198C70]' : 'bg-[#F0F2F5] text-[#5B6270]'}`}>
                  <FileUp aria-hidden className="h-[19px] w-[19px]" strokeWidth={1.8} />
                </span>
                <span id={`${ids}-file-state`} className="min-w-0 flex-1">
                  {file ? (
                    <>
                      <span className="block text-[14px] font-semibold [overflow-wrap:anywhere]" data-testid="renewal-selected-name">{file.name}</span>
                      <span className="block text-[12.5px] text-[var(--dash-text-secondary)]" data-testid="renewal-selected-size">{formatFileSize(file.size)} · Click to choose a different file</span>
                    </>
                  ) : (
                    <>
                      <span className="block text-[14px] font-semibold">Choose a file or drag it here</span>
                      <span className="block text-[12.5px] text-[var(--dash-text-secondary)]">PDF, Word, Excel, PowerPoint, images, TXT or CSV</span>
                    </>
                  )}
                </span>
              </button>
              {fileError && <p role="alert" className="mt-[6px] text-[13px] text-[var(--dash-red-text)]" data-testid="renewal-file-error">{fileError}</p>}
            </div>

            {uploading && (
              <div aria-live="polite" data-testid="renewal-progress">
                <div className="flex items-center justify-between text-[12.5px] text-[var(--dash-text-secondary)]">
                  <span>Uploading renewal…</span><span className="tabular-nums">{progress}%</span>
                </div>
                <div className="mt-[5px] h-[6px] overflow-hidden rounded-full bg-[#EEF0F3]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress ?? 0} aria-label="Upload progress">
                  <div className="h-full rounded-full bg-[var(--dash-accent)] transition-[width] duration-200" style={{ width: `${progress}%` }} />
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="flex items-start gap-[8px] rounded-[9px] border border-[var(--ws-crit-border)] bg-[var(--ws-crit-tint)] px-[12px] py-[10px] text-[13.5px] text-[var(--dash-red-text)]" data-testid="renewal-error">
                <AlertTriangle aria-hidden className="mt-[1px] h-[16px] w-[16px] shrink-0" />{error}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse gap-[8px] border-t border-[#EEF0F3] px-[20px] py-[14px] sm:flex-row sm:justify-end sm:px-[24px]">
          <button type="button" onClick={dismiss} disabled={uploading}
            className="inline-flex h-[40px] items-center justify-center rounded-[8px] border border-[var(--dash-border)] bg-white px-[16px] text-[14px] font-medium hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] disabled:opacity-50">
            Cancel
          </button>
          <button type="button" onClick={submit} disabled={!canSubmit || uploading} data-testid="renewal-submit"
            className="inline-flex h-[40px] items-center justify-center gap-[8px] rounded-[8px] bg-[var(--dash-accent)] px-[16px] text-[14px] font-semibold text-white hover:bg-[var(--nav-active-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dash-accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
            {uploading ? <Loader2 aria-hidden className="h-[16px] w-[16px] animate-spin" /> : <RefreshCw aria-hidden className="h-[16px] w-[16px]" />}
            {uploading ? 'Uploading…' : 'Upload renewal'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
