// Pictures and sound.
import { image, speech, transcribe, modelName, voices } from '../provider.js';
import { cut, isPng, masked, pieces, pngSize, sound, SOUNDS, toJpeg, toPng, toWav } from './convert.js';
import { gather, picture } from './chat.js';
import { bytesOf } from './files.js';
import { bad, cannot, num, oneOf, secs, str, stream, tell, who } from './common.js';

const snap = (n) => Math.max(256, Math.min(1536, Math.round(n / 16) * 16));
function dims(size, like) {
  if (!size || size === 'auto') { if (!like) return [1024, 1024]; const k = Math.min(1, 1024 / Math.max(...like)); return like.map((n) => snap(n * k)); }
  const m = /^(\d{2,4})x(\d{2,4})$/.exec(size); if (!m) bad("'size' looks like 1024x1024, or 'auto'.", 'size', 'invalid_value'); return [snap(Number(m[1])), snap(Number(m[2]))];
}
async function draw(c, b, { prompt, references = [], mask, like }) {
  const n = num(b.n, 'n', 1, 10, 1); const [width, height] = dims(b.size, like); const format = oneOf(b.output_format, 'output_format', ['png', 'jpeg', 'webp'], 'png');
  if (format === 'webp') cannot('Pictures come as png or jpeg.', 'output_format'); if (b.background === 'transparent') cannot('This model cannot make a see-through background.', 'background');
  oneOf(b.response_format, 'response_format', ['url', 'b64_json']); const quality = num(b.output_compression, 'output_compression', 0, 100, 90); const live = b.stream === true || b.stream === 'true'; const model = modelName('image', b.model); tell(c, model, 0, 0);
  const kind = references.length ? 'image_edit' : 'image_generation'; const facts = { size: `${width}x${height}`, quality: 'auto', background: 'opaque', output_format: format }; const data = []; let out;
  for (let i = 0; i < n; i++) {
    let bytes = await image({ prompt, width, height, references, model: b.model, signal: c.signal, meta: who(c) }); tell(c, '', 0, 1);
    if (mask) { const [w, h] = pngSize(bytes) || [width, height]; bytes = await masked(bytes, references[0], mask, w, h); }
    if (format === 'jpeg') bytes = await toJpeg(bytes, quality); else if (!isPng(bytes)) bytes = await toPng(bytes);
    const b64_json = bytes.toString('base64');
    if (live) (out ||= stream(c, { named: true })).send({ type: `${kind}.completed`, b64_json, created_at: secs(), ...facts, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0, input_tokens_details: { text_tokens: 0, image_tokens: 0 } } });
    else data.push(b.response_format === 'url' ? { url: `data:image/${format};base64,${b64_json}` } : { b64_json });
  }
  if (out) return out.end(); c.send(200, { created: secs(), ...facts, data });
}
// Edits come as a form with files, or as JSON with addresses and file ids.
async function editInput(c) {
  if ((c.req.headers['content-type'] || '').includes('multipart/')) {
    const f = await c.form(60_000_000); const b = Object.fromEntries([...f].filter(([, v]) => typeof v === 'string')); const read = async (x) => Buffer.from(await x.arrayBuffer());
    const mask = f.get('mask'); return { b, pictures: await Promise.all([...f.getAll('image'), ...f.getAll('image[]')].filter((x) => x?.arrayBuffer).map(read)), mask: mask?.arrayBuffer && await read(mask) };
  }
  const b = await c.json(60_000_000); const one = async (x) => x?.file_id ? (await bytesOf(c, x.file_id)).bytes : picture(c, x?.image_url ?? x, 'images');
  return { b, pictures: await Promise.all([b.images ?? b.image ?? []].flat().map(one)), mask: b.mask && await one(b.mask) };
}
async function edit(c, fixed) {
  const { b, pictures, mask } = await editInput(c); if (!pictures.length) bad("'image' is missing.", 'image', 'missing_required_parameter'); if (pictures.length > 4) cannot('Use at most 4 pictures.', 'image');
  const prompt = fixed || str(b.prompt, 'prompt', 32_000); const references = []; for (const p of pictures) references.push(await toPng(p));
  const layer = mask && await toPng(mask); if (layer && ![4, 6].includes(layer[25])) bad("The mask needs see-through parts: those are the parts that change.", 'mask', 'invalid_image_format');
  await draw(c, b, { prompt, references, mask: layer, like: pngSize(references[0]) });
}

