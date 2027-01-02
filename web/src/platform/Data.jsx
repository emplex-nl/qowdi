import { CopyButton, Segmented } from '@lobehub/ui';
import { AudioLines, Box, Braces, FileText, Image, KeyRound, Layers, Library, MessageSquare, Mic } from 'lucide-react';
import { useRef, useState } from 'react';
import { ago, attempt, call, copy, count, del, get, money, post, useLoad, useStore } from '../lib.js';
import { isCloud, nameOf } from '../providers.jsx';
import { Btn, Choose, Do, Field, Form, IconButton, Loaded, More, Nothing, Sheet, Sure, Text } from '../ui.jsx';
import { at, contentOf, fetchV1, formOf, size, useV1, useWatch, v1 } from './api.js';

const KIND = { chat: 'Chat', live: 'Live calls', image: 'Images', speech: 'Speech', transcription: 'Transcription', transcribe: 'Transcription', embedding: 'Embeddings' };
const day = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const Pick = ({ label, value, onChange, options }) => <Segmented aria-label={label} value={value} onChange={onChange} options={options.map(([value, label]) => ({ value, label }))} style={{ justifySelf: 'start' }} />;
const Light = ({ ok }) => <span className={`light ${ok ? 'ok' : 'no'}`} role="img" aria-label={ok ? 'OK' : 'Error'} />;
const Facts = ({ of }) => <dl className="facts">{of.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
const Id = ({ children }) => <span className="row" style={{ gap: 4 }}><code className="cut">{children}</code><CopyButton content={children} size="small" /></span>;

export function Usage() {
  const [days, setDays] = useState('30'); const u = useLoad(`usage?days=${days}`);
  return <><Pick label="Period" value={days} onChange={setDays} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} /><Loaded of={u}>{(d) => {
    const map = new Map(d.days.map((x) => [x.day, x])); const all = Array.from({ length: Number(days) }, (_, i) => { const t = new Date(); t.setDate(t.getDate() - days + 1 + i); const k = t.toLocaleDateString('sv'); return map.get(k) || { day: k, requests: 0, tokens: 0, cost: 0 }; });
    const top = Math.max(1, ...all.map((x) => x.tokens)); const sum = (k) => all.reduce((n, x) => n + x[k], 0);
    if (!sum('requests')) return <Nothing>No requests yet</Nothing>;
    return <><div className="numbers">{[['Tokens', count(sum('tokens'))], ['Requests', count(sum('requests'))], ['Cost', money(sum('cost'))]].map(([k, v]) => <div key={k}><span className="muted small">{k}</span><b>{v}</b></div>)}</div>
      <figure><div className="bars" role="img" aria-label={`Tokens per day. Busiest day: ${count(top)}.`}>{all.map((x) => <div key={x.day} className={x.tokens ? undefined : 'none'} title={`${day(x.day)}: ${count(x.tokens)} tokens`} style={{ height: `${x.tokens / top * 100}%` }} />)}</div><figcaption className="row muted small"><span className="grow">{day(all[0].day)}</span><span>Today</span></figcaption></figure>
      <section><h2>Models</h2><ul className="list">{d.models.map((m, i) => <li key={i} className="row"><span className="tx"><span className="t cut">{m.model}</span><span className="d cut">{KIND[m.kind] || m.kind} · {m.engine === 'local' ? 'Local' : nameOf(m.engine)}</span></span><span className="tx end"><span className="t">{/chat|embedding/.test(m.kind) ? `${count(m.input + m.output)} tokens` : many(m.requests, 'request')}</span><span className="d">{m.cost ? money(m.cost) : 'Free'}</span></span></li>)}</ul></section></>;
  }}</Loaded></>;
}

