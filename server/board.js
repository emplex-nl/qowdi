// The board: cards in columns, for the user and the agents together. A card for an agent that comes into a "picks up" column becomes a long task.
// Only what happens there starts work. Cards that already lie there, or switching the board on, start nothing.
import { mayServer } from './desk.js';
import { all, get, id, insert, now, parse, run, update } from './db.js';
import { emit } from './bus.js';
import { TRUST } from './agents.js';
import { fail } from './fail.js';
import { fileOf } from './files.js';
import { hasPlugin } from './plugins.js';
import { mayPay, say } from './agent.js';
import { ACTIVE, onTaskAgain, onTaskEnd, startTask, stopTask, wake } from './tasks.js';

run('CREATE TABLE IF NOT EXISTS boards(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INTEGER NOT NULL)');
run("CREATE TABLE IF NOT EXISTS board_columns(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, user_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', who TEXT NOT NULL DEFAULT '[]', cap INTEGER NOT NULL DEFAULT 0, pos INTEGER NOT NULL)");
run("CREATE TABLE IF NOT EXISTS board_cards(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, user_id TEXT NOT NULL, column_id TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', who TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '', files TEXT NOT NULL DEFAULT '[]', pos INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0, goal_id TEXT NOT NULL DEFAULT '', origin TEXT NOT NULL DEFAULT '', trust TEXT NOT NULL DEFAULT '', pay INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, updated INTEGER NOT NULL)");
if (!all('PRAGMA table_info(board_cards)').some((c) => c.name === 'server')) run('ALTER TABLE board_cards ADD COLUMN server INTEGER NOT NULL DEFAULT 0');
run('CREATE TABLE IF NOT EXISTS board_notes(id INTEGER PRIMARY KEY, card_id TEXT NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE, user_id TEXT NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL)');
run('CREATE INDEX IF NOT EXISTS cards_of ON board_cards(board_id,column_id,pos)');

// What a column means to the agents. At most one of each, except plain ones and where they pick up.
export const KINDS = ['', 'pickup', 'doing', 'blocked', 'done', 'closed'];
const DEFAULT = [['Backlog', ''], ['Blocked', 'blocked'], ['Planned', 'pickup'], ['Doing', 'doing'], ['Done', 'done'], ['Closed', 'closed']];
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const short = (s, n = 60) => { s = text(s, 400).replace(/\s+/g, ' '); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
function boardOf(userId) {
  let b = get('SELECT * FROM boards WHERE user_id=? ORDER BY created LIMIT 1', userId);
  if (!b) { b = { id: id(), user_id: userId, created: now() }; insert('boards', b); DEFAULT.forEach(([name, kind], pos) => insert('board_columns', { id: id(), board_id: b.id, user_id: userId, name, kind, pos })); }
  return b;
}
const columnsOf = (b) => all('SELECT * FROM board_columns WHERE board_id=? ORDER BY pos', b.id);
const agentsOf = (userId) => all('SELECT * FROM agents WHERE user_id=? AND plain=0', userId);
const changed = (userId) => emit(userId, 'changed', { what: 'board' });
const note = (card, kind, who, t) => insert('board_notes', { card_id: card.id, user_id: card.user_id, kind, who, text: text(t, 8000), created: now() });
const cardOf = (key) => get('SELECT * FROM board_cards WHERE id=?', key);
const goalOf = (card) => card.goal_id ? get('SELECT * FROM goals WHERE id=? AND card_id=?', card.goal_id, card.id) : null;
const whoOk = (userId, who) => who === '' || who === 'me' || !!get('SELECT 1 FROM agents WHERE id=? AND user_id=? AND plain=0', who, userId);
const count = (columnId) => get('SELECT COUNT(*) n FROM board_cards WHERE column_id=?', columnId).n;
const full = (col) => !!col.cap && count(col.id) >= col.cap;
const colView = (c, known) => ({ id: c.id, name: c.name, kind: c.kind, who: parse(c.who, []).filter((w) => w === 'me' || known.has(w)), cap: c.cap });
const view = (c) => { const g = goalOf(c); return { id: c.id, columnId: c.column_id, title: c.title, text: c.text, who: c.who, due: c.due, label: c.label, files: parse(c.files, []).map((f) => fileOf(c.user_id, f)).filter((f) => f && !f.agent_id).map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size })), comments: get("SELECT COUNT(*) n FROM board_notes WHERE card_id=? AND kind='comment'", c.id).n, ready: !!c.ready, task: g && { id: g.id, threadId: g.thread_id, status: g.status }, created: c.created, updated: c.updated }; };

