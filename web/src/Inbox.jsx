import { useEffect, useState } from 'react';
import { go, useLoad } from './lib.js';
import { Btn, Choose, Empty, IconButton, Loaded, Text } from './ui.jsx';
import { bytes } from './AgentParts.jsx';

// The mailbox of an agent next to the chat. Only to read: looking here changes nothing in the mailbox.
const day = (t) => { const d = new Date(t); const now = new Date(); return !t ? '' : d.toDateString() === now.toDateString() ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }); };
const Linked = ({ text }) => text.split(/(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/).map((x, i) => i % 2 ? <a key={i} href={x} target="_blank" rel="noreferrer">{x}</a> : x);

// What you see while it loads has the shape of what comes
const Bones = ({ children }) => <div className="bones" role="status" aria-label="Loading"><div aria-hidden="true">{children}</div></div>;
const bar = (width, low) => <i className={low ? 'low' : undefined} style={{ width }} />;
const Waiting = () => <Bones><ul className="plain mails">{[[32, 52], [24, 64], [40, 46], [28, 58], [36, 40]].map(([a, b], i) => <li key={i} className="item"><span className="tx"><span className="row">{bar(`${a}%`)}{bar('38px', true)}</span>{bar(`${b}%`, true)}</span></li>)}</ul></Bones>;

// The list already knows who wrote and what about, so only the text has to come
function Letter({ base, of }) {
  const mail = useLoad(`${base}/${of.id}`); const m = mail.data || of;
  return <article className="letter"><h2>{m.subject || 'No subject'}</h2><dl className="small muted"><div><dt>From</dt><dd>{m.name ? `${m.name} ` : ''}{m.from && `<${m.from}>`}</dd></div><div><dt>To</dt><dd>{m.to.join(', ')}</dd></div>{!!m.cc?.length && <div><dt>Cc</dt><dd>{m.cc.join(', ')}</dd></div>}<div><dt>Date</dt><dd>{m.date ? new Date(m.date).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</dd></div></dl>
    {!mail.data && !mail.error ? <Bones>{[88, 96, 72, 91, 44].map((w) => <i key={w} style={{ width: `${w}%` }} />)}</Bones> : <Loaded of={mail}>{() => <><p className="lettertext">{m.text ? <Linked text={m.text} /> : <span className="muted">This mail has no text.</span>}</p>
    {!!m.files.length && <ul className="list flat" aria-label="Attachments">{m.files.map((f, i) => <li key={i}><a className="item" href={`/api/${base}/${m.id}/files/${i}`} download={f.name || 'file'}><span className="tx"><span className="t cut">{f.name || 'File'}</span></span><span className="muted small">{bytes(f.size || 0)}</span></a></li>)}</ul>}</>}</Loaded>}</article>;
}
function Letters({ base, address, onOpen, again }) {
  const [find, setFind] = useState(''); const [q, setQ] = useState(''); useEffect(() => { const t = setTimeout(() => setQ(find.trim()), 400); return () => clearTimeout(t); }, [find]);
  const list = useLoad(base && `${base}?q=${encodeURIComponent(q)}`, ['mailboxes']); const { reload } = list; useEffect(() => { if (again) reload(); }, [again, reload]);
  return <><div className="mailfind">{base && <Text value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search mail" aria-label="Search mail" enterKeyHint="search" allowClear />}</div>
    {!list.data && !list.error ? <Waiting /> : <Loaded of={list} page>{(l) => l.length ? <ul className="plain mails">{l.map((m) => <li key={m.id}><button type="button" className={`item ${m.unread ? 'unread' : ''}`} onClick={() => onOpen(m)}><span className="tx"><span className="row"><span className="t cut grow">{m.out ? `To ${m.to.join(', ')}` : m.name || m.from || 'Unknown'}</span><span className="muted small">{day(m.date)}</span></span><span className="row"><span className="d cut grow">{m.subject || 'No subject'}</span>{m.unread && <span className="dot" role="img" aria-label="Unread" />}</span></span></button></li>)}</ul>
      : q ? <Empty icon="search" title="Nothing found" text={`No mail matches “${q}”.`} /> : <Empty icon="mail" title="No mail yet" text={address ? `What arrives at ${address} shows up here.` : 'New mail shows up here.'} />}</Loaded>}</>;
}
export function MailPanel({ agent, onClose }) {
  const boxes = useLoad(`agents/${agent.id}/mail`, ['mailboxes']); const [pick, setPick] = useState(''); const [open, setOpen] = useState(null); const [again, setAgain] = useState(0); const setup = `/agent/${agent.id}?mail`;
  const all = boxes.data || []; const on = all.filter((b) => b.enabled && b.kind !== 'mcp'); const box = on.find((b) => b.id === pick) || on[0]; const base = box && `agents/${agent.id}/mail/${box.id}/messages`; const waits = !boxes.data && !boxes.error;
  const nothing = (title, text, act) => <Empty icon="mail" title={title} text={text}><Btn type="button" onClick={() => go(setup)}>{act}</Btn></Empty>;
  return <><header className="top">{open && <IconButton icon="back" label="Back to the list" onClick={() => setOpen(null)} />}<div className="grow">{on.length > 1 && !open ? <Choose label="Mailbox" variant="borderless" value={box.id} onChange={setPick} options={on.map((b) => [b.id, b.address || b.mailbox])} /> : <><h2 className="cut">Mailbox</h2>{box && <p className="muted small cut">{box.address || box.mailbox}</p>}</>}</div>
    {box && !open && <IconButton icon="reload" label="Look for new mail" onClick={() => setAgain((n) => n + 1)} />}{!!all.length && <IconButton icon="settings" label="Mail settings" onClick={() => go(setup)} />}<IconButton icon="close" label="Close" onClick={onClose} /></header>
    <div className="mailbody">{box || waits ? <><div className="maillist" hidden={!!open}><Letters key={pick} base={base} address={box?.address} onOpen={setOpen} again={again} /></div>{open && box && <Letter key={open.id} base={base} of={open} />}</>
      : <Loaded of={boxes} page>{() => !all.length ? nothing('No mailbox yet', `Connect one and ${agent.name} can work with its mail.`, 'Connect a mailbox')
        : all.some((b) => b.enabled) ? nothing('Nothing to show here', `${agent.name} reads this mailbox through an MCP connection.`, 'Mail settings')
          : nothing('This mailbox is switched off', 'Switch it on to read its mail here.', 'Mail settings')}</Loaded>}</div></>;
}
