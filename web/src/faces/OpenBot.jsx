import { useEffect, useRef } from 'react';
import { mountBot } from './bot.js';

export default function OpenBot({ look, state = 'idle', name, size, still }) {
  const host = useRef(); const bot = useRef(); const now = { look, state, size, still };
  useEffect(() => { bot.current = mountBot(host.current, now); return () => bot.current.destroy(); }, []);
  useEffect(() => bot.current.update(now), [look.shape, look.color, look.eyes, state, size, still]);
  return <span className="creature" ref={host} {...(name ? { role: 'img', 'aria-label': name } : { 'aria-hidden': true })} />;
}