function place(card, col, before) {
  const list = all('SELECT id FROM board_cards WHERE column_id=? AND id<>? ORDER BY pos,created', col.id, card.id).map((x) => x.id); const at = before ? list.indexOf(before) : -1; list.splice(at < 0 ? list.length : at, 0, card.id);
  list.forEach((key, pos) => run('UPDATE board_cards SET pos=? WHERE id=?', pos, key)); update('board_cards', card.id, { column_id: col.id, updated: now() });
}
// Who takes a card that belongs to nobody yet: the one this column names. Of more agents, the one with the least to do.
function taker(col, userId) {
  const list = parse(col.who, []).filter((w) => whoOk(userId, w)); const agents = list.filter((w) => w !== 'me');
  const load = (a) => get("SELECT COUNT(*) n FROM goals WHERE agent_id=? AND status IN ('queued','working','waiting','teammate')", a).n; return agents.sort((a, b) => load(a) - load(b))[0] || list[0] || '';
}
const brief = (card, again) => { const files = view(card).files; const notes = all("SELECT * FROM board_notes WHERE card_id=? AND kind='comment' ORDER BY id DESC LIMIT 10", card.id).reverse();
  return `${again ? 'This card of the board came back to you. Look at what is already done, and go on.' : 'Work on this card of the board.'}\n\nCard [${card.id}]: ${card.title}${card.text ? `\n${card.text}` : ''}${card.due ? `\nDue: ${card.due}` : ''}${card.label ? `\nLabel: ${card.label}` : ''}${files.length ? `\nFiles: ${files.map((f) => `${f.name} (file id ${f.id}, for read_attachment)`).join(', ')}` : ''}${notes.length ? `\n\nComments:\n${notes.map((n) => `- ${nameOf(n.who)}: ${n.text.slice(0, 800)}`).join('\n')}` : ''}\n\nThe card moves by itself when you finish or are blocked. Use board_comment for progress that is worth knowing. End with your report.`; };
const nameOf = (who) => who === 'me' ? 'The user' : get('SELECT name FROM agents WHERE id=?', who)?.name || 'An agent';

