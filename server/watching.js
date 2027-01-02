// Things an agent keeps an eye on, and things it does later. The clock in agent.js runs them; here is how they are made, asked and read.
import { all, get, id, insert, now, parse, run, update } from './db.js';
import { emit } from './bus.js';
import { cleanRule, describe, nextRun } from './schedule.js';

const MOST = 30; const SHORTEST = 15;
const line = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
export const active = (userId, agentId) => all(`SELECT * FROM schedules WHERE user_id=? AND enabled=1 ${agentId ? 'AND agent_id=?' : ''} ORDER BY next`, userId, ...(agentId ? [agentId] : []));
export const nextOf = (s, rule = parse(s.rule)) => { const next = nextRun(rule, now(), s.kind !== 'watch' || !!s.nights); return next && s.until && next > s.until ? null : next; };
export const whenOf = (s) => describe(parse(s.rule));
export const cardOf = (s) => ({ id: s.id, kind: s.kind, title: s.title, when: whenOf(s) });

// What a model fills in is often almost right: no kind, 8:00 for 08:00, a day without a time.
function ruleOf(a, kind) {
  const time = typeof a.time === 'string' ? a.time.trim().replace(/^(\d):/, '0$1:') : a.time;
  const how = (['once', 'every', 'daily'].includes(a.kind) && a.kind) || (a.at ? 'once' : time ? 'daily' : a.minutes || kind === 'watch' ? 'every' : 'once');
  if (how === 'once' && !a.at && a.minutes > 0) return cleanRule({ kind: 'once', at: now() + a.minutes * 60_000 });
  if (how === 'once' && !a.at && time) { const d = cleanRule({ kind: 'daily', time, days: a.days }); return { kind: 'once', at: nextRun(d) }; }
  return cleanRule({ kind: how, at: a.at, minutes: kind === 'watch' ? Math.max(SHORTEST, Number(a.minutes) || 240) : a.minutes, time, days: a.days });
}
const none = (v) => !v || /^\s*(none|null|never|no)?\s*$/i.test(String(v));
const untilOf = (v) => { if (none(v)) return null; const at = typeof v === 'number' ? v : new Date(/^\d{4}-\d\d-\d\d$/.test(v) ? `${v}T23:59` : v).getTime(); if (!Number.isFinite(at)) throw new Error('Give the last day as a date, such as 2030-05-01.'); return at; };

// Make one, or change the one it replaces. Returns { item } or, when the same thing is there already, { same }.
// `server`: may it use the server access of the agent later on? What was made without it stays without it.
export function plan(agent, a, kind, from = '', server = 1) {
  const title = line(a.title, 80); const text = String(a.prompt ?? a.look_for ?? '').trim().slice(0, 4000);
  const change = !none(a.replaces); const old = change && get('SELECT * FROM schedules WHERE id=? AND agent_id=?', String(a.replaces).replace(/[[\]]/g, ''), agent.id);
  if (change && !old) throw new Error('Nothing has that id. Look at the list of what you keep an eye on.');
  if (!title || !text) throw new Error('Give a short title and say what to do.');
  const rule = ruleOf(a, kind); const row = { kind, title, prompt: text, rule: JSON.stringify(rule), until: untilOf(a.until), nights: a.nights ? 1 : 0 };
  row.next = nextOf(row, rule); if (!row.next) throw new Error(row.until ? 'That ends before the first check.' : 'That time is in the past.');
  const mine = active(agent.user_id).filter((s) => s.id !== (old && old.id)); const same = mine.find((s) => s.agent_id === agent.id && s.kind === kind && s.title.toLowerCase() === title.toLowerCase()); if (same) return { same };
  if (mine.length >= MOST) throw new Error(`There are already ${MOST} things to keep an eye on. Stop one first.`);
  if (old) update('schedules', old.id, { ...row, enabled: 1, fails: 0, server: old.server && server }); else insert('schedules', { id: id(), user_id: agent.user_id, agent_id: agent.id, origin: from, server, ...row, created: now() });
  emit(agent.user_id, 'changed', { what: 'schedules' });
  return { item: get('SELECT * FROM schedules WHERE id=?', (old && old.id) || get('SELECT id FROM schedules WHERE rowid=last_insert_rowid()').id) };
}
export function stopItem(agent, key) {
  const s = get('SELECT * FROM schedules WHERE id=? AND agent_id=?', String(key).replace(/[[\]]/g, ''), agent.id); if (!s) return null;
  run('DELETE FROM schedules WHERE id=?', s.id); emit(agent.user_id, 'changed', { what: 'schedules' }); return s;
}

