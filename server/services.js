// The services on the internet that run models for Qowdi. Their keys stay on this computer and only go to the service they belong to.
import { secret } from './config.js';
import { fail } from './fail.js';

export const CLOUDS = {
  openrouter: { name: 'OpenRouter', a: 'an OpenRouter key', key: 'OPENROUTER_API_KEY', base: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1' },
  venice: { name: 'Venice', a: 'a Venice key', key: 'VENICE_API_KEY', base: process.env.VENICE_BASE_URL || 'https://api.venice.ai/api/v1' },
};
export const isCloud = (engine) => Object.hasOwn(CLOUDS, engine);
export const hasKey = (engine) => !!secret(CLOUDS[engine].key);
export const needKey = (engine) => hasKey(engine) || fail(400, `Add ${CLOUDS[engine].a} first.`);

export async function cloud(engine, path, init = {}) {
  const { key, a, base } = CLOUDS[engine]; if (!secret(key)) fail(503, `Add ${a} in Settings first.`);
  return fetch(base + path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${secret(key)}` } });
}
// What everybody may read, such as the list of models, is asked without the key.
const kept = new Map();
export async function listed(engine, path, keep = 600_000) {
  const k = engine + path; const old = kept.get(k); if (old?.value && Date.now() - old.at < keep) return old.value; if (old?.busy) return old.busy;
  const busy = (async () => {
    try { const r = await fetch(CLOUDS[engine].base + path, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(String(r.status)); const { data } = await r.json(); if (!data) throw new Error('empty'); kept.set(k, { value: data, at: Date.now() }); return data; }
    catch { if (old?.value) { kept.set(k, old); return old.value; } kept.delete(k); return fail(502, `${CLOUDS[engine].name} did not answer. Try again in a moment.`); }
  })();
  kept.set(k, { ...old, busy }); return busy;
}
export const listedNow = (engine, path) => kept.get(engine + path)?.value;
