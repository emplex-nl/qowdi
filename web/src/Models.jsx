import { useState } from 'react';
import { useLoad } from './lib.js';
import { Loaded, Sheet, Text } from './ui.jsx';

export const PARTNERS = { claude: 'Claude', codex: 'Codex' };
export const price = (m, kind = 'chat') => kind !== 'chat' ? '' : m.input + m.output === 0 ? 'Free' : `$${+m.input.toFixed(2)} in · $${+m.output.toFixed(2)} out`;
// Search and choose a model from OpenRouter
export function Pick({ kind = 'chat', title, now, onPick, onClose }) {
  const list = useLoad(`openrouter/models?kind=${kind}`); const [q, setQ] = useState('');
  return <Sheet title={title} onClose={onClose}><Text type="search" aria-label="Search models" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
    <Loaded of={list}>{(l) => { const hit = l.filter((m) => `${m.name} ${m.id}`.toLowerCase().includes(q.toLowerCase())); return hit.length ? <ul className="list flat models">{hit.slice(0, 120).map((m) => <li key={m.id}><button type="button" className="item" aria-current={m.id === now || undefined} onClick={() => onPick(m)}><span className="tx"><span className="t cut">{m.name}</span><span className="d cut">{m.id}</span></span><span className="muted small">{price(m, kind)}</span></button></li>)}</ul> : <p className="muted">No matches</p>; }}</Loaded>
    {kind === 'chat' && <p className="muted small">Price per million tokens</p>}</Sheet>;
}
