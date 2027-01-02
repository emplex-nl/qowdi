import { useEffect, useState } from 'react';
import { ago, attempt, complain, del, get, go, loadMe, patch, post, tell, useLoad, useStore } from './lib.js';
import { Area, both, Btn, Check, Do, Empty, Field, Form, IconButton, Loaded, Page, Part, Row, Sheet, Skeleton, Sub, Sure, Text, Tick } from './ui.jsx';
import { Account } from './Account.jsx';
import { Models } from './Models.jsx';
import { Memory } from './Memory.jsx';
import { Plugins } from './Plugins.jsx';
import { Mailboxes } from './Mailboxes.jsx';
import { Appearance } from './Appearance.jsx';
export { signOut } from './Account.jsx';

const TABS = [['models', 'Models'], ['plugins', 'Plugins'], ['mcp', 'MCP'], ['mailboxes', 'Mailboxes'], ['skills', 'Skills'], ['memory', 'Memory'], ['github', 'GitHub'], ['appearance', 'Appearance'], ['notifications', 'Notifications'], ['security', 'Account'], ['log', 'Log']];
const WAS = { connectors: 'mcp', phone: 'security', devices: 'security', account: 'security' }; // addresses from before, and the ones people guess
export const Settings = ({ tab = 'models' }) => { const at = WAS[tab] || tab; const Tab = { models: Models, plugins: Plugins, mcp: Mcp, mailboxes: Mailboxes, skills: Skills, memory: Memory, github: GitHub, appearance: Appearance, notifications: Push, security: Account, log: Log }[at]; return <Page full title="Settings" sub={<Sub base="/settings" items={TABS} at={at} label="Settings" />}>{Tab ? <Tab key={at} /> : <Empty icon="search" title="This page is not there"><Btn type="button" href="/settings/models">All settings</Btn></Empty>}</Page>; };

const ACCESS = { open: 'No account needed', login: 'Sign in', token: 'Token' };
function Mcp() {
  const mine = useLoad('connectors'); const cat = useLoad('catalog'); const [own, setOwn] = useState(null); const [q, setQ] = useState('');
  useEffect(() => { const r = location.search.slice(1); if (r) { r === 'connected' ? tell('Connected') : complain('Signing in did not work. Try again.'); history.replaceState(history.state, '', location.pathname); } }, []);
  const add = async (b) => { const r = await post('connectors', b); if (r.signIn) location.href = r.signIn; else { await mine.reload(); setOwn(null); tell('Connected'); } };
  const change = (x, b) => attempt(async () => { await patch(`connectors/${x.id}`, b); await mine.reload(); });
  return <><Loaded of={both(mine, cat)} rows={5} title end page>{([l, c]) => { const left = c.connectors.filter((x) => !l.some((m) => m.url === x.url)); const hit = left.filter((x) => `${x.name} ${x.about}`.toLowerCase().includes(q.trim().toLowerCase())); return <>
    {!!l.length && <Part title="Connected"><ul className="list">{l.map((x) => <li key={x.id} className="row wrap"><div className="grow"><Tick title={x.name} text={`${x.tools.length} ${x.tools.length === 1 ? 'tool' : 'tools'}`} checked={x.enabled} onChange={(enabled) => change(x, { enabled })} /></div>{x.tools.some((t) => t.read) && <Check checked={x.free} onChange={(free) => change(x, { free })}>Read without asking</Check>}<IconButton icon="trash" label={`Disconnect ${x.name}`} onClick={() => attempt(async () => { await del(`connectors/${x.id}`); await mine.reload(); })} /></li>)}</ul></Part>}
    <Part title={l.length ? 'Add a server' : 'Connect a server'} text={l.length ? '' : 'MCP servers give your agents tools of other services.'} action={<Btn type="button" onClick={() => setOwn({ name: '', url: '', access: 'own' })}>Your own</Btn>}>{left.length > 6 && <Text type="search" aria-label="Search MCP servers" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />}
      {hit.length ? <ul className="list">{hit.map((x) => <Row key={x.name} name={x.name} text={`${x.about} · ${ACCESS[x.access]}`}>{x.access === 'token' ? <Btn type="button" aria-label={`Connect ${x.name}`} onClick={() => setOwn(x)}>Connect</Btn> : <Do aria-label={`Connect ${x.name}`} busy="Connecting…" act={() => add(x)}>Connect</Do>}</Row>)}</ul> : <p className="muted">{q ? 'No server matches. You can add it with its address.' : 'You have connected every server in this list.'}</p>}</Part></>; }}</Loaded>
    {own && <Sheet title={own.name || 'Your own MCP server'} onClose={() => setOwn(null)} width={480}><Form onSend={(f) => add({ ...own, ...f })}>{(busy) => <>{own.access === 'own' && <><Field label="Name" name="name" required /><Field label="Address" name="url" type="url" required placeholder="https://example.com/mcp" /></>}<Field label={own.access === 'own' ? 'Token (optional)' : 'Token'} name="token" type="password" autoComplete="off" required={own.access === 'token'} /><div className="ends"><Btn type="button" onClick={() => setOwn(null)}>Cancel</Btn><Btn main loading={busy}>Connect</Btn></div></>}</Form></Sheet>}</>;
}

