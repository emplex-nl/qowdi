import { useCallback, useRef, useState } from 'react';

// Follows a growing conversation. New words glide in and it stays at the end, until your own hand (a wheel, a finger, a key,
// the scrollbar) moves it up. Then what you are reading stays in place, whatever comes, goes or grows around it.
const LINE = 12; const UP = new Set(['PageUp', 'ArrowUp', 'Home', ' ']);
export function useFollow() {
  const s = useRef({ on: true, top: 0, tall: 0, high: 0, wide: 0, touch: false, press: false, hand: 0, hold: 0, calm: 0, sure: 0, raf: 0, mark: [] }).current; const [away, setAway] = useState(false);
  const gapOf = (l) => l.scrollHeight - l.clientHeight - l.scrollTop;
  // What is at the top of the screen now, from the smallest part to the whole message: one of them is still there after a change.
  const note = () => { const l = s.el; if (!l) return; s.top = l.scrollTop; s.tall = l.scrollHeight; if (s.on) return; const edge = l.getBoundingClientRect().top; s.mark = []; for (let at = l.firstElementChild, n = 0; at && n < 8; n++) { const e = [...at.children].find((x) => { const r = x.getBoundingClientRect(); return r.height && r.bottom > edge + 1; }); if (!e) break; s.mark.unshift([e, e.getBoundingClientRect().top - edge]); at = e; } };
  const put = (y) => { s.el.scrollTop = y; note(); };
  const end = () => { if (s.el) put(s.el.scrollHeight); };
  const glide = () => { s.raf = 0; const l = s.el; if (!l || !s.on || s.touch) return; const now = performance.now(); if (now < s.hold) return go(); const d = gapOf(l); if (d < 1) return; if (now < s.calm || d > 1400 || matchMedia('(prefers-reduced-motion: reduce)').matches) return end(); put(l.scrollTop + Math.ceil(d * .2)); go(); };
  const go = () => { s.raf ||= requestAnimationFrame(glide); };
  const stay = () => { const l = s.el; const edge = l.getBoundingClientRect().top; const m = s.mark.find(([e]) => l.contains(e) && e.getBoundingClientRect().height); if (m) l.scrollTop += m[0].getBoundingClientRect().top - edge - m[1]; };
  const ref = useCallback((l) => {
    if (!l) return; Object.assign(s, { el: l, high: l.clientHeight, wide: l.clientWidth, touch: false, press: false, mark: [] }); end(); let rest = 0;
    const grown = () => { const h = l.clientHeight; if (!h) return; const by = s.high - h; const same = s.wide === l.clientWidth; s.high = h; s.wide = l.clientWidth;
      if (s.on) return by || performance.now() < s.calm ? end() : go();
      stay(); if (by && same) l.scrollTop += by; note(); setAway(gapOf(l) > 200); }; // a keyboard covers the top, not the line you were at
    const o = new ResizeObserver(grown); o.observe(l); if (l.firstElementChild) o.observe(l.firstElementChild);
    // Going up by hand lets go. The page also moves by itself when things above change, so without a hand that only counts when nothing else changed.
    const scroll = () => { const gap = gapOf(l); const up = l.scrollTop < s.top - .5; const now = performance.now(); const mine = s.touch || s.press || now < s.hand;
      if (up && (mine || (now > s.calm && now > s.sure && l.scrollHeight === s.tall && l.clientHeight === s.high))) s.on = false; else if (!up && gap < LINE) s.on = true;
      note(); setAway(!s.on && gap > 200); if (s.on && !mine && gap >= 1) go(); clearTimeout(rest); rest = setTimeout(() => { if (!s.on && !s.touch && !s.press && gapOf(l) < LINE) { s.on = true; go(); } }, 400); };
    const mine = (hold) => { const now = performance.now(); s.hand = now + 1000; if (hold) s.hold = now + 160; };
    const wheel = (e) => mine(e.deltaY < 0); const key = (e) => { if (UP.has(e.key)) mine(true); };
    // The words under a finger can be replaced while it is down. Then only they hear that it is gone.
    const up = (e) => { if (e.touches.length) return; s.touch = false; mine(); if (s.on) go(); }; const down = (e) => { s.touch = true; if (e.target !== l) for (const n of ['touchend', 'touchcancel']) e.target.addEventListener(n, (x) => { if (!l.contains(e.target)) up(x); }, { once: true, passive: true }); };
    const press = (e) => { if (e.pointerType === 'mouse') s.press = true; }; const free = () => { if (s.press) { s.press = false; mine(); } };
    const all = [['scroll', scroll], ['wheel', wheel], ['keydown', key], ['touchstart', down], ['touchend', up], ['touchcancel', up], ['pointerdown', press]]; for (const [n, f] of all) l.addEventListener(n, f, { passive: true }); addEventListener('pointerup', free); addEventListener('pointercancel', free);
    return () => { o.disconnect(); clearTimeout(rest); cancelAnimationFrame(s.raf); s.raf = 0; s.el = null; for (const [n, f] of all) l.removeEventListener(n, f); removeEventListener('pointerup', free); removeEventListener('pointercancel', free); };
  }, []);
  // A list that still rolls on from a swipe would roll away again, so that stops first.
  const hold = () => { Object.assign(s, { on: true, touch: false, press: false, hand: 0, hold: 0, sure: performance.now() + 700 }); setAway(false); const l = s.el; if (l) { l.style.overflow = 'hidden'; void l.offsetHeight; l.style.overflow = ''; } };
  return { ref, away, box: () => s.el,
    open: () => { hold(); s.calm = performance.now() + 700; end(); }, // another conversation: at its end at once
    settle: () => { if (s.on) { s.calm = performance.now() + 700; end(); } }, // it has just been loaded
    follow: () => { hold(); go(); },
    show: (e) => { s.on = false; e.scrollIntoView({ block: 'start' }); note(); } };
}
