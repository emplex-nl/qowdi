// The calendar of Sam, who lives in this page. The sums are the ones of the real server.
import { addDays, ahead, atOf, changeItem, cleanItem, daysAt, fromIcs, hums, isDay, occurrences, removeItem, ruleAt, sayRepeat, toIcs, wallOf, weekday } from '../../../server/dates.js';
import { describe, nextRun } from '../../../server/schedule.js';
import { cards } from './work.js';

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; const DAY = 86400_000; const now0 = Date.now(); const today = wallOf(now0, ZONE).slice(0, 10); const on = (wd, week = 0) => addDays(today, ((wd - weekday(today) + 7) % 7) + week * 7); const back = (wd) => addDays(on(wd), -56);
const year = +today.slice(0, 4); const june = `${today > `${year}-06-20` ? year + 1 : year}-06-20`;
const item = (id, title, start, end, more) => ({ id, uid: '', skip: [], done: [], ...cleanItem({ kind: 'event', title, start, end, allDay: start.length === 10, zone: ZONE, notify: null, ...more }) });
const at = (day, a, b) => [`${day}T${a}`, `${day}T${b}`]; const weekly = (...days) => ({ repeat: { every: 'week', step: 1, days } });
export function calendarRoutes(d, { changed, fresh, No }) {
  let mine = [
    item('c-dentist', 'Dentist', ...at(on(4), '09:30', '10:15'), { place: 'Kerkstraat 12', notify: 60, notes: 'Ask about the chipped tooth.' }), item('c-standup', 'Standup', ...at(back(1), '09:15', '09:30'), weekly(1, 2, 3, 4, 5)), item('c-mira', 'Lunch with Mira', ...at(today, '13:00', '14:00'), { place: 'Café Linden', notify: 30 }),
    item('c-design', 'Design review', ...at(back(2), '14:00', '15:30'), weekly(2)), item('c-climb', 'Climbing', ...at(back(3), '19:00', '21:00'), { place: 'The old harbour', ...weekly(3) }), item('c-onetoone', 'One to one with Lena', ...at(back(4), '14:30', '15:00'), weekly(4)), item('c-focus', 'No meetings', ...at(back(5), '09:45', '12:00'), weekly(5)),
    item('c-wedding', 'Wedding of Noor and Ben', june, addDays(june, 1), { place: 'Orchard House' }), item('c-trip', 'Parents visiting', on(5), addDays(on(5), 2)), item('c-rent', 'Look at the energy bill', `${today.slice(0, 8)}28T10:00`, null, { kind: 'reminder', notify: 0, repeat: { every: 'month', step: 1 } }),
    item('c-plants', 'Water the plants', `${back(6)}T10:00`, null, { kind: 'reminder', notify: 0, ...weekly(6) }), item('c-gift', 'Order a present for Noor', `${addDays(today, 1)}T18:00`, null, { kind: 'reminder', notify: 0 }), item('c-birthday', 'Mira’s birthday', addDays(today, 16), addDays(today, 16), { repeat: { every: 'year', step: 1 } }),
  ];
  const before = new Map(); const undoable = () => { const k = fresh('undo'); before.set(k, structuredClone(mine)); return k; }; const own = (id) => mine.find((x) => x.id === id) || (() => { throw new No(404, 'That does not exist any more.'); })();
  const plainly = (f) => { try { return f(); } catch (e) { throw new No(e.status || 400, e.message); } };
  const task = (b, old) => { const was = old?.rule; const rule = b.at === undefined ? was : plainly(() => ruleAt({ at: b.at, repeat: b.repeat, days: b.days, zone: ZONE }, ZONE)); const next = rule.kind === 'once' ? rule.at : nextRun(rule, Math.max(Date.now(), b.at - 1 || 0) - 1); if (next <= Date.now()) throw new No(400, 'That time is in the past.'); return { agentId: b.agentId || old.agentId, title: (b.title ?? old?.title) || b.prompt.slice(0, 60), prompt: b.prompt ?? old.prompt, rule, when: describe(rule), next, until: b.until ? atOf(`${b.until}T23:59`, ZONE) : 0, enabled: true }; };
  // What the agents have done: the plans of the past weeks, each time they ran.
  const past = (s, from, to) => { const list = []; if (s.rule.kind !== 'daily' || s.kind === 'watch') return list; for (let t = nextRun(s.rule, Math.max(from, now0 - 42 * DAY)); t < Math.min(to, Date.now()); t = nextRun(s.rule, t)) list.push(t); return list; };
  return {
    'GET calendar'(b, q) {
      const from = +q.get('from'); const to = +q.get('to'); const items = []; const t = Date.now(); const plans = []; const quiet = []; const seen = [];
      for (const x of mine) { const l = occurrences(x, from, to, ZONE); if (l.length) seen.push({ ...x, says: sayRepeat(x.repeat) }); for (const o of l) items.push({ key: `${x.id}@${o.day}`, id: x.id, type: x.kind, title: x.title, ...o, ...(x.allDay && { allDay: true }), ...(x.repeat && { repeat: true }), ...(x.place && { place: x.place }), ...(x.done.includes(o.day) && { done: true }) }); }
      for (const s of d.schedules) {
        const { rule } = s; if (!s.enabled) continue; if (hums(rule)) { if (to > t) quiet.push({ id: s.id, agentId: s.agentId, kind: s.kind, title: s.title, when: s.when, from: s.next, until: s.until }); continue; }
        plans.push({ id: s.id, agentId: s.agentId, kind: s.kind, title: s.title, prompt: s.prompt, when: s.when, repeat: rule.kind === 'once' ? 'never' : rule.days.length === 7 ? 'day' : 'week', ...(rule.kind === 'daily' && { days: daysAt(rule, s.next, ZONE, ZONE) }), until: s.until || null, next: s.next, enabled: true, threadId: s.threadId || '', note: s.note, outcome: s.outcome });
        for (const a of ahead(rule, s.next, { from, to, until: s.until || undefined, nights: true })) items.push({ key: `${s.id}@${a}`, id: s.id, type: 'task', agentId: s.agentId, title: s.title, start: a, end: a, ...(rule.kind !== 'once' && { repeat: true }), ...(s.kind === 'watch' && { watch: true }) });
        for (const a of past(s, from, to)) items.push({ key: `run${s.id}${a}`, id: s.id, type: 'run', agentId: s.agentId, title: s.title, start: a, end: a + 4 * 60_000, threadId: s.threadId || '' });
      }
      for (const f of d.feed) if (f.scheduleId === 'w-tickets' && f.created >= from && f.created < to) items.push({ key: `news${f.id}`, id: f.scheduleId, type: 'run', agentId: f.agentId, title: f.title, start: f.created, end: f.created, threadId: f.threadId, news: true });
      for (const g of d.goals) { const on = ['queued', 'working', 'waiting', 'teammate'].includes(g.status); const start = g.started || g.updated - 90 * 60_000; const end = on ? t : g.finished || g.updated; if (start < to && end >= from) items.push({ key: `goal${g.id}`, id: g.id, type: 'goal', agentId: g.agentId, title: g.title, start, end, threadId: g.threadId, note: g.note, ...(on && { running: true }), ...(g.status === 'blocked' && { failed: true }) }); }
      for (const k of cards()) if (k.due) { const start = atOf(k.due, ZONE); const end = atOf(addDays(k.due, 1), ZONE); if (start < to && end > from) items.push({ key: `card${k.id}`, id: k.id, type: 'card', title: k.title, day: k.due, lastDay: k.due, start, end, allDay: true, ...(k.who && k.who !== 'me' && { agentId: k.who }), ...(['c5', 'c6'].includes(k.columnId) && { done: true }) }); }
      for (const a of d.automations) if (a.enabled && a.next && a.trigger.rule) for (const s of ahead(a.trigger.rule, a.next, { from, to })) items.push({ key: `${a.id}@${s}`, id: a.id, type: 'automation', title: a.title, start: s, end: s, repeat: true, note: `${a.when}, in ${a.repo}` });
      return { zone: ZONE, items: items.sort((x, y) => x.start - y.start), mine: seen, plans, quiet };
    },
    'POST calendar/items'(b) { const undo = undoable(); const x = plainly(() => ({ id: fresh('c'), uid: '', skip: [], done: [], ...cleanItem(b) })); mine.push(x); changed('calendar'); return { id: x.id, undo }; },
    'PATCH calendar/items/:id'(b, q, id) { const { scope = 'all', day = '', ...patch } = b; const undo = undoable(); const { save, add } = plainly(() => changeItem(own(id), patch, scope, day)); mine = mine.map((x) => x.id === id ? { ...x, ...save } : x); const key = fresh('c'); if (add) mine.push({ skip: [], done: [], ...add, id: key }); changed('calendar'); return { id: add ? key : id, undo }; },
    'DELETE calendar/items/:id'(b, q, id) { const undo = undoable(); const { drop, save } = plainly(() => removeItem(own(id), q.get('scope') || 'all', q.get('day') || '')); mine = drop ? mine.filter((x) => x.id !== id) : mine.map((x) => x.id === id ? { ...x, ...save } : x); changed('calendar'); return { undo }; },
    'POST calendar/items/:id/done'(b, q, id) { const x = own(id); const day = x.repeat && isDay(b.day) ? b.day : x.start.slice(0, 10); x.done = [...x.done.filter((v) => v !== day), ...(b.done ? [day] : [])]; changed('calendar'); return { ok: true }; },
    'POST calendar/undo'(b) { const was = before.get(b.undo); if (!was) throw new No(404, 'This is too long ago to undo.'); before.delete(b.undo); mine = was; changed('calendar'); return { ok: true }; },
    'POST calendar/tasks'(b) { const s = { id: fresh('w'), kind: 'do', note: '', outcome: '', nights: false, fails: 0, busy: false, last: 0, ...task(b) }; d.schedules.push(s); changed('schedules'); return { id: s.id }; },
    'PATCH calendar/tasks/:id'(b, q, id) { const s = d.schedules.find((x) => x.id === id); if (!s) throw new No(404, 'That does not exist any more.'); Object.assign(s, task(b, s)); changed('schedules'); return { id }; },
    'GET calendar/file': () => new Response(toIcs(mine), { headers: { 'Content-Type': 'text/calendar' } }),
    async 'POST calendar/file'(b) { const text = await b.text(); const { items, left } = plainly(() => fromIcs(text, ZONE)); const undo = undoable(); const known = new Set(mine.flatMap((x) => [x.uid, `${x.id}@qowdi`])); const add = items.filter((x) => !x.uid || !known.has(x.uid)); for (const x of add) mine.push({ skip: [], done: [], ...x, id: fresh('c') }); changed('calendar'); return { added: add.length, had: items.length - add.length, left, ...(add.length && { undo }) }; },
  };
}
