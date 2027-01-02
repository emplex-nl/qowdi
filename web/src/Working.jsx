import { lazy, Suspense, useContext, useEffect, useState } from 'react';
import { Me } from './Avatar.jsx';
import { agentOf, ago, del, file, go, post, useHear, useLoad, useStore } from './lib.js';
import { Area, Btn, Do, Form, Icon, Loaded, More, Sheet, Sure } from './ui.jsx';
import { Face } from './Face.jsx';
import { Acts } from './Messages.jsx';
import './work.css';
const Seen = lazy(() => import('./pages/Changes.jsx').then((m) => ({ default: m.Seen })));

// Long tasks and agents that help each other: the small parts that the chat, the page Tasks, the board and an agent's own page share.
export const BUSY = ['queued', 'working', 'waiting', 'teammate'];
const STATE = { queued: 'Waits for its turn', working: 'Working', waiting: 'Needs your okay', teammate: 'Waits for a teammate', blocked: 'Blocked', done: 'Done', failed: 'Did not work out', stopped: 'Stopped', refused: 'Turned down', handed: 'Handed to a teammate', open: 'Working', passed: 'Handed over', info: 'Told' };
const took = (ms) => ms < 60_000 ? 'under a minute' : ms < 3600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3600_000)} h ${Math.round(ms % 3600_000 / 60_000)} min`;
export const faceOf = (me, id) => agentOf(me, id) || { name: 'A deleted agent', look: {} };
// How a task is going, in a few words. The step it is at says more than the word working.
export const going = (t) => [t.status === 'working' && t.doing ? t.doing : STATE[t.status] || t.status, BUSY.includes(t.status) && t.parts ? `${t.part} of ${t.parts} steps` : '', t.status === 'queued' ? '' : BUSY.includes(t.status) ? t.started && `started ${ago(t.started)}` : [ago(t.finished || t.updated), t.status === 'done' && t.spent > 1000 && `took ${took(t.spent)}`].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
const faceState = (s) => s === 'working' || s === 'open' ? 'working' : 'idle';
const useMinute = () => { const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []); };

function Write({ title, label, path, onClose }) {
  return <Sheet title={title} onClose={onClose}><Form onSend={async ({ text }) => { await post(path, { content: text.trim(), text: text.trim() }); onClose(); }}>{(busy) => <><Area name="text" rows={3} required autoFocus maxLength={8000} aria-label={label} placeholder={label} /><div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn main disabled={busy}>{busy ? 'Sending…' : 'Send'}</Btn></div></>}</Form></Sheet>;
}
// One task in a list. `plain` leaves the face out where every row has the same one.
export function TaskRow({ t, plain, reload }) {
  const me = useStore((s) => s.me); const a = faceOf(me, t.agentId); const [say, setSay] = useState(false); const [gone, setGone] = useState(false); const busy = BUSY.includes(t.status); const again = !busy && !['done', 'handed'].includes(t.status); const act = (f) => async () => { await f(); reload?.(); };
  return <li className={`row task ${plain ? 'bare' : ''}`}>{!plain && <Face look={a.look} state={faceState(t.status)} />}<a className="grow tx plainlink" href={`/chat/${t.threadId}`}><span className="t cut">{t.title}</span><span className={`d cut ${t.status === 'working' ? 'shine' : ''}`}>{going(t)}</span>{!busy && t.status !== 'done' && t.note && <span className={t.status === 'blocked' ? 'd' : 'd lines'}>{t.note}</span>}</a>
    {busy ? <Do act={act(() => post(`goals/${t.id}/stop`))}>Stop</Do> : t.status === 'blocked' ? <Btn href={`/chat/${t.threadId}`}>Answer</Btn> : again && <Do act={act(() => post(`goals/${t.id}/again`))}>Try again</Do>}
    <More label={`More about ${t.title}`} items={[['open', 'Open', () => go(`/chat/${t.threadId}`)], t.status !== 'handed' && ['chat', 'Send a message', () => setSay(true)], t.home && ['back', 'Go to the chat it came from', () => go(`/chat/${t.home}`)], !busy && '-', !busy && ['trash', 'Remove', () => setGone(true), true]]} />
    {say && <Write title={t.title} label={`Message ${a.name} about this`} path={`threads/${t.threadId}/messages`} onClose={() => setSay(false)} />}
    {gone && <Sure title={`Remove “${t.title}”?`} text="What was said in this task goes too. Files it made stay." yes="Remove" onClose={() => setGone(false)} onYes={act(() => del(`goals/${t.id}`))} />}</li>;
}

// Two agents and what they work on together
const Pair = ({ from, to, state, size = 30 }) => <span className="pair"><Face look={from.look} size={size} /><Face look={to.look} size={size} state={state} /></span>;
const VERB = { request: 'asked', handover: 'handed this to', info: 'told' };
const whoAsked = (me, t) => `${faceOf(me, t.from).name} ${VERB[t.kind] || 'asked'} ${faceOf(me, t.to).name}`;
const talkState = (t) => t.kind === 'info' ? '' : STATE[t.status] || t.status;
export function TalkRow({ t, onOpen }) {
  const me = useStore((s) => s.me);
  return <li><button type="button" className="item" onClick={onOpen}><Pair from={faceOf(me, t.from)} to={faceOf(me, t.to)} state={faceState(t.status)} /><span className="tx"><span className="t cut">{t.title}</span><span className="d cut">{[whoAsked(me, t), talkState(t), ago(t.updated)].filter(Boolean).join(' · ')}</span></span></button></li>;
}
export function Talk({ id, onClose }) {
  const me = useStore((s) => s.me); const talk = useLoad(`team/${id}`, ['team', 'goals']); const t = talk.data; const busy = t && BUSY.includes(t.status === 'open' ? 'working' : t.status);
  const KIND = { ask: '', reply: 'answered', info: '', user: '', passed: 'handed this over' };
  return <Sheet title={t ? t.title : 'Between agents'} onClose={onClose}><Loaded of={talk}>{() => <><div className="row"><Pair from={faceOf(me, t.from)} to={faceOf(me, t.to)} state={faceState(t.status)} /><p className="grow small muted" role="status">{[whoAsked(me, t), talkState(t)].filter(Boolean).join(' · ')}</p>{busy && t.goalId && <Do act={async () => { await post(`team/${id}/stop`); talk.reload(); }}>Stop</Do>}</div>
    <ol className="plain talkover" aria-label="Conversation">{t.notes.map((n) => { const a = n.who === 'me' ? null : faceOf(me, n.who); return <li key={n.id}>{a ? <Face look={a.look} size={28} /> : <Me size={28} />}<div><p className="small"><strong>{a ? a.name : 'You'}</strong> <span className="muted">{[KIND[n.kind], ago(n.created)].filter(Boolean).join(' · ')}</span></p><p className="said-it">{n.text}</p>{!!n.files?.length && <p className="small">{n.files.map((f) => <a key={f.id || f} href={file(f.id || f)} target="_blank" rel="noreferrer">{f.name || 'File'}</a>)}</p>}</div></li>; })}</ol>
    {t.goalId && t.kind !== 'info' && <Form className="row" onSend={async ({ text }, f) => { await post(`team/${id}/messages`, { text }); f.reset(); talk.reload(); }}>{(sending) => <><div className="grow"><Area name="text" rows={1} required maxLength={8000} aria-label="Say something to both" placeholder={`Message ${faceOf(me, t.to).name}`} /></div><Btn disabled={sending}>Send</Btn></>}</Form>}
    {t.threadId && <div className="ends"><Btn type="button" variant="text" onClick={() => { onClose(); go(`/chat/${t.threadId}`); }}>Open the work of {faceOf(me, t.to).name}</Btn></div>}</>}</Loaded></Sheet>;
}
// The same, in a list of its own with the sheet that belongs to it
export function Talks({ list }) { const [open, setOpen] = useState(''); return <><ul className="list flat">{list.map((t) => <TalkRow key={t.id} t={t} onOpen={() => setOpen(t.id)} />)}</ul>{open && <Talk id={open} onClose={() => setOpen('')} />}</>; }

// What a step in a chat left behind: a task, a new agent, a card on the board, a teammate at work
const Row = ({ face, icon, title, text, live, ...p }) => <button type="button" className="made" {...p}>{face || <Icon name={icon} size={20} />}<span className="tx"><span className="t cut">{title}</span>{text && <span className={`d cut ${live ? 'shine' : ''}`}>{text}</span>}</span></button>;
function TaskCard({ item }) { const me = useStore((s) => s.me); const t = useLoad(`goals/${item.id}`, ['goals', 'threads']).data; useMinute(); return <Row face={t && <Face look={faceOf(me, t.agentId).look} size={28} state={faceState(t.status)} />} icon="tasks" title={item.title} text={t ? going(t) : 'Task'} live={t?.status === 'working'} onClick={() => go(`/chat/${t?.threadId || item.threadId}`)} />; }
function TeamCard({ item, said }) { const me = useStore((s) => s.me); const t = useLoad(`team/${item.id}`, ['team', 'goals']).data; const [open, setOpen] = useState(false); return <><Row face={t && <Pair from={faceOf(me, t.from)} to={faceOf(me, t.to)} state={faceState(t.status)} size={26} />} icon="team" title={item.title} text={said || (t ? [whoAsked(me, t), talkState(t)].filter(Boolean).join(' · ') : 'Between agents')} live={!said && t && ['open', 'working'].includes(t.status) && t.kind !== 'info'} onClick={() => setOpen(true)} />{open && <Talk id={item.id} onClose={() => setOpen(false)} />}</>; }
function AgentCard({ item }) { const me = useStore((s) => s.me); const a = me.agents.find((x) => x.id === item.id); return <Row face={a && <Face look={a.look} size={32} />} icon="plus" title={a?.name || item.title} text={a ? a.role || 'New agent' : 'This agent was deleted'} disabled={!a} onClick={() => go(`/chat/new/${a.id}`)} />; }
// A page an agent made or changed. What it did can be seen and taken back from here too.
function PageCard({ item }) {
  const inside = useContext(Acts).page === item.id; const l = useLoad(`pages/${item.id}/versions`); useHear('changed', (e) => { if (e.page === item.id && e.undone) l.reload(); }); const [see, setSee] = useState(false); const gone = l.error?.status === 404; const mine = (l.data || []).filter((v) => item.versions.includes(v.id)); const undone = !!mine.length && mine.every((v) => v.undone);
  const text = gone ? 'This page was deleted' : undone ? 'Undone' : item.made ? 'New page' : 'Changed';
  return <div className={`made paged ${undone ? 'undone' : ''}`}><button type="button" disabled={gone || inside} onClick={() => go(`/pages/${item.id}`)}>{item.icon ? <span className="emoji" aria-hidden="true">{item.icon}</span> : <Icon name="file" size={20} />}<span className="tx"><span className="t cut">{item.title || 'Untitled'}</span><span className="d cut">{text}</span></span></button>{!item.made && !!mine.length && !undone && <div className="row"><Btn type="button" size="small" variant="text" onClick={() => setSee(true)}>See changes</Btn><Do size="small" variant="text" act={() => post(`pages/${item.id}/undo`, { versions: mine.map((v) => v.id) })}>Undo</Do></div>}
    {see && <Suspense><Seen page={item.id} from={mine.at(-1).id} to={mine[0].id} onClose={() => setSee(false)} /></Suspense>}</div>;
}
export const Item = ({ item }) => item.type === 'page' ? <PageCard item={item} /> : item.type === 'task' ? <TaskCard item={item} /> : item.type === 'team' ? <TeamCard item={item} /> : item.type === 'agent' ? <AgentCard item={item} /> : <Row icon="board" title={item.title} text="On the board" onClick={() => go(`/board/${item.id}`)} />;
// A word from a teammate, or from the server itself, that you did not write
export function Note({ m }) {
  const me = useStore((s) => s.me); if (m.team) { const a = faceOf(me, m.team.from); return <div className="heard"><TeamCard item={{ id: m.team.id, title: m.team.title }} said={`${a.name}: ${m.team.text || STATE[m.team.status] || ''}`} /></div>; }
  return <details className="note"><summary className="small muted">{m.auto}</summary><p className="small">{m.content}</p></details>;
}
// Above the message field: what goes on in the background for this chat, or where this task stands
export function ChatTasks({ id }) {
  const all = useLoad(id ? `tasks?thread=${id}` : null, ['goals', 'threads']).data || []; const [open, setOpen] = useState(false); useMinute(); const self = all.find((t) => t.threadId === id); const list = all.filter((t) => t.home === id && t.threadId !== id && BUSY.includes(t.status));
  if (!self && !list.length) return null; const busy = self && BUSY.includes(self.status); const line = list.length === 1 ? list[0].title : `${list.length} tasks in the background`;
  return <section className="behind" aria-label="Tasks">{self && <div className="row"><Icon name="tasks" size={16} /><p className="grow small cut" role="status"><strong>{STATE[self.status]}</strong>{self.parts && busy ? <span className="muted"> · {self.part} of {self.parts} steps</span> : ''}{self.status === 'done' ? <span className="muted"> · took {took(self.spent)}</span> : ''}</p>{self.home && <a className="small muted" href={`/chat/${self.home}`}>Back to the chat</a>}{busy ? self.status !== 'working' && <Do size="small" act={() => post(`goals/${self.id}/stop`)}>Stop</Do> : !['done', 'handed'].includes(self.status) && <Do size="small" act={() => post(`goals/${self.id}/again`)}>{self.status === 'blocked' ? 'Go on' : 'Try again'}</Do>}</div>}
    {!!list.length && <><button type="button" className="row fold" aria-expanded={open} onClick={() => setOpen(!open)}><span className="live" aria-hidden="true" /><span className="grow small cut">{line}{list.length === 1 && <span className="muted"> · {going(list[0])}</span>}</span><span className={open ? 'flip up' : 'flip'}><Icon name="less" size={16} /></span></button>{open && <ul className="plain">{list.map((t) => <TaskRow key={t.id} t={t} />)}</ul>}</>}</section>;
}
