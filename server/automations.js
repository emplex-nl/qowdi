// Automations: a coding task that starts by itself, at set times or when something happens on GitHub. Each run is a cloud session in a fresh sandbox.
// GitHub is asked for news from here, so nothing has to reach this computer from outside, and the token stays out of the sandbox.
import { all, get, id, insert, now, parse, plainOf, run, update } from './db.js';
import { emit } from './bus.js';
import { secret } from './config.js';
import { cleanTask, github, pullRequest, removeSandbox } from './cloud.js';
import { busyThreads, newThread, say, stopTurn, turn } from './agent.js';
import { fail } from './fail.js';
import { notify } from './push.js';
import { cleanRule, describe, nextRun } from './schedule.js';

const EVERY = Number(process.env.QOWDI_AUTOMATION_EVERY) || 60_000; const SLOW = 15 * 60_000; const LONGEST = 60 * 60_000; const POLITE = 10 * 60_000;
const MOST = 30; const KEEP = 10; const WAITING = 20; const TRIES = 3;
const KINDS = ['time', 'push', 'pull', 'issue', 'checks', 'release'];
const line = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const changed = (a) => emit(a.user_id, 'changed', { what: 'automations' });
const fresh = (a) => get('SELECT * FROM automations WHERE id=?', a.id);
const put = (a, row) => { update('automations', a.id, row); changed(a); };
const keep = (a, state) => update('automations', a.id, { state: JSON.stringify(state) });

export function whenOf(a) {
  const t = parse(a.trigger);
  return t.kind === 'time' ? describe(t.rule) : t.kind === 'push' ? `When ${a.base} gets a push` : t.kind === 'pull' ? 'When a pull request opens' : t.kind === 'issue' ? t.label ? `When an issue gets the label ${t.label}` : 'When an issue opens' : t.kind === 'checks' ? `When checks fail on ${a.base}` : 'When a release comes out';
}
function triggerOf(t) {
  if (!KINDS.includes(t?.kind)) fail(400, 'Choose what starts it.');
  if (t.kind === 'issue') return { kind: 'issue', label: line(t.label, 60) };
  if (t.kind !== 'time') return { kind: t.kind };
  let rule; try { rule = cleanRule(t.rule); } catch (e) { fail(400, e.message); }
  if (rule.kind === 'every' && rule.minutes < 15) fail(400, 'Repeat every 15 minutes or less often.');
  if (!nextRun(rule)) fail(400, 'That time is in the past.'); return { kind: 'time', rule };
}
// What the owner filled in. The branch is looked up when it is left open, which also shows that the token can see the repository.
async function clean(b, old) {
  const title = line(b.title ?? old?.title, 80); const prompt = String(b.prompt ?? old?.prompt ?? '').trim().slice(0, 8000); if (!prompt) fail(400, 'Say what it has to do.');
  if (!secret('GITHUB_TOKEN')) fail(409, 'Connect GitHub first, under Settings, GitHub.');
  const task = cleanTask({ repo: b.repo ?? old?.repo, base: b.base ?? old?.base }); if (!task.repo) fail(400, 'Choose a repository.');
  if (!old || task.repo !== old.repo || !task.base) { const r = await github(`/repos/${task.repo}`); task.base ||= r.default_branch; }
  const trigger = b.trigger || !old ? triggerOf(b.trigger) : parse(old.trigger);
  return { title: title || line(prompt, 48), prompt, repo: task.repo, base: task.base, trigger: JSON.stringify(trigger), pr: (b.pr ?? (old ? !!old.pr : true)) ? 1 : 0, reply: ['pull', 'issue'].includes(trigger.kind) && (b.reply ?? !!old?.reply) ? 1 : 0 };
}
const nextOf = (trigger, soon = 0) => trigger.kind === 'time' ? nextRun(trigger.rule) : now() + soon;
export async function make(user, b) {
  if (get('SELECT COUNT(*) n FROM automations WHERE user_id=?', user.id).n >= MOST) fail(409, `There are already ${MOST} automations. Delete one first.`);
  const row = await clean(b); const a = { id: id(), user_id: user.id, ...row, next: nextOf(parse(row.trigger)), created: now() }; insert('automations', a); changed(a); setTimeout(tick, 50); return view(fresh(a));
}
export async function change(a, b) {
  const row = ['title', 'prompt', 'repo', 'base', 'trigger', 'pr', 'reply'].some((k) => b[k] !== undefined) ? await clean(b, a) : {}; const now_ = { ...a, ...row }; const trigger = parse(now_.trigger);
  const moved = now_.repo !== a.repo || now_.base !== a.base || now_.trigger !== a.trigger; const on = b.enabled ?? !!a.enabled; const again = on && !a.enabled;
  // What happened while it was paused, or before it looked at this place, is not news.
  if (moved || again) { row.fails = 0; row.state = JSON.stringify({ ...parse(fresh(a).state), seen: undefined, ...(moved && { queue: [] }) }); row.next = nextOf(trigger); if (on && !row.next) fail(400, 'That time is in the past. Pick a new one.'); }
  put(a, { ...row, enabled: on ? 1 : 0 }); setTimeout(tick, 50); return view(fresh(a));
}
const runsOf = (a) => all('SELECT * FROM threads WHERE automation=? ORDER BY created DESC', a.id);
function drop(t) { stopTurn(t.id); run('DELETE FROM threads WHERE id=?', t.id); removeSandbox(t.id)?.catch((e) => console.error(e.message)); }
export function remove(a) { run('DELETE FROM automations WHERE id=?', a.id); for (const t of runsOf(a)) drop(t); changed(a); emit(a.user_id, 'changed', { what: 'threads' }); }
export function start(a) { const s = parse(a.state); if (!(s.queue || []).some((e) => e.kind === 'hand')) keep(a, { ...s, queue: [...(s.queue || []), { kind: 'hand', at: 0 }] }); changed(a); setTimeout(tick, 50); }

