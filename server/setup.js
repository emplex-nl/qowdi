// Picks and downloads local models that fit this computer.
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { totalmem } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HOME, config, dir, saveConfig } from './config.js';
import { stopAll, warm, which } from './engine.js';
import { need, offers, run } from './fetch.js';

export const HF = process.env.QOWDI_HF || 'https://huggingface.co'; // another address is for the tests
const GB = 1e9;
export const memoryGB = Math.round(totalmem() / 1024 ** 3);
export const freeGB = async () => { const s = await statfs(HOME); return s.bavail * s.bsize / GB; };

const gemma = { params: { temperature: 1, top_p: 0.95, top_k: 64 }, template: { enable_thinking: false }, thinkTemplate: { enable_thinking: true } };
const VOICES = ['af_heart', 'af_bella', 'af_nicole', 'af_nova', 'af_sarah', 'af_sky', 'am_adam', 'am_echo', 'am_eric', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis'];
export const PACKS = {
  large: { kind: 'chat', name: 'Gemma 4 26B', needs: 24, repo: 'unsloth/gemma-4-26B-A4B-it-qat-GGUF', model: 'gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf', mmproj: 'mmproj-BF16.gguf', gb: 15.5, set: { context: 32768, args: ['--cache-ram', '1024'], ...gemma } },
  small: { kind: 'chat', name: 'Gemma 4 E4B', needs: 12, repo: 'ggml-org/gemma-4-E4B-it-GGUF', model: 'gemma-4-E4B-it-Q4_0.gguf', mmproj: 'mmproj-gemma-4-E4B-it-Q8_0.gguf', gb: 5.2, set: { context: 32768, args: ['--cache-ram', '1024'], ...gemma } },
  speech: process.platform === 'darwin' && process.arch === 'arm64' ? { kind: 'speech', name: 'OmniVoice', repo: 'mlx-community/OmniVoice-bf16', gb: 2.5, python: ['mlx-audio==0.6.13', 'py3langid==0.4.0', 'num2words==0.5.14'], set: { voice: 'Mila', voices: ['Mila', 'Nora', 'Ella', 'Leo', 'Max', 'Oscar'] } } : { kind: 'speech', name: 'Kokoro 82M', repo: 'ggml-org/Kokoro-82M-GGUF', model: 'Kokoro-82M-F32.gguf', mmproj: 'mmproj-Kokoro-82M-F16.gguf', gb: 0.4, set: { voice: 'af_heart', voices: VOICES } },
  ...(process.platform === 'darwin' && process.arch === 'arm64' && { kokoro: { kind: 'speech', name: 'Kokoro 82M', repo: 'ggml-org/Kokoro-82M-GGUF', model: 'Kokoro-82M-F32.gguf', mmproj: 'mmproj-Kokoro-82M-F16.gguf', gb: 0.4, set: { voice: 'af_heart', voices: VOICES } } }),
  transcribe: { kind: 'transcribe', name: 'Cohere Transcribe 2 nano', repo: 'ggml-org/cohere-transcribe-2.0-nano-GGUF', model: 'cohere-transcribe-2.0-nano-Q8_0.gguf', mmproj: 'mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf', gb: 0.6, set: {} },
  embedding: { kind: 'embedding', name: 'EmbeddingGemma 2', repo: 'ggml-org/embeddinggemma-2-GGUF', model: 'embeddinggemma-2-Q8_0.gguf', gb: 0.4, set: { size: 768, context: 8192, query: 'task: search result | query: ', document: 'title: none | text: ' } },
  image: { kind: 'image', name: 'FLUX.2 klein 4B', repo: 'mflux-community/flux2-klein-4b-mflux-q4', gb: 4.5, set: { steps: 4 } },
  pictures: { kind: 'image', name: 'ERNIE Image Turbo', repo: 'mflux-community/ernie-image-turbo-mflux-q4', gb: 11.1, set: { steps: 8, command: 'mflux-generate-ernie-image-turbo', args: ['--base-model', 'ernie-image-turbo'] }, edit: { name: 'FLUX.2 klein 4B', repo: 'mflux-community/flux2-klein-4b-mflux-q4', set: { steps: 4 } } },
};
export function suggest() {
  const chat = memoryGB >= 23 ? 'large' : memoryGB >= 12 ? 'small' : null;
  if (!chat || !offers('llama-server')) return [];
  return [chat, 'speech', 'transcribe', 'embedding', ...(process.platform === 'darwin' && process.arch === 'arm64' ? [memoryGB >= 23 ? 'pictures' : 'image'] : [])];
}
// The files of a model on Hugging Face, with their sizes and checksums
export async function listing(repo) {
  const r = await fetch(`${HF}/api/models/${repo}/tree/main?recursive=true`, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw Object.assign(new Error([401, 403, 404].includes(r.status) ? `Hugging Face has no open model called ${repo}.` : `Hugging Face did not answer (${r.status}). Try again later.`), { status: 400 });
  return (await r.json()).filter((f) => f.type === 'file' && Number.isFinite(f.size) && !/[\\\0]/.test(f.path) && !f.path.split('/').some((p) => !p || p.startsWith('.') && /^\.+$/.test(p)));
}
async function files(pack) {
  const all = await listing(pack.repo);
  const wanted = [pack.model, pack.mmproj, ...pack.parts || []].filter(Boolean);
  const pick = pack.model ? all.filter((f) => wanted.includes(f.path)) : all.filter((f) => /\.(safetensors|json|txt|jinja|model)$/.test(f.path));
  if (!pick.length || (pack.model && pick.length < wanted.length)) throw new Error(`${pack.repo} no longer has the expected files.`);
  return pick;
}
const digest = async (path) => { const h = createHash('sha256'); await pipeline(createReadStream(path), h); return h.digest('hex'); };
export async function download(repo, file, to, onBytes, signal) {
  if (existsSync(to) && statSync(to).size === file.size) { onBytes(file.size); return; }
  const part = `${to}.part`; let have = existsSync(part) ? statSync(part).size : 0;
  if (have > file.size) have = 0;
  onBytes(have);
  for (let tries = 0; have < file.size; tries++) {
    try {
      const r = await fetch(`${HF}/${repo}/resolve/main/${file.path.split('/').map(encodeURIComponent).join('/')}`, { signal, headers: have ? { Range: `bytes=${have}-` } : {} });
      if (!r.ok) throw Object.assign(new Error(`The download was refused (${r.status}).`), { final: r.status < 500 && ![408, 416, 429].includes(r.status) });
      if (have && r.status !== 206) { onBytes(-have); have = 0; }
      const body = Readable.fromWeb(r.body); body.on('data', (d) => { have += d.length; onBytes(d.length); });
      await pipeline(body, createWriteStream(part, { flags: have ? 'a' : 'w' }));
      const real = statSync(part).size; if (real !== have) { onBytes(real - have); have = real; }
      if (have < file.size) throw new Error('The download was cut off.');
    } catch (e) {
      if (tries >= 5 || signal?.aborted || e.final) throw e;
      const real = existsSync(part) ? statSync(part).size : 0; onBytes(real - have); have = real;
      await new Promise((ok) => { const t = setTimeout(ok, 2000 * (tries + 1)); signal?.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); }); signal?.throwIfAborted();
    }
  }
  if (file.lfs?.oid && await digest(part) !== file.lfs.oid) { rmSync(part, { force: true }); throw new Error(`${file.path} came in damaged and was thrown away. Try again.`); }
  renameSync(part, to);
}
// The voice runs in Python, with packages of its own that nothing else on this computer sees.
export async function tools(pack, signal) {
  const uv = await need('uv', signal); const home = join(HOME, 'speech'); const python = join(home, 'bin', 'python');
  if (!existsSync(python)) await run(uv, ['venv', '-q', '--python', '3.12', home], { signal });
  await run(uv, ['pip', 'install', '-q', '--python', python, ...pack.python], { signal }); return python;
}
const folderOf = (pack) => pack.folder || pack.repo.split('/')[1];
export const jobsFor = async (packs) => { const jobs = []; for (const pack of packs.flatMap((p) => [p, p.edit].filter(Boolean))) { for (const file of await files(pack)) { const folder = dir('models', folderOf(pack), ...file.path.split('/').slice(0, -1)); jobs.push({ pack, file, to: join(folder, file.path.split('/').at(-1)) }); } } return jobs; };
const jobsOf = (names) => jobsFor(names.map((n) => PACKS[n]));
// What goes in the settings once a model is there
export const settingsOf = (p, python) => { const base = join(HOME, 'models', folderOf(p)); return { name: p.name, ...p.set, model: p.model ? join(base, p.model) : base, ...(python && { python }), ...(p.mmproj && { mmproj: join(base, p.mmproj) }), ...(p.edit && { edit: { name: p.edit.name, ...p.edit.set, model: join(HOME, 'models', folderOf(p.edit)) } }) }; };
// Every model that is installed stays on the list, also when another one is in use. The settings of the one in use are the ones that count.
export function remember(kind, settings, more = {}) {
  const old = config.library.find((m) => m.kind === kind && m.settings.model === settings.model); const entry = { id: randomBytes(6).toString('hex'), ...old, kind, settings, ...more };
  if (JSON.stringify(old) !== JSON.stringify(entry)) saveConfig({ library: old ? config.library.map((m) => m === old ? entry : m) : [...config.library, entry] }); return entry;
}
export function rememberAll() {
  for (const [kind, s] of Object.entries(config.local)) if (s?.model) remember(kind, s);
  // A model that came before this list existed, and was replaced by another one, is still on the disk
  for (const [pack, p] of Object.entries(PACKS)) if (p.model && !config.downloads.some((d) => d.pack === pack)) { const s = settingsOf(p); if (existsSync(s.model) && (!s.mmproj || existsSync(s.mmproj)) && !config.library.some((m) => m.settings.model === s.model)) remember(p.kind, s, { pack, repo: p.repo }); }
}
export const has = (k) => !!config.local[k]?.model && existsSync(config.local[k].model);
// The first chat model: without a key for OpenRouter it is what answers from now on
export async function firstChat() { const { secret } = await import('./config.js'); const { CLOUDS } = await import('./services.js'); if (!CLOUDS[config.engine] || !secret(CLOUDS[config.engine].key)) { saveConfig({ engine: 'local' }); await stopAll(); warm(); } }
export const toolFor = async (p, signal) => { if (p.python) return tools(p, signal); await need(p.kind === 'image' ? 'mflux' : 'llama-server', signal); };
export async function room(jobs) {
  const left = jobs.reduce((n, j) => n + (existsSync(j.to) ? 0 : j.file.size - (existsSync(`${j.to}.part`) ? statSync(`${j.to}.part`).size : 0)), 0) / GB; const free = await freeGB();
  if (left > 0 && free - left < config.keepFreeGB) throw new Error(`This needs ${left.toFixed(1)} GB and would leave ${Math.max(0, free - left).toFixed(0)} GB free. Qowdi keeps ${config.keepFreeGB} GB free. Free up space, or choose a smaller set.`);
}
export async function install(names, say = console.log, progress = () => {}, signal) {
  const jobs = await jobsOf(names); await room(jobs);
  let done = 0; const total = jobs.reduce((n, j) => n + j.file.size, 0);
  for (const j of jobs) await download(j.pack.repo, j.file, j.to, (n) => { done += n; progress(done / total, j.pack.name); }, signal);
  for (const name of names) {
    const p = PACKS[name]; const settings = settingsOf(p, await toolFor(p, signal)); rememberAll();
    saveConfig({ local: { [p.kind]: settings } }); remember(p.kind, settings, { pack: name, repo: p.repo });
    say(`${p.name} is ready.`);
  }
}

export async function installBrowser(signal) {
  const { createRequire } = await import('node:module'); const require = createRequire(import.meta.url);
  const cli = join(require.resolve('playwright-core/package.json'), '..', 'cli.js');
  await run(process.execPath, [cli, 'install', '--only-shell', 'chromium'], { signal, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: join(HOME, 'browsers') } });
  if (process.platform === 'darwin') await need('lightpanda', signal).catch((e) => { if (signal?.aborted) throw e; }); // it comes later by itself
}

