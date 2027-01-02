// A copy of the database every night, and the way back to one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = join(import.meta.dirname, '..');
test('every night a backup, seven are kept, and restore goes back without doing things twice', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-backup-'))); const kept = join(home, 'backups'); const env = { ...process.env, QOWDI_HOME: home };
  const port = await new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }); writeFileSync(join(home, 'config.json'), JSON.stringify({ port }));
  const js = (code) => execFileSync(process.execPath, ['--input-type=module', '-e', `const b = await import(${JSON.stringify(join(ROOT, 'server', 'backup.js'))}); const d = await import(${JSON.stringify(join(ROOT, 'server', 'db.js'))}); ${code}`], { env }).toString();
  const restore = (day, say = 'yes\n') => { const r = spawnSync(process.execPath, [join(ROOT, 'bin', 'qowdi.js'), 'restore', ...(day ? [day] : [])], { env, input: say }); return { code: r.status, text: `${r.stdout}${r.stderr}` }; };
  const look = (sql) => { const db = new DatabaseSync(join(home, 'qowdi.db')); try { return db.prepare(sql).all().map((r) => Object.values(r)[0]); } finally { db.close(); } };
  try {
    assert.match(restore().text, /no backups yet/);
    js(`const t = Date.now(); d.insert('users', { id: 'u', email: 'sam@example.com', name: 'Sam', pw: 'old', created: t }); d.insert('agents', { id: 'a', user_id: 'u', name: 'Robin', created: t }); d.insert('sessions', { hash: 'h', user_id: 'u', label: '', created: t, seen: t });
      for (const k of ['stays', 'revoked']) d.insert('api_keys', { id: k, user_id: 'u', name: k, prefix: k, hash: k, created: t });
      d.insert('schedules', { id: 's', user_id: 'u', agent_id: 'a', title: 'Daily', prompt: 'x', rule: JSON.stringify({ kind: 'daily', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] }), next: 1, created: t });
      d.insert('mailboxes', { id: 'm', user_id: 'u', kind: 'imap', name: 'Mail', state: '{"seen":["1"]}', created: t });
      const day = new Date(); day.setHours(2, 59); b.nightly(day); if (b.backups().length) throw new Error('too early'); day.setHours(3, 1); b.nightly(day); b.nightly(day); if (b.backups().length !== 1) throw new Error('no backup');
      for (let i = 1; i <= 8; i++) b.backup('2020-01-0' + i);`);
    writeFileSync(join(kept, 'mine.db'), 'mine'); js("b.backup('2020-01-09')");
    const files = readdirSync(kept).sort(); assert.equal(files.length, 8); assert.ok(files.includes('mine.db')); assert.ok(!files.includes('qowdi-2020-01-03.db')); assert.equal(statSync(join(kept, 'qowdi-2020-01-09.db')).mode & 0o777, 0o600);
    js("d.update('users', 'u', { name: 'Later' }); d.update('schedules', 's', { rule: '{}' }); b.backup('2020-01-07'); d.update('api_keys', 'revoked', { revoked: 5 })");

    assert.match(restore().text, /2020-01-09/); assert.match(restore('2020-01-09', 'no\n').text, /Nothing was changed/); assert.equal(restore('../x').code, 1);
    const open = new DatabaseSync(join(home, 'qowdi.db')); open.prepare('SELECT 1 FROM users').get(); const busy = restore('2020-01-09'); open.close(); assert.equal(busy.code, 1); assert.match(busy.text, /still uses the database/);
    const server = createServer(); await new Promise((ok) => server.listen(port, '127.0.0.1', ok)); const running = restore('2020-01-09'); await new Promise((ok) => server.close(ok)); assert.equal(running.code, 1); assert.match(running.text, /Qowdi is running/);
    writeFileSync(join(kept, 'qowdi-2020-01-08.db'), 'not a database'); assert.match(restore('2020-01-08').text, /damaged/); assert.deepEqual(look('SELECT name FROM users'), ['Later']);
    assert.equal(restore('2020-01-07').code, 1); assert.deepEqual(look('SELECT name FROM users'), ['Later']); assert.deepEqual(look('SELECT hash FROM sessions'), ['h']); // what goes wrong halfway changes nothing

    const back = restore('2020-01-09'); assert.equal(back.code, 0, back.text); assert.deepEqual(look('SELECT name FROM users'), ['Sam']);
    assert.deepEqual(look('SELECT hash FROM sessions'), []); assert.deepEqual(look('SELECT id FROM api_keys WHERE revoked IS NULL'), ['stays']); assert.deepEqual(look('SELECT state FROM mailboxes'), ['{}']); assert.ok(look('SELECT next FROM schedules')[0] > Date.now());
    const old = readdirSync(kept).find((f) => f.startsWith('before-restore-')); const was = new DatabaseSync(join(kept, old)); assert.equal(was.prepare('SELECT name FROM users').get().name, 'Later'); was.close();
    writeFileSync(join(home, 'qowdi.db'), 'broken'); assert.equal(restore('2020-01-09').code, 0); assert.deepEqual(look('SELECT name FROM users'), ['Sam']); assert.ok(!readFileSync(join(home, 'qowdi.db')).includes('broken'));
  } finally { rmSync(home, { recursive: true, force: true }); }
});
