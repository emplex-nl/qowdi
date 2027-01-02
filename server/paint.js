// Which picture models there are and what each of them can do, and the one call that makes, changes, enlarges or cuts out one picture. Everything about it comes from the live lists of the providers.
import { codexPicture } from './codexpaint.js';
import { cloud, hasKey, listed } from './services.js';
import { config } from './config.js';
import { localImage } from './engine.js';
import { sniff } from './files.js';
import { canDraw, maskToShow, sizeOf, toSend } from './pixels.js';
import { veniceModels } from './venice.js';

const oops = (code, message, status = 400) => Object.assign(new Error(message), { code, status });
const ratio = (s) => { const [a, b] = s.split(':').map(Number); return a / b; };
const near = (list, want) => list.filter((s) => s !== 'auto').sort((a, b) => Math.abs(Math.log(ratio(a) / want)) - Math.abs(Math.log(ratio(b) / want)))[0];
const COMMON = ['1:1', '4:3', '3:2', '16:9', '3:4', '2:3', '9:16'];

// Prices become one shape: a base, by size, by size and quality, and for more source pictures.
const venicePrice = (p = {}) => {
  const usd = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, v.usd])); const base = p.generation?.usd ?? p.inpaint?.usd;
  const out = { ...(base !== undefined && { base }), ...(p.resolutions && { sizes: usd(p.resolutions) }), ...(p.quality && { quality: Object.fromEntries(Object.entries(p.quality).map(([k, v]) => [k, usd(v)])) }), ...(p.inputImages && { extra: { free: p.inputImages.included || 0, each: p.inputImages.additional?.usd || 0 } }) };
  return base === undefined && !out.sizes && !out.quality ? null : out;
};
export function priceOf(can, s) {
  const p = can?.price; if (!p) return null; const size = s.size || can.size; const q = s.quality || can.quality; const one = p.quality?.[size]?.[q] ?? p.sizes?.[size] ?? p.base ?? Object.values(p.sizes || {})[0]; if (one === undefined) return null;
  return one + (p.extra ? Math.max(0, (s.sources || 0) - p.extra.free) * p.extra.each : 0);
}

