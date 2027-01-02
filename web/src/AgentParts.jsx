import { useEffect, useRef, useState } from 'react';
import { ago, attempt, del, file, patch, post, useLoad, useStore } from './lib.js';
import { Btn, Do, Form, Icon, Loaded, More, Sheet, Sure, Text, Tick } from './ui.jsx';
import { BUSY, Talks, TaskRow } from './Working.jsx';

// The parts of an agent's page about work: paying, files, tasks and helping others.
export const bytes = (n) => n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : n < 1e9 ? `${+(n / 1e6).toFixed(1)} MB` : `${+(n / 1e9).toFixed(1)} GB`;

// Not part of Save: this one is turned on by itself, after you said yes to what it means.
export function Pay({ agent }) {
  const [sure, setSure] = useState(false); const set = (on) => post(`agents/${agent.id}/pay`, { on, sure: on });
  return <><Tick title="Pay without asking" text={agent.pay ? `${agent.name} pays by itself and tells you afterwards` : 'Off: asks you before every payment'} checked={!!agent.pay} onChange={(on) => on ? setSure(true) : attempt(() => set(false))} />
    {sure && <Sure title={`Let ${agent.name} pay without asking?`} text={`${agent.name} may then use the cards in its vault and buy things without asking you first, also in background tasks and calls. Purchases cannot be undone. You hear about every payment afterwards, and you can turn this off at any time.`} yes="Pay without asking" onClose={() => setSure(false)} onYes={() => set(true)} />}</>;
}
// The whole computer that Qowdi runs on. On a Mac the screen and the mouse also need a yes from macOS, which only somebody at that Mac can give.
export function Server({ agent }) {
  const [sure, setSure] = useState(false); const set = (on) => post(`agents/${agent.id}/server`, { on, sure: on }); const state = useLoad(agent.server ? `agents/${agent.id}/server` : null, ['agents']); const s = agent.server && state.data; const { reload } = state;
  useEffect(() => { addEventListener('focus', reload); return () => removeEventListener('focus', reload); }, [reload]);
  const missing = s?.mac ? [!s.screen && 'Screen Recording', !s.control && 'Accessibility'].filter(Boolean) : [];
  return <><Tick title="Server access" text={agent.server ? `${agent.name} can use the whole computer that runs Qowdi` : 'Off: works only in its own folder on the computer that runs Qowdi'} checked={!!agent.server} onChange={(on) => on ? setSure(true) : attempt(() => set(false))} />
    {!!missing.length && <div className="grant small"><p>Files and commands work. To {missing.length > 1 ? 'see and use the screen' : s.screen ? 'click and type' : 'see the screen'}, allow <strong>node</strong> on that Mac in System Settings, Privacy &amp; Security, under {missing.join(' and ')}. Then restart Qowdi.</p><div><Do act={async () => { await post(`agents/${agent.id}/server/ask`); reload(); }} done="macOS asks on the screen of that Mac">Ask macOS now</Do></div></div>}
    {s?.mac && !missing.length && s.locked && <p className="muted small grant">The screen of that Mac is locked. Until somebody unlocks it, {agent.name} can use files and commands, but not click or type.</p>}
    {sure && <Sure title={`Give ${agent.name} the whole computer?`} text={`${agent.name} can then read, change and delete everything your account can on the computer that runs Qowdi, use its screen, mouse and keyboard, and run any command, without asking you first. That includes private files and the data of Qowdi itself. A web page or mail that fools ${agent.name} can do real harm, and a click can also send or buy something. You can turn this off at any time.`} yes="Give access" onClose={() => setSure(false)} onYes={() => set(true)} />}</>;
}
export function MadeBy({ agent }) {
  const me = useStore((s) => s.me); if (!agent.madeBy) return null; const a = me.agents.find((x) => x.id === agent.madeBy);
  return <p className="muted small mid">Made by {a ? <a href={`/agent/${a.id}`}>{a.name}</a> : 'an agent that was deleted'}</p>;
}

const FROM = { user: '', agent: 'made by the agent', chat: 'from a chat', teammate: 'from a teammate' };
export function Files({ agent }) {
  const all = useLoad(`agents/${agent.id}/files`, ['agentfiles']); const pick = useRef(); const [busy, setBusy] = useState(''); const [over, setOver] = useState(false); const [name, setName] = useState(null); const [gone, setGone] = useState(null);
  const add = async (list) => { for (const f of list) { setBusy(f.name); await attempt(async () => { if (f.size > 25e6) throw new Error(`${f.name} is larger than 25 MB.`); await post(`agents/${agent.id}/files`, f, { raw: true, headers: { 'X-Name': encodeURIComponent(f.name || 'file') } }); }); } setBusy(''); all.reload(); };
  return <section className={`stack tight drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}>
    <div className="row"><h2 className="grow">Files</h2>{!!all.data?.files.length && <span className="muted small">{bytes(all.data.size)}</span>}<Btn type="button" size="small" loading={!!busy} onClick={() => pick.current.click()}>Add</Btn><input ref={pick} type="file" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} /></div>
    <p className="muted small" role="status">{busy ? `Adding ${busy}` : over ? 'Let go to add' : `${agent.name} can read and keep these in every chat.`}</p>
    <Loaded of={all}>{({ files }) => !!files.length && <ul className="list">{files.map((f) => <li key={f.id} className="row"><Icon name="file" /><a className="grow tx plainlink" href={file(f.id)} target="_blank" rel="noreferrer"><span className="t cut">{f.name}</span><span className="d cut">{[bytes(f.size), FROM[f.source], ago(f.created)].filter(Boolean).join(' · ')}</span></a>
      <More label={`More about ${f.name}`} items={[['open', 'View', () => window.open(file(f.id), '_blank', 'noopener')], ['download', 'Download', () => location.assign(`${file(f.id)}?download`)], ['edit', 'Rename', () => setName(f)], '-', ['trash', 'Delete', () => setGone(f), true]]} /></li>)}</ul>}</Loaded>
    {name && <Sheet title="Rename" onClose={() => setName(null)}><Form onSend={async (v) => { await patch(`agents/${agent.id}/files/${name.id}`, v); setName(null); all.reload(); }}>{(sending) => <><Text name="name" defaultValue={name.name} required maxLength={200} autoFocus aria-label="Name" /><div className="ends"><Btn type="button" onClick={() => setName(null)}>Cancel</Btn><Btn main disabled={sending}>Rename</Btn></div></>}</Form></Sheet>}
    {gone && <Sure title={`Delete ${gone.name}?`} text={`${agent.name} cannot use it any more. You cannot undo this.`} yes="Delete" onClose={() => setGone(null)} onYes={async () => { await del(`agents/${agent.id}/files/${gone.id}`); all.reload(); }} />}</section>;
}
export function Work({ agent }) {
  const tasks = useLoad(`tasks?agent=${agent.id}`, ['goals', 'threads']); const talks = useLoad(`team?agent=${agent.id}`, ['team', 'goals']); const list = [...(tasks.data || [])].sort((a, b) => BUSY.includes(b.status) - BUSY.includes(a.status) || b.updated - a.updated);
  return <>{!!list.length && <section><div className="row"><h2 className="grow">Tasks</h2><a className="small muted" href={`/tasks/agent/${agent.id}`}>Show all</a></div><ul className="list">{list.slice(0, 5).map((t) => <TaskRow key={t.id} t={t} plain reload={tasks.reload} />)}</ul></section>}
    {!!talks.data?.length && <section><h2>With other agents</h2><Talks list={talks.data.slice(0, 5)} /></section>}</>;
}
