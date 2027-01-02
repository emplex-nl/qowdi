// One door to the models. Everything above this file is the same for local models and OpenRouter.
import { AsyncLocalStorage } from 'node:async_hooks';
import { config, saveConfig, secret } from './config.js';
import { insert, now } from './db.js';
import { NO_MEMORY, localFetch, localImage } from './engine.js';
import { playable, toWav } from './v1/convert.js';

const OR = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';
const fail = (message, status = 502) => Object.assign(new Error(message), { status });

async function remote(path, init) {
  const key = secret('OPENROUTER_API_KEY');
  if (!key) throw fail('Add an OpenRouter key in Settings first.', 503);
  const res = await fetch(OR + path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${key}` } });
  return { res, release() {} };
}
export async function errorText(res) {
  const text = await res.text().catch(() => '');
  let message = text;
  try { const j = JSON.parse(text); message = j.error?.message || j.message || text; } catch { /* plain text */ }
  return String(message).slice(0, 400) || `The model answered with ${res.status}`;
}

// A coding session can have a model of its own choice. Everything inside `withEngine` talks to that one; pictures, speech and the rest follow Settings.
const chosen = new AsyncLocalStorage();
export const engineNow = () => chosen.getStore() || config.engine;
export const withEngine = (engine, work) => chosen.run(engine, work);

const EMBED = 'baai/bge-m3'; // for OpenRouter
export const modelName = (kind, asked) => {
  if ((kind === 'chat' ? engineNow() : config.engine) === 'local') return config.local[kind]?.name || 'local';
  return asked && asked.includes('/') ? asked : config.openrouter[kind] || EMBED;
};
export function log(meta, row) {
  insert('usage', { user_id: meta.userId, key_id: meta.keyId || null, engine: row.kind === 'chat' ? engineNow() : config.engine, created: now(), status: 200, ...row });
}

// The raw OpenAI-style call, used by agents and by /v1.
export async function rawChat(path, body, signal) {
  const local = engineNow() === 'local';
  const payload = { ...body, model: modelName('chat', body.model) };
  if (local) {
    const m = config.local.chat;
    const { think, ...rest } = payload;
    Object.assign(payload, { ...(think ? m?.thinkParams : m?.params), ...rest });
    const kwargs = { ...(think ? m?.thinkTemplate : m?.template), ...body.chat_template_kwargs };
    if (Object.keys(kwargs).length) payload.chat_template_kwargs = kwargs;
  } else if (path === '/chat/completions') {
    if (body.think !== undefined) payload.reasoning = body.think ? { effort: 'medium' } : { enabled: false };
    if (body.stream) payload.usage = { include: true };
  }
  delete payload.think;
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal };
  return { model: payload.model, ...(local ? await localFetch('chat', `/v1${path}`, init) : await remote(path, init)) };
}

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
const ALOUD = /^The user(?:'s\b| (?:is|was|has|had|wants|wanted|asks|asked|said|says|just|would|greeted|wrote|seems|might|may|did|does|sent|mentioned|needs|speaks|and|now)\b)/; const mayBe = (t) => 'The user'.startsWith(t.slice(0, 8)) && t.length < 24;
// Stream one model step. onText and onThought get pieces; the result holds the full text and tool calls.
export async function chat({ messages, tools, mustUse = false, think = false, maxTokens = 4096, model, signal, meta, onText, onThought }) {
  const began = now(); const local = engineNow() === 'local';
  const body = { model, messages, think, max_tokens: maxTokens, stream: true, stream_options: { include_usage: true } };
  if (tools?.length) { body.tools = tools; body.tool_choice = mustUse ? 'required' : 'auto'; }
  const { res, release, model: used } = await rawChat('/chat/completions', body, signal);
  let text = ''; let thought = ''; let usage = {}; let finish = ''; const calls = []; let held = local && !think && config.local.chat?.thinkTemplate ? '' : null; let again = false;
  try {
    if (!res.ok) { const message = await errorText(res); log(meta, { kind: 'chat', model: used, status: res.status, ms: now() - began }); throw fail(message, res.status); }
    for await (const part of sse(res.body)) {
      if (part.error) throw fail(local && /compute error/i.test(part.error.message) ? NO_MEMORY : part.error.message || 'The model stopped with an error.');
      if (part.usage) usage = part.usage;
      const choice = part.choices?.[0]; const d = choice?.delta;
      if (choice?.finish_reason) finish = choice.finish_reason;
      if (!d) continue;
      const r = d.reasoning_content || d.reasoning;
      if (r) { thought += r; onThought?.(r); }
      if (d.content) {
        text += d.content;
        if (held === null) onText?.(d.content);
        else { held += d.content; if (ALOUD.test(held)) { again = true; break; } if (!mayBe(held)) { onText?.(held); held = null; } }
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
    if (res.ok) log(meta, { kind: 'chat', model: used, input: usage.prompt_tokens || 0, output: usage.completion_tokens || 0, cost: usage.cost || 0, ms: now() - began });
  }
  if (again) return chat({ messages, tools, mustUse, think: true, maxTokens: maxTokens + 4000, model, signal, meta, onText, onThought });
  if (held) onText?.(held);
  return { text, thought, finish, usage, calls: calls.filter((c) => c?.name) };
}

export async function image({ prompt, width = 1024, height = 1024, references = [], model, signal, meta }) {
  const began = now(); let bytes; let cost = 0;
  if (config.engine === 'local') bytes = await localImage({ prompt, width, height, references, signal });
  else {
    const body = { model: modelName('image', model), prompt, output_format: 'png' };
    body.aspect_ratio = width === height ? '1:1' : width > height ? '4:3' : '3:4';
    if (references.length) body.input_references = references.map((r) => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${r.toString('base64')}` } }));
    const { res } = await remote('/images', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    if (!res.ok) throw fail(await errorText(res), res.status);
    const d = await res.json(); const item = d.data?.[0]; cost = d.usage?.cost || 0;
    if (item?.b64_json) bytes = Buffer.from(item.b64_json, 'base64');
    else if (item?.url?.startsWith('https://')) bytes = Buffer.from(await (await fetch(item.url, { signal })).arrayBuffer());
    else throw fail('No picture came back.');
  }
  log(meta, { kind: 'image', model: modelName('image', model), output: 1, cost, ms: now() - began });
  return bytes;
}

