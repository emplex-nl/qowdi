// A domain whose mail this server receives and sends by itself: the questions, and after that the records to set with what is found there now.
import { useEffect, useState } from 'react';
import { ago, copy, post, useLoad } from './lib.js';
import { Ends, Name, quiet, secret, Server } from './mailparts.jsx';
import { Btn, Choices, Choose, Do, Field, Form, Icon, IconButton, Loaded, Tick } from './ui.jsx';

// What still has to happen before mail works, for the row in the list
export const stateOf = (b) => b.here && (!b.here.ready ? 'Records to set' : !b.here.proven ? 'Waiting for the first mail' : '');

const SENDS = [['direct', 'Straight from this server'], ['relay', 'Through another mail server'], ['none', 'Only receive']];
function Sending({ box, send, setSend }) {
  return <><Field group label="Sending" hint={send === 'direct' ? 'Many home connections block this. The next step checks yours.' : undefined}><Choose label="Sending" value={send} onChange={setSend} options={SENDS} /></Field>
    {send === 'relay' && <><Server what="Outgoing" field="smtp" at={box?.smtp} port={465} /><Field label="User name" name="smtpUser" required defaultValue={box?.smtpUser} {...quiet} /><Field label="Password" hint={box?.smtp ? 'Leave empty to keep the one you have' : undefined} name="smtpPassword" required={!box?.smtp} {...secret} /></>}</>;
}
export function OwnDomain({ box, save, onCloud }) {
  const [way, setWay] = useState('here'); const [domain, setDomain] = useState(''); const [seen, setSeen] = useState(null); const [where, setWhere] = useState('sub'); const [send, setSend] = useState(box?.here.send || 'direct'); const [forward, setForward] = useState(!!box?.here.forward);
  if (box) return <Form onSend={(f) => save({ ...f, kind: 'domain', via: 'here', send, forward })}>{(busy) => <>
    {box.address !== box.here.main && <Tick title={`Also addresses on ${box.here.main}`} text="Your mail server there forwards them to this one" checked={forward} onChange={setForward} />}
    {forward && <Field label="Domain that signs what is forwarded" hint="Optional. Your mail server adds who a mail came from, signed with this domain. Fill it in only when you trust that server." name="forwarder" defaultValue={box.here.forwarder} placeholder="mail.example.com" {...quiet} />}
    <Sending box={box} send={send} setSend={setSend} /><Name box={box} /><Ends busy={busy} /></>}</Form>;
  if (!seen) return <Form onSend={async () => { if (way === 'cloud') return onCloud(domain); const s = await post('mail/domain', { domain }); setDomain(s.domain); setWhere(s.mail ? 'sub' : 'main'); setSeen(s); }}>{(busy) => <>
    <Field label="Domain" required value={domain} onChange={(e) => setDomain(e.target.value)} name="domain" placeholder="example.com" {...quiet} />
    <Field group label="Where mail comes in"><Choices label="Where mail comes in" value={way} onChange={setWay} options={[['here', 'On this server', 'Qowdi receives and sends by itself. Your router has to let mail through.'], ['cloud', 'Through Cloudflare', 'For a domain that is on Cloudflare. Nothing to open at home.']]} /></Field>
    <div className="ends"><Btn main disabled={busy}>{busy ? 'Looking…' : 'Next'}</Btn></div></>}</Form>;
  const { mail, by, suggestion } = seen; const sub = suggestion || `agents.${domain}`;
  return <Form onSend={(f) => save({ ...f, kind: 'domain', via: 'here', domain, address: f.address || domain, forward: where === 'both', send })}>{(busy) => <>
    <p>{mail ? `Mail on ${domain} goes to ${by} now. That stays, and so do the addresses you have.` : `There is no mail on ${domain} yet.`}</p>
    <Choices label="Addresses of your agents" value={where} onChange={setWhere} options={[!mail && ['main', `On ${domain}`, 'The whole domain is for your agents'], ['sub', 'On a name of their own', mail ? `Such as robin@${sub}. Nothing changes for ${domain}.` : `Such as robin@${sub}. Keeps ${domain} free for a mailbox of your own.`], mail && ['both', `Also on ${domain}`, `Such as robin@${domain}. ${by} forwards the mail of each agent to this server.`]].filter(Boolean)} />
    {where !== 'main' && <Field label="Name for your agents" name="address" required defaultValue={sub} {...quiet} />}
    {where === 'both' && <p className="muted small">An address on {domain} may already belong to a person. Give your agents only names that nobody uses.</p>}
    <Sending send={send} setSend={setSend} />
    <div className="ends"><Btn type="button" onClick={() => setSeen(null)}>Back</Btn><Btn main disabled={busy}>{busy ? 'Setting up…' : 'Next'}</Btn></div></>}</Form>;
}

