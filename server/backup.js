// A copy of the database every night, the newest seven kept, and the way back to one of them.
import { chmodSync, copyFileSync, existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { HOME, config, dir } from './config.js';

const DB = join(HOME, 'qowdi.db'); const KEEP = 7;
const MINE = /^qowdi-(\d{4}-\d\d-\d\d)\.db$/; // other files in the folder are not ours to touch
const at = (day) => join(dir('backups'), `qowdi-${day}.db`);
const today = () => new Date().toLocaleDateString('sv');
export const backups = () => readdirSync(dir('backups')).map((f) => MINE.exec(f)?.[1]).filter(Boolean).sort().reverse().map((day) => ({ day, size: statSync(at(day)).size }));

export function backup(day = today()) {
  const part = `${at(day)}.part`; rmSync(part, { force: true });
  const db = new DatabaseSync(DB);
  try { db.exec('PRAGMA busy_timeout=5000'); db.prepare('VACUUM INTO ?').run(part); } catch (e) { rmSync(part, { force: true }); throw e; } finally { db.close(); }
  chmodSync(part, 0o600); renameSync(part, at(day));
  for (const b of backups().slice(KEEP)) rmSync(at(b.day));
}
// From three at night, or as soon as the computer is on after that. When it fails it waits an hour.
let tried = 0;
export function nightly(now = new Date()) {
  if (now.getHours() < 3 || now - tried < 3600_000 || existsSync(at(today()))) return;
  tried = +now; try { backup(); } catch (e) { console.error('The backup failed:', e.message); }
}

const answers = () => new Promise((ok) => { const s = connect(config.port, '127.0.0.1'); s.on('connect', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); });
export async function restore(day) {
  if (!backups().some((b) => b.day === day)) throw new Error(`There is no backup of ${day}. See which there are with: qowdi restore`);
  if (await answers()) throw new Error('Qowdi is running. Stop it first, with Ctrl+C or: qowdi service remove');
  const part = `${DB}.part`; copyFileSync(at(day), part); chmodSync(part, 0o600);
  let whole; try { const db = new DatabaseSync(part); try { whole = db.prepare('PRAGMA quick_check').get().quick_check === 'ok'; } finally { db.close(); } } catch { whole = false; }
  if (!whole) { rmSync(part); throw new Error(`The backup of ${day} is damaged. Nothing was changed.`); }
  // Keys that were revoked after the backup stay revoked. A damaged database cannot tell which.
  let keys; if (existsSync(DB)) try { const db = new DatabaseSync(DB); try { db.exec('PRAGMA journal_mode=DELETE'); keys = db.prepare('SELECT id FROM api_keys WHERE revoked IS NULL').all().map((k) => k.id); } finally { db.close(); } } catch (e) { if (e.errcode === 5) { rmSync(part); throw new Error('Something still uses the database. Stop Qowdi first.'); } }
  const old = join(dir('backups'), `before-restore-${new Date().toLocaleString('sv').replace(/\D+/g, '-')}.db`); const ends = ['', '-wal', '-shm'];
  for (const e of ends) if (existsSync(DB + e)) renameSync(DB + e, old + e);
  renameSync(part, DB);
  try { await settle(keys); } catch (e) { for (const x of ends) { rmSync(DB + x, { force: true }); if (existsSync(old + x)) renameSync(old + x, DB + x); } throw e; }
  return old;
}
// Nothing that already happened may happen again: no mail answered twice, no plan run twice.
async function settle(keys) {
  const { all, close, now, run, update } = await import('./db.js'); const { nextOf } = await import('./watching.js'); const { nextRun } = await import('./schedule.js');
  try {
    run('DELETE FROM sessions'); if (keys) run('UPDATE api_keys SET revoked=? WHERE revoked IS NULL AND id NOT IN (SELECT value FROM json_each(?))', now(), JSON.stringify(keys));
    run("UPDATE mailboxes SET state='{}',next=0"); run("UPDATE mail_runs SET status='stopped' WHERE status IN ('waiting','working')"); run("UPDATE mail_queue SET status='stopped' WHERE status IN ('waiting','sending')");
    for (const s of all('SELECT * FROM schedules WHERE enabled=1')) { const next = nextOf(s); update('schedules', s.id, { next, enabled: next ? 1 : 0 }); }
    for (const a of all('SELECT * FROM automations')) { const t = JSON.parse(a.trigger); const next = t.kind === 'time' ? nextRun(t.rule) : 0; update('automations', a.id, { state: '{}', next, enabled: a.enabled && next !== null ? 1 : 0 }); }
  } finally { close(); }
}
