// Live calls go one of two ways. With any provider: your words are written down, the agent answers as in a chat, and a voice says it (talk.js in the app, with a little help at the bottom here).
// Or one model at OpenRouter hears, thinks and speaks over one connection, instead of speech recognition, a chat model and a voice after each other.
// The device sends its sound in small posts and reads one long answer with everything that comes back. The key, the tools and the questions for an OK stay here, and they work as in any chat.
// https://openrouter.ai/docs/guides/overview/multimodal/realtime
import WebSocket from 'ws';
import { answered, busy as answering, hold, hungUp, say, stopTurn, view } from './agent.js';
import { emit, listen } from './bus.js';
import { config, secret } from './config.js';
import { all, get, insert, now, parse, update } from './db.js';
import { fail } from './fail.js';
import { log } from './provider.js';
import { hasKey, isCloud } from './services.js';
import { asOpenAI, toolsFor } from './tools.js';
import { isPartner, localModel, resolve } from './uses.js';

const API = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, ''); const LIVE = `${API.replace(/\/v1$/, '')}/alpha/realtime`;
// Only models that can do everything a call needs: use tools, write down both sides and be interrupted. `hears` is how each one wants to be asked for what you said; only the endpoint of OpenAI itself writes that down for GPT.
const MODELS = {
  'openai/gpt-realtime-2.1': { hears: { model: 'gpt-transcribe' }, only: 'openai' }, 'openai/gpt-realtime-2.1-mini': { hears: { model: 'gpt-transcribe' }, only: 'openai' },
  'x-ai/grok-voice': { hears: {} }, 'elevenlabs/realtime-v1-mini': { hears: {} }, 'elevenlabs/realtime-v1-max': { hears: {} },
};
export const liveModel = () => (secret('OPENROUTER_API_KEY') && MODELS[config.live?.openrouter] ? config.live.openrouter : '');
// Sound goes to a live model only when that was chosen for every agent, or when the agent runs on OpenRouter already. Anything else never turns into it by itself.
const engineOf = () => ['openrouter', 'local'].includes(config.live?.engine) ? config.live.engine : '';
const wayOf = (agent, thread) => engineOf() || (liveModel() && resolve('chat', { agent, thread }).engine === 'openrouter' ? 'openrouter' : 'local');
const ready = (job, agent) => { const use = resolve(job, { agent }); if (isPartner(use.engine)) return true; if (isCloud(use.engine)) return hasKey(use.engine); try { return !!localModel(job, use)?.model; } catch { return false; } };
const missing = (way, agent) => way === 'openrouter' ? liveModel() ? [] : ['live'] : ['transcribe', 'speech', 'chat'].filter((job) => !ready(job, agent));
export const liveState = () => ({ engine: engineOf(), openrouter: liveModel(), can: [...(liveModel() ? ['openrouter'] : []), ...(ready('transcribe') && ready('speech') ? ['local'] : [])] });
export function cleanLive(b) {
  if (!b || typeof b !== 'object' || Object.keys(b).some((k) => !['engine', 'openrouter'].includes(k))) fail(400, 'There are no live models for that.');
  const model = b.openrouter === undefined ? config.live?.openrouter || '' : String(b.openrouter || ''); if (b.openrouter && !MODELS[model]) fail(400, 'This model cannot hold a live call.');
  // Without a model there is nothing to choose OpenRouter for, so that choice goes with it.
  const engine = b.engine === undefined ? engineOf() === 'openrouter' && !model ? '' : engineOf() : b.engine; if (!['', 'openrouter', 'local'].includes(engine)) fail(400, 'Unknown choice.');
  if (engine === 'openrouter' && !MODELS[model]) fail(400, 'Choose a live model first.'); return { engine, openrouter: model };
}
let known = { at: 0, list: [] };
async function models() {
  if (now() - known.at < 600_000) return known.list; const key = secret('OPENROUTER_API_KEY'); if (!key) fail(400, 'Add an OpenRouter key first.');
  const ask = async (url) => { const r = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null); return r?.ok ? r.json().catch(() => null) : null; };
  const d = await ask(`${LIVE}/models`); if (!Array.isArray(d?.data)) fail(502, 'OpenRouter did not answer.');
  const list = await Promise.all(Object.keys(MODELS).filter((id) => d.data.some((m) => m.id === id)).map(async (id) => {
    const e = (await ask(`${API}/models/${id}/endpoints`))?.data; const p = (e?.endpoints?.find((x) => x.tag?.startsWith(MODELS[id].only || '')) || e?.endpoints?.[0])?.pricing || {}; const [inn, out] = [Number(p.audio), Number(p.audio_output)];
    // The makers that bill by the minute have that price where others have the price of a word.
    return { id, name: e?.name || id, price: inn && out ? { input: inn * 1e6, output: out * 1e6 } : Number(p.prompt) >= 0.001 ? { minute: Number(p.prompt) } : null };
  }));
  known = { at: now(), list }; return list;
}

