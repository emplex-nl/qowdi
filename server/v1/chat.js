// Chat completions, the older completions, and the ones somebody asked to keep.
import { config } from '../config.js';
import { NO_MEMORY, localFetch } from '../engine.js';
import { now } from '../db.js';
import { readCapped, safeFetch } from '../net.js';
import { engineNow, errorText, localNow, log, rawChat, speech, spent, sse, transcribe } from '../provider.js';
import { bytesOf, wordsOf } from './files.js';
import { bad, cannot, drop, meta, need, num, oid, oneOf, page, problem, put, save, secs, stream, tell, who } from './common.js';
import { sound } from './convert.js';
import { sniff } from '../files.js';

const dataUrl = /^data:([\w.+/-]*)(?:;[\w=.-]+)*;base64,/;
export function fromDataUrl(url) { const m = dataUrl.exec(url.slice(0, 200)); return m ? { mime: m[1], bytes: Buffer.from(url.slice(m[0].length), 'base64') } : null; }
// The model program would fetch a web address itself, also one in the home network. So we fetch it, and only from the public web.
export async function picture(c, url, param = 'image_url') {
  let bytes; if (typeof url !== 'string') bad('This picture needs an address.', param);
  if (url.startsWith('data:')) bytes = fromDataUrl(url)?.bytes;
  else if (/^https?:\/\//.test(url)) { let r; try { r = await safeFetch(url, { signal: c.signal }); } catch (e) { bad(`The picture could not be fetched: ${e.message}`, param, 'invalid_image_url'); } if (!r.ok) bad(`The picture could not be fetched: the server answered with ${r.status}.`, param, 'invalid_image_url'); bytes = await readCapped(r, 20_000_000); }
  else bad('Use an https address or a data: address for a picture.', param, 'invalid_image_url');
  if (!bytes?.length || !sniff(bytes)?.startsWith('image/')) bad('That is not a picture this model can read.', param, 'invalid_image_format');
  return bytes;
}
const asUrl = (bytes) => `data:${sniff(bytes)};base64,${bytes.toString('base64')}`;
const wrap = (name, text) => `<file name="${String(name).replace(/["<>\n]/g, '')}">\n${text || '(there is no text in this file)'}\n</file>`;
// A document goes to the model as its text.
export async function fileText(c, f) {
  if (f.file_id) { const { file, text } = await wordsOf(c, f.file_id); return wrap(file.filename, text); }
  let bytes; let name = f.filename || 'file';
  if (f.file_url) { let r; try { r = await safeFetch(f.file_url, { signal: c.signal }); } catch (e) { bad(`The file could not be fetched: ${e.message}`, 'file_url'); } if (!r.ok) bad(`The file could not be fetched: ${r.status}.`, 'file_url'); bytes = await readCapped(r, 20_000_000); name = f.filename || decodeURIComponent(new URL(f.file_url).pathname.split('/').at(-1) || 'file'); }
  else if (typeof f.file_data === 'string') bytes = fromDataUrl(f.file_data)?.bytes || Buffer.from(f.file_data, 'base64');
  if (!bytes?.length) bad('A file needs file_id, file_data or file_url.', 'file');
  const { mkdtemp, rm, writeFile } = await import('node:fs/promises'); const { tmpdir } = await import('node:os'); const { basename, join } = await import('node:path'); const { textOf } = await import('../documents.js');
  const work = await mkdtemp(join(tmpdir(), 'qowdi-file-')); try { const path = join(work, 'file'); await writeFile(path, bytes); return wrap(name, await textOf({ path, name: basename(name) })); } finally { await rm(work, { recursive: true, force: true }); }
}
export async function heard(c, a) { if (!a?.data) bad("'input_audio' needs 'data'.", 'input_audio'); return `(Spoken) ${await transcribe({ bytes: Buffer.from(a.data, 'base64'), signal: c.signal, meta: who(c) })}`; }
export async function part(c, p) {
  if (p?.type === 'text' && typeof p.text === 'string') return { type: 'text', text: p.text };
  if (p?.type === 'refusal') return { type: 'text', text: p.refusal || '' };
  if (p?.type === 'image_url') return { type: 'image_url', image_url: { url: asUrl(await picture(c, p.image_url?.url ?? p.image_url)) } };
  if (p?.type === 'image_file_id') { const { bytes } = await bytesOf(c, p.file_id); if (!sniff(bytes)?.startsWith('image/')) bad('That file is not a picture.', 'file_id'); return { type: 'image_url', image_url: { url: asUrl(bytes) } }; }
  if (p?.type === 'file') return { type: 'text', text: await fileText(c, p.file || {}) };
  if (p?.type === 'input_audio') return { type: 'text', text: await heard(c, p.input_audio) };
  return bad(`A message part of type '${String(p?.type).slice(0, 40)}' is not known.`, 'messages', 'invalid_value');
}
const plain = (content) => typeof content === 'string' ? content : (content || []).map((p) => p.text || p.refusal || '').join('\n');
// Many open models take one system message, at the start.
export function tidy(messages) {
  const rules = messages.filter((m) => m.role === 'system'); const rest = messages.filter((m) => m.role !== 'system');
  return [...(rules.length ? [{ role: 'system', content: rules.map((m) => plain(m.content)).join('\n\n') }] : []), ...rest];
}
async function messagesOf(c, list) {
  if (!Array.isArray(list) || !list.length) bad("'messages' must be a list with at least one message.", 'messages', 'missing_required_parameter');
  const out = [];
  for (const [i, m] of list.entries()) {
    const role = { developer: 'system', function: 'tool' }[m?.role] || m?.role; if (!['system', 'user', 'assistant', 'tool'].includes(role)) bad(`'messages[${i}].role' is not known.`, `messages[${i}].role`, 'invalid_value');
    const content = Array.isArray(m.content) ? await Promise.all(m.content.map((p) => part(c, p))) : m.content ?? (role === 'assistant' ? '' : bad(`'messages[${i}].content' is missing.`, `messages[${i}].content`));
    out.push({ role, content: role !== 'user' && Array.isArray(content) ? plain(content) : content, ...(m.tool_calls?.length && { tool_calls: m.tool_calls }), ...(m.tool_call_id && { tool_call_id: m.tool_call_id }), ...(m.reasoning_content && { reasoning_content: m.reasoning_content }), ...(m.name && role === 'user' && { name: m.name }) });
  }
  return tidy(out);
}
const EFFORT = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const thinks = (effort, name = 'reasoning_effort') => { const e = oneOf(effort, name, EFFORT); return e === undefined ? undefined : !['none', 'minimal'].includes(e); };
const PASS = ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty', 'seed', 'stop', 'logit_bias', 'logprobs', 'top_logprobs', 'response_format', 'parallel_tool_calls', 'top_k', 'min_p', 'think', 'chat_template_kwargs'];
export function choices(body) {
  const out = {}; for (const k of PASS) if (body[k] !== undefined && body[k] !== null) out[k] = body[k];
  num(body.temperature, 'temperature', 0, 2); num(body.top_p, 'top_p', 0, 1); num(body.top_logprobs, 'top_logprobs', 0, 20);
  return out;
}
async function prepare(c, b) {
  if (b.functions || b.function_call) cannot("'functions' is the old way. Use 'tools'.", 'functions');
  if (b.web_search_options) cannot("Web search works in /v1/responses, with the tool 'web_search'.", 'web_search_options');
  const wrong = (b.tools || []).find((t) => t?.type !== 'function' || !t.function?.name); if (wrong) cannot("Only tools of type 'function' work here.", 'tools');
  const out = { model: b.model, messages: await messagesOf(c, b.messages), ...choices(b) };
  const max = num(b.max_completion_tokens ?? b.max_tokens, 'max_completion_tokens', 1, 1_000_000); if (max) out.max_tokens = max;
  const think = thinks(b.reasoning_effort); if (think !== undefined) out.think = think;
  if (b.tools?.length) { out.tools = b.tools; if (b.tool_choice !== undefined) out.tool_choice = b.tool_choice?.type === 'allowed_tools' ? b.tool_choice.allowed_tools?.mode || 'auto' : b.tool_choice; if (b.tool_choice?.type === 'allowed_tools') { const ok = new Set((b.tool_choice.allowed_tools?.tools || []).map((t) => t.function?.name)); out.tools = b.tools.filter((t) => ok.has(t.function.name)); } }
  return out;
}
export const usageOf = (u = {}) => ({ prompt_tokens: u.prompt_tokens || 0, completion_tokens: u.completion_tokens || 0, total_tokens: (u.prompt_tokens || 0) + (u.completion_tokens || 0), prompt_tokens_details: { cached_tokens: u.prompt_tokens_details?.cached_tokens || 0, audio_tokens: 0 }, completion_tokens_details: { reasoning_tokens: u.completion_tokens_details?.reasoning_tokens || 0, audio_tokens: 0, accepted_prediction_tokens: 0, rejected_prediction_tokens: 0 } });
const add = (a, b) => ({ prompt_tokens: (a.prompt_tokens || 0) + (b.prompt_tokens || 0), completion_tokens: (a.completion_tokens || 0) + (b.completion_tokens || 0), prompt_tokens_details: { cached_tokens: (a.prompt_tokens_details?.cached_tokens || 0) + (b.prompt_tokens_details?.cached_tokens || 0) }, completion_tokens_details: { reasoning_tokens: (a.completion_tokens_details?.reasoning_tokens || 0) + (b.completion_tokens_details?.reasoning_tokens || 0) } });
const probs = (l) => l ? { content: l.content?.map(({ token, logprob, bytes, top_logprobs }) => ({ token, logprob, bytes, top_logprobs: (top_logprobs || []).map((t) => ({ token: t.token, logprob: t.logprob, bytes: t.bytes })) })) ?? null, refusal: null } : null;

// One model call as a stream of pieces. Everything that talks to the chat model goes through here, and is written down once.
export async function* run(c, body, path = '/chat/completions') {
  const began = now(); const { res, release, model } = await rawChat(path, { ...body, stream: true, stream_options: { include_usage: true } }, c.signal);
  let usage = {}; let status = 200; let thought = 0; yield { model };
  try {
    if (!res.ok) { status = res.status; bad(await errorText(res), null, null, status >= 500 || status === 401 || status === 403 ? 502 : status); }
    for await (const p of sse(res.body)) {
      if (p.error) { status = 502; bad(/compute error/i.test(p.error.message) ? NO_MEMORY : p.error.message || 'The model stopped with an error.', null, null, 502); }
      const d = p.choices?.[0]?.delta; if (d?.reasoning_content || d?.reasoning) thought++;
      // The local engine does not count thinking on its own. It sends one piece per token, so count those.
      if (p.usage) { usage = p.cost?.usd ? { ...p.usage, cost: p.cost.usd } : p.usage; if (!usage.completion_tokens_details?.reasoning_tokens) usage.completion_tokens_details = { ...usage.completion_tokens_details, reasoning_tokens: Math.min(thought, usage.completion_tokens || 0) }; yield { usage }; }
      if (p.choices?.[0]) yield p.choices[0];
    }
  } finally {
    release(); if (c.signal?.aborted) status = 499; tell(c, model, usage.prompt_tokens, usage.completion_tokens);
    log(who(c), { kind: 'chat', model, input: usage.prompt_tokens || 0, output: usage.completion_tokens || 0, cost: spent(model, usage), status, ms: now() - began });
  }
}
// Puts the pieces of one answer together.
export async function gather(c, body, onPiece = () => {}) {
  const m = { text: '', thought: '', calls: [], finish: 'stop', usage: {}, model: '', logprobs: null };
  for await (const p of run(c, body)) {
    if (p.model) m.model = p.model; if (p.usage) m.usage = p.usage; if (p.finish_reason) m.finish = p.finish_reason;
    const d = p.delta || {}; const r = d.reasoning_content || d.reasoning; if (r) m.thought += r; if (d.content) m.text += d.content;
    if (p.logprobs?.content) { m.logprobs ||= { content: [], refusal: null }; m.logprobs.content.push(...probs(p.logprobs).content); }
    for (const t of d.tool_calls || []) { const s = m.calls[t.index ?? m.calls.length] ??= { id: '', type: 'function', function: { name: '', arguments: '' } }; if (!s.id) s.id = t.id || oid('call_'); if (t.function?.name) s.function.name += t.function.name; if (t.function?.arguments) s.function.arguments += t.function.arguments; }
    await onPiece(p, m);
  }
  m.calls = m.calls.filter((x) => x?.function.name); return m;
}
const choice = (m, index) => ({ index, message: { role: 'assistant', content: m.calls.length && !m.text ? null : m.text, refusal: null, annotations: [], ...(m.thought && { reasoning_content: m.thought }), ...(m.calls.length && { tool_calls: m.calls }) }, logprobs: m.logprobs, finish_reason: m.calls.length ? 'tool_calls' : m.finish });

async function completions(c) {
  const b = await c.json(40_000_000); const body = await prepare(c, b); const n = num(b.n, 'n', 1, 8, 1); const head = { id: oid('chatcmpl-'), created: secs() }; const metadata = meta(b.metadata);
  const aloud = b.modalities?.includes('audio'); if (aloud && b.stream) cannot('Spoken answers cannot be streamed.', 'modalities');
  const keep = (model, list, usage) => b.store && put('completion', c, { ...head, object: 'chat.completion', model, choices: list, usage: usageOf(usage), service_tier: 'default', metadata, _messages: b.messages }, { expires: now() + 30 * 86_400_000 });
  let usage = {}; let model; const done = [];
  if (!b.stream) {
    for (let i = 0; i < n; i++) { const m = await gather(c, { ...body, ...(i && body.seed !== undefined && { seed: body.seed + i }) }); usage = add(usage, m.usage); model = m.model; done.push(choice(m, i)); }
    if (aloud) for (const x of done) { const text = x.message.content || ''; const format = oneOf(b.audio?.format, 'audio.format', ['wav', 'mp3', 'flac', 'opus', 'aac', 'pcm16'], 'wav'); const s = await speech({ text: text.slice(0, 4096) || ' ', voice: b.audio?.voice, signal: c.signal, meta: who(c) }); x.message.audio = { id: oid('audio_'), data: (await sound(s.bytes, format === 'pcm16' ? 'pcm' : format)).bytes.toString('base64'), transcript: text, expires_at: secs() + 3600 }; x.message.content = null; }
    keep(model, done, usage); return c.send(200, { id: head.id, object: 'chat.completion', created: head.created, model, choices: done, usage: usageOf(usage), service_tier: 'default', system_fingerprint: null });
  }
  let out; const open = () => out ||= stream(c); const wants = b.stream_options?.include_usage;
  const send = (list, extra = {}) => open().send({ id: head.id, object: 'chat.completion.chunk', created: head.created, model, service_tier: 'default', system_fingerprint: null, choices: list, ...(wants && { usage: null }), ...extra });
  try {
    for (let i = 0; i < n; i++) {
      let first = true;
      const m = await gather(c, { ...body, ...(i && body.seed !== undefined && { seed: body.seed + i }) }, (p, sofar) => {
        model = sofar.model; if (p.model || p.usage) return; const d = p.delta || {}; const delta = {};
        if (first) { send([{ index: i, delta: { role: 'assistant', content: '', refusal: null }, logprobs: null, finish_reason: null }]); first = false; }
        if (d.content) delta.content = d.content; const r = d.reasoning_content || d.reasoning; if (r) delta.reasoning_content = r; if (d.tool_calls) delta.tool_calls = d.tool_calls.map((t) => ({ ...t, ...(t.function?.name && { id: sofar.calls[t.index ?? 0].id, type: 'function' }) }));
        if (Object.keys(delta).length || p.finish_reason) send([{ index: i, delta, logprobs: probs(p.logprobs), finish_reason: p.finish_reason || null }]);
      });
      usage = add(usage, m.usage); done.push(choice(m, i));
    }
    if (wants) send([], { usage: usageOf(usage) }); keep(model, done, usage); out.end('[DONE]');
  } catch (e) { if (!out) throw e; if (!c.signal.aborted) out.send({ error: problem(c.late = e).error }); out.end(); }
}

async function legacy(c) {
  const b = await c.json(4_000_000); const prompts = [b.prompt ?? ''].flat(); if (!prompts.length || prompts.some((p) => typeof p !== 'string')) cannot("'prompt' must be text. Token numbers belong to one model.", 'prompt');
  if (b.suffix) cannot("This model cannot fill in the middle, so 'suffix' does not work.", 'suffix'); if (b.best_of > 1 && b.best_of > (b.n || 1)) cannot("'best_of' does not work here.", 'best_of');
  const n = num(b.n, 'n', 1, 8, 1); if (b.stream && (n > 1 || prompts.length > 1)) cannot('Stream one prompt at a time.', 'stream');
  const body = { model: b.model, ...choices(b), max_tokens: num(b.max_tokens, 'max_tokens', 1, 1_000_000, 16) }; delete body.top_logprobs; delete body.response_format; const head = { id: oid('cmpl-'), object: 'text_completion', created: secs() };
  let model; let usage = {}; const list = []; let out;
  try {
    for (const prompt of prompts) for (let i = 0; i < n; i++) {
      let text = b.echo ? prompt : ''; let finish = 'stop'; let logprobs = null;
      for await (const p of run(c, { ...body, prompt }, '/completions')) {
        if (p.model) { model = p.model; continue; } if (p.usage) { usage = add(usage, p.usage); continue; }
        if (p.finish_reason) finish = p.finish_reason; if (p.logprobs?.content) { logprobs ||= { tokens: [], token_logprobs: [], top_logprobs: [], text_offset: [] }; for (const t of p.logprobs.content) { logprobs.text_offset.push(text.length); logprobs.tokens.push(t.token); logprobs.token_logprobs.push(t.logprob); logprobs.top_logprobs.push(Object.fromEntries((t.top_logprobs || []).map((x) => [x.token, x.logprob]))); } }
        text += p.text || ''; if (b.stream) (out ||= stream(c)).send({ ...head, model, choices: [{ index: 0, text: p.text || '', logprobs: null, finish_reason: p.finish_reason || null }] });
      }
      list.push({ index: list.length, text, logprobs, finish_reason: finish });
    }
  } catch (e) { if (!out) throw e; if (!c.signal.aborted) out.send({ error: problem(c.late = e).error }); return out.end(); }
  const total = { prompt_tokens: usage.prompt_tokens || 0, completion_tokens: usage.completion_tokens || 0, total_tokens: (usage.prompt_tokens || 0) + (usage.completion_tokens || 0) };
  if (out) { if (b.stream_options?.include_usage) out.send({ ...head, model, choices: [], usage: total }); return out.end('[DONE]'); }
  c.send(200, { ...head, model, choices: list, usage: total });
}
const shown = ({ _messages, ...d }) => d;
export const chat = {
  'POST /v1/chat/completions': completions,
  'GET /v1/chat/completions': (c) => { const model = c.query.get('model'); const want = [...c.query].filter(([k]) => /^metadata\[/.test(k)).map(([k, v]) => [k.slice(9, -1), v]); c.send(200, page('completion', c, { order: 'asc', show: shown, where: (d) => (!model || d.model === model) && want.every(([k, v]) => d.metadata[k] === v) })); },
  'GET /v1/chat/completions/:id': (c) => c.send(200, shown(need('completion', c, c.params.id, 'chat completion'))),
  async 'POST /v1/chat/completions/:id'(c) { const d = need('completion', c, c.params.id, 'chat completion'); d.metadata = meta((await c.json()).metadata); c.send(200, shown(save('completion', d))); },
  'DELETE /v1/chat/completions/:id': (c) => { need('completion', c, c.params.id, 'chat completion'); drop('completion', c, c.params.id); c.send(200, { object: 'chat.completion.deleted', id: c.params.id, deleted: true }); },
  'GET /v1/chat/completions/:id/messages': (c) => {
    const d = need('completion', c, c.params.id, 'chat completion'); let list = d._messages.map((m, i) => ({ ...m, id: `${d.id}-${i}`, content: typeof m.content === 'string' ? m.content : null, content_parts: Array.isArray(m.content) ? m.content : null })); if (c.query.get('order') === 'desc') list.reverse();
    const at = list.findIndex((m) => m.id === c.query.get('after')); list = list.slice(at + 1); const n = num(c.query.get('limit'), 'limit', 1, 100, 20); const data = list.slice(0, n); c.send(200, { object: 'list', data, first_id: data[0]?.id ?? null, last_id: data.at(-1)?.id ?? null, has_more: list.length > n });
  },
  'POST /v1/completions': legacy,
};
// How many tokens a question is. Only the local model can count this without answering it.
export async function count(c, messages, tools) {
  if (engineNow() !== 'local') cannot('Only a local model can count tokens beforehand.');
  const ask = async (path, body) => { const { res, release } = await localFetch('chat', path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: c.signal }); try { if (!res.ok) bad(await errorText(res)); return await res.json(); } finally { release(); } };
  const { prompt } = await ask('/apply-template', { messages, ...(tools?.length && { tools }), chat_template_kwargs: localNow()?.template }); return (await ask('/tokenize', { content: prompt, add_special: true, parse_special: true })).tokens.length;
}