export const voices = () => config.engine === 'local' ? config.local.speech?.voices || [] : config.openrouter.voicesOf === config.openrouter.speech ? config.openrouter.voices || [] : [];
// Every speech model has its own voices, so the list is fetched again when the model changes.
export async function loadVoices() {
  const model = config.openrouter.speech; if (config.openrouter.voicesOf === model) return;
  const r = await fetch(OR + '/models?output_modalities=speech', { signal: AbortSignal.timeout(15_000) }); if (!r.ok) return;
  const list = ((await r.json()).data.find((m) => m.id === model)?.supported_voices || []).filter((v) => typeof v === 'string').slice(0, 200);
  const english = list.filter((v) => /^(en|gb|us|af|am|bf|bm)[_-]|english|neutral/i.test(v));
  saveConfig({ openrouter: { voicesOf: model, voices: english.length > 2 ? english : list, voice: !list.length || list.includes(config.openrouter.voice) ? config.openrouter.voice : (english[0] || list[0]) } });
}
export async function speech({ text, voice, speed, format, hint, language, signal, meta }) {
  const began = now(); const local = config.engine === 'local';
  const known = voices();
  const v = !known.length || known.includes(voice) ? voice : /^[ab]m_/.test(voice) ? known.find((k) => k === 'Leo') : ''; // a voice of an earlier model
  const body = { model: modelName('speech'), input: text, voice: v || (local ? config.local.speech?.voice : config.openrouter.voice), response_format: local ? 'wav' : format || 'mp3' };
  if (speed) body.speed = speed;
  if (local && config.local.speech?.python) Object.assign(body, { hint, language }); // a short answer says little about its language; what came before it helps
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal };
  const { res } = local ? await localFetch('speech', '/v1/audio/speech', init) : await remote('/audio/speech', init);
  if (!res.ok) throw fail(await errorText(res), res.status);
  const bytes = Buffer.from(await res.arrayBuffer());
  log(meta, { kind: 'speech', model: body.model, input: text.length, ms: now() - began });
  return { bytes, mime: res.headers.get('content-type') || (local ? 'audio/wav' : 'audio/mpeg'), language: res.headers.get('x-language') || '' };
}

export async function transcribe({ bytes, mime = 'audio/wav', language, signal, meta }) {
  const began = now(); const form = new FormData();
  // The local model reads wav, mp3 and flac. A browser records webm or mp4.
  if (config.engine === 'local' && !playable(bytes)) { bytes = await toWav(bytes); mime = 'audio/wav'; }
  form.set('file', new Blob([bytes], { type: mime }), `audio.${mime.includes('mpeg') ? 'mp3' : mime.split('/')[1]?.split(';')[0].replace('x-', '') || 'wav'}`);
  form.set('model', modelName('transcribe'));
  if (language) form.set('language', language);
  const init = { method: 'POST', body: form, signal };
  const { res } = config.engine === 'local' ? await localFetch('transcribe', '/v1/audio/transcriptions', init) : await remote('/audio/transcriptions', init);
  if (!res.ok) throw fail(await errorText(res), res.status);
  const { text } = await res.json();
  log(meta, { kind: 'transcription', model: modelName('transcribe'), input: Math.round(bytes.length / 32000), ms: now() - began });
  return String(text || '').trim();
}

// Turns texts into lists of numbers that are close together when the meaning is.
export async function embed({ texts, model, signal, meta }) {
  const began = now(); const local = config.engine === 'local'; const name = modelName('embedding', model); const out = []; let tokens = 0; let cost = 0;
  for (let i = 0; i < texts.length; i += 32) {
    const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, input: texts.slice(i, i + 32), encoding_format: 'float' }), signal };
    const { res } = local ? await localFetch('embedding', '/v1/embeddings', init) : await remote('/embeddings', init);
    if (!res.ok) { const message = await errorText(res); log(meta, { kind: 'embedding', model: name, status: res.status, ms: now() - began }); throw fail(message, res.status); }
    const d = await res.json(); tokens += d.usage?.prompt_tokens || 0; cost += d.usage?.cost || 0;
    for (const e of d.data.sort((a, b) => a.index - b.index)) out.push(e.embedding);
  }
  log(meta, { kind: 'embedding', model: name, input: tokens, cost, ms: now() - began });
  return { vectors: out, tokens, model: name };
}