export const INITIATIVE = `Take initiative. When the user mentions something that will change or happen later, such as a parcel, a price, a flight, a ticket sale, the weather for a trip, a match, a deadline, an exam, a release, an appointment or an answer they wait for, call watch (to check on it) or plan_later (to remind them or do something at a time) right away in the same answer, without being asked. Do not ask whether you should. Then say so in one short sentence in the user's language, such as "I'll keep an eye on that." Pick a sensible rhythm yourself: a parcel every few hours, a price once a day, a ticket sale shortly before it starts. Give an end date when it has one.
- Call the tool first and write after it. Never offer it as a question ("Shall I remind you?"): do it, and the user can stop it with one tap.
- A missing detail, such as a tracking number, a shop or a time, is no reason to wait. Watch with what you know, or remind them the evening before, and then ask for the detail.
- Only say that you will watch, remind or follow up if the tool worked in this answer.
- Not for small talk, general knowledge, what-if questions or things that are over.
- Nothing twice: look at the list of what you keep an eye on, and change an entry with replaces when the plans change. When something is settled, call stop_watching.`;
// A small model often forgets to act on it. So after an answer it gets this question once, which the user does not see.
export const SECOND_LOOK = () => `(Not from the user. It is now ${new Date().toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' })}. Look once more at the last message of the user, and at what you keep an eye on.
- Did they mention something of their own that is still to come or may still change, such as a parcel, a price, a trip, an exam, a deadline, an appointment or an answer they wait for, and is it not on the list yet? Call watch or plan_later for it now, with what you know. Write titles in the user's language.
- Did something on the list change or get settled? Call it again with replaces, or call stop_watching.
- Otherwise, as with a question about a fact, small talk or anything you doubt, call nothing and write only: no)`;
export const WATCHERS = ['watch', 'plan_later', 'stop_watching'];
export function listed(agent) {
  const list = active(agent.user_id, agent.id); if (!list.length) return '';
  return `What you keep an eye on or will do later:\n${list.map((s) => `[${s.id}] ${s.kind === 'watch' ? 'Watching' : 'Later'}: ${s.title}. ${whenOf(s)}.${s.note ? ` Last seen: ${line(s.note, 120)}` : ''}`).join('\n')}`;
}

export const FORM = `STATUS: one of these words: nothing, news, needs you, done, failed
TITLE: what happened, in a few words
One to three sentences to the user, as you would text them.
SEEN: one line with what you saw now, to compare with next time`;
export function watchPrompt(s, example = '') {
  return `You are checking on something you keep an eye on for the user. Nobody is waiting, and the user only hears from you when it matters.

What: ${s.title}
Look for: ${s.prompt}
${s.note ? `Last time (${new Date(s.last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}) you saw: ${s.note}` : 'This is the first check.'}

It is now ${new Date().toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' })}. Look up how it is now with your tools and compare it with last time. You can only read here.

Answer in exactly this form:
${FORM}

- nothing: nothing changed that the user wants to know. On a first check, this is the usual answer.
- news: something changed that the user wants to know.
- needs you: the user has to decide or do something now.
- done: it happened or it is over, so there is nothing left to check.
- failed: you could not find out.
Keep the words STATUS, TITLE and SEEN in English. Write the rest in the user's language.${example ? ` The user writes like this: "${line(example, 200)}"` : ''}`;
}
export const PLANNED = `(You planned this earlier; nobody is waiting. Do it now and write the result for the user. Only if the user has to decide or do something before you can go on, start with the line "STATUS: needs you" and then "TITLE: " with a few words.)`;

const STATUS = [[/^(needs?\b|waiting for (you|the user))/, 'needs'], [/^(nothing|no\b|none|unchanged|same)/, 'nothing'], [/^(done|finished|over|ended|complete)/, 'done'], [/^(fail|error|unknown|could ?n.t)/, 'failed'], [/^(news|new|update|changed)/, 'news']];
// Small models bend the form a little, so this reads what is there. Without a status it is news: better told than lost.
export function readReport(text, loose = true) {
  // The result of planned work is the user's own text. It only counts as a form when it starts like one.
  if (!loose && !/^[\s>#*_`-]*status[\s*_]*[:：]/i.test(text || '')) { const body = String(text || '').trim(); return { status: body ? 'news' : 'nothing', title: '', seen: '', body }; }
  const out = { status: '', title: '', seen: '', body: '' }; const body = [];
  for (const l of String(text || '').replace(/^```\w*\s*$/gm, '').split('\n')) {
    const m = /^[\s>#*_-]*(status|title|seen|message)[\s*_]*[:：][\s*_]*(.*?)[\s*_]*$/i.exec(l); const key = m?.[1].toLowerCase();
    if (key === 'status' && !out.status) { const v = m[2].toLowerCase().replace(/[^a-z' ]+/g, ' ').trim(); out.status = STATUS.find(([r]) => r.test(v))?.[1] || 'news'; } else if (key === 'title' && !out.title) out.title = line(m[2], 120); else if (key === 'seen') out.seen = line(m[2], 500); else body.push(key === 'message' ? m[2] : l);
  }
  out.body = body.join('\n').trim();
  if (!out.status) out.status = !out.body || /^\W*nothing\W*$/i.test(out.body) ? 'nothing' : 'news';
  if (!out.body) out.body = out.title || out.seen;
  if (!out.body && out.status !== 'failed') out.status = 'nothing';
  return out;
}
