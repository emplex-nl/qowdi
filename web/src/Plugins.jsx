import { CalendarDays, Columns3, Gauge, Sprout, Workflow } from 'lucide-react';
import { attempt, loadMe, patch, useLoad, useStore } from './lib.js';
import { Btn, Do, Loaded } from './ui.jsx';

// What the plugins are is known on the server. Here is what they look like, and where they open.
const LOOK = { mermaid: [Workflow], garden: [Sprout, '/garden'], context: [Gauge], board: [Columns3, '/board'], calendar: [CalendarDays, '/calendar'] };
export const usePlugin = (id) => useStore((s) => !!s.me?.status.plugins?.includes(id));
export function Plugins() {
  const of = useLoad('plugins', ['status']); const turn = (p, on) => patch(`plugins/${p.id}`, { on }).then(loadMe).then(of.reload);
  const row = (p) => { const [I, to] = LOOK[p.id] || []; return <li key={p.id} className="row plug">{I && <I size={20} aria-hidden="true" style={{ flex: 'none' }} />}<span className="grow">{p.name}<br /><span className="muted small">{p.about}</span></span><span className="row">{p.on && to && <Btn type="button" href={to}>Open</Btn>}{p.on ? <Btn type="button" onClick={() => attempt(() => turn(p, false))}>Remove</Btn> : <Do act={() => turn(p, true)}>Add</Do>}</span></li>; };
  return <Loaded of={of}>{(l) => [['Added', l.filter((p) => p.on)], ['Available', l.filter((p) => !p.on)]].map(([n, x]) => !!x.length && <section key={n}><h2>{n}</h2><ul className="list">{x.map(row)}</ul></section>)}</Loaded>;
}
