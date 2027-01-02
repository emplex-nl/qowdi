// What is different about Venice (api.venice.ai). Its models, prices and limits come live from its own list; the fields are the ones in its API description.
import { CLOUDS, listed, listedNow } from './services.js';
import { config, saveConfig } from './config.js';
import { fail } from './fail.js';

const TYPE = { chat: 'text', code: 'text', agent: 'text', image: 'image', edit: 'inpaint', upscale: 'upscale', speech: 'tts', transcribe: 'asr', embedding: 'embedding' };
const path = (kind) => `/models?type=${TYPE[kind] || 'text'}`;
export const veniceModels = async (kind) => (await listed('venice', path(kind))).filter((m) => !m.model_spec?.offline);
const now = (kind, id) => listedNow('venice', path(kind))?.find((m) => m.id === id)?.model_spec;
// Loads the list when it is not there yet. Without it a chat still works, only without what the list knows.
const spec = async (kind, id) => { await veniceModels(kind).catch(() => {}); return now(kind, id); };
export const veniceKnows = (kind, id) => !!now(kind, id);

// A free question that only works with a good key.
export async function checkVenice(key) {
  const r = await fetch(`${CLOUDS.venice.base}/api_keys/rate_limits`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) }).catch(() => fail(502, 'Venice could not be reached to check the key. Try again in a moment.'));
  if (r.status === 401 || r.status === 403) fail(400, 'Venice does not accept that key. Copy it again from venice.ai/settings/api.'); if (!r.ok) fail(502, 'Venice could not check the key. Try again in a moment.');
}

// Venice adds instructions of its own unless it is told not to. How a model thinks differs, so the list says what it understands.
export async function veniceChat(body, think) {
  const c = (await spec('chat', body.model))?.capabilities; body.venice_parameters = { ...body.venice_parameters, include_venice_system_prompt: false };
  if (think === false && c?.supportsReasoning !== false) body.venice_parameters.disable_thinking = true;
  if (think && c?.reasoningEffortOptions?.includes('medium')) body.reasoning_effort = 'medium';
}
export const veniceSees = async (id) => !!(await spec('chat', id))?.capabilities?.supportsVision;
export function veniceCost(kind, id, { input = 0, output = 0, cached = 0, seconds = 0 }) {
  const p = now(kind, id)?.pricing; if (!p) return 0; if (p.per_audio_second) return seconds * p.per_audio_second.usd; const was = Math.min(cached, input);
  return ((input - was) * (p.input?.usd || 0) + was * (p.cache_input?.usd ?? p.input?.usd ?? 0) + output * (p.output?.usd || 0)) / 1e6;
}
export async function veniceSound(id, format) { const s = await spec('speech', id); const can = s?.supported_formats; return !can?.length || can.includes(format) ? format : s.default_format || can[0]; }
export const voiceKey = (id) => `venice:${id}`;
export async function veniceVoices(id) {
  const list = ((await spec('speech', id))?.voices || []).map((v) => typeof v === 'string' ? v : v?.id).filter(Boolean).slice(0, 200); if (!list.length) return;
  const english = list.filter((v) => /^(en|gb|us|af|am|bf|bm)[_-]|english|neutral/i.test(v)); const good = english.length > 2 ? english : list;
  if (JSON.stringify(config.voiceLists[voiceKey(id)]) !== JSON.stringify(good)) saveConfig({ voiceLists: { [voiceKey(id)]: good } });
}
// The list to choose from, with the price for each kind of work: a million tokens or letters, a picture, or an hour of listening.
const least = (p) => { const all = []; const walk = (x) => { for (const [k, v] of Object.entries(x || {})) if (k === 'usd') all.push(v); else if (v && typeof v === 'object' && k !== 'upscale') walk(v); }; walk(p); return all.length ? Math.min(...all) : undefined; };
export const veniceApi = {
  async 'GET /api/venice/models'(c) {
    const kind = Object.hasOwn(TYPE, c.query.get('kind')) ? c.query.get('kind') : 'chat';
    const list = (await veniceModels(kind)).filter((m) => TYPE[kind] !== 'text' || (m.model_spec.capabilities?.supportsFunctionCalling && !m.model_spec.capabilities.supportsE2EE));
    c.send(200, list.map(({ id, model_spec: s }) => ({ id, name: s.name || id, input: s.pricing?.input?.usd, output: s.pricing?.output?.usd, picture: ['image', 'edit'].includes(kind) ? least(s.pricing) : undefined, hour: s.pricing?.per_audio_second ? s.pricing.per_audio_second.usd * 3600 : undefined, voices: s.voices || undefined, sees: s.capabilities?.supportsVision, private: s.privacy === 'private' || undefined })));
  },
};