const stem = (id) => id.replace(/-edit$/, '').replace(/-(text-to-image|image)$/, '');
async function venice() {
  const [make, edit] = await Promise.all([veniceModels('image'), veniceModels('edit')]); const out = new Map();
  const facts = (m) => { const k = m.model_spec.constraints || {}; return { id: m.id, shapes: k.aspectRatios || [], shape: k.defaultAspectRatio || '', sizes: k.resolutions || [], size: k.defaultResolution || '', qualities: k.qualities || [], quality: k.defaultQuality || '', limit: k.promptCharacterLimit || 1500, glass: !!k.supportsTransparentBackground, price: venicePrice(m.model_spec.pricing) }; };
  const entry = (m) => { const k = stem(m.id); if (!out.has(k)) out.set(k, { id: m.id, name: (m.model_spec.name || m.id).replace(/ Edit$/, ''), private: m.model_spec.privacy === 'private', make: null, edit: null }); return out.get(k); };
  for (const m of make) {
    const k = m.model_spec.constraints || {}; const can = facts(m); const free = !can.shapes.length;
    // The models that count their steps are the ones that also listen to what should not be there, to guidance and to a style.
    Object.assign(can, { seed: true }, free && { shapes: COMMON, shape: '1:1', canvas: { min: 512, max: 1280, step: Math.max(8, k.widthHeightDivisor || 8) } }, k.steps?.max > 1 && { steps: { min: 1, max: k.steps.max, usual: k.steps.default || k.steps.max }, negative: true, guidance: { min: 1, max: 20 }, styles: true });
    entry(m).make = can;
  }
  for (const m of edit) { const k = m.model_spec.constraints || {}; const can = facts(m); entry(m).edit = { ...can, shape: can.shapes.includes('auto') ? 'auto' : '', max: k.maxInputImages || (k.combineImages === false ? 1 : 3) }; }
  return [...out.values()];
}
async function openrouter() {
  const list = await listed('openrouter', '/images/models');
  return list.filter((m) => !/^openrouter\/auto|^~|:batch$|-vector/.test(m.id) && m.id !== CUTOUT && m.supported_parameters && String(m.supported_parameters.output_format?.values) !== 'svg').map((m) => {
    const p = m.supported_parameters; const values = (k) => p[k]?.type === 'enum' ? p[k].values : []; const shapes = values('aspect_ratio'); const sizes = values('resolution'); const qualities = values('quality').filter((q) => q !== 'auto'); const refs = p.input_references;
    const can = { id: m.id, shapes, shape: shapes.includes('auto') ? 'auto' : shapes.includes('1:1') ? '1:1' : '', sizes, size: sizes.includes('1K') ? '1K' : sizes[0] || '', qualities, quality: qualities.includes('medium') ? 'medium' : qualities[0] || '', limit: 8000, glass: values('background').includes('transparent'), seed: !!p.seed, png: values('output_format').includes('png'), price: null, ask: true };
    return { id: m.id, name: (m.name || m.id).replace(/^[^:]+: /, ''), make: refs?.min > 0 ? null : can, edit: refs?.max > 0 ? { ...can, max: refs.max } : null };
  });
}
function local() {
  const of = (m) => { const canvas = { min: 256, max: 1536, step: 16 }; const can = { shapes: COMMON, shape: '1:1', canvas, limit: 4000, sizes: [], qualities: [], steps: { min: 1, max: Math.max(12, (m.steps || 4) * 3), usual: m.steps || 4 }, seed: true, free: true }; return { make: { ...can, id: '' }, edit: m.edit || !m.command ? { ...can, id: '', shapes: ['auto', ...COMMON], shape: 'auto', steps: { ...can.steps, usual: m.edit?.steps || m.steps || 4 }, max: 3 } : null }; };
  const list = config.library.filter((m) => m.kind === 'image').map((m) => ({ id: m.id, name: m.settings.name || 'Local model', ...of(m.settings) }));
  return list.length || !config.local.image?.model ? list : [{ id: '', name: config.local.image.name || 'Local model', ...of(config.local.image) }];
}
// Codex draws with one model and decides about size and quality itself. A see-through background is all there is to choose; a shape can only be asked for in words.
function codex() { const can = { id: 'gpt-image', shapes: [], shape: '', sizes: [], size: '', qualities: [], quality: '', limit: 8000, glass: true, wish: true, plan: 'ChatGPT plan', price: null }; return [{ id: 'gpt-image', name: 'GPT Image', make: can, edit: { ...can, max: 5 } }]; }
const LISTS = { venice, openrouter, local, codex };
export const models = async (engine) => LISTS[engine]();

const CUTOUT = 'recraft/remove-background';
// What works on a finished picture without words
export async function tools() {
  const out = { upscale: [], background: [] };
  if (hasKey('venice')) { const m = (await veniceModels('upscale').catch(() => []))[0]; const up = m?.model_spec.pricing?.upscale || m?.model_spec.pricing; out.upscale.push({ engine: 'venice', model: m?.id || 'upscaler', name: 'Venice', scales: [2, 4], price: { 2: up?.['2x']?.usd, 4: up?.['4x']?.usd }, most: 16_777_216 }); out.background.push({ engine: 'venice', model: 'background-remove', name: 'Venice' }); }
  if (hasKey('openrouter') && (await listed('openrouter', '/images/models').catch(() => [])).some((m) => m.id === CUTOUT)) out.background.push({ engine: 'openrouter', model: CUTOUT, name: 'Recraft' });
  return out;
}
// OpenRouter keeps its prices with each model. Only what counts for one picture is a price we can show.
export async function openrouterPrice(id) {
  const { endpoints = [] } = await listed('openrouter', `/images/models/${id.split('/').map(encodeURIComponent).join('/')}/endpoints`); const all = endpoints.flatMap((e) => e.pricing || []).filter((p) => p.billable === 'output_image' && p.unit === 'image' && Number(p.cost_usd) > 0);
  if (!all.length) return null; const sizes = {}; for (const p of all) { const k = /\b(\d(?:\.\d)?K)\b/i.exec(p.variant || '')?.[1]?.toUpperCase(); if (k) sizes[k] = Math.max(sizes[k] || 0, Number(p.cost_usd)); }
  return Object.keys(sizes).length ? { sizes } : { base: Math.max(...all.map((p) => Number(p.cost_usd))) };
}

