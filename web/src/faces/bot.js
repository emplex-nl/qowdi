// Draws an OpenBot character: the engine (bloub.js) says where everything is at a moment, this puts it in an SVG. All of them share one clock, and one you cannot see stands still.
import { BotEngine, EXPRESSION_BY_ID, SHAPE_BY_ID } from './bloub.js';

const SHAPE = { circle: 'cercle', pebble: 'galet', squircle: 'squircle', capsule: 'capsule', triangle: 'triangle', hexagon: 'hexagone', cloud: 'nuage', drop: 'goutte', square: 'carre', diamond: 'losange', pentagon: 'pentagone', ghost: 'fantome', jellyfish: 'meduse', octopus: 'poulpe' };
const EYES = { neutral: 'neutre', attentive: 'attentif', surprised: 'surpris', excited: 'excite', happy: 'heureux', laughing: 'hilare', angry: 'colere', sad: 'triste', scared: 'effraye', suspicious: 'mefiant', confused: 'confus', curious: 'curieux', proud: 'fier', shy: 'timide', bored: 'blase', sleepy: 'somnolent' };
const radii = (shape) => SHAPE_BY_ID.get(SHAPE[shape] || 'cercle').radii; const eyesOf = (eyes, state) => EXPRESSION_BY_ID.get(EYES[state === 'sleeping' ? 'sleepy' : eyes] || 'neutre');
/** The outline alone, as corners in a box of 100: the garden makes its people from it. */
export const outline = (shape) => { const r = radii(shape); return `M${r.map((v, i) => { const a = i / r.length * 2 * Math.PI; return `${(50 + Math.cos(a) * v * 41).toFixed(1)} ${(50 + Math.sin(a) * v * 41).toFixed(1)}`; }).join('L')}Z`; };

const INK = '#0a0a0c';
const bright = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000; };
// Ink is the colour of the text, so it stays visible in the dark. A light body gets dark eyes.
const paint = (color) => color === INK ? ['var(--ink)', 'var(--canvas)'] : [color, bright(color) > 205 ? INK : '#fff'];

const live = new Set(); let frame = 0, last = 0; const pointer = { x: 0, y: 0, on: false, n: 0 };
if (typeof window !== 'undefined') { const set = (e) => { if (e.pointerType !== 'touch') Object.assign(pointer, { x: e.clientX, y: e.clientY, on: true, n: pointer.n + 1 }); }; window.addEventListener('pointermove', set, { passive: true }); document.documentElement.addEventListener('pointerleave', () => { pointer.on = false; pointer.n++; }); }
// First everything that measures the page, then everything that changes it
const tick = (t) => { const dt = Math.min(.064, Math.max(0, (t - last) / 1000)); last = t; const now = [...live].filter((b) => b.seen && b.due(dt)); now.forEach((b) => b.look()); now.forEach((b) => b.draw()); frame = [...live].some((b) => b.seen) ? requestAnimationFrame(tick) : 0; };
const wake = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } };

const NS = 'http://www.w3.org/2000/svg'; let made = 0;
const el = (tag, into, attrs = {}) => { const n = document.createElementNS(NS, tag); n.was = {}; for (const k in attrs) n.setAttribute(k, attrs[k]); into.append(n); return n; };
const put = (n, attrs) => { for (const k in attrs) if (n.was[k] !== attrs[k]) n.setAttribute(k, n.was[k] = attrs[k]); };
// As many elements as there are things to draw
const fill = (g, n, make) => { while (g.childNodes.length < n) make(g); while (g.childNodes.length > n) g.lastChild.remove(); return g.childNodes; };

