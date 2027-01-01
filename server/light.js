// A small browser for reading: no pictures and no layout, so it starts at once and needs about a fifth of the memory of Chromium.
// It is Lightpanda, fetched from its makers (AGPL-3.0) and never changed. One process serves every agent, each with cookies of its own.
// Pages run their own code, so on a Mac it sits behind a fence: no files of yours, no other programs, and only our own door to the internet.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { HOME, config } from './config.js';
import { LIGHT, need } from './fetch.js';
import { browserProxy } from './net.js';
import { chromium } from 'playwright-core';

const PID = join(HOME, 'light.pid');
const freePort = () => new Promise((ok, no) => { const s = createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const fence = (bin, door, port) => `(version 1)(allow default)
(deny file-write*)(allow file-write-data (literal "/dev/null"))
(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))(allow file-read* (literal ${JSON.stringify(bin)}))
(deny process-fork)(deny process-exec*)(allow process-exec (literal ${JSON.stringify(bin)}))
(deny appleevent-send)(deny mach-lookup (global-name "com.apple.pasteboard.1") (global-name "com.apple.SecurityServer"))
(deny network*)(allow network-outbound (remote ip "localhost:${door}"))(allow network-bind network-inbound (local ip "localhost:${port}"))`;

let fetching = null;
// The first time it comes in on its own. Until it is there, Chromium does the work.
export const lightReady = () => {
  if (process.platform !== 'darwin' || config.lightBrowser === false) return false;
  if (existsSync(LIGHT)) return true;
  if (!process.env.QOWDI_NO_LIGHT) fetching ??= need('lightpanda').catch((e) => { console.error('The light browser could not be fetched:', e.message); setTimeout(() => { fetching = null; }, 3600_000).unref(); });
  return false;
};
let on = null; let users = 0; let empty = 0;
function start() {
  return on ||= (async () => {
    try { const old = readFileSync(PID, 'utf8'); if (execFileSync('ps', ['-o', 'command=', '-p', old], { encoding: 'utf8' }).includes(LIGHT)) process.kill(Number(old)); } catch { /* none left behind */ }
    const bin = realpathSync(LIGHT); const proxy = await browserProxy(); const port = await freePort();
    const child = spawn('/usr/bin/sandbox-exec', ['-p', fence(bin, new URL(proxy).port, port), bin, 'serve', '--host', '127.0.0.1', '--port', String(port), '--http-proxy', proxy, '--disable-metrics', '--log-level', 'fatal'],
      { cwd: '/', env: { HOME: '/var/empty', TMPDIR: '/var/empty', LIGHTPANDA_DISABLE_TELEMETRY: 'true', LIGHTPANDA_DISABLE_CORE_DUMP: '1' }, stdio: 'ignore' });
    let gone = false; const end = () => { gone = true; on = null; rmSync(PID, { force: true }); }; child.once('error', end); child.once('exit', end);
    writeFileSync(PID, String(child.pid || ''), { mode: 0o600 });
    for (let i = 0; i < 100 && !gone; i++) { try { await fetch(`http://127.0.0.1:${port}/json/version`); return { child, port }; } catch { await new Promise((r) => setTimeout(r, 50)); } }
    child.kill('SIGKILL'); throw new Error('The light browser did not start.');
  })().catch((e) => { on = null; throw e; });
}
export async function openLight() {
  const { port } = await start(); const b = await chromium.connectOverCDP(`ws://127.0.0.1:${port}`, { timeout: 5000 }); users++; empty = 0;
  b.once('disconnected', () => { if (!--users) empty = Date.now(); });
  const ctx = await b.newContext(); return { ctx, page: await ctx.newPage(), close: () => b.close().catch(() => {}) };
}
// A page that hangs takes the process with it: the next one starts fresh.
export const stopLight = async (hard) => { const x = await on?.catch(() => null); x?.child.kill(hard ? 'SIGKILL' : 'SIGTERM'); };
setInterval(() => { if (on && !users && empty && empty < Date.now() - 60_000) stopLight(); }, 30_000).unref();
process.on('exit', () => { try { process.kill(Number(readFileSync(PID, 'utf8'))); } catch { /* not running */ } });
