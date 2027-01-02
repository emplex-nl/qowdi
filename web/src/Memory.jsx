// What an agent remembers: to read, search, add, change and delete. In the settings it is a page of its own, and with an agent one part of a page.
import { useState } from 'react';
import { ago, attempt, del, patch, post, tell, useLoad, useStore } from './lib.js';
import { Area, Btn, Choose, Field, Form, Icon, More, Sheet, Sure, Text, Tick, Trouble } from './ui.jsx';
import './memory.css';

const KINDS = [['about', 'About you'], ['preference', 'Preferences'], ['howto', 'How you like things done'], ['event', 'Dates and events'], ['fact', 'Other facts']];
const plainly = (s) => s.toLowerCase().replaceAll('ł', 'l').normalize('NFD').replace(/\p{M}/gu, ''); const date = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const Waiting = () => <div className="mem-wait" role="status" aria-label="Loading"><i className="head" /><ul className="list" aria-hidden="true">{[46, 31, 54].map((w) => <li key={w} className="row"><span className="grow"><i style={{ width: `${w}%` }} /><i style={{ width: '24%' }} /></span></li>)}</ul></div>;

function Change({ agentId, of, onClose, after }) {
  const [kind, setKind] = useState(of.kind);
  return <Sheet title={of.id ? 'Edit memory' : 'New memory'} onClose={onClose}><Form className="stack mem-form" onSend={async (f) => { const r = of.id ? await patch(`memories/${of.id}`, { text: f.text, kind, ...(of.until && { until: f.until || '' }) }) : await post(`agents/${agentId}/memories`, { text: f.text }); await after(); onClose(); if (r.known) tell('This was known already'); }}>{(busy) => <>
    <Field label="What to remember"><Area name="text" rows={2} required maxLength={500} autoFocus defaultValue={of.text} placeholder="I am allergic to peanuts" /></Field>
    {of.id && <Field group label="Kind"><Choose label="Kind" value={kind} onChange={setKind} options={KINDS} /></Field>}{of.until && <Field label="True until" name="until" type="date" defaultValue={new Date(of.until).toLocaleDateString('sv')} />}
    <div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn main loading={busy}>{of.id ? 'Save' : 'Add'}</Btn></div></>}</Form></Sheet>;
}
function Fact({ m, reload, edit, remove }) {
  const pin = () => attempt(async () => { await patch(`memories/${m.id}`, { pinned: !m.pinned }); await reload(); }); const back = () => attempt(async () => { await patch(`memories/${m.id}`, { undo: true }); await reload(); }, 'The earlier one is back');
  return <li className="row mem"><span className="grow"><span className="mem-text">{m.text}</span><span className="muted small">{m.from ? <>Learned from <a className="mem-from" href={`/chat/${m.from.id}`}>{m.from.title || 'a chat'}</a>, {ago(m.created)}</> : ago(m.created)}{m.until && ` · ${m.over ? 'Was true until' : 'Until'} ${date(m.until)}`}</span>{m.before[0] && <span className="muted small">Before: {m.before[0].text}</span>}</span>
    <More label={`More for: ${m.text}`} items={[[m.pinned ? 'unpin' : 'pin', m.pinned ? 'Unpin' : 'Pin', pin], ['edit', 'Edit', edit], m.before[0] && ['history', 'Use the earlier one', back], '-', ['trash', 'Delete', remove, true]]} /></li>;
}
// Its children stand above the list, also when there is nothing in it yet.
export function Memories({ id, titled, children }) {
  const list = useLoad(`agents/${id}/memories`, ['memories', 'threads']); const [q, setQ] = useState(''); const [room, setRoom] = useState(100); const [edit, setEdit] = useState(null); const [gone, setGone] = useState(null); const l = list.data;
  const H = titled ? 'h3' : 'h2'; const add = <Btn type="button" main={!titled && l?.length === 0} onClick={() => setEdit({})}>Add a memory</Btn>; const words = plainly(q).split(/\s+/).filter(Boolean); const found = (l || []).filter((m) => { const t = plainly(`${m.text} ${m.subject} ${m.from?.title || ''}`); return words.every((w) => t.includes(w)); }); const shown = found.slice(0, room);
  const groups = [['Pinned', shown.filter((m) => m.pinned && !m.over)], ...KINDS.map(([k, name]) => [name, shown.filter((m) => m.kind === k && !m.pinned && !m.over)]), ['No longer true', shown.filter((m) => m.over)]].filter(([, x]) => x.length);
  const sheets = <>{edit && <Change agentId={id} of={edit} after={list.reload} onClose={() => setEdit(null)} />}{gone && <Sure title="Delete this memory?" text={gone.text} yes="Delete" onClose={() => setGone(null)} onYes={async () => { await del(`memories/${gone.id}`); await list.reload(); }} />}</>;
  if (!titled && l && !l.length) return <div className="mem-none">{children}<div className="empty-page"><span className="empty-icon"><Icon name="think" size={24} /></span><p className="empty-title">Nothing remembered yet</p><div className="empty-act">{add}</div></div>{sheets}</div>;
  return <>{children}<section className="mem-all">{(titled || !list.error || l) && <div className="row mem-top">{titled ? <h2 className="grow">Memory</h2> : <Text type="search" aria-label="Search memories" placeholder="Search" disabled={!l} value={q} onChange={(e) => setQ(e.target.value)} />}{add}</div>}
    {titled && l?.length > 8 && <Text type="search" aria-label="Search memories" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />}
    {!l && (list.error ? <Trouble error={list.error} retry={list.reload} /> : <Waiting />)}{titled && l && !l.length && <p className="muted">Nothing remembered yet.</p>}
    {q && !found.length && <p className="muted" role="status">No memory matches.</p>}
    {groups.map(([name, x]) => <section key={name}><H>{name}</H><ul className="list">{x.map((m) => <Fact key={m.id} m={m} reload={list.reload} edit={() => setEdit(m)} remove={() => setGone(m)} />)}</ul></section>)}
    {found.length > room && <div><Btn type="button" onClick={() => setRoom(room + 200)}>Show more</Btn></div>}</section>{sheets}</>;
}
export function Memory() {
  const me = useStore((s) => s.me); const how = useLoad('memory', ['memories', 'status']); const [want, setWant] = useState(null); const d = how.data;
  const text = !d ? 'Picks out what is worth keeping when a chat is quiet.' : d.cloud ? 'Picks out what is worth keeping when a chat is quiet. Each time is one small extra request to your cloud service.' : `Picks out what is worth keeping when a chat is quiet.${d.partly ? ' Only for agents that run on your server.' : ''}`;
  return <Memories id={me.plain.id}><section className="mem-how"><Tick title="Learn from chats" text={text} checked={want ?? !!d?.learn} onChange={(learn) => { setWant(learn); attempt(async () => { await patch('memory', { learn }); await how.reload(); }).finally(() => setWant(null)); }} /><p className="muted small">This is the memory for your own chats. Every agent has one too, in its settings.</p></section></Memories>;
}