/** opts: { look: { shape, color, eyes }, state, size, still }. Gives back update(opts) and destroy(). */
export function mountBot(host, opts) {
  const uid = `bot${++made}`; const svg = el('svg', host, { viewBox: '-116 -116 232 232', width: '100%', height: '100%', overflow: 'visible', 'aria-hidden': 'true' });
  const defs = el('defs', svg); const clip = el('path', el('clipPath', defs, { id: `${uid}c`, clipPathUnits: 'userSpaceOnUse' })); const grads = el('g', defs); const back = el('g', svg), behind = el('g', svg), body = el('g', svg), front = el('g', svg), over = el('g', svg); const skin = el('path', body); const holes = el('g', body, { 'clip-path': `url(#${uid}c)` }); const eyes = [el('path', holes), el('path', holes)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)'); let engine, clock, waited = 0, aim = -1, round = '', now = opts; const frozen = () => now.still || calm.matches;
  const stateAt = () => now.state === 'thinking' ? 'thinking' : now.state === 'working' && !frozen() && clock % 2.6 < 1.4 ? 'swirl' : 'idle';
  // A still one is made anew, so it never shows a half-changed shape
  const start = () => { clock = now.state === 'thinking' ? 1 : .6; engine = new BotEngine(100, stateAt(), radii(now.look.shape), eyesOf(now.look.eyes, now.state)); round = stateAt(); aim = -1; };
  const me = {
    seen: false,
    due(dt) { clock += dt; waited += dt; if (now.size < 64 && waited < .03) return false; waited = 0; return true; },
    look() { if (aim === pointer.n) return; aim = pointer.n; if (!pointer.on) return engine.setLook(null, clock); const r = host.getBoundingClientRect(); const part = (v, half) => Math.max(-1, Math.min(1, v / half)); const nx = part(pointer.x - r.left - r.width / 2, innerWidth / 2), ny = part(pointer.y - r.top - r.height / 2, innerHeight / 2); engine.setLook({ yaw: -26 + nx * 16, pitch: 10 - ny * 13, mix: 1, spin: 0, wander: 0 }, clock); },
    draw() {
      const s = stateAt(); if (s !== round) { round = s; engine.setState(s, clock); } const f = engine.sample(clock); const [ink, paper] = paint(now.look.color);
      put(skin, { d: f.bodyPath, fill: ink }); put(clip, { d: f.bodyPath }); put(body, { opacity: f.bodyAlpha });
      eyes.forEach((n, i) => { const e = f.eyes[i]; put(n, e ? { d: e.d, transform: e.matrix, opacity: e.alpha, fill: paper } : { opacity: 0 }); });
      const dots = (g, list) => fill(g, list.length, (at) => el('circle', at)).forEach((n, i) => { const o = list[i]; put(n, { cx: o.x, cy: o.y, r: o.r, opacity: o.opacity, fill: o.color || ink }); });
      dots(behind, f.dotsBehind ? f.dots : []); dots(front, f.dotsBehind ? [] : f.dots);
      fill(grads, f.arcs.length, (at) => el('linearGradient', at, { gradientUnits: 'userSpaceOnUse' })).forEach((n, i) => { const { x1, y1, x2, y2, stops } = f.arcs[i].grad; put(n, { id: `${uid}a${i}`, x1, y1, x2, y2 }); fill(n, stops.length, (at) => el('stop', at)).forEach((p, j) => put(p, { offset: stops.length > 1 ? j / (stops.length - 1) : 0, 'stop-color': stops[j] })); });
      for (const [g, side] of [[back, 'back'], [over, 'front']]) fill(g, f.arcs.length, (at) => el('path', at, { fill: 'none', 'stroke-linecap': 'round' })).forEach((n, i) => { const a = f.arcs[i]; put(n, { d: a[side], opacity: a.opacity, 'stroke-width': a.width, stroke: `url(#${uid}a${i})` }); });
    },
  };
  const watch = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((l) => { me.seen = l.at(-1).isIntersecting; if (me.seen && live.has(me)) wake(); }, { rootMargin: '60px' });
  const set = () => { if (frozen()) { live.delete(me); watch?.unobserve(host); me.seen = false; start(); me.draw(); } else if (!live.has(me)) { start(); me.draw(); live.add(me); if (watch) watch.observe(host); else { me.seen = true; wake(); } } };
  set(); calm.addEventListener('change', set);
  return {
    update(next) { const was = now; now = next; if (!live.has(me) || frozen()) return set(); if (was.look.shape !== next.look.shape) engine.setShape(radii(next.look.shape), clock); if (was.look.eyes !== next.look.eyes || was.state !== next.state) engine.setExpression(eyesOf(next.look.eyes, next.state), clock); },
    destroy() { live.delete(me); watch?.disconnect(); calm.removeEventListener('change', set); svg.remove(); },
  };
}
