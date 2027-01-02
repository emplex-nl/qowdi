import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { attempt, copy, saveFile } from './lib.js';
import { IconButton, More, Sheet } from './ui.jsx';

// Mermaid text becomes a drawing. What draws it is fetched at the first diagram, never before.
const engine = () => import('pele/lazy');
// Words in a diagram come from a model, so nothing in the drawing may load, link or run anything, whatever the drawer lets through.
function safe(svg) {
  const el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement; if (el.localName !== 'svg') throw new Error('No drawing.');
  for (const e of [el, ...el.querySelectorAll('*')]) {
    if (['script', 'foreignobject', 'image', 'iframe', 'animate', 'set'].includes(e.localName.toLowerCase())) { e.remove(); continue; }
    for (const a of [...e.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !a.value.startsWith('#')) || /url\(\s*['"]?(?!#)|@import|javascript:/i.test(a.value)) e.removeAttribute(a.name);
    if (e.localName === 'style' && /url\(\s*['"]?(?!#)|@import/i.test(e.textContent)) e.remove();
  }
  return document.importNode(el, true);
}
const VARS = ['bg', 'fg', 'muted', 'line', 'surface', 'surface-alt', 'border', 'accent', 'critical', 'error', 'font', 'font-mono', 'radius', 'fg-on-dark', 'fg-on-light', ...Array.from({ length: 8 }, (_, i) => `series-${i + 1}`)].map((v) => `--pele-${v}`);
// A file has no theme around it, so the colours of now go into it.
function alone(svg, here) { const c = svg.cloneNode(true); const now = getComputedStyle(here); for (const v of VARS) { const x = now.getPropertyValue(v).trim(); if (x) c.style.setProperty(v, x); } c.style.background = now.getPropertyValue('--pele-bg'); return new XMLSerializer().serializeToString(c); }
async function png(svg, here) {
  const w = +svg.getAttribute('width'); const h = +svg.getAttribute('height'); const url = URL.createObjectURL(new Blob([alone(svg, here)], { type: 'image/svg+xml' }));
  try { const img = new Image(); img.src = url; await img.decode(); const s = Math.min(3, 4000 / Math.max(w, h)); const c = Object.assign(document.createElement('canvas'), { width: Math.ceil(w * s), height: Math.ceil(h * s) }); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); const b = await new Promise((ok) => c.toBlob(ok, 'image/png')); if (!b) throw new Error('The picture could not be made.'); saveFile('diagram.png', b, 'image/png'); } finally { URL.revokeObjectURL(url); }
}
const KINDS = { flowchart: 'Flow chart', sequence: 'Sequence diagram', class: 'Class diagram', state: 'State diagram', er: 'Entity diagram', gantt: 'Time plan', pie: 'Pie chart', mindmap: 'Mind map', timeline: 'Timeline', git: 'Branch diagram', journey: 'Journey', quadrant: 'Quadrant chart', xychart: 'Chart' };
const Code = ({ code }) => <pre className="block" tabIndex={0}><code>{code}</code></pre>;
const Draw = ({ svg, box = useRef(null), ...p }) => { useLayoutEffect(() => { box.current.replaceChildren(svg.cloneNode(true)); }, [svg]); return <div ref={box} {...p} />; };

function Stage({ svg, title }) {
  const box = useRef(null); const zoom = useRef(null);
  useEffect(() => { let gone; const svg = box.current.firstChild; const w = +svg.getAttribute('width'); svg.style.width = `min(100%, ${w * 2.5}px, calc((var(--app-h, 100dvh) - 220px) * ${w / +svg.getAttribute('height')}))`; engine().then((m) => { if (!gone) zoom.current = m.enableZoom(box.current, { always: true, controls: false, maxScale: 6 }); }); return () => { gone = true; zoom.current?.destroy(); }; }, []);
  return <><Draw box={box} svg={svg} className="diagram large" role="group" aria-label={`${title}. Plus and minus zoom, the arrows move.`} /><div className="row tight"><IconButton icon="zoomout" label="Zoom out" onClick={() => zoom.current?.zoomBy(1 / 1.5)} /><IconButton icon="zoomin" label="Zoom in" onClick={() => zoom.current?.zoomBy(1.5)} /><IconButton icon="fit" label="Show all of it" onClick={() => zoom.current?.reset()} /></div></>;
}
export function Diagram({ code, done }) {
  const [it, set] = useState({}); const [raw, setRaw] = useState(false); const [large, setLarge] = useState(false); const fig = useRef(null); const id = useId().replace(/\W/g, '');
  useEffect(() => {
    if (!done) return; let gone; setRaw(false);
    engine().then((m) => m.renderAsync(code, { fontFamily: 'system-ui, sans-serif', fontSize: 14, idPrefix: `d${id}-`, links: false, images: false })).then((r) => { const svg = safe(r.svg); if (!gone) set({ svg, title: KINDS[r.type] || 'Diagram' }); })
      .catch((e) => { if (!gone) set(e.name === 'PeleError' ? { line: e.line, wrong: true } : { away: true }); });
    return () => { gone = true; };
  }, [code, done]);
  if (!it.svg) return <div className="drawn"><Code code={code} />{(it.wrong || it.away) && <p className="muted small">{it.away ? 'The diagram could not be loaded. Open this chat again to retry.' : `This diagram has a mistake${it.line ? ` in line ${it.line}` : ''}, so you see its text.`}</p>}</div>;
  return <figure ref={fig} className="drawn">{raw ? <Code code={code} /> : <Draw svg={it.svg} className="diagram" role="img" aria-label={it.title} />}
    <div className="acts"><IconButton icon="expand" size="small" label="Enlarge" onClick={() => setLarge(true)} /><IconButton icon="copy" size="small" label="Copy the text of this diagram" onClick={() => copy(code)} /><IconButton icon="code" size="small" label={raw ? 'Show the diagram' : 'Show its text'} on={raw} onClick={() => setRaw(!raw)} /><More label="Save" placement="bottomLeft" items={[['download', 'Save as SVG', () => saveFile('diagram.svg', alone(it.svg, fig.current), 'image/svg+xml')], ['pictures', 'Save as PNG', () => attempt(() => png(it.svg, fig.current))]]}><IconButton icon="download" size="small" label="Save" /></More></div>{large && <Sheet title={it.title} onClose={() => setLarge(false)} width="min(1200px, calc(100vw - 24px))"><Stage svg={it.svg} title={it.title} /></Sheet>}</figure>;
}
