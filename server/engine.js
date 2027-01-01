// Runs the local models: llama-server for chat, speech and transcription, mflux for images.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, tmpdir, totalmem } from 'node:os';
import { delimiter, join } from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { HOME, ROOT, config, dir } from './config.js';

const EXTRA_PATH = ['/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local', 'bin'), join(HOME, 'tools', 'bin')];
process.env.PATH = [...new Set([...(process.env.PATH || '').split(delimiter), ...EXTRA_PATH])].join(delimiter);
export const which = (name) => (process.env.PATH || '').split(delimiter).map((d) => join(d, name)).find((p) => existsSync(p)) || '';

const KEY = randomBytes(24).toString('hex');
const PIDS = join(HOME, 'engine.pids');
const running = new Map(); // kind -> { child, port, ready }

const freePort = () => new Promise((ok, no) => { const s = createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const savePids = () => writeFileSync(PIDS, [...running.values()].map((r) => r.child?.pid).filter(Boolean).join('\n'), { mode: 0o600 });

// A crash can leave a model server behind that still holds all the memory.
export function cleanOrphans() {
  let pids = [];
  try { pids = readFileSync(PIDS, 'utf8').split('\n').filter(Boolean); } catch { return; }
  for (const pid of pids) {
    try { if (execFileSync('ps', ['-o', 'command=', '-p', pid], { encoding: 'utf8' }).match(/llama-server|server\/speech\.py/)) process.kill(Number(pid)); } catch { /* already gone */ }
  }
}

// A mixture-of-experts model can keep its experts in the file and only the ones in use on the graphics chip: a third of the memory, half the speed.
export const canShrink = () => /-A\d+(\.\d+)?B|moe/i.test((config.local.chat?.model || '').split('/').at(-1));
let knows; // older versions of llama-server have no such cache
const lowArgs = async (bin) => { knows ??= new Promise((ok) => execFile(bin, ['--help'], { timeout: 20_000, maxBuffer: 4e6 }, (e, out, err) => ok(`${out}${err}`.includes('--moe-cache-mib')))); return ['--cache-ram', '0', ...(canShrink() ? ['--cpu-moe', ...(await knows ? ['--moe-cache-mib', '1024'] : [])] : [])]; };

function args(kind) {
  const m = config.local[kind];
  if (!m?.model) throw Object.assign(new Error(`No local ${kind} model is set up. Choose one in Settings, Models.`), { status: 503 });
  if (!existsSync(m.model)) throw Object.assign(new Error(`The local ${kind} model file is missing: ${m.model}`), { status: 503 });
  if (m.python) return [join(ROOT, 'server', 'speech.py'), m.model];
  const a = ['-m', m.model, '--host', '127.0.0.1', '--no-webui', '-np', '1'];
  if (m.mmproj) a.push('--mmproj', m.mmproj);
  if (kind === 'chat') a.push('--jinja', '-c', String(m.context || 32768));
  if (kind === 'embedding') { const c = String(m.context || 8192); a.push('--embeddings', '-c', c, '-b', c, '-ub', c); }
  return [...a, ...(m.args || [])];
}

async function start(kind) {
  if (running.get(kind)?.broken) await stop(kind);
  const old = running.get(kind);
  if (old) return old.ready;
  const argv = args(kind); const own = config.local[kind].python; const bin = own || which('llama-server');
  if (!bin || !existsSync(bin)) throw Object.assign(new Error(own ? 'The voice is not complete. Install it again in Settings, Models.' : 'llama-server is missing. Install the models again in Settings, Models.'), { status: 503 });
  const entry = { child: null, port: 0, ready: null };
  running.set(kind, entry);
  entry.ready = (async () => {
    if (kind === 'chat' && config.memory === 'low') argv.push(...await lowArgs(bin));
    entry.port = await freePort(); if (entry.stopped) throw Object.assign(new Error('The model was stopped.'), { status: 503, quiet: true });
    const log = createWriteStream(join(dir('logs'), `${kind}.log`), { mode: 0o600 });
    const child = entry.child = spawn(bin, [...argv, '--port', String(entry.port)], { env: { ...process.env, LLAMA_API_KEY: KEY }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(log); child.stderr.pipe(log);
    // Once the graphics chip has run out of memory, llama-server keeps answering with errors until it starts again.
    child.stderr.on('data', (d) => { if (/OutOfMemory|out of memory|backend is in error state/i.test(d)) entry.broken = true; });
    let gone = '';
    child.once('error', (e) => { gone = e.message; });
    child.once('exit', (code, signal) => { gone = gone || `stopped (${signal || code})`; if (running.get(kind) === entry) running.delete(kind); savePids(); });
    savePids();
    for (let i = 0; i < 1200; i++) {
      if (gone) throw Object.assign(new Error(`The ${kind} model did not start: ${gone}. See ${join(HOME, 'logs', `${kind}.log`)}`), { status: 503, quiet: entry.stopped });
      try { if ((await fetch(`http://127.0.0.1:${entry.port}/health`)).ok) return entry; } catch { /* not listening yet */ }
      await new Promise((r) => setTimeout(r, 250));
    }
    child.kill();
    throw Object.assign(new Error(`The ${kind} model took too long to load.`), { status: 503 });
  })();
  entry.ready.catch(() => { if (running.get(kind) === entry) running.delete(kind); });
  return entry.ready;
}

async function stop(kind) {
  const entry = running.get(kind);
  if (!entry) return;
  running.delete(kind); entry.stopped = true;
  if (entry.child && entry.child.exitCode === null) {
    await new Promise((done) => { entry.child.once('exit', done); entry.child.kill(); setTimeout(() => entry.child.kill('SIGKILL'), 8000).unref(); });
  }
  savePids();
}
// The small models start in about a second, so they do not keep memory while nobody uses them.
// The chat model takes two to five seconds, so it only leaves when the owner wants the memory for other things.
const REST = { balanced: 10 * 60_000, low: 5 * 60_000 };
setInterval(() => {
  for (const kind of ['speech', 'transcribe', 'embedding']) if (running.get(kind)?.used < Date.now() - 5 * 60_000) stop(kind);
  if (REST[config.memory] && !chats && running.get('chat')?.used < Date.now() - REST[config.memory]) stop('chat');
}, 30_000).unref();
// Gives the memory back right away. A model that is answering finishes first.
export async function freeMemory() { if (chats || drawing) return false; await stopAll(); return true; }
export const stopAll = () => Promise.all([...running.keys()].map(stop));
process.on('exit', () => { for (const r of running.values()) r.child?.kill(); });

// Chat requests share the chat model. Making a picture needs the memory for itself on smaller computers.
let chats = 0; let drawing = false; const waiting = [];
const wake = () => { for (const w of waiting.splice(0)) w(); };
const until = async (free, signal) => { while (!free()) { signal?.throwIfAborted(); await new Promise((r) => { waiting.push(r); signal?.addEventListener('abort', r, { once: true }); }); } };

const swaps = () => config.local.image?.swap ?? totalmem() < 40 * 1024 ** 3;

export const NO_MEMORY = 'There is not enough free memory for this model right now. Close a few apps and try again, or use OpenRouter in Settings.';
export async function localFetch(kind, path, init = {}) {
  const shared = kind === 'chat';
  if (shared) { await until(() => !drawing, init.signal); chats++; }
  const release = () => { if (shared) { chats--; const e = running.get(kind); if (e) e.used = Date.now(); wake(); } };
  try {
    for (let again = false; ; again = true) {
      const entry = await start(kind); entry.used = Date.now();
      const res = await fetch(`http://127.0.0.1:${entry.port}${path}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${KEY}` } }).catch(async (e) => { if (init.signal?.aborted) throw e; await new Promise((r) => setTimeout(r, 200)); if (!entry.broken && running.get(kind) === entry) throw e; entry.broken = true; return new Response(null, { status: 503 }); }); // it went down while it worked
      if (res.status >= 500) await new Promise((r) => setTimeout(r, 200)); // the reason comes through the log
      if (res.ok || !entry.broken) return { res, release };
      await res.body?.cancel(); if (again) throw Object.assign(new Error(NO_MEMORY), { status: 503 });
    }
  } catch (e) { release(); throw e; }
}
// Before a call: what it needs is there when the first word comes.
export const warmCall = () => { if (config.engine === 'local') for (const kind of ['speech', 'transcribe']) if (config.local[kind]) start(kind).then((e) => { e.used = Date.now(); }).catch((e) => e.quiet || console.error(e.message)); };
export const warm = () => config.engine === 'local' && config.memory !== 'low' && config.local.chat && start('chat').then((e) => { e.used = Date.now(); }).catch((e) => e.quiet || console.error(e.message));

// The image tool writes the prompt and the folders of this computer into the file. A picture that gets shared must not tell that.
export function plainPng(b) {
  if (b.length < 8 || b.readUInt32BE(0) !== 0x89504e47) return b; const keep = [b.subarray(0, 8)];
  for (let i = 8; i + 12 <= b.length;) { const end = i + 12 + b.readUInt32BE(i); if (!['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'].includes(b.toString('latin1', i + 4, i + 8))) keep.push(b.subarray(i, end)); i = end; }
  return Buffer.concat(keep);
}
export async function localImage({ prompt, width = 1024, height = 1024, steps, references = [], signal }) {
  // Changing a picture can need another model than making one.
  const all = config.local.image; const m = references.length && all?.edit ? all.edit : all;
  if (!m?.model) throw Object.assign(new Error('No local image model is set up. Choose one in Settings, Models.'), { status: 503 });
  const bin = which(m.command || (references.length ? 'mflux-generate-flux2-edit' : 'mflux-generate-flux2'));
  if (!bin) throw Object.assign(new Error('The local image tool is not installed: uv tool install mflux'), { status: 503 });
  await until(() => !drawing && (!swaps() || chats === 0), signal);
  drawing = true;
  const work = await mkdtemp(join(tmpdir(), 'qowdi-image-'));
  try {
    if (swaps()) await stop('chat');
    const out = join(work, 'out.png');
    const a = ['--model', m.model, ...(m.args || []), '--prompt', prompt, '--steps', String(steps || m.steps || 4), '--width', String(width), '--height', String(height), '--output', out];
    if (references.length) {
      const paths = [];
      for (const [i, ref] of references.entries()) { const p = join(work, `ref${i}.png`); await writeFile(p, ref); paths.push(p); }
      a.push('--image-paths', ...paths);
    }
    await new Promise((ok, no) => {
      const child = spawn(bin, a, { stdio: ['ignore', 'ignore', 'pipe'], signal, env: { ...process.env, HF_HUB_OFFLINE: '1' } });
      let err = '';
      child.stderr.on('data', (d) => { err = (err + d).slice(-3000); });
      child.once('error', no);
      child.once('exit', (code) => code === 0 ? ok() : no(new Error(`The picture could not be made: ${err.trim().split('\n').at(-1) || `code ${code}`}`)));
    });
    return plainPng(await readFile(out));
  } finally { drawing = false; wake(); await rm(work, { recursive: true, force: true }); warm(); }
}

export const engineState = () => ({
  drawing,
  ready: Object.fromEntries(['chat', 'speech', 'transcribe', 'embedding'].map((k) => [k, !!running.get(k)?.port])),
  installed: Object.fromEntries(['chat', 'image', 'speech', 'transcribe', 'embedding'].map((k) => [k, !!config.local[k]?.model && existsSync(config.local[k].model)])),
});
