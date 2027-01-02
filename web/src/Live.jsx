import { useState } from 'react';
import { attempt, loadMe, patch, useLoad, useStore } from './lib.js';
import { Btn, Loaded, Sheet } from './ui.jsx';

// Live calls: one model that hears and speaks by itself, instead of speech recognition, a chat model and a voice. Nothing chosen is the usual way.
const usd = (n) => `$${n < 1 ? n.toFixed(2) : +n.toFixed(2)}`;
const price = (p) => !p ? '' : p.minute ? `${usd(p.minute)} a minute` : `${usd(p.input)} / ${usd(p.output)}`;
export function Live() {
  const now = useStore((x) => x.me.status.live?.openrouter) || ''; const hasKey = useStore((x) => x.me.status.hasKey); const [open, setOpen] = useState(false);
  const away = useStore(({ me: { status: s } }) => ((s.advanced && s.uses?.agent?.engine) || s.engine) !== 'openrouter'); // a chat that runs on your own server never sends your voice out
  return <li className="row"><span className="grow" style={{ minWidth: 0 }}>Live calls<br /><span className="muted small cut" style={{ display: 'block' }}>{now || 'None'}</span>{away && <span className="muted small">For agents that run on OpenRouter</span>}</span><Btn type="button" aria-label="Change model for live calls" disabled={!hasKey} onClick={() => setOpen(true)}>Change</Btn>{open && <Choose now={now} onClose={() => setOpen(false)} />}</li>;
}
function Choose({ now, onClose }) {
  const list = useLoad('live/models'); const pick = (id) => attempt(async () => { await patch('settings', { live: { openrouter: id } }); await loadMe(); onClose(); }, id ? 'Model changed' : 'Live calls are off');
  const Item = ({ id, name, about, end }) => <li><button type="button" className="item" aria-current={id === now || undefined} onClick={() => pick(id)}><span className="tx"><span className="t cut">{name}</span><span className="d cut">{about}</span></span><span className="muted small">{end}</span></button></li>;
  return <Sheet title="Live calls" onClose={onClose}><p className="muted">A live model hears and speaks by itself, so answers come faster. Your voice then goes to OpenRouter and the maker of the model.</p>
    <ul className="list flat"><Item id="" name="None" about="Listen, think and speak with your other models" /></ul>
    <Loaded of={list}>{(l) => <><ul className="list flat">{l.map((m) => <Item key={m.id} id={m.id} name={m.name} about={m.id} end={price(m.price)} />)}</ul>{l.some((m) => m.price?.input) && <p className="muted small">Two prices: sound in and out, per million tokens</p>}</>}</Loaded></Sheet>;
}
