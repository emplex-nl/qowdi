import { AgentAvatarPicker, Segmented } from '@lobehub/ui';
import { useId, useState } from 'react';
import { BOT_EYES, BOT_SHAPES, DEPTH, HEX, ITEMS } from '../../../server/looks.js';
import { BOT_COLORS, Face, ITEM_COLORS, randomLook } from '../Face.jsx';
import { post, useStore } from '../lib.js';
import { Area, Btn, Field, Form, Icon, IconButton, Text } from '../ui.jsx';
import './maker.css';

const titled = (id) => id[0].toUpperCase() + id.slice(1).replaceAll('-', ' ');
const EYE_COLORS = [['#1a1a1a', 'Dark'], ['#ffffff', 'White'], ['#1f7cf2', 'Blue'], ['#1fbf68', 'Green'], ['#f2384b', 'Red']];
// A row of faces to pick from, each drawn with what you chose so far
const Faces = ({ label, list, value, onPick, lookOf }) => { const name = useId(); return <div className="field"><span id={name}>{label}</span><div className="faces" role="radiogroup" aria-labelledby={name}>{list.map(([id, title]) => <label key={id} title={title}><input type="radio" className="sr" name={name} checked={value === id} onChange={() => onPick(id)} /><Face look={lookOf(id)} size={36} still /><span className="sr">{title}</span></label>)}</div></div>; };
const Colors = ({ label, list, value, onPick }) => { const name = useId(); const own = !!value && !list.some(([c]) => c === value); return <div className="field"><span id={name}>{label}</span><div className="tints" role="radiogroup" aria-labelledby={name}>{list.map(([c, title]) => <label key={c} title={title}><input type="radio" className="sr" name={name} checked={value === c} onChange={() => onPick(c)} /><i style={{ background: c }} /><span className="sr">{title}</span></label>)}
  <label title="Your own color" className={own ? 'own on' : 'own'}><input type="color" aria-label={`${label}: your own`} value={HEX.test(value) ? value : '#808080'} onChange={(e) => onPick(e.target.value.toLowerCase())} /><i style={own ? { background: value } : undefined}>{!own && <Icon name="plus" size={14} />}</i></label></div></div>; };

function Bot({ look, set, mine }) {
  const put = (k) => (v) => set({ ...look, [k]: v });
  return <><Faces label="Shape" list={BOT_SHAPES.map((x) => [x, titled(x)])} value={mine && look.shape} onPick={put('shape')} lookOf={(shape) => ({ ...look, shape })} />
    <Faces label="Eyes" list={BOT_EYES.map((x) => [x, titled(x)])} value={mine && look.eyes} onPick={put('eyes')} lookOf={(eyes) => ({ ...look, eyes })} />
    <Colors label="Color" list={BOT_COLORS} value={mine && look.color} onPick={put('color')} /></>;
}
function Item({ look, set, mine }) {
  const [own, setOwn] = useState(look.own); const put = (k) => (v) => set({ ...look, [k]: v }); const use = (d) => { setOwn(d); set({ ...look, shape: 'own', own: d }); };
  const paste = async ({ code }, f) => { let d; try { d = JSON.parse(code.trim()); } catch { throw new Error('This is not avatar code. Copy all of it, from the first { to the last }.'); } const { validateAvatar } = await import('open-bot-avatar'); const r = validateAvatar(d); if (!r.ok) throw new Error(`This avatar cannot be drawn: ${r.errors[0]}.`); use(r.value); f.reset(); f.closest('details').open = false; };
  return <><Faces label="Character" list={[...(own ? [['own', own.name || 'Your own']] : []), ...ITEMS.map((x) => [x, titled(x)])]} value={mine && look.shape} onPick={(shape) => set({ ...look, shape, own: shape === 'own' ? own : undefined })} lookOf={(shape) => ({ ...look, finish: 'flat', shape, own })} />
    <div className="draw"><Form className="field" onSend={async ({ about }) => use((await post('faces/draw', { about })).avatar)}>{(busy) => <><label htmlFor="draw-about">Make your own</label><span className="row"><Text id="draw-about" name="about" required maxLength={300} placeholder="A round teapot with a short spout" autoComplete="off" /><Btn loading={busy} disabled={busy}>{busy ? 'Drawing…' : 'Draw'}</Btn></span><small className="muted" role="status">{busy ? 'Your chat model is drawing it. This can take a minute.' : 'Your chat model draws it.'}</small></>}</Form>
      <details><summary className="muted small">Use avatar code</summary><Form onSend={paste}><Field label="Avatar code" hint="From the Open Bot Avatar website. It starts with {"><Area name="code" rows={3} required spellCheck={false} /></Field><div className="ends"><Btn>Use it</Btn></div></Form></details></div>
    <Colors label="Color" list={ITEM_COLORS} value={mine && look.color} onPick={put('color')} /><Colors label="Eye color" list={EYE_COLORS} value={mine && look.eyes} onPick={put('eyes')} />
    <div className="finer"><Field group label="Finish"><Segmented aria-label="Finish" value={look.finish} onChange={put('finish')} options={[['flat', 'Flat'], ['fluffy', 'Fluffy'], ['glass', 'Glass']].map(([value, label]) => ({ value, label }))} /></Field>
      <Field group label="Mood"><Segmented aria-label="Mood" value={look.mood} onChange={put('mood')} options={[['neutral', 'Calm'], ['happy', 'Happy']].map(([value, label]) => ({ value, label }))} /></Field>
      <Field label="Depth"><input type="range" min="0" max={DEPTH} value={look.depth} onChange={(e) => put('depth')(Number(e.target.value))} /></Field></div></>;
}
const MAKERS = { openbot: Bot, advanced: Item }; const NAMES = { lobe: 'Lobe', openbot: 'OpenBot', advanced: 'Advanced' };

/** Makes an avatar in the style chosen in Settings. One that was made in another style stays as it is until something is picked here. */
export function Maker({ look, set, name }) {
  const style = useStore((s) => s.me.user.faces) || 'lobe'; const [first] = useState(() => randomLook(style)); const mine = (look.kind || 'lobe') === style && !look.portrait; const Own = MAKERS[style];
  // Only what belongs to this style goes along, and what was written about the agent
  const put = (v) => set({ about: look.about, portrait: '', ...v });
  return <div className="maker"><div className="stage"><span className="figure"><Face look={look} size={128} name={name || 'Your character'} /><IconButton icon="reload" label="Another look" onClick={() => put(randomLook(style))} /></span></div>
    {!mine && <p className="muted small kept">{look.portrait ? 'This agent has a picture.' : `This avatar was made in ${NAMES[look.kind || 'lobe']}.`} It stays until you pick something here.</p>}
    {Own ? <Own look={mine ? look : first} set={put} mine={mine} /> : <AgentAvatarPicker preview={false} value={mine ? { shape: look.shape, color: look.color } : {}} onChange={(v) => put({ shape: mine ? look.shape : first.shape, color: mine ? look.color : first.color, ...v })} />}</div>;
}
