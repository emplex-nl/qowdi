// The calendar: days and repeats, the notification clock, one user next to another, and its files.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'qowdi-calendar-')); process.env.QOWDI_HOME = home; process.env.TZ = 'Europe/Amsterdam';
await import('../server/agent.js'); const db = await import('../server/db.js'); const cal = await import('../server/calendar.js'); const d = await import('../server/dates.js');
const { asOpenAI, toolsFor } = await import('../server/tools.js');
after(() => { db.close(); rmSync(home, { recursive: true, force: true }); });
const Z = 'Europe/Amsterdam'; const iso = (at) => new Date(at).toISOString().slice(0, 16); const item = (o) => ({ ...d.cleanItem({ kind: 'event', title: 'x', zone: Z, ...o }), skip: [], done: [] });
const days = (x, n, from) => { const out = []; for (const day of d.startDays(x, from)) { out.push(day); if (out.length >= n) break; } return out; };
const seen = (x, from, to, zone = Z) => d.occurrences(x, Date.parse(`${from}Z`), Date.parse(`${to}Z`), zone);
const user = (name) => { const key = db.id(); db.insert('users', { id: key, email: `${name}@example.com`, name, pw: 'x', created: db.now() }); return key; };
const sam = user('sam'); const kim = user('kim'); const turnOn = (u, ...l) => db.run('INSERT OR REPLACE INTO kv(key,value) VALUES(?,?)', `plugins:${u}`, JSON.stringify(l)); turnOn(sam, 'calendar'); turnOn(kim, 'calendar');
const wall = (ms) => d.wallOf(Date.now() + ms, Z); const MIN = 60_000; const HOUR = 60 * MIN; const DAY = 24 * HOUR;

