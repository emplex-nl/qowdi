// Turns PDF, Word, PowerPoint, Excel and OpenDocument files into plain text.
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const LIMIT = 40_000_000;
// Just enough of the zip format to open an office file.
function unzip(b) {
  let end = b.length - 22; while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--; if (end < 0) throw new Error('not a zip file');
  const files = new Map(); let at = b.readUInt32LE(end + 16); let left = LIMIT;
  for (let n = b.readUInt16LE(end + 10); n > 0 && b.readUInt32LE(at) === 0x02014b50; n--) {
    const names = b.readUInt16LE(at + 28); const name = b.toString('utf8', at + 46, at + 46 + names); const how = b.readUInt16LE(at + 10); const size = b.readUInt32LE(at + 20); const head = b.readUInt32LE(at + 42);
    files.set(name, () => { const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28); const raw = b.subarray(from, from + size); const out = how === 8 ? inflateRawSync(raw, { maxOutputLength: Math.max(1, left) }) : raw; left -= out.length; return out.toString('utf8'); });
    at += 46 + names + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return files;
}
const CODES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const words = (xml) => xml.replace(/<[^>]*>/g, '').replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => CODES[e] ?? (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, (/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) || 32)) : m));
const lines = (xml) => words(xml.replace(/<(w:tab|text:tab)\b[^>]*>/g, '\t').replace(/<(w:br|a:br|text:line-break)\b[^>]*>/g, '\n').replace(/<\/(w:p|a:p|text:p|text:h)>/g, '\n')).replace(/\n{3,}/g, '\n\n').trim();
const numbered = (z, re) => [...z.keys()].filter((k) => re.test(k)).sort((a, b) => a.length - b.length || a.localeCompare(b));
function sheets(z) {
  const shared = [...(z.get('xl/sharedStrings.xml')?.() || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => words(m[1]));
  const names = [...(z.get('xl/workbook.xml')?.() || '').matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => words(m[1]));
  return numbered(z, /^xl\/worksheets\/sheet\d+\.xml$/).map((k, i) => `## ${names[i] || `Sheet ${i + 1}`}\n${[...z.get(k)().matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((r) => [...r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, a, c = '']) => { const v = /<v>([\s\S]*?)<\/v>/.exec(c)?.[1]; return /t="s"/.test(a) ? shared[Number(v)] ?? '' : words(v ?? c); }).join('\t')).join('\n')}`).join('\n\n');
}
const exec = (bin, args) => new Promise((ok, no) => execFile(bin, args, { timeout: 30_000, maxBuffer: LIMIT, env: { PATH: process.env.PATH, HOME: '/nonexistent' } }, (e, out) => e ? no(e) : ok(out)));
// On a Mac the system reads the PDF, in a process that has no network and cannot write.
const PDF = `ObjC.import('PDFKit'); function run(a) { const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0])); if (d.isNil()) throw new Error('unreadable'); const s = d.string; return s.isNil() ? '' : s.js; }`;
const pdf = (path) => process.platform === 'darwin' ? exec('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)(deny file-write*)(deny appleevent-send)', '/usr/bin/osascript', '-l', 'JavaScript', '-e', PDF, path]) : exec('pdftotext', ['-layout', path, '-']);

async function extract(file, b) {
  if (b.subarray(0, 5).toString() === '%PDF-') return pdf(file.path);
  if (b.subarray(0, 2).toString() === 'PK') {
    const z = unzip(b); const kind = extname(file.name).toLowerCase();
    if (z.has('word/document.xml')) return lines(z.get('word/document.xml')());
    if (z.has('xl/workbook.xml')) return sheets(z);
    const slides = numbered(z, /^ppt\/slides\/slide\d+\.xml$/); if (slides.length) return slides.map((k, i) => `## Slide ${i + 1}\n${lines(z.get(k)())}`).join('\n\n');
    if (z.has('content.xml') && /^\.od/.test(kind)) return lines(z.get('content.xml')());
  }
  return b.includes(0) ? '' : b.toString();
}
// The text of a file, or '' if there is none in it. Kept next to the file, so it is read once.
export async function textOf(file) {
  const b = await readFile(file.path); if (!b.includes(0) && b.subarray(0, 5).toString() !== '%PDF-') return b.toString();
  const kept = `${file.path}.txt`; const old = await readFile(kept, 'utf8').catch(() => null); if (old !== null) return old;
  const t = String(await extract(file, b).catch((e) => { console.error('Could not read a document:', e.message.split('\n')[0]); return ''; })).replaceAll('\0', '').trim().slice(0, 4_000_000);
  await writeFile(kept, t, { mode: 0o600 }); return t;
}
