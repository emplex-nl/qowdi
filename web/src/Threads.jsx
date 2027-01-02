import { useState } from 'react';
import { handheld, Scan } from './Apps.jsx';
import { attempt, del, get, go, last, patch, post, saveFile, useLoad } from './lib.js';
import { Logo, nameOf } from './providers.jsx';
import { Btn, Do, Field, Form, Icon, Loaded, More, Sheet, Sure } from './ui.jsx';

const FROM = { terminal: 'Terminal', mac: 'Mac app', iphone: 'iPhone app', phone: 'Phone', web: 'Web', api: 'API', automation: 'Automation' };
export const folderOf = (t) => t.place === 'cloud' ? t.repo || 'New project' : t.cwd?.split('/').at(-1);
// Who works in a session and where, and for one on the server where it was started. A session on a computer needs that computer.
export const Where = ({ t, long }) => { const away = t.place === 'device' && !t.online; const words = t.place === 'cloud' ? [long && 'Server', folderOf(t), long && t.repo && t.branch, `from ${[FROM[t.origin] || 'Web', t.device].filter(Boolean).join(' on ')}`] : t.place === 'device' ? [long && t.device, folderOf(t), !long && t.device, away && 'Offline'] : [t.host, folderOf(t)];
  return <span className="where">{t.provider ? <Logo of={t.provider} size={13} /> : <Icon name="laptop" size={13} />}{!long && t.provider && <span className="sr">{nameOf(t.provider)}</span>}<span className="cut">{[long && nameOf(t.provider), ...words].filter(Boolean).join(' · ')}</span></span>; };

// The whole conversation as a Markdown file
export async function exportChat(t, name) {
  const { messages } = await get(`threads/${t.id}`); const title = t.title || 'Chat';
  const body = messages.map((m) => `## ${m.role === 'user' ? 'You' : name}\n\n${m.role === 'user' || !m.steps ? m.content : m.steps.map((s) => s.text).filter(Boolean).join('\n\n')}`).join('\n\n');
  saveFile(`${title.replace(/[^\w .-]/g, '').trim() || 'chat'}.md`, `# ${title}\n\n${body}\n`, 'text/markdown');
}

function Move({ t, onClose }) {
  const list = useLoad('projects', ['projects']); const put = async (project) => { await patch(`threads/${t.id}`, { project }); onClose(); };
  return <Sheet title="Move to project" onClose={onClose} width={440}><Loaded of={list}>{(l) => <ul className="list flat">{l.map((p) => <li key={p.id}><button type="button" className="item" aria-current={p.id === t.project || undefined} onClick={() => attempt(() => put(p.id))}><Icon name="folder" /><span className="grow cut">{p.name}</span>{p.id === t.project && <span className="muted small">Here now</span>}</button></li>)}</ul>}</Loaded>
    <Form className="row" onSend={async (f) => put((await post('projects', f)).id)}><Field label="New project" name="name" required maxLength={80} autoComplete="off" /><Btn>Create</Btn></Form>{t.project && <Do variant="text" act={() => put('')}>Take out of the project</Do>}</Sheet>;
}
export function ThreadMenu({ t, name, extra = [], children }) {
  const [open, setOpen] = useState(''); const code = t.kind === 'code'; const word = code ? 'session' : 'chat'; const bot = t.agentId && !code; /* A chat with an agent belongs to that agent: it has no name or project to change. */ const close = () => setOpen('');
  const gone = async () => { await del(`threads/${t.id}`); const side = code ? 'code' : 'chat'; if (last[side].endsWith(`/${t.id}`)) last[side] = code ? '/code' : '/'; if (location.pathname === `/${code ? 'code' : 'chat'}/${t.id}`) go(code ? '/code' : t.agentId ? `/chat/new/${t.agentId}` : '/', { replace: true }); };
  return <><More label={`Options for ${t.title || `new ${word}`}`} items={() => [...(typeof extra === 'function' ? extra() : extra), !bot && [t.pinned ? 'unpin' : 'pin', t.pinned ? 'Unpin' : 'Pin', () => attempt(() => patch(`threads/${t.id}`, { pinned: !t.pinned }))], !bot && ['edit', 'Rename', () => setOpen('name')], code && !handheld && ['phone', 'Continue on phone', () => setOpen('phone')], !code && !bot && ['folder', 'Move to project', () => setOpen('move')], ['download', 'Export', () => attempt(() => exportChat(t, name))], '-', ['trash', 'Delete', () => setOpen('gone'), true]]}>{children}</More>
    {open === 'name' && <Sheet title={`Rename ${word}`} onClose={close} width={440}><Form onSend={async (f) => { await patch(`threads/${t.id}`, f); close(); }}>{(busy) => <><Field label="Name" name="title" defaultValue={t.title} required maxLength={120} autoFocus autoComplete="off" /><div className="ends"><Btn main disabled={busy}>Save</Btn></div></>}</Form></Sheet>}
    {open === 'phone' && <Sheet title="Continue on phone" onClose={close} width={440}><Scan path={`/code/${t.id}`} /></Sheet>}
    {open === 'move' && <Move t={t} onClose={close} />}
    {open === 'gone' && <Sure title={`Delete this ${word}?`} text={!code ? 'You cannot undo this.' : t.place === 'cloud' ? t.repo ? 'The sandbox is deleted too. What is on GitHub stays.' : 'The project in its sandbox is deleted too. Download it first if you want to keep it.' : 'Your files stay as they are.'} yes="Delete" onClose={close} onYes={gone} />}</>;
}
