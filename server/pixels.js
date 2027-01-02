// What a picture file is, without trusting its name, and getting it ready to send or to show. What a camera wrote in it, such as the place, never leaves with it.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plainPng, which } from './engine.js';
import { fail } from './fail.js';
import { sniff } from './files.js';
import { ffmpeg } from './v1/convert.js';

// The parts of a JPEG: [marker, from, to]. It stops at the end of the picture, so what hides behind it is left out too.
function* parts(b) {
  let i = 2; while (i + 4 <= b.length) {
    if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m === 0xd9) return yield [m, i, i + 2]; if (m === 1 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    let end = i + 2 + b.readUInt16BE(i + 2); if (end <= i + 2 || end > b.length) return yield [m, i, b.length];
    if (m === 0xda) while (end < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7) && b[end + 1] !== 0xff)) end++;
    yield [m, i, end]; i = end;
  }
}
const isExif = (b, i) => b.toString('latin1', i + 4, i + 10) === 'Exif\0\0';
// Which way up a camera held it: 1 is as it is
function turnOf(b) {
  for (const [m, i, end] of parts(b)) if (m === 0xe1 && isExif(b, i)) {
    const t = i + 10; const le = b.toString('latin1', t, t + 2) === 'II'; const u16 = (p) => p + 2 <= end ? le ? b.readUInt16LE(p) : b.readUInt16BE(p) : 0; const at = t + (t + 8 <= end ? le ? b.readUInt32LE(t + 4) : b.readUInt32BE(t + 4) : 0);
    for (let n = 0; n < Math.min(u16(at), 200); n++) { const p = at + 2 + n * 12; if (u16(p) === 0x0112) { const v = u16(p + 8); return v >= 1 && v <= 8 ? v : 1; } } return 1;
  }
  return 1;
}
// Width and height as people see it, or null when it is not a picture we can read
export function sizeOf(b) {
  const type = sniff(b); try {
    if (type === 'image/png') return [b.readUInt32BE(16), b.readUInt32BE(20)]; if (type === 'image/gif') return [b.readUInt16LE(6), b.readUInt16LE(8)];
    if (type === 'image/webp') { const k = b.toString('latin1', 12, 16); if (k === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]; if (k === 'VP8L') { const n = b.readUInt32LE(21); return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; } return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; }
    if (type === 'image/jpeg') for (const [m, i] of parts(b)) if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { const d = [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; return turnOf(b) > 4 ? d.reverse() : d; }
  } catch { /* cut short */ } return null;
}
// Without where and when it was taken, and with which camera. Only the way it was held stays, and its colours.
export function bare(b) {
  const type = sniff(b); if (type === 'image/png') return plainPng(b);
  if (type === 'image/jpeg') {
    const turn = turnOf(b); const keep = [b.subarray(0, 2)]; if (turn > 1) keep.push(Buffer.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0]));
    for (const [m, i, end] of parts(b)) if (!(m === 0xfe || (m >= 0xe1 && m <= 0xef && m !== 0xee && !(m === 0xe2 && b.toString('latin1', i + 4, i + 15) === 'ICC_PROFILE')))) keep.push(b.subarray(i, end));
    return Buffer.concat(keep);
  }
  if (type === 'image/webp' && b.toString('latin1', 12, 16) === 'VP8X') {
    const keep = []; for (let i = 12; i + 8 <= b.length;) { const k = b.toString('latin1', i, i + 4); const end = Math.min(b.length, i + 8 + b.readUInt32LE(i + 4) + (b.readUInt32LE(i + 4) & 1)); const piece = Buffer.from(b.subarray(i, end)); if (k === 'VP8X') piece[8] &= ~0x0c; if (k !== 'EXIF' && k !== 'XMP ') keep.push(piece); i = end; }
    const body = Buffer.concat(keep); const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'); head.writeUInt32LE(body.length + 4, 4); return Buffer.concat([head, body]);
  }
  return b;
}
export const hasGlass = (b) => sniff(b) === 'image/png' ? [4, 6].includes(b[25]) : sniff(b) === 'image/webp'; // it may have see-through parts