function begin(card) {
  const col = get('SELECT * FROM board_columns WHERE id=?', card.column_id); const agent = card.who && card.who !== 'me' && get('SELECT * FROM agents WHERE id=? AND user_id=? AND plain=0', card.who, card.user_id);
  if (!card.ready || col?.kind !== 'pickup' || !agent || !hasPlugin(card.user_id, 'board')) return false;
  const doing = get("SELECT * FROM board_columns WHERE board_id=? AND kind='doing'", card.board_id); if (doing && full(doing)) return false;
  const old = goalOf(card); if (old && ACTIVE.includes(old.status)) return false;
  // A card an agent wrote never gives the one who takes it more freedom than its writer has, and neither for paying.
  const trust = card.trust ? TRUST[Math.max(0, Math.min(TRUST.indexOf(agent.trust), TRUST.indexOf(card.trust)))] : '';
  if (old && old.agent_id === agent.id) { if (trust) update('threads', old.thread_id, { trust }); update('goals', old.id, { pay: card.pay }); update('threads', old.thread_id, { server: card.server }); update('board_cards', card.id, { ready: 0 }); say(old.thread_id, brief(card, true), { auto: 'Back from the board' }); wake(old.thread_id); return true; }
  let g; try { g = startTask({ agent, title: card.title, text: brief(card), origin: card.origin || 'board', trust, pay: card.pay, server: card.server, card: card.id, by: card.trust ? 'agent' : 'user' }); } catch { return false; }
  update('board_cards', card.id, { ready: 0, goal_id: g.id }); if (doing) place(card, doing); note(card, 'event', agent.id, 'started on this'); return true;
}
// Room came free: the cards that were waiting for it go in order.
const next = (userId) => { for (const c of all('SELECT * FROM board_cards WHERE user_id=? AND ready=1 ORDER BY updated', userId)) begin(c); };
// Somebody put a card here, now. This is the only way work begins.
function arrived(card, who, { trust = '', pay = who === 'me' ? 1 : 0, server = who === 'me' ? 1 : 0 } = {}) {
  const col = get('SELECT * FROM board_columns WHERE id=?', card.column_id);
  if (!card.who) { const t = taker(col, card.user_id); if (t) { update('board_cards', card.id, { who: t }); note(card, 'event', who, `gave this to ${t === 'me' ? 'you' : nameOf(t)}`); } }
  update('board_cards', card.id, { ready: col.kind === 'pickup' ? 1 : 0, trust, pay, server }); begin(cardOf(card.id)); changed(card.user_id);
}
function create(userId, b, who, { origin = '', ...free } = {}) {
  const board = boardOf(userId); const cols = columnsOf(board); const col = b.columnId ? cols.find((c) => c.id === b.columnId) || fail(404, 'That column does not exist any more.') : cols[0];
  const title = text(b.title, 200); if (!title) fail(400, 'Give the card a title.'); if (full(col)) fail(409, `${col.name} is full. It has room for ${col.cap}.`);
  const card = { id: id(), board_id: board.id, user_id: userId, column_id: col.id, created: now(), updated: now(), origin, ...fields(userId, { ...b, title }) }; insert('board_cards', card); place(card, col, who === 'me' ? count(col.id) > 1 ? get('SELECT id FROM board_cards WHERE column_id=? AND id<>? ORDER BY pos LIMIT 1', col.id, card.id)?.id : '' : ''); note(card, 'event', who, 'made this card'); arrived(cardOf(card.id), who, free); return cardOf(card.id);
}
function fields(userId, b) {
  const o = {};
  if (b.title !== undefined) o.title = text(b.title, 200) || fail(400, 'Give the card a title.'); if (b.text !== undefined) o.text = text(b.text, 20_000); if (b.label !== undefined) o.label = text(b.label, 30);
  if (b.due !== undefined) { o.due = text(b.due, 10); if (o.due && (!/^\d{4}-\d{2}-\d{2}$/.test(o.due) || Number.isNaN(Date.parse(o.due)))) fail(400, 'That is not a date.'); }
  if (b.who !== undefined) { o.who = text(b.who, 40); if (!whoOk(userId, o.who)) fail(400, 'That agent does not exist any more.'); }
  if (Array.isArray(b.files)) o.files = JSON.stringify(b.files.slice(0, 20).map((f) => fileOf(userId, f?.id || f)).filter((f) => f && !f.agent_id).map((f) => f.id));
  return o;
}
function change(card, b, who, free) {
  const o = fields(card.user_id, b); update('board_cards', card.id, { ...o, updated: now() });
  if (o.who !== undefined && o.who !== card.who) { const g = goalOf(card); if (g && ACTIVE.includes(g.status)) { update('board_cards', card.id, { goal_id: '' }); stopTask(g); } note(card, 'event', who, o.who ? `gave this to ${o.who === 'me' ? 'you' : nameOf(o.who)}` : 'took the name off'); arrived(cardOf(card.id), who, free); }
  changed(card.user_id); return cardOf(card.id);
}
function move(card, col, who, { before, ...free } = {}) {
  const same = col.id === card.column_id; if (!same && full(col)) fail(409, `${col.name} is full. It has room for ${col.cap}.`);
  place(card, col, before); if (same) return changed(card.user_id);
  // Taken off the table while an agent works on it: then it stops. Its card stays where you put it.
  const g = goalOf(card); if (who === 'me' && g && ACTIVE.includes(g.status) && col.kind !== 'doing') { update('board_cards', card.id, { goal_id: '' }); stopTask(g); update('board_cards', card.id, { goal_id: g.id }); }
  note(card, 'event', who, `moved this to ${col.name}`); arrived(cardOf(card.id), who, free); next(card.user_id);
}
const toKind = (card, kind) => { const col = get('SELECT * FROM board_columns WHERE board_id=? AND kind=?', card.board_id, kind); if (col && col.id !== card.column_id) { place(card, col); note(card, 'event', card.who || 'me', `moved this to ${col.name}`); } };
onTaskEnd((g, { status, text: said }) => {
  const card = g.card_id && cardOf(g.card_id); if (!card || card.goal_id !== g.id) return; const at = get('SELECT kind FROM board_columns WHERE id=?', card.column_id)?.kind;
  note(card, 'comment', g.agent_id, status === 'stopped' ? 'This was stopped.' : said || 'Done.');
  // Where the user put it in the meantime wins. Put back to be picked up, it starts again.
  if (!(status === 'stopped' && card.ready) && ['doing', 'pickup', ''].includes(at)) toKind(card, status === 'done' ? 'done' : 'blocked'); changed(card.user_id); setImmediate(() => next(card.user_id));
});
onTaskAgain((g) => { const card = g.card_id && cardOf(g.card_id); if (card && card.goal_id === g.id) { toKind(card, 'doing'); changed(card.user_id); } });
// Another agent takes over, or gives it back.
export function passCard(cardId, g, from) { const card = cardOf(cardId); if (!card) return; update('board_cards', card.id, { who: g.agent_id, goal_id: g.id, ready: 0, updated: now() }); update('goals', g.id, { card_id: card.id }); note(card, 'event', from, `handed this to ${nameOf(g.agent_id)}`); toKind(cardOf(card.id), 'doing'); changed(card.user_id); }
export const cardFor = (agent, key) => get('SELECT * FROM board_cards WHERE id=? AND user_id=? AND who=?', key, agent.user_id, agent.id);
export const cardText = (card) => brief(card);
export function dropWorker(agent) { for (const c of all('SELECT * FROM board_cards WHERE who=?', agent.id)) update('board_cards', c.id, { who: '', ready: 0, goal_id: '' }); changed(agent.user_id); }
function comment(card, who, t) {
  const said = text(t, 8000); if (!said) fail(400, 'Write something first.'); note(card, 'comment', who, said); update('board_cards', card.id, { updated: now() });
  // Your words reach the agent that works on it, or that is stuck on it.
  const g = who === 'me' && goalOf(card); if (g && [...ACTIVE, 'blocked'].includes(g.status)) { const m = say(g.thread_id, said); emit(card.user_id, 'message', { threadId: g.thread_id, message: m }); wake(g.thread_id); } changed(card.user_id);
}

