import { mountAvatar } from 'open-bot-avatar/dom';
import { useEffect, useRef, useState } from 'react';
import { drawingOf } from './gallery.js';

// Fur and glass are drawn by the graphics chip and come along only when a face has them. Without a chip they would take the whole processor, so then, or on trouble, the face is flat.
let chip; const hasChip = () => { if (chip === undefined) { const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }); const info = gl?.getExtension('WEBGL_debug_renderer_info'); chip = !!gl && !/swiftshader|llvmpipe|softpipe|basic render|software/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ''); gl?.getExtension('WEBGL_lose_context')?.loseContext(); } return chip; };
const GET = { fluffy: () => import('open-bot-avatar/materials/fluffy').then((m) => m.fluffy), glass: () => import('open-bot-avatar/materials/glass').then((m) => m.glass) }; const have = {};
const useFinish = (id) => { const [, again] = useState(0); useEffect(() => { if (!GET[id] || have[id] || !hasChip()) return; let on = true; GET[id]().then((m) => { have[id] = m; if (on) again((n) => n + 1); }).catch(() => {}); return () => { on = false; }; }, [id]); return have[id] || 'flat'; };
const ASLEEP = { id: 'sleeping', pose: (c) => ({ ...c.rest(1.8), blink: .92, gazeX: 0, gazeY: 0 }) };

export default function Advanced({ look, state = 'idle', name, size, still }) {
  const host = useRef(); const bot = useRef(); const material = useFinish(look.finish);
  const now = { definition: drawingOf(look), color: look.color, eyeColor: look.eyes, depth: look.depth, mood: look.mood, material, state: state === 'sleeping' ? ASLEEP : state, followPointer: true, still: !!still, label: name || '' };
  useEffect(() => { bot.current = mountAvatar(host.current, now); return () => bot.current.destroy(); }, []);
  useEffect(() => bot.current.update(now));
  return <span className="creature" ref={host} aria-hidden={name ? undefined : true} />;
}