const many = (n, what) => `${count(n)} ${what}${n === 1 ? '' : 's'}`;
const amount = ({ path, input, output }) => { const n = input + output; if (!n) return ''; const word = path.includes('/images/') ? 'picture' : path.endsWith('/speech') ? 'character' : 'token'; return `${count(n)} ${word}${n === 1 ? '' : 's'}`; };
export function Logs() {
  const [errors, setErrors] = useState('all'); const first = useLoad(`platform/logs?limit=50${errors === 'errors' ? '&errors=1' : ''}`); const [more, setMore] = useState({ of: '', list: [] }); const [open, setOpen] = useState(null);
  const old = more.of === errors ? more.list : []; const list = [...(first.data || []), ...old]; const end = more.of === errors && more.end;
  const next = async () => { const l = await get(`platform/logs?limit=50&before=${list.at(-1).created}${errors === 'errors' ? '&errors=1' : ''}`); setMore({ of: errors, list: [...old, ...l], end: l.length < 50 }); };
  return <><div className="row"><Pick label="Show" value={errors} onChange={setErrors} options={[['all', 'All'], ['errors', 'Errors']]} /><span className="grow" /><IconButton icon="reload" label="Refresh" onClick={() => { setMore({ of: '', list: [] }); first.reload(); }} /></div>
    <Loaded of={first}>{() => list.length ? <><ul className="list">{list.map((l) => <li key={l.id} className="row"><button type="button" className="rowlink" onClick={() => setOpen(l)}><Light ok={l.status < 400} /><span className="tx"><span className="t mono cut">{l.path}</span><span className="d cut">{l.key_name || 'Playground'} · {ago(l.created)}</span></span><span className="tx end"><span className="t">{(l.ms / 1000).toFixed(1)} s</span><span className="d">{l.status >= 400 ? `Error ${l.status}` : amount(l)}</span></span></button></li>)}</ul>{list.length >= 50 && !end && <div><Do act={next}>Show more</Do></div>}</> : <Nothing>{errors === 'errors' ? 'No errors' : 'No requests yet'}</Nothing>}</Loaded>
    {open && <Sheet title="Request" onClose={() => setOpen(null)}>{open.error && <p className="bad">{open.error}</p>}<Facts of={[['Endpoint', <code>{open.method} {open.path}</code>], ['Status', open.status], ['Time', new Date(open.created).toLocaleString('en-GB')], ['Took', `${(open.ms / 1000).toFixed(2)} s`], ['Model', open.model], ['Key', open.key_name || 'Playground'], ['Tokens', open.input + open.output ? `${count(open.input)} in, ${count(open.output)} out` : null], ['Request ID', <Id>{open.id}</Id>]]} /></Sheet>}</>;
}

export function Keys() {
  const keys = useLoad('keys'); const limits = useLoad('platform/limits'); const [made, setMade] = useState(null); const [gone, setGone] = useState(null); const [limit, setLimit] = useState(null);
  const words = (l) => l && [l.minute && `${count(l.minute)} requests a minute`, l.day && `${count(l.day)} tokens a day`].filter(Boolean).join(', ');
  return <><Form className="row" onSend={async (f, el) => { setMade(await post('keys', f)); el.reset(); keys.reload(); }}><Text name="name" required maxLength={80} aria-label="Key name" placeholder="Key name" autoComplete="off" /><Btn main>Create</Btn></Form>
    <Loaded of={keys}>{(l) => l.length ? <ul className="list">{l.map((k) => <li key={k.id} className="row"><KeyRound size={18} aria-hidden="true" className="muted" /><span className="tx"><span className="t cut">{k.name}</span><span className="d cut"><code>{k.prefix}</code> · {k.used ? ago(k.used) : 'Never used'}</span>{words(limits.data?.[k.id]) && <span className="d cut">{words(limits.data[k.id])}</span>}</span><More label={`More for ${k.name}`} items={[['settings', 'Limits', () => setLimit(k)], ['trash', 'Revoke', () => setGone(k), true]]} /></li>)}</ul> : <Nothing>No keys yet</Nothing>}</Loaded>
    {made && <Sheet title="Copy your key" onClose={() => setMade(null)}><p className="muted">It is shown only once.</p><pre className="block wrapped">{made.key}</pre><div className="ends"><Btn type="button" main onClick={() => copy(made.key)}>Copy</Btn></div></Sheet>}
    {limit && <Sheet title={`Limits for ${limit.name}`} width={440} onClose={() => setLimit(null)}><Form onSend={async (f) => { await call('PUT', `platform/limits/${limit.id}`, { minute: Number(f.minute) || 0, day: Number(f.day) || 0 }); setLimit(null); limits.reload(); }}><Field label="Requests a minute" name="minute" type="number" min="0" placeholder="No limit" defaultValue={limits.data?.[limit.id]?.minute || ''} /><Field label="Tokens a day" name="day" type="number" min="0" placeholder="No limit" defaultValue={limits.data?.[limit.id]?.day || ''} /><div className="ends"><Btn main>Save</Btn></div></Form></Sheet>}
    {gone && <Sure title={`Revoke ${gone.name}?`} text="Apps using this key stop working immediately." yes="Revoke" onClose={() => setGone(null)} onYes={async () => { await del(`keys/${gone.id}`); keys.reload(); }} />}</>;
}

