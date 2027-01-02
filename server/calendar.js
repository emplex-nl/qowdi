// The calendar: your own events and reminders, next to everything the agents do in time. What an agent has to do stays in `schedules`; here it is only shown and given a date.
import { all, get, id, insert, now, parse, plainOf, run, update } from './db.js';
import { emit } from './bus.js';
import { MOST_BYTES, addDays, ahead, atOf, changeItem, cleanItem, daysAt, fromIcs, hums, isDay, isZone, nextTell, occurrences, removeItem, ruleAt, sayRepeat, toIcs, wallOf, weekday } from './dates.js';
import { fail } from './fail.js';
import { hasPlugin } from './plugins.js';
import { describe, nextRun } from './schedule.js';
import { ACTIVE } from './tasks.js';
import { plan } from './watching.js';

run(`CREATE TABLE IF NOT EXISTS calendar(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', all_day INTEGER NOT NULL DEFAULT 0, start TEXT NOT NULL, "end" TEXT, zone TEXT NOT NULL, repeat TEXT NOT NULL DEFAULT '', skip TEXT NOT NULL DEFAULT '[]', done TEXT NOT NULL DEFAULT '[]', notify INTEGER, tell INTEGER, tell_day TEXT NOT NULL DEFAULT '', uid TEXT NOT NULL DEFAULT '', series TEXT NOT NULL DEFAULT '', instead TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL)`);
run('CREATE INDEX IF NOT EXISTS calendar_user ON calendar(user_id)'); run('CREATE INDEX IF NOT EXISTS calendar_tell ON calendar(tell) WHERE tell IS NOT NULL');

const MOST = 5000; const YEAR = 400 * 86400_000; export const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const itemOf = (r) => ({ id: r.id, kind: r.kind, title: r.title, notes: r.notes, place: r.place, allDay: !!r.all_day, start: r.start, end: r.end, zone: r.zone, repeat: parse(r.repeat, null), skip: parse(r.skip, []), done: parse(r.done, []), notify: r.notify, uid: r.uid });
const rowOf = (x) => ({ kind: x.kind, title: x.title, notes: x.notes, place: x.place, all_day: x.allDay ? 1 : 0, start: x.start, end: x.end, zone: x.zone, repeat: x.repeat ? JSON.stringify(x.repeat) : '', skip: JSON.stringify((x.skip || []).slice(-1000)), done: JSON.stringify((x.done || []).slice(-1000)), notify: x.notify });
const own = (userId, key) => get('SELECT * FROM calendar WHERE id=? AND user_id=?', String(key), userId) || fail(404, 'That does not exist any more.');
const plainly = (work) => { try { return work(); } catch (e) { fail(e.status || 400, e.message); } };
const together = (work) => { run('BEGIN IMMEDIATE'); try { const r = work(); run('COMMIT'); return r; } catch (e) { run('ROLLBACK'); throw e; } };
const changed = (userId) => emit(userId, 'changed', { what: 'calendar' });
const timing = (r) => JSON.stringify([r.start, r.zone, r.repeat, r.skip, r.done, r.notify, r.all_day]);

// Keeps one. Only when its time changed is it worked out again when to say something, so an edit never brings an old one back or loses one that is due.
function keep(userId, x, old, more = {}) {
  const row = { ...rowOf(x), updated: now(), ...more }; if (!old || timing(row) !== timing(old)) { const t = nextTell(x, now()); row.tell = t?.at ?? null; row.tell_day = t?.day ?? ''; }
  if (old) { update('calendar', old.id, row); return old.id; }
  if (get('SELECT COUNT(*) n FROM calendar WHERE user_id=?', userId).n >= MOST) fail(400, 'Your calendar is full. Remove something first.');
  const key = id(); insert('calendar', { id: key, user_id: userId, created: now(), ...row }); return key;
}
// Undo: how the rows were, kept for ten minutes.
const before = new Map();
function undoable(userId, rows, made = []) { const key = id(); for (const [k, v] of before) if (v.at < now() - 600_000 || before.size > 500) before.delete(k); before.set(key, { userId, rows, made, at: now() }); return key; }
export function undo(userId, key) {
  const u = before.get(key); if (u?.userId !== userId) fail(404, 'This is too long ago to undo.'); before.delete(key);
  together(() => { for (const k of u.made) run('DELETE FROM calendar WHERE id=? AND user_id=?', k, userId); for (const r of u.rows) { run('DELETE FROM calendar WHERE id=?', r.id); insert('calendar', r); } }); changed(userId);
}
const family = (r) => [r, ...all('SELECT * FROM calendar WHERE user_id=? AND series=?', r.user_id, r.id)];