// The model for a job. When it only makes new pictures, changing one goes to another model of the same provider.
const usualOf = (engine) => engine === 'local' ? '' : engine === 'codex' ? 'gpt-image' : config[engine].image;
const plain = (id) => ({ id, shapes: ['1:1', '4:3', '3:4'], shape: '1:1', sizes: [], qualities: [], limit: 8000, max: 4, png: true }); // not on the list, yet somebody chose it
export async function pick(engine, model, op) {
  const list = await models(engine).catch((e) => { if (engine === 'openrouter') return []; throw e; }); const id = model || usualOf(engine); const kind = op === 'make' ? 'make' : 'edit';
  const m = list.find((x) => x.id === id || x.make?.id === id || x.edit?.id === id) || (!model && engine === 'local' && list.find((x) => config.library.some((l) => l.id === x.id && l.settings.model === config.local.image?.model))) || (!model && engine === 'local' && list[0]);
  if (m?.[kind]) return { engine, id: m.id, name: m.name, can: m[kind] };
  if (kind === 'edit' && engine === 'venice') { const e = list.find((x) => x.edit?.id === config.venice.edit || x.id === config.venice.edit) || list.find((x) => x.edit); if (e) return { engine, id: e.id, name: e.name, can: e.edit }; }
  if (engine === 'openrouter' && id && !m) return { engine, id, name: id, can: plain(id) };
  if (engine === 'local' && !list.length) throw oops('setup', 'There is no local picture model yet. Choose one in Settings, Models.', 503);
  throw m ? oops('cannot', kind === 'edit' ? `${m.name} only makes new pictures. Choose a model that can change one.` : `${m.name} only changes pictures. Add one first.`) : oops('gone', 'That model is no longer offered. Choose another one.');
}
// Only what this model understands goes along, within its limits.
const within = (v, r) => { const n = Number(v); return v === '' || v === null || v === undefined || !Number.isFinite(n) ? undefined : Math.min(r.max, Math.max(r.min, n)); };
const word = (v, list) => list?.includes(v) ? v : undefined;
export function fit(can, s) {
  const o = { shape: word(s.shape, can.shapes) || can.shape || undefined, size: word(s.size, can.sizes) || can.size || undefined, quality: word(s.quality, can.qualities) || can.quality || undefined };
  if (can.wish && COMMON.includes(s.shape)) o.wish = s.shape;
  if (can.negative && s.negative) o.negative = String(s.negative).trim().slice(0, can.limit); if (can.steps) { const n = within(s.steps, can.steps); if (n) o.steps = Math.round(n); } if (can.guidance) { const n = within(s.guidance, can.guidance); if (n) o.guidance = n; }
  if (can.styles && typeof s.style === 'string' && s.style) o.style = s.style.slice(0, 80); if (can.glass && s.glass) o.glass = true; if (can.seed) { const n = within(s.seed, { min: 0, max: 999_999_999 }); if (n !== undefined) o.seed = Math.round(n); }
  if (can.canvas) { const k = can.canvas; const snap = (n) => Math.min(k.max, Math.max(k.min, Math.round(n / k.step) * k.step)); const r = o.shape && o.shape !== 'auto' ? ratio(o.shape) : 1; let w = Number(s.width); let h = Number(s.height); if (!(w > 0 && h > 0)) { const side = Math.sqrt(1024 * 1024 * r); const f = Math.min(1, k.max / Math.max(side, side / r)); w = side * f; h = side / r * f; if (o.shape === 'auto') w = h = 0; } else if (o.shape !== 'auto') o.shape = undefined; if (w) { o.width = snap(w); o.height = snap(h); } }
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}
export const shapeFor = (can, width, height) => can.canvas ? { width, height } : { shape: near(can.shapes.length ? can.shapes : COMMON, width / height) };

