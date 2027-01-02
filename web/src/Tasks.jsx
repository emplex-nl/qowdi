import { useEffect, useRef, useState } from 'react';
import { agentOf, ago, attempt, back, del, get, go, patch, post, tell, useHear, useLoad, useStore, when } from './lib.js';
import { Area, Btn, Check, Choices, Choose, Do, Field, Form, IconButton, Loaded, More, Nothing, Page, Sheet, Sure, Tick } from './ui.jsx';
import { Ask, Md } from './Messages.jsx';
import { Face } from './Face.jsx';
import { mailState } from './Mailboxes.jsx';
import { BUSY, Talk, Talks, TaskRow } from './Working.jsx';

const DAY = 86400_000; const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const over = (s) => !s.enabled && !s.next; const two = (n) => String(n).padStart(2, '0');
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export const minuteOf = (t) => { const d = new Date(t); return `${dayOf(t)}T${two(d.getHours())}:${two(d.getMinutes())}`; };
const often = (m) => m % 1440 === 0 ? m === 1440 ? 'Every day' : `Every ${m / 1440} days` : m % 60 === 0 ? m === 60 ? 'Every hour' : `Every ${m / 60} hours` : `Every ${m} minutes`;
// How it is going, in a few words
const how = (s) => s.busy ? s.kind === 'watch' ? 'Checking now…' : 'Working on it…' : over(s) ? 'Finished' : !s.enabled ? 'Paused' : s.kind !== 'watch' ? s.rule?.kind === 'once' ? '' : `Next ${when(s.next)}` : s.fails ? `Could not check ${ago(s.last)}, trying again` : !s.last ? `First check ${when(s.next)}` : `Checked ${ago(s.last)}, ${['news', 'needs'].includes(s.outcome) ? 'something changed' : 'nothing new'}`;
const first = (t = '') => t.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^#+\s*|[*_`]/gm, '').replace(/\s+/g, ' ').trim().slice(0, 240);