// OpenAI's voice names, as the local voice that is closest.
const ALIKE = { alloy: 'af_nova', ash: 'am_michael', ballad: 'bm_fable', coral: 'af_bella', echo: 'am_echo', fable: 'bm_fable', nova: 'af_nova', onyx: 'am_onyx', sage: 'af_sarah', shimmer: 'af_sky', verse: 'am_eric', marin: 'af_heart', cedar: 'bm_george' };
const NATIVE = { alloy: 'Nora', ash: 'Leo', ballad: 'Oscar', coral: 'Ella', echo: 'Max', fable: 'Oscar', nova: 'Mila', onyx: 'Oscar', sage: 'Nora', shimmer: 'Ella', verse: 'Leo', marin: 'Mila', cedar: 'Max' };
const voiceOf = (v) => { const name = typeof v === 'object' ? v?.id : v; if (!name) return undefined; const list = voices(); if (!list.length || list.includes(name)) return name; if (!ALIKE[name]) bad(`There is no voice '${String(name).slice(0, 40)}'. Choose from: ${list.join(', ')}.`, 'voice', 'invalid_value'); return [NATIVE[name], ALIKE[name]].find((n) => list.includes(n)); };
async function say(c) {
  const b = await c.json(); const input = str(b.input, 'input', 4096); const format = oneOf(b.response_format, 'response_format', SOUNDS, 'mp3'); const speed = num(b.speed, 'speed', 0.25, 4, 1); const live = oneOf(b.stream_format, 'stream_format', ['audio', 'sse'], 'audio') === 'sse';
  const r = await speech({ text: input, voice: voiceOf(b.voice), signal: c.signal, meta: who(c) }); tell(c, modelName('speech'), input.length); const s = await sound(r.bytes, format, speed);
  if (!live) return c.bytes(s.bytes, s.mime); const out = stream(c, { named: true });
  for (let i = 0; i < s.bytes.length; i += 48_000) out.send({ type: 'speech.audio.delta', audio: s.bytes.subarray(i, i + 48_000).toString('base64') });
  out.send({ type: 'speech.audio.done', usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } }); out.end();
}

const clock = (s, sep) => { const ms = Math.round(s * 1000); const two = (n) => String(n).padStart(2, '0'); return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)}${sep}${String(ms % 1000).padStart(3, '0')}`; };
async function listen(c, english) {
  const form = await c.form(30_000_000); const f = form.get('file'); if (!f?.arrayBuffer) bad("'file' is missing.", 'file', 'missing_required_parameter');
  const format = oneOf(form.get('response_format'), 'response_format', ['json', 'text', 'srt', 'verbose_json', 'vtt'], 'json'); if (form.getAll('timestamp_granularities[]').includes('word')) cannot('There are times per sentence, not per word.', 'timestamp_granularities');
  const bytes = Buffer.from(await f.arrayBuffer()); if (!bytes.length) bad('The file is empty.', 'file', 'invalid_value'); const language = form.get('language') || undefined; const meta = who(c); const model = modelName('transcribe', form.get('model')); tell(c, model);
  const translate = async (text) => text ? (await gather(c, { messages: [{ role: 'system', content: 'Translate what the user sends into English. Answer with the translation only. If it is English already, repeat it.' }, { role: 'user', content: text }], temperature: 0, think: false, max_tokens: 4096 })).text.trim() : '';
  const hear = async (b, mime) => { const t = await transcribe({ bytes: b, mime, language, signal: c.signal, meta }); return english ? translate(t) : t; };
  const live = form.get('stream') === 'true' && !english;
  if (!live && ['json', 'text'].includes(format)) { const text = await hear(bytes, f.type || 'audio/wav'); return format === 'text' ? c.bytes(Buffer.from(`${text}\n`), 'text/plain; charset=utf-8') : c.send(200, { text }); }
  const wav = await toWav(bytes); const { total, list } = await pieces(wav); const segments = []; const out = live ? stream(c, { named: true }) : null;
  for (const [start, end] of list) { const text = await hear(cut(wav, start, end), 'audio/wav'); if (!text) continue; out?.send({ type: 'transcript.text.delta', delta: `${segments.length ? ' ' : ''}${text}` }); segments.push({ id: segments.length, start, end, text }); }
  const text = segments.map((s) => s.text).join(' '); if (out) { out.send({ type: 'transcript.text.done', text }); return out.end(); }
  if (format === 'srt') return c.bytes(Buffer.from(segments.map((s, i) => `${i + 1}\n${clock(s.start, ',')} --> ${clock(s.end, ',')}\n${s.text}\n`).join('\n')), 'text/plain; charset=utf-8');
  if (format === 'vtt') return c.bytes(Buffer.from(`WEBVTT\n\n${segments.map((s) => `${clock(s.start, '.')} --> ${clock(s.end, '.')}\n${s.text}\n`).join('\n')}`), 'text/vtt; charset=utf-8');
  // The model gives no certainty per sentence, so those fields hold zero.
  c.send(200, { task: english ? 'translate' : 'transcribe', language: english ? 'english' : language || 'unknown', duration: total, text, segments: segments.map((s) => ({ ...s, seek: 0, tokens: [], temperature: 0, avg_logprob: 0, compression_ratio: 0, no_speech_prob: 0 })) });
}
export const media = {
  async 'POST /v1/images/generations'(c) { const b = await c.json(); await draw(c, b, { prompt: str(b.prompt, 'prompt', 32_000) }); },
  'POST /v1/images/edits': (c) => edit(c),
  'POST /v1/images/variations': (c) => edit(c, 'Make a new variation of this picture: the same subject and style, with a slightly different composition and details.'),
  'POST /v1/audio/speech': say,
  'POST /v1/audio/transcriptions': (c) => listen(c, false),
  'POST /v1/audio/translations': (c) => listen(c, true),
};
