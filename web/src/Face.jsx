import { AGENT_AVATAR_COLORS, AGENT_AVATAR_SHAPES, AgentAvatar } from '@lobehub/ui';
import { useEffect, useRef } from 'react';
import { file } from './lib.js';

export const SHAPES = AGENT_AVATAR_SHAPES; export const COLORS = AGENT_AVATAR_COLORS;
const any = (l) => l[Math.floor(Math.random() * l.length)];
export const randomLook = () => ({ shape: any(SHAPES), color: any(COLORS), portrait: '' });
// The companion. It looks at the pointer, and its eyes show what it does; --open (0 to 1) moves it along with its own voice.
export function Face({ look = {}, state = 'idle', name, size = 40, innerRef }) {
  const { shape = 'lobot', color = 'geekblue', portrait } = look;
  return <span className="face" data-state={state} ref={innerRef} style={{ width: size, height: size }}>{portrait ? <img src={file(portrait)} alt={name || ''} />
    : <AgentAvatar shape={shape} color={color} size={size} name={name} seed={`${shape}${color}`} state={state} animated followPointer />}</span>;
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
