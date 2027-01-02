// Putting models on the server, from the first start and from Settings
import { useEffect, useState } from 'react';
import { attempt, del, get, loadMe, post } from './lib.js';
import { Btn, Check, Do, Icon } from './ui.jsx';

const gb = (n) => n < 1 ? `${Math.round(n * 1000)} MB` : `${+n.toFixed(1)} GB`;
// What can be installed and how far it is. Asks again while something is going on.
export function useInstall() {
  const [d, set] = useState(null); const on = d?.work?.on;
  const load = () => get('parts').then(set).catch(() => setTimeout(load, 2000));
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!on) return; const t = setInterval(load, 1000); return () => { clearInterval(t); loadMe().catch(() => {}); }; }, [on]);
  return [d, async (parts) => set(await post('parts', { parts })), async () => set(await del('parts'))];
}
const State = ({ p, work }) => { const mine = work?.at === p.id && !p.ready; const waits = work?.on && work.left.includes(p.id);
  return p.ready ? <span className="muted small row tight"><Icon name="check" size={15} />Ready</span> : mine && work.on ? <span className="muted small num">{p.id === 'browser' || work.progress >= 1 ? 'Finishing' : `${Math.floor(work.progress * 100)}%`}</span> : <span className="muted small num">{waits ? 'Next' : gb(p.gb)}</span>; };
export const Parts = ({ d, pick, onPick }) => <ul className="list parts">{d.parts.map((p) => { const mine = d.work?.on && d.work.at === p.id && !p.ready; const tx = <span className="grow">{p.title}<br /><span className="muted small">{p.name}</span></span>;
  return <li key={p.id}><div className="row">{pick && !p.ready ? <Check className="grow" checked={pick.includes(p.id)} onChange={(on) => onPick(on ? [...pick, p.id] : pick.filter((x) => x !== p.id))}>{tx}</Check> : tx}<State p={p} work={d.work} /></div>
    {mine && <progress aria-label={`${p.title}, ${p.name}`} {...(p.id !== 'browser' && d.work.progress < 1 && { value: d.work.progress })} />}</li>; })}</ul>;
export const sizeOf = (d, pick) => d.parts.filter((p) => pick.includes(p.id) && !p.ready).reduce((n, p) => n + p.gb, 0);

// The same list in Settings, only there when something is missing
// When there is a local model already, the others are under Local models, and only what is not a model is left for here.
export function Missing({ rest }) {
  const [all, start, stop] = useInstall(); const [pick, setPick] = useState(null); const d = all && rest && !all.work?.on ? { ...all, parts: all.parts.filter((p) => p.id === 'browser') } : all; if (!d || ((!d.work || (rest && !d.work.on)) && d.parts.every((p) => p.ready))) return null;
  const on = d.work?.on; const mine = pick || d.parts.filter((p) => !p.ready).map((p) => p.id);
  return <section><h2>{on ? 'Installing' : 'Not installed yet'}</h2>{!d.local && <p className="muted">{d.memoryGB < 12 ? `Local models need at least 12 GB of memory. This server has ${d.memoryGB} GB.` : 'There are no ready-made local models for this computer.'}</p>}<Parts d={on ? d : { ...d, parts: d.parts.filter((p) => !p.ready) }} pick={on ? null : mine} onPick={setPick} />{d.work?.error && <p className="bad" role="alert">{d.work.error}</p>}
    <div>{on ? <Do act={stop}>Stop</Do> : <Btn type="button" disabled={!mine.length} onClick={() => attempt(() => start(mine))}>Install {!!sizeOf(d, mine) && gb(sizeOf(d, mine))}</Btn>}</div></section>;
}
