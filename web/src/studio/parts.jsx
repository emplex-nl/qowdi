import { ActionIcon } from '@lobehub/ui';
import { Check, ChevronDown, Lock } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CLOUDS, Logo, nameOf } from '../providers.jsx';
import { Area, Btn, Choose, Field, IconButton, Sheet, Text } from '../ui.jsx';
import { cash, costOf, priceOf } from './shared.js';

export const Tap = ({ icon, label, on, ...p }) => <ActionIcon icon={icon} title={label} aria-label={label} active={on} {...(on !== undefined && { 'aria-pressed': !!on })} {...p} />;
// Everything behind it can not be reached, and closing gives the focus back.
export function useAlone(ref, on = true) {
  useEffect(() => { if (!on) return; const was = document.activeElement; const e = ref.current; const others = [...e.parentElement.children].filter((x) => x !== e && !x.inert); for (const x of others) x.inert = true; if (!e.contains(document.activeElement)) e.focus({ preventScroll: true }); return () => { for (const x of others) x.inert = false; if (was?.isConnected && !was.matches('input, textarea')) was.focus({ preventScroll: true }); }; }, [on]);
}
export const inApp = (x) => createPortal(x, document.querySelector('.app'));
// The details: next to the gallery where there is room, from below on a phone
export const Tray = ({ title, inline, onClose, children }) => inline ? <aside className="st-aside" aria-label={title}><header><h2 className="grow">{title}</h2><IconButton icon="close" label="Close" onClick={onClose} /></header><div className="st-scroll">{children}</div></aside> : inApp(<Below title={title} onClose={onClose}>{children}</Below>);
function Below({ title, onClose, children }) {
  const box = useRef(); useAlone(box); return <div ref={box} className="st-below" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}><div className="st-veil" onClick={onClose} /><div className="st-sheet"><header><h2 className="grow">{title}</h2><IconButton icon="close" label="Close" onClick={onClose} /></header><div className="st-scroll">{children}</div></div></div>;
}

const parts = (s) => { const m = /^([\d.]+):([\d.]+)$/.exec(s || ''); return m && [Number(m[1]), Number(m[2])]; };
export const ratioOf = (s) => { const p = parts(s); return p ? p[0] / p[1] : 1; };
export const Glyph = ({ of }) => { const r = ratioOf(of); const w = r >= 1 ? 14 : 14 * r; const h = r >= 1 ? 14 / r : 14; return <svg className="st-glyph" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x={9 - w / 2} y={9 - h / 2} width={Math.max(3, w)} height={Math.max(3, h)} rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={parts(of) ? undefined : '2.5 2'} /></svg>; };
export const shapeName = (s) => s === 'auto' ? 'Automatic' : s;
// One of a few. Real radio buttons, so arrows and screen readers work by themselves.
export function Pills({ label, value, onChange, options, hide }) { const name = useId(); return <fieldset className="st-pills"><legend className={hide ? 'sr' : undefined}>{label}</legend><div>{options.map(([v, text, glyph, more]) => <label key={String(v)}><input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />{glyph && <Glyph of={glyph} />}<span>{text}{more && <small>{more}</small>}</span></label>)}</div></fieldset>; }
export const Slide = ({ label, value, min, max, step = 1, show = value, onChange, onDone, usual, ...p }) => <label className="st-range"><span>{label}</span><output>{show}</output><input type="range" aria-label={label} {...{ min, max, step, value }} {...p} onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={usual === undefined ? undefined : () => onChange(usual)} style={(() => { const at = (v) => (v - min) / (max - min) * 100; const zero = min < 0 ? at(0) : 0; return { '--from': `${Math.min(zero, at(value))}%`, '--at': `${Math.max(zero, at(value))}%` }; })()} /></label>;

// Which model, with its logo and what it costs
export function ModelButton({ choice, data, op, sources = 0, count, className = '' }) {
  const [open, set] = useState(false); const { now } = choice; if (!now) return null; const cost = costOf(choice, sources, count);
  return <><button type="button" className={`st-model ${className}`} onClick={() => set(true)} aria-haspopup="dialog" aria-label={`Model: ${now.name} on ${nameOf(now.engine)}${cost ? `, ${cost}` : ''}. Change`}><Logo of={now.engine} size={16} /><span className="cut">{now.name}</span>{cost && <small>{cost}</small>}<ChevronDown size={14} aria-hidden="true" /></button>{open && <Picker {...{ choice, data, op }} onClose={() => set(false)} />}</>;
}
export function Picker({ choice, data, op, onClose }) {
  const [q, setQ] = useState(''); const words = q.toLowerCase().split(/\s+/).filter(Boolean); const fits = (m, e) => words.every((w) => `${m.name} ${m.id} ${nameOf(e)}`.toLowerCase().includes(w)); const count = data.engines.reduce((n, e) => n + e.models.filter((m) => m[op]).length, 0);
  const groups = data.engines.map((e) => ({ ...e, models: e.models.filter((m) => m[op] && fits(m, e.engine)) })); const any = groups.some((g) => g.models.length);
  return <Sheet title={op === 'edit' ? 'Model for changes' : 'Model for pictures'} onClose={onClose} width={520}>{count > 8 && <Text type="search" aria-label="Search models" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />}
    <div className="st-models">{groups.map((g) => (g.models.length || (!q && (!g.ready || g.error))) ? <section key={g.engine}><h3><Logo of={g.engine} size={16} />{nameOf(g.engine)}</h3><ul className="plain">{g.models.map((m) => { const on = choice.now?.engine === g.engine && choice.now.id === m.id; const p = priceOf(m[op]); return <li key={m.id}><button type="button" className="item" aria-current={on || undefined} onClick={() => { choice.choose({ engine: g.engine, id: m.id }); onClose(); }}><span className="tx"><span className="t cut">{m.name}</span>{m.private && <span className="d"><Lock size={11} aria-hidden="true" /> Private</span>}</span><span className="muted small">{m[op].free ? 'Free' : m[op].plan || (p === null ? '' : cash(p))}</span>{on && <Check size={16} aria-label="Chosen" />}</button></li>; })}</ul>
      {g.why ? <p className="muted small st-lack">{g.why}</p> : !g.ready ? <p className="muted small st-lack">{CLOUDS[g.engine] ? 'No key yet.' : 'No picture model on this computer yet.'} <a href="/settings/models">{CLOUDS[g.engine] ? 'Add a key' : 'Install one'}</a></p> : g.error && <p className="muted small st-lack">{g.error}</p>}</section> : null)}{!any && !!q && <p className="muted mid">No model found</p>}</div></Sheet>;
}

