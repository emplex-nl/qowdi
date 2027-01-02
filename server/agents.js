// What an agent is made of, with one set of limits for the app and for an agent that makes another one.
import { validateAvatar } from 'open-bot-avatar';
import { get, id, insert, now, parse, update } from './db.js';
import { emit } from './bus.js';
import { fail } from './fail.js';
import { newThread } from './agent.js';
import { voices } from './provider.js';
import { startTask } from './tasks.js';
import { BOT_EYES, BOT_SHAPES, DEPTH, FINISHES, HEX, ITEMS, LOBE_HEX, MOODS } from './looks.js';

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
export const TRUST = ['ask', 'edits', 'full'];
const SHAPES = ['lobot', 'face', 'cloud', 'ghost', 'cat', 'bear', 'bunny', 'frog', 'robot', 'star', 'cookie', 'pudding', 'bowl', 'mug', 'sprout', 'bulb', 'chat', 'book', 'magnifier', 'rocket', 'shield', 'tile', 'hex', 'capsule'];
const COLORS = ['geekblue', 'red', 'volcano', 'orange', 'green', 'cyan', 'purple', 'magenta', 'gray', 'ink'];
// A drawing of someone's own goes past the engine once: it allows an outline and two eyes, within limits. Later readings take the answer from here.
const seen = new Map();
function ownFace(x) { const k = JSON.stringify(x ?? null); let v = seen.get(k); if (!v) { const r = validateAvatar(x); v = r.ok ? { face: r.value } : { why: String(r.errors[0]?.message || r.errors[0]) }; if (seen.size > 300) seen.clear(); if (k.length < 9000) seen.set(k, v); } return v; }
export function cleanLook(l) {
  l = l && typeof l === 'object' ? l : {}; const pick = (v, list) => list.includes(v) ? v : list[0]; const hex = (v, usual) => HEX.test(String(v).toLowerCase()) ? String(v).toLowerCase() : usual;
  const more = { about: text(l.about, 600), portrait: /^[\w-]{12}$/.test(l.portrait || '') ? l.portrait : '' };
  if (l.kind === 'openbot') return { kind: 'openbot', shape: pick(l.shape, BOT_SHAPES), color: hex(l.color, '#0a0a0c'), eyes: pick(l.eyes, BOT_EYES), ...more };
  if (l.kind === 'advanced') { const own = l.shape === 'own' ? ownFace(l.own).face : null; const depth = Math.round(Number(l.depth ?? 6)); return { kind: 'advanced', shape: own ? 'own' : pick(l.shape, ITEMS), color: hex(l.color, '#ff6a1a'), eyes: hex(l.eyes, '#1a1a1a'), finish: pick(l.finish, FINISHES), mood: pick(l.mood, MOODS), depth: Number.isFinite(depth) ? Math.min(DEPTH, Math.max(0, depth)) : 6, ...(own && { own }), ...more }; }
  // Agents made before the drawn faces changed had a hue: keep roughly the same colour, and a shape of their own
  if (!l.color && Number.isFinite(l.hue)) l = { ...l, color: ['red', 'orange', 'orange', 'green', 'green', 'cyan', 'cyan', 'geekblue', 'geekblue', 'purple', 'magenta', 'magenta'][Math.floor((((l.hue % 360) + 360) % 360) / 30)], shape: { glasses: 'magnifier', wide: 'face' }[l.eyes] || (l.top === 'ears' ? 'cat' : 'lobot') };
  return { shape: pick(l.shape, SHAPES), color: pick(l.color, COLORS), ...more };
}
// What comes in from outside is told what is wrong with it, instead of silently getting another face
function newLook(l) {
  if (l?.kind && !['lobe', 'openbot', 'advanced'].includes(l.kind)) fail(400, 'This kind of avatar does not exist.');
  if (l?.kind === 'advanced' && l.shape === 'own') { const { why } = ownFace(l.own); if (why) fail(400, `This avatar cannot be drawn. ${why}`); }
  return cleanLook(l);
}
export const agentFields = (b, partial) => {
  const o = {};
  if (!partial || b.name !== undefined) { o.name = text(b.name, 40); if (!o.name) fail(400, 'Give your agent a name.'); }
  if (b.role !== undefined) o.role = text(b.role, 160);
  if (b.instructions !== undefined) o.instructions = text(b.instructions, 8000);
  if (b.look !== undefined) o.look = JSON.stringify(newLook(b.look));
  if (b.voice !== undefined) o.voice = text(b.voice, 80);
  if (b.trust !== undefined) o.trust = TRUST.includes(b.trust) ? b.trust : 'ask';
  if (b.proactive !== undefined) { o.proactive = b.proactive ? 1 : 0; if (b.proactive) o.checked = now(); }
  return o;
};
export function createAgent(userId, b, more = {}) { const row = { id: id(), user_id: userId, created: now(), proactive: 1, checked: now(), place: get('SELECT COALESCE(MAX(place),0)+1 n FROM agents WHERE user_id=?', userId).n, ...agentFields(b), ...more }; insert('agents', row); emit(userId, 'changed', { what: 'agents' }); return get('SELECT * FROM agents WHERE id=?', row.id); }

