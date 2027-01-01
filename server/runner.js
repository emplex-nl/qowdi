// What an agent does in a project folder: look at files, change them, run commands and apps.
// It knows nothing of the server, so it runs the same way on the computer with Qowdi and on your own (see link.js).
import { execFile } from 'node:child_process';
import { constants, lstatSync, realpathSync } from 'node:fs';
import { mkdir, open, readdir, readFile, stat } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { command, endTerminal, resize, spawnApp, spawnTerminal, tools } from './shell.js';

export const looksSecret = (p) => /(^|[\\/])(\.env(\..+)?|.*\.pem|id_[a-z0-9]+|\.netrc|credentials(\.json)?|secrets?\.json)$/i.test(p) && !/\.example$/.test(p);
// Resolve a path inside a root. Symlinks that lead outside, or nowhere yet, are refused.
export function inside(root, path = '.') {
  const base = realpathSync(root); const wanted = resolve(base, String(path));
  const ok = (p) => p === base || p.startsWith(base + sep);
  if (!ok(wanted)) throw new Error('That path is outside the project folder.');
  let probe = wanted; const rest = [];
  for (;;) { try { const real = join(realpathSync(probe), ...rest); if (!ok(real)) throw new Error('That path leads outside the project folder.'); return real; } catch (e) { if (e.code !== 'ENOENT') throw e; if (lstatSync(probe, { throwIfNoEntry: false })) throw new Error('That path is a link to something that does not exist.'); rest.unshift(basename(probe)); probe = dirname(probe); } }
}
// Never writes through a link, not even one that appeared after the check.
async function writeInside(path, text) { const f = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW || 0), 0o644); try { await f.writeFile(text); } finally { await f.close(); } }
const rel = (root, path) => relative(realpathSync(root), path) || '.';

// These look at where a path really ends up, not at how it was written.
function notSecret(path) { if (looksSecret(path)) throw new Error('That file may hold secrets, so it is closed to agents.'); }
function editable(cwd, path) { const p = inside(cwd, path); const r = rel(cwd, p); if (/(^|[\\/])\.git([\\/]|$)/i.test(r)) throw new Error('Files inside .git are closed to agents.'); notSecret(r); return p; }
const info = async (path) => { try { return await stat(path); } catch (e) { if (['ENOENT', 'ENOTDIR'].includes(e.code)) throw new Error('There is no such file.'); throw e; } };
async function text(path, max = 1_000_000) { const s = await info(path); if (!s.isFile()) throw new Error('That is not a file.'); if (s.size > max) throw new Error('That file is too large to read.'); const b = await readFile(path); if (b.includes(0)) throw new Error('That is not a text file.'); return b.toString(); }

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'DerivedData', '.venv', 'target', '__pycache__']);
async function walk(root, path = '.', limit = 400) {
  const out = []; const top = inside(root, path); if (!(await info(top)).isDirectory()) throw new Error('That is not a folder.'); const queue = [top];
  while (queue.length && out.length < limit) {
    const d = queue.shift(); let list; try { list = await readdir(d, { withFileTypes: true }); } catch (e) { if (d === top) throw e; continue; }
    for (const e of list.sort((a, b) => a.name.localeCompare(b.name))) {
      if (SKIP.has(e.name) || e.isSymbolicLink()) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) queue.push(p); else if (e.isFile() && out.length < limit) out.push(rel(root, p));
    }
  }
  return out;
}
const STARTS = ['package.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'index.html'];
export const SLICE = 1_000_000;

// Every one gets the project folder first. What comes back is plain data.
export const ops = {
  list: (cwd, { path, limit }) => walk(cwd, path || '.', Math.min(2000, Number(limit) || 400)),
  async read(cwd, { path, max }) { const p = inside(cwd, path); notSecret(rel(cwd, p)); return { path: rel(cwd, p), text: await text(p, Math.min(1_000_000, Number(max) || 1_000_000)) }; },
  async check(cwd, { path }) { const p = editable(cwd, path); return { path: rel(cwd, p), exists: !!await stat(p).catch(() => null) }; },
  async write(cwd, { path, text: t }) { const p = editable(cwd, path); await mkdir(dirname(p), { recursive: true }); await writeInside(p, String(t)); return { ok: true }; },
  async search(cwd, { text: q, path }) { const hits = []; if (!q) return hits; for (const p of await walk(cwd, path || '.', 2000)) { if (looksSecret(p)) continue; let t; try { t = await text(inside(cwd, p)); } catch { continue; } t.split('\n').forEach((l, i) => { if (hits.length < 80 && l.includes(q)) hits.push(`${p}:${i + 1}: ${l.replace(/\s+/g, ' ').trim().slice(0, 200)}`); }); if (hits.length >= 80) break; } return hits; },
  run: (cwd, { command: line, timeout }, { signal } = {}) => command(cwd, String(line), { signal, timeout: Math.min(600_000, Number(timeout) || 120_000) }),
  // What could be started here: the files that say so, here and one folder down.
  async peek(cwd) {
    const dirs = ['.']; try { for (const e of await readdir(cwd, { withFileTypes: true })) if (e.isDirectory() && !/^(\.|node_modules$)/.test(e.name) && dirs.length < 41) dirs.push(e.name); } catch { return []; }
    return (await Promise.all(dirs.map(async (d) => {
      const has = (await Promise.all(STARTS.map(async (f) => { try { return (await stat(inside(cwd, join(d, f)))).isFile() && f; } catch { return false; } }))).filter(Boolean); let scripts = [];
      if (has.includes('package.json')) try { scripts = Object.entries(JSON.parse(await text(inside(cwd, join(d, 'package.json')))).scripts || {}).filter(([, v]) => typeof v === 'string').map(([k]) => k); } catch { /* not readable */ }
      return { dir: d, has, scripts };
    }))).filter((d) => d.has.length);
  },
  // A piece of a file for the preview of a plain page. Nothing when it is not there or not for showing.
  async bytes(cwd, { root, path, from = 0, to = SLICE }) {
    let f; try { const top = inside(cwd, root); const real = inside(top, `.${path}`); if (looksSecret(real) || /[\\/]\.git([\\/]|$)/i.test(rel(cwd, real)) || !(await stat(real)).isFile()) return null; f = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW || 0)); } catch { return null; }
    try { const { size } = await f.stat(); const b = Buffer.alloc(Math.max(0, Math.min(SLICE, to - from, size - from))); const { bytesRead } = await f.read(b, 0, b.length, from); return { size, data: b.subarray(0, bytesRead) }; } finally { await f.close(); }
  },
};