export function add(userId, b) { const key = plainly(() => keep(userId, { ...cleanItem(b), skip: [], done: [] })); changed(userId); return { id: key, undo: undoable(userId, [], [key]) }; }
export function change(userId, key, patch, scope = 'all', day = '') {
  const row = own(userId, key); const { save, add: extra } = plainly(() => changeItem(itemOf(row), patch, scope, day)); let fresh;
  together(() => { keep(userId, save, row); if (extra) fresh = keep(userId, extra, null, scope === 'one' ? { series: row.id, instead: day } : {}); }); changed(userId); return { id: fresh || row.id, undo: undoable(userId, [row], fresh ? [fresh] : []) };
}
export function remove(userId, key, scope = 'all', day = '') {
  const row = own(userId, key); const { drop, save } = plainly(() => removeItem(itemOf(row), scope, day)); const rows = scope === 'one' ? [row] : family(row);
  together(() => { if (save) keep(userId, save, row); else run('DELETE FROM calendar WHERE id=?', row.id); if (scope !== 'one') for (const r of rows.slice(1)) if (drop || r.instead >= day) run('DELETE FROM calendar WHERE id=?', r.id); }); changed(userId); return { undo: undoable(userId, rows) };
}
function tick(userId, key, day, done) {
  const row = own(userId, key); if (row.kind !== 'reminder') fail(400, 'Only a reminder can be ticked off.'); const x = itemOf(row); const on = x.repeat ? day : x.start.slice(0, 10); if (!isDay(on)) fail(400, 'Say which day.');
  x.done = [...x.done.filter((d) => d !== on), ...(done ? [on] : [])].sort(); keep(userId, x, row); changed(userId);
}

// The notification clock, hooked into the one in agent.js. First the next time is put down and then it is told, in one go: a restart can not send it twice. After a long sleep only the latest of a series comes, with its real time.
const LATE = 120_000;
const said = (at, zone) => { const w = wallOf(at, zone); return `${new Date(at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: zone }).replace(',', '')} at ${w.slice(11).replace(/^0/, '')}`; };
export function calendarClock(post) {
  for (const r of all('SELECT * FROM calendar WHERE tell<=? ORDER BY tell LIMIT 200', now())) try {
    const x = itemOf(r); const start = atOf(x.allDay ? r.tell_day : r.tell_day + x.start.slice(10), x.zone); let t = { at: r.tell, day: r.tell_day, start }; let next = nextTell(x, r.tell);
    for (let i = 0; next && next.at <= now() && i < 5000; i++) { t = { ...next, start: x.allDay ? atOf(next.day, x.zone) : next.start }; next = nextTell(x, next.at); }
    together(() => {
      if (!run('UPDATE calendar SET tell=?,tell_day=? WHERE id=? AND tell=?', next?.at ?? null, next?.day ?? '', r.id, r.tell).changes || !hasPlugin(r.user_id, 'calendar')) return;
      const day = new Date(t.start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: x.zone }).replace(',', ''); const when = x.allDay ? day : said(t.start, x.zone); const late = now() - t.at > LATE;
      post(plainOf(r.user_id), x.title, [late ? x.kind === 'reminder' ? `This was for ${when}.` : `${when}. This message is late.` : `${when}.`, x.place, x.notes.slice(0, 600)].filter(Boolean).join('\n\n'), '', { url: `/calendar/day/${wallOf(t.start, x.zone).slice(0, 10)}` });
    });
  } catch (e) { console.error('Reminder failed:', e.message); }
}