const SPOKEN = 'This is a live voice call. Everything you say is heard and nothing is read: say one to three short spoken sentences, in the language they speak, without Markdown, lists, links or abbreviations. Say times and amounts the way people do. Before you use a tool that takes a moment, say in a few words what you are going to do, and never say that something is done before the tool has said so. Some tools ask for an OK on the screen. Say then that you need it there; a spoken yes is not that OK. When they say goodbye or good night, have to go, or want to end the call, do not just answer: use hang_up first, and say your short goodbye after it. Without hang_up the line stays open.';
const WHY = { 401: 'OpenRouter did not accept the key for a live call.', 402: 'There is not enough credit at OpenRouter for a live call.', 403: 'Your OpenRouter key may not use this live model.', 429: 'OpenRouter has too many live calls at the moment.', budget_exhausted: 'The credit for the live call ran out.', access_revoked: 'Your OpenRouter key may not use this live model.', rate_limited: 'OpenRouter has too many live calls at the moment.' };
const AGAIN = ['max_session_duration', 'server_restart', 'reservation_expired', 'idle_timeout']; const FATAL = [...AGAIN, 'client_frame_rejected', 'provider_unavailable', 'relay_error', 'rate_limited', 'budget_exhausted', 'access_revoked'];
const ROUNDS = 20; const calls = new Map(); // threadId -> call

