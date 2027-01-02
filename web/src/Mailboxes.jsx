import { useEffect, useRef, useState } from 'react';
import { Face } from './Face.jsx';
import { ago, attempt, back, copy, del, get, go, patch, post, tell, useLoad, useStore } from './lib.js';
import { Ends, Name, quiet, secret, Server } from './mailparts.jsx';
import { OwnDomain, Records, stateOf } from './OwnMail.jsx';
import { Area, Btn, Choose, Do, Field, Form, Icon, Loaded, More, Sheet, Sure, Tick } from './ui.jsx';

// An app password is made at the provider; `at` is where.
const WAYS = [
  ['gmail', 'Gmail', 'With an app password. Google only gives one with 2-Step Verification on.', 'https://myaccount.google.com/apppasswords'],
  ['outlook', 'Outlook and Microsoft 365', 'Through an MCP server. Microsoft does not accept passwords here.'],
  ['icloud', 'iCloud', 'With an app-specific password', 'https://account.apple.com/account/manage'],
  ['zoho', 'Zoho', 'With an app password. Switch on IMAP in Zoho Mail first.', 'https://accounts.zoho.com/home#security/app_password'],
  ['fastmail', 'Fastmail', 'With an app password', 'https://app.fastmail.com/settings/security'],
  ['yahoo', 'Yahoo', 'With an app password', 'https://login.yahoo.com/account/security'],
  ['other', 'Another provider', 'With IMAP and SMTP'],
  ['domain', 'Your own domain', 'Every agent its own address, such as robin@example.com'],
  ['mcp', 'MCP server', 'One you connected under MCP'],
];
const nameOf = (b) => WAYS.find(([k]) => k === (b.provider || b.kind))?.[1];

function Account({ way, box, next, save }) {
  const [key, title, , at] = WAYS.find(([k]) => k === way); const other = key === 'other';
  return <Form onSend={(f) => save({ kind: 'imap', provider: key, ...f })}>{(busy) => <>
    {at && !box && <p className="muted">Your normal password does not work here. Make an <a href={at} target="_blank" rel="noreferrer">app password at {title}</a>; you can take it back there at any time.</p>}
    <Field label="Email address" name="address" type="email" required defaultValue={box?.address} {...quiet} /><Field label={other ? 'Password' : 'App password'} hint={box ? 'Leave empty to keep the one you have' : undefined} name="password" required={!box} maxLength={1000} {...secret} />
    {other && <><Server what="Incoming" field="imap" at={box?.imap} port={993} /><Server what="Outgoing" field="smtp" at={box?.smtp} port={465} need={false} /><Field label="User name" hint="Only when it is not the email address" name="user" defaultValue={box && box.user !== box.address ? box.user : ''} {...quiet} /></>}
    {!next && <><Field label="Sender name" hint="What others see. Empty is your own name." name="sender" maxLength={80} defaultValue={box?.sender} autoComplete="off" /><Name box={box} /></>}<Ends busy={busy} label={box ? 'Save' : next ? 'Next' : 'Add'} /></>}</Form>;
}
function Domain({ box, domain, save }) {
  const [out, setOut] = useState(!box?.smtp ? 'none' : box.smtp[0].endsWith('.cloudflare.net') ? 'cloudflare' : 'smtp');
  const send = (f) => save({ kind: 'domain', domain: f.domain, name: f.name, smtpHost: '', ...(out === 'cloudflare' && { smtpHost: 'smtp.mx.cloudflare.net', smtpPort: 465, smtpUser: 'api_token', smtpPassword: f.smtpPassword }), ...(out === 'smtp' && { smtpHost: f.smtpHost, smtpPort: f.smtpPort, smtpUser: f.smtpUser, smtpPassword: f.smtpPassword }) });
  return <Form onSend={send}>{(busy) => <><Field label="Domain" hint="It has to be on Cloudflare, which is free" name="domain" required defaultValue={box?.address || domain} placeholder="example.com" {...quiet} />
    <Field group label="Sending"><Choose label="Sending" value={out} onChange={setOut} options={[['none', 'Only receive'], ['cloudflare', 'Cloudflare Email Service'], ['smtp', 'Another mail server']]} /></Field>
    {out === 'smtp' && <><Server what="Outgoing" field="smtp" at={box?.smtp} port={465} /><Field label="User name" name="smtpUser" required defaultValue={box?.smtpUser} {...quiet} /></>}
    {out !== 'none' && <Field key={out} label={out === 'smtp' ? 'Password' : 'API token'} hint={box?.smtp ? 'Leave empty to keep the one you have' : out === 'cloudflare' ? 'One that may edit Email Sending' : undefined} name="smtpPassword" required={!box?.smtp} {...secret} />}
    <Name box={box} /><Ends busy={busy} label={box ? 'Save' : 'Next'} /></>}</Form>;
}
// The last step is at Cloudflare itself, so it is shown in the order you meet it there.
const Steps = ({ box, onClose }) => box.worker ? <><p>Mail to {box.address} still has to find its way here. In the <a href="https://dash.cloudflare.com/" target="_blank" rel="noreferrer">Cloudflare dashboard</a>:</p>
  <ol className="steps"><li>Open Workers, create one, and put this in it. Keep it to yourself: whoever has it can hand in mail.</li></ol><pre className="block code">{box.worker}</pre><div><Btn type="button" onClick={() => copy(box.worker)} icon={<Icon name="copy" size={16} />}>Copy</Btn></div>
  <ol className="steps" start={2}><li>Open your domain and switch on Email Routing.</li><li>Under Routing rules, send the agent addresses to that Worker. For a root domain you can use a catch-all.</li></ol><p className="muted">If {box.address} gets mail somewhere else now, switching on Email Routing moves all of it. Use a subdomain or another domain then.</p>
  <div className="ends"><Btn type="button" main onClick={onClose}>Done</Btn></div></> : <><p>Mail for a domain can only come in when this server has an address on the internet. Set that up first, then open this mailbox again.</p><div className="ends"><Btn type="button" main onClick={onClose}>Close</Btn></div></>;
