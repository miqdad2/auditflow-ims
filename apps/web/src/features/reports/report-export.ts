/**
 * Report exports (Unit 76) — generated in the browser from the report's own data model,
 * with no third-party libraries:
 *  - XLSX: a real Office Open XML workbook (ZIP, stored entries) with a Summary sheet and
 *    one sheet per section. Text is written as inline strings (never evaluated as formulas);
 *    numbers as numbers; dates as real Excel dates in Kuwait time.
 *  - PDF: a real A4-landscape PDF 1.4 file using the standard Helvetica fonts (WinAnsi), with
 *    the RECAFCO logo (JPEG), repeated table headers, wrapped cells and page numbers.
 */

export type CellType = 'text' | 'number' | 'date' | 'datetime';
export interface ExportColumn { key: string; label: string; type?: CellType; width?: number; align?: 'left' | 'right' }
export interface ExportSection {
  title: string;
  kind: 'snapshot' | 'period' | 'detail';
  columns: ExportColumn[];
  rows: Array<Record<string, string | number | null | undefined>>;
  /** Shown instead of an empty table (e.g. "No renewals recorded in this period."). */
  empty?: string;
  note?: string;
}
export interface ExportDoc {
  title: string;
  fileBase: string;
  scope: Array<{ label: string; value: string }>;
  generatedAt: string;
  snapshotAt?: string;
  /** Plain-language description of what the export contains. */
  contents: string;
  summary?: Array<{ label: string; value: string | number }>;
  sections: ExportSection[];
}

const KW = 3 * 3600_000;
const DT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const D = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric' });
export function displayCell(v: unknown, type: CellType = 'text'): string {
  if (v === null || v === undefined || v === '') return '—';
  if (type === 'date' && typeof v === 'string') return D.format(new Date(v));
  if (type === 'datetime' && typeof v === 'string') return DT.format(new Date(v));
  return String(v);
}
export const fileStamp = (iso: string) => new Date(new Date(iso).getTime() + KW).toISOString().slice(0, 10);

function download(bytes: Uint8Array, name: string, mime: string) {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── ZIP (stored) ──────────────────────────────────────────────────────────────
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b: Uint8Array) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
  const u16 = (v: number) => [v & 0xFF, (v >>> 8) & 0xFF];
  const u32 = (v: number) => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];
  for (const f of files) {
    const name = enc.encode(f.name); const crc = crc32(f.data); const size = f.data.length;
    const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...name]);
    parts.push(local, f.data);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name]));
    offset += local.length + size;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