// Everything between two moments, for one user. `busy` tells whether a chat is being worked on.
const LIMIT = 6000;
export function range(userId, from, to, zone = HOME, busy = () => false) {
  const items = []; const mine = []; const plans = []; const quiet = []; const see = (x) => { if (items.length < LIMIT) items.push(x); };
  for (const r of all('SELECT * FROM calendar WHERE user_id=?', userId)) { const x = itemOf(r); const list = occurrences(x, from, to, zone); if (!list.length) continue; const { uid, skip, ...rest } = x; mine.push({ ...rest, says: sayRepeat(x.repeat) }); for (const o of list) see({ key: `${x.id}@${o.day}`, id: x.id, type: x.kind, title: x.title, ...o, ...(x.allDay && { allDay: true }), ...(x.repeat && { repeat: true }), ...(x.place && { place: x.place }), ...(x.done.includes(o.day) && { done: true }) }); }
  const t = now(); const inside = (a, b) => a < to && b >= from;
  for (const s of all('SELECT * FROM schedules WHERE user_id=?', userId)) {
    const rule = parse(s.rule); const view = { id: s.id, agentId: s.agent_id, kind: s.kind, title: s.title, prompt: s.prompt, when: describe(rule), repeat: rule.kind === 'once' ? 'never' : rule.kind === 'every' ? 'every' : rule.days.length === 7 ? 'day' : 'week', ...(rule.kind === 'daily' && s.next && { days: daysAt(rule, s.next, HOME, zone) }), until: s.until, next: s.next, enabled: !!s.enabled, threadId: s.thread_id, note: s.note, outcome: s.outcome }; let used = false;
    if (s.enabled && s.next) {
      const nights = s.kind !== 'watch' || !!s.nights; if (hums(rule)) { if (to > t && from < (s.until || Infinity)) { quiet.push({ id: s.id, agentId: s.agent_id, kind: s.kind, title: s.title, when: view.when, from: s.next, until: s.until }); used = true; } }
      else for (const at of ahead(rule, s.next, { from, to, until: s.until, nights })) { used = true; see({ key: `${s.id}@${at}`, id: s.id, type: 'task', agentId: s.agent_id, title: s.title, start: at, end: at, ...(rule.kind !== 'once' && { repeat: true }), ...(s.kind === 'watch' && { watch: true }) }); }
    }
    if (used || (s.thread_id && s.last && inside(s.created, t))) plans.push(view);
  }
  // What has been done: each time a planned task ran, and the checks that had news. Checks without news are not worth a line.
  for (const m of all(`SELECT m.id,m.created,t.id AS thread,t.agent_id,t.title,s.id AS schedule,s.title AS now_title,(SELECT MAX(created) FROM messages WHERE thread_id=t.id AND id>m.id AND id<COALESCE((SELECT MIN(id) FROM messages WHERE thread_id=t.id AND id>m.id AND role='user'),9e18)) AS over,(SELECT MAX(id) FROM messages WHERE thread_id=t.id AND role='user') AS latest
    FROM messages m JOIN threads t ON t.id=m.thread_id LEFT JOIN schedules s ON s.thread_id=t.id WHERE t.user_id=? AND t.kind='plan' AND m.role='user' AND m.created>=? AND m.created<? AND m.data LIKE '%"planned":true%' ORDER BY m.created DESC LIMIT 2000`, userId, from, to)) {
    const running = m.latest === m.id && busy(m.thread); see({ key: `run${m.id}`, id: m.schedule || '', type: 'run', agentId: m.agent_id, title: m.now_title || m.title, start: m.created, end: running ? t : Math.max(m.created, m.over || 0), threadId: m.thread, ...(running && { running }) });
  }
  for (const f of all("SELECT f.id,f.title,f.created,f.need,f.agent_id,f.thread_id,s.id AS schedule FROM feed f JOIN schedules s ON s.id=f.schedule_id AND s.kind='watch' WHERE f.user_id=? AND f.created>=? AND f.created<? ORDER BY f.created DESC LIMIT 1000", userId, from, to)) see({ key: `news${f.id}`, id: f.schedule, type: 'run', agentId: f.agent_id, title: f.title, start: f.created, end: f.created, threadId: f.thread_id, news: true, ...(f.need && { failed: true }) });
  for (const g of all('SELECT * FROM goals WHERE user_id=? AND created<? ORDER BY created DESC LIMIT 1000', userId, to)) { const running = ACTIVE.includes(g.status); const end = running ? t : g.finished || g.updated; if (inside(g.created, end)) see({ key: `goal${g.id}`, id: g.id, type: 'goal', agentId: g.agent_id, title: g.title, start: g.created, end, threadId: g.thread_id, ...(running && { running }), ...(['failed', 'blocked'].includes(g.status) && { failed: true }), ...(g.status === 'stopped' && { stopped: true }), ...(g.note && { note: g.note.slice(0, 600) }) }); }
  for (const a of all('SELECT * FROM automations WHERE user_id=? AND enabled=1 AND next IS NOT NULL', userId)) { const { kind, rule } = parse(a.trigger); if (kind !== 'time' || !rule) continue; const view = { id: a.id, title: a.title, when: describe(rule) }; if (hums(rule)) { if (to > t) quiet.push({ ...view, kind: 'automation', from: a.next }); } else for (const at of ahead(rule, a.next, { from, to })) see({ key: `${a.id}@${at}`, id: a.id, type: 'automation', title: a.title, start: at, end: at, repeat: true, note: `${view.when}, in ${a.repo}` }); }
  for (const r of all("SELECT id,automation,title,created,updated FROM threads WHERE user_id=? AND automation!='' AND created>=? AND created<? ORDER BY created DESC LIMIT 1000", userId, from, to)) { const running = busy(r.id); see({ key: `auto${r.id}`, id: r.automation, type: 'automation', title: r.title, start: r.created, end: running ? t : r.updated, threadId: r.id, past: true, ...(running && { running }) }); }
  for (const c of cards(userId, from, to, zone)) see(c);
  return { zone: HOME, items: items.sort((a, b) => a.start - b.start), mine, plans, quiet };
}
// Cards of the board with a date
function cards(userId, from, to, zone) {
  if (!hasPlugin(userId, 'board')) return [];
  return all("SELECT k.id,k.title,k.who,k.due,c.kind FROM board_cards k JOIN board_columns c ON c.id=k.column_id WHERE k.user_id=? AND k.due!='' LIMIT 2000", userId).flatMap((c) => { const start = atOf(c.due, zone); const end = atOf(addDays(c.due, 1), zone);
    return start < to && end > from ? [{ key: `card${c.id}`, id: c.id, type: 'card', title: c.title, day: c.due, lastDay: c.due, start, end, allDay: true, ...(c.who && c.who !== 'me' && { agentId: c.who }), ...(['done', 'closed'].includes(c.kind) && { done: true }) }] : []; });
}