// Without ffmpeg a Mac still has a tool of its own for this.
async function sips(b, args, format) {
  const work = await mkdtemp(join(tmpdir(), 'qowdi-picture-')); try {
    const from = join(work, 'in'); const to = join(work, `out.${format}`); await writeFile(from, b); await new Promise((ok, no) => { const p = spawn('/usr/bin/sips', [...args, '-s', 'format', format === 'jpg' ? 'jpeg' : format, from, '--out', to], { stdio: 'ignore', timeout: 60_000 }); p.once('error', no); p.once('exit', (c) => c ? no(new Error('sips')) : ok()); }); return bare(await readFile(to));
  } finally { await rm(work, { recursive: true, force: true }); }
}
export const canDraw = () => !!which('ffmpeg');
// Smaller, so that the longest side is `max` at most. Null when this computer has nothing to do it with.
export async function smaller(b, max, quality = 3) {
  const glass = hasGlass(b); const format = glass ? 'png' : 'jpg'; const [w, h] = sizeOf(b) || [0, 0]; const k = Math.min(1, max / Math.max(w, h, 1)); const to = [w, h].map((n) => Math.max(1, Math.round(n * k)));
  if (canDraw()) return ffmpeg([b], ['-vf', `scale=${to.join(':')}:flags=lanczos`, '-map_metadata', '-1', '-frames:v', '1', ...(glass ? [] : ['-q:v', String(quality)])], `out.${format}`);
  return process.platform === 'darwin' ? sips(b, ['-Z', String(Math.min(max, Math.max(w, h)))], format).catch(() => null) : null;
}
// As it goes to a model: upright, without what the camera wrote, and not larger than the limits allow.
export async function toSend(b, { edge = 4096, bytes = 12_000_000 } = {}) {
  const size = sizeOf(b); if (!size) fail(400, 'That is not a picture that can be used. Use a PNG, JPEG or WebP.'); let out = bare(b); const big = Math.max(...size) > edge || out.length > bytes; const turned = sniff(out) === 'image/jpeg' && turnOf(out) > 1;
  if (big || turned || sniff(out) === 'image/gif') out = await smaller(out, Math.min(edge, big ? 3072 : edge), 2) || (big || sniff(out) === 'image/gif' ? fail(413, 'That picture is too large to send. Make it smaller first.') : out);
  return out;
}
// The mask is solid where the picture stays and see-through where it may change. A model wants to see that the other way around: white may change.
export const maskToShow = (mask, w, h) => ffmpeg([mask], ['-vf', `scale=${w}:${h},format=rgba,alphaextract,negate,format=rgb24`, '-frames:v', '1'], 'out.png');
// Puts only the changed part back in the old picture, at its full size and with a soft edge. What was outside the mask stays as it was, whatever the model made of it.
export async function blend(fresh, old, mask) {
  const [w, h] = sizeOf(old); const soft = Math.max(1, Math.round(Math.max(w, h) / 220)); const glass = hasGlass(old); const photo = !glass && w * h > 4_000_000;
  return ffmpeg([fresh, old, mask], ['-filter_complex', `[0]scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h},format=rgba[f];[1]scale=${w}:${h},format=rgba,split[c][d];[d]alphaextract[da];[2]scale=${w}:${h},format=rgba,alphaextract,gblur=sigma=${soft}[m];[da][m]blend=all_mode=multiply[a];[c][a]alphamerge[k];[f][k]overlay=format=auto,format=${glass ? 'rgba' : 'rgb24'}`, '-map_metadata', '-1', '-frames:v', '1', ...(photo ? ['-q:v', '2'] : [])], `out.${photo ? 'jpg' : 'png'}`);
}
