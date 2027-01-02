// Sound and pictures in the format somebody asks for. ffmpeg does the work.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { which } from '../engine.js';
import { fail } from '../fail.js';

const head = (b, at, text) => b.subarray(at, at + text.length).toString('latin1') === text;
export const isWav = (b) => head(b, 0, 'RIFF') && head(b, 8, 'WAVE');
export const playable = (b) => isWav(b) || head(b, 0, 'ID3') || head(b, 0, 'fLaC') || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2);
export const isPng = (b) => head(b, 1, 'PNG');
export const pngSize = (b) => isPng(b) ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;

// Files go in by name in a folder of their own. The protocol list keeps a strange file from opening anything else.
export async function ffmpeg(inputs, args, out, { read = true } = {}) {
  const bin = which('ffmpeg'); if (!bin) fail(400, 'This format needs ffmpeg on the server. On a Mac: brew install ffmpeg');
  const work = await mkdtemp(join(tmpdir(), 'qowdi-media-'));
  try {
    const a = ['-hide_banner', '-nostdin', '-y'];
    for (const [i, b] of inputs.entries()) { const p = join(work, `in${i}`); await writeFile(p, b); a.push('-protocol_whitelist', 'file,pipe', '-i', p); }
    const to = out ? join(work, out) : '-';
    const log = await new Promise((ok, no) => {
      const child = spawn(bin, [...a, ...args, ...(out ? [to] : ['-f', 'null', '-'])], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 120_000 }); let err = '';
      child.stderr.on('data', (d) => { err = (err + d).slice(-400_000); }); child.once('error', no);
      child.once('exit', (code) => code === 0 ? ok(err) : no(Object.assign(new Error('That file could not be read. It may be damaged or of an unknown kind.'), { status: 400 })));
    });
    return read && out ? await readFile(to) : log;
  } finally { await rm(work, { recursive: true, force: true }); }
}
export const toWav = (b) => ffmpeg([b], ['-vn', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le'], 'out.wav');
const SOUND = { mp3: ['audio/mpeg', ['-c:a', 'libmp3lame', '-b:a', '128k']], opus: ['audio/ogg', ['-c:a', 'libopus', '-b:a', '64k']], aac: ['audio/aac', ['-c:a', 'aac', '-b:a', '128k']], flac: ['audio/flac', ['-c:a', 'flac']], wav: ['audio/wav', ['-c:a', 'pcm_s16le']], pcm: ['audio/pcm', ['-f', 's16le', '-ac', '1', '-ar', '24000']] };
export const SOUNDS = Object.keys(SOUND);
export async function sound(bytes, format, speed = 1) {
  const [mime, args] = SOUND[format];
  if (speed === 1 && (format === 'wav' ? isWav(bytes) : format === 'mp3' && !isWav(bytes) && playable(bytes))) return { bytes, mime };
  const tempo = speed === 1 ? [] : ['-filter:a', speed > 2 ? `atempo=2,atempo=${speed / 2}` : speed < 0.5 ? `atempo=0.5,atempo=${speed / 0.5}` : `atempo=${speed}`];
  return { bytes: await ffmpeg([bytes], [...tempo, ...args], `out.${format === 'pcm' ? 'raw' : format}`), mime };
}
// Where people speak: cut at pauses, so captions get real times. One piece is at most 20 seconds.
export async function pieces(wav) {
  const log = await ffmpeg([wav], ['-af', 'silencedetect=noise=-35dB:d=0.35']); const total = (wav.length - 44) / 32000; const quiet = [];
  for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) m[1] === 'start' ? quiet.push([Math.max(0, Number(m[2])), total]) : quiet.length && (quiet.at(-1)[1] = Number(m[2]));
  const out = []; let at = 0; const add = (a, b) => { for (let s = a; b - s > 0.15; s += 20) out.push([s, Math.min(b, s + 20)]); };
  for (const [a, b] of quiet) { add(at, a); at = b; } add(at, total);
  return { total, list: out };
}
export function cut(wav, from, to) {
  const a = 44 + Math.floor(Math.max(0, from - 0.1) * 16000) * 2; const body = wav.subarray(a, Math.min(wav.length, 44 + Math.ceil((to + 0.1) * 16000) * 2)); const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + body.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(body.length, 40);
  return Buffer.concat([h, body]);
}
export const toPng = (b) => isPng(b) ? b : ffmpeg([b], ['-frames:v', '1'], 'out.png');
export const toJpeg = (b, quality = 90) => ffmpeg([b], ['-frames:v', '1', '-q:v', String(Math.max(2, Math.round(31 - quality * 0.29)))], 'out.jpg');
// Keep the old picture where the mask is solid, and the new one where it is see-through.
// The soft edge hides the seam between the old and the new part.
export const masked = (fresh, old, mask, w, h) => ffmpeg([fresh, old, mask], ['-filter_complex', `[1]scale=${w}:${h},format=rgb24[o];[2]scale=${w}:${h},format=rgba,alphaextract,gblur=sigma=5[a];[o][a]alphamerge[k];[0][k]overlay=format=auto,format=rgb24`, '-frames:v', '1'], 'out.png');