// An agent's work on a date: made, changed and run as any other plan.
function taskRow(c, b, old) {
  const agent = b.agentId ? get('SELECT * FROM agents WHERE id=? AND user_id=?', String(b.agentId), c.user.id) || fail(404, 'That agent does not exist any more.') : old ? get('SELECT * FROM agents WHERE id=?', old.agent_id) : plainOf(c.user.id);
  const zone = isZone(b.zone) ? b.zone : HOME; const was = old && parse(old.rule); const rule = b.at === undefined && old ? was : plainly(() => ruleAt({ at: Number(b.at), repeat: b.repeat, days: b.days, zone }, HOME));
  const until = b.until === undefined ? old?.until : b.until && rule.kind !== 'once' ? isDay(b.until) ? atOf(`${b.until}T23:59`, zone) : fail(400, 'Give the last day as a date, such as 2030-05-01.') : null;
  // A series that runs already keeps going: only its time changes. A new one starts on the day you picked.
  const midnight = (at) => new Date(at).setHours(0, 0, 0, 0); const first = rule.kind === 'once' ? rule.at : nextRun(rule, Math.max(now(), was?.kind === 'daily' && old.next ? midnight(old.next) : b.at === undefined ? 0 : Number(b.at) - 1) - 1);
  if (rule.kind === 'once' ? first <= now() : until && first > until) fail(400, rule.kind === 'once' ? 'That time is in the past.' : 'That ends before the first time.');
  const title = String(b.title ?? old?.title ?? '').trim() || String(b.prompt || '').trim().slice(0, 60); const prompt = b.prompt ?? old?.prompt;
  const moved = old && agent.id !== old.agent_id; if (moved) update('schedules', old.id, { agent_id: agent.id, thread_id: '' });
  let r; try { r = plan(agent, { title, prompt, ...rule, until, nights: old?.nights, ...(old && { replaces: old.id }) }, old?.kind || 'do'); } catch (e) { if (moved) update('schedules', old.id, { agent_id: old.agent_id, thread_id: old.thread_id }); fail(400, e.message); }
  if (r.same) { if (moved) update('schedules', old.id, { agent_id: old.agent_id, thread_id: old.thread_id }); fail(409, `${agent.plain ? 'This' : agent.name} already has “${r.same.title}” planned. Give it another name.`); }
  update('schedules', r.item.id, { next: first }); emit(c.user.id, 'changed', { what: 'schedules' }); return { id: r.item.id };
}

