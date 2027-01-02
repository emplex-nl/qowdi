// The real server in an empty home folder with the pretend model, for the checks that look at the app in a browser.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { mock } from './mock.js';

export const ROOT = resolve(import.meta.dirname, '..'); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
// A browser that is on this computer already. Nothing is downloaded for a check.
export const chrome = () => process.env.CHROME || [join(homedir(), 'Library/Caches/ms-playwright'), join(homedir(), '.cache/ms-playwright')].filter(existsSync).flatMap((d) => readdirSync(d).filter((f) => f.startsWith('chromium_headless_shell-')).sort().reverse().flatMap((f) => ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64', 'chrome-headless-shell-linux64', 'chrome-linux'].flatMap((x) => ['chrome-headless-shell', 'headless_shell'].map((n) => join(d, f, x, n))))).find(existsSync);
export async function home({ web = join(ROOT, 'web', 'dist'), ports, at } = {}) {
  const dir = at || mkdtempSync(join(process.env.QOWDI_HOME || tmpdir(), 'qowdi-look-')); const [port, lanPort, previewPort] = ports || [await free(), await free(), 20000 + Math.floor(Math.random() * 500) * 40]; const model = await mock(); const base = `http://127.0.0.1:${port}`;
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ port, lanPort, previewPort, engine: 'openrouter' })); let log = ''; let jar = '';
  const child = spawn(process.execPath, [join(ROOT, 'bin', 'qowdi.js'), 'up'], { cwd: ROOT, env: { ...process.env, XPC_SERVICE_NAME: '', INVOCATION_ID: '', QOWDI_HOME: dir, QOWDI_WEB: resolve(web), QOWDI_NO_LIGHT: '1', QOWDI_PARTNER: join(ROOT, 'test', 'partner.js'), OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}`, GITHUB_API_URL: 'http://127.0.0.1:9', GITHUB_URL: 'http://127.0.0.1:9' } });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; });
  const api = async (method, path, body) => { const r = await fetch(`${base}/api/${path}`, { method, headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json', ...(jar && { Cookie: jar }) }, body: body && JSON.stringify(body) }); const set = r.headers.get('set-cookie'); if (set) jar = set.split(';')[0]; const d = await r.json(); if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(d)}`); return d; };
  const stop = async () => { const gone = new Promise((ok) => child.once('exit', ok)); child.kill(); await Promise.race([gone, wait(5000)]); model.close(); model.closeAllConnections(); if (!at) rmSync(dir, { recursive: true, force: true }); };
  for (let i = 0; ; i++) { try { await api('GET', 'hello'); break; } catch { if (i > 200) { await stop(); throw new Error(`The server did not start.\n${log}`); } await wait(50); } }
  await api('POST', 'setup', { email: 'sam@example.com', name: 'Sam', password: 'a good password' }); await api('PATCH', 'settings', { welcome: false });
  const say = async (id, content) => { await api('POST', `threads/${id}/messages`, { content }); for (let i = 0; i < 400; i++) { const d = await api('GET', `threads/${id}`); const m = d.messages.at(-1); if (m?.role === 'assistant' && !m.running && !d.thread.busy) return m; await wait(25); } throw new Error(`No answer\n${log}`); };
  return { base, dir, api, say, stop, pid: child.pid, cookie: () => { const [name, value] = jar.split('='); return { name, value, url: base }; }, log: () => log };
}