const SIGN = { chat: MessageSquare, image: Image, speech: AudioLines, transcribe: Mic, embedding: Braces }; const PLAY = { chat: 'playground', image: 'images', speech: 'speech', transcribe: 'transcription' };
export function Models() {
  const list = useV1('models'); const ready = useStore((s) => s.me.status.state.ready);
  return <><Loaded of={list}>{({ data }) => <ul className="list">{data.map((m) => { const I = SIGN[m.kind] || Box; return <li key={m.kind} className="row"><I size={18} aria-hidden="true" className="muted" /><span className="tx"><span className="t cut">{m.id}</span><span className="d cut">{KIND[m.kind]} · {isCloud(m.owned_by) ? nameOf(m.owned_by) : ready[m.kind] ? 'Ready' : 'Starts when used'}</span></span><CopyButton content={m.id} />{PLAY[m.kind] && <a className="small" href={`/platform/${PLAY[m.kind]}`}>Try</a>}</li>; })}</ul>}</Loaded><p className="muted small">Change them in <a href="/settings/models">Settings</a>.</p></>;
}

const PURPOSE = { assistants: 'Search', batch: 'Batch', batch_output: 'Batch result', vision: 'Vision', user_data: 'Input', evals: 'Evals' };
// .jsonl is almost always meant for a batch
const sendFile = (f) => v1('POST', 'files', formOf({ purpose: /\.jsonl$/i.test(f.name) ? 'batch' : 'assistants', file: f }));
function Upload({ done, main, children = 'Upload' }) { const pick = useRef(); const [busy, setBusy] = useState(false); return <><input ref={pick} type="file" multiple hidden onChange={async (e) => { const l = [...e.target.files]; e.target.value = ''; setBusy(true); await attempt(async () => { for (const f of l) await done(await sendFile(f)); }); setBusy(false); }} /><Btn type="button" main={main} loading={busy} onClick={() => pick.current.click()}>{children}</Btn></>; }
export function Files() {
  const files = useV1('files?limit=1000'); const [gone, setGone] = useState(null);
  return <><div className="row"><span className="grow muted small">{files.data && `${many(files.data.data.length, 'file')} · ${size(files.data.data.reduce((n, f) => n + f.bytes, 0))}`}</span><Upload main done={files.reload} /></div>
    <Loaded of={files}>{({ data }) => data.length ? <ul className="list">{data.map((f) => <li key={f.id} className="row"><FileText size={18} aria-hidden="true" className="muted" /><span className="tx"><span className="t cut">{f.filename}</span><span className="d cut">{PURPOSE[f.purpose] || f.purpose} · {size(f.bytes)} · {at(f.created_at)}</span></span><More label={`More for ${f.filename}`} items={[['download', 'Download', () => Object.assign(document.createElement('a'), { href: contentOf(f.id), download: f.filename }).click()], ['copy', 'Copy ID', () => copy(f.id)], ['trash', 'Delete', () => setGone(f), true]]} /></li>)}</ul> : <Nothing>No files yet</Nothing>}</Loaded>
    {gone && <Sure title={`Delete ${gone.filename}?`} text="It also disappears from your vector stores." yes="Delete" onClose={() => setGone(null)} onYes={async () => { await v1('DELETE', `files/${gone.id}`); files.reload(); }} />}</>;
}