function FromMcp({ box, outlook, save }) {
  const servers = useLoad('connectors', ['connectors']); const [server, setServer] = useState(box?.connector || ''); const [found, setFound] = useState(null); const [tool, setTool] = useState(box?.tool || ''); const [args, setArgs] = useState(box ? JSON.stringify(box.args, null, 2) : '{}');
  const take = (d, name) => { setTool(name); setArgs(JSON.stringify(d.tools.find((t) => t.name === name)?.args || {}, null, 2)); };
  const open = async (id) => { setServer(id); setFound(null); const d = await get(`connectors/${id}/mail`); setFound(d); if (id !== box?.connector) take(d, d.tool); };
  return <Loaded of={servers}>{(l) => { if (box && !found && server) attempt(() => open(server)); return !l.length ? <><p>{outlook ? 'Connect an MCP server for Outlook first. Then come back here and choose it.' : 'You have not connected an MCP server yet.'}</p><div className="ends"><a href="/settings/mcp"><Btn type="button" main>Open MCP</Btn></a></div></>
    : <Form onSend={(f) => { if (!server || !tool) throw new Error('Choose a server and a tool.'); return save({ kind: 'mcp', connector: server, tool, args, name: f.name }); }}>{(busy) => <><Field group label="Server"><Choose label="Server" value={server || undefined} placeholder="Choose" onChange={(v) => attempt(() => open(v))} options={l.map((x) => [x.id, x.name])} /></Field>
      {found && <><Field group label="Tool that lists new mail" hint="Qowdi calls it every two minutes to see what is new"><Choose label="Tool that lists new mail" value={tool || undefined} placeholder="Choose" onChange={(v) => take(found, v)} options={found.tools.map((t) => [t.name, t.name])} /></Field>{tool && <Field label="Input for the tool"><Area rows={4} className="code" value={args} onChange={(e) => setArgs(e.target.value)} {...quiet} /></Field>}</>}
      <p className="muted small">An agent asks before it uses this server, unless you switch on “Read without asking” under MCP.</p><Name box={box} /><Ends busy={busy} label={box ? 'Save' : 'Add'} /></>}</Form>; }}</Loaded>;
}
// `next`: it is for an agent, and that step follows by itself. Closing hands back the mailbox when there is one.
function Setup({ way, box, next, onClose, onDone, onGive }) {
  const [steps, setSteps] = useState(null); const [cloud, setCloud] = useState(null); const save = async (b) => { const r = box ? await patch(`mailboxes/${box.id}`, b) : await post('mailboxes', b); onDone(r); if (r.kind === 'domain' && (!box || (r.here && r.here.send !== box.here.send))) setSteps(r); else { if (!next) tell(box ? 'Saved' : 'Added. Now give it to an agent.'); onClose(r); } }; const end = () => onClose(steps);
  return <Sheet title={box ? box.name : way === 'mcp' ? 'Mail from an MCP server' : nameOf({ kind: way })} onClose={end} width={steps ? 680 : 560}>{steps?.here ? <Records box={steps} next={next} onClose={end} onGive={onGive && (() => onGive(steps))} /> : steps ? <Steps box={steps} onClose={end} /> : way === 'domain' ? (box ? !box.here : cloud !== null) ? <Domain box={box} domain={cloud} save={save} /> : <OwnDomain box={box} save={save} onCloud={setCloud} /> : ['mcp', 'outlook'].includes(way) ? <FromMcp box={box} outlook={way === 'outlook'} save={save} /> : <Account way={way} box={box} next={next} save={save} />}</Sheet>;
}
const about = (b) => b.problem || [b.address !== b.name && b.address, b.enabled && stateOf(b), !b.enabled ? 'Off' : b.agents.length ? b.agents.map((a) => a.agent).join(', ') : 'No agent has it yet', !b.sends && 'receives only', b.enabled && !b.here && b.checked && `checked ${ago(b.checked)}`].filter(Boolean).join(' · ');
export function Mailboxes() {
  const list = useLoad('mailboxes', ['mailboxes']); const [open, setOpen] = useState(null); const [gone, setGone] = useState(null); const me = useStore((s) => s.me);
  const load = (b, what) => attempt(async () => { const box = await get(`mailboxes/${b.id}`); setOpen({ [what]: box }); });
  return <><Loaded of={list} rows={2} title end>{(l) => !!l.length && <section><h2>Your mailboxes</h2><ul className="list">{l.map((b) => <li key={b.id} className="row"><button type="button" className="item grow" onClick={() => load(b, b.here ? 'steps' : 'box')}><Icon name="mail" /><span className="tx"><span className="t">{b.name}</span><span className={b.problem ? 'd lines bad' : 'd lines'}>{about(b)}</span></span></button>
      <More label={`More for ${b.name}`} items={[b.kind !== 'domain' && b.enabled && ['reload', 'Check now', () => attempt(() => post(`mailboxes/${b.id}/check`), 'Checking')], b.kind === 'domain' && [b.here ? 'check' : 'cloud', b.here ? 'Records' : 'Cloudflare steps', () => load(b, 'steps')], b.kind === 'domain' && ['mail', 'Give an agent an address', () => load(b, 'give')], ['edit', 'Change', () => load(b, 'box')], b.enabled ? ['pause', 'Switch off', () => attempt(() => patch(`mailboxes/${b.id}`, { enabled: false }))] : ['play', 'Switch on', () => attempt(() => patch(`mailboxes/${b.id}`, { enabled: true }))], ['trash', 'Delete', () => setGone(b), true]]} /></li>)}</ul></section>}</Loaded>
    <section><h2>Add a mailbox</h2><ul className="list">{WAYS.map(([k, n, d]) => <li key={k} className="row"><span className="grow">{n}<br /><span className="muted small">{d}</span></span><Btn type="button" aria-label={`Add ${n}`} onClick={() => setOpen({ way: k })}>Add</Btn></li>)}</ul></section>
    {open?.steps && <Sheet title={open.steps.name} onClose={() => setOpen(null)} width={680}>{open.steps.here ? <Records box={open.steps} onClose={() => setOpen(null)} onChange={() => load(open.steps, 'box')} onGive={() => load(open.steps, 'give')} /> : <Steps box={open.steps} onClose={() => setOpen(null)} />}</Sheet>}
    {open?.give && !open.agent && <Sheet title="Which agent gets an address?" onClose={() => setOpen(null)}>{!me.agents.some((a) => !a.plain) && <><p>You have no agent yet. Make one first, then come back here.</p><div className="ends"><Btn type="button" main onClick={() => go('/agent/new')}>New agent</Btn></div></>}<ul className="list flat" hidden={!me.agents.some((a) => !a.plain)}>{me.agents.filter((a) => !a.plain).map((a) => <li key={a.id}><button type="button" className="item" onClick={() => setOpen({ give: open.give, agent: a })}><Face look={a.look} size={28} /><span className="t">{a.name}</span></button></li>)}</ul></Sheet>}
    {open?.agent && <Link agent={open.agent} boxes={[open.give]} onClose={() => setOpen(null)} onDone={list.reload} />}
    {(open?.way || open?.box) && <Setup way={open.way || open.box.provider || open.box.kind} box={open.box} onClose={() => setOpen(null)} onGive={(b) => load(b, 'give')} onDone={list.reload} />}
    {gone && <Sure title={`Delete “${gone.name}”?`} text={gone.kind === 'domain' ? 'The mail your agents got on this domain is deleted too. You cannot undo this.' : 'Your agents can no longer use it. Nothing changes in the mailbox itself.'} yes="Delete" onClose={() => setGone(null)} onYes={async () => { await del(`mailboxes/${gone.id}`); setGone(null); list.reload(); }} />}</>;
}

