import { useEffect, useRef, useState } from 'react';
import { agentOf, ago, attempt, del, go, patch, post, upload, useLoad, useStore } from './lib.js';
import { Area, Btn, Field, Form, Icon, IconButton, Loaded, More, Nothing, Page, Sheet, Sure } from './ui.jsx';
import { Composer } from './Chat.jsx';
import { Mark, top, useNews } from './news.jsx';
import { ThreadMenu } from './Threads.jsx';
import { AgentPick } from './Agents.jsx';
import { Face } from './Face.jsx';

const many = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const weight = (n) => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;

export function Projects() {
  const list = useLoad('projects', ['projects', 'threads']); const me = useStore((s) => s.me); const [fresh, setFresh] = useState(false); const news = useNews();
  return <Page title="Projects" wide actions={<Btn type="button" main onClick={() => setFresh(true)}>New project</Btn>}>
    <Loaded of={list}>{(l) => l.length ? <ul className="plain shelf">{l.map((p) => <li key={p.id}><a className="binder" href={`/projects/${p.id}`}><Icon name="folder" size={20} /><span className="t cut">{p.name}</span><span className="lines muted small">{p.instructions}</span>
      <span className="row small muted"><span className="grow cut">{[p.chats ? many(p.chats, 'chat') : 'No chats yet', p.files > 0 && many(p.files, 'file'), ago(p.updated)].filter(Boolean).join(' · ')}</span><Mark state={top(news.filter((x) => x.project === p.id))?.state} /><span className="crew">{p.agents.map((a) => <Face key={a} look={agentOf(me, a)?.look} size={24} />)}</span></span></a></li>)}</ul> : <Nothing>Keep chats, files and instructions together</Nothing>}</Loaded>
    {fresh && <Sheet title="New project" width={440} onClose={() => setFresh(false)}><Form onSend={async (f) => go(`/projects/${(await post('projects', f)).id}`)}>{(busy) => <><Field label="Name" name="name" required maxLength={80} autoFocus autoComplete="off" /><div className="ends"><Btn main disabled={busy}>Create</Btn></div></>}</Form></Sheet>}</Page>;
}
export function Project({ id }) {
  const p = useLoad(`projects/${id}`, ['projects', 'threads']); const me = useStore((s) => s.me); const news = useNews(); const stateOf = (t) => news.find((x) => x.id === t.id)?.state; const [agentId, setAgent] = useState(''); const [open, setOpen] = useState(''); const [every, setEvery] = useState(false); const pick = useRef(); const [busy, setBusy] = useState(false); const d = p.data;
  const add = async (list) => { setBusy(true); await attempt(async () => { const ids = d.files.map((f) => f.id); for (const f of list) ids.push((await upload(f)).id); await patch(`projects/${id}`, { files: ids }); await p.reload(); }); setBusy(false); };
  const send = async (m) => { const t = await post('threads', { agentId, project: id }); await post(`threads/${t.id}/messages`, m); go(`/chat/${t.id}`); };
  return <Page title="" wide back="/projects" actions={d && <More items={[['edit', 'Rename', () => setOpen('name')], ['trash', 'Delete', () => setOpen('gone'), true]]} />}><Loaded of={p}>{() => <><div className="project">
    <div className="stack intro"><h1>{d.name}</h1><Composer draftKey={`draft-project-${id}`} hint="Start a chat in this project" research onSend={send} left={<AgentPick value={agentId} onChange={setAgent} />} /></div>
    <aside className="about" aria-label="About this project">
      <section><div className="row"><h2 className="grow">Instructions</h2><Btn type="button" size="small" aria-label={d.instructions ? 'Edit instructions' : 'Add instructions'} onClick={() => setOpen('how')}>{d.instructions ? 'Edit' : 'Add'}</Btn></div><p className="muted small clip">{d.instructions || 'What every chat here should know'}</p></section>
      <section><div className="row"><h2 className="grow">Files</h2><Btn type="button" size="small" aria-label="Add files" loading={busy} onClick={() => pick.current.click()}>Add</Btn><input ref={pick} type="file" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} /></div>
        {d.files.length ? <ul className="plain">{(every ? d.files : d.files.slice(0, 5)).map((f) => <li key={f.id} className="row tight"><a className="grow sheetfile" href={`/api/files/${f.id}?download`} download><span className="cut">{f.name}</span><span className="muted small">{weight(f.size)}</span></a><IconButton icon="close" label={`Remove ${f.name}`} onClick={() => attempt(async () => { await patch(`projects/${id}`, { files: d.files.filter((x) => x.id !== f.id).map((x) => x.id) }); p.reload(); })} /></li>)}</ul> : <p className="muted small">Every chat here can read them</p>}
        {d.files.length > 5 && !every && <Btn type="button" size="small" onClick={() => setEvery(true)}>{`Show all ${d.files.length}`}</Btn>}</section>
    </aside>
    <section className="talks"><h2>Chats</h2>{d.threads.length ? <ul className="plain">{d.threads.map((t) => <li key={t.id} className={`row tight ${stateOf(t) || ''}`}><a className="item grow" href={`/chat/${t.id}`}>{t.agentId ? <Face look={agentOf(me, t.agentId)?.look} size={28} state={stateOf(t) === 'working' ? 'working' : 'idle'} /> : <span className="mark"><Icon name="chat" /></span>}<span className="grow cut t">{t.title || 'New chat'}</span><Mark state={stateOf(t)} /><span className="muted small">{ago(t.updated)}</span></a><ThreadMenu t={t} name={agentOf(me, t.agentId)?.name} /></li>)}</ul> : <p className="muted small">No chats yet</p>}</section></div>
    {(open === 'name' || open === 'how') && <Sheet title={open === 'name' ? 'Rename project' : 'Instructions'} width={open === 'name' ? 440 : 560} onClose={() => setOpen('')}><Form onSend={async (f) => { await patch(`projects/${id}`, f); await p.reload(); setOpen(''); }}>{(wait) => <>{open === 'name' ? <Field label="Name" name="name" defaultValue={d.name} required maxLength={80} autoFocus autoComplete="off" /> : <Area name="instructions" rows={8} autoFocus aria-label="Instructions" defaultValue={d.instructions} maxLength={8000} placeholder="Tone, goals, facts to keep in mind" />}<div className="ends"><Btn main disabled={wait}>Save</Btn></div></>}</Form></Sheet>}
    {open === 'gone' && <Sure title={`Delete ${d.name}?`} text="The chats stay, without this project." yes="Delete" onClose={() => setOpen('')} onYes={async () => { await del(`projects/${id}`); go('/projects', { replace: true }); }} />}</>}</Loaded></Page>;
}
