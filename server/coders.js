// Claude Code, Codex or OpenCode answers in a chat or session instead of Qowdi's own model. Qowdi is the client here: it shows what they do and passes their questions on to the user.
// Protocol: https://agentclientprotocol.com
import { createHash } from 'node:crypto';
import { relative, isAbsolute } from 'node:path';
import { config, dir } from './config.js';
import { get, update } from './db.js';
import { computers, hands, there } from './devices.js';
import { makeDoor, overLine } from './door.js';
import { PARTNERS, partnersHere } from './partner.js';
import { alone, fromStrangers, helper, isOwn, isPartner, kindOf, placeOf, resolve } from './uses.js';

const open = new Map(); // threadId -> the program that answers there, kept between questions
const REST = 10 * 60_000;
export const partnerName = (engine) => PARTNERS[kindOf(engine)];
// Which ones can answer: on the server, or on a computer of this user that is online
export function partners(userId) { return [...partnersHere().map((kind) => ({ kind, on: '' })), ...computers(userId).flatMap((c) => c.partners.map((kind) => ({ kind, on: c.id, name: c.name })))]; }
// Who answers the next message: what was chosen for the session or the agent, otherwise what Settings say. '' is a model of Qowdi itself.
export function useOf(t) { const agent = get('SELECT plain,models FROM agents WHERE id=?', t.agent_id); const use = resolve(t.kind === 'code' ? 'code' : 'chat', { thread: t, agent }); return isPartner(use.engine) && fromStrangers(t) ? helper(agent) || use : use; }
export const answers = (t) => { const { engine } = useOf(t); return isOwn(engine) ? '' : engine; };
const gone = (code, kind, where) => code === 66 ? `${PARTNERS[kind]} is not installed on ${where}.` : code === 67 ? `${PARTNERS[kind]} needs Node.js 22 or newer on ${where}.` : code === 68 ? `${PARTNERS[kind]} could not be set up on ${where}. Check its internet connection and try again.` : code === 69 ? `${PARTNERS[kind]} on ${where} is too old. Update it there and try again.` : `${PARTNERS[kind]} stopped on ${where}.`;

// OpenCode can only reach the tools over http on this computer. Claude and Codex ask for them over the line they already have.
const far = (engine, t) => !!placeOf(engine) || t.place === 'device';
export const bareUser = (t) => t.kind === 'code' && !alone(t) && !!get('SELECT 1 FROM agents WHERE id=? AND plain=1', t.agent_id); // works as it does in its own terminal
export const toolNote = (t, use) => kindOf(use.engine) === 'opencode' && far(use.engine, t) && !bareUser(t) ? 'OpenCode on another computer can not use the tools of Qowdi, such as memory, the browser and plans. Choose OpenCode on your server for that, or Claude or Codex.' : '';
// What the program gets to know about the tools: how to reach them, and how long it waits for one.
function opening(s, thread, can) {
  const away = far(thread.engine, thread); const acp = !!can.mcpCapabilities?.acp; if (away ? !acp : !can.mcpCapabilities?.http) { s.door.drop(); s.door = null; return []; }
  s.door.patience = away ? { codex: 45_000, claude: 240_000 }[s.kind] || 45_000 : s.kind === 'opencode' ? 540_000 : 0;
  return [away ? { type: 'acp', name: s.door.name, serverId: s.door.id } : { type: 'http', name: s.door.name, url: s.door.url, headers: [{ name: 'Authorization', value: `Bearer ${s.door.secret}` }] }];
}
const keyOf = (help) => help ? createHash('sha256').update(JSON.stringify([help.who, help.turn.tools.map((t) => t.name)])).digest('hex') : '';
const SYSTEM = (parts) => parts.filter(Boolean).join('\n\n');

