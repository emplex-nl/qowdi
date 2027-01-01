// What is running, and whether something newer is ready. A build (npm run build) makes the web app, the terminal app and a mark of the
// whole program together. The server keeps serving the build it started with, so web and server always fit; a restart takes the new one.
import { createHash } from 'node:crypto';
import { constants, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { emitAll } from './bus.js';
import { DIST, ROOT, dir } from './config.js';

const read = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const mark = () => { try { return JSON.parse(read(join(DIST, 'build.json'))).id || ''; } catch { return ''; } };
const KEEP = dir('served'); export const WEB = join(KEEP, 'web'); const CLI = join(KEEP, 'cli');
const MAC = join(ROOT, 'apple', 'build', 'Qowdi.json');
let running = mark(); let web = ''; let terminal = {}; let told = running; let clock;

const copy = (from, to) => cpSync(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE });
export function take() {
  running = told = mark(); mkdirSync(join(WEB, 'assets'), { recursive: true });
  for (const f of readdirSync(WEB)) if (f !== 'assets') rmSync(join(WEB, f), { recursive: true, force: true });
  // Pages that are still open may ask for a part of the version they came from.
  const now = new Set(existsSync(join(DIST, 'assets')) ? readdirSync(join(DIST, 'assets')) : []);
  for (const f of readdirSync(join(WEB, 'assets'))) if (!now.has(f) && Date.now() - statSync(join(WEB, 'assets', f)).mtimeMs > 14 * 86_400_000) rmSync(join(WEB, 'assets', f));
  if (existsSync(DIST)) copy(DIST, WEB);
  const made = join(ROOT, 'build', 'cli'); rmSync(CLI, { recursive: true, force: true }); if (existsSync(made)) copy(made, CLI);
  web = read(join(WEB, 'index.html')).match(/<script[^>]+src="\/assets\/([^"]+)"/)?.[1] || ''; terminal = Object.fromEntries((existsSync(CLI) ? readdirSync(CLI) : []).filter((f) => /^qowdi-\w+-\w+$/.test(f)).map((f) => [f.slice(6), createHash('sha256').update(readFileSync(join(CLI, f))).digest('hex')]));
  clearInterval(clock); clock = setInterval(() => { const m = mark(); if (m && m !== told) { told = m; emitAll('changed', { what: 'updates' }); } }, 20_000); clock.unref();
}
export const terminalFor = (platform) => Object.hasOwn(terminal, platform) ? join(CLI, `qowdi-${platform}`) : '';
let again; export const onRestart = (f) => { again = f; };
export const restart = () => { if (!again) return false; setTimeout(again, 200); return true; };
export const updates = (platform = '') => { const m = mark(); let mac = 0; try { mac = JSON.parse(read(MAC)).build; } catch { /* no Mac app was built here */ } return { running, restart: !!m && m !== running, web, terminal: Object.hasOwn(terminal, platform) ? terminal[platform] : '', mac }; };
