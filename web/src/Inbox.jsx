import { useEffect, useState } from 'react';
import { go, useLoad } from './lib.js';
import { Btn, Calm, Choose, IconButton, Loaded, Text } from './ui.jsx';
import { bytes } from './AgentParts.jsx';

// The mailbox of an agent next to the chat. Only to read: looking here changes nothing in the mailbox.
const day = (t) => { const d = new Date(t); const now = new Date(); return !t ? '' : d.toDateString() === now.toDateString() ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }); };
const Linked = ({ text }) => text.split(/(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/).map((x, i) => i % 2 ? <a key={i} href={x} target="_blank" rel="noreferrer">{x}</a> : x);

function Letter({ base, id }) {
  const mail = useLoad(`${base}/${id}`);
  return <Loaded of={mail} rows={3}>{(m) => <article className="letter"><h2>{m.subject || 'No subject'}</h2><dl className="small muted"><div><dt>From</dt><dd>{m.name ? `${m.name} ` : ''}{m.from && `<${m.from}>`}</dd></div><div><dt>To</dt><dd>{m.to.join(', ')}</dd></div>{!!m.cc?.length && <div><dt>Cc</dt><dd>{m.cc.join(', ')}</dd></div>}<div><dt>Date</dt><dd>{m.date ? new Date(m.date).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</dd></div></dl>
    <p className="lettertext">{m.text ? <Linked text={m.text} /> : <span className="muted">This mail has no text.</span>}</p>
    {!!m.files.length && <ul className="list flat" aria-label="Attachments">{m.files.map((f, i) => <li key={i}><a className="item" href={`/api/${base}/${id}/files/${i}`} download={f.name || 'file'}><span className="tx"><span className="t cut">{f.name || 'File'}</span></span><span className="muted small">{bytes(f.size || 0)}</span></a></li>)}</ul>}</article>}</Loaded>;
}
function Letters({ base, onOpen, again }) {
  const [find, setFind] = useState(''); const [q, setQ] = useState(''); useEffect(() => { const t = setTimeout(() => setQ(find.trim()), 400); return () => clearTimeout(t); }, [find]);
  const list = useLoad(`${base}?q=${encodeURIComponent(q)}`, ['mailboxes']); const { reload } = list; useEffect(() => { if (again) reload(); }, [again, reload]);
  return <><div className="mailfind"><Text type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search mail" aria-label="Search mail" allowClear /></div>
    <Loaded of={list} rows={6} page>{(l) => l.length ? <ul className="plain mails">{l.map((m) => <li key={m.id}><button type="button" className={`item ${m.unread ? 'unread' : ''}`} onClick={() => onOpen(m.id)}><span className="tx"><span className="row"><span className="t cut grow">{m.out ? `To ${m.to.join(', ')}` : m.name || m.from || 'Unknown'}</span><span className="muted small">{day(m.date)}</span></span><span className="d cut">{m.subject || 'No subject'}</span></span>{m.unread && <span className="dot" role="img" aria-label="Unread" />}</button></li>)}</ul> : <Calm icon="mail" title={q ? `Nothing found for “${q}”` : 'No mail yet'} />}</Loaded></>;
}
export function MailPanel({ agent, onClose }) {
  const boxes = useLoad(`agents/${agent.id}/mail`, ['mailboxes']); const [pick, setPick] = useState(''); const [open, setOpen] = useState(null); const [again, setAgain] = useState(0); const setup = `/agent/${agent.id}?mail`;
  const all = boxes.data || []; const on = all.filter((b) => b.enabled && b.kind !== 'mcp'); const box = on.find((b) => b.id === pick) || on[0]; const base = box && `agents/${agent.id}/mail/${box.id}/messages`;
  return <><header className="top">{open && <IconButton icon="back" label="Back to the list" onClick={() => setOpen(null)} />}<div className="grow">{on.length > 1 && !open ? <Choose label="Mailbox" variant="borderless" value={box.id} onChange={setPick} options={on.map((b) => [b.id, b.address || b.mailbox])} /> : <><h2 className="cut">Mailbox</h2>{box && <p className="muted small cut">{box.address || box.mailbox}</p>}</>}</div>
    {box && !open && <IconButton icon="reload" label="Look for new mail" onClick={() => setAgain((n) => n + 1)} />}{!!all.length && <IconButton icon="settings" label="Mail settings" onClick={() => go(setup)} />}<IconButton icon="close" label="Close" onClick={onClose} /></header>
    <div className="mailbody"><Loaded of={boxes} rows={6} page>{() => box ? <><div className="maillist" hidden={!!open}><Letters key={box.id} base={base} onOpen={setOpen} again={again} /></div>{open && <Letter key={open} base={base} id={open} />}</>
      : all.length ? <Calm icon="mail" title={all.some((b) => b.enabled) ? `${agent.name} reads this mailbox through an MCP connection, so it cannot be shown here` : 'This mailbox is switched off'}><Btn type="button" onClick={() => go(setup)}>Mail settings</Btn></Calm>
        : <Calm icon="mail" title={`${agent.name} has no mailbox yet`}><Btn type="button" onClick={() => go(setup)}>Connect a mailbox</Btn></Calm>}</Loaded></div></>;
}