// Installing from the app. It goes on in the background, one part after the other, chat first, and picks up where it was after a restart.
const WHAT = { chat: 'Chat', speech: 'Voice', transcribe: 'Dictation', embedding: 'File search', image: 'Images' };
let work = null; export const installing = () => !!work?.on;
export async function offer() {
  const { browserInstalled } = await import('./browser.js'); const picks = suggest();
  const parts = [...picks.map((id) => ({ id, kind: PACKS[id].kind, title: WHAT[PACKS[id].kind], name: has(PACKS[id].kind) ? config.local[PACKS[id].kind].name : PACKS[id].name, gb: PACKS[id].gb, ready: has(PACKS[id].kind) })), { id: 'browser', kind: 'browser', title: 'Browser', name: 'Chromium', gb: 0.2, ready: browserInstalled() }];
  return { memoryGB, freeGB: Math.round(await freeGB()), keepFreeGB: config.keepFreeGB, local: !!picks.length, parts, work: work && { at: work.at, progress: work.progress, error: work.error, left: work.left, on: work.on } };
}
export function begin(ids, told = () => {}) {
  if (work?.on) throw Object.assign(new Error('Qowdi is already installing.'), { status: 409 });
  const known = [...suggest(), 'browser']; const left = known.filter((x) => ids.includes(x)); if (!left.length) throw Object.assign(new Error('Choose something to install.'), { status: 400 });
  if (left.length > 1 && left.at(-1) === 'browser') left.splice(1, 0, left.pop()); // right after chat, because agents need it
  const w = work = { on: true, left, at: left[0], progress: 0, error: '', stop: new AbortController() }; saveConfig({ installing: left });
  (async () => {
    try {
      await room(await jobsOf(left.filter((x) => x !== 'browser')));
      while (w.left.length) {
        const id = w.at = w.left[0]; w.progress = 0;
        if (id === 'browser') await installBrowser(w.stop.signal);
        else await install([id], () => {}, (p) => { w.progress = p; }, w.stop.signal);
        if (PACKS[id]?.kind === 'chat' && !w.stop.signal.aborted) await firstChat();
        w.left = w.left.slice(1); saveConfig({ installing: w.left }); told();
      }
    } catch (e) { w.error = w.stop.signal.aborted ? '' : e.message; saveConfig({ installing: w.error ? w.left : [] }); }
    w.on = false; if (!w.error) work = null; told();
  })();
}
export function halt() { work?.stop.abort(); if (!work?.on) work = null; saveConfig({ installing: [] }); }
export const goOn = (told) => { if (config.installing?.length) try { begin(config.installing, told); } catch { saveConfig({ installing: [] }); } };
export async function checks() {
  const { browserInstalled } = await import('./browser.js'); const { secret } = await import('./config.js'); const { hasUser } = await import('./auth.js');
  return [
    ['Owner account', hasUser(), 'open the app once, or run: qowdi setup'],
    ['Agent browser', browserInstalled(), 'qowdi setup'],
    ['llama-server', !!which('llama-server'), 'qowdi setup'],
    ['Local chat model', has('chat'), 'qowdi setup'],
    ['Local voice', has('speech') && has('transcribe'), 'qowdi setup'],
    ['Local search by meaning', has('embedding'), 'qowdi setup'],
    ['Local pictures', has('image') && !!which('mflux-generate-flux2'), 'qowdi setup'],
    ['OpenRouter key', !!secret('OPENROUTER_API_KEY'), 'add it in Settings, Models'],
    [`Free space (${Math.round(await freeGB())} GB, keeps ${config.keepFreeGB})`, await freeGB() > config.keepFreeGB, 'free up some space'],
  ];
}