const WORDS = { ok: 'Right', missing: 'Not there yet', wrong: 'Not right', unknown: 'Could not look', new: 'Not looked at yet' };
const Copied = ({ name, text, what }) => <div className="copyline"><span className="muted small">{name}</span><code>{text}</code><IconButton icon="copy" label={`Copy the ${what}`} onClick={() => copy(text)} /></div>;
const FOR = { spf: 'SPF', dkim: 'DKIM', dkim2: 'DKIM', dmarc: 'DMARC' };
// One that is right folds to a single line; what still needs you stays open.
function Rec({ r }) {
  const ok = r.state === 'ok'; const head = <><strong>{r.type}</strong><span className="grow cut muted small">{ok ? r.name : FOR[r.id]}</span><span className={`small row tight ${r.state === 'wrong' ? 'bad' : ok ? '' : 'muted'}`}>{ok && <Icon name="check" size={15} />}{WORDS[r.state]}</span></>;
  const body = <>{r.name && <Copied name={r.type === 'PTR' ? 'Address' : 'Name'} text={r.name} what={`name of the ${FOR[r.id] || r.type} record`} />}{r.value && <Copied name="Value" text={r.value} what={`value of the ${FOR[r.id] || r.type} record`} />}{r.priority !== undefined && <div className="copyline"><span className="muted small">Priority</span><code>{r.priority}</code></div>}
    {r.state === 'wrong' && r.found && <div className="copyline"><span className="muted small">Now</span><code>{r.found}</code></div>}{r.note && r.state !== 'new' && <p className="muted small">{r.note}</p>}</>;
  return <li className="record">{ok ? <details key="ok"><summary className="row">{head}</summary>{body}</details> : <><div className="row">{head}</div>{body}</>}</li>;
}
const Part = ({ title, children }) => <section className="stack part"><h3>{title}</h3>{children}</section>;
// Looks again by itself while it is open, because a record can take a while to show up.
export function Records({ box, next, onClose, onChange, onGive }) {
  const path = `mailboxes/${box.id}/check`; const of = useLoad(path, ['mailboxes']); const look = async () => { await post(path); await of.reload(); };
  useEffect(() => { let on = true; let t; const again = async () => { if (!document.hidden) await look().catch(() => {}); if (on) t = setTimeout(again, 20_000); }; again(); return () => { on = false; clearTimeout(t); }; }, [path]);
  const { main } = box.here;
  return <Loaded of={of}>{(s) => { const mine = s.rows.filter((r) => r.type !== 'PTR'); const ptr = s.rows.find((r) => r.type === 'PTR'); const left = mine.filter((r) => r.state !== 'ok').length; return <>
    <Part title="Set these records"><p className="muted small">{`Where you manage the DNS of ${main}. Some providers want the name without “.${main}”.`}{box.address !== main && ` The MX record of ${main} itself stays as it is.`}</p>
      <ul className="list">{mine.map((r) => <Rec key={r.id} r={r} />)}</ul>
      <div className="row wrap"><span className="grow muted small" role="status">{!s.checked ? 'Looking…' : left ? `${left === 1 ? 'One record' : `${left} records`} to go. Looked ${ago(s.checked)}.` : `Everything is right. Looked ${ago(s.checked)}.`}</span><Do act={look}>Look again</Do></div></Part>
    <Part title="Let mail through"><p className="muted small">In your router, forward port 25 to {s.port === 25 ? 'this computer' : `port ${s.port} of this computer`}. A Cloudflare tunnel does not carry mail, and neither does the orange cloud: set {s.host} to “DNS only”.</p>{s.incoming.state === 'wrong' && <p className="bad" role="alert">{s.incoming.note}</p>}{s.incoming.command && <><pre className="block code">{s.incoming.command}</pre><div><Btn type="button" onClick={() => copy(s.incoming.command)} icon={<Icon name="copy" size={16} />}>Copy</Btn></div></>}</Part>
    {s.direct && <Part title="Sending">{s.outgoing?.state === 'wrong' ? <p>Your connection does not let mail out. Send through another mail server instead.</p> : <p className="muted small">{s.outgoing?.state === 'ok' ? 'Your connection lets mail out.' : 'Not looked at yet.'}</p>}{s.outgoing?.state === 'wrong' && onChange && <div><Btn type="button" onClick={onChange}>Change sending</Btn></div>}{ptr && <><p className="muted small">Ask your internet provider for this name on your address. It cannot be set in your DNS.</p><ul className="list"><Rec r={{ ...ptr, note: ptr.state === 'ok' ? '' : 'Without it, many mail servers see your mail as spam.' }} /></ul></>}</Part>}
    {s.relay && <Part title="Sending"><p className="muted small">Mail goes out through {s.relay}. That provider may ask for a record of its own, such as SPF on {box.address}.</p></Part>}
    {box.here.forward && <Part title={`Forward on ${main}`}>{s.forwards.length ? <><p className="muted small">Set this at your mail server for {main}. If it sends a code to confirm, the agent gets it.</p><ul className="list">{s.forwards.map((f) => <li key={f.from} className="record"><strong>{f.agent}</strong><Copied name="From" text={f.from} what={`address of ${f.agent}`} /><Copied name="To" text={f.to} what={`address to forward ${f.agent} to`} /></li>)}</ul></> : <p className="muted small">Give an agent an address on {main} first. What to forward then shows here.</p>}</Part>}
    <Part title="Try it">{s.incoming.state === 'ok' ? <p className="row tight"><Icon name="check" size={16} />Mail comes in. The last one came {ago(s.incoming.at)}.</p> : <><p className="muted small">Send one mail from your normal address to this one. Only that shows that your router lets mail through.</p><div className="copyline"><span className="muted small">To</span><code>{`postmaster@${box.address}`}</code><IconButton icon="copy" label="Copy the address" onClick={() => copy(`postmaster@${box.address}`)} /></div><p className="muted small" role="status">Waiting for the first mail</p></>}</Part>
    {!!s.queue.length && <Part title="Not delivered yet"><ul className="list">{s.queue.map((q) => <li key={q.id}><div>{q.rcpt}</div><p className={q.status === 'failed' ? 'small bad' : 'small muted'}>{q.status === 'failed' ? 'Could not be delivered' : `Tries again ${ago(q.next)}`}{q.error && `. The other side said: ${q.error}`}</p></li>)}</ul></Part>}
    {!!s.notes.length && <Part title="To the postmaster"><ul className="list">{s.notes.map((m) => <li key={m.id}><details><summary><span className="grow cut">{m.subject || 'No subject'}</span></summary><p className="muted small">{m.from}</p><p className="note">{m.text}</p></details></li>)}</ul></Part>}
    <div className="ends">{onGive ? <><Btn type="button" onClick={onClose}>Done</Btn><Btn type="button" main onClick={onGive}>Give an agent an address</Btn></> : <Btn type="button" main onClick={onClose}>{next ? 'Next' : 'Done'}</Btn>}</div></>; }}</Loaded>;
}
