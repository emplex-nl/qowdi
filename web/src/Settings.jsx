import { useEffect, useState } from 'react';
import { renderSVG } from 'uqr';
import { ago, attempt, del, get, loadMe, patch, post, store, tell, useLoad, useStore } from './lib.js';
import { Area, Btn, Check, Choices, Choose, Do, Field, Form, IconButton, Loaded, Nothing, Page, Sheet, Sub, Sure, Text, Tick } from './ui.jsx';
import { Live } from './Live.jsx';
import { Advanced, firstPlace, Pick, Places } from './Models.jsx';
import { Library } from './Library.jsx';
import { CLOUDS, isCloud, isPartner, keyed, kindOf, Logo, nameOf, placesOf, PROVIDERS } from './providers.jsx';
import { Missing } from './Install.jsx';
import { Memories } from './Agents.jsx';
import { Plugins } from './Plugins.jsx';
import { Mailboxes } from './Mailboxes.jsx';
import { Appearance } from './Appearance.jsx';

const TABS = [['models', 'Models'], ['plugins', 'Plugins'], ['mcp', 'MCP'], ['mailboxes', 'Mailboxes'], ['skills', 'Skills'], ['memory', 'Memory'], ['github', 'GitHub'], ['phone', 'Devices'], ['appearance', 'Appearance'], ['notifications', 'Notifications'], ['security', 'Account'], ['log', 'Log']];
export const Settings = ({ tab = 'models' }) => <Page full title="Settings" sub={<Sub base="/settings" items={TABS} at={tab === 'connectors' ? 'mcp' : tab} label="Settings" />}>{{ models: <Models />, plugins: <Plugins />, mcp: <Mcp />, mailboxes: <Mailboxes />, connectors: <Mcp />, skills: <Skills />, memory: <Memory />, github: <GitHub />, phone: <Phone />, appearance: <Appearance />, notifications: <Push />, security: <Security />, log: <Log /> }[tab] || <Nothing>Page not found</Nothing>}</Page>;

