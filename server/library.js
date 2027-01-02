// The local models: what is installed, which one is in use, and what is coming in. Downloads go one at a time, and go on after a restart.
import { existsSync, realpathSync, rmSync, rmdirSync, statSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { emitAll } from './bus.js';
import { HOME, config, saveConfig } from './config.js';
import { all, get, id, parse, run } from './db.js';
import { changed, unload } from './engine.js';
import { fail } from './fail.js';
import { offers } from './fetch.js';
import { PACKS, download, firstChat, freeGB, has, installing, jobsFor, listing, memoryGB, remember, rememberAll, room, settingsOf, toolFor } from './setup.js';
import { usesModel } from './uses.js';

const MODELS = join(HOME, 'models'); const GB = 1e9; const KINDS = ['chat', 'image', 'speech', 'transcribe', 'embedding'];
const WHERE = { chat: 'Chats', code: 'Code', agent: 'Agents', image: 'Images', speech: 'Voice', transcribe: 'Dictation' };
const told = () => { emitAll('changed', { what: 'library' }); emitAll('changed', { what: 'status' }); };

// A large model can come in parts: the first one is named, the others lie next to it.
const PART = /-(\d{5})-of-(\d{5})\.gguf$/i;
const partsOf = (path) => { const m = PART.exec(path); return m ? Array.from({ length: Number(m[2]) }, (_, i) => path.replace(PART, `-${String(i + 1).padStart(5, '0')}-of-${m[2]}.gguf`)) : [path]; };
const filesOf = (s) => [...partsOf(s.model), s.mmproj, s.edit?.model].filter(Boolean);
async function size(path) { try { const s = await stat(path); if (!s.isDirectory()) return s.size; let n = 0; for (const f of await readdir(path)) n += await size(join(path, f)); return n; } catch { return 0; } }
const active = (m) => config.local[m.kind]?.model === m.settings.model;
const overlap = (a, b) => a === b || a.startsWith(b + sep) || b.startsWith(a + sep);

// Whether it goes: room on the disk, and memory to run in
async function fit(gb, needs = gb * 1.15 + 3) {
  if (gb > memoryGB) return { fits: 'no', why: `Needs more memory than the ${memoryGB} GB this computer has.` };
  const left = await freeGB() - gb; if (left < config.keepFreeGB) return { fits: 'no', why: `Not enough free space. Qowdi keeps ${config.keepFreeGB} GB free.` };
  return needs > memoryGB ? { fits: 'tight', why: 'May be too large for the memory of this computer.' } : { fits: 'yes', why: '' };
}
const runs = (p) => p.kind === 'image' || p.python ? process.platform === 'darwin' && process.arch === 'arm64' : offers('llama-server');
const agentsWith = (modelId) => all('SELECT id,user_id,name,models FROM agents WHERE plain=0').map((a) => ({ ...a, jobs: usesModel(parse(a.models), modelId) })).filter((a) => a.jobs.length);

export async function library(userId) {
  rememberAll(); const installed = []; const have = config.library; const coming = config.downloads; // read together, so that a model that is just done is always on one of the two
  for (const m of have) {
    const own = agentsWith(m.id).filter((a) => a.user_id === userId).map((a) => a.name);
    installed.push({ id: m.id, kind: m.kind, name: m.settings.name || basename(m.settings.model), bytes: (await Promise.all(filesOf(m.settings).map(size))).reduce((a, b) => a + b, 0), active: active(m), missing: !existsSync(m.settings.model), ours: m.settings.model.startsWith(MODELS + sep), used: config.advanced ? [...usesModel(config.uses, m.id).map((j) => WHERE[j]), ...own] : [] });
  }
  const there = new Set(have.map((m) => basename(m.settings.model))); const offered = [];
  for (const [pack, p] of Object.entries(PACKS)) if (runs(p) && !there.has(basename(settingsOf(p).model)) && !coming.some((d) => d.pack === pack)) offered.push({ id: pack, kind: p.kind, name: p.name, gb: p.gb, ...await fit(p.gb, p.needs) });
  return { kinds: KINDS, installed, offers: offered, downloads: coming.map(shown), memoryGB, freeGB: Math.round(await freeGB()), keepFreeGB: config.keepFreeGB };
}

// ---- Downloads
let now = null; // { id, done, total, step, stop, marks }
const put = (key, patch) => saveConfig({ downloads: config.downloads.map((d) => d.id === key ? { ...d, ...patch } : d) });
const packOf = (d) => d.pack ? PACKS[d.pack] : { kind: 'chat', name: d.name, repo: d.repo, folder: d.repo.replace('/', '--'), model: d.file, mmproj: d.mmproj, parts: partsOf(d.file).slice(1), set: { context: 32768, args: ['--cache-ram', '1024'], template: { enable_thinking: false }, thinkTemplate: { enable_thinking: true } } };
function shown(d) {
  const on = now?.id === d.id && d.state === 'on' ? now : null; const done = on ? on.done : d.done || 0; const total = on?.total || d.total || 0; let speed = 0;
  if (on?.marks.length > 1) { const [a, b] = [on.marks[0], on.marks.at(-1)]; speed = Math.max(0, (b.done - a.done) / Math.max(0.2, (b.at - a.at) / 1000)); }
  return { id: d.id, kind: packOf(d)?.kind || 'chat', name: d.name, state: on ? on.step : d.state === 'on' ? 'waiting' : d.state, done, total, speed: Math.round(speed), left: speed && total > done ? Math.round((total - done) / speed) : 0, error: d.error || '' };
}
export const downloading = () => !!now;
async function next() {
  if (now || installing()) return; const d = config.downloads.find((x) => ['waiting', 'on'].includes(x.state)); if (!d) return;
  const w = now = { id: d.id, done: 0, total: 0, step: 'starting', stop: new AbortController(), marks: [] }; const { signal } = w.stop;
  try {
    const pack = packOf(d); if (!pack) throw new Error('This model is no longer offered.');
    put(d.id, { state: 'on', error: '' }); told(); const jobs = await jobsFor([pack]); await room(jobs); signal.throwIfAborted();
    w.total = jobs.reduce((n, j) => n + j.file.size, 0); w.step = 'on'; put(d.id, { total: w.total, files: jobs.map((j) => relative(MODELS, j.to)) }); told();
    let here = 0; // what was there already says nothing about the speed
    for (const j of jobs) {
      let first = true;
      await download(j.pack.repo, j.file, j.to, (n) => {
        w.done += n; if (first) { first = false; here += n; } const at = Date.now(); const last = w.marks.at(-1);
        if (!last || at - last.at > 500) { w.marks.push({ at, done: w.done - here }); while (w.marks.length > 12) w.marks.shift(); }
        if (w.done >= w.total) w.step = 'finishing';
      }, signal);
    }
    w.step = 'finishing'; const settings = settingsOf(pack, await toolFor(pack, signal)); signal.throwIfAborted();
    const empty = !has(pack.kind); remember(pack.kind, settings, d.pack ? { pack: d.pack, repo: pack.repo } : { repo: d.repo });
    saveConfig({ downloads: config.downloads.filter((x) => x.id !== d.id) });
    if (empty) { saveConfig({ local: { [pack.kind]: settings } }); if (pack.kind === 'chat') await firstChat(); }
  } catch (e) { if (config.downloads.some((x) => x.id === d.id)) put(d.id, { done: w.done, ...(!signal.aborted && { state: 'failed', error: String(e.message || e).slice(0, 300) }) }); }
  now = null; w.over?.(); told(); next();
}
export const resumeDownloads = () => { rememberAll(); next(); };
const the = (c) => config.downloads.find((d) => d.id === c.params.id) || fail(404, 'That download is gone.');
async function halt(d) { if (now?.id !== d.id) return; const w = now; const over = new Promise((ok) => { w.over = ok; }); w.stop.abort(); await over; }

// ---- A model of your own choice from Hugging Face
export function repoOf(text) {
  let t = String(text || '').trim(); let file = '';
  if (/^[a-z]+:\/\//i.test(t)) { let u; try { u = new URL(t); } catch { fail(400, 'That is not an address.'); } if (u.protocol !== 'https:' || u.hostname !== 'huggingface.co' || u.port || u.username) fail(400, 'Only models from https://huggingface.co can be added.'); const p = decodeURIComponent(u.pathname).split('/').filter(Boolean); t = p.slice(0, 2).join('/'); if (['blob', 'resolve'].includes(p[2])) file = p.slice(4).join('/'); }
  if (!/^[\w-][\w.-]{0,95}\/[\w-][\w.-]{0,95}$/.test(t) || t.includes('..')) fail(400, 'Write it as maker/model, the way Hugging Face shows it.'); return { repo: t, file };
}
async function hub(asked) {
  const { repo, file } = repoOf(asked); const list = (await listing(repo).catch((e) => fail(400, e.status ? e.message : 'Hugging Face can not be reached right now.'))).filter((f) => /\.gguf$/i.test(f.path)); const eyes = list.filter((f) => /mmproj/i.test(f.path)); const models = [];
  for (const f of list) {
    if (/mmproj|imatrix/i.test(f.path)) continue; const m = PART.exec(f.path); if (m && Number(m[1]) !== 1) continue;
    const parts = partsOf(f.path).map((p) => list.find((x) => x.path === p)); if (parts.some((p) => !p)) continue;
    models.push({ file: f.path, name: basename(f.path).replace(PART, '').replace(/\.gguf$/i, ''), bytes: parts.reduce((n, p) => n + p.size, 0) });
  }
  if (!models.length) fail(400, 'This page has no model files that run here. Look for a version with GGUF in its name.');
  const sees = eyes.find((f) => /bf16/i.test(f.path)) || eyes.find((f) => /f16/i.test(f.path)) || eyes.find((f) => /q8/i.test(f.path)) || eyes[0]; const extra = sees?.size || 0;
  return { repo, file, mmproj: sees?.path || '', models: await Promise.all(models.sort((a, b) => a.bytes - b.bytes).slice(0, 80).map(async (m) => ({ ...m, bytes: m.bytes + extra, ...await fit((m.bytes + extra) / GB) }))) };
}

const mine = (c) => config.library.find((m) => m.id === c.params.id) || fail(404, 'That model is not installed.');
// Only what Qowdi downloaded itself, and nothing another model still needs
function clear(paths) {
  let root; try { root = realpathSync(MODELS); } catch { return; }
  const keep = [...config.library.flatMap((m) => filesOf(m.settings)), ...Object.values(config.local).filter((s) => s?.model).flatMap(filesOf), ...config.downloads.flatMap((d) => (d.files || []).map((f) => join(MODELS, f)))].map((p) => { try { return realpathSync(p); } catch { return resolve(p); } });
  for (const p of paths) {
    let real; try { real = realpathSync(p); } catch { try { real = join(realpathSync(dirname(p)), basename(p)); } catch { continue; } } if (!real.startsWith(root + sep) || keep.some((k) => overlap(k, real))) continue;
    rmSync(real, { recursive: true, force: true }); for (let up = dirname(real); up.startsWith(root + sep); up = dirname(up)) try { rmdirSync(up); } catch { break; }
  }
}

export const libraryApi = {
  async 'GET /api/library'(c) { c.send(200, await library(c.user.id)); },
  async 'POST /api/library/switch'(c) {
    const b = await c.json(); rememberAll(); const m = config.library.find((x) => x.id === b.id) || fail(404, 'That model is not installed.'); if (!existsSync(m.settings.model)) fail(409, 'The files of this model are gone. Delete it from the list and download it again.');
    if (!active(m)) { saveConfig({ local: { [m.kind]: m.settings } }); changed(m.kind).catch((e) => console.error(e.message)); told(); } c.send(200, await library(c.user.id));
  },
  async 'DELETE /api/library/:id'(c) {
    rememberAll(); const m = mine(c); if (active(m)) fail(409, 'This model is in use. Choose another one first.');
    const jobs = usesModel(config.uses, m.id); const agents = agentsWith(m.id);
    if (config.advanced && jobs.length) fail(409, `${WHERE[jobs[0]]} use${/s$/.test(WHERE[jobs[0]]) ? '' : 's'} this model. Choose another one there first.`);
    if (config.advanced && agents.length) fail(409, `${agents.find((a) => a.user_id === c.user.id)?.name || 'An agent of someone else'} uses this model. Choose another one there first.`);
    if (!await unload(m.kind, m.settings)) fail(409, 'This model is answering right now. Try again in a moment.');
    // Choices nobody can see while the advanced settings are off go back to the usual ones.
    if (jobs.length) saveConfig({ uses: Object.fromEntries(jobs.map((j) => [j, null])) });
    for (const a of agents) run('UPDATE agents SET models=? WHERE id=?', JSON.stringify(Object.fromEntries(Object.entries(parse(a.models)).filter(([j]) => !a.jobs.includes(j)))), a.id);
    run("UPDATE threads SET model='' WHERE provider='local' AND model=?", m.id);
    saveConfig({ library: config.library.filter((x) => x.id !== m.id) }); clear(filesOf(m.settings)); told(); c.send(200, await library(c.user.id));
  },
  async 'GET /api/library/hub'(c) { c.send(200, await hub(c.query.get('repo'))); },
  async 'POST /api/library/downloads'(c) {
    const b = await c.json(); let d;
    if (b.pack) { const p = Object.hasOwn(PACKS, b.pack) ? PACKS[b.pack] : fail(404, 'That model is not offered.'); if (!runs(p)) fail(400, 'That model does not run on this computer.'); d = { pack: b.pack, name: p.name, total: Math.round(p.gb * GB) }; const f = await fit(p.gb, p.needs); if (f.fits === 'no') fail(409, f.why); }
    else { const h = await hub(b.repo); const m = h.models.find((x) => x.file === b.file) || fail(404, 'That file is not there.'); if (m.fits === 'no') fail(409, m.why); d = { repo: h.repo, file: m.file, mmproj: h.mmproj, name: m.name, total: m.bytes }; }
    rememberAll(); const to = settingsOf(packOf(d)).model; if (config.library.some((m) => m.settings.model === to && existsSync(to))) fail(409, 'That model is already installed.'); if (config.downloads.some((x) => settingsOf(packOf(x)).model === to)) fail(409, 'That model is already coming in.');
    saveConfig({ downloads: [...config.downloads, { id: id(), ...d, state: 'waiting', done: 0, error: '' }] }); next(); told(); c.send(200, await library(c.user.id));
  },
  async 'PATCH /api/library/downloads/:id'(c) {
    const d = the(c); const { state } = await c.json(); if (!['paused', 'on'].includes(state)) fail(400, 'Unknown choice.');
    if (state === 'paused') { put(d.id, { state: 'paused' }); await halt(d); } else if (now?.id !== d.id) { put(d.id, { state: 'waiting', error: '' }); next(); } told(); c.send(200, await library(c.user.id));
  },
  async 'DELETE /api/library/downloads/:id'(c) {
    const d = the(c); saveConfig({ downloads: config.downloads.filter((x) => x.id !== d.id) }); await halt(d); const files = (now?.id === d.id ? [] : d.files || []).map((f) => join(MODELS, f));
    clear(files.flatMap((f) => [`${f}.part`, f])); told(); c.send(200, await library(c.user.id));
  },
};
