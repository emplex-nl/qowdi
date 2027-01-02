// Your own picture: the round face in the sidebar and in Settings, and the sheet that cuts it out. The square is made here in the browser, which also drops where the photo was taken.
import { useEffect, useRef, useState } from 'react';
import { del, loadMe, post, tell, useStore } from './lib.js';
import { Btn, Do, Icon, Sheet } from './ui.jsx';

const SIZE = 512; const MOST = 4;
export function Me({ size = 30 }) {
  const me = useStore((s) => s.me.user); const [bad, setBad] = useState(''); const pic = me.avatar && bad !== me.avatar && me.avatar;
  return <span className="initial me" aria-hidden="true" style={{ width: size, height: size }}>{pic ? <img src={pic} alt="" draggable={false} onError={() => setBad(me.avatar)} /> : me.name?.[0]?.toUpperCase()}</span>;
}
export const removePicture = async () => { await del('avatar'); await loadMe(); tell('Picture removed'); };

// `now` is where the picture lies under the round window: x and y in parts of the window, z how far in
export function Crop({ file, onClose }) {
  const [img, setImg] = useState(null); const [error, setError] = useState(''); const [now, setNow] = useState({ x: 0, y: 0, z: 1 }); const box = useRef(null); const fingers = useRef(new Map());
  useEffect(() => { const url = URL.createObjectURL(file); const i = new Image(); let on = true; i.onload = () => on && (Math.min(i.naturalWidth, i.naturalHeight) ? setImg({ url, el: i, w: i.naturalWidth, h: i.naturalHeight }) : setError('This picture cannot be opened here.')); i.onerror = () => on && setError('This file cannot be opened as a picture. Choose a JPEG or PNG.'); i.src = url; return () => { on = false; URL.revokeObjectURL(url); }; }, [file]);
  const wide = img ? img.w / Math.min(img.w, img.h) : 1; const high = img ? img.h / Math.min(img.w, img.h) : 1;
  const keep = ({ x, y, z }) => { const k = Math.min(MOST, Math.max(1, z)); const [mx, my] = [(wide * k - 1) / 2, (high * k - 1) / 2]; return { z: k, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) }; };
  const move = (dx, dy, by = 1) => setNow((n) => { const z = Math.min(MOST, Math.max(1, n.z * by)); return keep({ x: n.x * z / n.z + dx, y: n.y * z / n.z + dy, z }); });
  // The wheel has to be heard directly: React listens in a way that cannot stop the page from scrolling.
  useEffect(() => { const e = box.current; if (!e) return; const wheel = (w) => { w.preventDefault(); move(0, 0, Math.exp(-w.deltaY / 400)); }; e.addEventListener('wheel', wheel, { passive: false }); return () => e.removeEventListener('wheel', wheel); }, [img]);
  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, [e.clientX, e.clientY]); };
  const drag = (e) => { const f = fingers.current; const was = f.get(e.pointerId); if (!was) return; const to = [e.clientX, e.clientY]; const other = [...f].find(([id]) => id !== e.pointerId)?.[1]; const gap = (a) => Math.hypot(a[0] - other[0], a[1] - other[1]) || 1; const w = box.current.clientWidth; f.set(e.pointerId, to); const half = other ? 2 : 1; move((to[0] - was[0]) / w / half, (to[1] - was[1]) / w / half, other ? gap(to) / gap(was) : 1); };
  const up = (e) => fingers.current.delete(e.pointerId);
  const key = (e) => { const d = { ArrowLeft: [-.03, 0], ArrowRight: [.03, 0], ArrowUp: [0, -.03], ArrowDown: [0, .03], '+': [0, 0, 1.1], '=': [0, 0, 1.1], '-': [0, 0, 1 / 1.1] }[e.key]; if (d) { e.preventDefault(); move(...d); } };
  const save = async () => {
    const c = document.createElement('canvas'); c.width = c.height = SIZE; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, SIZE, SIZE); g.imageSmoothingQuality = 'high'; const [w, h] = [wide * now.z * SIZE, high * now.z * SIZE]; g.drawImage(img.el, SIZE / 2 + now.x * SIZE - w / 2, SIZE / 2 + now.y * SIZE - h / 2, w, h);
    const blob = await new Promise((done) => c.toBlob(done, 'image/jpeg', .9)); if (!blob) throw new Error('This picture cannot be used. Choose another one.'); await post('avatar', blob, { raw: true, headers: { 'Content-Type': 'image/jpeg' } }); await loadMe(); tell('Picture changed'); onClose();
  };
  if (error) return <Sheet title="Your picture" onClose={onClose} width={400}><p role="alert">{error}</p><div className="ends"><Btn type="button" onClick={onClose}>Close</Btn></div></Sheet>;
  return <Sheet title="Your picture" onClose={onClose} width={400}>{img ? <div ref={box} className="crop" role="group" tabIndex={0} aria-label="Move the picture with the arrow keys, and plus and minus to zoom" onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} onKeyDown={key}><img src={img.url} alt="" draggable={false} style={{ width: `${wide * 100}%`, height: `${high * 100}%`, transform: `translate(-50%, -50%) translate(${now.x / wide * 100}%, ${now.y / high * 100}%) scale(${now.z})` }} /></div> : <div className="crop" role="status" aria-label="Loading" />}
    <div className="zoom"><Icon name="zoomout" size={16} /><input type="range" aria-label="Zoom" min="1" max={MOST} step="0.01" value={now.z} onChange={(e) => move(0, 0, e.target.value / now.z)} /><Icon name="zoomin" size={16} /></div>
    <div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Do main busy="Saving…" disabled={!img} act={save}>Save</Do></div></Sheet>;
}