// ── XLSX ──────────────────────────────────────────────────────────────────────
const xmlEsc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i: number) => { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
/** Excel serial date in Kuwait local time. */
const serial = (iso: string, withTime: boolean) => { const t = new Date(iso).getTime() + KW; const v = t / 86400000 + 25569; return withTime ? v : Math.floor(v); };

function sheetXml(rows: Array<Array<{ v: string | number | null; t: 'text' | 'number' | 'date' | 'datetime'; s?: number }>>, widths: number[]) {
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    const ref = `${colName(ci)}${ri + 1}`;
    if (c.v === null || c.v === '') return `<c r="${ref}"${c.s ? ` s="${c.s}"` : ''}/>`;
    if (c.t === 'number' && typeof c.v === 'number') return `<c r="${ref}"${c.s ? ` s="${c.s}"` : ''}><v>${c.v}</v></c>`;
    if ((c.t === 'date' || c.t === 'datetime') && typeof c.v === 'string' && !Number.isNaN(new Date(c.v).getTime()))
      return `<c r="${ref}" s="${c.t === 'date' ? 2 : 3}"><v>${serial(c.v, c.t === 'datetime')}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${c.s ? ` s="${c.s}"` : ''}><is><t xml:space="preserve">${xmlEsc(String(c.v))}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${body}</sheetData></worksheet>`;
}

export function exportXlsx(doc: ExportDoc) {
  const enc = new TextEncoder();
  type Cell = { v: string | number | null; t: 'text' | 'number' | 'date' | 'datetime'; s?: number };
  const T = (v: string | number | null, s?: number): Cell => ({ v, t: typeof v === 'number' ? 'number' : 'text', s });
  const summary: Cell[][] = [
    [T(`RECAFCO AuditFlow ISO — ${doc.title}`, 1)],
    [T('RECAFCO · Internal use only')],
    [],
    ...doc.scope.map((s) => [T(s.label, 1), T(s.value)]),
    [T('Generated', 1), { v: doc.generatedAt, t: 'datetime' }],
    ...(doc.snapshotAt ? [[T('Current snapshot as of', 1), { v: doc.snapshotAt, t: 'datetime' } as Cell]] : []),
    [T('Contents', 1), T(doc.contents)],
    [],
    ...(doc.summary ?? []).map((s) => [T(s.label, 1), T(s.value)]),
  ];
  const used = new Set<string>(['Summary']);
  const sheets = [{ name: 'Summary', xml: sheetXml(summary, [34, 90]) }];
  for (const sec of doc.sections) {
    let name = sec.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Sheet';
    let n = 2; while (used.has(name)) name = `${name.slice(0, 28)} ${n++}`;
    used.add(name);
    const rows: Cell[][] = [sec.columns.map((c) => T(c.label, 1))];
    if (!sec.rows.length) rows.push([T(sec.empty ?? 'No records.')]);
    for (const r of sec.rows) rows.push(sec.columns.map((c) => {
      const v = r[c.key];
      if (v === null || v === undefined || v === '') return { v: null, t: 'text' };
      const t = c.type ?? 'text';
      return { v: t === 'number' ? Number(v) : String(v), t } as Cell;
    }));
    if (sec.note) rows.push([], [T(sec.note)]);
    sheets.push({ name, xml: sheetXml(rows, sec.columns.map((c) => Math.max(12, Math.min(60, (c.width ?? 1) * 18)))) });
  }
  const files = [
    { name: '[Content_Types].xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`) },
    { name: '_rels/.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { name: 'xl/workbook.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { name: 'xl/styles.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd mmm yyyy"/><numFmt numFmtId="165" formatCode="dd mmm yyyy hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`) },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(s.xml) })),
  ];
  download(zip(files), `${doc.fileBase}-${fileStamp(doc.generatedAt)}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

// ── PDF ───────────────────────────────────────────────────────────────────────
// Helvetica / Helvetica-Bold AFM advance widths for ASCII 32–126.
const HV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
// Common non-ASCII characters → WinAnsi code + width; anything else becomes "?".
const WIN: Record<string, [number, number]> = { '–': [0x96, 556], '—': [0x97, 1000], '·': [0xB7, 278], '‘': [0x91, 222], '’': [0x92, 222], '“': [0x93, 333], '”': [0x94, 333], '…': [0x85, 1000], '•': [0x95, 350], '→': [0x3E, 584], 'é': [0xE9, 556], 'á': [0xE1, 556], 'ü': [0xFC, 556], '×': [0xD7, 584], ' ': [0x20, 278] };
function winChars(s: string): Array<[number, number, number]> { // [code, regularWidth, boldWidth]
  const out: Array<[number, number, number]> = [];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c >= 32 && c <= 126) out.push([c, HV[c - 32], HB[c - 32]]);
    else if (WIN[ch]) out.push([WIN[ch][0], WIN[ch][1], WIN[ch][1]]);
    else if (ch === '\n' || ch === '\t') out.push([32, 278, 278]);
    else out.push([63, 556, 611]);
  }
  return out;
}
const textWidth = (s: string, size: number, bold = false) => winChars(s).reduce((w, c) => w + (bold ? c[2] : c[1]), 0) * size / 1000;
const pdfStr = (s: string) => '(' + winChars(s).map(([c]) => (c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 128 ? String.fromCharCode(c) : '\\' + c.toString(8).padStart(3, '0'))).join('') + ')';
function wrap(s: string, width: number, size: number, bold: boolean, maxLines = 4): string[] {
  const words = s.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = []; let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(next, size, bold) <= width) { cur = next; continue; }
    if (cur) lines.push(cur);
    cur = w;
    while (textWidth(cur, size, bold) > width && cur.length > 1) { // hard-break very long tokens
      let k = cur.length - 1; while (k > 1 && textWidth(cur.slice(0, k), size, bold) > width) k--;
      lines.push(cur.slice(0, k)); cur = cur.slice(k);
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { const kept = lines.slice(0, maxLines); let last = kept[maxLines - 1]; while (last.length > 1 && textWidth(last + '…', size, bold) > width) last = last.slice(0, -1); kept[maxLines - 1] = last + '…'; return kept; }
  return lines.length ? lines : [''];
}

async function logoJpeg(): Promise<{ bytes: Uint8Array; w: number; h: number } | null> {
  try {
    const img = new Image();
    img.src = '/brand/recafco-logo.png';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d'); if (!ctx) return null;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0);
    const b64 = c.toDataURL('image/jpeg', 0.92).split(',')[1];
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, w: c.width, h: c.height };
  } catch { return null; }
}

export async function exportPdf(doc: ExportDoc) {
  const W = 842, H = 595, M = 36, CW = W - 2 * M;
  const RED = '0.898 0.106 0.137', DARK = '0.11 0.114 0.129', MUTED = '0.384 0.408 0.455', LINE = '0.878 0.886 0.902', HEAD = '0.969 0.973 0.98';
  const logo = await logoJpeg();
  const pages: string[][] = [];
  let ops: string[] = []; let y = 0;
  const txt = (s: string, x: number, yy: number, size: number, bold = false, color = DARK) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg ${x.toFixed(2)} ${yy.toFixed(2)} Td ${pdfStr(s)} Tj ET`);
  const rect = (x: number, yy: number, w: number, h: number, fill: string) => ops.push(`${fill} rg ${x.toFixed(2)} ${yy.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  const hline = (x1: number, x2: number, yy: number) => ops.push(`${LINE} RG 0.6 w ${x1.toFixed(2)} ${yy.toFixed(2)} m ${x2.toFixed(2)} ${yy.toFixed(2)} l S`);
  const scopeLine = doc.scope.map((s) => `${s.label}: ${s.value}`).join('   ·   ');
  const newPage = () => {
    if (ops.length) pages.push(ops);
    ops = []; y = H - M;
    let x = M;
    if (logo) { const lh = 30, lw = (logo.w / logo.h) * lh; ops.push(`q ${lw.toFixed(2)} 0 0 ${lh} ${M} ${(y - lh).toFixed(2)} cm /Im1 Do Q`); x = M + lw + 10; }
    txt('AuditFlow ISO', x, y - 12, 9, true, MUTED);
    txt(doc.title, x, y - 27, 15, true, DARK);
    txt(`Generated ${displayCell(doc.generatedAt, 'datetime')}`, W - M - textWidth(`Generated ${displayCell(doc.generatedAt, 'datetime')}`, 8.5), y - 12, 8.5, false, MUTED);
    y -= 40;
    txt(scopeLine.length > 160 ? scopeLine.slice(0, 157) + '...' : scopeLine, M, y - 10, 8.5, false, MUTED);
    y -= 18; hline(M, W - M, y); y -= 12;
  };
  const ensure = (h: number, onBreak?: () => void) => { if (y - h < M + 22) { newPage(); onBreak?.(); } };

  newPage();
  if (doc.snapshotAt) { txt(`Current snapshot as of ${displayCell(doc.snapshotAt, 'datetime')}`, M, y - 9, 9.5, false, MUTED); y -= 16; }
  for (const line of wrap(`Contents: ${doc.contents}`, CW, 9, false, 6)) { txt(line, M, y - 9, 9, false, MUTED); y -= 13; }
  y -= 6;
  if (doc.summary?.length) {
    ensure(24); txt('Summary', M, y - 12, 12, true); y -= 20;
    const colW = CW / 3;
    doc.summary.forEach((s, i) => {
      if (i % 3 === 0) ensure(18);
      const x = M + (i % 3) * colW;
      txt(`${s.label}:`, x, y - 10, 9.5, false, MUTED);
      txt(String(s.value), x + textWidth(`${s.label}: `, 9.5) + 2, y - 10, 9.5, true);
      if (i % 3 === 2 || i === doc.summary!.length - 1) y -= 16;
    });
    y -= 8;
  }
  for (const sec of doc.sections) {
    const weights = sec.columns.map((c) => c.width ?? 1);
    const total = weights.reduce((s, v) => s + v, 0);
    const widths = weights.map((v) => (v / total) * CW);
    const size = 8.5, lh = 11, pad = 5;
    const header = () => {
      const hl = sec.columns.map((c, i) => wrap(c.label, widths[i] - 2 * pad, size, true, 2));
      const hh = Math.max(...hl.map((l) => l.length)) * lh + 2 * pad;
      rect(M, y - hh, CW, hh, HEAD);
      let x = M;
      hl.forEach((lines, i) => { lines.forEach((l, k) => { const tw = textWidth(l, size, true); txt(l, sec.columns[i].align === 'right' ? x + widths[i] - pad - tw : x + pad, y - pad - (k + 1) * lh + 2.5, size, true, MUTED); }); x += widths[i]; });
      y -= hh; hline(M, W - M, y);
    };
    ensure(70);
    txt(sec.title, M, y - 12, 12, true); y -= 20;
    if (sec.kind === 'period' || sec.kind === 'snapshot') { txt(sec.kind === 'period' ? 'Period activity — recorded events in the selected period' : 'Current snapshot — state when the report was generated', M, y - 8, 8, false, MUTED); y -= 14; }
    if (!sec.rows.length) { txt(sec.empty ?? 'No records.', M, y - 10, 9.5, false, MUTED); y -= 24; continue; }
    header();
    for (const r of sec.rows) {
      const cells = sec.columns.map((c, i) => wrap(displayCell(r[c.key], c.type), widths[i] - 2 * pad, size, false, 4));
      const rh = Math.max(...cells.map((l) => l.length)) * lh + 2 * pad;
      ensure(rh, () => { txt(`${sec.title} (continued)`, M, y - 10, 10, true); y -= 16; header(); });
      let x = M;
      cells.forEach((lines, i) => { lines.forEach((l, k) => { const tw = textWidth(l, size); txt(l, sec.columns[i].align === 'right' ? x + widths[i] - pad - tw : x + pad, y - pad - (k + 1) * lh + 2.5, size); }); x += widths[i]; });
      y -= rh; hline(M, W - M, y);
    }
    if (sec.note) { ensure(20); for (const line of wrap(sec.note, CW, 8.5, false, 4)) { txt(line, M, y - 11, 8.5, false, MUTED); y -= 12; } }
    y -= 14;
  }
  pages.push(ops);

  // Footer with page numbers
  pages.forEach((p, i) => {
    p.push(`${LINE} RG 0.6 w ${M} ${M + 14} m ${W - M} ${M + 14} l S`);
    p.push(`BT /F1 8 Tf ${MUTED} rg ${M} ${M} Td ${pdfStr('RECAFCO · AuditFlow ISO · Internal use only')} Tj ET`);
    const pn = `Page ${i + 1} of ${pages.length}`;
    p.push(`BT /F1 8 Tf ${MUTED} rg ${(W - M - textWidth(pn, 8)).toFixed(2)} ${M} Td ${pdfStr(pn)} Tj ET`);
    p.unshift(`${RED} rg ${M} ${H - 8} 60 2.5 re f`);
  });

  // Assemble
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = []; let len = 0; const offsets: number[] = [];
  const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); len += u.length; };
  const obj = (n: number, body: string | Uint8Array[]) => { offsets[n] = len; push(`${n} 0 obj\n`); if (typeof body === 'string') push(body); else body.forEach(push); push('\nendobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const pageIds = pages.map((_, i) => 6 + i * 2);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  if (logo) obj(5, [enc.encode(`<< /Type /XObject /Subtype /Image /Width ${logo.w} /Height ${logo.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.bytes.length} >>\nstream\n`), logo.bytes, enc.encode('\nendstream')]);
  else obj(5, '<< >>');
  pages.forEach((p, i) => {
    const content = p.join('\n');
    const bytes = enc.encode(content);
    obj(pageIds[i], `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${logo ? ' /XObject << /Im1 5 0 R >>' : ''} >> /Contents ${pageIds[i] + 1} 0 R >>`);
    obj(pageIds[i] + 1, [enc.encode(`<< /Length ${bytes.length} >>\nstream\n`), bytes, enc.encode('\nendstream')]);
  });
  const total = 6 + pages.length * 2;
  const xref = len;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let n = 1; n < total; n++) x += `${String(offsets[n] ?? 0).padStart(10, '0')} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info << /Title ${pdfStr(`RECAFCO AuditFlow ISO — ${doc.title}`)} /Producer (AuditFlow ISO) >> >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  download(out, `${doc.fileBase}-${fileStamp(doc.generatedAt)}.pdf`, 'application/pdf');
}
