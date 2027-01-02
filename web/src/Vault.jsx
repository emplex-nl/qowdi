import { useState } from 'react';
import { ago, attempt, del, patch, post, useLoad } from './lib.js';
import { Area, Btn, Choose, Field, Form, Icon, Loaded, More, Sheet, Sure, Text } from './ui.jsx';

const KINDS = [['login', 'Login'], ['card', 'Payment card'], ['secret', 'API key or other secret']];
const ICON = { login: 'platform', card: 'card', secret: 'lock' };
const quiet = { autoComplete: 'off', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, 'data-1p-ignore': '', 'data-lpignore': 'true' };
const secret = { ...quiet, type: 'password', autoComplete: 'new-password' };

function Edit({ agent, item, onClose, onSaved }) {
  const [kind, setKind] = useState(item?.kind || 'login'); const kept = item ? 'Leave empty to keep the one you have' : undefined;
  const save = async (f) => { const b = { ...f, kind }; if (item) await patch(`vault/${item.id}`, b); else await post(`agents/${agent.id}/vault`, b); onSaved(); onClose(); };
  return <Sheet title={item ? item.name : 'Add to the vault'} onClose={onClose}><Form onSend={save}>{(busy) => <>
    {!item && <Field group label="What"><Choose label="What" value={kind} onChange={setKind} options={KINDS} /></Field>}
    {kind !== 'card' && <Field label="Site" hint={`${agent.name} can use this only there`} name="site" required maxLength={300} defaultValue={item?.site} placeholder={kind === 'login' ? 'example.com' : 'api.example.com'} inputMode="url" {...quiet} />}
    {kind === 'login' && <><Field key="u" label="Username or email" name="username" maxLength={320} defaultValue={item?.hint} {...quiet} /><Field key="p" label="Password" hint={kept} name="password" required={!item} maxLength={1000} {...secret} />
      <Field key="o" label="Setup key for codes" hint={item?.code ? 'Leave empty to keep the one you have' : 'Optional. The long key a site shows when you turn on an authenticator app.'} name="otp" maxLength={500} {...secret} /></>}
    {kind === 'card' && <><Field key="n" label="Card number" hint={item ? `Leave empty to keep ${item.hint}` : undefined} name="number" required={!item} maxLength={30} {...quiet} inputMode="numeric" />
      <Field key="e" label="Expiry date" hint={kept} name="expiry" required={!item} maxLength={7} placeholder="MM/YY" {...quiet} /><Field key="c" label="Security code" hint={item ? kept : 'Optional'} name="cvc" maxLength={4} {...secret} inputMode="numeric" /><Field key="h" label="Name on the card" hint={kept} name="holder" maxLength={100} autoComplete="off" /></>}
    {kind === 'secret' && <Field key="v" label="Secret" hint={kept} name="value" required={!item} maxLength={8000} {...secret} />}
    <Field label="Name" hint={item ? undefined : 'Optional'} name="name" maxLength={60} defaultValue={item?.name} autoComplete="off" />
    <div className="ends"><Btn main disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn></div></>}</Form></Sheet>;
}

export function Vault({ agent }) {
  const list = useLoad(`agents/${agent.id}/vault`, ['vault']); const [edit, setEdit] = useState(null); const [gone, setGone] = useState(null);
  return <section className="stack"><h2>Vault</h2><p className="muted small">Logins, cards and keys {agent.name} can use without seeing them. {agent.pay ? 'It pays without asking: you turned that on under Permissions.' : 'Paying always asks you first.'}</p>
    <Loaded of={list}>{(l) => <>{!!l.length && <ul className="list flat">{l.map((x) => <li key={x.id} className="row"><button type="button" className="item grow" onClick={() => setEdit(x)}><Icon name={ICON[x.kind]} /><span className="tx"><span className="t">{x.name}</span><span className="d">{[x.hint, x.site !== x.name && x.site, x.used && `used ${ago(x.used)}`].filter(Boolean).join(' · ') || 'Not used yet'}</span></span></button><More items={[['edit', 'Change', () => setEdit(x)], ['trash', 'Delete', () => setGone(x)]]} /></li>)}</ul>}
      <div><Btn type="button" onClick={() => setEdit({})}>Add</Btn></div></>}</Loaded>
    {edit && <Edit agent={agent} item={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={list.reload} />}
    {gone && <Sure title={`Delete “${gone.name}”?`} text={`${agent.name} can no longer use it. You cannot undo this.`} yes="Delete" onClose={() => setGone(null)} onYes={async () => { await del(`vault/${gone.id}`); setGone(null); list.reload(); }} />}
  </section>;
}