const JOBS = [['chat', 'Chat'], ['image', 'Images'], ['speech', 'Voice'], ['transcribe', 'Dictation']];
function Models() {
  const s = useStore((x) => x.me.status); const [pick, setPick] = useState(null); const [key, setKey] = useState(''); const [drop, setDrop] = useState('');
  const choose = (k) => attempt(async () => { const engine = isPartner(k) && !k.includes('@') && k !== kindOf(s.partner) ? firstPlace(s, k) : k; if (isCloud(engine) && !keyed(s, engine)) return setKey(engine); await patch('settings', engine === 'local' || isCloud(engine) ? { engine, partner: '' } : { partner: engine }); await loadMe(); }, undefined);
  // Claude, Codex and OpenCode are one choice each; where they run comes after it.
  const who = kindOf(s.partner); const others = Object.keys(PROVIDERS).filter((k) => isPartner(k) && placesOf(s, k, s.partner, s.partnerOn).length).map((k) => [k, nameOf(k), placesOf(s, k, s.partner, s.partnerOn).every((x) => x.off) ? 'Not available now' : `Your own ${nameOf(k)} account`]); const own = !s.partner && s.engine === 'local';
  const awake = Object.values(s.state.ready).some(Boolean);
  const memory = <section><div className="row"><h2 className="grow">Memory</h2>{awake && <Do busy="Freeing…" act={async () => { await post('memory/free'); await loadMe(); }}>Free up now</Do>}</div><Choices label="Memory" value={s.memory} onChange={(memory) => attempt(async () => { await patch('settings', { memory }); await loadMe(); }, undefined)} options={[['full', 'Always ready', 'Full speed. The model stays in memory.'], ['balanced', 'Balanced', 'Full speed. Leaves memory after 10 minutes without use.'], ['low', 'Low', s.shrinks ? 'About a third of the memory at half the speed or less. Leaves after 5 minutes.' : 'Leaves memory after 5 minutes without use.']]} /></section>;
  const cloud = (e) => <section key={e}><h2>{nameOf(e)}</h2><ul className="list"><li className="row"><span className="grow">Key<br /><span className="muted small">{keyed(s, e) ? 'Saved' : 'None'}</span></span>{keyed(s, e) && <Btn type="button"  onClick={() => setDrop(e)}>Remove</Btn>}<Btn type="button"  onClick={() => setKey(e)}>{keyed(s, e) ? 'Replace' : 'Add key'}</Btn></li>
      {keyed(s, e) && (s.engine === e || s.advanced) && JOBS.map(([k, n]) => <li key={k} className="row"><span className="grow" style={{ minWidth: 0 }}>{n}<br /><span className="muted small cut" style={{ display: 'block' }}>{s.models[e]?.[k] || 'None chosen'}</span></span><Btn type="button"  aria-label={`Change model for ${n.toLowerCase()}`} onClick={() => setPick([k, n, e])}>Change</Btn></li>)}{e === 'openrouter' && <Live />}</ul></section>;
  const shown = (e) => keyed(s, e) || (!s.partner && s.engine === e); const spare = Object.keys(CLOUDS).filter((e) => !shown(e));
  return <><section><h2>Run models on</h2><Choices label="Run models on" value={who || s.engine} onChange={choose} options={[['local', 'Local models', s.state.installed.chat ? 'On your server, private and free' : 'No model installed yet'], ['openrouter', 'OpenRouter', 'Larger models, paid per use. Messages leave your server.'], ['venice', 'Venice', 'Larger models, paid per use. Many keep nothing of what you send.'], ...others].map(([k, n, d]) => [k, <span className="where"><Logo of={k} size={16} />{n}</span>, d])} />{!!s.partner && <Places status={s} kind={who} value={s.partner} on={s.partnerOn} onChange={choose} />}{!!s.partner && !s.advanced && <p className="muted small">{nameOf(s.partner)} answers your chats and new code sessions. Agents, calls and automations use {isCloud(s.engine) ? nameOf(s.engine) : 'the models on your server'}.</p>}</section>
    {!!s.partner && <Partner key={s.partner} name={nameOf(s.partner)} />}<Advanced />{Object.keys(CLOUDS).filter(shown).map(cloud)}
    {!!spare.length && <section><h2>Other services</h2><ul className="list">{spare.map((e) => <li key={e} className="row"><Logo of={e} /><span className="grow">{nameOf(e)}<br /><span className="muted small">For one part only, such as pictures</span></span><Btn type="button" aria-label={`Add ${CLOUDS[e].a}`} onClick={() => setKey(e)}>Add key</Btn></li>)}</ul></section>}
    {!s.state.installed.chat && <Missing />}{(s.state.installed.chat || s.library?.length > 0) && <Library />}{s.state.installed.chat && own && <Missing rest />}{(own || s.advanced) && memory}
    {pick && <Pick engine={pick[2]} kind={pick[0]} title={pick[1]} now={s.models[pick[2]]?.[pick[0]]} onClose={() => setPick(null)} onPick={(m) => attempt(async () => { await patch('settings', { [pick[2]]: { [pick[0]]: m.id, ...(pick[0] === 'speech' && m.voices?.[0] && { voice: m.voices[0] }) } }); await loadMe(); setPick(null); }, 'Model changed')} />}
    {key && <Sheet title={`${nameOf(key)} key`} onClose={() => setKey('')}><p className="muted">Create one at <a href={CLOUDS[key].url} target="_blank" rel="noreferrer">{CLOUDS[key].site}</a>.</p><Form onSend={async (f) => { await patch('settings', { [CLOUDS[key].send]: f.key.trim() }); await loadMe(); setKey(''); tell('Key saved'); }}>{(busy) => <><Field label="Key" name="key" type="password" autoComplete="off" required autoFocus placeholder={CLOUDS[key].like} /><div className="ends"><Btn main disabled={busy}>Save key</Btn></div></>}</Form></Sheet>}
    {drop && <Sure title={`Remove the ${nameOf(drop)} key?`} text={s.engine === drop ? 'Qowdi switches back to local models.' : `What you set to ${nameOf(drop)} stops until you add a key again.`} yes="Remove" onClose={() => setDrop('')} onYes={async () => { if (s.engine === drop) await patch('settings', { engine: 'local' }); await patch('settings', { [CLOUDS[drop].send]: '' }); await loadMe(); }} />}</>;
}

