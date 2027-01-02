import { ActionIcon } from '@lobehub/ui';
import { useEffect, useRef } from 'react';
import { ago, count, file, money, post, useLoad } from './lib.js';
import { Logo, nameOf } from './providers.jsx';
import { Do, Icon, IconButton, Loaded } from './ui.jsx';

// What an agent has in mind in this chat, and what its answers took. Only there with the plugin "Context and details".
export function useContext(id, busy) { const of = useLoad(id && `threads/${id}/context`, ['context', 'status', 'memories', 'skills', 'connectors', 'projects']); const was = useRef(busy); useEffect(() => { if (was.current && !busy) of.reload(); was.current = busy; }, [busy]); return of; }
const share = (d) => d.used === null || !d.limit ? null : Math.min(1, d.used / d.limit); const percent = (x) => x > 0 && x < 0.01 ? 'less than 1%' : `${Math.round(x * 100)}%`;
// A partner tells how full it is while it works, so the ring moves along.
const now = (d, live) => d.partner && live ? { ...d, used: live.used, limit: live.size } : d;
export function Ring({ of, live, on, onClick }) {
  if (!of.data) return null; const s = share(now(of.data, live)); const label = s === null ? 'Context and details' : `Context ${percent(s)} full`;
  return <ActionIcon className="ring" title={label} aria-label={label} aria-pressed={on} active={on} onClick={onClick} icon={<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="7.5" pathLength="100" />{s > 0 && <circle className="full" cx="10" cy="10" r="7.5" pathLength="100" strokeDasharray={`${Math.max(4, s * 100)} 100`} />}</svg>} />;
}

const PARTS = { instructions: 'Instructions and skills', memories: 'Memories', tools: 'Tools it can use', project: 'Project', notes: 'Notes from earlier', conversation: 'Messages', results: 'What tools found', files: 'Files you added' };
const time = (ms) => ms < 100 ? 'under 0.1 s' : ms < 9950 ? `${(ms / 1000).toFixed(1)} s` : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round(ms % 60_000 / 1000)} s`;
const exact = (n) => new Intl.NumberFormat('en').format(n); const about = (n) => exact(n < 1000 ? Math.round(n / 10) * 10 || n : Math.round(n / 100) * 100);
const bytes = (n) => n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`; const STATE = { failed: 'Failed', stopped: 'Stopped', declined: 'Declined' };