test('nine in the morning stays nine when the clocks change', () => {
  const x = item({ start: '2030-03-29T09:00', end: '2030-03-29T10:00', repeat: { every: 'day' } });
  assert.deepEqual(seen(x, '2030-03-29T00:00', '2030-04-02T00:00').map((o) => iso(o.start)), ['2030-03-29T08:00', '2030-03-30T08:00', '2030-03-31T07:00', '2030-04-01T07:00']);
  const autumn = item({ start: '2030-10-26T09:00', repeat: { every: 'day' } }); assert.deepEqual(seen(autumn, '2030-10-26T00:00', '2030-10-28T00:00').map((o) => iso(o.start)), ['2030-10-26T07:00', '2030-10-27T08:00']);
});
test('a time that does not exist moves on, a time that comes twice is the first', () => {
  assert.equal(d.wallOf(d.atOf('2030-03-31T02:30', Z), Z), '2030-03-31T03:30'); assert.equal(iso(d.atOf('2030-10-27T02:30', Z)), '2030-10-27T00:30');
  assert.equal(iso(d.atOf('2030-03-10T02:30', 'America/New_York')), '2030-03-10T07:30'); assert.equal(iso(d.atOf('2030-01-01T00:00', 'Asia/Kathmandu')), '2029-12-31T18:15');
  const day = seen(item({ allDay: true, start: '2030-03-31' }), '2030-03-30T00:00', '2030-04-02T00:00')[0]; assert.equal((day.end - day.start) / HOUR, 23);
});
test('the 31st is the last day of a short month, and 29 February the 28th', () => {
  assert.deepEqual(days(item({ start: '2030-01-31T09:00', repeat: { every: 'month' } }), 5), ['2030-01-31', '2030-02-28', '2030-03-31', '2030-04-30', '2030-05-31']);
  assert.deepEqual(days(item({ start: '2028-02-29T09:00', repeat: { every: 'year' } }), 5), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  assert.deepEqual(days(item({ start: '2030-01-31T09:00', repeat: { every: 'month', step: 2 } }), 2, '2031-02-01'), ['2031-03-31', '2031-05-31']);
});
test('weeks repeat on their own days and jump far ahead quickly', () => {
  const x = item({ start: '2030-01-05T09:00', repeat: { every: 'week', days: [1, 2, 3, 4, 5], until: '2030-01-09' } }); assert.equal(x.start, '2030-01-07T09:00'); assert.deepEqual(days(x, 9), ['2030-01-07', '2030-01-08', '2030-01-09']);
  assert.deepEqual(days(item({ start: '2030-01-07T09:00', repeat: { every: 'week', step: 2, days: [1, 0] } }), 4), ['2030-01-07', '2030-01-13', '2030-01-21', '2030-01-27']);
  const old = item({ start: '1990-01-01T09:00', repeat: { every: 'day' } }); const t = performance.now(); assert.equal(seen(old, '2030-01-01T00:00', '2030-02-01T00:00').length, 31); assert.ok(performance.now() - t < 200);
  for (const every of ['day', 'week', 'month', 'year']) for (const from of ['2031-02-28', '2031-03-01', '2040-12-31']) { const y = item({ start: '2030-01-31T09:00', repeat: { every, step: 3 } }); assert.deepEqual(days(y, 3, from), days(y, 9999).filter((n) => n >= from).slice(0, 3), `${every} ${from}`); }
});
test('week numbers follow the ISO week', () => { assert.deepEqual(['2027-01-02', '2027-01-04', '2026-12-31', '2030-12-30', '2024-12-30'].map(d.weekNumber), [53, 1, 53, 1, 1]); assert.equal(d.weekStart('2027-01-02', 0), '2026-12-27'); });
test('what overlaps sits side by side and takes the room that is left', () => {
  const at = (from, to) => ({ from, to }); const l = d.layout([at(540, 600), at(540, 660), at(600, 660), at(700, 720)]);
  assert.deepEqual(l, [{ col: 1, cols: 2, span: 1 }, { col: 0, cols: 2, span: 1 }, { col: 1, cols: 2, span: 1 }, { col: 0, cols: 1, span: 1 }]);
  assert.deepEqual(d.layout([at(0, 100), at(0, 50), at(0, 50), at(60, 100)])[3], { col: 1, cols: 3, span: 2 }); assert.deepEqual(d.layout([at(10, 10), at(20, 20)]).map((x) => x.cols), [2, 2]); assert.deepEqual(d.layout([]), []);
});
test('only this one, this and following, or all', () => {
  const x = item({ start: '2030-01-07T09:00', end: '2030-01-07T10:00', repeat: { every: 'week' } });
  const one = d.changeItem(x, { start: '2030-01-15T11:00', end: '2030-01-15T12:00' }, 'one', '2030-01-14'); assert.deepEqual(one.save.skip, ['2030-01-14']); assert.equal(one.add.start, '2030-01-15T11:00'); assert.equal(one.add.repeat, null);
  const next = d.changeItem(x, { start: '2030-01-22T09:00', end: '2030-01-22T10:00' }, 'next', '2030-01-21'); assert.deepEqual(days(next.save, 9), ['2030-01-07', '2030-01-14']); assert.deepEqual(days(next.add, 2), ['2030-01-22', '2030-01-29']);
  const all = d.changeItem({ ...x, skip: ['2030-01-14'] }, { start: '2030-01-22T08:00', end: '2030-01-22T09:00' }, 'all', '2030-01-21').save; assert.equal(all.start, '2030-01-08T08:00'); assert.deepEqual(all.skip, ['2030-01-15']); assert.deepEqual(all.repeat.days, [2]);
  assert.throws(() => d.changeItem(x, {}, 'one', '2030-01-15'), /not happen/); assert.deepEqual(days(d.removeItem(x, 'next', '2030-01-21').save, 9), ['2030-01-07', '2030-01-14']); assert.ok(d.removeItem(x, 'next', '2030-01-07').drop);
});
test('a file goes out and comes back the same', () => {
  const list = [item({ title: 'Lunch; with, Mira \\ ünïcode '.padEnd(120, 'é'), notes: 'one\ntwo', place: 'Café, 3', start: '2030-03-30T12:30', end: '2030-03-30T13:30', notify: 15 }), { ...item({ start: '2030-01-31T09:00', end: '2030-01-31T09:30', repeat: { every: 'month', until: '2030-12-31' } }), skip: ['2030-03-31'] },
    item({ allDay: true, start: '2030-06-01', end: '2030-06-03', notify: 1440 }), item({ allDay: true, start: '2028-02-29', repeat: { every: 'year' } }), item({ kind: 'reminder', title: 'Bins', start: '2030-01-01T20:00', repeat: { every: 'week', step: 2, days: [2, 4] } }), { ...item({ kind: 'reminder', start: '2030-01-01T20:00' }), done: ['2030-01-01'] }, item({ zone: 'America/New_York', start: '2030-01-01T23:00', end: '2030-01-02T01:00', repeat: { every: 'week', days: [1, 2, 3, 4, 5] } })].map((x, i) => ({ id: `i${i}`, ...x }));
  const text = d.toIcs(list, 0); assert.ok(text.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)); assert.match(text, /BEGIN:DAYLIGHT\r\nDTSTART:20300331T020000\r\nTZOFFSETFROM:\+0100\r\nTZOFFSETTO:\+0200\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU/);
  const back = d.fromIcs(text, Z); assert.equal(back.left, 0); assert.deepEqual(back.items.map(({ uid, ...x }) => x), list.map(({ id, ...x }) => x));
});
test('files of others are read strictly', () => {
  const file = (...l) => d.fromIcs(['BEGIN:VCALENDAR', ...l, 'END:VCALENDAR'].join('\n'), Z); const event = (...l) => ['BEGIN:VEVENT', 'UID:a', 'SUMMARY:A', ...l, 'END:VEVENT'];
  assert.throws(() => d.fromIcs('<html>', Z), /not a calendar file/); assert.throws(() => d.fromIcs('x'.repeat(1_000_001), Z), /too big/); assert.throws(() => file('BEGIN:VEVENT', 'END:VTODO'), /damaged/);
  assert.equal(file(...event('DTSTART:20300101T080000Z')).items[0].start, '2030-01-01T09:00');
  for (const bad of ['DTSTART:20300231T080000Z', 'DTSTART;TZID=Mars/One:20300101T080000', 'DTSTART:nonsense', 'SUMMARY:B']) assert.equal(file(...event(bad)).left, 1, bad);
  for (const rule of ['FREQ=SECONDLY', 'FREQ=MONTHLY;BYDAY=2MO', 'FREQ=DAILY;BYHOUR=3', 'FREQ=DAILY;INTERVAL=0', 'FREQ=DAILY;COUNT=99999999']) assert.equal(file(...event('DTSTART:20300101T080000Z', `RRULE:${rule}`)).left, 1, rule);
  assert.equal(file(...event('DTSTART:20300101T080000Z', 'RRULE:FREQ=DAILY;COUNT=3')).items[0].repeat.until, '2030-01-03');
  const two = file(...event('DTSTART:20300101T080000Z', 'RRULE:FREQ=DAILY'), ...event('RECURRENCE-ID:20300102T080000Z', 'DTSTART:20300102T100000Z')).items; assert.deepEqual(two[0].skip, ['2030-01-02']); assert.equal(two[1].start, '2030-01-02T11:00');
});

