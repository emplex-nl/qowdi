import { useSyncExternalStore } from 'react';
import { attempt, call } from './lib.js';
import { sentences, spoken } from './voice.js';

// Reads one message aloud. The next part is fetched while the current one plays, so there is no gap.
let now = null; let ctx; const subs = new Set(); const show = (v) => { now = v; for (const f of subs) f(); };
export function hush() { const n = now; if (!n) return; n.gone = true; try { n.src?.stop(); } catch { /* already over */ } show(null); }
async function read(id, text, voice, agentId) {
  hush(); ctx ||= new AudioContext(); const me = { id }; show(me); await ctx.resume();
  const { ready, rest } = sentences(`${text.replace(/```[\s\S]*?(```|$)/g, ' ')}\n`); const parts = []; for (const s of [...ready, rest].map(spoken).filter(Boolean)) for (let i = 0; i < s.length; i += 1800) { const x = s.slice(i, i + 1800); if (parts.length > 1 && (parts.at(-1) + x).length < 300) parts[parts.length - 1] += ` ${x}`; else parts.push(x); }
  const load = (t) => { const p = call('POST', 'speech', { text: t, voice, agentId, hint: text.slice(0, 600) }).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)); p.catch(() => {}); return p; };
  try { let next = parts.length ? load(parts[0]) : null; for (let i = 0; next && !me.gone; i++) { const sound = await next; next = i + 1 < parts.length ? load(parts[i + 1]) : null; if (me.gone) return; await new Promise((ok) => { me.src = ctx.createBufferSource(); me.src.buffer = sound; me.src.connect(ctx.destination); me.src.onended = ok; me.src.start(); }); } } finally { if (now === me) show(null); }
}
export const useVoice = (id) => { const on = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => now?.id === id); return { on, toggle: (text, voice, agentId) => on ? hush() : attempt(() => read(id, text, voice, agentId)) }; };
