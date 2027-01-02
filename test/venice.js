// A pretend Venice, answering the way its API description says. Words in the prompt make it slow, full, strict or broken.
import { createServer } from 'node:http';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

export const asked = []; export const KEY = 'vn-test-key-123456'; export const mood = { broken: false };
// One plain colour, as a real PNG
export function png(w, h, [r, g, b, a] = [200, 120, 40, 255], at = null) {
  const row = w * 4 + 1; const raw = Buffer.alloc(row * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(at ? at(x, y) : [r, g, b, a], y * row + 1 + x * 4);
  const part = (type, d) => { const t = Buffer.concat([Buffer.from(type), d]); const o = Buffer.alloc(t.length + 8); o.writeUInt32BE(d.length); t.copy(o, 4); o.writeUInt32BE(crc32(t), t.length + 4); return o; }; const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
}
// The colour of one dot of a PNG that is not interlaced
export function dot(b, x, y) {
  const w = b.readUInt32BE(16); const n = b[25] === 6 ? 4 : 3; const data = []; for (let i = 8; i < b.length;) { const len = b.readUInt32BE(i); if (b.toString('latin1', i + 4, i + 8) === 'IDAT') data.push(b.subarray(i + 8, i + 8 + len)); i += len + 12; } const raw = inflateSync(Buffer.concat(data)); const row = w * n; let last = Buffer.alloc(row);
  for (let l = 0; ; l++) { const from = l * (row + 1); const f = raw[from]; const now = Buffer.from(raw.subarray(from + 1, from + 1 + row)); for (let i = 0; i < row; i++) { const a = i >= n ? now[i - n] : 0; const u = last[i]; const c = i >= n ? last[i - n] : 0; const p = a + u - c; const [pa, pu, pc] = [a, u, c].map((v) => Math.abs(p - v)); now[i] += [0, a, u, (a + u) >> 1, pa <= pu && pa <= pc ? a : pu <= pc ? u : c][f]; } if (l === y) return [...now.subarray(x * n, x * n + n)]; last = now; }
}
const usd = (n) => ({ usd: n, diem: n }); const up = { upscale: { '2x': usd(0.02), '4x': usd(0.08) } }; const model = (type, id, name, spec) => ({ id, type, object: 'model', owned_by: 'venice.ai', created: 1764758779, model_spec: { name, offline: false, privacy: 'private', traits: [], ...spec } });
const SHAPES = ['1:1', '4:3', '3:2', '16:9', '3:4', '2:3', '9:16']; const SIZES = { resolutions: ['1K', '2K', '4K'], defaultResolution: '1K' }; const BY = { '1K': usd(0.18), '2K': usd(0.23), '4K': usd(0.35) };
const MODELS = [
  model('image', 'z-image-turbo', 'Z-Image Turbo', { pricing: { generation: usd(0.01), ...up }, constraints: { promptCharacterLimit: 7500, steps: { default: 8, max: 8 }, widthHeightDivisor: 8 } }),
  model('image', 'nano-banana-pro', 'Nano Banana Pro', { privacy: 'anonymized', pricing: { resolutions: BY, ...up }, constraints: { promptCharacterLimit: 32768, ...SIZES, aspectRatios: SHAPES, defaultAspectRatio: '1:1', steps: { default: 0, max: 0 }, widthHeightDivisor: 1 } }),
  model('image', 'gone-soon', 'Gone Soon', { pricing: { generation: usd(0.01) }, constraints: { promptCharacterLimit: 1500, steps: { default: 8, max: 8 } } }), model('image', 'sleeping', 'Sleeping', { offline: true, pricing: {} }),
  model('inpaint', 'firered-image-edit', 'FireRed', { pricing: { inpaint: usd(0.04) }, constraints: { promptCharacterLimit: 1500, aspectRatios: ['auto', ...SHAPES], combineImages: true, singleImageAspectRatio: true } }),
  model('inpaint', 'nano-banana-pro-edit', 'Nano Banana Pro', { pricing: { inpaint: usd(0.18), resolutions: BY }, constraints: { promptCharacterLimit: 32768, ...SIZES, aspectRatios: ['auto', ...SHAPES], combineImages: true, maxInputImages: 14 } }),
  model('upscale', 'upscaler', 'Upscaler', { pricing: { generation: usd(0.01), ...up } }),
  model('text', 'qwen-4-35b-a3b', 'Qwen 4 35B A3B', { pricing: { input: usd(0.04), output: usd(0.3) }, capabilities: { supportsFunctionCalling: true, supportsVision: true, supportsReasoning: true, supportsReasoningEffort: false, supportsE2EE: false } }),
  model('text', 'no-tools', 'No Tools', { pricing: { input: usd(1), output: usd(1) }, capabilities: { supportsFunctionCalling: false, supportsVision: false, supportsE2EE: false } }),
  model('tts', 'tts-kokoro', 'Kokoro Text to Speech', { pricing: { input: usd(3.5) }, default_format: 'mp3', supported_formats: ['mp3', 'opus', 'wav', 'pcm'], voices: ['af_alloy', 'af_heart', 'am_adam'] }),
  model('asr', 'nvidia/parakeet-tdt-0.6b-v3', 'Parakeet ASR', { pricing: { per_audio_second: usd(0.0001) } }),
];
export function venice() {
  const server = createServer(async (req, res) => {
    const parts = []; for await (const p of req) parts.push(p); const raw = Buffer.concat(parts); const url = new URL(req.url, 'http://x'); const path = url.pathname; const json = (d, status = 200, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(d)); };
    if (path === '/models') return json({ object: 'list', data: MODELS.filter((m) => m.type === url.searchParams.get('type')) }); if (path === '/image/styles') return json({ object: 'list', data: ['3D Model', 'Analog Film', 'Anime'] });
    const key = req.headers.authorization; if (key !== `Bearer ${KEY}`) return json({ error: 'Authentication failed' }, 401); if (path === '/api_keys/rate_limits') return json({ data: { accessPermitted: true, balances: { USD: 10 } } });
    if (path === '/audio/transcriptions') { asked.push({ path }); return json({ text: 'hello from venice', duration: 10 }); } const b = JSON.parse(raw); asked.push({ path, ...b });
    if (path === '/audio/speech') { res.writeHead(200, { 'Content-Type': 'audio/mpeg' }); return res.end(Buffer.from('ID3x')); }
    if (path === '/chat/completions') {
      const said = b.messages.at(-1).content; const text = b.messages[0].content?.includes?.('image model') ? '"A red fox in fresh snow, low morning light."' : `Venice said: ${typeof said === 'string' ? said.slice(0, 80) : 'something'}`; const usage = { prompt_tokens: 1000, completion_tokens: 1000, total_tokens: 2000 };
      if (!b.stream) return json({ model: b.model, choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage }); res.writeHead(200, { 'Content-Type': 'text/event-stream' }); for (const d of [{ choices: [{ delta: { content: text } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }, { choices: [], usage }]) res.write(`data: ${JSON.stringify(d)}\n\n`); return res.end('data: [DONE]\n\n');
    }
    const say = b.prompt || ''; if (say.includes('SLOW')) await new Promise((r) => setTimeout(r, 1500)); if (say.includes('HANG')) await new Promise((r) => setTimeout(r, 20_000)); if (res.destroyed) return;
    if (say.includes('NUDE')) return json({ error: 'Your prompt violates the content policy of Venice.ai or the model provider', suggested_prompt: 'x' }, 422); if (say.includes('POOR')) return json({ error: 'Insufficient USD or Diem balance to complete request' }, 402); if (say.includes('BUSY')) return json({ error: 'Rate limit exceeded' }, 429); if (say.includes('HEAVY')) return json({ error: 'The request payload is too large' }, 413); if (say.includes('NOMODEL')) return json({ error: 'Specified model not found' }, 404);
    if (mood.broken || (say.includes('HALF') && asked.filter((a) => a.prompt === say).length === 2)) return json({ error: 'Inference processing failed' }, 500);
    const image = (d, w, h, colour) => { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png(w, h, colour)); };
    if (path === '/image/generate') { if (say.includes('JUNK')) return json({ id: 'x', images: [Buffer.from('<html>').toString('base64')] }); return json({ id: 'generate-image-1', images: [png(Math.round((b.width || 1024) / 8), Math.round((b.height || 1024) / 8)).toString('base64')], timing: {} }); }
    if (path === '/image/multi-edit') return image(b, 200, 150, [0, 0, 255, 255]); if (path === '/image/upscale') return image(b, 400, 300); if (path === '/image/background-remove') return image(b, 200, 150, [9, 9, 9, 0]); json({ error: 'Not found' }, 404);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}