export function Stores() {
  const list = useV1('vector_stores?limit=100'); const [open, setOpen] = useState(null); const [gone, setGone] = useState(null); useWatch(list, list.data?.data.some((s) => s.status === 'in_progress'));
  return <><Form className="row" onSend={async (f, el) => { const s = await v1('POST', 'vector_stores', f); el.reset(); list.reload(); setOpen(s); }}><Text name="name" required maxLength={80} aria-label="Name" placeholder="Name" autoComplete="off" /><Btn main>Create</Btn></Form>
    <Loaded of={list}>{({ data }) => data.length ? <ul className="list">{data.map((s) => <li key={s.id} className="row"><button type="button" className="rowlink" onClick={() => setOpen(s)}><Library size={18} aria-hidden="true" className="muted" /><span className="tx"><span className="t cut">{s.name || 'Untitled'}</span><span className="d cut">{s.status === 'in_progress' ? 'Reading files…' : `${many(s.file_counts.total, 'file')} · ${size(s.usage_bytes)}`}</span></span></button><More label={`More for ${s.name}`} items={[['copy', 'Copy ID', () => copy(s.id)], ['trash', 'Delete', () => setGone(s), true]]} /></li>)}</ul> : <Nothing>No vector stores yet</Nothing>}</Loaded>
    {open && <Store s={open} onClose={() => { setOpen(null); list.reload(); }} />}
    {gone && <Sure title={`Delete ${gone.name || 'this store'}?`} text="The files themselves stay." yes="Delete" onClose={() => setGone(null)} onYes={async () => { await v1('DELETE', `vector_stores/${gone.id}`); list.reload(); }} />}</>;
}
function Store({ s, onClose }) {
  const mine = useV1(`vector_stores/${s.id}/files?limit=100`); const files = useV1('files?limit=1000'); const [hits, setHits] = useState(null); useWatch(mine, mine.data?.data.some((f) => f.status === 'in_progress'));
  const name = (id) => files.data?.data.find((f) => f.id === id)?.filename || id; const inside = new Set(mine.data?.data.map((f) => f.id)); const other = (files.data?.data || []).filter((f) => !inside.has(f.id) && !/batch/.test(f.purpose));
  const add = (f) => attempt(async () => { await v1('POST', `vector_stores/${s.id}/files`, { file_id: f.id }); files.reload(); mine.reload(); });
  return <Sheet title={s.name || 'Vector store'} width={640} onClose={onClose}><Id>{s.id}</Id>
    <div className="row"><Upload done={add}>Upload file</Upload>{!!other.length && <span className="grow"><Choose label="Add a file you have" placeholder="Add a file you have" value={null} onChange={(id) => add({ id })} options={other.map((f) => [f.id, f.filename])} style={{ width: '100%' }} /></span>}</div>
    <Loaded of={mine}>{({ data }) => data.length ? <ul className="list">{data.map((f) => <li key={f.id} className="row"><span className="tx"><span className="t cut">{name(f.id)}</span><span className={`d cut ${f.status === 'failed' ? 'bad' : ''}`}>{f.status === 'in_progress' ? 'Reading…' : f.status === 'failed' ? f.last_error?.message || 'Failed' : size(f.usage_bytes)}</span></span><IconButton icon="close" label={`Remove ${name(f.id)}`} onClick={() => attempt(async () => { await v1('DELETE', `vector_stores/${s.id}/files/${f.id}`); mine.reload(); })} /></li>)}</ul> : <p className="muted">No files yet</p>}</Loaded>
    {!!mine.data?.data.length && <Form className="row" onSend={async (f) => setHits((await v1('POST', `vector_stores/${s.id}/search`, { query: f.query, max_num_results: 5 })).data)}>{(busy) => <><Text name="query" required maxLength={500} aria-label="Test search" placeholder="Test search" autoComplete="off" /><Btn loading={busy}>Search</Btn></>}</Form>}
    {hits && (hits.length ? <ul className="list">{hits.map((h, i) => <li key={i} className="hit"><span className="row small"><strong className="grow cut">{h.filename}</strong><span className="muted">{Math.round(h.score * 100)}%</span></span><p className="small clamp">{h.content.map((c) => c.text).join('\n')}</p></li>)}</ul> : <p className="muted">Nothing found</p>)}</Sheet>;
}