const Who = ({ agents, value, onChange }) => !!agents.length && <Field group label="Who does it?"><Choose label="Who does it?" value={value || 'none'} onChange={(v) => onChange(v === 'none' ? '' : v)} options={[['none', 'No agent'], ...agents.map((a) => [a.id, a.name])]} /></Field>;
// When: on days, every so often, or once
export function When({ rule, set, watch }) {
  const steps = [...new Set([...(watch ? [15, 30] : []), 60, 120, 240, 480, 720, 1440, rule.minutes])].sort((a, b) => a - b);
  return <><Field group label="When?"><Choose label="When?" value={rule.kind} onChange={(kind) => set({ ...rule, kind })} options={[['daily', 'On chosen days'], ['every', 'Every so often'], ['once', 'Once']]} /></Field>
    {rule.kind === 'daily' && <><fieldset><legend className="sr">Days</legend><div className="row wrap">{DAYS.map(([d, n]) => <Check key={d} checked={rule.days.includes(d)} onChange={() => set({ ...rule, days: rule.days.includes(d) ? rule.days.filter((x) => x !== d) : [...rule.days, d] })}>{n}</Check>)}</div></fieldset><Field label="Time" type="time" required value={rule.time} onChange={(e) => set({ ...rule, time: e.target.value })} /></>}
    {rule.kind === 'every' && <Field group label="How often?"><Choose label="How often?" value={rule.minutes} onChange={(minutes) => set({ ...rule, minutes })} options={steps.map((m) => [m, often(m)])} /></Field>}
    {rule.kind === 'once' && <Field label="Date and time" type="datetime-local" required value={rule.at} onChange={(e) => set({ ...rule, at: e.target.value })} />}</>;
}
export const fresh = { kind: 'daily', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6], minutes: 240, at: '' };
// Set up or change one by hand
function Manual({ item, agents, agentId, onDone, onBack }) {
  const [kind, setKind] = useState(item?.kind || 'goal'); const [rule, setRule] = useState({ ...fresh, ...item?.rule, ...(item?.rule?.at && { at: minuteOf(item.rule.at) }) }); const [nights, setNights] = useState(!!item?.nights); const [who, setWho] = useState(agentId || ''); const watch = kind === 'watch';
  const save = async (f) => {
    if (rule.kind === 'daily' && !rule.days.length) throw new Error('Pick at least one day.');
    if (kind === 'goal') await post('goals', { agentId: who, task: f.prompt });
    else { const b = { title: f.title, prompt: f.prompt, rule: { ...rule, at: rule.at && new Date(rule.at).getTime() }, until: f.until || '', nights }; if (item) await patch(`schedules/${item.id}`, b); else await post('schedules', { ...b, kind, agentId: who }); }
    onDone();
  };
  return <Form onSend={save}>{(busy) => <>{!item && <Choices label="What kind?" value={kind} onChange={setKind} options={[['goal', 'Work on it now', 'In the background, and tells you when it is ready'], ['watch', 'Keep an eye on it', 'Only tells you when something changes'], ['do', 'Do it later', 'A reminder, or something to prepare']]} />}
    {kind !== 'goal' && <Field label="Name" name="title" required maxLength={80} defaultValue={item?.title} placeholder={watch ? 'Parcel from Utrecht' : 'Take the bins out'} autoComplete="off" />}
    <Field label={watch ? 'What to look for' : 'What to do'}><Area name="prompt" rows={3} required maxLength={4000} defaultValue={item?.prompt} placeholder={watch ? 'The delivery day changes, or it arrives. Include the link if you have one.' : kind === 'do' ? 'Remind me that the bins go out tonight.' : 'Compare three quiet dishwashers under €600, with links, and pick one.'} /></Field>
    {!item && <Who agents={agents} value={who} onChange={setWho} />}
    {kind !== 'goal' && <><When rule={rule} set={setRule} watch={watch} />{rule.kind !== 'once' && <Field label="Last day" hint="Leave empty to go on until you stop it" name="until" type="date" defaultValue={item?.until ? dayOf(item.until) : ''} />}{watch && rule.kind === 'every' && <Tick title="Also at night" text="Otherwise it rests from 23:00 to 7:30" checked={nights} onChange={setNights} />}</>}
    <div className="ends"><Btn type="button" onClick={onBack}>Back</Btn><Btn main disabled={busy}>{busy ? 'Saving…' : kind === 'goal' ? 'Start' : 'Save'}</Btn></div></>}</Form>;
}
// Say it in your own words. Whoever you pick sets it up and answers in the chat.
function Add({ agents, agentId = '', onClose }) {
  const [hand, setHand] = useState(false); const [who, setWho] = useState(agentId);
  const send = async ({ words }) => {
    const chat = who && (await get(`agents/${who}/chat`).catch(() => ({}))).latest; const body = { content: words.trim(), setup: true }; let id = chat;
    try { if (!id) throw Object.assign(new Error(), { status: 409 }); await post(`threads/${id}/messages`, body); } catch (e) { if (e.status !== 409) throw e; id = (await post('threads', { agentId: who || undefined })).id; await post(`threads/${id}/messages`, body); }
    go(`/chat/${id}`);
  };
  return <Sheet title={hand ? 'Set it up yourself' : 'New task'} onClose={onClose}>{hand ? <Manual agents={agents} agentId={who} onDone={onClose} onBack={() => setHand(false)} />
    : <Form onSend={send}>{(busy) => <><Field label="What should be done?"><Area name="words" rows={3} required autoFocus maxLength={4000} placeholder="Compare three quiet dishwashers, or tell me when the festival tickets go on sale" /></Field><Who agents={agents} value={who} onChange={setWho} />
      <div className="ends"><Btn type="button" variant="text" onClick={() => setHand(true)}>Set it up yourself</Btn><Btn main disabled={busy}>{busy ? 'Adding…' : 'Add'}</Btn></div></>}</Form>}</Sheet>;
}
function Item({ s, name, reload, onClose }) {
  const [edit, setEdit] = useState(false); const [stop, setStop] = useState(false); const done = over(s); const act = (f, said) => () => attempt(async () => { await f(); reload(); }, said);
  if (stop) return <Sure title={`Stop “${s.title}”?`} text={s.kind === 'watch' ? 'Nobody keeps an eye on it any more.' : 'It will not happen any more.'} yes="Stop" onClose={() => setStop(false)} onYes={async () => { await del(`schedules/${s.id}`); tell('Stopped'); onClose(); }} />;
  if (edit) return <Sheet title="Change" onClose={onClose}><Manual item={s} onDone={() => { setEdit(false); reload(); }} onBack={() => setEdit(false)} /></Sheet>;
  return <Sheet title={s.title} onClose={onClose}><p className="muted small" role="status">{[name, how(s)].filter(Boolean).join(' · ')}</p>
    <dl className="facts"><div><dt>{s.kind === 'watch' ? 'Looks for' : 'What happens'}</dt><dd>{s.prompt}</dd></div><div><dt>When</dt><dd>{s.when}{s.until ? `, until ${new Date(s.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : ''}</dd></div>{s.note && <div><dt>Last seen</dt><dd>{s.note}</dd></div>}</dl>
    <div className="ends">{done ? <Do act={act(async () => { await del(`schedules/${s.id}`); onClose(); })}>Remove</Do> : <More items={[['reload', s.kind === 'watch' ? 'Check now' : 'Do it now', act(() => post(`schedules/${s.id}/run`), s.kind === 'watch' ? 'Checking' : 'Started')], s.enabled ? ['pause', 'Pause', act(() => patch(`schedules/${s.id}`, { enabled: false }), 'Paused')] : ['play', 'Go on', act(() => patch(`schedules/${s.id}`, { enabled: true }), 'It goes on')], '-', ['trash', 'Stop', () => setStop(true), true]]}><Btn type="button">More</Btn></More>}<Btn type="button" main onClick={() => setEdit(true)}>{done ? 'Use again' : 'Change'}</Btn></div></Sheet>;
}
const News = ({ f, name, reload, onClose }) => <Sheet title={f.title} onClose={onClose}><p className="muted small">{name} · {ago(f.created)}</p><Md>{f.body}</Md><div className="ends"><Do act={async () => { await del(`feed/${f.id}`); reload(); onClose(); }}>Remove</Do>{f.threadId && <Btn type="button" main onClick={() => go(`/chat/${f.threadId}`)}>Open chat</Btn>}</div></Sheet>;

// The address of a long task opens its conversation
function Opened({ to }) { useEffect(() => { go(to, { replace: true }); }, [to]); return null; }

export function Tasks({ id, of, talk }) {
  const me = useStore((s) => s.me); const a = useLoad('activity', ['feed', 'goals', 'schedules', 'agents', 'threads']); useHear('approval', a.reload); const team = useLoad(of ? `team?agent=${of}` : 'team', ['team', 'goals', 'agents']); const [all, setAll] = useState(false); const mail = useLoad('mail', ['mailboxes', 'agents']); const [add, setAdd] = useState(false); const [read, setRead] = useState(''); const [older, setOlder] = useState(false); const isNew = useRef(new Set()); const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const unseen = a.data?.feed.some((f) => !f.seen); useEffect(() => { if (unseen) { const t = setTimeout(() => post('feed/seen').catch(() => {}), 2500); return () => clearTimeout(t); } }, [unseen]);
  const who = (k) => agentOf(me, k) || { name: 'Agent', look: {} }; const name = (k) => who(k).plain ? '' : who(k).name; const agent = of && agentOf(me, of); const shut = () => { setAdd(false); a.reload(); };
  return <Page title={agent ? `Tasks of ${agent.name}` : 'Tasks'} back={of ? '/tasks' : undefined} actions={<Btn type="button" main onClick={() => setAdd(true)}>Add</Btn>}>
    <Loaded of={a}>{(d) => {
      const mine = (l) => of ? l.filter((x) => x.agentId === of) : l; for (const f of d.feed) if (!f.seen) isNew.current.add(f.id);
      const approvals = mine(d.approvals); const feed = mine(d.feed); const needs = feed.filter((f) => f.need && !d.goals.some((g) => g.status === 'blocked' && g.threadId === f.threadId)); const rest = feed.filter((f) => !f.need).sort((x, y) => y.created - x.created); const late = (f) => isNew.current.has(f.id) || Date.now() - f.created < DAY; const news = rest.filter(late); const past = rest.filter((f) => !late(f));
      const live = mine(d.schedules).filter((s) => !over(s)); const watches = live.filter((s) => s.kind === 'watch'); const plans = live.filter((s) => s.kind !== 'watch').sort((x, y) => y.enabled - x.enabled || x.next - y.next);
      const goals = mine(d.goals); const doing = goals.filter((g) => BUSY.includes(g.status)).sort((x, y) => (y.status === 'working') - (x.status === 'working') || y.updated - x.updated); const stuck = goals.filter((g) => g.status === 'blocked'); const ended = goals.filter((g) => !doing.includes(g) && !stuck.includes(g)); const talks = team.data || [];
      const letters = mine(mail.data || []).filter((l) => l.watch && l.enabled); const item = id && d.schedules.find((s) => s.id === id); const goal = id && !item && d.goals.find((g) => g.id === id); const open = read && d.feed.find((f) => f.id === read);
      const row = (s) => <li key={s.id}><button type="button" className="item" onClick={() => go(`/tasks/${s.id}`)}><Face look={who(s.agentId).look} state={s.busy ? 'working' : 'idle'} /><span className="tx"><span className="t">{s.title}</span><span className="d">{s.when}</span>{how(s) && <span className="d">{how(s)}</span>}</span></button></li>;
      const update = (f) => <li key={f.id}><button type="button" className="item" onClick={() => setRead(f.id)}><Face look={who(f.agentId).look} /><span className="tx"><span className="t">{f.title}{!f.seen && <span className="dot" role="img" aria-label="new" />}</span><span className="d lines">{first(f.body)}</span><span className="d">{[name(f.agentId), ago(f.created)].filter(Boolean).join(' · ')}</span></span></button></li>;
      return <>{!approvals.length && !feed.length && !live.length && !goals.length && !talks.length && !letters.length && <Nothing>{agent ? `${agent.name} has no tasks yet` : 'Ask an agent for something bigger, or mention a parcel, a price or a deadline in a chat, and it shows up here'}</Nothing>}
        {!!(approvals.length + needs.length + stuck.length) && <section><h2>Needs you</h2>{!!stuck.length && <ul className="list">{stuck.map((g) => <TaskRow key={g.id} t={g} reload={a.reload} />)}</ul>}{approvals.map((x) => <div key={x.id} className="stack tight"><Ask ask={x} who={who(x.agentId).name} />{x.threadId && <a href={`/chat/${x.threadId}`} className="small muted">Open chat</a>}</div>)}
          {!!needs.length && <ul className="list">{needs.map((f) => <li key={f.id} className="need"><Face look={who(f.agentId).look} /><div className="grow stack tight"><div><h3>{f.title}</h3><p className="muted small">{[name(f.agentId), ago(f.created)].filter(Boolean).join(' · ')}</p></div><Md>{f.body}</Md><div className="row wrap">{f.threadId && <Btn type="button" main onClick={() => go(`/chat/${f.threadId}`)}>Answer</Btn>}<Do act={async () => { await post(`feed/${f.id}/done`); a.reload(); }}>Done</Do></div></div></li>)}</ul>}</section>}
        {!!doing.length && <section><h2>Working on</h2><ul className="list">{doing.map((g) => <TaskRow key={g.id} t={g} reload={a.reload} />)}</ul></section>}
        {!!news.length && <section><h2>New</h2><ul className="list flat">{news.map(update)}</ul></section>}
        {!!watches.length && <section><h2>Keeping an eye on</h2><ul className="list flat">{watches.map(row)}</ul></section>}
        {!!letters.length && <section><h2>Mail</h2><ul className="list flat">{letters.map((l) => <li key={l.id}><button type="button" className="item" onClick={() => go(`/agent/${l.agentId}`)}><Face look={who(l.agentId).look} state={l.last?.status === 'working' ? 'working' : 'idle'} /><span className="tx"><span className="t">{l.address || l.mailbox}</span><span className="d">{[name(l.agentId), mailState(l)].filter(Boolean).join(' · ')}</span></span></button></li>)}</ul></section>}
        {!!plans.length && <section><h2>Coming up</h2><ul className="list flat">{plans.map(row)}</ul></section>}
        {!!talks.length && <section><h2>Between agents</h2><Talks list={all ? talks : talks.slice(0, 4)} />{talks.length > 4 && !all && <div className="mid"><Btn type="button" variant="text" onClick={() => setAll(true)}>Show all</Btn></div>}</section>}
        {!!ended.length && <section><h2>Finished</h2><ul className="list">{(older ? ended : ended.slice(0, 6)).map((g) => <TaskRow key={g.id} t={g} reload={a.reload} />)}</ul></section>}
        {!!(past.length || ended.length > 6) && (older ? !!past.length && <section><h2>Earlier</h2><ul className="list flat">{past.map(update)}</ul></section> : <div className="mid"><Btn type="button" variant="text" onClick={() => setOlder(true)}>Show earlier</Btn></div>)}
        {goal && <Opened to={`/chat/${goal.threadId}`} />}{talk && <Talk id={talk} onClose={() => back('/tasks')} />}
        {id && !goal && (item ? <Item key={id} s={item} name={name(item.agentId)} reload={a.reload} onClose={() => { a.reload(); back('/tasks'); }} /> : <Sheet title="Gone" onClose={() => back('/tasks')}><p>This is finished, or somebody stopped it.</p></Sheet>)}
        {open && <News f={open} name={who(open.agentId).name} reload={a.reload} onClose={() => setRead('')} />}</>;
    }}</Loaded>{add && <Add agents={me.agents} agentId={of} onClose={shut} />}</Page>;
}
