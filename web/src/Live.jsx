import { useState } from 'react';
import { attempt, loadMe, patch, useLoad, useStore } from './lib.js';
import { Icon, Loaded, Row, Sheet } from './ui.jsx';

// How a call goes: with the agent's own model between dictation and a voice, or with one model at OpenRouter that hears and speaks by itself.
const usd = (n) => `$${n < 1 ? n.toFixed(2) : +n.toFixed(2)}`;
const price = (p) => !p ? '' : p.minute ? `${usd(p.minute)} a minute` : `${usd(p.input)} in, ${usd(p.output)} out per million tokens`;
const WAYS = [['', 'Automatic', 'Agents on OpenRouter use the live model, all others their own'], ['local', 'The agent’s own model', 'Works with every provider'], ['openrouter', 'Live model for everyone', 'Answers faster, paid per use']];
export function Live() {
  const now = useStore((x) => x.me.status.live) || {}; const [open, setOpen] = useState(false); const name = WAYS.find(([k]) => k === (now.engine || ''))[1];
  return <><Row start={<Icon name="call" size={20} />} name="Live calls" text={`${name}${now.openrouter && now.engine !== 'local' ? ` · ${now.openrouter.split('/').pop()}` : ''}`} onClick={() => setOpen(true)} />{open && <Choose now={now} onClose={() => setOpen(false)} />}</>;
}
// One choice out of a few: the whole row is the button, a tick says which one it is.
const Pick = ({ label, options, value, onPick }) => <ul className="list ways" role="radiogroup" aria-label={label}>{options.map(([id, name, text, off]) => <li key={id} role="none"><label className={off ? 'off' : undefined}><input type="radio" className="sr" name={label} checked={id === value} disabled={off} onChange={() => onPick(id)} /><span className="tx"><span className="t">{name}</span>{text && <span className="d">{text}</span>}</span><Icon name="check" size={18} /></label></li>)}</ul>;
function Choose({ now, onClose }) {
  const hasKey = useStore((x) => x.me.status.hasKey); const [way, setWay] = useState(now.engine || ''); const save = (live) => attempt(async () => { await patch('settings', { live }); await loadMe(); }, 'Live calls changed');
  // OpenRouter for every agent counts from the moment there is a model for it.
  const pick = async (engine) => { const was = way; setWay(engine); if ((engine !== 'openrouter' || now.openrouter) && !await save({ engine })) setWay(was); };
  const ways = WAYS.map(([k, name, text]) => k === 'openrouter' && !hasKey ? [k, name, 'Needs an OpenRouter key', way !== k] : [k, name, text]);
  return <Sheet title="Live calls" onClose={onClose} width={480}><Pick label="Who answers" value={way} onPick={pick} options={ways} />
    {way !== 'local' && hasKey && <Models way={way} now={now.openrouter || ''} onPick={(id) => save({ engine: id ? way : '', openrouter: id })} />}
    <p className="muted small">Your voice leaves your server only for a live model, or when dictation or the voice runs in the cloud.</p></Sheet>;
}
function Models({ way, now, onPick }) {
  const list = useLoad('live/models');
  return <section className="stack tight"><h3>Live model</h3>{way && !now && <p className="muted small">Choose one to switch.</p>}<Loaded of={list} rows={3}>{(l) => <Pick label="Live model" value={way && !now ? null : now} onPick={onPick} options={[...(way ? [] : [['', 'None', 'Every agent uses its own model']]), ...l.map((m) => [m.id, m.name.replace(/^[^:]+: /, ''), price(m.price)])]} />}</Loaded></section>;
}
