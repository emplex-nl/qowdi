import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { isClean, paintStrokes, preview, pull, sizes, stripes, stroke } from './pixels.js';
import { typing } from './shared.js';

const SIDES = [['nw', 'Top left corner'], ['n', 'Top side'], ['ne', 'Top right corner'], ['e', 'Right side'], ['se', 'Bottom right corner'], ['s', 'Bottom side'], ['sw', 'Bottom left corner'], ['w', 'Left side']];
// The picture, as large as fits. Moving and painting go straight to the screen and not through React, so they keep up with your finger.
export const Stage = forwardRef(function Stage({ src, small, img, doc, alt, peek, brush, frame, mode, children, footer }, out) {
  const box = useRef(); const pic = useRef(); const paint = useRef(); const canvas = useRef(); const ring = useRef(); const view = useRef({ k: 1, x: 0, y: 0 }); const touches = useRef(new Map()); const line = useRef(null); const space = useRef(false); const tapped = useRef({ at: 0 }); const live = useRef({}); live.current = { brush, frame }; const [room, setRoom] = useState([0, 0]); const [ready, setReady] = useState(''); const [far, setFar] = useState(false);
  useLayoutEffect(() => { const e = box.current; const see = () => setRoom([e.clientWidth, e.clientHeight]); see(); const o = new ResizeObserver(see); o.observe(e); return () => o.disconnect(); }, []);
  const clean = isClean(doc); const size = img ? sizes(doc, img.naturalWidth, img.naturalHeight).out : small?.size || [1, 1]; const f = frame?.still || { x: 0, y: 0, w: 1, h: 1 }; const pad = frame ? 26 : room[0] < 700 ? 0 : 14;
  const k = Math.max(0, Math.min((room[0] - pad * 2) / (size[0] * f.w), (room[1] - pad * 2) / (size[1] * f.h), frame ? 9 : Math.max(1, 240 / Math.max(...size)) * 2)); const w = size[0] * k; const h = size[1] * k; const off = [-(f.x + f.w / 2 - .5) * w, -(f.y + f.h / 2 - .5) * h];
  const show = (v = view.current) => {
    const x = Math.max(0, (w * v.k - room[0]) / 2 + (v.k > 1 ? 40 : 0)); const y = Math.max(0, (h * v.k - room[1]) / 2 + (v.k > 1 ? 40 : 0)); v.x = Math.min(x, Math.max(-x, v.x)); v.y = Math.min(y, Math.max(-y, v.y)); view.current = v; if (pic.current) pic.current.style.transform = `translate3d(${off[0] + v.x}px, ${off[1] + v.y}px, 0) scale(${v.k})`; setFar(v.k > 1.01);
  };
  const zoom = (by, at, move = [0, 0]) => { const r = box.current.getBoundingClientRect(); const v = view.current; const n = Math.min(12, Math.max(1, v.k * by)); const p = at ? [at[0] - r.left - r.width / 2, at[1] - r.top - r.height / 2] : [0, 0]; const s = n / v.k; show({ k: n, x: p[0] - (p[0] - v.x) * s + move[0], y: p[1] - (p[1] - v.y) * s + move[1] }); };
  const fit = () => show({ k: 1, x: 0, y: 0 }); useImperativeHandle(out, () => ({ zoom, fit })); useLayoutEffect(() => { show(); }); useEffect(() => { fit(); }, [src, mode]);
  // The small copy with what you changed on the device
  useEffect(() => { if (!img || clean) return; const t = requestAnimationFrame(() => preview(canvas.current, img, img.naturalWidth, img.naturalHeight, doc, Math.min(1600, Math.max(900, Math.max(w, h) * Math.min(2, devicePixelRatio))))); return () => cancelAnimationFrame(t); }, [img, doc, clean]);
  // What the brush covers
  const W = Math.round(Math.min(1, 1600 / Math.max(w, h, 1) / Math.min(2, devicePixelRatio)) * w * Math.min(2, devicePixelRatio)); const H = Math.round(W * h / (w || 1)); const again = () => { const c = paint.current; if (!c) return; const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); paintStrokes(x, live.current.brush.strokes, c.width, c.height); };
  useLayoutEffect(again, [brush?.strokes, W, H]);
  const spot = (e) => { const r = pic.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const ringAt = (e) => { const r = ring.current; if (!r) return; const b = box.current.getBoundingClientRect(); const d = live.current.brush.size * w * view.current.k; r.style.cssText = `width:${d}px;height:${d}px;transform:translate(${e.clientX - b.left - d / 2}px,${e.clientY - b.top - d / 2}px);opacity:${e.pointerType === 'mouse' || line.current ? 1 : 0}`; };
  const extend = (e) => { const l = line.current; const x = paint.current.getContext('2d'); const from = l.at.length; for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) l.at.push(spot(p)); x.globalCompositeOperation = l.erase ? 'destination-out' : 'source-over'; x.strokeStyle = stripes(x); stroke(x, l, paint.current.width, paint.current.height, from); x.globalCompositeOperation = 'source-over'; };
  const middle = () => { const [a, b] = [...touches.current.values()]; return { at: [(a.x + b.x) / 2, (a.y + b.y) / 2], far: Math.hypot(a.x - b.x, a.y - b.y) }; };
  const down = (e) => {
    if (e.target.closest('button, .st-frame')) return; const t = touches.current; if ([...t.values()].some((p) => p.type === 'pen') && e.pointerType === 'touch') return; e.currentTarget.setPointerCapture(e.pointerId); t.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, type: e.pointerType, at: e.timeStamp });
    if (t.size === 2) { if (line.current) { line.current = null; again(); } const m = middle(); t.pinch = m; return; }
    if (live.current.brush && !live.current.brush.off && t.size === 1 && e.button === 0 && !space.current) { const b = live.current.brush; line.current = { size: b.size, erase: b.erase, at: [] }; extend(e); ringAt(e); }
  };
  const move = (e) => {
    const t = touches.current; const p = t.get(e.pointerId); if (live.current.brush) ringAt(e); if (!p) return; const dx = e.clientX - p.x; const dy = e.clientY - p.y; if (line.current && t.size === 1) { p.x = e.clientX; p.y = e.clientY; return extend(e); }
    p.x = e.clientX; p.y = e.clientY; if (live.current.frame) return; if (t.size === 2 && t.pinch) { const m = middle(); const o = t.pinch; t.pinch = m; zoom(m.far / (o.far || 1), m.at, [m.at[0] - o.at[0], m.at[1] - o.at[1]]); } else if (t.size === 1 && view.current.k > 1) show({ ...view.current, x: view.current.x + dx, y: view.current.y + dy });
  };
  const up = (e) => {
    const t = touches.current; const p = t.get(e.pointerId); if (!p) return; t.delete(e.pointerId); t.pinch = null; const l = line.current; line.current = null; if (ring.current && e.pointerType !== 'mouse') ring.current.style.opacity = 0;
    if (l) { if (e.type === 'pointerup') live.current.brush.add(l); else again(); return; } if (live.current.frame || live.current.brush || e.type !== 'pointerup') return;
    if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 10 && e.timeStamp - p.at < 300) { const q = tapped.current; if (e.timeStamp - q.at < 320 && Math.hypot(q.x - e.clientX, q.y - e.clientY) < 30) { if (view.current.k > 1.01) fit(); else zoom(2.5, [e.clientX, e.clientY]); tapped.current = { at: 0 }; } else tapped.current = { at: e.timeStamp, x: e.clientX, y: e.clientY }; }
  };
  const turnWheel = useRef(); turnWheel.current = (e) => { e.preventDefault(); if (live.current.frame) return; zoom(Math.exp(-(e.deltaMode ? e.deltaY * 20 : e.deltaY) * (e.ctrlKey ? .01 : .0025)), [e.clientX, e.clientY]); };
  useEffect(() => {
    const e = box.current; const wheel = (x) => turnWheel.current(x); e.addEventListener('wheel', wheel, { passive: false }); const key = (x) => { if (x.code === 'Space' && !typing(x) && !x.target.closest?.('button, input')) { x.preventDefault(); space.current = x.type === 'keydown'; e.classList.toggle('grab', space.current); } }; addEventListener('keydown', key); addEventListener('keyup', key); return () => { e.removeEventListener('wheel', wheel); removeEventListener('keydown', key); removeEventListener('keyup', key); };
  }, []);
  return <div ref={box} className={`st-stage ${brush && !brush.off ? 'brushing' : ''} ${far ? 'far' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { if (ring.current) ring.current.style.opacity = 0; }}>
    {!!room[0] && <div ref={pic} className="st-big" style={{ width: w, height: h, marginLeft: -w / 2, marginTop: -h / 2 }}>{frame?.around && <div className="st-more-room" style={place(frame.rect)} />}
      {clean ? <>{ready !== src && small && <img src={small.src} alt="" draggable={false} />}<img src={src} alt={alt} draggable={false} onLoad={() => setReady(src)} /></> : <canvas ref={canvas} role="img" aria-label={alt} />}{brush && <canvas ref={paint} className="st-paint" width={W} height={H} aria-hidden="true" />}{frame && <Frame {...frame} ratio={w / h} />}</div>}
    {brush && !brush.off && <div ref={ring} className="st-ring" aria-hidden="true" />}{peek && <div className="st-peek"><img src={peek} alt="The original" /><span>Original</span></div>}{children}{footer}
  </div>;
});
const place = (r) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
// The frame for cutting and for making larger. `lock` is width by height in real pixels.
function Frame({ rect, lock, bounds, onChange, onDone, around, ratio }) {
  const drag = useRef(null); const now = useRef(rect); now.current = rect; const k = lock ? lock / ratio : 0; const by = (side, dx, dy) => onChange(pull(now.current, side, dx, dy, k, bounds));
  const hold = (side) => ({ onPointerDown: (e) => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); const b = e.currentTarget.closest('.st-big').getBoundingClientRect(); drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, w: b.width, h: b.height, from: now.current }; }, onPointerMove: (e) => { const d = drag.current; if (d?.id === e.pointerId) onChange(pull(d.from, side, (e.clientX - d.x) / d.w, (e.clientY - d.y) / d.h, k, bounds)); }, onPointerUp: () => { if (drag.current) { drag.current = null; onDone?.(); } }, onPointerCancel: () => { drag.current = null; onDone?.(); },
    onKeyDown: (e) => { const s = e.shiftKey ? .05 : .01; const a = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (a) { e.preventDefault(); e.stopPropagation(); by(side, ...a); onDone?.(); } } });
  return <div className={`st-frame ${around ? 'around' : ''}`} style={place(rect)}><div className="st-grid" role="button" tabIndex={0} aria-label="Move the frame" {...hold('m')} />{SIDES.map(([s, name]) => <button key={s} type="button" className={`st-hold ${s}`} aria-label={name} {...hold(s)} />)}</div>;
}