// What Claude, Codex or OpenCode offers comes from the program itself
function Partner({ name }) {
  const of = useLoad('partner/models'); const save = (b) => attempt(async () => { await patch('settings', b); await of.reload(); }, 'Changed');
  const Row = ({ label, now, all, field }) => !!all.length && <li className="row"><span className="grow">{label}{all.find((x) => x.id === now)?.about && <span className="muted small lines">{all.find((x) => x.id === now).about}</span>}</span><Choose label={label} style={{ width: 'min(50%, 240px)', flex: 'none' }} value={now} popupMatchSelectWidth={false} placement="bottomRight" onChange={(v) => save({ [field]: v })} options={all.map((x) => [x.id, x.name || x.id])} /></li>;
  return <section><h2>{name}</h2><Loaded of={of}>{(d) => d.models.length + d.efforts.length ? <ul className="list">{Row({ label: 'Model', now: d.model, all: d.models, field: 'partnerModel' })}{Row({ label: 'Thinking', now: d.effort, all: d.efforts, field: 'partnerEffort' })}</ul> : <p className="muted">{name} chooses the model itself.</p>}</Loaded></section>;
}

const ACCESS = { open: 'No account needed', login: 'Sign in', token: 'Token' };
function Mcp() {
  const mine = useLoad('connectors'); const cat = useLoad('catalog'); const [own, setOwn] = useState(null); const [q, setQ] = useState('');
  useEffect(() => { const r = location.search.slice(1); if (r) { tell(r === 'connected' ? 'Connected' : 'Signing in did not work. Try again.'); history.replaceState(history.state, '', location.pathname); } }, []);
  const add = async (b) => { const r = await post('connectors', b); if (r.signIn) location.href = r.signIn; else { await mine.reload(); setOwn(null); tell('Connected'); } };
  return <>    <Loaded of={mine}>{(l) => !!l.length && <section><h2>Connected</h2><ul className="list">{l.map((x) => <li key={x.id} className="row"><div className="grow"><Tick title={x.name} text={`${x.tools.length} tools`} checked={x.enabled} onChange={(on) => attempt(async () => { await patch(`connectors/${x.id}`, { enabled: on }); mine.reload(); })} /></div>{x.tools.some((t) => t.read) && <Check checked={x.free} onChange={(on) => attempt(async () => { await patch(`connectors/${x.id}`, { free: on }); mine.reload(); })}>Read without asking</Check>}<IconButton icon="trash" label={`Disconnect ${x.name}`} onClick={() => attempt(async () => { await del(`connectors/${x.id}`); mine.reload(); })} /></li>)}</ul></section>}</Loaded>
    <section><div className="row"><h2 className="grow">Add a server</h2><Btn type="button" onClick={() => setOwn({ name: '', url: '', access: 'own' })}>Custom</Btn></div><Loaded of={cat}>{(c) => <><Text type="search" aria-label="Search MCP servers" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /><ul className="list">{c.connectors.filter((x) => !mine.data?.some((m) => m.url === x.url) && `${x.name} ${x.about}`.toLowerCase().includes(q.toLowerCase())).map((x) => <li key={x.name} className="row"><span className="grow">{x.name}<br /><span className="muted small">{x.about} · {ACCESS[x.access]}</span></span>{x.access === 'token' ? <Btn type="button"  onClick={() => setOwn(x)}>Connect</Btn> : <Do busy="Connecting…" act={() => add(x)}>Connect</Do>}</li>)}</ul></>}</Loaded></section>
    {own && <Sheet title={own.name || 'Custom MCP server'} onClose={() => setOwn(null)}><Form onSend={(f) => add({ ...own, ...f })}>{(busy) => <>{own.access === 'own' && <><Field label="Name" name="name" required /><Field label="URL" name="url" type="url" required placeholder="https://example.com/mcp" /></>}<Field label={own.access === 'own' ? 'Token (optional)' : 'Token'} name="token" type="password" autoComplete="off" required={own.access === 'token'} /><div className="ends"><Btn main disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</Btn></div></>}</Form></Sheet>}</>;
}
function Memory() {
  const me = useStore((s) => s.me);
  return <><p className="muted small">What Qowdi remembers for your chats. Every agent has a memory of its own.</p><Memories id={me.plain.id} /></>;
}
function GitHub() {
  const on = useStore((s) => s.me.status.github); const hub = useLoad(on ? 'github' : null, ['status']); const [drop, setDrop] = useState(false);
  const form = <Form onSend={async (f, el) => { await patch('settings', { githubToken: f.token.trim() }); el.reset(); await loadMe(); hub.reload(); tell('GitHub connected'); }}>{(busy) => <><Field label="Access token" name="token" type="password" autoComplete="off" required placeholder="github_pat_…" /><p className="muted small"><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Create a fine-grained token</a> with read and write access to Contents, Pull requests and Administration, which new repositories need.</p><div><Btn main loading={busy}>Connect</Btn></div></>}</Form>;
  if (!on) return <section className="stack"><div><h2>Connect GitHub</h2><p className="muted">Sessions on the server work on your repositories, open pull requests and push new projects.</p></div>{form}</section>;
  return <><section><h2>GitHub</h2><Loaded of={hub}>{(h) => <ul className="list"><li className="row"><span className="tx"><span className="t">{h.login}</span><span className="d">{h.repos.length} {h.repos.length === 1 ? 'repository' : 'repositories'}</span></span><Btn type="button" onClick={() => setDrop(true)}>Disconnect</Btn></li></ul>}</Loaded></section>{hub.data && <Repos list={hub.data.repos} />}{hub.error && form}
    {drop && <Sure title="Disconnect GitHub?" text="Sessions on the server can no longer open pull requests." yes="Disconnect" onClose={() => setDrop(false)} onYes={async () => { await patch('settings', { githubToken: '' }); await loadMe(); }} />}</>;
}
function Repos({ list }) {
  const [q, setQ] = useState(''); const [all, setAll] = useState(false); const found = list.filter((r) => `${r.name} ${r.about || ''}`.toLowerCase().includes(q.trim().toLowerCase())); const shown = all || q ? found : found.slice(0, 30);
  return <section><h2>Repositories</h2>{list.length > 8 && <Text type="search" aria-label="Search repositories" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />}
    {found.length ? <ul className="list">{shown.map((r) => <li key={r.name} className="row"><span className="grow" style={{ minWidth: 0 }}><a href={r.url || `https://github.com/${r.name}`} target="_blank" rel="noreferrer">{r.name}</a>{r.about && <><br /><span className="muted small">{r.about}</span></>}</span><span className="muted small">{[r.private ? 'Private' : 'Public', r.archived && 'Archived', r.write === false && 'Read only'].filter(Boolean).join(' · ')}</span></li>)}</ul> : <p className="muted">{q ? 'No repository matches.' : 'This token has no access to a repository yet.'}</p>}
    {shown.length < found.length && <div><Btn type="button" onClick={() => setAll(true)}>Show all {found.length}</Btn></div>}</section>;
}
function Skills() {
  const mine = useLoad('skills'); const cat = useLoad('catalog'); const [edit, setEdit] = useState(null);
  return <><div className="row"><p className="muted grow">Type <code>$</code> in a chat to use a skill</p><Btn type="button" main onClick={() => setEdit({ name: '', description: '', instructions: '' })}>New skill</Btn></div>
    <Loaded of={mine}>{(l) => !!l.length && <section><h2>Yours</h2><ul className="list">{l.map((s) => <li key={s.id} className="row"><span className="grow">{s.name}<br /><span className="muted small">{s.description}</span></span><Btn type="button"  onClick={() => setEdit(s)}>Edit</Btn><IconButton icon="trash" label={`Delete ${s.name}`} onClick={() => attempt(async () => { await del(`skills/${s.id}`); mine.reload(); })} /></li>)}</ul></section>}</Loaded>
    <Loaded of={cat}>{(c) => { const l = c.skills.filter((s) => !mine.data?.some((m) => m.name === s.name)); return !!l.length && <section><h2>Library</h2><ul className="list">{l.map((s) => <li key={s.name} className="row"><span className="grow">{s.name}<br /><span className="muted small">{s.description}</span></span><Do act={async () => { await post('skills', s); await mine.reload(); }}>Add</Do></li>)}</ul></section>; }}</Loaded>
    {edit && <Sheet title={edit.id ? edit.name : 'New skill'} onClose={() => setEdit(null)}><Form onSend={async (f) => { await post('skills', { ...edit, ...f }); await mine.reload(); setEdit(null); }}>{(busy) => <>{!edit.id && <Field label="Name" name="name" required maxLength={40} placeholder="weekly-report" />}<Field label="When to use it" name="description" maxLength={200} defaultValue={edit.description} /><Field label="Steps"><Area name="instructions" rows={9} required maxLength={12000} defaultValue={edit.instructions} /></Field><div className="ends"><Btn main disabled={busy}>Save</Btn></div></>}</Form></Sheet>}</>;
}
// The code goes straight from this screen to the camera. It holds the address and which certificate to trust, never a password.
function Phone() {
  const r = useLoad('devices');
  return <Loaded of={r}>{(d) => <><section><Tick title="Allow other devices" text="On your Wi-Fi, after signing in" checked={d.on} onChange={() => attempt(async () => { await patch('settings', { lan: !d.on }); await r.reload(); })} /></section>
    {d.links.map((l) => <section key={l.url} className="stack"><h2>iPhone app</h2><p className="muted">Scan with the camera</p><img className="qr" alt="Code that connects the Qowdi iPhone app" src={`data:image/svg+xml,${encodeURIComponent(renderSVG(l.app, { border: 2 }))}`} /><h2>Browser</h2><p><a href={l.url}>{l.url}</a></p><details><summary className="muted small">Certificate fingerprint</summary><code className="print">{d.fingerprint}</code></details></section>)}
    {d.hosts.map((h) => <section key={h}><h2>Remote</h2><p><a href={h}>{h}</a></p></section>)}</>}</Loaded>;
}
function Push() {
  if (window.qowdiApp) return <section className="stack"><h2>Notifications on this device</h2><p>{window.qowdiApp === 'mac' ? 'Manage these in System Settings, Notifications.' : 'Shown while the app is open. Add Qowdi to your home screen from Safari to get them at any time.'}</p></section>;
  return <WebPush />;
}
function WebPush() {
  const can = 'serviceWorker' in navigator && 'PushManager' in window && isSecureContext; const [on, setOn] = useState(null);
  useEffect(() => { if (can) navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setOn(!!s)); }, [can]);
  const iphone = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
  return <section className="stack"><h2>Notifications on this device</h2><p className="muted">When a task finishes or needs your okay</p>    {iphone ? <p>In Safari, tap Share, then Add to Home Screen. Open Qowdi from there to turn on notifications.</p> : !can ? <p>Notifications need a secure (https) address.</p>
      : <div><Do main={!on} disabled={on === null} act={async () => { const r = await navigator.serviceWorker.ready; if (on) { await (await r.pushManager.getSubscription())?.unsubscribe(); setOn(false); return; } if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in your browser settings.'); const { key } = await get('push'); const sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); await post('push', sub.toJSON()); setOn(true); }}>{on ? 'Turn off' : 'Turn on'}</Do></div>}</section>;
}
export const signOut = () => attempt(async () => { await post('sign-out'); store.set({ me: null, door: 'in' }); history.replaceState(null, '', '/'); });
function Security() {
  const me = useStore((s) => s.me.user); const list = useLoad('sessions'); const [drop, setDrop] = useState(false);
  return <><section><h2>{me.name}</h2><p className="muted">{me.email}</p></section><section className="stack"><h2>Change password</h2><Form onSend={async (f, el) => { await post('password', f); el.reset(); list.reload(); tell('Password changed'); }}>{(busy) => <><input type="email" value={me.email} readOnly hidden autoComplete="username" /><Field label="Current password" name="current" type="password" autoComplete="current-password" required /><Field label="New password" hint="At least 8 characters" name="next" type="password" autoComplete="new-password" minLength={8} required /><div><Btn main disabled={busy}>Change password</Btn></div></>}</Form></section>
    <section><h2>Signed-in devices</h2><Loaded of={list}>{(l) => <ul className="list">{l.map((s) => <li key={s.id} className="row"><span className="grow">{device(s.label)}<br /><span className="muted small">{s.current ? 'This device' : `Active ${ago(s.seen)}`}</span></span>{!s.current && <Do act={async () => { await del(`sessions/${s.id}`); list.reload(); }}>Sign out</Do>}</li>)}</ul>}</Loaded></section>
    <section className="stack"><h2>Your browser</h2><p className="muted">Links you open in a chat have their own cookies and sign-ins. Your agents cannot use them.</p><div><Btn type="button" onClick={() => setDrop(true)}>Clear browser data</Btn></div></section>
    <section><Btn type="button"  onClick={signOut}>Sign out</Btn></section>
    {drop && <Sure title="Clear your browser data?" text="Your open pages close, and you are signed out of the websites you used here." yes="Clear" onClose={() => setDrop(false)} onYes={async () => { await del('browser-data'); tell('Browser data cleared'); }} />}</>;
}
const device = (l) => !/Mozilla/.test(l) ? l || 'Unknown device' : `${/Edg/.test(l) ? 'Edge' : /Firefox/.test(l) ? 'Firefox' : /Chrome/.test(l) ? 'Chrome' : 'Safari'} on ${/iPhone/.test(l) ? 'iPhone' : /iPad/.test(l) ? 'iPad' : /Android/.test(l) ? 'Android' : /Mac/.test(l) ? 'Mac' : /Windows/.test(l) ? 'Windows' : 'Linux'}`;
const DID = { done: 'Done', failed: 'Failed', refused: 'Declined', waiting: 'Waiting for you', running: 'Running', stopped: 'Stopped', declined: 'Declined' };
function Log() {
  const list = useLoad('audit', ['threads']);
  return <><Loaded of={list}>{(l) => l.length ? <div className="scrollx"><table className="data"><thead><tr><th>When</th><th>Agent</th><th>What</th><th>Kind</th><th>Result</th></tr></thead><tbody>{l.map((a) => <tr key={a.id}><td>{ago(a.created)}</td><td>{a.agent || 'Deleted agent'}</td><td><a href={`/chat/${a.threadId}`} className="cut" style={{ display: 'block', maxWidth: '22rem' }}>{a.title}</a></td><td>{a.access === 'read' || a.access === 'safe' ? 'Read' : 'Change'}</td><td>{DID[a.status] || a.status}</td></tr>)}</tbody></table></div> : <Nothing>Nothing yet</Nothing>}</Loaded></>;
}