function Fill({ d, id, busy, reload }) {
  const s = share(d); const who = nameOf(d.engine);
  return <section><h2>Context</h2>{s === null ? <p>{d.asked ? `${who} does not say how full its memory is.` : `${who} says how full its memory is after its first answer.`}</p>
    : <><p className="much"><b>{percent(s)}</b><span className="muted">{d.partner ? `${exact(d.used)} of ${exact(d.limit)} tokens` : `About ${about(d.used)} of ${exact(d.limit)} tokens`}</span></p>
      <div className={`fills ${d.parts.length ? '' : 'one'}`} aria-hidden="true">{(d.parts.length ? d.parts : [{ id: 'instructions', tokens: d.used }]).map((p) => <i key={p.id} className={`p-${p.id}`} style={{ width: `${p.tokens / Math.max(d.limit, d.used) * 100}%` }} />)}</div>
      {!!d.parts.length && <ul className="plain legend">{d.parts.map((p) => <li key={p.id}><i className={`p-${p.id}`} aria-hidden="true" /><span className="grow">{PARTS[p.id]}</span><span className="num">{about(p.tokens)}</span></li>)}</ul>}
      <p className="muted small">{d.partner ? `Reported by ${who}. What fills it is not known here.` : `${d.counted ? `An estimate, set by the last answer, where the model counted ${exact(d.counted)}.` : 'An estimate from the length of the texts.'}${d.engine === 'openrouter' ? ` Qowdi uses at most ${exact(d.limit)} of an online model, also if it could take more.` : ''}`}</p></>}
    {!d.partner && <div className="tidy"><Do disabled={!d.canTidy || busy} busy="Writing notes…" done="Older messages are notes now" act={async () => { await post(`threads/${id}/context/notes`); await reload(); }}>Turn older messages into notes</Do><p className="muted small">{d.canTidy ? 'Makes room. All messages stay in the chat, and the agent goes on with the notes. This asks the model once.' : d.notes ? 'Everything but the newest messages is in the notes already.' : 'For when a chat gets long. The newest messages always stay as they are.'} It happens by itself after about {about(d.notesAt)} tokens of talk.</p>
      {d.notes && <details className="step"><summary><Icon name="less" size={14} />Read the notes</summary><p className="small notes">{d.notes}</p></details>}</div>}</section>;
}
const Fact = ({ name, children }) => <div><dt>{name}</dt><dd>{children ?? 'Not known'}</dd></div>;
function Answer({ a }) {
  const short = [STATE[a.state], a.ms !== null && time(a.ms), a.speed !== null && `${a.speed < 10 ? a.speed : Math.round(a.speed)} tokens/s`, a.cost !== null && money(a.cost), a.tools.length && `${a.tools.length} ${a.tools.length === 1 ? 'tool' : 'tools'}`].filter(Boolean).join(' · ');
  return <li><details className="answer"><summary><span className="grow"><span className="cut">{a.ask || 'By itself'}</span><small className="muted num">{short || 'No details kept'}</small></span><Icon name="less" size={16} /></summary>
    <dl className="facts pairs"><Fact name="When">{ago(a.created)}</Fact><Fact name="Time">{a.ms === null ? null : time(a.ms)}</Fact><Fact name="Read">{a.in === null ? null : `${exact(a.in)} tokens`}</Fact><Fact name="Wrote">{a.out === null ? null : `${exact(a.out)} tokens`}</Fact><Fact name="Cost">{a.engine === 'local' ? 'None, on your computer' : a.cost === null ? null : money(a.cost)}</Fact><Fact name="Model">{a.model || (a.engine ? nameOf(a.engine) : null)}</Fact></dl>
    {!!a.tools.length && <ul className="plain legend" aria-label="Tools used">{a.tools.map((c) => <li key={c.id}><span className="grow">{c.title}{STATE[c.status] && <span className={c.status === 'failed' ? 'bad' : 'muted'}> · {STATE[c.status]}</span>}</span><span className="num muted">{c.ms === null ? STATE[c.status] ? '' : 'Time not known' : time(c.ms)}</span></li>)}</ul>}</details></li>;
}
export function Context({ of, id, live, busy, onClose }) {
  return <><header className="top"><h2 className="grow">Context and details</h2><IconButton icon="close" label="Close context and details" onClick={onClose} /></header><div className="fill context"><Loaded of={of}>{(x) => { const d = now(x, live); const t = d.totals; return <>
    {of.error && <p className="bad small" role="alert">{of.error.message} This is from a moment ago.</p>}
    <Fill d={d} id={id} busy={busy} reload={of.reload} />
    <section><h2>Model</h2><p className="named"><Logo of={d.engine} size={20} /><span>{d.model || nameOf(d.engine)}{d.model && <><br /><span className="muted small">{d.engine === 'local' ? 'On your own computer' : nameOf(d.engine)}</span></>}</span></p></section>
    {!!t.answers && <section><h2>Answers</h2><dl className="facts pairs"><Fact name="Together">{`${count(t.answers)} ${t.answers === 1 ? 'answer' : 'answers'}${t.ms === null ? '' : `, ${time(t.ms)}`}`}</Fact>{t.out !== null && <Fact name="Tokens">{`${count(t.in || 0)} read, ${count(t.out)} written`}</Fact>}{t.cost !== null && <Fact name="Cost">{money(t.cost)}</Fact>}{d.spent > 0 && <Fact name={`Cost, says ${nameOf(d.engine)}`}>{money(d.spent)}</Fact>}</dl>
      <ul className="plain answers">{d.answers.map((a) => <Answer key={a.id} a={a} />)}</ul>{t.answers > d.answers.length && <p className="muted small">The newest {d.answers.length} of {t.answers}</p>}</section>}
    {!!d.files.length && <section><h2>Files</h2><ul className="plain legend">{d.files.map((f) => <li key={f.id}><a className="grow cut" href={file(f.id)} target="_blank" rel="noreferrer">{f.name}</a><span className="muted small">{f.from === 'you' ? 'From you' : 'Made here'}</span><span className="num muted small">{bytes(f.size)}</span></li>)}</ul></section>}
  </>; }}</Loaded></div></>;
}
