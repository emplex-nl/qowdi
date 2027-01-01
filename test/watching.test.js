// The parts of Watching that need no server: reading an answer, times in words, rest at night, limits and older databases.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'qowdi-watch-')); process.env.QOWDI_HOME = home;
// A database from before Watching, with one agent, one plan and one update.
const old = new DatabaseSync(join(home, 'qowdi.db'));
old.exec(`CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, aliases TEXT NOT NULL DEFAULT '[]', name TEXT NOT NULL, pw TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE agents(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', instructions TEXT NOT NULL DEFAULT '', look TEXT NOT NULL DEFAULT '{}', voice TEXT NOT NULL DEFAULT '', trust TEXT NOT NULL DEFAULT 'ask', proactive INTEGER NOT NULL DEFAULT 0, checked INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE schedules(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL, thread_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, prompt TEXT NOT NULL, rule TEXT NOT NULL, next INTEGER, last INTEGER, enabled INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
CREATE TABLE feed(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL, thread_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, body TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
INSERT INTO users VALUES('u','sam@example.com','[]','Sam','x',1); INSERT INTO agents(id,user_id,name,created) VALUES('a','u','Robin',1);
INSERT INTO schedules VALUES('s','u','a','','Old plan','Do it','{"kind":"daily","time":"08:00","days":[0,1,2,3,4,5,6]}',1,NULL,1,1); INSERT INTO feed VALUES('f','u','a','','Old','Text',0,1);`); old.close();
const db = await import('../server/db.js'); const { describe, nextRun } = await import('../server/schedule.js'); const { listed, plan, readReport, stopItem } = await import('../server/watching.js');
after(() => { db.close(); rmSync(home, { recursive: true, force: true }); });
const robin = () => db.get("SELECT * FROM agents WHERE id='a'");

test('an older database gets the new fields and agents take initiative', () => {
  const s = db.get("SELECT * FROM schedules WHERE id='s'"); assert.equal(s.kind, 'do'); assert.equal(s.note, ''); assert.equal(s.until, null);
  assert.equal(db.get("SELECT need FROM feed WHERE id='f'").need, 0); assert.equal(robin().proactive, 1); assert.ok(robin().checked > 1); assert.ok(db.get("SELECT 1 FROM kv WHERE key='initiative'"));
});
test('the answer of a check is read, also when a model bends the form', () => {
  const read = (t, want) => { const r = readReport(t); for (const k in want) assert.equal(r[k], want[k], `${k} of ${t}`); };
  read('STATUS: nothing\nTITLE: Still on its way\nNo change.\nSEEN: In Utrecht', { status: 'nothing', seen: 'In Utrecht' });
  read('**STATUS:** News\n**TITLE:** Price dropped\n\nIt is 79 euros now.\nSecond line.\n\n**SEEN:** 79 euros', { status: 'news', title: 'Price dropped', body: 'It is 79 euros now.\nSecond line.', seen: '79 euros' });
  read('- Status - needs you', { status: 'news' }); read('status: NEEDS_YOU\nmessage: Pick a seat', { status: 'needs', body: 'Pick a seat' }); read('STATUS: needs you.\nTITLE: Sign it', { status: 'needs', body: 'Sign it' });
  read('```\nSTATUS: done\nTITLE: Delivered\nIt is at your door.\n```', { status: 'done', body: 'It is at your door.' }); read('STATUS: failed', { status: 'failed' }); read('STATUS: no news', { status: 'nothing' });
  read('The parcel is here.', { status: 'news', body: 'The parcel is here.' }); read('NOTHING', { status: 'nothing' }); read('', { status: 'nothing' });
  const text = 'Your morning\n\nStatus: all trains run.'; assert.deepEqual(readReport(text, false), { status: 'news', title: '', seen: '', body: text }); assert.equal(readReport('STATUS: needs you\nTITLE: Choose\nA or B?', false).status, 'needs');
});
test('times read like a person says them', () => {
  const daily = (time, days = [0, 1, 2, 3, 4, 5, 6]) => describe({ kind: 'daily', time, days });
  assert.equal(daily('08:00'), 'Every morning at 8:00'); assert.equal(daily('21:30'), 'Every evening at 21:30'); assert.equal(daily('08:00', [1, 2, 3, 4, 5]), 'Weekdays at 8:00'); assert.equal(daily('17:00', [5]), 'Fridays at 17:00'); assert.equal(daily('09:05', [1, 3, 5]), 'Mondays, Wednesdays and Fridays at 9:05');
  for (const [m, want] of [[30, 'Every 30 minutes'], [60, 'Every hour'], [240, 'Every 4 hours'], [1440, 'Every day'], [10080, 'Every week']]) assert.equal(describe({ kind: 'every', minutes: m }), want);
  assert.equal(describe({ kind: 'once', at: new Date(2099, 4, 1, 17, 0).getTime() }), 'Friday 1 May 2099 at 17:00');
});
test('checks through the day rest at night', () => {
  const at = (h, m = 0) => new Date(2030, 4, 1, h, m).getTime(); const four = { kind: 'every', minutes: 240 };
  assert.equal(nextRun(four, at(10), false), at(14)); assert.equal(nextRun(four, at(21), false), new Date(2030, 4, 2, 7, 30).getTime()); assert.equal(nextRun(four, at(0), false), at(7, 30)); assert.equal(nextRun(four, at(21), true), new Date(2030, 4, 2, 1, 0).getTime());
});
test('an agent makes, changes and stops what it watches, within limits', () => {
  const a = robin(); const { item } = plan(a, { title: 'Parcel', look_for: 'The parcel', kind: 'every', minutes: 1 }, 'watch', 't'); assert.equal(JSON.parse(item.rule).minutes, 15); assert.equal(item.origin, 't');
  assert.equal(plan(a, { title: 'parcel', look_for: 'Again' }, 'watch').same.id, item.id);
  const changed = plan(a, { title: 'Parcel', look_for: 'The parcel', time: '8:00', replaces: `[${item.id}]` }, 'watch').item; assert.equal(changed.id, item.id); assert.equal(describe(JSON.parse(changed.rule)), 'Every morning at 8:00'); assert.match(listed(a), new RegExp(`\\[${item.id}\\] Watching: Parcel\\. Every morning at 8:00`));
  assert.ok(Math.abs(plan(a, { title: 'Call mum', prompt: 'Remind', kind: 'once', minutes: 20, replaces: 'none' }, 'do').item.next - Date.now() - 1_200_000) < 2000);
  assert.throws(() => plan(a, { title: 'x', look_for: 'y', kind: 'once', at: '2001-01-01T10:00' }, 'watch'), /in the past/); assert.throws(() => plan(a, { title: 'x', look_for: 'y', until: '2001-01-01' }, 'watch'), /ends before/); assert.throws(() => plan(a, { title: 'x', look_for: 'y', replaces: 'nope' }, 'watch'), /Nothing has that id/);
  for (let i = db.all('SELECT 1 FROM schedules WHERE enabled=1').length; i < 30; i++) plan(a, { title: `Thing ${i}`, look_for: 'y' }, 'watch');
  assert.throws(() => plan(a, { title: 'One more', look_for: 'y' }, 'watch'), /already 30/); assert.equal(stopItem(a, item.id).title, 'Parcel'); assert.equal(stopItem(a, item.id), null);
});
