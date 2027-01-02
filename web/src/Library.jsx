// The models on the server: which one is in use, which others there are, and getting more of them
import { useEffect, useState } from 'react';
import { attempt, del, get, loadMe, patch, post, useLoad, useStore } from './lib.js';
import { Btn, Do, Form, IconButton, Loaded, More, Sheet, Sure, Text } from './ui.jsx';

const KIND = { chat: 'Chat', image: 'Images', speech: 'Voice', transcribe: 'Dictation', embedding: 'File search' }; const ORDER = Object.keys(KIND);
const size = (b) => !b ? '' : b < 1e9 ? `${Math.max(1, Math.round(b / 1e6))} MB` : `${(b / 1e9).toFixed(1).replace('.0', '')} GB`; const line = (...x) => x.filter(Boolean).join(' · ');
const left = (s) => !s || !Number.isFinite(s) ? '' : s < 60 ? 'less than a minute left' : s < 5400 ? `${Math.round(s / 60)} min left` : `${Math.round(s / 3600)} hours left`;
const sorted = (l) => [...l].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.active - a.active); const moving = ['starting', 'on', 'finishing', 'waiting'];

function Coming({ d, act }) {
  const part = d.total ? Math.min(1, d.done / d.total) : 0; const word = { waiting: 'Waiting for the one before it', starting: 'Starting', finishing: 'Checking the files', paused: `Paused at ${Math.floor(part * 100)}%` }[d.state];
  return <li><div className="row"><span className="tx"><span className="t cut">{d.name}</span>{d.state === 'failed' ? <span className="d bad" role="alert">{d.error || 'The download stopped.'}</span> : <span className="d num">{word ? line(word, size(d.total)) : line(`${Math.floor(part * 100)}%`, `${size(d.done) || '0 MB'} of ${size(d.total)}`, d.speed && `${size(d.speed)}/s`, left(d.left))}</span>}</span>
    {['paused', 'failed'].includes(d.state) ? <IconButton icon={d.state === 'failed' ? 'reload' : 'play'} label={`${d.state === 'failed' ? 'Try again' : 'Continue'}: ${d.name}`} onClick={() => act(() => patch(`library/downloads/${d.id}`, { state: 'on' }))} /> : d.state !== 'finishing' && <IconButton icon="pause" label={`Pause ${d.name}`} onClick={() => act(() => patch(`library/downloads/${d.id}`, { state: 'paused' }))} />}
    <IconButton icon="close" label={`Cancel ${d.name}`} onClick={() => act(() => del(`library/downloads/${d.id}`))} /></div>
    {d.state !== 'failed' && <progress aria-label={`Downloading ${d.name}`} {...(!['starting', 'finishing'].includes(d.state) && { value: part })} />}</li>;
}
const Get = ({ name, m, act, kind }) => <li className="row"><span className="tx"><span className="t cut">{name}</span><span className="d">{line(kind && KIND[kind], size(m.bytes ?? m.gb * 1e9), m.why)}</span></span>{m.fits !== 'no' && <Do aria-label={`Download ${name}`} busy="Starting…" act={act}>Download</Do>}</li>;
function Shop({ d, set, onClose }) {
  const [hub, setHub] = useState(null); const start = async (b) => { set(await post('library/downloads', b)); onClose(); };
  return <Sheet title="Get more models" onClose={onClose}>{d.offers.length ? <ul className="list">{sorted(d.offers).map((o) => <Get key={o.id} name={o.name} kind={o.kind} m={o} act={() => start({ pack: o.id })} />)}</ul> : <p className="muted">You have every model Qowdi offers for this computer.</p>}
    <h3>A chat model from Hugging Face</h3><Form className="stack" onSend={async (f) => { setHub(null); setHub(await get(`library/hub?repo=${encodeURIComponent(f.repo.trim())}`)); }}>{(busy) => <div className="row"><Text name="repo" required aria-label="Name on Hugging Face" placeholder="owner/model-GGUF" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /><Btn disabled={busy}>{busy ? 'Looking…' : 'Find'}</Btn></div>}</Form>
    {hub && <ul className="list">{hub.models.map((m) => <Get key={m.file} name={m.name} m={m} act={() => start({ repo: hub.repo, file: m.file })} />)}</ul>}
    <p className="muted small">{d.memoryGB} GB memory · {d.freeGB} GB storage free, and Qowdi always leaves {d.keepFreeGB} GB</p></Sheet>;
}
export function Library({ bare }) {
  const of = useLoad('library', ['library', 'status']); const [now, setNow] = useState(null); const [more, setMore] = useState(false); const [drop, setDrop] = useState(null); const ready = useStore((x) => x.me.status.state.ready); const d = of.data && (now?.from === of.data ? now.d : of.data); const set = (v) => setNow({ from: of.data, d: v }); const busy = d?.downloads.some((x) => moving.includes(x.state));
  // The server does not send every step, so the page asks while something is coming in.
  useEffect(() => { if (!busy) return; const t = setInterval(of.reload, 1000); return () => clearInterval(t); }, [busy, of.reload]);
  const act = (work) => attempt(async () => { set(await work()); await loadMe(); });
  return <section>{!bare && <div className="row"><h2 className="grow">Local models</h2>{d && <Btn type="button" onClick={() => setMore(true)}>Get more</Btn>}</div>}<Loaded of={{ ...of, data: d }} rows={4} end>{(d) => <>{d.installed.length + d.downloads.length ? <ul className="list parts">{d.downloads.map((x) => <Coming key={x.id} d={x} act={act} />)}
    {sorted(d.installed).map((m) => <li key={m.id} className="row"><span className="tx"><span className="t cut">{m.name}</span><span className="d">{m.missing ? 'The file is gone' : line(KIND[m.kind] || m.kind, size(m.bytes), m.active && (ready[m.kind] ? 'Ready' : 'Sleeping'), !m.active && !!m.used.length && `Used by ${m.used.join(', ')}`)}</span></span>{m.active ? <span className="muted small">In use</span> : <>{!m.missing && <Do aria-label={`Use ${m.name}`} busy="Switching…" act={async () => { set(await post('library/switch', { id: m.id })); await loadMe(); }} done={`${m.name} is in use now`}>Use</Do>}<More label={`More about ${m.name}`} items={[['trash', m.ours ? 'Delete' : 'Remove from the list', () => setDrop(m), true]]} /></>}</li>)}</ul> : <p className="muted">There are no models on this server yet.</p>}
    <div className="row"><p className="muted small grow">{d.memoryGB} GB memory · {d.freeGB} GB storage free</p>{bare && <Btn type="button" onClick={() => setMore(true)}>Get more</Btn>}</div></>}</Loaded>
    {more && <Shop d={d} set={set} onClose={() => setMore(false)} />}
    {drop && <Sure title={drop.ours ? `Delete ${drop.name}?` : `Remove ${drop.name} from the list?`} text={drop.ours ? `This frees ${size(drop.bytes) || 'its space'}. You can download it again later.` : 'The file stays where it is.'} yes={drop.ours ? 'Delete' : 'Remove'} onClose={() => setDrop(null)} onYes={async () => { set(await del(`library/${drop.id}`)); await loadMe(); }} />}</section>;
}