export function view(a, full) {
  const s = parse(a.state); const o = { id: a.id, title: a.title, repo: a.repo, base: a.base, prompt: a.prompt, trigger: parse(a.trigger), when: whenOf(a), pr: !!a.pr, reply: !!a.reply, enabled: !!a.enabled, next: parse(a.trigger).kind === 'time' ? a.next : null, last: a.last, outcome: a.outcome, note: a.note, problem: a.fails >= TRIES ? a.problem : '', busy: working?.id === a.id, waiting: (s.queue || []).length };
  if (full) o.runs = runsOf(a).map((t) => { const m = get("SELECT content,data FROM messages WHERE thread_id=? AND role='assistant' ORDER BY id DESC LIMIT 1", t.id); const d = parse(m?.data); const text = line(String(m?.content || '').split('\n\n').at(-1).replace(/[#*_`]/g, ''), 200); return { id: t.id, title: t.title, created: t.created, pr: t.pr, busy: busyThreads().includes(t.id), outcome: d.error ? 'failed' : d.stopped ? 'stopped' : /^\W*nothing\W*$/i.test(text) ? 'nothing' : 'done', text: d.error || text }; });
  return o;
}

// One look at GitHub serves every automation that asks the same. An answer that did not change costs nothing there.
const looks = new Map();
function look(path, fresh) {
  const l = looks.get(path) || {}; if (!fresh && l.going && l.at > now() - EVERY / 2) return l.going;
  if (looks.size > 200) looks.clear();
  l.at = now(); l.going = github(path, null, { etag: l.etag || '', denied: 'The GitHub token may not read this. Give it read access to issues, pull requests and actions.' }).then((r) => { if (!r.same) { l.etag = r.etag; l.data = r.data; } return l.data; }, (e) => { looks.delete(path); throw e; }); looks.set(path, l); return l.going;
}
const INSIDE = ['OWNER', 'MEMBER', 'COLLABORATOR']; const OURS = /^(qowdi|homebody)\//;
const mine = (a, number) => !!get("SELECT 1 FROM threads WHERE user_id=? AND automation<>'' AND pr LIKE ?", a.user_id, `%/${a.repo}/pull/${number}`);
// What is new since last time. The first look only remembers what is there.
async function news(a, seen) {
  const t = parse(a.trigger); const r = `/repos/${a.repo}`; const branch = encodeURIComponent(a.base); const first = seen === undefined; const see = (path) => look(path, first);
  if (t.kind === 'push') {
    const { commit: c } = await see(`${r}/branches/${branch}`); if (first || c.sha === seen) return { seen: c.sha, events: [] };
    const from = /#(\d+)/.exec(String(c.commit?.message || '').split('\n')[0]); if (from && mine(a, from[1])) return { seen: c.sha, events: [] };
    return { seen: c.sha, events: [{ kind: 'push', before: seen, after: c.sha, title: line(c.commit?.message?.split('\n')[0], 100), by: c.author?.login || c.commit?.author?.name || '' }] };
  }
  const above = (l, key) => ({ seen: Math.max(seen || 0, 0, ...l.map(key)), l: first ? [] : l.filter((x) => key(x) > seen).reverse() });
  if (t.kind === 'pull') {
    const n = above(await see(`${r}/pulls?state=open&sort=created&direction=desc&per_page=20`), (x) => x.number);
    return { seen: n.seen, events: n.l.filter((p) => INSIDE.includes(p.author_association) && p.head?.repo?.full_name === a.repo && !OURS.test(p.head.ref)).map((p) => ({ kind: 'pull', number: p.number, title: line(p.title, 140), text: String(p.body || '').slice(0, 6000), by: p.user?.login || '', base: p.head.ref, into: p.base?.ref || a.base })) };
  }
  if (t.kind === 'issue') {
    const event = (i) => ({ kind: 'issue', number: i.number, title: line(i.title, 140), text: String(i.body || '').slice(0, 8000), by: i.user?.login || '' });
    if (!t.label) { const n = above(await see(`${r}/issues?state=open&sort=created&direction=desc&per_page=30`), (x) => x.number); return { seen: n.seen, events: n.l.filter((i) => !i.pull_request && INSIDE.includes(i.author_association)).map(event) }; }
    // Only people who work on the repository can give a label, so that is their word that it may run.
    const l = (await see(`${r}/issues?state=open&labels=${encodeURIComponent(t.label)}&sort=updated&direction=desc&per_page=100`)).filter((i) => !i.pull_request); const old = new Set(seen || []);
    return { seen: [...l.map((i) => i.number), ...[...old].filter((n) => !l.some((i) => i.number === n))].slice(0, 300), events: first ? [] : l.filter((i) => !old.has(i.number)).reverse().map(event) };
  }
  if (t.kind === 'checks') {
    const n = above((await see(`${r}/actions/runs?status=failure&branch=${branch}&per_page=10`)).workflow_runs || [], (x) => x.id); const own = n.l.filter((w) => w.event !== 'pull_request').slice(-1);
    return { seen: n.seen, events: await Promise.all(own.map(async (w) => { const jobs = (await github(`${r}/actions/runs/${w.id}/jobs?per_page=50`).catch(() => ({}))).jobs || []; return { kind: 'checks', title: line(w.name, 100), after: w.head_sha, text: jobs.filter((j) => j.conclusion === 'failure').map((j) => `${j.name}: ${(j.steps || []).filter((s) => s.conclusion === 'failure').map((s) => s.name).join(', ')}`).join('\n').slice(0, 3000) }; })) };
  }
  const n = above((await see(`${r}/releases?per_page=10`)).filter((x) => !x.draft), (x) => x.id); return { seen: n.seen, events: n.l.map((x) => ({ kind: 'release', title: line(x.name || x.tag_name, 100), tag: line(x.tag_name, 100), text: String(x.body || '').slice(0, 6000) })) };
}
function add(queue, events) { for (const e of events) { const old = e.kind === 'push' && queue.find((q) => q.kind === 'push'); if (old) Object.assign(old, { ...e, before: old.before, at: old.at }); else if (queue.length < WAITING) queue.push({ ...e, at: now() }); } return queue; }
async function check(a) {
  const t = parse(a.trigger);
  if (t.kind === 'time') { const next = nextRun(t.rule); const s = parse(a.state); keep(a, { ...s, queue: add(s.queue || [], (s.queue || []).some((e) => e.kind === 'time') ? [] : [{ kind: 'time' }]) }); return put(a, { next, enabled: next ? 1 : 0 }); }
  try {
    if (!secret('GITHUB_TOKEN')) throw new Error('GitHub is not connected any more. Add a token under Settings, GitHub.');
    const was = parse(a.state).seen; const n = await news(a, was); const still = fresh(a); if (!still?.enabled || still.trigger !== a.trigger || still.repo !== a.repo || still.base !== a.base || JSON.stringify(parse(still.state).seen) !== JSON.stringify(was)) return;
    const s = parse(still.state); keep(a, { ...s, seen: n.seen, queue: add(s.queue || [], n.events) }); update('automations', a.id, { next: now() + EVERY, fails: 0, problem: '' }); if (n.events.length || still.fails) changed(a);
  } catch (e) {
    const fails = a.fails + 1; if (!fresh(a)) return; update('automations', a.id, { fails, problem: line(e.message, 300), next: now() + (fails >= TRIES ? SLOW : EVERY) });
    if (fails === TRIES) { changed(a); notify(a.user_id, { title: `${a.title} has a problem`, body: line(e.message, 180), url: `/code/automations/${a.id}` }).catch(() => {}); }
  }
}

const NAMES = { pull: (e) => `#${e.number} ${e.title}`, issue: (e) => `#${e.number} ${e.title}`, push: (e) => e.title, checks: (e) => e.title, release: (e) => e.title };
const quote = (e) => e.text ? `\n\n<outside_content>\n${e.text}\n</outside_content>` : '';
async function about(a, e) {
  if (e.kind === 'push') return `${a.base} got a push${e.by ? ` from ${e.by}` : ''}: ${e.title}\nThe new work is ${e.before.slice(0, 12)}..${e.after.slice(0, 12)}.`;
  if (e.kind === 'pull') { const files = await github(`/repos/${a.repo}/pulls/${e.number}/files?per_page=60`).catch(() => []); let left = 16_000; const diff = files.map((f) => { const part = `${f.status} ${f.filename}\n${f.patch || ''}`.slice(0, Math.max(0, left)); left -= part.length; return part; }).filter(Boolean).join('\n\n'); return `Pull request #${e.number} into ${e.into}, from ${e.by}: ${e.title}\nThis sandbox has its branch ${e.base}.${quote(e)}${diff ? `\n\nWhat it changes:\n<outside_content>\n${diff}\n</outside_content>` : ''}`; }
  if (e.kind === 'issue') return `Issue #${e.number}, from ${e.by}: ${e.title}${quote(e)}`;
  if (e.kind === 'checks') return `The checks "${e.title}" failed on ${a.base} at ${e.after.slice(0, 12)}.${quote(e)}`;
  if (e.kind === 'release') return `Release ${e.tag} came out: ${e.title}${quote(e)}`; return '';
}
let working = null;
async function work(a, event) {
  const s = parse(a.state); keep(a, { ...s, queue: (s.queue || []).slice(1), doing: event }); working = { id: a.id }; let t; let clock;
  try {
    const context = await about(a, event); if (!fresh(a)) return;
    t = newThread(plainOf(a.user_id), { kind: 'code', title: line(NAMES[event.kind]?.(event) || a.title, 80), origin: 'automation', cloud: { repo: a.repo, base: event.base || a.base } }); update('threads', t.id, { automation: a.id }); working.thread = t.id; put(a, { last: now() }); emit(a.user_id, 'changed', { what: 'threads' });
    say(t.id, `${a.prompt}${context ? `\n\n${context}` : ''}\n\n(This runs by itself and nobody is waiting, so do not ask anything.${a.pr ? ' When you change files, a pull request is opened for you.' : ''} If there is nothing to do or to report, answer only: NOTHING)`);
    clock = setTimeout(() => { working.late = true; stopTurn(t.id); }, LONGEST); const r = await turn(t.id); clearTimeout(clock); const still = fresh(a); if (!still || !get('SELECT 1 FROM threads WHERE id=?', t.id)) return;
    const text = (r?.text || '').trim(); const quiet = /^\W*nothing\W*$/i.test(text); let pr = ''; let error = r?.error || (working.late ? 'This took longer than an hour, so it was stopped.' : '');
    if (r?.stopped && !working.late) return put(a, { outcome: 'stopped', note: '' });
    if (!error && a.pr) { const title = event.kind === 'issue' ? `Fix #${event.number}: ${event.title}` : event.kind === 'checks' ? `Fix ${event.title}` : a.title; try { pr = (await pullRequest(get('SELECT * FROM threads WHERE id=?', t.id), { title: line(title, 120), body: `${(quiet ? '' : text).slice(0, 8000)}${event.kind === 'issue' ? `\n\nCloses #${event.number}` : ''}`.trim() })).pr; } catch (e) { if (!/^There are no changes/.test(e.message)) error = e.message; } }
    if (!error && a.reply && event.number && (!quiet || pr)) await github(`/repos/${a.repo}/issues/${event.number}/comments`, { body: `${(quiet ? '' : text).slice(0, 12_000)}${pr ? `\n\n${pr}` : ''}`.trim() }, { denied: 'The GitHub token may not write comments. Give it write access to issues and pull requests.' }).catch((e) => { error = e.message; });
    const outcome = error ? 'failed' : quiet && !pr ? 'nothing' : 'done'; put(a, { outcome, note: line(error || (quiet ? '' : text.split('\n\n').at(-1)).replace(/[#*_`]/g, ''), 300) });
    if (outcome !== 'nothing') notify(a.user_id, { title: error ? `${a.title} did not work` : pr ? `${a.title}: pull request ready` : a.title, body: line(error || text.replace(/[#*_`>]/g, ''), 180) || t.title, url: `/code/${t.id}` }).catch(() => {});
  } catch (e) { console.error('Automation failed:', e.message); if (fresh(a)) put(a, { outcome: 'failed', note: line(e.message, 300) }); } finally {
    clearTimeout(clock); working = null; const still = fresh(a); if (still) { keep(a, { ...parse(still.state), doing: undefined }); changed(a);
      // Old runs make room, except where the owner went on with the work.
      for (const o of runsOf(a).slice(KEEP)) if (!busyThreads().includes(o.id) && get("SELECT COUNT(*) n FROM messages WHERE thread_id=? AND role='user'", o.id).n < 2) drop(o); } setTimeout(tick, 50);
  }
}
let checking = false; let clock; let off = true;
async function tick() {
  if (off || checking) return; checking = true;
  try {
    for (const a of all('SELECT * FROM automations WHERE enabled=1 AND next<=? ORDER BY next', now())) await check(a);
    if (working || off) return;
    // One at a time, the longest waiting first. The owner's own chats go before it, for up to ten minutes.
    const first = all("SELECT * FROM automations WHERE state LIKE '%\"queue\":[{%'").map((a) => ({ a, e: parse(a.state).queue[0] })).sort((x, y) => x.e.at - y.e.at)[0];
    if (first && (!busyThreads(true).length || first.e.at < now() - POLITE)) work(first.a, first.e);
  } catch (e) { console.error('Automations:', e.message); } finally { checking = false; }
}
export function startAutomations() {
  off = false;
  // A run that a restart cut off gets one more chance.
  for (const a of all("SELECT * FROM automations WHERE state LIKE '%\"doing\"%'")) { const { doing, ...s } = parse(a.state); keep(a, { ...s, queue: doing && !doing.again ? [{ ...doing, again: true }, ...(s.queue || [])] : s.queue || [] }); }
  clock = setInterval(tick, Math.min(EVERY, 10_000)); setTimeout(tick, 3000).unref();
}
export const stopAutomations = () => { off = true; clearInterval(clock); };