const need = (c) => { if (!hasPlugin(c.user.id, 'board')) fail(404, 'The board is off. You can turn it on under Plugins.'); return boardOf(c.user.id); };
const cardIn = (c) => { need(c); return get('SELECT * FROM board_cards WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'That card does not exist any more.'); };
export const boardApi = {
  'GET /api/board'(c) { const b = need(c); const known = new Set(agentsOf(c.user.id).map((a) => a.id)); c.send(200, { id: b.id, columns: columnsOf(b).map((x) => colView(x, known)), cards: all('SELECT * FROM board_cards WHERE board_id=? ORDER BY pos,created', b.id).map(view) }); },
  // The whole set of columns at once. Cards of a column that goes need a new place.
  async 'POST /api/board/columns'(c) {
    const b = need(c); const { columns, moves = {} } = await c.json(); if (!Array.isArray(columns) || !columns.length || columns.length > 12) fail(400, 'A board has one to twelve columns.');
    const old = columnsOf(b); const list = columns.map((x) => ({ id: old.some((o) => o.id === x?.id) ? x.id : id(), name: text(x?.name, 40) || fail(400, 'Give every column a name.'), kind: KINDS.includes(x?.kind) ? x.kind : '', who: JSON.stringify([...new Set(Array.isArray(x?.who) ? x.who : [])].filter((w) => w && whoOk(c.user.id, w)).slice(0, 20)), cap: Math.min(99, Math.max(0, Math.round(Number(x?.cap)) || 0)) }));
    if (new Set(list.map((x) => x.id)).size !== list.length) fail(400, 'A column is in the list twice.'); for (const k of KINDS.slice(2)) if (list.filter((x) => x.kind === k).length > 1) fail(400, 'Only one column can be for work in progress, one for blocked, one for done and one for closed.');
    const goneOnes = old.filter((o) => !list.some((x) => x.id === o.id)); for (const o of goneOnes) if (count(o.id) && !list.some((x) => x.id === moves[o.id])) fail(400, `Choose where the cards of ${o.name} go.`);
    for (const [pos, x] of list.entries()) old.some((o) => o.id === x.id) ? update('board_columns', x.id, { ...x, pos }) : insert('board_columns', { ...x, pos, board_id: b.id, user_id: c.user.id });
    for (const o of goneOnes) { const to = list.find((x) => x.id === moves[o.id]); for (const k of all('SELECT * FROM board_cards WHERE column_id=? ORDER BY pos', o.id)) { update('board_cards', k.id, { ready: 0 }); place(k, to); } run('DELETE FROM board_columns WHERE id=?', o.id); }
    changed(c.user.id); c.send(200, { ok: true });
  },
  async 'POST /api/board/cards'(c) { need(c); c.send(200, view(create(c.user.id, await c.json(), 'me'))); },
  'GET /api/board/cards/:id'(c) { const k = cardIn(c); c.send(200, { ...view(k), notes: all('SELECT id,kind,who,text,created FROM board_notes WHERE card_id=? ORDER BY id', k.id) }); },
  async 'PATCH /api/board/cards/:id'(c) { c.send(200, view(change(cardIn(c), await c.json(), 'me'))); },
  async 'POST /api/board/cards/:id/move'(c) { const k = cardIn(c); const b = await c.json(); const col = get('SELECT * FROM board_columns WHERE id=? AND board_id=?', text(b.columnId, 40), k.board_id) || fail(404, 'That column does not exist any more.'); move(k, col, 'me', { before: text(b.before, 40) }); c.send(200, view(cardOf(k.id))); },
  async 'POST /api/board/cards/:id/comments'(c) { comment(cardIn(c), 'me', (await c.json()).text); c.send(200, { ok: true }); },
  'POST /api/board/cards/:id/start'(c) { const k = cardIn(c); const col = get('SELECT * FROM board_columns WHERE id=?', k.column_id); if (!k.who || k.who === 'me') fail(400, 'Give this card to an agent first.'); if (col.kind !== 'pickup') { const to = columnsOf({ id: k.board_id }).find((x) => x.kind === 'pickup') || fail(400, 'There is no column where agents pick up cards. You can set one under Columns.'); move(k, to, 'me'); } else { arrived(k, 'me'); } c.send(200, view(cardOf(k.id))); },
  'DELETE /api/board/cards/:id'(c) { const k = cardIn(c); const g = goalOf(k); run('DELETE FROM board_cards WHERE id=?', k.id); if (g) stopTask(g); changed(c.user.id); c.send(200, { ok: true }); },
};

const S = (description) => ({ type: 'string', description });
const mine = (c, key) => get('SELECT * FROM board_cards WHERE id=? AND user_id=?', String(key), c.agent.user_id) || (() => { throw new Error('No card has that id. See board_list.'); })();
const columnBy = (c, name) => { const l = columnsOf(boardOf(c.agent.user_id)); return l.find((x) => x.name.toLowerCase() === String(name).trim().toLowerCase()) || (() => { throw new Error(`There is no such column. The columns are: ${l.map((x) => x.name).join(', ')}.`); })(); };
const personBy = (c, name) => { const n = String(name ?? '').trim().toLowerCase(); if (!n || n === 'nobody') return ''; if (['user', 'the user', 'me'].includes(n)) return 'me'; return agentsOf(c.agent.user_id).find((a) => a.name.toLowerCase() === n)?.id || (() => { throw new Error('No agent has that name.'); })(); };
// Work on a card does not start other cards, so agents cannot keep each other going without the user.
const calm = (c, col) => { if (col.kind === 'pickup' && c.thread.kind === 'goal') throw new Error(`A card in ${col.name} starts work right away, and that is not possible from a background task. Put it in another column; the user decides when it starts.`); };
const from = (c) => c.thread.origin?.startsWith('mail') ? c.thread.origin : c.thread.automation ? 'automation' : '';
const freeOf = (c) => ({ trust: c.thread.trust || c.agent.trust, pay: mayPay(c) ? 1 : 0, server: mayServer(c) ? 1 : 0 });
// What an agent writes on a card of somebody else counts too: a mail stays a mail, and a card that waits for its turn gets no more freedom than who changed it.
const touch = (c, k) => { const f = freeOf(c); const least = k.trust ? TRUST[Math.max(0, Math.min(TRUST.indexOf(f.trust), TRUST.indexOf(k.trust)))] : f.trust; const o = { ...(from(c) && !k.origin.startsWith('mail') && { origin: from(c) }), ...(k.ready && { trust: least, pay: Math.min(k.pay, f.pay), server: Math.min(k.server, f.server) }) }; if (Object.keys(o).length) update('board_cards', k.id, o); return mine(c, k.id); };
const schema = (properties, required) => ({ type: 'object', properties, required });
const edits = (c, a) => ({ ...(a.title !== undefined && { title: a.title }), ...(a.text !== undefined && { text: a.text }), ...(a.assignee !== undefined && { who: personBy(c, a.assignee) }), ...(a.due !== undefined && { due: a.due }), ...(a.label !== undefined && { label: a.label }) });
const CARD = { title: S('What has to happen, in a few words'), text: S('Everything somebody needs to do it'), assignee: S('Name of an agent, "user" for the user, or empty for nobody'), due: S('Date, 2030-05-01'), label: S('One short word') };
export const boardTools = {
  board_list: { access: 'read', board: true, about: 'See the board the user shares with the agents: columns with their cards.', schema: schema({ words: S('Only cards with these words') }, []), title: () => 'Looked at the board', run(c, a) {
    const b = boardOf(c.agent.user_id); const w = text(a.words, 100).toLowerCase(); const mean = { pickup: ' (agents start on cards here)', doing: ' (in progress)', blocked: ' (waiting)', done: ' (finished)', closed: ' (put away)' };
    return columnsOf(b).map((col) => { const l = all('SELECT * FROM board_cards WHERE column_id=? ORDER BY pos', col.id).filter((k) => !w || `${k.title} ${k.text} ${k.label}`.toLowerCase().includes(w)); return `${col.name}${mean[col.kind] || ''}: ${l.length}\n${l.slice(0, 30).map((k) => `- [${k.id}] ${k.title}${k.who ? `, for ${k.who === 'me' ? 'the user' : nameOf(k.who)}` : ''}${k.due ? `, due ${k.due}` : ''}${k.text && w ? `\n  ${short(k.text, 400)}` : ''}`).join('\n')}`; }).join('\n'); } },
  board_create: { access: 'safe', board: true, about: 'Put a new card on the board. A card for an agent in a column where agents start on cards is picked up right away.', schema: schema({ ...CARD, column: S('Name of the column. Leave out for the first one') }, ['title']), title: (a) => `Put “${short(a.title)}” on the board`, run(c, a) { const col = a.column ? columnBy(c, a.column) : columnsOf(boardOf(c.agent.user_id))[0]; calm(c, col); const k = create(c.agent.user_id, { ...edits(c, a), columnId: col.id }, c.agent.id, { ...freeOf(c), origin: from(c) }); c.card({ type: 'card', id: k.id, title: k.title }); return `Made card [${k.id}] in ${get('SELECT name FROM board_columns WHERE id=?', k.column_id).name}.`; } },
  board_update: { access: 'safe', board: true, about: 'Change a card on the board: title, text, who it is for, date or label.', schema: schema({ id: S('Card id'), ...CARD }, ['id']), title: (a, c) => `Changed the card “${short(mine(c, a.id).title)}”`, run(c, a) { const k = mine(c, a.id); const col = get('SELECT * FROM board_columns WHERE id=?', k.column_id); const o = edits(c, a); if (o.who) calm(c, col); change(touch(c, k), o, c.agent.id, freeOf(c)); return 'Changed.'; } },
  board_move: { access: 'safe', board: true, about: 'Move a card on the board to another column.', schema: schema({ id: S('Card id'), column: S('Name of the column') }, ['id', 'column']), title: (a, c) => `Moved “${short(mine(c, a.id).title)}” to ${short(a.column, 30)}`, run(c, a) { const k = mine(c, a.id); const col = columnBy(c, a.column); calm(c, col); move(touch(c, k), col, c.agent.id, freeOf(c)); return `It is in ${col.name} now.`; } },
  board_comment: { access: 'safe', board: true, about: 'Write a comment on a card of the board, such as progress or a question.', schema: schema({ id: S('Card id'), text: S('The comment') }, ['id', 'text']), title: (a, c) => `Commented on “${short(mine(c, a.id).title)}”`, run(c, a) { comment(touch(c, mine(c, a.id)), c.agent.id, a.text); return 'Written.'; } },
};