// Everything that can go wrong, in words that say what to do.
const NAME = { venice: 'Venice', openrouter: 'OpenRouter', local: 'This computer', codex: 'Codex' };
export function problem(engine, status, body, text) {
  const said = String(body?.error?.message || (typeof body?.error === 'string' && body.error) || body?.message || text || '').slice(0, 300); const who = NAME[engine]; const refused = 'This was refused by the safety rules of the model. Say it differently, or choose another model.';
  if (status === 401) return oops('key', `${who} does not accept the key. Check it in Settings, Models.`, 502);
  if (status === 402) return oops('credit', `There is not enough credit at ${who}. Add some there, then try again.`, 402);
  if (status === 413) return oops('large', 'The pictures together are too large for this model. Use fewer or smaller ones.', 413);
  if (status === 429) return oops('busy', `${who} is busy or you reached its limit. Try again in a minute.`, 429);
  if (/content.?(policy|violation|filter)|moderation|safety|flagged|nsfw|prohibited/i.test(said) || (status === 422 && ['suggested_prompt', 'credits_refunded', 'recommended_model'].some((k) => body?.[k] !== undefined))) return oops('refused', refused, 422);
  if (status === 404 || /model[^.]{0,60}(not found|not exist|not available|deprecated|retired|invalid)|(invalid|unknown|no such) model|no endpoints/i.test(said)) return oops('gone', 'That model is no longer offered. Choose another one.', 404);
  if (status >= 500) return oops('down', `${who} has a problem right now. Try again in a moment.`, 502);
  return oops('other', said ? `${who}: ${said}` : `${who} could not do this.`, status === 403 ? 502 : status || 502);
}
async function ask(engine, path, body, signal) {
  const late = AbortSignal.timeout(Number(process.env.QOWDI_PICTURE_WAIT) || 300_000); let res;
  try { res = await cloud(engine, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, late]) : late }); if (!res.ok) { const text = await res.text().catch(() => ''); let j = null; try { j = JSON.parse(text); } catch { /* plain text */ } throw problem(engine, res.status, j, /^\s*</.test(text) ? '' : text); } return { res, bytes: await read(res) }; }
  catch (e) { if (signal?.aborted) throw signal.reason; if (e.code === 'large' || (e.status && e.code)) throw e; if (e.status === 503) throw oops('key', e.message, 503); if (late.aborted) throw oops('late', `${NAME[engine]} took too long. Try again, or choose a faster model.`, 504); throw oops('down', `${NAME[engine]} could not be reached. Check the internet connection and try again.`, 502); }
}
const MOST = 80_000_000;
async function read(res) { const parts = []; let n = 0; for await (const p of res.body || []) { n += p.length; if (n > MOST) { await res.body?.cancel?.().catch(() => {}); throw oops('large', 'The picture that came back is too large to keep.', 413); } parts.push(p); } return Buffer.concat(parts); }
const json = (b) => { try { return JSON.parse(b); } catch { return {}; } };
const proper = (b) => { if (!b?.length || !sniff(b) || !sizeOf(b)) throw oops('empty', 'No picture came back. Try again.', 502); return b; };

