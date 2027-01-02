// Long work in the background. Each task has a thread of its own, so the chat goes on and several can run at once.
// The rows are `goals`; a task is queued, working, waiting (for an OK), teammate (for the answer of one), blocked, done, failed, stopped or handed (to another agent).
import { all, get, id, insert, now, parse, run, update } from './db.js';
import { emit } from './bus.js';
import { useOf } from './coders.js';
import { clean } from './desk.js';
import { fail } from './fail.js';
import { busy, chatFor, newThread, post, say, stepsOf, stopTurn, tell, turn } from './agent.js';

const AT_ONCE = 3;                  // and one of those on a model on this computer, which can only do one thing at a time
const OPEN = 10;                    // unfinished tasks per agent
const LONGEST = 2 * 3600_000;       // of work; waiting for an OK does not count
const TRIES = 3;                    // restarts in the middle of the same task
export const STEPS = 150;
export const ACTIVE = ['queued', 'working', 'waiting', 'teammate'];
export const UNKNOWN = 'Interrupted while this ran. It is not known whether it worked. Do not do it again: look first, or ask the user.';
const going = new Map();            // task id -> what is known while it runs
const listeners = new Set();        // told about every end of a task
let open = false;
const short = (s, n = 80) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const rowOf = (key) => get('SELECT * FROM goals WHERE id=?', key);
const byThread = (threadId) => get('SELECT * FROM goals WHERE thread_id=?', threadId);
const jobOf = (threadId) => [...going.values()].find((j) => j.threadId === threadId);
const put = (g, row) => { update('goals', g.id, { ...row, updated: now() }); emit(g.user_id, 'changed', { what: 'goals' }); };
const spent = (j) => now() - j.since - j.waited - (j.waiting ? now() - j.waiting : 0);

export const onTaskEnd = (fn) => { listeners.add(fn); };
const starters = new Set(); export const onTaskAgain = (fn) => { starters.add(fn); };
let holds = () => false; export const holdTasks = (fn) => { holds = fn; }; // true while a teammate still works for this thread

// Start a task from anywhere. `threadId` is the chat that hears about it; `origin` says where it began, and a mail keeps its stricter rules.
// `by` is who asked for it: 'user' or 'agent'.
export function startTask({ agent, title, text, threadId = '', origin = '', trust = '', project = '', provider = '', by = 'user', card = '', pay = 1, server = 1, files = [] }) {
  if (get(`SELECT COUNT(*) n FROM goals WHERE agent_id=? AND status IN ('queued','working','waiting','teammate')`, agent.id).n >= OPEN) fail(409, `${agent.name || 'This agent'} already has ${OPEN} tasks going. Wait for one to finish, or stop one.`);
  const thread = newThread(agent, { kind: 'goal', title: short(title), origin, trust, project, provider, on: { server } });
  const g = { id: id(), user_id: agent.user_id, agent_id: agent.id, thread_id: thread.id, title: short(title), status: 'queued', home: threadId, by_whom: by, card_id: card, pay, queued: now(), created: now(), updated: now() };
  insert('goals', g); say(thread.id, String(text), { ...(by !== 'user' || card ? { auto: 'What it was asked' } : {}), ...(files.length && { files }) }); emit(agent.user_id, 'changed', { what: 'goals' }); setImmediate(pump); return g;
}

const isLocal = (t) => useOf(t).engine === 'local';
// The agent with the least going on is first, then who waits longest. A task that waits for the user does not keep others waiting.
function pump() {
  if (!open) return;
  for (;;) {
    const jobs = [...going.values()].filter((j) => !j.waiting); if (jobs.length >= AT_ONCE) return;
    const taken = (agentId) => jobs.filter((j) => j.agentId === agentId).length;
    const next = all("SELECT * FROM goals WHERE status='queued' ORDER BY queued").filter((g) => !going.has(g.id) && !busy(g.thread_id))
      .map((g) => ({ g, t: get('SELECT * FROM threads WHERE id=?', g.thread_id) })).filter((x) => x.t && !(isLocal(x.t) && jobs.some((j) => j.local)))
      .sort((a, b) => taken(a.g.agent_id) - taken(b.g.agent_id) || a.g.queued - b.g.queued)[0];
    if (!next) return;
    work(next.g, next.t).catch((e) => console.error('Task failed:', e.message));
  }
}