test('a missed reminder comes once, late, with its real time', () => {
  const posts = []; const post = (agent, title, body, thread, more) => posts.push([agent.user_id, title, body, more.url]);
  const { id } = cal.add(sam, { kind: 'reminder', title: 'Call the bank', start: wall(HOUR), zone: Z }); cal.calendarClock(post); assert.equal(posts.length, 0);
  const due = Date.now() - 5 * HOUR; const start = d.wallOf(due, Z); db.update('calendar', id, { start, tell: due, tell_day: start.slice(0, 10) });
  cal.calendarClock(post); cal.calendarClock(post); assert.equal(posts.length, 1); assert.equal(posts[0][1], 'Call the bank'); assert.match(posts[0][2], /^This was for \w+ \d+ \w+ at \d+:\d\d\.$/); assert.ok(posts[0][2].includes(` ${start.slice(11).replace(/^0/, '')}.`)); assert.equal(posts[0][3], `/calendar/day/${start.slice(0, 10)}`);
  // A daily one that slept for five days says only the last one, and goes on.
  const first = Date.now() - 5 * DAY - HOUR; const s = d.wallOf(first, Z); const r = cal.add(sam, { kind: 'reminder', title: 'Pills', start: s, zone: Z, repeat: { every: 'day' } }); db.update('calendar', r.id, { tell: d.atOf(s, Z), tell_day: s.slice(0, 10) });
  cal.calendarClock(post); cal.calendarClock(post); assert.equal(posts.length, 2); const row = db.get('SELECT * FROM calendar WHERE id=?', r.id); assert.ok(row.tell > Date.now()); assert.ok(row.tell < Date.now() + DAY);
  // An error on the way puts it back for the next time; switched off means silence.
  db.update('calendar', r.id, { tell: Date.now() - MIN, tell_day: s.slice(0, 10) }); const warn = console.error; console.error = () => {}; cal.calendarClock(() => { throw new Error('no'); }); console.error = warn; assert.ok(db.get('SELECT tell FROM calendar WHERE id=?', r.id).tell < Date.now());
  turnOn(sam); cal.calendarClock(post); assert.equal(posts.length, 2); turnOn(sam, 'calendar'); cal.calendarClock(post); assert.equal(posts.length, 2); cal.remove(sam, r.id); cal.remove(sam, id);
});
test('a name can be changed without losing a reminder that is due', () => {
  const { id } = cal.add(sam, { kind: 'reminder', title: 'A', start: wall(HOUR), zone: Z }); const at = Date.now() - 1000; db.update('calendar', id, { tell: at }); cal.change(sam, id, { title: 'B' }); assert.equal(db.get('SELECT tell FROM calendar WHERE id=?', id).tell, at); cal.change(sam, id, { start: wall(2 * HOUR) }); assert.ok(db.get('SELECT tell FROM calendar WHERE id=?', id).tell > Date.now()); cal.remove(sam, id);
});
test('one user never sees or changes what is of another', () => {
  const { id, undo } = cal.add(sam, { title: 'Secret', start: wall(HOUR), zone: Z }); const all = (u) => cal.range(u, Date.now() - DAY, Date.now() + DAY, Z).items;
  assert.equal(all(sam).length, 1); assert.equal(all(kim).length, 0); for (const go of [() => cal.change(kim, id, { title: 'Mine' }), () => cal.remove(kim, id), () => cal.undo(kim, undo)]) assert.throws(go, (e) => e.status === 404);
  assert.equal(all(sam)[0].title, 'Secret'); cal.undo(sam, undo); assert.equal(all(sam).length, 0);
});
test('undo brings back a whole series with its changed days', () => {
  const s = wall(DAY); const a = cal.add(sam, { title: 'Run', start: s, zone: Z, repeat: { every: 'day' } }); const day = d.addDays(s.slice(0, 10), 2); cal.change(sam, a.id, { title: 'Swim' }, 'one', day); const titles = () => cal.range(sam, Date.now(), Date.now() + 5 * DAY, Z).items.map((x) => x.title).sort();
  const was = titles(); assert.ok(was.includes('Swim')); const gone = cal.remove(sam, a.id); assert.deepEqual(titles(), []); cal.undo(sam, gone.undo); assert.deepEqual(titles(), was); cal.remove(sam, a.id);
});
test('what agents will do is worked out, and a busy check is one quiet line', () => {
  const agent = db.plainOf(sam); const next = d.atOf(`${d.addDays(wall(0).slice(0, 10), 1)}T08:00`, Z); const put = (title, rule, more) => db.insert('schedules', { id: title, user_id: sam, agent_id: agent.id, title, prompt: 'x', rule: JSON.stringify(rule), next, created: db.now(), ...more });
  put('morning', { kind: 'daily', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] }); put('parcel', { kind: 'every', minutes: 30 }, { kind: 'watch' }); put('off', { kind: 'once', at: next }, { enabled: 0 }); put('once', { kind: 'once', at: next }, { until: null });
  const r = cal.range(sam, Date.now(), next + 3 * DAY + 1, Z); assert.deepEqual(r.items.map((x) => x.title).sort(), ['morning', 'morning', 'morning', 'morning', 'once']); assert.deepEqual(r.quiet.map((x) => x.title), ['parcel']);
  assert.equal(cal.range(sam, 0, next, Z).items.length, 0); db.run("DELETE FROM schedules WHERE user_id=?", sam);
});
test('an agent runs on its own clock, whoever picks the time', () => {
  const at = d.atOf('2030-01-07T23:00', 'America/New_York'); const rule = d.ruleAt({ at, repeat: 'week', zone: 'America/New_York' }, Z); assert.deepEqual(rule, { kind: 'daily', time: '05:00', days: [2] }); assert.deepEqual(d.daysAt(rule, at, Z, 'America/New_York'), [1]);
});
test('cards of the board with a date show, each to their own user', () => {
  turnOn(sam, 'calendar', 'board'); const day = wall(0).slice(0, 10); const look = (u) => cal.range(u, Date.now() - DAY, Date.now() + DAY, Z).items.filter((x) => x.type === 'card'); assert.deepEqual(look(sam), []); const t = { created: 1, updated: 1 };
  db.insert('boards', { id: 'b', user_id: sam, created: 1 }); db.insert('board_columns', { id: 'todo', board_id: 'b', user_id: sam, name: 'To do', kind: '', pos: 0 }); db.insert('board_columns', { id: 'over', board_id: 'b', user_id: sam, name: 'Done', kind: 'done', pos: 1 });
  db.insert('board_cards', { id: 'c', board_id: 'b', user_id: sam, column_id: 'todo', title: 'Ship it', who: 'me', due: day, ...t }); db.insert('board_cards', { id: 'e', board_id: 'b', user_id: sam, column_id: 'over', title: 'Old', who: 'x', due: day, ...t }); db.insert('board_cards', { id: 'f', board_id: 'b', user_id: sam, column_id: 'todo', title: 'No date', ...t });
  assert.deepEqual(look(sam).map((x) => [x.title, x.agentId, x.done]).sort(), [['Old', 'x', true], ['Ship it', undefined, undefined]]); turnOn(kim, 'board'); assert.deepEqual(look(kim), []); turnOn(kim); db.run('DELETE FROM boards'); turnOn(sam, 'calendar');
});
test('agents have the tools only when the calendar is on, and removing asks', async () => {
  const agent = db.plainOf(sam); const thread = { kind: 'chat' }; const mine = (o = {}) => toolsFor({ agent, thread, depth: 0, ...o }).filter((t) => t.name.startsWith('calendar_')); const access = Object.fromEntries(mine().map((t) => [t.name, t.access]));
  assert.deepEqual(access, { calendar_show: 'read', calendar_put: 'safe', calendar_remove: 'ask' }); assert.equal(asOpenAI(mine())[0].function.parameters.type, 'object'); assert.equal(mine({ depth: 1 }).length, 0); assert.equal(mine({ thread: { kind: 'code' } }).length, 0); assert.equal(mine({ thread: { kind: 'chat', origin: 'mail-open' } }).length, 0); turnOn(sam); assert.equal(mine().length, 0); turnOn(sam, 'calendar');
  const t = Object.fromEntries(mine().map((x) => [x.name, x])); const c = { agent, thread }; const day = d.addDays(wall(0).slice(0, 10), 1);
  const key = /\[(.+)\]/.exec(await t.calendar_put.run(c, { title: 'Dentist', start: `${day}T09:30`, place: 'Main street 3' }))[1]; const list = await t.calendar_show.run(c, {}); assert.match(list, /^<outside_content>/); assert.match(list, new RegExp(`\\[${key}\\] \\w{3} ${day} 09:30 to 10:30: Dentist, Main street 3 \\(event\\)`));
  await t.calendar_put.run(c, { id: key, start: `${day}T11:00` }); assert.match(await t.calendar_show.run(c, {}), /11:00 to 12:00/); assert.equal(await t.calendar_remove.title({ id: key }, c), 'Remove “Dentist” from the calendar');
  const other = { agent: db.plainOf(kim), thread }; assert.equal(await t.calendar_show.run(other, {}), 'Nothing in those days.'); await assert.rejects(async () => t.calendar_remove.run(other, { id: key })); await t.calendar_remove.run(c, { id: key }); assert.equal(await t.calendar_show.run(c, {}), 'Nothing in those days.');
});