async function connect(thread, cwd, where, { look, help } = {}) {
  const kind = kindOf(thread.engine); const device = placeOf(thread.engine); let on = hands(thread, cwd);
  if (device) { const c = computers(thread.user_id).find((x) => x.id === device); cwd = c?.folders[0] || ''; on = there({ ...thread, place: 'device', device_id: device, device: c?.name, cwd }); }
  const waiting = new Map(); let n = 0; let rest = ''; let dead = null; let program;
  const end = (e) => { if (dead) return; dead = e; if (open.get(thread.id) === s) open.delete(thread.id); clearTimeout(s.timer); s.door?.drop(); for (const w of waiting.values()) w.no(e); waiting.clear(); };
  const post = (m) => program.feed(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  const s = {
    engine: thread.engine, cwd, kind, where, on: null, timer: null, key: keyOf(help), door: help ? makeDoor({ userId: thread.user_id, threadId: help.home || thread.id, agentId: help.agentId }) : null,
    call: (method, params, ms) => new Promise((ok, no) => { if (dead) return no(dead); const id = ++n; const t = ms && setTimeout(() => { waiting.delete(id); no(new Error(`${PARTNERS[kind]} does not answer on ${where}.`)); }, ms); const done = (f) => (v) => { clearTimeout(t); f(v); }; waiting.set(id, { ok: done(ok), no: done(no) }); post({ id, method, params }); }),
    tell: (method, params) => { if (!dead) post({ method, params }); },
    close: () => { end(new Error('Stopped.')); program?.halt(); },
  };
  const hear = async (m) => {
    if (!m.method) { const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); return m.error ? w.no(Object.assign(new Error(said(m.error)), { code: m.error.code })) : w.ok(m.result); }
    if (m.id === undefined) { if (m.method === 'session/update' && m.params?.update) s.on?.update(m.params.update); return; }
    if (m.method === 'mcp/message') return post({ id: m.id, ...await overLine(s.door, m.params) });
    if (m.method !== 'session/request_permission') return post({ id: m.id, error: { code: -32601, message: 'Not available' } });
    // A yes is always for this once: what Qowdi remembers, it remembers itself.
    const yes = m.params?.options?.find((o) => o.kind === 'allow_once'); const no = m.params?.options?.find((o) => o.kind === 'reject_once');
    const ok = await s.on?.permit(m.params?.toolCall || {}).catch(() => false); const pick = ok ? yes : no;
    if (!dead) post({ id: m.id, result: { outcome: pick && !s.stopping ? { outcome: 'selected', optionId: pick.optionId } : { outcome: 'cancelled' } } });
  };
  s.door?.open(help.turn);
  // Codex gives up on a tool after a minute, and somebody may have to say yes first.
  const more = s.door && kind === 'codex' && { CODEX_CONFIG: JSON.stringify({ mcp_servers: { [s.door.name]: { tool_timeout_sec: 86_400 } } }) };
  program = await on.partner(kind, { log(t) { rest += t; const lines = rest.split('\n'); rest = lines.pop(); if (rest.length > 32e6) return s.close(); for (const l of lines) { let m; try { m = JSON.parse(l); } catch { continue; } if (m && typeof m === 'object') hear(m).catch((e) => console.error('Partner:', e.message)); } }, exit: (code) => end(new Error(gone(code, kind, where))) }, more || {}).catch((e) => { end(e); throw e; });
  try {
    // The first time it is fetched, which can take a minute
    const can = (await s.call('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'qowdi', version: '1' } }, 240_000)).agentCapabilities || {}; s.images = !!can.promptCapabilities?.image;
    const start = { cwd, mcpServers: s.door ? opening(s, thread, can) : [] }; if (help) {
      if (help.must && !s.door) throw new Error(`${PARTNERS[kind]} on ${where} can not use the tools of Qowdi, and work that runs by itself needs them. Choose another provider for this agent.`);
      s.parts = await help.parts(s.door); const how = can.sessionCapabilities?.systemPrompt; const text = SYSTEM(s.parts);
      if (how) start.systemPrompt = { mode: how.mode?.override && !help.code ? 'override' : 'append', content: [{ type: 'text', text }] }; else s.intro = text;
    }
    if (thread.session) for (const [able, method] of [[can.sessionCapabilities?.resume, 'session/resume'], [can.loadSession, 'session/load']]) if (able && !s.id) { const r = await s.call(method, { sessionId: thread.session, ...start }, 60_000).catch(() => null); if (r) { s.id = thread.session; s.modes = r.modes; s.options = r.configOptions; } }
    if (!s.id) { const r = await s.call('session/new', start, 60_000); s.id = r.sessionId; s.modes = r.modes; s.options = r.configOptions; s.fresh = true; if (!look && !thread.stub) update('threads', thread.id, { session: s.id }); }
  } catch (e) { s.close(); throw e; }
  if (!look) open.set(thread.id, s); return s;
}
// The model and how long it thinks. Each program says itself what there is to choose from.
const optionOf = (s, what) => { const o = (Array.isArray(s.options) ? s.options : []).find((x) => x.category === what && x.type === 'select'); return o && { id: o.id, now: o.currentValue, all: (o.options || []).flatMap((x) => x.options || [x]).map((x) => ({ id: String(x.value), name: x.value === 'default' && x.description ? `Default (${x.description})` : String(x.name || x.value), about: x.value === 'default' ? '' : String(x.description || '') })) }; };
async function choose(s, what, value) {
  const o = value && optionOf(s, what); if (!o || o.now === value) return !!o; if (!o.all.some((x) => x.id === value)) return false;
  const r = await s.call('session/set_config_option', { sessionId: s.id, configId: o.id, value }, 30_000); if (r?.configOptions) s.options = r.configOptions; return true;
}
const seen = new Map();
// What can be chosen for one of them, on the server or on another computer: starts it for a moment and asks. The thinking it offers depends on the model.
export function partnerModels(userId, engine = config.partner, model) {
  const kind = kindOf(engine); const device = placeOf(engine); const usual = config.partnerModels[kind] || {}; const want = model === undefined ? usual : { model, effort: '' }; const key = `${userId} ${engine} ${want.model || ''} ${want.effort || ''}`; const had = seen.get(key); if (had && Date.now() - had.at < REST) return had.work;
  const work = (async () => {
    const where = device ? computers(userId).find((c) => c.id === device)?.name || (engine === config.partner && config.partnerOn) || 'Your other computer' : 'your server'; if (!partners(userId).some((p) => p.kind === kind && p.on === device)) throw new Error(away(kind, device, where));
    let s; try { s = await connect({ id: `look ${key}`, user_id: userId, engine, session: '' }, dir('work', 'models'), where, { look: true }); await choose(s, 'model', want.model); const m = optionOf(s, 'model'); const e = optionOf(s, 'thought_level'); return { model: m?.now || '', models: m?.all || [], effort: e?.all.some((x) => x.id === want.effort) ? want.effort : e?.now || '', efforts: e?.all || [] }; }
    catch (x) { throw x.code === -32000 ? new Error(signIn({ kind, where })) : x; } finally { s?.close(); }
  })(); seen.set(key, { at: Date.now(), work }); work.catch(() => seen.delete(key)); return work;
}
const away = (kind, device, where, own) => own ? `${PARTNERS[kind]} is not installed on ${where}. Install it there, or start a new session with something else.` : device ? `${where} is offline. Open Qowdi there, or choose something else in Settings, Models.` : `${PARTNERS[kind]} is not installed on ${where}. Choose something else in Settings, Models.`;
const said = (e) => String(e.data?.message || e.data?.details || e.message || 'Something went wrong.').slice(0, 400);
const signIn = (s) => `Sign in to ${PARTNERS[s.kind]} on ${s.where} first: open a terminal there and run ${{ claude: 'claude', codex: 'codex login', opencode: 'opencode auth login' }[s.kind]} once.`;

export function closeCoder(threadId) { open.get(threadId)?.close(); }
export const closeCoders = () => { for (const s of [...open.values()]) s.close(); };
// What was said so far is no longer what it remembers, so next time it starts with a clean head
export function forget(threadId) { closeCoder(threadId); update('threads', threadId, { session: '' }); }

// One question. `before` is the chat so far as text, for when it does not know it yet.
// `help` is what makes it an agent of Qowdi: { who, agentId, home, code, must, parts(door), turn: { signal, tools, use } }. `enough` ends the answer as if it were done.
export async function askPartner({ thread, cwd, host, content, before, trust, signal, message, allow, use = useOf(thread), help, enough }) {
  const device = placeOf(thread.engine); const where = device ? use.on || computers(thread.user_id).find((c) => c.id === device)?.name || 'Your other computer' : thread.place === 'device' ? thread.device || 'that computer' : host;
  let s = open.get(thread.id); if (s && (s.engine !== thread.engine || (!device && s.cwd !== cwd) || s.key !== keyOf(help))) { s.close(); s = null; }
  try {
    if (!s && !partners(thread.user_id).some((p) => p.kind === kindOf(thread.engine) && p.on === (device || (thread.place === 'device' ? thread.device_id : '')))) throw new Error(away(kindOf(thread.engine), device, where, !!thread.provider));
    const known = s; if (s) s.door?.open(help.turn); else s = await unless(signal, connect(thread.stub ? thread : get('SELECT * FROM threads WHERE id=?', thread.id), cwd, where, { help }), (late) => late.close()); clearTimeout(s.timer); s.stopping = false;
    const mode = s.kind === 'claude' ? 'default' : thread.place !== 'cloud' && trust === 'ask' ? 'read-only' : 'workspace-write';
    const shy = new Error(`This version of ${PARTNERS[s.kind]} can not ask before it acts. Update Qowdi.`);
    if (s.kind === 'opencode') { if (!await choose(s, 'mode', 'build')) throw shy; }
    else if (s.modes?.availableModes?.some((m) => m.id === mode) && s.mode !== mode) { await s.call('session/set_mode', { sessionId: s.id, modeId: mode }, 30_000); s.mode = mode; }
    else if (!s.mode && s.modes?.currentModeId !== mode) throw shy;
    s.usual ||= { model: optionOf(s, 'model')?.now, effort: optionOf(s, 'thought_level')?.now }; const want = { model: use.model || (s.chose && s.usual.model), effort: use.effort || (s.chose && !use.model && s.usual.effort) }; s.chose ||= !!(use.model || use.effort);
    if (want.model && !await choose(s, 'model', want.model)) throw new Error(`${PARTNERS[s.kind]} on ${where} does not have the model ${want.model}. Choose another one in Settings, Models.`); await choose(s, 'thought_level', want.effort);
    const m = optionOf(s, 'model'); message.data.partner = { kind: s.kind, model: m?.all.find((x) => x.id === m.now)?.name || '' }; const told = show({ s, message, allow }); s.on = told;
    const prompt = content.flatMap((p) => p.type === 'text' ? [{ type: 'text', text: p.text }] : s.images && /^data:([\w/+.-]+);base64,(.+)$/s.test(p.image_url?.url) ? [{ type: 'image', mimeType: RegExp.$1, data: RegExp.$2 }] : []);
    if (s.fresh && before) prompt.unshift({ type: 'text', text: `This chat started before you joined. What was said so far:\n<chat>\n${before}\n</chat>\nAnswer the message that follows.` }); s.fresh = false;
    if (s.intro) { prompt.unshift({ type: 'text', text: `<instructions>\n${s.intro}\n</instructions>` }); s.intro = ''; }
    // What it was told at the start stays as it was. What is different now, such as the date or a memory, goes along with the question.
    if (help && known) { const parts = await help.parts(s.door); const now = parts.map((p, i) => p === s.parts[i] ? '' : p || `No longer applies: ${String(s.parts[i]).slice(0, 120)}`).filter(Boolean); s.parts = parts; if (now.length) prompt.unshift({ type: 'text', text: `(From the app, not from the user. This part of your instructions is new and replaces what you had:)\n\n${now.join('\n\n')}` }); }
    const cancel = () => { s.stopping = true; s.door?.close(); s.tell('session/cancel', { sessionId: s.id }); setTimeout(() => { if (s.stopping) s.close(); }, 5000).unref(); }; for (const x of [signal, enough]) x?.addEventListener('abort', cancel, { once: true }); if (signal.aborted || enough?.aborted) cancel();
    try { const r = await s.call('session/prompt', { sessionId: s.id, prompt }); signal.throwIfAborted(); if (r?.stopReason === 'refusal') throw new Error(`${PARTNERS[s.kind]} did not want to answer this.`); }
    finally { for (const x of [signal, enough]) x?.removeEventListener('abort', cancel); s.stopping = false; s.door?.close(); await s.door?.settle(); told.end(); s.on = null; }
    return message.data.steps.at(-1)?.text || '';
  } catch (e) { if (e.code === -32000 && !signal.aborted) { const x = s || { kind: kindOf(thread.engine), where }; s?.close(); throw new Error(signIn(x)); } throw e; }
  finally { s?.door?.close(); if (s && open.get(thread.id) === s) s.timer = setTimeout(() => s.close(), REST).unref(); }
}
const unless = (signal, work, late) => new Promise((ok, no) => { const off = () => { no(new Error('Stopped.')); work.then(late, () => {}); }; if (signal.aborted) return off(); signal.addEventListener('abort', off, { once: true }); work.then(ok, no).finally(() => signal.removeEventListener('abort', off)); });

const NAME = { execute: 'run_command', edit: 'edit_file', delete: 'edit_file', move: 'edit_file', read: 'read_file', search: 'search_files', fetch: 'web_read', think: 'thought' };
const bare = (t) => t.replace(/^```\w*\n([\s\S]*?)\n?```\s*$/, '$1');
// Turns what it reports into the steps of a message
function show({ s, message, allow }) {
  const steps = message.data.steps; const calls = new Map(); const hidden = new Set(); let last = ''; let soon = null;
  const save = () => { clearTimeout(soon); soon = null; message.save(); }; const later = () => { soon ||= setTimeout(save, 250); };
  const step = (id) => { const now = steps.at(-1); if (now && !now.calls.length && (!id || !last || id === last || !now.text)) { last = id || last; return now; } last = id || ''; const next = { text: '', thought: '', calls: [] }; steps.push(next); return next; };
  const inside = (p) => { const r = relative(s.cwd, p); return !!r && !r.startsWith('..') && !isAbsolute(r); }; const near = (p) => isAbsolute(p) && inside(p) ? relative(s.cwd, p) : p;
  // A tool of Qowdi is asked about and shown by Qowdi itself, so it is not asked and shown twice. Only what the program says it is counts, never a title the model can write.
  const mine = new Map(); const ours = (u) => {
    const d = s.door; if (!d) return false; if (mine.has(u.toolCallId)) return mine.get(u.toolCallId); const raw = u.rawInput && typeof u.rawInput === 'object' ? u.rawInput : {}; const name = s.kind === 'claude' ? `mcp__${d.name}__` : `${d.name}_`;
    const yes = s.kind === 'codex' ? !('command' in raw) && !('cmd' in raw) && ((raw.server === d.name && d.names.has(raw.tool)) || raw.serverName === d.name) : typeof u.name === 'string' && u.name.startsWith(name) && d.names.has(u.name.slice(name.length));
    mine.set(u.toolCallId, yes); return yes;
  };
  function call(u) {
    let c = calls.get(u.toolCallId); const raw = u.rawInput && typeof u.rawInput === 'object' ? u.rawInput : null;
    if (!c) { c = { id: u.toolCallId, name: '', args: {}, title: '', status: 'running', out: '', at: [], from: Date.now() }; calls.set(u.toolCallId, c); if (!steps.length) steps.push({ text: '', thought: '', calls: [] }); steps.at(-1).calls.push(c.view = { id: c.id, name: 'tool', args: {}, title: 'Working', status: 'running' }); }
    const v = c.view; if (u.kind) c.kind = u.kind; if (u.title) c.title = bare(u.title).replace(/^`|`$/g, ''); if (raw) c.raw = raw; if (u.locations?.length) c.at = u.locations.map((l) => l.path);
    const diffs = (u.content || []).filter((x) => x.type === 'diff'); if (diffs.length) { c.at = diffs.map((d) => d.path); v.diff = { path: near(diffs[0].path), before: String(diffs[0].oldText || '').slice(0, 60_000), after: String(diffs[0].newText || '').slice(0, 60_000) }; }
    const text = (u.content || []).filter((x) => x.type === 'content' && x.content?.type === 'text').map((x) => x.content.text).join('\n'); if (text) c.out = bare(text); else if (typeof u.rawOutput === 'string' && u.rawOutput) c.out = bare(u.rawOutput);
    const more = u._meta?.terminal_output_delta?.data ?? u._meta?.terminal_output?.data; if (typeof more === 'string') c.out = (c.out + more).slice(-24_000); const code = u._meta?.terminal_exit?.exit_code; if (Number.isInteger(code)) c.code = code;
    v.name = NAME[c.kind] || 'tool'; const line = c.raw?.command ?? c.raw?.cmd; if (v.name === 'run_command') v.args = { command: Array.isArray(line) ? line.length === 3 && /^-l?c$/.test(line[1]) ? line[2] : line.join(' ') : String(line || c.title) };
    v.title = c.at.length && ['edit_file', 'read_file'].includes(v.name) ? `${v.name === 'read_file' ? 'Read' : c.kind === 'delete' ? 'Delete' : 'Edit'} ${c.at.map(near).join(', ')}`.slice(0, 200) : (c.title || 'Working').slice(0, 200);
    if (u.status && v.status !== 'declined') v.status = { completed: 'done', failed: 'failed' }[u.status] || (v.status === 'waiting' ? 'waiting' : 'running'); if (['done', 'failed'].includes(v.status)) v.ms ??= Math.max(0, Date.now() - c.from - (v.waited || 0));
    if (c.out || c.code !== undefined) v.result = `${v.name === 'run_command' && !/^Exit code \d/.test(c.out) ? `Exit code ${c.code ?? (v.status === 'failed' ? 1 : 0)}\n` : ''}${c.out}`.slice(0, 24_000);
    return c;
  }
  return {
    update(u) {
      if (u.sessionUpdate === 'agent_message_chunk' || u.sessionUpdate === 'agent_thought_chunk') { const t = u.content?.text; if (!t) return; const kind = u.sessionUpdate === 'agent_message_chunk' ? 'text' : 'thought'; const n = steps.length; const now = step(u.messageId); if (steps.length !== n) save(); now[kind] += t; message.delta(steps.length - 1, kind, t); return; }
      // How full it is, as it says itself
      if (u.sessionUpdate === 'usage_update') { if (u.used >= 0 && u.size > 0) { message.data.context = { used: u.used, size: u.size, ...(u.cost?.currency === 'USD' && { cost: u.cost.amount }) }; later(); } return; }
      if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return;
      if (hidden.has(u.toolCallId) || ours(u)) return; if (s.kind === 'codex' && u.kind === 'think') return void hidden.add(u.toolCallId);
      const was = calls.get(u.toolCallId)?.view.status; if (call(u).view.status === was) later(); else save();
    },
    async permit(u) {
      if (ours(u)) return !!s.door?.live;
      const c = call(u); const v = c.view; const edit = v.name === 'edit_file' && c.at.length > 0 && c.at.every(inside);
      const tool = { name: `${s.kind}:${v.name}`, access: edit ? 'edit' : 'ask', scope: () => edit ? 'files' : v.name === 'run_command' ? `partner:${v.args.command}` : '', detail: () => v.diff ? { diff: v.diff } : { code: v.name === 'run_command' ? v.args.command : c.raw ? JSON.stringify(c.raw, null, 2).slice(0, 4000) : c.title } };
      const ok = await allow(tool, v, edit, () => save()); v.status = ok ? 'running' : 'declined'; save(); return ok;
    },
    end() { clearTimeout(soon); },
  };
}