function GitHub() {
  const on = useStore((s) => s.me.status.github); const hub = useLoad(on ? 'github' : null, ['status']); const [open, setOpen] = useState(''); const close = () => setOpen('');
  const sheet = <>{open === 'token' && <Sheet title="Connect GitHub" onClose={close} width={480}><Form onSend={async (f) => { await patch('settings', { githubToken: f.token.trim() }); await loadMe(); hub.reload(); close(); tell('GitHub connected'); }}>{(busy) => <><Field label="Access token" name="token" type="password" autoComplete="off" required placeholder="github_pat_…" /><p className="muted small"><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Create a fine-grained token</a> with read and write access to Contents, Pull requests and Administration, which new repositories need.</p><div className="ends"><Btn type="button" onClick={close}>Cancel</Btn><Btn main loading={busy}>Connect</Btn></div></>}</Form></Sheet>}
    {open === 'drop' && <Sure title="Disconnect GitHub?" text="Sessions on the server can no longer open pull requests." yes="Disconnect" onClose={close} onYes={async () => { await patch('settings', { githubToken: '' }); await loadMe(); }} />}</>;
  const enter = <Btn type="button" main aria-haspopup="dialog" onClick={() => setOpen('token')}>Connect GitHub</Btn>;
  if (!on) return <><Empty icon="pr" title="Work on your own repositories" text="Sessions on the server can then open pull requests and push new projects.">{enter}</Empty>{sheet}</>;
  if (hub.error && !hub.data) return <><Empty role="alert" icon="away" title={hub.error.message}><Btn type="button" onClick={hub.reload}>Try again</Btn><Btn type="button" onClick={() => setOpen('token')}>Use another token</Btn></Empty>{sheet}</>;
  return <>{hub.data ? <><Part title="Account"><ul className="list"><Row name={hub.data.login} text={`${hub.data.repos.length} ${hub.data.repos.length === 1 ? 'repository' : 'repositories'}`}><Btn type="button" onClick={() => setOpen('drop')}>Disconnect</Btn></Row></ul></Part><Repos list={hub.data.repos} /></> : <><Skeleton title rows={1} end /><Skeleton title rows={5} /></>}{sheet}</>;
}
function Repos({ list }) {
  const [q, setQ] = useState(''); const [all, setAll] = useState(false); const found = list.filter((r) => `${r.name} ${r.about || ''}`.toLowerCase().includes(q.trim().toLowerCase())); const shown = all || q ? found : found.slice(0, 30);
  return <Part title="Repositories">{list.length > 8 && <Text type="search" aria-label="Search repositories" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />}
    {found.length ? <ul className="list">{shown.map((r) => <Row key={r.name} name={<a href={r.url || `https://github.com/${r.name}`} target="_blank" rel="noreferrer">{r.name}</a>} text={r.about}><span className="muted small">{[r.private ? 'Private' : 'Public', r.archived && 'Archived', r.write === false && 'Read only'].filter(Boolean).join(' · ')}</span></Row>)}</ul> : <p className="muted">{q ? 'No repository matches.' : 'This token has no access to a repository yet.'}</p>}
    {shown.length < found.length && <div><Btn type="button" onClick={() => setAll(true)}>Show all {found.length}</Btn></div>}</Part>;
}

