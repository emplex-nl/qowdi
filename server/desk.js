// Server access: an agent its owner gave this whole computer. Files anywhere, commands without a fence, and on a Mac the screen, the mouse and the keys.
// It is off for every agent. Only the page of the agent can switch it on, and everything here reads that from the database each time, so off is off at once.
import { execFile } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { HOME, dir } from './config.js';
import { all, get, id, now, run } from './db.js';
import { MAC } from './desk-mac.js';
import { saveFile } from './files.js';
import { sizeOf } from './pixels.js';
import { command, macScript } from './shell.js';
import { fromStrangers } from './uses.js';

const mac = process.platform === 'darwin';
// Work the user is behind: not what came in by mail, from an automation or through an API key, and not a check that may only look.
export const clean = ({ thread, readOnly, meta }) => !readOnly && !meta?.keyId && (thread.server === undefined || !!thread.server) && !fromStrangers(thread) && thread.kind !== 'code';
export const mayServer = (c) => !!c.agent?.id && clean(c) && !!get('SELECT 1 FROM agents WHERE id=? AND plain=0 AND server=1', c.agent.id);

// Files. A path can be anywhere; without a start it is in the work folder.
const real = (p) => { const rest = []; for (let at = p; ;) { try { return join(realpathSync(at), ...rest); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e; if (lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('That path is a link to something that does not exist.'); rest.unshift(basename(at)); at = dirname(at); } } };
const within = (p, root) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
function at(cwd, path = '.') {
  const s = String(path || '.'); const base = realpathSync(cwd); const p = real(s === '~' || s.startsWith('~/') ? join(homedir(), s.slice(1)) : resolve(base, s));
  // A slip here would break the app itself, so its own folder is not for the file tools.
  if (within(p, real(HOME)) && !within(p, base)) throw new Error('That is the folder where Qowdi keeps its own data. Leave it alone.');
  return { p, base, name: within(p, base) ? relative(base, p) || '.' : p };
}
const MAX = 1_000_000;
async function calmly(fn) {
  try { return await fn(); } catch (e) {
    if (['ENOENT', 'ENOTDIR'].includes(e.code)) throw new Error('There is no such file or folder.'); if (e.code === 'EISDIR') throw new Error('That is a folder, not a file.');
    if (['EPERM', 'EACCES'].includes(e.code)) throw new Error(`This computer does not allow that here.${mac ? ' When it is a folder of the user, such as Documents or Desktop, they can allow it in System Settings, Privacy & Security, Full Disk Access, for the program node.' : ''}`); throw e;
  }
}
async function text(p) { const s = await stat(p); if (!s.isFile()) throw new Error('That is not a file.'); if (s.size > MAX) throw new Error('That file is too large to read. Use a command such as head or grep.'); const b = await readFile(p); if (b.includes(0)) throw new Error('That is not a text file.'); return b.toString(); }
const SKIP = new Set(['node_modules', '.git', '.next', 'DerivedData', '.venv', '__pycache__']);
async function walk(top, limit, shown) {
  const out = []; const queue = [top]; const until = now() + 10_000; const own = real(HOME);
  while (queue.length && out.length < limit && now() < until) {
    const d = queue.shift(); let list; try { list = await readdir(d, { withFileTypes: true }); } catch (e) { if (d === top) throw e; continue; }
    for (const e of list.sort((a, b) => a.name.localeCompare(b.name))) { const p = join(d, e.name); if (SKIP.has(e.name) || e.isSymbolicLink() || p === own && top !== own) continue; if (e.isDirectory()) queue.push(p); else if (e.isFile() && out.length < limit) out.push(shown(p)); }
  }
  return out;
}
const wide = {
  async list(cwd, { path, limit }) {
    const { p, base } = at(cwd, path); const shown = (x) => within(x, base) ? relative(base, x) : x;
    if (limit || within(p, base)) return walk(p, Math.min(2000, Number(limit) || 400), shown);
    const list = (await readdir(p, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name)); return [...list.slice(0, 600).map((e) => join(p, e.name) + (e.isDirectory() ? '/' : '')), ...(list.length > 600 ? [`[${list.length} in total]`] : [])];
  },
  async read(cwd, { path }) { const { p, name } = at(cwd, path); return { path: name, text: await text(p) }; },
  async check(cwd, { path }) { const { p, name } = at(cwd, path); return { path: name, exists: !!await stat(p).catch(() => null) }; },
  async write(cwd, { path, text: t }) { const { p } = at(cwd, path); await mkdir(dirname(p), { recursive: true }); await writeFile(p, String(t)); return { ok: true }; },
  async search(cwd, { text: q, path }) {
    const { p, base } = at(cwd, path); const hits = []; if (!q) return hits; const until = now() + 20_000; const files = (await stat(p)).isFile() ? [p] : await walk(p, 4000, (x) => x);
    for (const f of files) { if (hits.length >= 80 || now() > until) break; let t; try { t = await text(f); } catch { continue; } if (t.includes(q)) t.split('\n').forEach((l, i) => { if (hits.length < 80 && l.includes(q)) hits.push(`${within(f, base) ? relative(base, f) : f}:${i + 1}: ${l.replace(/\s+/g, ' ').trim().slice(0, 200)}`); }); } return hits;
  },
  run: (cwd, { command: line, timeout }, { signal } = {}) => command(cwd, String(line), { signal, free: true, timeout: Math.min(600_000, Math.max(1000, Number(timeout) || 120_000)) }),
};
// The usual hands, and the long ones for as long as the switch is on.
const workOf = (c) => c.thread.cwd || dir('work', c.agent.id);
export function reach(ctx, usual) {
  const cwd = workOf(ctx); const out = { ...usual }; for (const [k, f] of Object.entries(wide)) out[k] = (args = {}, more) => mayServer(ctx) ? calmly(() => f(cwd, args, more)) : usual[k](args, more); return out;
}

// The screen. A picture goes along at a size a model can read, and what is clicked is counted in that picture.
const WIDE = 1400; const KEEP_DAYS = 7;
const ask = async (q, signal) => { const r = await macScript(MAC, q, { signal }); if (r.error) throw new Error(r.error); return r; };
const file = (bin, args, signal) => new Promise((ok, no) => execFile(bin, args, { signal, timeout: 20_000 }, (e, out) => e ? no(e) : ok(out)));
async function picture(args, signal) {
  const path = join(tmpdir(), `qowdi-${id()}.jpg`);
  try { await file('/usr/sbin/screencapture', ['-x', '-t', 'jpg', ...args, path], signal); const big = sizeOf(await readFile(path)); if (big && Math.max(...big) > WIDE) await file('/usr/bin/sips', ['-Z', String(WIDE), '-s', 'formatOptions', '70', path], signal); const bytes = await readFile(path); return { bytes, size: sizeOf(bytes) }; }
  catch (e) { if (signal?.aborted) throw e; return null; } finally { await rm(path, { force: true }); }
}
const seen = new Map(); // agent -> what it looked at last
const quote = (t) => `“${t}”`;
async function look(c, { app } = {}) {
  let r = await ask({ do: 'look', ...(app && { app: String(app) }) }, c.signal); if (!app && !r.locked && r.none) r = await ask({ do: 'look', whole: true }, c.signal);
  const shot = r.screen && !r.none && (r.whole || r.id) ? await picture(r.whole ? ['-m'] : ['-o', '-l', String(r.id)], c.signal) : null; const size = shot?.size || [r.w || 0, r.h || 0]; const scale = size[0] / (r.w || 1) || 1;
  seen.set(c.agent.id, { ...r, scale });
  if (shot) c.sight?.(await saveFile(c.agent.user_id, { name: `${r.app || 'Screen'}.jpg`, bytes: shot.bytes, source: 'desktop' }), shot.bytes);
  const px = (k) => `${Math.round((k.x - r.x + k.w / 2) * scale)},${Math.round((k.y - r.y + k.h / 2) * scale)}`;
  return [r.none ? r.app ? `${r.app} has no window open.` : 'No window is open.' : r.whole ? 'This is the whole screen.' : `This is ${r.app}${r.title ? `, window ${quote(r.title)}` : ''}.`,
    shot && `The picture is ${size[0]} by ${size[1]}. x and y in the other desktop tools are places in this picture.`,
    !r.screen && 'There is no picture, because macOS does not let Qowdi see the screen yet. The user can allow it on the page of this agent, under Server access.',
    !r.control && 'The controls are not listed, because macOS does not let Qowdi control this computer yet. The user can allow it on the page of this agent, under Server access.',
    r.locked && 'The screen of this computer is locked. You can look at windows and open apps, but clicking and typing only work after the user unlocks it. Files and commands work as always.',
    r.controls?.length && `Controls, as number, kind, name, value and place:\n${r.controls.map((k, i) => `${i + 1}. ${k.kind} ${quote(k.label)}${k.value && k.value !== k.label ? ` = ${quote(k.value)}` : ''} at ${px(k)}`).join('\n')}`,
    r.windows?.length && `Open windows, front first:\n${r.windows.map((w) => `- ${w}`).join('\n')}`,
    r.none && r.apps?.length && `Running apps: ${r.apps.join(', ')}`].filter(Boolean).join('\n\n');
}
const last = (c) => { const s = seen.get(c.agent.id); if (!s || s.none) throw new Error('Look first, with desktop_look.'); return s; };
const control = (c, n) => { const k = last(c).controls[Number(n) - 1]; if (!k) throw new Error('There is no control with that number. Look again with desktop_look.'); return { pid: last(c).pid, n: Number(n), role: k.role, label: k.label }; };
const spot = (c, x, y) => { const s = last(c); if (![x, y].every((v) => Number.isFinite(Number(v)))) throw new Error('Give the number of a control, or x and y.'); const p = { x: s.x + Number(x) / s.scale, y: s.y + Number(y) / s.scale }; if (p.x < s.x - 1 || p.y < s.y - 1 || p.x > s.x + s.w + 1 || p.y > s.y + s.h + 1) throw new Error('That place is outside the picture.'); return p; };
const target = (c, a) => { const k = a.control !== undefined && seen.get(c.agent.id)?.controls?.[Number(a.control) - 1]; return k ? quote(k.label || k.kind) : a.control !== undefined ? `control ${a.control}` : 'a place on the screen'; };
const where = (c) => { const s = seen.get(c.agent.id); return s?.app ? ` in ${s.app}` : ''; };
const BUY = /\b(buy|pay|purchase|place (your )?order|order now|check ?out|subscribe|confirm (and|&) pay|betaal|betalen|bestel|bestellen|afrekenen|koop|kopen|kup|kupuję|zapłać|zamów|zamawiam|kaufen|bezahlen|bestellen|acheter|payer|comprar|pagar|acquista|paga)\b/i;
const S = (description, extra) => ({ type: 'string', description, ...extra }); const N = (description) => ({ type: 'integer', description }); const schema = (properties, required = []) => ({ type: 'object', properties, required });
const short = (s, n = 60) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
// After something was done it looks by itself, so the next step starts from what is really there.
export const desktopTools = (outside) => {
  const done = async (c, q, wait = 500) => { await ask(q, c.signal); await new Promise((ok) => setTimeout(ok, wait)); const s = seen.get(c.agent.id); return `Done. Now:\n${outside(await look(c, { app: s?.whole ? '' : s?.app }).catch((e) => e.message))}`; };
  const all = {
    desktop_look: { about: 'See the desktop of the server computer: a picture of the window of an app, its numbered controls and the list of open windows. Look before you click or type, and again when something changed.', schema: schema({ app: S('Name of an open app. Leave out for what is in front') }), title: (a) => `Looked at ${short(a.app) || 'the screen'}`, run: async (c, a) => outside(await look(c, a)) },
    desktop_open: { about: 'Open an app, a file, a folder or a web address on the desktop of the server computer.', schema: schema({ what: S('Name of an app, a path or an address') }, ['what']), title: (a) => `Open ${short(a.what)}`, async run(c, a) {
      const w = String(a.what).trim(); if (!w || w.startsWith('-')) throw new Error('Say what to open.'); const path = /^(~|\/|\.)/.test(w); const args = path ? [at(workOf(c), w).p] : /^[a-z][\w+.-]*:/i.test(w) ? [w] : ['-a', w];
      await file('/usr/bin/open', args, c.signal).catch((e) => { throw new Error(c.signal?.aborted ? 'Stopped.' : `That could not be opened. ${String(e.message).split('\n').slice(1).join(' ').trim()}`); }); await new Promise((ok) => setTimeout(ok, 1500)); return `Opened. Now:\n${outside(await look(c, { app: args[0] === '-a' ? w.replace(/\.app$/, '') : '' }).catch((e) => e.message))}`; } },
    desktop_click: { about: 'Click something on the desktop of the server computer: a numbered control from desktop_look, or a place in its picture. Prefer the number.', schema: schema({ control: N('Number of the control'), x: N('Place in the picture, from the left'), y: N('Place in the picture, from the top'), button: S('Mouse button', { enum: ['left', 'right'] }), times: N('2 for a double click'), to_x: N('To drag: where to let go, from the left'), to_y: N('To drag: where to let go, from the top'), purpose: S('Why, in a few words') }),
      title: (a, c) => `${a.to_x !== undefined ? 'Drag' : a.button === 'right' ? 'Right-click' : a.times > 1 ? 'Double-click' : 'Click'} ${target(c, a)}${where(c)}`, still: (a, c) => `${seen.get(c.agent.id)?.pid} ${target(c, a)}`,
      // Money has a switch of its own.
      always: (c, a) => BUY.test(target(c, a)), detail: (a) => ({ note: a.purpose }),
      run(c, a) { const more = { button: a.button === 'right' ? 'right' : 'left', times: Math.min(3, Math.max(1, Number(a.times) || 1)) }; if (a.control !== undefined && a.to_x === undefined) return done(c, { do: 'press', ...control(c, a.control), ...more }); let from; if (a.control !== undefined) { control(c, a.control); const k = last(c).controls[a.control - 1]; from = { x: k.x + k.w / 2, y: k.y + k.h / 2 }; } else from = spot(c, a.x, a.y); const to = a.to_x !== undefined && spot(c, a.to_x, a.to_y); return done(c, { do: 'mouse', pid: last(c).pid, ...from, ...more, ...(to && { toX: to.x, toY: to.y }) }); } },
    desktop_type: { about: 'Type text in the app you looked at last. Never type passwords or card numbers.', schema: schema({ text: S('What to type. A new line presses Enter'), control: N('Number of the field. Leave out to type where the cursor is'), clear: { type: 'boolean', description: 'Replace what is in the field' } }, ['text']), title: (a, c) => `Type ${quote(short(a.text))}${where(c)}`, run: (c, a) => done(c, { do: 'type', pid: last(c).pid, text: String(a.text).slice(0, 5000), clear: a.clear === true, ...(a.control !== undefined && control(c, a.control)) }) },
    desktop_keys: { about: 'Press keys in the app you looked at last, such as enter, esc, cmd+s or ctrl+tab. Put a space between keys that come after each other.', schema: schema({ keys: S('The keys') }, ['keys']), title: (a, c) => `Press ${short(a.keys)}${where(c)}`, run: (c, a) => done(c, { do: 'keys', pid: last(c).pid, keys: String(a.keys).slice(0, 200) }) },
    desktop_scroll: { about: 'Scroll in the window you looked at last.', schema: schema({ lines: N('How far: 10 is about half a page. Below zero goes up'), x: N('Place in the picture, from the left. Leave out for the middle'), y: N('Place in the picture, from the top') }, ['lines']), title: (a, c) => `Scroll${where(c)}`, run(c, a) { const s = last(c); const p = a.x !== undefined ? spot(c, a.x, a.y) : { x: s.x + s.w / 2, y: s.y + s.h / 2 }; return done(c, { do: 'scroll', pid: s.pid, ...p, lines: Math.max(-200, Math.min(200, Math.round(Number(a.lines)) || 10)) }); } },
  };
  for (const t of Object.values(all)) Object.assign(t, { access: 'ask', desk: true }); return all;
};
// What the same tools are called for an agent with this whole computer
export const WIDER = {
  list_files: { about: 'List files. In the work folder all of them; anywhere else on this computer what is directly in that folder.' }, read_file: { about: 'Read a text file, anywhere on this computer, with line numbers.' },
  search_files: { about: 'Find text in files, in the work folder or in a folder you name. For the whole computer use run_command with mdfind or grep.' }, find_files: { about: 'Find files by name, in the work folder or in a folder you name. Use * for any part. For the whole computer use run_command with mdfind -name or find.' },
  write_file: { about: 'Create a file or replace a whole file, anywhere on this computer.' }, edit_file: { about: 'Replace one exact piece of text in a file, anywhere on this computer. The old text must occur once.' },
  run_command: { about: 'Run a shell command on this computer, as the user who runs Qowdi and without a fence. It starts in your work folder.', more: { seconds: N('How long it may take, 120 when left out and 600 at most') } },
};
const MACHINE = new Set([...Object.keys(WIDER), 'control_mac']);
export const isMachine = (tool) => !!tool.desk || !!tool.pc || MACHINE.has(tool.name);
export const SERVER_LINE = (user) => `${user} gave you server access: this whole computer, not only your work folder. Files anywhere, commands without a fence${mac ? ', and the desktop with the desktop_ tools' : ''}. Nobody is asked before each step, so be careful: look before you change, keep a copy of what matters before you replace it, and stay with what was asked. Ask first before you delete or overwrite something of the user that they did not name, send something to other people, or change settings of the system. Stay out of the folder ${HOME}, apart from your work folder; Qowdi itself lives there.${mac ? ' Prefer files, commands and control_mac; use the screen when there is no other way.' : ''}`;

// For the page of the agent: is it on, and what does macOS still keep closed?
export async function deskState(agent, prompt) {
  const on = !!agent.server; if (!mac) return { on, mac: false };
  try { const { screen, control, locked } = await ask({ do: prompt ? 'ask' : 'state' }); return { on, mac: true, screen, control, locked }; } catch (e) { console.error('Looking at the permissions of macOS failed:', e.message); return { on, mac: true }; }
}
// Pictures of a screen can show anything, so they do not stay.
export async function oldScreens() { for (const f of all("SELECT id,path FROM files WHERE source='desktop' AND created<?", now() - KEEP_DAYS * 86400_000)) { run('DELETE FROM files WHERE id=?', f.id); await rm(f.path, { force: true }); } }