const WORKING = ['validating', 'in_progress', 'finalizing', 'cancelling']; const STATE = { validating: 'Checking', in_progress: 'Running', finalizing: 'Finishing', completed: 'Done', failed: 'Failed', cancelled: 'Cancelled', cancelling: 'Cancelling', expired: 'Expired' };
// The requests say themselves which endpoint they are for.
const endpointOf = async (id) => { try { return JSON.parse((await (await fetchV1('GET', `files/${id}/content`)).text()).split('\n')[0]).url || '/v1/responses'; } catch { return '/v1/responses'; } };
export function Batches() {
  const list = useV1('batches?limit=100'); const files = useV1('files?purpose=batch&limit=1000'); const [making, setMaking] = useState(null); const [openId, setOpen] = useState(null); useWatch(list, list.data?.data.some((b) => WORKING.includes(b.status)));
  const name = (id) => files.data?.data.find((f) => f.id === id)?.filename || id; const open = list.data?.data.find((b) => b.id === openId); const done = (b) => b.request_counts.completed + b.request_counts.failed;
  return <><div className="row"><span className="grow" /><Btn type="button" main onClick={() => setMaking({ file: files.data?.data[0]?.id || null })}>New batch</Btn></div>
    <Loaded of={list}>{({ data }) => data.length ? <ul className="list">{data.map((b) => <li key={b.id} className="row"><button type="button" className="rowlink" onClick={() => setOpen(b.id)}><Layers size={18} aria-hidden="true" className="muted" /><span className="tx"><span className="t cut">{name(b.input_file_id)}</span><span className="d cut"><code>{b.endpoint}</code> · {at(b.created_at)}</span></span><span className="tx end"><span className="t">{STATE[b.status]}</span><span className="d">{b.request_counts.total ? `${done(b)} of ${b.request_counts.total}` : ''}</span></span></button></li>)}</ul> : <Nothing>No batches yet</Nothing>}</Loaded>
    {making && <Sheet title="New batch" onClose={() => setMaking(null)}><Field label="Requests" hint="A .jsonl file with one request per line" group><div className="row">{!!files.data?.data.length && <span className="grow"><Choose label="Requests" value={making.file} onChange={(file) => setMaking({ ...making, file })} options={files.data.data.map((f) => [f.id, f.filename])} style={{ width: '100%' }} /></span>}<Upload done={async (f) => { await files.reload(); setMaking((m) => ({ ...m, file: f.id })); }} /></div></Field><div className="ends"><Do main disabled={!making.file} act={async () => { await v1('POST', 'batches', { input_file_id: making.file, endpoint: await endpointOf(making.file), completion_window: '24h' }); setMaking(null); list.reload(); }}>Start</Do></div></Sheet>}
    {open && <Sheet title={name(open.input_file_id)} onClose={() => setOpen(null)}>{open.errors?.data?.[0] && <p className="bad">{open.errors.data[0].message}</p>}<Facts of={[['Status', STATE[open.status]], ['Endpoint', <code>{open.endpoint}</code>], ['Done', open.request_counts.completed], ['Failed', open.request_counts.failed || null], ['Started', at(open.created_at)], ['Finished', open.completed_at && at(open.completed_at)], ['ID', <Id>{open.id}</Id>]]} /><div className="ends">{WORKING.includes(open.status) && <Do act={async () => { await v1('POST', `batches/${open.id}/cancel`, {}); list.reload(); }}>Cancel</Do>}{open.error_file_id && <Btn type="button" href={contentOf(open.error_file_id)} download="errors.jsonl">Errors</Btn>}{open.output_file_id && <Btn type="button" main href={contentOf(open.output_file_id)} download="results.jsonl">Download results</Btn>}</div></Sheet>}</>;
}