function Skills() {
  const mine = useLoad('skills'); const cat = useLoad('catalog'); const [edit, setEdit] = useState(null); const fresh = <Btn type="button" onClick={() => setEdit({ name: '', description: '', instructions: '' })}>New skill</Btn>;
  return <><Loaded of={both(mine, cat)} rows={5} title end page>{([l, c]) => { const left = c.skills.filter((s) => !l.some((m) => m.name === s.name)); if (!l.length && !left.length) return <Empty icon="file" title="Teach your agents how you work" text="A skill is a set of steps. Type $ in a chat to use one.">{fresh}</Empty>; return <>
    <Part title="Your skills" text={<>Type <code>$</code> in a chat to use one</>} action={fresh}>{!!l.length && <ul className="list">{l.map((s) => <Row key={s.id} name={s.name} text={s.description}><Btn type="button" aria-label={`Edit ${s.name}`} onClick={() => setEdit(s)}>Edit</Btn><IconButton icon="trash" label={`Delete ${s.name}`} onClick={() => attempt(async () => { await del(`skills/${s.id}`); await mine.reload(); })} /></Row>)}</ul>}</Part>
    {!!left.length && <Part title="Library"><ul className="list">{left.map((s) => <Row key={s.name} name={s.name} text={s.description}><Do aria-label={`Add ${s.name}`} act={async () => { await post('skills', s); await mine.reload(); }}>Add</Do></Row>)}</ul></Part>}</>; }}</Loaded>
    {edit && <Sheet title={edit.id ? edit.name : 'New skill'} onClose={() => setEdit(null)}><Form onSend={async (f) => { await post('skills', { ...edit, ...f }); await mine.reload(); setEdit(null); }}>{(busy) => <>{!edit.id && <Field label="Name" name="name" required maxLength={40} placeholder="weekly-report" />}<Field label="When to use it" name="description" maxLength={200} defaultValue={edit.description} /><Field label="Steps"><Area name="instructions" rows={9} required maxLength={12000} defaultValue={edit.instructions} /></Field><div className="ends"><Btn type="button" onClick={() => setEdit(null)}>Cancel</Btn><Btn main loading={busy}>Save</Btn></div></>}</Form></Sheet>}</>;
}

function Push() {
  if (window.qowdiApp) return <Empty icon="bell" title="Hear from your agents" text={window.qowdiApp === 'mac' ? 'You choose what you hear in System Settings, Notifications.' : 'You hear from them while the app is open. Add Qowdi to your home screen from Safari to hear from them at any time.'} />;
  return <WebPush />;
}
function WebPush() {
  const can = 'serviceWorker' in navigator && 'PushManager' in window && isSecureContext; const [on, setOn] = useState(null); const blocked = can && Notification.permission === 'denied';
  useEffect(() => { if (can) navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setOn(!!s)).catch(() => setOn(false)); }, [can]);
  const iphone = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
  const turn = async () => { const r = await navigator.serviceWorker.ready; if (on) { await (await r.pushManager.getSubscription())?.unsubscribe(); setOn(false); return; } if (await Notification.requestPermission() !== 'granted') { setOn(false); throw new Error('Notifications are blocked for this site. Allow them in your browser settings.'); } const { key } = await get('push'); const sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); await post('push', sub.toJSON()); setOn(true); };
  const text = iphone ? 'In Safari, tap Share and then Add to Home Screen. Open Qowdi from there to turn them on.' : !can ? 'Notifications need a secure (https) address. You find one under Account.' : blocked ? 'Your browser blocks them for this site. Allow them in its settings and come back.' : on ? 'You hear it when a task is done or needs your okay.' : 'Know when a task is done or needs your okay, also when Qowdi is closed.';
  return <Empty icon="bell" title={on ? 'Notifications are on for this device' : 'Notifications on this device'} text={text}>{!iphone && !can ? <Btn type="button" href="/settings/security">Open Account</Btn> : !iphone && !blocked && <Do main={!on} disabled={on === null} act={turn}>{on ? 'Turn off' : 'Turn on'}</Do>}</Empty>;
}

const DID = { done: 'Done', failed: 'Failed', refused: 'Declined', waiting: 'Waiting for you', running: 'Running', stopped: 'Stopped', declined: 'Declined' };
function Log() {
  const list = useLoad('audit', ['threads']);
  return <Loaded of={list} rows={7} title page>{(l) => l.length ? <Part title="What your agents did"><ul className="list">{l.map((a) => <li key={a.id} className="row"><span className="tx"><span className="t cut"><a href={`/chat/${a.threadId}`}>{a.title}</a></span><span className="d">{a.agent || 'Deleted agent'} · {a.access === 'read' || a.access === 'safe' ? 'Read' : 'Change'} · {ago(a.created)}</span></span><span className={a.status === 'failed' ? 'bad small' : 'muted small'}>{DID[a.status] || a.status}</span></li>)}</ul></Part> : <Empty icon="history" title="Nothing has happened yet" text="Everything your agents do with a tool shows here."><Btn type="button" onClick={() => go('/')}>New chat</Btn></Empty>}</Loaded>;
}