const freePort = () => new Promise((ok, no) => { const s = createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const ask = (bin, args) => new Promise((ok) => execFile(bin, args, { timeout: 5000 }, (e, out) => ok(out || '')));
// A program that keeps running. Tells what it prints and when it ends; `ports` are the ones that belong to it and to nobody else.
export async function launch(cwd, line, { log, exit }) {
  const want = await freePort(); await tools(); const child = spawnApp(cwd, line, { PORT: String(want), HOST: '127.0.0.1', BROWSER: 'none' }); let on = true;
  const halt = () => { if (!on) return; on = false; const { pid } = child; if (!pid) return; try { process.kill(-pid, 'SIGTERM'); } catch { /* gone */ } setTimeout(() => { try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ } }, 1500); };
  child.stdout.on('data', (d) => log(String(d))); child.stderr.on('data', (d) => log(String(d)));
  child.once('error', (e) => { log(e.message); if (on) { on = false; exit(1); } }); child.once('exit', (code) => { if (!on) return; halt(); exit(code ?? 1); });
  return {
    pid: child.pid, want, halt, now: () => { on = false; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } },
    async ports() {
      if (process.platform !== 'darwin') return await new Promise((ok) => { const s = connect(want, '127.0.0.1', () => { s.destroy(); ok([{ host: '127.0.0.1', port: want }]); }); s.once('error', () => ok([])); });
      const out = await ask('/usr/sbin/lsof', ['-nP', '-a', '-g', String(child.pid), '-iTCP', '-sTCP:LISTEN', '-Fn']); const seen = new Map();
      for (const m of out.matchAll(/^n(.+):(\d+)$/gm)) if (!seen.has(m[2]) || m[1] !== '[::1]') seen.set(m[2], { host: m[1] === '[::1]' ? '::1' : '127.0.0.1', port: Number(m[2]) });
      return [...seen.values()];
    },
  };
}
// A shell you type in yourself. `log` gets what is on its screen, as it comes.
export function terminal(cwd, size, { log, exit }) {
  const child = spawnTerminal(cwd, size); let tty = ''; let head = ''; let on = true; const words = new StringDecoder('utf8');
  // What you type before the shell is there waits, so it does not show twice.
  let early = []; let soon; const shown = (s) => { log(s); if (early && !soon) soon = setTimeout(() => { const all = early; early = null; for (const t of all) if (on) child.stdin.write(t); }, 80); };
  const hear = (d) => { let s = words.write(d); if (!tty) { head += s; const m = /^\s*(\/dev\/[\w/]+)\r?\n/.exec(head); if (!m) { if (head.length > 2000) { tty = '?'; shown(head); } return; } tty = m[1]; s = head.slice(m[0].length); } if (s) shown(s); };
  child.stdout.on('data', hear); child.stderr.on('data', hear); child.stdin.on('error', () => {});
  const end = (code) => { if (!on) return; on = false; exit(code ?? 1); }; child.once('error', (e) => { log(e.message); end(1); }); child.once('exit', (code) => { clear(); end(code); });
  const clear = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } };
  const halt = () => { if (!on) return; on = false; if (tty.startsWith('/dev/')) endTerminal(tty); clear(); };
  return { feed(text) { if (!on) return; if (early) early.push(String(text)); else child.stdin.write(String(text)); }, size(s) { if (on && tty.startsWith('/dev/')) resize(tty, s); }, halt, now: halt, ports: async () => [] };
}
