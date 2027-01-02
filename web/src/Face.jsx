import { AGENT_AVATAR_COLORS, AGENT_AVATAR_SHAPES, AgentAvatar } from '@lobehub/ui';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { BOT_EYES, BOT_SHAPES, FINISHES, HEX, ITEMS, LOBE_HEX } from '../../server/looks.js';
import { file } from './lib.js';

export const SHAPES = AGENT_AVATAR_SHAPES; export const COLORS = AGENT_AVATAR_COLORS;
const any = (l) => l[Math.floor(Math.random() * l.length)];
// The other two kinds of face come along only when one of your agents has them
const late = (get) => lazy(() => get().catch(() => ({ default: () => null }))); const OTHER = { openbot: late(() => import('./faces/OpenBot.jsx')), advanced: late(() => import('./faces/Advanced.jsx')) };
export const BOT_COLORS = [['#0a0a0c', 'Ink'], ['#8b5e3c', 'Brown'], ['#e8483f', 'Red'], ['#f08a24', 'Orange'], ['#f0b429', 'Amber'], ['#3ecf8e', 'Green'], ['#2fbfa0', 'Teal'], ['#3b93f0', 'Blue'], ['#8b5cf6', 'Purple'], ['#e152b0', 'Pink'], ['#a3a3a3', 'Gray'], ['#f1efe9', 'Cream']];
export const ITEM_COLORS = [['#f4f4f4', 'White'], ['#a8693f', 'Brown'], ['#f2384b', 'Red'], ['#ff6a1a', 'Orange'], ['#f8a01c', 'Amber'], ['#1fbf68', 'Green'], ['#14b3a5', 'Teal'], ['#1f7cf2', 'Blue'], ['#8b5cf6', 'Purple'], ['#ec4899', 'Pink'], ['#7a7a7a', 'Gray']];
// White and cream are there to choose, but on a light page they hardly show, so chance leaves them out
const tint = (l) => any(l.filter(([c]) => c !== '#f4f4f4' && c !== '#f1efe9'))[0];
/** Any look of one style */
export const randomLook = (style = 'lobe') => style === 'openbot' ? { kind: 'openbot', shape: any(BOT_SHAPES), color: tint(BOT_COLORS), eyes: any(BOT_EYES), portrait: '' } : style === 'advanced' ? { kind: 'advanced', shape: any(ITEMS), color: tint(ITEM_COLORS), eyes: '#1a1a1a', finish: any(FINISHES), mood: 'neutral', depth: 6, portrait: '' } : { shape: any(SHAPES), color: any(COLORS), portrait: '' };
/** The same agent in the style you chose: its own colour, and always the same shape. */
export const styled = (look, style, name = '') => { if (style !== 'openbot' && style !== 'advanced') return look; const n = [...name].reduce((n, x) => n * 31 + x.charCodeAt(0) >>> 0, 7); const color = HEX.test(look.color) ? look.color : LOBE_HEX[look.color] || LOBE_HEX.geekblue; return style === 'openbot' ? { kind: style, shape: BOT_SHAPES[n % BOT_SHAPES.length], color, eyes: 'neutral' } : { kind: style, shape: ITEMS.includes(look.shape) ? look.shape : ITEMS[n % ITEMS.length], color, eyes: '#1a1a1a', finish: 'fluffy', mood: 'neutral', depth: 6 }; };
// The companion. It looks at the pointer, and its eyes show what it does; --open (0 to 1) moves it along with its own voice.
export function Face({ look = {}, state = 'idle', name, size = 40, innerRef, still }) {
  const { shape = 'lobot', color = 'geekblue', portrait } = look; const Other = OTHER[look.kind];
  return <span className="face" data-state={state} ref={innerRef} style={{ width: size, height: size }}>{portrait ? <img src={file(portrait)} alt={name || ''} />
    : Other ? <Suspense fallback={null}><Other look={look} state={state} name={name} size={size} still={still} /></Suspense> : <AgentAvatar shape={shape} color={color} size={size} name={name} seed={`${shape}${color}`} state={state} animated followPointer />}</span>;
}

// The mark of Qowdi: a Q with two eyes. They look at the pointer, close while you type a password and wander while it thinks.
export function Logo({ size = 26, state = 'idle' }) {
  const ref = useRef(null);
  useEffect(() => {
    const look = (e) => { const el = ref.current; if (!el) return; const b = el.getBoundingClientRect(); const x = e.clientX - b.x - b.width * .46; const y = e.clientY - b.y - b.height * .46; const d = Math.hypot(x, y) || 1; const far = Math.min(1, d / 140) * 6; el.style.setProperty('--x', `${(x / d) * far}px`); el.style.setProperty('--y', `${(y / d) * far}px`); };
    addEventListener('pointermove', look, { passive: true }); return () => removeEventListener('pointermove', look);
  }, []);
  return <svg className="logo" data-state={state} ref={ref} width={size} height={size} viewBox="9 9 82 82" aria-hidden="true"><circle cx="48" cy="48" r="31" fill="none" stroke="currentColor" strokeWidth="12" /><path d="M62 64 82 85" stroke="currentColor" strokeWidth="12" strokeLinecap="round" /><g className="eyes" fill="currentColor"><circle cx="39" cy="47" r="5.5" /><circle cx="57" cy="47" r="5.5" /></g></svg>;
}