// Agents that make agents. They hand on nothing: a new one starts with asking for everything, without money, vault, mail or memories.
const A_DAY = 5; const MOST = 30;
const FIELDS = ['name', 'role', 'instructions', 'shape', 'color', 'voice', 'proactive', 'first_task', 'agent'];
export const mayMake = (agent, thread) => !thread.automation && !/^(mail|automation|plan|team|board-mail)/.test(thread.origin || '') && (thread.kind === 'chat' || (thread.kind === 'goal' && !agent.made_by));
function check(c, a, making) {
  if (c.depth || c.meta?.keyId || !mayMake(c.agent, c.thread)) throw new Error('This can only be done in a chat or task of the user.');
  const odd = Object.keys(a).filter((k) => !FIELDS.includes(k)); if (odd.length) throw new Error(`${odd.join(', ')} cannot be set here. Only the user decides about permissions, server access, paying, the vault and mail, on the page of the agent.`);
  if (making && get("SELECT COUNT(*) n FROM audit WHERE user_id=? AND tool='create_agent' AND status='done' AND created>?", c.agent.user_id, now() - 24 * 3600_000).n >= A_DAY) throw new Error(`Agents can make ${A_DAY} new agents a day. The user can make more on the Agents page.`);
  if (making && get("SELECT COUNT(*) n FROM agents WHERE user_id=? AND made_by<>''", c.agent.user_id).n >= MOST) throw new Error(`There are already ${MOST} agents made by agents. The user can delete some, or make one on the Agents page.`);
  if (a.voice && voices().length && !voices().includes(a.voice)) throw new Error(`Pick one of these voices: ${voices().slice(0, 40).join(', ')}.`);
  if (making && get('SELECT 1 FROM agents WHERE user_id=? AND plain=0 AND lower(name)=lower(?)', c.agent.user_id, text(a.name, 40))) throw new Error('There is already an agent with that name.');
}
const made = (c, a) => get("SELECT * FROM agents WHERE user_id=? AND made_by=? AND (id=? OR lower(name)=lower(?))", c.agent.user_id, c.agent.id, String(a.agent), String(a.agent)) || (() => { throw new Error('You can only change an agent that you made yourself.'); })();
// Agents know the Lobe shapes and colours by name. Another kind of face only changes colour; asked for a shape it becomes a Lobe face.
const relook = (l, a) => l.kind && !a.shape ? { ...l, color: LOBE_HEX[a.color] || l.color } : { ...l, kind: undefined, ...(a.shape && { shape: a.shape }), ...(a.color && { color: a.color }) };
const fields = (a, old = {}) => ({ ...(a.name !== undefined && { name: a.name }), ...(a.role !== undefined && { role: a.role }), ...(a.instructions !== undefined && { instructions: a.instructions }), ...((a.shape || a.color || !old.id) && { look: relook(parse(old.look) || {}, a) }), ...(a.voice !== undefined && { voice: a.voice }), ...(a.proactive !== undefined && !old.id && { proactive: a.proactive }) });
const S = (description, extra) => ({ type: 'string', description, ...extra });
const PARTS = { name: S('A short first name'), role: S('What it is for, in a few words'), instructions: S('What it should always know, written to it: what it is for, how it works, what it should and should not do, when it should ask, and its tone. Write in the user\'s language'), shape: S('Its face', { enum: SHAPES }), color: S('Its colour', { enum: COLORS }), voice: S('Its voice in calls. Leave out for the usual one') };
const preview = (row) => ({ name: row.name, role: row.role || '', instructions: row.instructions || '', look: cleanLook(parse(row.look)) });
const plain = (p) => [p.role, p.instructions].filter(Boolean).join('\n\n');
export const makerTools = {
  create_agent: { access: 'ask', maker: true, about: 'Make a new agent for the user, with its own chat, memory and face. Only for a lasting role, when the user asks for it or agreed to your proposal. For a one-off job use start_task, or ask a teammate. It starts without any permissions, vault or mail; the user gives those.',
    schema: { type: 'object', properties: { ...PARTS, proactive: { type: 'boolean', description: 'May speak up by itself when it found something useful. Normally true' }, first_task: S('Something it should start on right away, as a message that stands on its own') }, required: ['name', 'role', 'instructions'], additionalProperties: false },
    title(a, c) { check(c, a, true); return `Make a new agent: ${text(a.name, 40)}`; },
    detail: (a) => { const p = preview(agentFields(fields(a))); return { note: 'It asks before everything it does, and has no vault, mail or money until you give it that.', agent: p, code: plain(p) }; },
    run(c, a) {
      check(c, a, true); const row = createAgent(c.agent.user_id, fields(a), { trust: 'ask', pay: 0, server: 0, made_by: c.agent.id }); c.card({ type: 'agent', id: row.id, title: row.name });
      if (text(a.first_task, 8000)) startTask({ agent: row, title: text(a.first_task, 60), text: text(a.first_task, 8000), threadId: newThread(row, { title: 'First task' }).id, origin: 'plan', by: 'agent' });
      return `${row.name} is there, in the sidebar of the user.${a.first_task ? ' It started on its first task.' : ''} You can brief it through message_teammate. Tell the user in one sentence, and that permissions, vault and mail are on its page.`;
    } },
  update_agent: { access: 'ask', maker: true, about: 'Change the name, role, instructions, face or voice of an agent that you made yourself.', schema: { type: 'object', properties: { agent: S('Name of the agent'), ...PARTS }, required: ['agent'], additionalProperties: false },
    title(a, c) { check(c, a); return `Change the agent ${made(c, a).name}`; }, detail: (a, c) => { const old = made(c, a); const p = preview({ ...old, ...agentFields(fields(a, old), true) }); return { agent: p, code: plain(p) }; },
    run(c, a) { check(c, a); const old = made(c, a); const f = agentFields(fields(a, old), true); if (!Object.keys(f).length) return 'Nothing to change.'; if (f.name && get('SELECT 1 FROM agents WHERE user_id=? AND plain=0 AND id<>? AND lower(name)=lower(?)', c.agent.user_id, old.id, f.name)) throw new Error('There is already an agent with that name.'); update('agents', old.id, f); emit(c.agent.user_id, 'changed', { what: 'agents' }); c.card({ type: 'agent', id: old.id, title: f.name || old.name }); return 'Changed.'; } },
};
export const MAKER = 'You can make new agents with create_agent. Propose it only when a role will last, such as somebody for the garden or the bookkeeping, and do it when the user asks or agrees. A one-off job is a background task.';
export const madeBy = (a) => { if (!a.made_by) return ''; const m = get('SELECT name,plain FROM agents WHERE id=? AND user_id=?', a.made_by, a.user_id); return !m ? 'an agent that is gone' : m.plain ? 'the chat' : m.name; };
