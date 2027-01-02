// One door to the models. Everything above this file is the same for local models, OpenRouter and Venice.
import { AsyncLocalStorage } from 'node:async_hooks';
import { CLOUDS, cloud, isCloud } from './services.js';
import { config, saveConfig } from './config.js';
import { insert, now } from './db.js';
import { NO_MEMORY, localFetch } from './engine.js';
import { fit, paint, pick, shapeFor } from './paint.js';
import { PARTNERS } from './partner.js';
import { isPartner, kindOf, localModel, resolve } from './uses.js';
import { playable, toWav } from './v1/convert.js';
import { veniceChat, veniceCost, veniceKnows, veniceSound, veniceVoices, voiceKey } from './venice.js';

const OR = CLOUDS.openrouter.base;
const fail = (message, status = 502) => Object.assign(new Error(message), { status });
const remote = async (engine, path, init) => ({ res: await cloud(engine, path, init), release() {} });
export async function errorText(res) {
  const text = await res.text().catch(() => '');
  let message = text;
  try { const j = JSON.parse(text); message = j.error?.message || (typeof j.error === 'string' && j.error) || j.message || text; } catch { /* plain text */ }
  return String(message).slice(0, 400) || `The model answered with ${res.status}`;
}

// A session or agent can have a model of its own. Everything inside `withEngine` talks to that one; pictures, speech and the rest say for which agent they are.
const chosen = new AsyncLocalStorage();
const useNow = () => chosen.getStore() || resolve('chat');
export const engineNow = () => useNow().engine;
export const withEngine = (use, work) => chosen.run(use, work);
export const localNow = () => localModel('chat', useNow());

const EMBED = 'baai/bge-m3'; // for OpenRouter
const useFor = (kind, agent) => kind === 'chat' ? useNow() : kind === 'embedding' ? { engine: config.engine, model: '' } : resolve(kind, { agent });
export const modelName = (kind, asked, use = useFor(kind)) => {
  if (use.engine === 'local') return localModel(kind, use)?.name || 'Local model'; if (isPartner(use.engine)) return use.model || PARTNERS[kindOf(use.engine)];
  if (use.engine === 'venice') return asked && veniceKnows(kind, asked) ? asked : use.model || config.venice[kind];
  if (use.engine === 'codex') return 'gpt-image';
  return asked && asked.includes('/') ? asked : use.model || config.openrouter[kind] || EMBED;
};
export function log(meta, row) {
  insert('usage', { user_id: meta.userId, key_id: meta.keyId || null, engine: useFor(row.kind === 'transcription' ? 'transcribe' : row.kind).engine, created: now(), status: 200, ...row });
}

// The raw OpenAI-style call, used by agents and by /v1.
export async function rawChat(path, body, signal) {
  const engine = engineNow(); const local = engine === 'local'; if (isPartner(engine)) throw fail(`${PARTNERS[kindOf(engine)]} can not do this. Add a key for OpenRouter or Venice, or install a local model, in Settings, Models.`, 503);
  const payload = { ...body, model: modelName('chat', body.model) };
  if (local) {
    const m = localNow();
    const { think, ...rest } = payload;
    Object.assign(payload, { ...(think ? m?.thinkParams : m?.params), ...rest });
    const kwargs = { ...(think ? m?.thinkTemplate : m?.template), ...body.chat_template_kwargs };
    if (Object.keys(kwargs).length) payload.chat_template_kwargs = kwargs;
  } else if (engine === 'venice') {
    if (path === '/chat/completions') await veniceChat(payload, body.think);
  } else if (path === '/chat/completions') {
    if (body.think !== undefined) payload.reasoning = body.think ? { effort: 'medium' } : { enabled: false };
    if (body.stream) payload.usage = { include: true };
  }
  delete payload.think;
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal };
  return { model: payload.model, ...(local ? await localFetch('chat', `/v1${path}`, init, localNow()) : await remote(engine, path, init)) };
}
// What an answer cost. OpenRouter says it; for Venice it follows from the price list when it does not.
export const spent = (model, usage, engine = engineNow()) => usage.cost || (engine === 'venice' ? veniceCost('chat', model, { input: usage.prompt_tokens, output: usage.completion_tokens, cached: usage.prompt_tokens_details?.cached_tokens }) : 0);

export async function* sse(stream) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).trim(); buffer = buffer.slice(end + 1);
      if (line.startsWith('data:')) { const data = line.slice(5).trim(); if (data === '[DONE]') return; try { yield JSON.parse(data); } catch { /* keep-alive */ } }
    }
  }
}

