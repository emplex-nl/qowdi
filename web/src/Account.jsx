// Settings, Account: you, how you sign in, and the devices that may come in
import { useRef, useState } from 'react';
import { renderSVG } from 'uqr';
import { ago, attempt, copy, del, patch, post, store, tell, useLoad, useStore } from './lib.js';
import { Btn, Do, Field, Form, IconButton, Loaded, Part, Row, Sheet, Skeleton, Sure, Tick, Trouble } from './ui.jsx';
import { Crop, Me, removePicture } from './Avatar.jsx';

export const signOut = () => attempt(async () => { await post('sign-out'); store.set({ me: null, door: 'in' }); history.replaceState(null, '', '/'); });
const device = (l) => !/Mozilla/.test(l) ? l || 'Unknown device' : `${/Edg/.test(l) ? 'Edge' : /Firefox/.test(l) ? 'Firefox' : /Chrome/.test(l) ? 'Chrome' : 'Safari'} on ${/iPhone/.test(l) ? 'iPhone' : /iPad/.test(l) ? 'iPad' : /Android/.test(l) ? 'Android' : /Mac/.test(l) ? 'Mac' : /Windows/.test(l) ? 'Windows' : 'Linux'}`;

export function Account() {
  const me = useStore((s) => s.me.user); const list = useLoad('sessions'); const [open, setOpen] = useState(''); const close = () => setOpen('');
  return <><Myself me={me} />
    <Part title="Signing in"><ul className="list"><Row name="Password" text="At least 8 characters"><Btn type="button" aria-haspopup="dialog" onClick={() => setOpen('password')}>Change</Btn></Row></ul></Part>
    <Devices />
    <Part title="Signed-in devices"><Loaded of={list} rows={2} end>{(l) => <ul className="list">{l.map((s) => <Row key={s.id} name={device(s.label)} text={s.current ? 'This device' : `Active ${ago(s.seen)}`}>{!s.current && <Do aria-label={`Sign out ${device(s.label)}`} act={async () => { await del(`sessions/${s.id}`); await list.reload(); }}>Sign out</Do>}</Row>)}</ul>}</Loaded></Part>
    <Part title="Your browser in Qowdi"><ul className="list"><Row name="Cookies and sign-ins" text="From links you open in a chat. Your agents cannot use them."><Btn type="button" onClick={() => setOpen('browser')}>Clear</Btn></Row></ul></Part>
    <div className="lastword"><button type="button" onClick={signOut}>Sign out</button></div>
    {open === 'password' && <Sheet title="Change password" onClose={close} width={440}><Form onSend={async (f) => { await post('password', f); list.reload(); close(); tell('Password changed'); }}>{(busy) => <><input type="email" value={me.email} readOnly hidden autoComplete="username" /><Field label="Current password" name="current" type="password" autoComplete="current-password" required /><Field label="New password" hint="At least 8 characters" name="next" type="password" autoComplete="new-password" minLength={8} required /><div className="ends"><Btn type="button" onClick={close}>Cancel</Btn><Btn main loading={busy}>Change password</Btn></div></>}</Form></Sheet>}
    {open === 'browser' && <Sure title="Clear your browser data?" text="Your open pages close, and you are signed out of the websites you used here." yes="Clear" onClose={close} onYes={async () => { await del('browser-data'); tell('Browser data cleared'); }} />}</>;
}

function Myself({ me }) {
  const input = useRef(null); const [file, setFile] = useState(null); const choose = () => input.current.click();
  return <section className="myself"><button type="button" className="facebtn" aria-label={me.avatar ? 'Change your picture' : 'Choose a picture of you'} onClick={choose}><Me size={76} /></button><div className="tx"><span className="t">{me.name}</span><span className="d">{me.email}</span>
    <span className="acts-row"><button type="button" className="wordlink small" onClick={choose}>{me.avatar ? 'Change picture' : 'Add a picture'}</button>{me.avatar && <button type="button" className="wordlink small muted" onClick={() => attempt(removePicture)}>Remove</button>}</span></div>
    <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) setFile(f); }} />{file && <Crop file={file} onClose={() => setFile(null)} />}</section>;
}

// The code goes straight from this screen to the camera. It holds the address and which certificate to trust, never a password.
function Devices() {
  const r = useLoad('devices'); const d = r.data; if (!d) return <Part title="Your phone and other devices">{r.error ? <Trouble error={r.error} retry={r.reload} /> : <Skeleton rows={1} end />}</Part>; const link = d.links[0];
  return <Part title="Your phone and other devices"><ul className="list"><li><Tick title="Let devices on your Wi-Fi in" text="They still have to sign in" checked={d.on} onChange={(lan) => attempt(async () => { await patch('settings', { lan }); await r.reload(); })} /></li>
    {d.on && !link && <Row name="No network" text="This server is not on a network right now." />}
    {link && <li className="connect"><img className="qr" alt="Code that connects the Qowdi iPhone app" src={`data:image/svg+xml,${encodeURIComponent(renderSVG(link.app, { border: 2 }))}`} /><span className="tx"><span className="t">iPhone app</span><span className="d">Scan this with the camera of your iPhone.</span></span></li>}
    {d.links.map((l) => <Address key={l.url} name="In a browser" url={l.url} />)}
    {d.hosts.map((h) => <Address key={h} name="From anywhere" url={h} />)}
    {!!link && <li><div className="tx"><span className="t">Certificate fingerprint</span><span className="d">Compare it when a device asks if it can trust this server.</span><code className="print">{d.fingerprint}</code></div></li>}</ul></Part>;
}
const Address = ({ name, url }) => <li className="row"><span className="tx"><span className="t">{name}</span><span className="d"><a href={url} target="_blank" rel="noreferrer">{url.replace(/^https:\/\//, '')}</a></span></span><IconButton icon="copy" label={`Copy ${url}`} onClick={() => copy(url)} /></li>;