const on = (work) => (c) => { if (!hasPlugin(c.user.id, 'calendar')) fail(404, 'Calendar is switched off. You can switch it on in Settings.'); return work(c); };
export const calendarApi = {
  'GET /api/calendar': on(async (c) => {
    const from = Number(c.query.get('from')); const to = Number(c.query.get('to')); const zone = c.query.get('zone'); if (!(from >= 0 && to > from && to - from <= YEAR)) fail(400, 'Ask for a year at most.');
    c.send(200, range(c.user.id, from, to, isZone(zone) ? zone : HOME, (await import('./agent.js')).busy));
  }),
  'POST /api/calendar/items': on(async (c) => c.send(200, add(c.user.id, await c.json()))),
  'PATCH /api/calendar/items/:id': on(async (c) => { const { scope, day, ...patch } = await c.json(); c.send(200, change(c.user.id, c.params.id, patchOf(patch), scope, day)); }),
  'DELETE /api/calendar/items/:id': on((c) => c.send(200, remove(c.user.id, c.params.id, c.query.get('scope') || 'all', c.query.get('day') || ''))),
  'POST /api/calendar/items/:id/done': on(async (c) => { const b = await c.json(); tick(c.user.id, c.params.id, b.day, !!b.done); c.send(200, { ok: true }); }),
  'POST /api/calendar/undo': on(async (c) => { undo(c.user.id, String((await c.json()).undo)); c.send(200, { ok: true }); }),
  'POST /api/calendar/tasks': on(async (c) => c.send(200, taskRow(c, await c.json()))),
  'PATCH /api/calendar/tasks/:id': on(async (c) => { const s = get('SELECT * FROM schedules WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'That does not exist any more.'); c.send(200, taskRow(c, await c.json(), s)); }),
  'GET /api/calendar/file': on((c) => c.bytes(Buffer.from(toIcs(all('SELECT * FROM calendar WHERE user_id=? ORDER BY start', c.user.id).map(itemOf))), 'text/calendar; charset=utf-8', { 'Content-Disposition': 'attachment; filename="calendar.ics"' })),
  'POST /api/calendar/file': on(async (c) => {
    const text = (await c.raw(MOST_BYTES)).toString('utf8'); const zone = c.query.get('zone'); const { items, left } = plainly(() => fromIcs(text, isZone(zone) ? zone : HOME)); const made = []; let had = 0; let wrong = left;
    together(() => { const known = new Set(all("SELECT uid FROM calendar WHERE user_id=? AND uid!='' UNION SELECT id||'@qowdi' FROM calendar WHERE user_id=?", c.user.id, c.user.id).map((r) => r.uid)); for (const x of items) { if (x.uid && known.has(x.uid)) { had++; continue; } let fits; try { fits = { ...cleanItem(x), skip: x.skip, done: x.done }; } catch { wrong++; continue; } if (x.uid) known.add(x.uid); made.push(keep(c.user.id, fits, null, { uid: x.uid })); } });
    changed(c.user.id); c.send(200, { added: made.length, had, left: wrong, ...(made.length && { undo: undoable(c.user.id, [], made) }) });
  }),
};
const patchOf = (b) => Object.fromEntries(['kind', 'title', 'notes', 'place', 'allDay', 'start', 'end', 'zone', 'repeat', 'notify'].filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));

// For the agents, only when the plugin is on
export const CALENDAR_LINE = 'The user has a calendar here. Use calendar_show to see what is in it, and calendar_put for their own appointments and for reminders that only have to be told. Work that you must do yourself at a time goes through plan_later; it shows up in the calendar too.';
const S = (description, extra) => ({ type: 'string', description, ...extra }); const schema = (properties, required = []) => ({ type: 'object', properties, required });
const short = (s, n = 60) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const named = (c, key) => get('SELECT title FROM calendar WHERE id=? AND user_id=?', String(key), c.agent.user_id)?.title; const loose = (v) => typeof v === 'string' ? v.trim().replace(' ', 'T').slice(0, 16) : v;
const dated = (at) => wallOf(at, HOME).replace('T', ' ');
export const calendarTools = (outside) => ({
  calendar_show: { access: 'read', plugin: 'calendar', about: 'See what is in the calendar of the user between two days: their events and reminders, and what agents do.', schema: schema({ from: S('First day, 2030-05-01. Left out: today'), to: S('Last day. Left out: two weeks later') }), title: () => 'Looked at the calendar',
    run(c, a) {
      const from = isDay(a.from) ? a.from : wallOf(now(), HOME).slice(0, 10); const to = isDay(a.to) ? a.to : addDays(from, 13); if (to < from || atOf(to, HOME) - atOf(from, HOME) > YEAR) throw new Error('Ask for a year at most, with the first day first.');
      const d = range(c.agent.user_id, atOf(from, HOME), atOf(addDays(to, 1), HOME)); const names = new Map(all('SELECT id,name FROM agents WHERE user_id=?', c.agent.user_id).map((x) => [x.id, x.name])); const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const lines = d.items.slice(0, 200).map((x) => { const day = x.allDay ? x.day : dated(x.start).slice(0, 10); return `${['event', 'reminder'].includes(x.type) ? `[${x.id}] ` : ''}${DAYS[weekday(day)]} ${x.allDay ? `${day}${x.lastDay !== day ? ` to ${x.lastDay}` : ''}, all day` : `${dated(x.start)}${x.end > x.start ? ` to ${dated(x.end).slice(dated(x.end).startsWith(day) ? 11 : 0)}` : ''}`}: ${x.title}${x.place ? `, ${x.place}` : ''} (${x.type === 'run' ? 'done' : x.type}${x.agentId ? ` by ${names.get(x.agentId)}` : ''}${x.repeat ? ', repeats' : ''}${x.done ? ', ticked off' : ''})`; });
      return lines.length ? outside(lines.join('\n') + (d.items.length > 200 ? `\nAnd ${d.items.length - 200} more. Ask for fewer days.` : '')) : 'Nothing in those days.';
    } },
  calendar_put: { access: 'safe', plugin: 'calendar', about: 'Put an event or a reminder in the calendar of the user, or change one by its id. A reminder is only told at its time, without any work from you.', schema: schema({ id: S('Id of the one to change'), day: S('To change only one day of something that repeats: that day, 2030-05-01'), kind: S('event has a length, reminder is one moment', { enum: ['event', 'reminder'] }), title: S('Short name, in the user\'s language'), start: S('Local date and time, 2030-05-01T09:00, or only the date for a whole day'), end: S('End, in the same way'), repeat: S('How often', { enum: ['never', 'day', 'weekdays', 'week', 'month', 'year'] }), until: S('Last day of the repeat'), place: S('Where'), notes: S('Anything else'), notify: { type: 'integer', description: 'How many minutes before to let the user know. Left out: no message for an event' } }), title: (a) => a.id ? `Changed “${short(a.title) || 'the calendar'}”` : `Put “${short(a.title)}” in the calendar`,
    run(c, a) {
      const b = {}; for (const k of ['kind', 'title', 'place', 'notes', 'notify']) if (a[k] !== undefined && a[k] !== null && a[k] !== '') b[k] = a[k]; const start = loose(a.start); const end = loose(a.end);
      if (start) { b.start = start; b.allDay = start.length === 10; if (!b.allDay) b.zone = HOME; } if (end) b.end = end;
      if (a.repeat) b.repeat = a.repeat === 'weekdays' ? { every: 'week', days: [1, 2, 3, 4, 5], until: a.until || undefined } : a.repeat === 'never' ? null : { every: a.repeat, until: a.until || undefined };
      const key = String(a.id || '').replace(/[[\]]/g, ''); if (!key) { if (b.kind !== 'reminder' && start?.length === 16 && !b.end) b.end = wallOf(atOf(start, HOME) + 3600_000, HOME); const r = add(c.agent.user_id, { zone: HOME, ...b }); return `In the calendar [${r.id}].`; }
      // Only the start was given: it keeps its length.
      const had = own(c.agent.user_id, key); if (start && !end) { b.end = null; if (had.end && !b.allDay && !had.all_day && start.length === 16) b.end = wallOf(atOf(start, HOME) + atOf(had.end, had.zone) - atOf(had.start, had.zone), HOME); }
      const r = change(c.agent.user_id, key, b, a.day ? 'one' : 'all', a.day || ''); return `Changed [${r.id}].`;
    } },
  calendar_remove: { access: 'ask', plugin: 'calendar', about: 'Remove an event or a reminder from the calendar of the user, by its id.', schema: schema({ id: S('Id'), day: S('To remove only one day of something that repeats: that day, 2030-05-01') }, ['id']), title: (a, c) => `Remove “${short(named(c, a.id) || 'something')}” from the calendar`, run(c, a) { remove(c.agent.user_id, String(a.id).replace(/[[\]]/g, ''), a.day ? 'one' : 'all', a.day || ''); return 'Removed.'; } },
});