// Without its thinking, the local model sometimes thinks out loud in the answer, always with the same opening words. Then it gets to think after all.
// That reads the whole chat again, which is a long silence in a call. So there (quick) it may finish its thought, when a tool follows soon.
const ALOUD = /^The user(?:'s\b| (?:is|was|has|had|wants|wanted|asks|asked|said|says|just|would|greeted|wrote|seems|might|may|did|does|sent|mentioned|needs|speaks|and|now)\b)/; const mayBe = (t) => 'The user'.startsWith(t.slice(0, 8)) && t.length < 24;
// Stream one model step. onText and onThought get pieces; the result holds the full text and tool calls.
export async function chat({ messages, tools, mustUse = false, think = false, quick = false, maxTokens = 4096, model, signal, meta, onText, onThought }) {
  const began = now(); let first = 0; const local = engineNow() === 'local';
  const body = { model, messages, think, max_tokens: maxTokens, stream: true, stream_options: { include_usage: true } };
  if (tools?.length) { body.tools = tools; body.tool_choice = mustUse ? 'required' : 'auto'; }
  const { res, release, model: used } = await rawChat('/chat/completions', body, signal);
  let text = ''; let thought = ''; let usage = {}; let finish = ''; const calls = []; let held = local && !think && localNow()?.thinkTemplate ? '' : null; let again = false; let aside = false;
  try {
    if (!res.ok) { const message = await errorText(res); log(meta, { kind: 'chat', model: used, status: res.status, ms: now() - began }); throw fail(message, res.status); }
    for await (const part of sse(res.body)) {
      if (part.error) throw fail(local && /compute error/i.test(part.error.message) ? NO_MEMORY : part.error.message || 'The model stopped with an error.');
      if (part.usage) usage = part.cost?.usd ? { ...part.usage, cost: part.cost.usd } : part.usage;
      const choice = part.choices?.[0]; const d = choice?.delta;
      if (choice?.finish_reason) finish = choice.finish_reason;
      if (!d) continue; first ||= now();
      const r = d.reasoning_content || d.reasoning;
      if (r) { thought += r; onThought?.(r); }
      if (d.content && aside) { thought += d.content; if (thought.length > 400) { again = true; break; } }
      else if (d.content) {
        text += d.content;
        if (held === null) onText?.(d.content);
        else { held += d.content; if (ALOUD.test(held)) { if (!quick) { again = true; break; } aside = true; thought = text; text = held = ''; } else if (!mayBe(held)) { onText?.(held); held = null; } }
      }
      for (const c of d.tool_calls || []) {
        const slot = calls[c.index ?? calls.length] ??= { id: '', name: '', arguments: '' };
        if (c.id) slot.id = c.id;
        if (c.function?.name) slot.name += c.function.name;
        if (c.function?.arguments) slot.arguments += c.function.arguments;
      }
    }
  } finally {
    release();
    if (res.ok) log(meta, { kind: 'chat', model: used, input: usage.prompt_tokens || 0, output: usage.completion_tokens || 0, cost: spent(used, usage), ms: now() - began });
  }
  if (again || (aside && !calls.some((c) => c?.name))) return chat({ messages, tools, mustUse, think: true, maxTokens: maxTokens + 4000, model, signal, meta, onText, onThought });
  if (held) onText?.(held);
  return { text, thought, finish, usage, model: used, ms: now() - began, first: (first || now()) - began, calls: calls.filter((c) => c?.name) };
}

// One picture, straight away. What the studio makes goes through its queue; this is for the api and for portraits.
export async function image({ prompt, width = 1024, height = 1024, references = [], model, agent, signal, meta }) {
  const began = now(); const use = useFor('image', agent); const op = references.length ? 'edit' : 'make'; const who = await pick(use.engine, use.engine === 'openrouter' ? modelName('image', model, use) : use.engine === 'venice' && model && veniceKnows('image', model) ? model : use.model, op);
  const { bytes, cost } = await paint(who, { ...fit(who.can, shapeFor(who.can, width, height)), op, prompt, images: references, local: use.engine === 'local' ? localModel('image', use) : null }, { signal });
  log(meta, { kind: 'image', engine: use.engine, model: use.engine === 'local' ? who.name : who.can.id, output: 1, cost, ms: now() - began });
  return bytes;
}

const usual = (use) => !use.model || use.model === config[use.engine]?.speech;
export const voices = (agent) => voicesFor(useFor('speech', agent));
export const voicesFor = (use) => { if (use.engine === 'local') return localModel('speech', use)?.voices || []; if (use.engine === 'venice') return config.voiceLists[voiceKey(use.model || config.venice.speech)] || []; return !usual(use) ? config.voiceLists[use.model] || [] : config.openrouter.voicesOf === config.openrouter.speech ? config.openrouter.voices || [] : []; };
// Every speech model has its own voices, so the list is fetched again when the model changes.
export async function loadVoices(model = config.openrouter.speech) {
  const main = model === config.openrouter.speech; if (main ? config.openrouter.voicesOf === model : config.voiceLists[model]) return;
  const r = await fetch(OR + '/models?output_modalities=speech', { signal: AbortSignal.timeout(15_000) }); if (!r.ok) return;
  const list = ((await r.json()).data.find((m) => m.id === model)?.supported_voices || []).filter((v) => typeof v === 'string').slice(0, 200);
  const english = list.filter((v) => /^(en|gb|us|af|am|bf|bm)[_-]|english|neutral/i.test(v)); const good = english.length > 2 ? english : list;
  if (!main) return saveConfig({ voiceLists: { [model]: good } });
  saveConfig({ openrouter: { voicesOf: model, voices: good, voice: !list.length || list.includes(config.openrouter.voice) ? config.openrouter.voice : (english[0] || list[0]) } });
}
// For every agent that speaks through the internet with a model of its own
export const loadAllVoices = (uses) => Promise.all([...[...new Set(uses.filter((u) => u?.engine === 'venice').map((u) => u.model || config.venice.speech))].map((m) => veniceVoices(m).catch(() => {})), ...new Set(uses.filter((u) => u?.engine === 'openrouter').map((u) => u.model || config.openrouter.speech))].map((m) => loadVoices(m).catch(() => {})));
export async function speech({ text, voice, speed, format, hint, language, agent, signal, meta }) {
  const began = now(); const use = useFor('speech', agent); const local = use.engine === 'local'; const m = local ? localModel('speech', use) : null;
  if (use.engine === 'venice') await veniceVoices(use.model || config.venice.speech).catch(() => {}); else if (!local && !usual(use)) await loadVoices(use.model).catch(() => {});
  const known = voices(agent);
  const v = !known.length || known.includes(voice) ? voice : /^[ab]m_/.test(voice) ? known.find((k) => k === 'Leo') : ''; // a voice of an earlier model
  const body = { model: modelName('speech', '', use), input: text, voice: v || (local ? m?.voice : usual(use) ? config[use.engine].voice : known[0]), response_format: local ? 'wav' : format || 'mp3' };
  if (speed) body.speed = speed;
  if (m?.python) Object.assign(body, { hint, language }); // a short answer says little about its language; what came before it helps
  if (use.engine === 'venice') body.response_format = await veniceSound(body.model, body.response_format);
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal };
  const { res } = local ? await localFetch('speech', '/v1/audio/speech', init, m) : await remote(use.engine, '/audio/speech', init);
  if (!res.ok) throw fail(await errorText(res), res.status);
  const bytes = Buffer.from(await res.arrayBuffer());
  log(meta, { kind: 'speech', engine: use.engine, model: body.model, input: text.length, cost: use.engine === 'venice' ? veniceCost('speech', body.model, { input: text.length }) : 0, ms: now() - began });
  return { bytes, mime: res.headers.get('content-type') || (local ? 'audio/wav' : 'audio/mpeg'), language: res.headers.get('x-language') || '' };
}