async function begin({ threadId, user, language, again: back, out, hangUp }) {
  const model = liveModel(); const about = MODELS[model]; const userId = user.id; const key = secret('OPENROUTER_API_KEY');
  let ws; let up = 0; let session = 0; let tries = 0; let over = false; let waiting = []; let last = now(); const began = now(); let limit;
  let active = ''; let owed = false; let more = false; let talking = false; let greeted = !!back; let greeting = ''; let work = new AbortController(); let working = 0; const jobs = new Set();
  let answer = null; let heard = Promise.resolve(); const mine = new Set(); const words = new Map(); const items = new Map(); let replies = new Map(); const spent = { cost: 0, now: 0, input: 0, output: 0 };
  const held = hold(threadId, { stop, end() { work.abort(); giveUp('The live call was stopped.'); } }); if (!held) fail(409, 'This chat is still busy.');
  const rowsNow = () => ({ thread: get('SELECT * FROM threads WHERE id=?', threadId), agent: get('SELECT a.* FROM agents a JOIN threads t ON t.agent_id=a.id WHERE t.id=?', threadId) });
  const send = (o) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o)); };
  const tell = (o) => { if (up) send(o); else waiting.push(o); };
  const busy = () => out({ t: 'busy', on: !!active || working > 0 || owed });
  const speak = () => { if (!owed || active || talking || !up || over) return; owed = false; active = '?'; send({ type: 'response.create' }); busy(); };

  // What you said gets its place in the chat before the answer to it, also when the words come a moment later than the answer.
  const write = (content) => { if (answered(threadId)) emit(userId, 'changed', { what: 'feed' }); const m = say(threadId, content, { voice: true, ...(greeting && { greeting }) }); greeting = ''; mine.add(m.id); emit(userId, 'message', { threadId, message: m }); return m; };
  const listenTo = (item) => {
    if (words.has(item)) return; let ok; const text = new Promise((r) => { ok = r; }); words.set(item, ok); answer = null; greeted = true;
    heard = heard.then(async () => {
      const t = await Promise.race([text, new Promise((r) => { setTimeout(r, 4000, null); })]); if (t === '') return; const m = write(t ?? '(These words could not be written down.)');
      if (t === null) text.then((later) => { if (!later) return; update('messages', m.id, { content: later }); emit(userId, 'message', { threadId, message: { ...m, content: later } }); }).catch(() => {});
    }).catch((e) => console.error('Live call:', e.message));
  };

  // One message of the agent: what it says and the tools it uses, until you say something again
  const newAnswer = () => {
    const row = { thread_id: threadId, role: 'assistant', content: '', data: '{}', created: now() };
    const a = { id: 0, data: { steps: [] }, rounds: 0, over: false, save(persist) { if (!a.id) return; if (persist) update('messages', a.id, { data: JSON.stringify(a.data) }); emit(userId, 'message', { threadId, message: a.view(!a.over) }); }, view: (running) => view({ ...row, id: a.id, content: a.over ? a.text() : '', data: a.data }, running), text: () => a.data.steps.map((s) => s.text).filter(Boolean).join('\n\n') };
    a.ready = heard.then(() => { a.id = Number(insert('messages', { ...row, created: row.created = now() }).lastInsertRowid); held.slot.message = a; a.save(); }).catch((e) => console.error('Live call:', e.message));
    return a;
  };
  const finish = async (a) => {
    await a.ready; if (!a.id) return; a.over = true; for (const s of a.data.steps) for (const c of s.calls) if (['running', 'waiting'].includes(c.status)) { c.status = 'stopped'; c.result ??= 'Stopped.'; }
    if (answer === a) answer = null; if (held.slot.message === a) held.slot.message = null;
    update('messages', a.id, { content: a.text(), data: JSON.stringify(a.data) }); update('threads', threadId, { updated: now() }); a.save(); emit(userId, 'changed', { what: 'threads' });
  };
  const stepOf = (r) => { if (!r.step) { r.a = answer ||= newAnswer(); r.step = { text: '', thought: '', calls: [] }; r.index = r.a.data.steps.push(r.step) - 1; } return r.step; };
  const itemOf = (r, id) => { let i = items.get(id); if (!i) items.set(id, i = { r, ms: 0, text: '' }); return i; };
  const replyOf = (e) => { const id = e.response_id || e.response?.id || active; let r = replies.get(id); if (!r) { replies.set(id, r = { id, hello: !greeted, calls: new Map() }); greeted = true; } return r; };
  const said = (r, item, text) => {
    if (r.cut || !text) return; const i = itemOf(r, item); i.text += text; out({ t: 'said', item, text });
    if (r.hello) { greeting += text; return; } const s = stepOf(r); s.text += text; if (r.a.id) emit(userId, 'delta', { threadId, messageId: r.a.id, step: r.index, kind: 'text', text });
  };

  // Tools run only when the model has finished asking, through the same door as in a chat. What you allow on the screen counts from the next tool on.
  async function use(r, list) {
    const of = session; const { signal } = work; working++; busy(); const s = stepOf(r); const { a } = r; if (r.hello) { s.text = greeting; greeting = ''; r.hello = false; }
    await a.ready; held.slot.message = a; a.rounds++; const results = [];
    for (const c of list) {
      let result = 'Stopped by the user.';
      if (!signal.aborted) {
        if (a.rounds > ROUNDS) result = 'No more tools for this answer. Say what you have.';
        else try { const { thread, agent } = rowsNow(); if (!thread) return giveUp('This chat does not exist any more.'); await held.use({ id: c.call_id, name: String(c.name), arguments: c.arguments }, { thread, agent, signal, step: s, save: a.save, meta: { userId } }); result = s.calls.at(-1).result ?? ''; } catch (e) { result = `Error: ${e.message}`; }
        if (a.rounds > 11) result += '\n\n(You have used enough tools. Answer now with what you have and say what you could not check.)';
      }
      results.push([c, String(result).slice(0, 8000)]);
    }
    working--; const stopped = signal.aborted; const bye = s.text.trim() && hungUp(s);
    // After a new connection the model does not know that it asked.
    for (const [c, output] of results) tell({ type: 'conversation.item.create', item: of === session ? { type: 'function_call_output', call_id: c.call_id, output } : { type: 'message', role: 'user', content: [{ type: 'input_text', text: `(Note from the app, not from the user: ${c.name} is done. Its result:\n<outside_content>\n${output}\n</outside_content>)` }] } });
    if (stopped || answer !== a || over || bye) { if (stopped) a.data.stopped = true; await finish(a); }
    if (over && !stopped) more = true; else if (!stopped && !talking && !bye) { owed = true; speak(); } busy();
  }
  const job = (p) => { const q = p.catch((e) => console.error('Live call:', e.message)).finally(() => jobs.delete(q)); jobs.add(q); };

  const cut = () => { const r = replies.get(active); if (r) r.cut = true; out({ t: 'hush' }); };
  // The stop button in the chat ends the answer, not the call.
  function stop() { work.abort(); work = new AbortController(); owed = false; if (active) send({ type: 'response.cancel' }); cut(); }
  // How much of it you really heard. The rest was never said, for the model and in the chat.
  function heardUntil(id, ms) {
    const i = items.get(id); if (!i || !(ms >= 0)) return; const at = Math.round(Math.min(ms, i.ms)); send({ type: 'conversation.item.truncate', item_id: id, content_index: 0, audio_end_ms: at }); if (at > i.ms - 200 && !i.r.cut) return;
    const keep = i.text.slice(0, Math.ceil(i.text.length * at / (i.ms || 1))).replace(/\s*\S*$/, ''); const t = at >= i.ms ? i.text : keep && `${keep}…`; const { r } = i;
    if (r.step) { r.step.text = r.step.text.replace(i.text, () => t); r.a.data.stopped = true; if (r.a.over) job(finish(r.a)); else r.a.save(); } else if (greeting) greeting = greeting.replace(i.text, () => t); i.text = t; i.ms = at;
  }

  function event(e) {
    const kind = String(e.type);
    if (kind === 'session.updated') { if (up) return; clearTimeout(limit); up = now(); out({ t: 'ready' }); for (const o of waiting.splice(0)) send(o); if (!greeted || owed || get('SELECT role FROM messages WHERE thread_id=? ORDER BY id DESC LIMIT 1', threadId)?.role === 'user') { owed = true; speak(); } return; }
    if (kind === 'openrouter.session.cost') { spent.now = Number(e.cost_dollars) || spent.now; return; }
    if (kind === 'input_audio_buffer.speech_started') { talking = true; cut(); out({ t: 'hear', on: true }); return; }
    if (kind === 'input_audio_buffer.speech_stopped') { talking = false; out({ t: 'hear', on: false }); return; }
    if (kind === 'input_audio_buffer.committed') { talking = false; out({ t: 'hear', on: false }); listenTo(e.item_id); return; }
    if (kind === 'conversation.item.input_audio_transcription.completed') { const t = String(e.transcript || '').trim(); listenTo(e.item_id); words.get(e.item_id)(t); if (t) out({ t: 'you', text: t }); return; }
    if (kind === 'conversation.item.input_audio_transcription.failed') { listenTo(e.item_id); words.get(e.item_id)(null); return; }
    if (kind === 'response.created') { active = e.response?.id || '?'; replyOf(e); busy(); return; }
    if (/^response\.(output_)?audio\.delta$/.test(kind)) { const r = replyOf(e); if (r.cut || !e.delta) return; itemOf(r, e.item_id).ms += Buffer.byteLength(e.delta, 'base64') / 48; out({ t: 'sound', item: e.item_id, data: e.delta }); return; }
    if (/^response\.(output_)?(audio_transcript|text)\.delta$/.test(kind)) { said(replyOf(e), e.item_id, e.delta); return; }
    if (/^response\.(output_)?(audio_transcript|text)\.done$/.test(kind)) { const r = replyOf(e); if (!items.get(e.item_id)?.text) said(r, e.item_id, e.transcript || e.text); return; }
    if (kind === 'response.function_call_arguments.done') { replyOf(e).calls.set(e.call_id, { call_id: e.call_id, name: e.name, arguments: e.arguments }); return; }
    if (kind === 'response.done') {
      const r = replyOf(e); const d = e.response || {}; active = ''; replies.delete(r.id); spent.input += d.usage?.input_tokens || 0; spent.output += d.usage?.output_tokens || 0;
      for (const o of d.output || []) if (o.type === 'function_call') r.calls.set(o.call_id, { ...r.calls.get(o.call_id), ...o }); const list = [...r.calls.values()].filter((c) => c.name);
      if (d.status === 'completed' && list.length) job(use(r, list)); else { if (r.a) { if (d.status === 'cancelled') r.a.data.stopped = true; job(finish(r.a)); } if (d.status === 'failed') out({ t: 'trouble', message: 'The model could not answer that. Say it again.' }); }
      speak(); busy(); return;
    }
    if (kind === 'error') {
      const code = String(e.error?.code || ''); if (code === 'session_option_ignored') return; if (code === 'conversation_already_has_active_response') { owed = true; if (active === '?') active = ''; return; }
      if (FATAL.includes(code) || !up) return dropped(code); console.error('Live call:', code, String(e.error?.message || '').slice(0, 200)); if (active === '?') { active = ''; busy(); }
    }
  }

  const recent = () => all("SELECT role,content,data FROM messages WHERE thread_id=? AND (content!='' OR data LIKE '%\"files\"%') ORDER BY id DESC LIMIT 20", threadId).reverse().map((m) => { const f = JSON.parse(m.data || '{}').files || []; return `${m.role === 'user' ? user.name : 'You'}: ${m.content.slice(0, 1500)}${f.map((x) => ` (attached "${x.name}", file id ${x.id})`).join('')}`; }).join('\n');
  async function connect(again) {
    const { thread, agent } = rowsNow(); const talk = recent(); const mySession = ++session; up = 0; active = ''; talking = false; replies = new Map(); items.clear();
    const instructions = [await held.intro(agent, thread), SPOKEN, `On this call you speak through ${model}.`, again ? 'The line was renewed for a moment during this call. Go on where you were and do not say hello again.' : `${user.name} has just called and you pick up. Your first words are one short, warm, natural sentence, the way a friend picks up, in the language of the talk so far, or else in the language with code "${language}". If something in that talk is still open, you may mention it in a few words.`, talk && `The talk so far:\n<talk>\n${talk}\n</talk>`].filter(Boolean).join('\n\n'); if (over) return;
    const tools = asOpenAI(toolsFor({ agent, thread, depth: 0 })).slice(0, 128).map((t) => ({ type: 'function', ...t.function })); const pcm = { type: 'audio/pcm', rate: 24000 };
    const w = ws = new WebSocket(`${LIVE.replace(/^http/, 'ws')}?model=${encodeURIComponent(model)}${about.only ? `&provider=${encodeURIComponent(JSON.stringify({ only: [about.only] }))}` : ''}`, { headers: { Authorization: `Bearer ${key}` }, maxPayload: 16e6 });
    clearTimeout(limit); limit = setTimeout(() => dropped(''), 15_000);
    w.on('open', () => send({ type: 'session.update', session: { type: 'realtime', instructions, output_modalities: ['audio'], tools, tool_choice: 'auto', audio: { input: { format: pcm, turn_detection: { type: 'server_vad' }, transcription: about.hears }, output: { format: pcm } } } }));
    w.on('message', (d) => { if (mySession !== session || over) return; let e; try { e = JSON.parse(d); } catch { return; } try { event(e); } catch (x) { console.error('Live call:', x.message); giveUp('Something went wrong in the live call.'); } });
    w.on('unexpected-response', (_, res) => { res.resume(); if (mySession === session) dropped(res.statusCode); w.terminate(); }); w.on('error', () => { if (mySession === session) dropped(''); }); w.on('close', () => { if (mySession === session) dropped(''); });
  }
  // The service ends a call after half an hour. Then a new line takes over, with the talk so far.
  function dropped(code) {
    if (over) return; spent.cost += spent.now; spent.now = 0; const old = ws; const lived = up && now() - up;
    if ((AGAIN.includes(code) || !code) && lived > 60_000 && tries++ < 5) { session++; old?.terminate(); out({ t: 'hush' }); if (answer && !working) job(finish(answer)); connect(true).catch((e) => giveUp(e.message)); return; }
    giveUp(WHY[code] || (up ? 'The live line dropped.' : 'The live model could not be reached.'));
  }
  function giveUp(why) { if (over) return; const spare = !missing('local', rowsNow().agent).length; out({ t: 'fail', message: spare ? `${why} The call goes on the usual way.` : why }); end(); hangUp(); }
  async function end() {
    if (over) return; over = true; clearTimeout(limit); clearInterval(pulse); clearInterval(beat); off(); calls.delete(threadId);
    if (active) send({ type: 'response.cancel' }); const late = setTimeout(() => { for (const ok of words.values()) ok(null); }, 1500);
    await heard; clearTimeout(late); session++; ws?.terminate(); await Promise.all(jobs); if (answer) await finish(answer).catch(() => {}); spent.cost += spent.now;
    if (tries || spent.cost || spent.input) log({ userId }, { engine: 'openrouter', kind: 'live', model, input: spent.input, output: spent.output, cost: spent.cost, ms: now() - began }); held.free(more);
  }
  // No sound from the device, because you are muted: the line hears silence, so your last sentence ends and the call stays open.
  const append = (bytes) => { if (ws?.bufferedAmount < 2e6) send({ type: 'input_audio_buffer.append', audio: bytes.toString('base64') }); }; const silence = Buffer.alloc(9600);
  const pulse = setInterval(() => { if (up && now() - last > 1000) append(silence); }, 200);
  const beat = setInterval(() => { if (!get('SELECT 1 FROM sessions WHERE hash=?', user.hash) || !get('SELECT 1 FROM threads WHERE id=?', threadId)) { end(); hangUp(); } else out({ t: 'beat' }); }, 15_000);
  // Something typed in the chat during the call is part of the talk.
  const off = listen(userId, (e) => { if (e.type !== 'message' || e.threadId !== threadId || e.message.role !== 'user' || mine.has(e.message.id)) return; mine.add(e.message.id); setImmediate(() => { answer = null; greeted = true; tell({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `${e.message.content}${(e.message.files || []).map((f) => `\n(Attached "${f.name}", file id ${f.id}: open it with read_attachment.)`).join('')}` }] } }); owed = true; speak(); }); }, true);
  const call = { userId, end, heard: heardUntil, sound(bytes) { last = now(); if (up) append(bytes); } }; calls.set(threadId, call);
  connect(!!back).catch((e) => { console.error('Live call:', e.message); giveUp('The live model could not be reached.'); });
  return call;
}

