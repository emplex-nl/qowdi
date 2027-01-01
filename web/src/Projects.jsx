import { useEffect, useRef, useState } from 'react';
import { agentOf, ago, attempt, del, go, patch, post, upload, useLoad, useStore } from './lib.js';
import { Area, Btn, Field, Form, Icon, IconButton, Loaded, More, Nothing, Page, Sheet, Sure } from './ui.jsx';
import { Composer } from './Chat.jsx';
import { ThreadMenu } from './Threads.jsx';
import { AgentPick } from './Agents.jsx';
import { Face } from './Face.jsx';

export function Projects() {
  const list = useLoad('projects', ['projects', 'threads']); const [fresh, setFresh] = useState(false);
  return <Page title="Projects" actions={<Btn type="button" main onClick={() => setFresh(true)}>New project</Btn>}>
    <Loaded of={list}>{(l) => l.length ? <ul className="list flat">{l.map((p) => <li key={p.id}><a className="item" href={`/projects/${p.id}`}><Icon name="folder" /><span className="tx"><span className="t cut">{p.name}</span><span className="d">{p.chats === 1 ? '1 chat' : `${p.chats} chats`}</span></span><span className="muted small">{ago(p.updated)}</span></a></li>)}</ul> : <Nothing>Keep chats, files and instructions together</Nothing>}</Loaded>
    {fresh && <Sheet title="New project" width={440} onClose={() => setFresh(false)}><Form onSend={async (f) => go(`/projects/${(await post('projects', f)).id}`)}>{(busy) => <><Field label="Name" name="name" required maxLength={80} autoFocus autoComplete="off" /><div className="ends"><Btn main disabled={busy}>Create</Btn></div></>}</Form></Sheet>}</Page>;
}
export function Project({ id }) {
  const p = useLoad(`projects/${id}`, ['projects', 'threads']); const me = useStore((s) => s.me); const [agentId, setAgent] = useState(''); const [open, setOpen] = useState(''); const pick = useRef(); const [busy, setBusy] = useState(false); const d = p.data;
  const add = async (list) => { setBusy(true); await attempt(async () => { const ids = d.files.map((f) => f.id); for (const f of list) ids.push((await upload(f)).id); await patch(`projects/${id}`, { files: ids }); await p.reload(); }); setBusy(false); };
  const send = async (m) => { const t = await post('threads', { agentId, project: id }); await post(`threads/${t.id}/messages`, m); go(`/chat/${t.id}`); };
  return <Page title={d?.name || ''} back="/projects" actions={d && <More items={[['edit', 'Rename', () => setOpen('name')], ['trash', 'Delete', () => setOpen('gone'), true]]} />}><Loaded of={p}>{() => <>
    <Composer draftKey={`draft-project-${id}`} hint={`New chat in ${d.name}`} research onSend={send} left={<AgentPick value={agentId} onChange={setAgent} />} />
    <section><div className="row"><h2 className="grow">Instructions</h2><Btn type="button" size="small" onClick={() => setOpen('how')}>{d.instructions ? 'Edit' : 'Add'}</Btn></div>{d.instructions && <p className="muted clamp">{d.instructions}</p>}</section>
    <section><div className="row"><h2 className="grow">Files</h2><Btn type="button" size="small" loading={busy} onClick={() => pick.current.click()}>Add</Btn><input ref={pick} type="file" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} /></div>{!!d.files.length && <ul className="list flat">{d.files.map((f) => <li key={f.id} className="row"><a className="grow cut" href={`/api/files/${f.id}?download`} download>{f.name}</a><span className="muted small">{f.size > 1e6 ? `${(f.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1e3))} KB`}</span><IconButton icon="close" label={`Remove ${f.name}`} onClick={() => attempt(async () => { await patch(`projects/${id}`, { files: d.files.filter((x) => x.id !== f.id).map((x) => x.id) }); p.reload(); })} /></li>)}</ul>}</section>
    {!!d.threads.length && <section><h2>Chats</h2><ul className="list flat">{d.threads.map((t) => <li key={t.id} className="row"><a className="item grow" href={`/chat/${t.id}`}>{t.agentId ? <Face look={agentOf(me, t.agentId)?.look} size={24} state={t.busy ? 'working' : 'idle'} /> : <Icon name="chat" />}<span className="grow cut">{t.title || 'New chat'}</span><span className="muted small">{ago(t.updated)}</span></a><ThreadMenu t={t} name={agentOf(me, t.agentId)?.name} /></li>)}</ul></section>}
    {(open === 'name' || open === 'how') && <Sheet title={open === 'name' ? 'Rename project' : 'Instructions'} width={open === 'name' ? 440 : 560} onClose={() => setOpen('')}><Form onSend={async (f) => { await patch(`projects/${id}`, f); await p.reload(); setOpen(''); }}>{(wait) => <>{open === 'name' ? <Field label="Name" name="name" defaultValue={d.name} required maxLength={80} autoFocus autoComplete="off" /> : <Area name="instructions" rows={8} autoFocus aria-label="Instructions" defaultValue={d.instructions} maxLength={8000} placeholder="Tone, goals, facts to keep in mind" />}<div className="ends"><Btn main disabled={wait}>Save</Btn></div></>}</Form></Sheet>}
    {open === 'gone' && <Sure title={`Delete ${d.name}?`} text="The chats stay, without this project." yes="Delete" onClose={() => setOpen('')} onYes={async () => { await del(`projects/${id}`); go('/projects', { replace: true }); }} />}</>}</Loaded></Page>;
}