const HERE = ' The last picture is a guide and not part of the result: change only what is white in it, and keep everything else exactly as it is.';
// One picture. `s` is what fit() left, with the words and the pictures it starts from. It gives the bytes and the price.
export async function paint({ engine, can, name }, s, { signal, onStep } = {}) {
  const op = s.op; const images = op === 'make' ? [] : await Promise.all(s.images.slice(0, can?.max || 1).map((b) => toSend(b))); const b64 = (b) => b.toString('base64');
  if (engine === 'venice' && op !== 'make') for (const b of images) { const [w, h] = sizeOf(b); if (w * h < 16_384) throw oops('small', 'That picture is too small to work with. It needs to be at least 128 by 128.'); }
  if (images.length > 1 && images.reduce((n, b) => n + b.length, 0) > 20_000_000) for (const [i, b] of images.entries()) images[i] = await toSend(b, { edge: 2048, bytes: 3_000_000 });
  let prompt = s.prompt; if (can && prompt?.length > can.limit) throw oops('long', `${name} reads at most ${can.limit.toLocaleString('en')} characters. Make the text shorter.`);
  if (s.mask && canDraw() && (can.max || 1) > images.length && engine !== 'local') { const [w, h] = sizeOf(images[0]); images.push(await maskToShow(s.mask, w, h)); if (prompt.length + HERE.length <= can.limit) prompt += HERE; }
  if (engine === 'local') {
    let { width, height } = s; if (!width) { const [w, h] = images[0] ? sizeOf(images[0]) : [1, 1]; const f = Math.sqrt(1024 * 1024 / (w * h)); [width, height] = [w * f, h * f].map((n) => Math.min(1536, Math.max(256, Math.round(n / 16) * 16))); }
    return { bytes: proper(await localImage({ prompt, width, height, steps: s.steps, seed: s.seed, references: images, signal, onStep, m: s.local })), cost: 0 };
  }
  if (engine === 'codex') return { bytes: proper(await codexPicture({ words: prompt, pictures: images, glass: s.glass, shape: s.wish }, { signal })), cost: 0 }; // part of the ChatGPT plan
  if (engine === 'venice') {
    if (op === 'upscale' || op === 'background') { const { bytes } = await ask('venice', op === 'upscale' ? '/image/upscale' : '/image/background-remove', { image: b64(images[0]), ...(op === 'upscale' && { scale: s.scale }) }, signal); return { bytes: proper(bytes), cost: s.price || 0 }; }
    const both = { prompt, safe_mode: true, ...(s.shape && { aspect_ratio: s.shape }), ...(s.size && { resolution: s.size }), ...(s.quality && { quality: s.quality }), ...(s.glass && { transparent_background: true }) }; const cost = priceOf(can, { ...s, sources: images.length }) || 0;
    if (op === 'make') {
      if (s.width) delete both.aspect_ratio;
      const { res, bytes } = await ask('venice', '/image/generate', { model: can.id, ...both, format: 'png', return_binary: false, ...(s.width && { width: s.width, height: s.height }), ...(s.negative && { negative_prompt: s.negative }), ...(s.steps && { steps: s.steps }), ...(s.guidance && { cfg_scale: s.guidance }), ...(s.seed !== undefined && { seed: s.seed }), ...(s.style && { style_preset: s.style }) }, signal);
      if (res.headers.get('x-venice-is-content-violation') === 'true') throw problem('venice', 422, { error: 'content violation' }); const one = json(bytes).images?.[0]; return { bytes: proper(one && Buffer.from(String(one).replace(/^data:[^,]*,/, ''), 'base64')), cost, blurred: res.headers.get('x-venice-is-blurred') === 'true' };
    }
    const { res, bytes } = await ask('venice', '/image/multi-edit', { modelId: can.id, ...both, output_format: 'png', images: images.map(b64) }, signal);
    if (res.headers.get('x-venice-is-content-violation') === 'true') throw problem('venice', 422, { error: 'content violation' }); return { bytes: proper(bytes), cost, blurred: res.headers.get('x-venice-is-blurred') === 'true' };
  }
  const url = (b) => ({ type: 'image_url', image_url: { url: `data:${sniff(b)};base64,${b64(b)}` } });
  const body = { model: op === 'background' ? CUTOUT : can.id, prompt: prompt || 'Remove the background', ...(images.length && { input_references: images.map(url) }) };
  if (op !== 'background') Object.assign(body, can.png && { output_format: 'png' }, s.shape && { aspect_ratio: s.shape }, s.size && { resolution: s.size }, s.quality && { quality: s.quality }, s.glass && { background: 'transparent' }, s.seed !== undefined && { seed: s.seed });
  const d = json((await ask('openrouter', '/images', body, signal)).bytes); const item = d.data?.[0]; let bytes; if (item?.b64_json) bytes = Buffer.from(item.b64_json, 'base64'); else if (item?.url?.startsWith('https://')) bytes = await read(await fetch(item.url, { signal }));
  return { bytes: proper(bytes), cost: d.usage?.cost || 0 };
}