export async function transcribe({ bytes, mime = 'audio/wav', language, signal, meta }) {
  const began = now(); const form = new FormData(); const use = useFor('transcribe'); const local = use.engine === 'local';
  // The local model reads wav, mp3 and flac. A browser records webm or mp4.
  if (local && !playable(bytes)) { bytes = await toWav(bytes); mime = 'audio/wav'; }
  form.set('file', new Blob([bytes], { type: mime }), `audio.${mime.includes('mpeg') ? 'mp3' : mime.split('/')[1]?.split(';')[0].replace('x-', '') || 'wav'}`);
  form.set('model', modelName('transcribe'));
  if (language) form.set('language', language);
  const init = { method: 'POST', body: form, signal };
  const { res } = local ? await localFetch('transcribe', '/v1/audio/transcriptions', init, localModel('transcribe', use)) : await remote(use.engine, '/audio/transcriptions', init);
  if (!res.ok) throw fail(await errorText(res), res.status);
  const { text, duration } = await res.json();
  log(meta, { kind: 'transcription', model: modelName('transcribe'), input: Math.round(bytes.length / 32000), cost: use.engine === 'venice' ? veniceCost('transcribe', modelName('transcribe'), { seconds: duration || bytes.length / 32000 }) : 0, ms: now() - began });
  return String(text || '').trim();
}

// Turns texts into lists of numbers that are close together when the meaning is.
export async function embed({ texts, model, signal, meta }) {
  const began = now(); const local = config.engine === 'local'; const name = modelName('embedding', model); const out = []; let tokens = 0; let cost = 0;
  for (let i = 0; i < texts.length; i += 32) {
    const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, input: texts.slice(i, i + 32), encoding_format: 'float' }), signal };
    const { res } = local ? await localFetch('embedding', '/v1/embeddings', init) : await remote(config.engine, '/embeddings', init);
    if (!res.ok) { const message = await errorText(res); log(meta, { kind: 'embedding', model: name, status: res.status, ms: now() - began }); throw fail(message, res.status); }
    const d = await res.json(); tokens += d.usage?.prompt_tokens || 0; cost += d.usage?.cost || (config.engine === 'venice' ? veniceCost('embedding', name, { input: d.usage?.prompt_tokens }) : 0);
    for (const e of d.data.sort((a, b) => a.index - b.index)) out.push(e.embedding);
  }
  log(meta, { kind: 'embedding', model: name, input: tokens, cost, ms: now() - began });
  return { vectors: out, tokens, model: name };
}