// --- On the page of an agent ---
const Ways = ({ onPick }) => <ul className="list flat ways">{WAYS.map(([k, n, d]) => <li key={k}><button type="button" className="item" onClick={() => onPick(k)}><span className="tx"><span className="t">{n}</span><span className="d lines">{d}</span></span></button></li>)}</ul>;
function Link({ agent, link, linked, boxes: known, quick, onClose, onDone }) {
  const [box, setBox] = useState(link ? { here: linked?.here, kind: link.kind, address: linked?.address || link.mailbox, sends: link.sends } : known.length === 1 ? known[0] : null); const [way, setWay] = useState(link || known.length ? '' : 'pick'); const boxes = box?.id && !known.some((b) => b.id === box.id) ? [...known, box] : known; const [watch, setWatch] = useState(link ? link.watch : !quick); const [reply, setReply] = useState(!!link?.reply); const domain = box?.kind === 'domain'; const [at, setAt] = useState(link?.own.split('@')[1] || ''); const here = box?.here; const host = domain && (at || box.address); const main = here?.forward && host === here.main;
  const save = async (f) => { if (!box) throw new Error('Choose a mailbox.'); const b = { ...(watch && { prompt: f.prompt }), watch, reply, ...(f.address !== undefined && { address: domain ? `${f.address.split('@')[0]}@${host}` : f.address }) }; if (link) await patch(`mail/${link.id}`, b); else await post(`agents/${agent.id}/mail`, { ...b, mailboxId: box.id }); onDone(); onClose(); };
  if (way === 'pick') return <Sheet title="Where is your mail?" onClose={boxes.length ? () => setWay('') : onClose}><p className="muted">Only the agents you give a mailbox to can read it.</p><Ways onPick={setWay} /></Sheet>;
  if (way) return <Setup way={way} next onDone={() => {}} onClose={(r) => { if (r?.id) { setBox(r); setWay(''); } else setWay('pick'); }} />;
  return <Sheet title={link ? link.address || link.mailbox : `A mailbox for ${agent.name}`} onClose={onClose}><Form onSend={save}>{(busy) => <>
    {!link && <Field group label="Mailbox"><Choose label="Mailbox" value={box?.id} placeholder="Choose" onChange={(v) => { if (v === 'pick') return setWay(v); setAt(''); setBox(boxes.find((b) => b.id === v)); }} options={[...boxes.map((b) => [b.id, b.name]), ['pick', 'Connect another…']]} /></Field>}
    {here?.forward && <Field group label="Which address"><Choose label="Which address" value={host} onChange={setAt} options={[box.address, here.main].filter(Boolean).map((h) => [h, `name@${h}`])} /></Field>}
    {domain && <Field label={`Address on ${host}`} hint="What comes before the @" name="address" required maxLength={60} defaultValue={link ? link.own.split('@')[0] : agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '')} {...quiet} />}
    {main && <p className="muted small">Choose a name nobody uses yet. Then let your mail server for {here.main} forward it to the same name on {box.address}. If it sends a code to confirm that, {agent.name} gets it.</p>}
    {box?.kind === 'imap' && <Field label="Only mail to" hint="Optional. For when one mailbox has more than one address." name="address" maxLength={320} defaultValue={link?.own} {...quiet} />}
    <Tick title="Start when mail comes in" text={watch ? undefined : `${agent.name} only looks when you ask, or while waiting for a code`} checked={watch} onChange={setWatch} />
    {watch && <Field label="What to do with new mail" hint="Empty: tell me what matters and leave the rest"><Area name="prompt" rows={3} maxLength={4000} defaultValue={link?.prompt} placeholder="Tell me about invoices and add up what is still open. Answer questions about opening hours." /></Field>}
    {watch && box?.sends && box.kind !== 'mcp' && <Tick title="Answer without asking" text="Only to the person who wrote, when it is certain who that is. Everything else still asks." checked={reply} onChange={setReply} />}
    <div className="ends"><Btn main disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn></div></>}</Form></Sheet>;
}
const LAST = { waiting: 'New mail is waiting', working: 'Reading new mail…', failed: 'The last mail did not work out', stopped: 'Stopped with the last mail' };
export const mailState = (l) => l.problem || (!l.enabled ? 'Switched off' : !l.watch ? 'Looks when you ask' : LAST[l.last?.status] || (l.last ? `Last mail ${ago(l.last.created)}` : 'Waits for new mail'));
export function Mail({ agent }) {
  const list = useLoad(`agents/${agent.id}/mail`, ['mailboxes']); const boxes = useLoad('mailboxes', ['mailboxes']); const [edit, setEdit] = useState(null); const [gone, setGone] = useState(null);
  // `?mail` comes from a button in a chat: open what is asked for, and go back to that chat when it is done
  const top = useRef(); const asked = useRef(location.search === '?mail'); const setup = useRef(location.search === '?setup-mail'); const ready = !!list.data && !!boxes.data; useEffect(() => { if (!ready || !['?mail', '?setup-mail'].includes(location.search)) return; go(location.pathname, { replace: true }); top.current.scrollIntoView({ block: 'start' }); if (!list.data.length) setEdit({}); }, [ready]);
  return <section className="stack" ref={top}><h2>Mail</h2><p className="muted small">With a mailbox, {agent.name} can read mail, find the code when a new account needs one, and write back. Sending asks you first.</p>
    <Loaded of={list}>{(l) => <>{!!l.length && <ul className="list flat">{l.map((x) => <li key={x.id} className="row"><button type="button" className="item grow" onClick={() => setEdit(x)}><Icon name="mail" /><span className="tx"><span className="t">{x.address || x.mailbox}</span><span className={x.problem ? 'd lines bad' : 'd'}>{mailState(x)}</span></span></button><More label="More" items={[['edit', 'Change', () => setEdit(x)], ['trash', 'Take away', () => setGone(x)]]} /></li>)}</ul>}
      <div><Do act={async () => { if (!boxes.data) await boxes.reload(); setEdit({}); }}>{l.length ? 'Connect another' : 'Connect a mailbox'}</Do></div></>}</Loaded>
    {edit && <Link agent={agent} quick={asked.current} link={edit.id ? edit : null} linked={boxes.data?.find((b) => b.id === edit.mailboxId)} boxes={(boxes.data || []).filter((b) => !list.data?.some((x) => x.mailboxId === b.id))} onClose={() => setEdit(null)} onDone={() => { list.reload(); if (setup.current) { setup.current = false; tell(`Mailbox connected to ${agent.name}.`); } if (asked.current) { asked.current = false; tell(`${agent.name} has the mailbox now. Tell it to go on.`); back(`/agent/${agent.id}`); } }} />}
    {gone && <Sure title={`Take ${gone.address || gone.mailbox} away?`} text={`${agent.name} no longer sees this mail. The mailbox stays in your settings.`} yes="Take away" onClose={() => setGone(null)} onYes={async () => { await del(`mail/${gone.id}`); setGone(null); list.reload(); }} />}
  </section>;
}