const word = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
// Only what the chosen model can really do
export function Details({ choice, data, count = true, plain }) {
  const { now, set, change, reset } = choice; const { can } = now; const own = can.canvas && set.width && set.height; const shape = own ? 'own' : set.shape || can.shape; const size = (k) => (e) => { const v = Number(e.target.value); if (v) change({ [k]: Math.round(Math.min(can.canvas.max, Math.max(can.canvas.min, v)) / can.canvas.step) * can.canvas.step }); };
  return <div className="st-details">
    {can.shapes?.length > 1 && <Pills label="Shape" value={shape} onChange={(v) => v === 'own' ? change({ width: 1024, height: 1024 }) : change({ shape: v, width: undefined, height: undefined })} options={[...can.shapes.map((s) => [s, shapeName(s), s]), ...(can.canvas ? [['own', 'Own size', 'own']] : [])]} />}
    {own && <div className="st-two"><Field label="Width"><Text key={set.width} type="number" inputMode="numeric" defaultValue={set.width} min={can.canvas.min} max={can.canvas.max} step={can.canvas.step} onBlur={size('width')} /></Field><Field label="Height"><Text key={set.height} type="number" inputMode="numeric" defaultValue={set.height} min={can.canvas.min} max={can.canvas.max} step={can.canvas.step} onBlur={size('height')} /></Field></div>}
    {can.sizes?.length > 1 && <Pills label="Size" value={set.size || can.size} onChange={(v) => change({ size: v })} options={can.sizes.map((s) => { const p = can.price?.sizes?.[s]; return [s, s, null, p === undefined ? '' : cash(p)]; })} />}
    {can.qualities?.length > 1 && <Pills label="Quality" value={set.quality || can.quality} onChange={(v) => change({ quality: v })} options={can.qualities.map((s) => [s, word(s)])} />}
    {count && <Pills label="How many" value={choice.count} onChange={choice.many} options={[1, 2, 3, 4].map((n) => [n, String(n)])} />}
    {can.styles && !!data.styles?.length && <Field group label="Style"><Choose label="Style" showSearch value={set.style || 'none'} onChange={(v) => change({ style: v === 'none' ? '' : v })} options={[['none', 'None'], ...data.styles.map((s) => [s, s])]} /></Field>}
    {can.negative && <Field label="Leave out"><Area rows={1} maxLength={1500} value={set.negative || ''} placeholder="Such as text or people" onChange={(e) => change({ negative: e.target.value })} /></Field>}
    {can.steps && can.steps.max > can.steps.min && <Slide label="Steps" min={can.steps.min} max={can.steps.max} value={set.steps ?? can.steps.usual} usual={can.steps.usual} onChange={(steps) => change({ steps })} />}
    {can.guidance && <Slide label="Follow the words" min={can.guidance.min} max={can.guidance.max} step={.5} value={set.guidance ?? can.guidance.usual ?? 7} show={set.guidance ?? can.guidance.usual ?? 'Usual'} onChange={(guidance) => change({ guidance })} />}
    {can.seed && <Field label="Seed" hint="The same number gives the same picture again"><Text inputMode="numeric" placeholder="Random" value={set.seed ?? ''} onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 9); change({ seed: v === '' ? undefined : Number(v) }); }} /></Field>}
    {can.glass && <label className="st-tick"><input type="checkbox" checked={!!set.glass} onChange={(e) => change({ glass: e.target.checked })} />See-through background</label>}
    {!plain && !!Object.keys(set).length && <div><Btn type="button" variant="text" onClick={reset}>Back to usual</Btn></div>}
  </div>;
}
export const Spin = ({ at }) => <svg className={`st-spin ${at ? '' : 'on'}`} width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" pathLength="100" /><circle cx="14" cy="14" r="11" pathLength="100" strokeDasharray={`${at ? Math.max(3, at * 100) : 25} 100`} /></svg>;
