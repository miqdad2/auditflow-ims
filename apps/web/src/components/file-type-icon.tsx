/**
 * Folded-corner file-type badge (Units 71/72). Presentation only — it is derived
 * from the stored file name / MIME type and never replaces server-side validation.
 *
 * label="kind" shows a family label (PDF, DOC, XLS…) — Documents register.
 * label="ext"  shows the real extension (PDF, XLSX, DOCX…) — task attachment cards.
 */
const FILE_KIND: Array<{ test: RegExp; label: string; bg: string; fg: string }> = [
  { test: /pdf/i,                                        label: 'PDF', bg: '#FCE7E9', fg: '#C51B28' },
  { test: /\.(docx?|odt|rtf)$|word/i,                    label: 'DOC', bg: '#E7EFFA', fg: '#42668D' },
  { test: /\.(xlsx?|csv|ods)$|excel|spreadsheet|csv/i,   label: 'XLS', bg: '#E3F3EB', fg: '#198C70' },
  { test: /\.(pptx?|odp)$|powerpoint|presentation/i,     label: 'PPT', bg: '#FFF0E5', fg: '#B86128' },
  { test: /\.(png|jpe?g|gif|webp|bmp)$|^image\//i,       label: 'IMG', bg: '#EEEBFA', fg: '#6555A0' },
];

export function FileTypeIcon({
  fileName, mimeType, label = 'kind', width = 32,
}: { fileName?: string | null; mimeType?: string | null; label?: 'kind' | 'ext'; width?: number }) {
  const name = fileName ?? '';
  const kind = FILE_KIND.find((k) => k.test.test(name) || k.test.test(mimeType ?? ''));
  const ext = name.includes('.') ? name.split('.').pop()!.slice(0, 4).toUpperCase() : '';
  const k = kind ?? { label: ext || 'FILE', bg: '#EEF1F4', fg: '#626874' };
  const text = label === 'ext' && ext ? ext : k.label;
  return (
    <svg aria-hidden width={width} height={(width * 40) / 32} viewBox="0 0 32 40" className="shrink-0">
      <path d="M4 0h17l11 11v25a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4Z" fill={k.bg} />
      <path d="M21 0l11 11h-8a3 3 0 0 1-3-3V0Z" fill={k.fg} opacity="0.28" />
      <text x="16" y="29" textAnchor="middle" fontSize={text.length > 3 ? 7.5 : 9} fontWeight="700" fill={k.fg} fontFamily="inherit">{text}</text>
    </svg>
  );
}