const lastOf = (threadId) => get('SELECT * FROM messages WHERE thread_id=? ORDER BY id DESC LIMIT 1', threadId);
async function work(g, t) {
  const job = { id: g.id, threadId: g.thread_id, agentId: g.agent_id, local: isLocal(t), since: now(), waited: 0, waiting: 0, stop: false, again: false, limit: '' };
  going.set(g.id, job); put(g, { status: 'working', started: g.started || now(), finished: null });
  let r; let steps = 0; const calls = [];
  try { do { r = await turn(g.thread_id); if (!r) throw new Error('This task was already busy.'); steps += r.steps; calls.push(...r.calls); } while (!r.stopped && !r.error && !job.stop && open && lastOf(g.thread_id)?.role === 'user'); }
  catch (e) { r = { error: e.message, text: '', calls: [] }; }
  going.delete(g.id); const was = rowOf(g.id); if (!was) return pump();
  const sum = { spent: was.spent + spent(job), steps: was.steps + steps };
  // The server is closing: it stays as it is, and the next start looks at how far it came.
  if (r.why === 'ending' || (!open && r.stopped && !job.stop)) { update('goals', g.id, sum); return; }
  if (was.status === 'handed') { put(g, sum); return pump(); }
  if (r.why === 'moved' && !job.stop) { put(g, sum); recover(rowOf(g.id)); return pump(); }
  if (job.again) { put(g, { ...sum, status: 'queued', queued: now() }); return pump(); }
  const stopped = r.stopped || job.stop; const said = (r.text || '').trim(); const stuck = /^[\s#*_>"“]*blocked\b[\s:.*_-]*/i.exec(said);
  let text = stuck ? said.slice(stuck[0].length).trim() || said : said;
  // A task that came from another agent may be turned down.
  const no = g.by_whom === 'team' && /^[\s#*_>"“]*refused\b[\s:.*_-]*/i.exec(said); if (no) text = said.slice(no[0].length).trim() || 'No reason given.';
  const status = stopped ? 'stopped' : r.error ? 'failed' : no ? 'refused' : stuck || job.limit ? 'blocked' : 'done';
  // It asked a teammate and ended its turn: no place and no model is kept busy until the answer comes.
  if (status === 'done' && holds(g.thread_id)) { put(g, { ...sum, status: 'teammate', note: text.slice(0, 2000) }); return pump(); }
  if (job.limit && !stopped && !r.error) text = `${text}\n\n${job.limit === 'time' ? 'I stopped because I worked on this for two hours.' : `I stopped after ${STEPS} steps.`} Tell me to go on if you want the rest.`.trim();
  end(g, status, r.error || text, sum, calls);
  pump();
}
function end(g, status, text, more = {}, calls = []) {
  put(g, { ...more, status, tries: 0, note: text.slice(0, 2000), finished: now() });
  const agent = get('SELECT * FROM agents WHERE id=?', g.agent_id); const row = rowOf(g.id);
  let quiet = false; for (const fn of listeners) try { if (fn(row, { status, text, calls, agent }) === true) quiet = true; } catch (e) { console.error('After a task:', e.message); }
  if (status === 'stopped' || quiet) return;
  const need = status !== 'done';
  const title = status === 'done' ? g.title : status === 'refused' ? `${g.title} was turned down` : status === 'failed' ? `${g.title} did not finish` : `${g.title} needs you`;
  const feed = post(agent, title, text, g.thread_id, { need: need ? 1 : 0 });
  if (g.home) tell({ threadId: g.home, content: text, calls: calls.filter((c) => c.files?.length), watch: { id: g.id, kind: 'task', agentId: g.agent_id, title: g.title, threadId: g.thread_id, status, feed, ...(need && { need }) } });
}

// After a restart a task goes on from what was saved. When something may or may not have happened in the outside world, the user decides first.
function recover(g) {
  const t = get('SELECT * FROM threads WHERE id=?', g.thread_id); if (!t) return put(g, { status: 'stopped' });
  if (!g.started) return end(g, 'failed', 'The server was restarted. Start it again to continue.');
  const last = lastOf(g.thread_id); if (last?.role === 'user') return put(g, { status: 'queued', queued: g.queued || now() });
  if (g.tries >= TRIES) return end(g, 'failed', `I was interrupted ${TRIES + 1} times while I worked on this, so I stopped. Tell me to try again when you want.`);
  const unsure = (parse(last?.data).steps || []).flatMap((s) => s.calls || []).filter((c) => c.unsure);
  if (unsure.length || t.engine) return end(g, 'blocked', `${unsure.length ? `I was interrupted while I did this: ${unsure.map((c) => c.title).join(', ')}. I cannot tell whether it worked, so I did not do it again.` : 'I was interrupted in the middle of this, and I cannot tell what was finished.'} Shall I look how it stands and go on?`);
  say(g.thread_id, 'You were interrupted and can go on now. Carry on where you were. Do not repeat what is already done.', { auto: 'Went on after a restart' });
  put(g, { status: 'queued', queued: g.queued || now(), tries: g.tries + 1 });
}
export function openTasks() { open = true; for (const g of all("SELECT * FROM goals WHERE status IN ('working','waiting')")) recover(g); setTimeout(pump, 2000).unref(); }
export const closeTasks = () => { open = false; };

// What agent.js tells while a task runs
export function taskWaits(threadId, yes) {
  const j = jobOf(threadId); if (!j) return; const g = rowOf(j.id); if (!g) return;
  if (yes && !j.waiting) { j.waiting = now(); put(g, { status: 'waiting' }); setImmediate(pump); } else if (!yes && j.waiting) { j.waited += now() - j.waiting; j.waiting = 0; put(g, { status: 'working' }); }
  if (g.home) emit(g.user_id, 'approval', { threadId: g.home });
}
export function taskOver(threadId, lastStep) { const j = jobOf(threadId); if (!j || j.limit) return !!j?.limit; const g = rowOf(j.id); j.limit = spent(j) + (g?.tries ? g.spent : 0) > LONGEST ? 'time' : lastStep ? 'steps' : ''; return !!j.limit; }
export const taskStep = (threadId) => { const j = jobOf(threadId); const g = j && rowOf(j.id); if (g) emit(g.user_id, 'changed', { what: 'goals' }); };

// Something new was said in a thread. In a task the one who works on it picks it up; anywhere else it is a normal turn.
export async function wake(threadId) {
  const g = byThread(threadId); if (!g) return turn(threadId);
  run('UPDATE feed SET need=0 WHERE thread_id=? AND need=1', threadId); emit(g.user_id, 'changed', { what: 'feed' });
  const j = going.get(g.id); if (j) { if (j.stop) j.again = true; return null; }
  put(g, { status: 'queued', queued: now(), finished: null, tries: 0 }); for (const fn of starters) fn(rowOf(g.id)); pump(); return null;
}
export function stopTask(g) {
  const j = going.get(g.id); if (j) { j.stop = true; j.again = false; stopTurn(g.thread_id); } else if (ACTIVE.includes(g.status)) { put(g, { status: 'stopped', finished: now() }); for (const fn of listeners) fn(rowOf(g.id), { status: 'stopped', text: '', calls: [] }); }
}
// The work goes to somebody else. This side ends without a report.
export function passTask(g) { put(g, { status: 'handed', card_id: '', finished: now() }); if (going.has(g.id)) setTimeout(() => { if (rowOf(g.id)?.status === 'handed') stopTurn(g.thread_id); }, 50); }
export function stopThread(threadId) { const g = byThread(threadId); return g ? stopTask(g) : stopTurn(threadId); }
export function againTask(g) {
  if (going.has(g.id) || ACTIVE.includes(g.status)) fail(409, 'This task is already running.');
  say(g.thread_id, 'Continue from where you stopped and finish the task. Look first at what is already done.', { auto: 'Tried again' }); wake(g.thread_id);
}
export function dropTask(threadId) { const g = byThread(threadId); if (g) { const ran = going.has(g.id); stopTask(g); if (ran) for (const fn of listeners) fn(g, { status: 'stopped', text: '', calls: [] }); run('DELETE FROM goals WHERE id=?', g.id); emit(g.user_id, 'changed', { what: 'goals' }); } }

export function taskView(g) {
  const j = going.get(g.id); const now_ = j ? stepsOf(g.thread_id) : null; const call = now_?.flatMap((s) => s.calls).at(-1);
  const plan = (now_ || parse(lastOf(g.thread_id)?.data).steps || []).flatMap((s) => s.calls || []).findLast((c) => c.name === 'plan_steps' && Array.isArray(c.args?.steps))?.args.steps;
  return { id: g.id, agentId: g.agent_id, threadId: g.thread_id, home: g.home, title: g.title, status: g.status, note: g.note, created: g.created, updated: g.updated, started: g.started, finished: g.finished, spent: g.spent + (j ? spent(j) : 0), steps: g.steps + (now_?.length || 0), doing: j ? call?.title || '' : '', cardId: g.card_id, ...(plan && { part: plan.filter((p) => p.state === 'done').length, parts: plan.length }) };
}
const STATE = { queued: 'waits for its turn', working: 'working on it', waiting: 'waits for an OK of the user', teammate: 'waits for a teammate', refused: 'turned down', handed: 'handed to a teammate', blocked: 'blocked', done: 'done', failed: 'failed', stopped: 'stopped' };
const line = (g) => `[${g.id}] ${g.title}: ${STATE[g.status] || g.status}`;
// What an agent knows about its own tasks, in a chat
export function taskHint(agent) {
  const l = all("SELECT * FROM goals WHERE agent_id=? AND (status IN ('queued','working','waiting','teammate','blocked') OR updated>?) ORDER BY updated DESC LIMIT 8", agent.id, now() - 24 * 3600_000);
  return `For work that takes many steps or a long time, use start_task: it goes on in the background, several at the same time, while you talk. Small things you do right away.${l.length ? ` Your background tasks, for list_tasks, message_task and stop_task:\n${l.map(line).join('\n')}` : ''}`;
}
export const TASK_RULES = `You work on a long task in the background, in a thread of its own. Nobody is reading along, so do not stop halfway to ask something you can find out or decide yourself. Work step by step until it is finished, and check your work. With three or more parts, keep plan_steps up to date.
- When you are finished, end with a short report for the user: the result first, then what you did and what they should know.
- When you cannot go on without the user, begin your answer with the word BLOCKED and say in a few sentences what is done, what is in the way and what you need.
- When a result says it is not known whether something worked, never do it again. Look how it stands, or report it as BLOCKED.`;

const S = (description) => ({ type: 'string', description });
const mine = (c, key) => get('SELECT * FROM goals WHERE id=? AND agent_id=?', String(key), c.agent.id) || (() => { throw new Error('You have no task with that id. See list_tasks.'); })();
const talk = (c) => c.thread.kind === 'chat' ? c.home || c.thread.id : chatFor(c.agent, '', 'Background tasks');
export const taskTools = {
  start_task: { access: 'safe', task: true, about: 'Work on something bigger in the background while the chat goes on. It has its own thread and context. The user is told here when it is done or when it needs them.', schema: { type: 'object', properties: { title: S('Short name, in the user\'s language'), task: S('Everything you need to know to finish it without asking: the goal, what you already found, links, names, file ids, limits, and what the result should look like') }, required: ['title', 'task'] }, title: (a) => `Started “${short(a.title)}” in the background`,
    run(c, a) { if (!String(a.task).trim()) throw new Error('Describe the task.'); const g = startTask({ agent: c.agent, title: a.title, text: a.task, threadId: talk(c), origin: c.thread.automation ? 'automation' : c.thread.kind === 'chat' ? c.thread.origin || '' : c.thread.origin || c.thread.kind, trust: c.thread.trust || '', project: c.thread.project || '', provider: c.thread.provider || '', by: 'agent', server: clean(c) ? 1 : 0 }); c.card({ type: 'task', id: g.id, threadId: g.thread_id, title: g.title }); return `Started [${g.id}]. It runs on its own and reports here. Do not wait for it, and do not do the same work in this chat. Tell the user in one short sentence.`; } },
  list_tasks: { access: 'read', task: true, about: 'See your background tasks: how far they are and what came out.', schema: { type: 'object', properties: {}, required: [] }, title: () => 'Looked at the background tasks', run: (c) => all('SELECT * FROM goals WHERE agent_id=? ORDER BY updated DESC LIMIT 20', c.agent.id).map((g) => { const v = taskView(g); return `${line(g)}. ${v.steps} steps${v.doing ? `, now: ${v.doing}` : ''}${v.note ? `\n  ${short(v.note, 600)}` : ''}`; }).join('\n') || 'There are no background tasks.' },
  message_task: { access: 'safe', task: true, about: 'Send a follow-up to one of your background tasks: new information, a change, or a next step. Also works when it is finished or blocked; then it goes on.', schema: { type: 'object', properties: { id: S('Id of the task'), text: S('What it should know or do') }, required: ['id', 'text'] }, title: (a, c) => `Sent a message to “${short(mine(c, a.id).title)}”`, run(c, a) { const g = mine(c, a.id); const t = get('SELECT origin FROM threads WHERE id=?', g.thread_id);
    // What came in by mail must not end up as an order in a task that has more freedom
    if (c.thread.origin?.startsWith('mail') && !t?.origin?.startsWith('mail')) throw new Error('This started with a mail, so it cannot steer a task of the user.'); if (!clean(c)) update('threads', g.thread_id, { server: 0 }); const m = say(g.thread_id, String(a.text).slice(0, 8000)); emit(c.agent.user_id, 'message', { threadId: g.thread_id, message: m }); wake(g.thread_id); return 'Sent. It goes on with this; the result comes here.'; } },
  stop_task: { access: 'safe', task: true, about: 'Stop one of your background tasks.', schema: { type: 'object', properties: { id: S('Id of the task') }, required: ['id'] }, title: (a, c) => `Stopped “${short(mine(c, a.id).title)}”`, run(c, a) { const g = mine(c, a.id); if (!ACTIVE.includes(g.status)) return 'It was not running.'; stopTask(g); return 'Stopped.'; } },
};

const ofUser = (c) => get('SELECT * FROM goals WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'That does not exist any more.');
export const taskApi = {
  'GET /api/tasks'(c) { const home = c.query.get('thread'); const agent = c.query.get('agent'); c.send(200, all(`SELECT * FROM goals WHERE user_id=? ${home ? 'AND (home=? OR thread_id=?)' : ''} ${agent ? 'AND agent_id=?' : ''} ORDER BY updated DESC LIMIT 60`, c.user.id, ...(home ? [home, home] : []), ...(agent ? [agent] : [])).map(taskView)); },
  'GET /api/goals/:id'(c) { c.send(200, taskView(ofUser(c))); },
  'POST /api/goals/:id/stop'(c) { stopTask(ofUser(c)); c.send(200, { ok: true }); },
  'POST /api/goals/:id/again'(c) { againTask(ofUser(c)); c.send(200, { ok: true }); },
  'DELETE /api/goals/:id'(c) { const g = ofUser(c); if (going.has(g.id)) fail(409, 'Stop this task first.'); run('DELETE FROM goals WHERE id=?', g.id); run('DELETE FROM threads WHERE id=?', g.thread_id); emit(c.user.id, 'changed', { what: 'goals' }); c.send(200, { ok: true }); },
};