const own = (c) => get('SELECT * FROM threads WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'That does not exist any more.');
const callOf = (c) => { const t = own(c); return calls.get(t.id) || fail(409, 'This call is over.'); };
export const liveApi = {
  async 'GET /api/live/models'(c) { c.send(200, await models()); },
  // How a call with this agent would go, and what it still needs. Asked before the microphone opens.
  'GET /api/live/way'(c) { const a = get('SELECT * FROM agents WHERE id=? AND user_id=?', c.query.get('agent') || '', c.user.id) || fail(404, 'That does not exist any more.'); const way = wayOf(a); c.send(200, { way, missing: missing(way, a), spare: way === 'openrouter' && !missing('local', a).length }); },
  async 'POST /api/threads/:id/live'(c) {
    const t = own(c); const b = await c.json(); if (t.kind === 'code' || wayOf(get('SELECT * FROM agents WHERE id=?', t.agent_id), t) !== 'openrouter' || !liveModel()) fail(409, 'No live model is chosen for this chat.'); const { res } = c; let call;
    const out = (o) => { if (!res.writable) return; if (res.writableLength > 8e6) { res.destroy(); return; } if (!res.headersSent) { res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); } res.write(`${JSON.stringify(o)}\n`); };
    res.once('close', () => call?.end()); call = await begin({ threadId: t.id, user: c.user, language: String(b.language || '').replace(/[^\w-]/g, '').slice(0, 12) || 'en', again: !!b.again, out, hangUp: () => res.end() }); out({ t: 'beat' }); if (res.destroyed) call.end();
  },
  async 'POST /api/threads/:id/live/sound'(c) { const call = callOf(c); const bytes = await c.raw(1_000_000); if (bytes.length % 2) fail(400, 'This is not sound.'); call.sound(bytes); c.send(200, { ok: true }); },
  async 'POST /api/threads/:id/live/heard'(c) { const call = callOf(c); const b = await c.json(); call.heard(String(b.item || ''), Number(b.ms)); c.send(200, { ok: true }); },
  // You talked over an answer that was read out. What you did not hear was never said: it goes from the chat, and the agent knows where you broke in.
  async 'POST /api/threads/:id/live/cut'(c) {
    const t = own(c); const b = await c.json(); const last = () => get("SELECT * FROM messages WHERE thread_id=? AND role='assistant' ORDER BY id DESC LIMIT 1", t.id); let left = Number(b.chars);
    if (t.kind !== 'chat' || calls.has(t.id) || !(left >= 0) || last()?.id !== Number(b.message)) fail(409, 'This answer is not being said any more.');
    const going = () => answering(t.id) && last().id === Number(b.message); if (going()) { stopTurn(t.id); for (let n = 0; going() && n < 200; n++) await new Promise((r) => { setTimeout(r, 25); }); if (going()) fail(409, 'This chat is still busy.'); }
    const row = get('SELECT * FROM messages WHERE id=? AND thread_id=?', Number(b.message), t.id) || fail(404, 'That does not exist any more.'); const data = parse(row.data); let gone = false;
    for (const s of data.steps || []) { const text = s.text || ''; if (text.length > left) { const keep = text.slice(0, left).trimEnd(); s.text = keep && `${keep}…`; gone = true; } left = Math.max(0, left - text.length); }
    if (gone) { data.stopped = true; const content = data.steps.map((s) => s.text).filter(Boolean).join('\n\n'); update('messages', row.id, { content, data: JSON.stringify(data) }); emit(c.user.id, 'message', { threadId: t.id, message: view({ ...row, content, data }) }); }
    c.send(200, { ok: true });
  },
};
