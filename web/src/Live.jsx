import { useState } from 'react';
import { attempt, loadMe, patch, useLoad, useStore } from './lib.js';
import { Choices, Icon, Loaded, Row, Sheet } from './ui.jsx';

// How a call goes: with the agent's own model between dictation and a voice, or with one model at OpenRouter that hears and speaks by itself.
const usd = (n) => `$${n < 1 ? n.toFixed(2) : +n.toFixed(2)}`;
const price = (p) => !p ? '' : p.minute ? `${usd(p.minute)} a minute` : `${usd(p.input)} / ${usd(p.output)}`;
const WAYS = [['', 'Automatic', 'Agents that run on OpenRouter use the live model below. All others use their own model.'], ['local', 'The agent’s own model', 'Dictation hears you, the agent thinks as in a chat, and its voice speaks. Works with every provider.'], ['openrouter', 'OpenRouter live', 'One model hears and speaks, for every agent. Faster, and paid per use.']];
export function Live() {
  const now = useStore((x) => x.me.status.live) || {}; const [open, setOpen] = useState(false); const name = WAYS.find(([k]) => k === (now.engine || ''))[1];
  return <><Row start={<Icon name="call" size={20} />} name="Live calls" text={`${name}${now.openrouter && now.engine !== 'local' ? ` · ${now.openrouter}` : ''}`} onClick={() => setOpen(true)} />{open && <Choose now={now} onClose={() => setOpen(false)} />}</>;
}
function Choose({ now, onClose }) {
  const hasKey = useStore((x) => x.me.status.hasKey); const [way, setWay] = useState(now.engine || ''); const save = (live) => attempt(async () => { await patch('settings', { live }); await loadMe(); }, 'Live calls changed');
  // OpenRouter for every agent counts from the moment there is a model for it.
  const pick = async (engine) => { const was = way; setWay(engine); if ((engine !== 'openrouter' || now.openrouter) && !await save({ engine })) setWay(was); };
  return <Sheet title="Live calls" onClose={onClose}><Choices label="Live calls" value={way} onChange={pick} options={WAYS} />
    {way !== 'local' && (hasKey ? <Models way={way} now={now.openrouter || ''} onPick={(id) => save({ engine: id ? way : '', openrouter: id })} /> : <p className="muted">{way ? 'Add an OpenRouter key first.' : 'Without an OpenRouter key, every agent uses its own model.'}</p>)}
    <p className="muted small">Your voice leaves your server only for a live model, or for dictation or a voice that runs in the cloud.</p></Sheet>;
}
function Models({ way, now, onPick }) {
  const list = useLoad('live/models');
  const Item = ({ id, name, about, end }) => <li><button type="button" className="item" aria-current={id === now || undefined} onClick={() => onPick(id)}><span className="tx"><span className="t cut">{name}</span><span className="d cut">{about}</span></span><span className="muted small">{end}</span></button></li>;
  return <section><h3>Live model</h3><Loaded of={list}>{(l) => <><ul className="list flat">{!way && <Item id="" name="None" about="Every agent uses its own model" />}{l.map((m) => <Item key={m.id} id={m.id} name={m.name} about={m.id} end={price(m.price)} />)}</ul>{way && !now && <p className="muted small">Choose one to switch to OpenRouter live.</p>}{l.some((m) => m.price?.input) && <p className="muted small">Two prices: sound in and out, per million tokens.</p>}</>}</Loaded></section>;
}
