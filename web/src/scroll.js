import { useCallback, useRef, useState } from 'react';

// Follows a growing conversation. New words glide in, a finger always wins,
// and what you were reading stays in place when the keyboard comes or goes.
export function useFollow() {
  const s = useRef({ on: true, gap: 0, top: 0, tall: 0, touch: false, raf: 0, calm: 0 }).current; const [away, setAway] = useState(false);
  const end = () => { const l = s.el; if (l) l.scrollTop = l.scrollHeight; };
  const glide = () => { s.raf = 0; const l = s.el; if (!l || !s.on || s.touch) return; const d = l.scrollHeight - l.clientHeight - l.scrollTop; if (d < 1) return; if (performance.now() < s.calm || d > 1400 || matchMedia('(prefers-reduced-motion: reduce)').matches) return end(); l.scrollTop += Math.ceil(d * .2); s.raf = requestAnimationFrame(glide); };
  const go = () => { s.raf ||= requestAnimationFrame(glide); };
  const ref = useCallback((l) => {
    if (!l) return; s.el = l; let height = l.clientHeight; end();
    const o = new ResizeObserver(() => { const h = l.clientHeight; if (h !== height) { height = h; l.scrollTop = l.scrollHeight - h - (s.on ? 0 : s.gap); } else if (s.on) performance.now() < s.calm ? end() : go(); });
    o.observe(l); if (l.firstElementChild) o.observe(l.firstElementChild);
    const scroll = () => { const gap = l.scrollHeight - l.clientHeight - l.scrollTop; if (gap < 12) s.on = true; else if (l.scrollTop < s.top - 1 && l.scrollHeight >= s.tall && l.clientHeight === height) s.on = false; s.top = l.scrollTop; s.tall = l.scrollHeight; s.gap = gap; setAway(!s.on && gap > 200); };
    const wheel = (e) => { if (e.deltaY < 0 && l.scrollHeight > l.clientHeight + 2) s.on = false; }; const down = () => { s.touch = true; }; const up = (e) => { if (e.touches.length) return; s.touch = false; if (s.on) go(); };
    const all = [['scroll', scroll], ['wheel', wheel], ['touchstart', down], ['touchend', up], ['touchcancel', up]]; for (const [n, f] of all) l.addEventListener(n, f, { passive: true });
    return () => { o.disconnect(); cancelAnimationFrame(s.raf); s.raf = 0; s.el = null; s.touch = false; for (const [n, f] of all) l.removeEventListener(n, f); };
  }, []);
  return { ref, away, box: () => s.el, leave: () => { s.on = false; }, open: () => { s.on = true; s.calm = performance.now() + 700; setAway(false); end(); }, follow: () => { s.on = true; setAway(false); go(); } };
}
