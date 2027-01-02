// Choosing a provider and a model: for everything, for one part of Qowdi, for an agent or for one session
import { useRef, useState } from 'react';
import { attempt, loadMe, patch, useLoad, useStore } from './lib.js';
import { Btn, Choices, Choose, Do, Field, Icon, Loaded, Sheet, Text, Tick } from './ui.jsx';
import { isCloud, isPartner, keyed, kindOf, Logo, nameOf, placesOf, PROVIDERS } from './providers.jsx';

export const price = (m, kind = 'chat') => kind !== 'chat' || !Number.isFinite(m.input + m.output) ? '' : m.input + m.output === 0 ? 'Free' : `$${+m.input.toFixed(2)} in · $${+m.output.toFixed(2)} out`;
// Search and choose a model from OpenRouter or Venice
export function Pick({ engine = 'openrouter', kind = 'chat', title, now, onPick, onClose }) {
  const list = useLoad(`${engine}/models?kind=${kind}`); const [q, setQ] = useState('');
  return <Sheet title={title} onClose={onClose}><Text type="search" aria-label="Search models" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
    <Loaded of={list}>{(l) => { const hit = l.filter((m) => `${m.name || ''} ${m.id}`.toLowerCase().includes(q.toLowerCase())); return hit.length ? <ul className="list flat models">{hit.slice(0, 120).map((m) => <li key={m.id}><button type="button" className="item" aria-current={m.id === now || undefined} onClick={() => onPick(m)}><span className="tx"><span className="t cut">{m.name || m.id}</span><span className="d cut">{m.id}</span></span><span className="muted small">{price(m, kind)}</span></button></li>)}</ul> : <p className="muted">No matches</p>; }}</Loaded>
    {kind === 'chat' && <p className="muted small">Price per million tokens</p>}</Sheet>;
}

// Every part of Qowdi that can have its own model, and the kind of model it needs. Claude, Codex and OpenCode only chat and write code.
const JOBS = { chat: ['Chats', 'chat'], code: ['Code', 'chat'], agent: ['Agents', 'chat'], image: ['Images', 'image'], speech: ['Voice', 'speech'], transcribe: ['Dictation', 'transcribe'] };
const talks = (job) => job === 'chat' || job === 'code';
const inUse = (s, kind) => s.library?.find((m) => m.kind === kind && m.active)?.name || s.models.local[kind]?.name || '';
// The name of the model behind a choice; nothing when the program chooses it itself
export const modelOf = (s, u, kind = 'chat') => kindOf(u.engine) === 'local' ? (u.model ? s.library?.find((m) => m.id === u.model)?.name || 'No longer installed' : inUse(s, kind) || 'Not installed') : isCloud(u.engine) ? u.model || s.models[u.engine]?.[kind] || '' : u.model || (u.engine === s.partner && s.partnerModel) || '';
const said = (s, u, kind) => { const at = u.engine.includes('@') && placesOf(s, kindOf(u.engine), u.engine, u.on || (u.engine === s.partner ? s.partnerOn : '')).find((x) => x.engine === u.engine); return [nameOf(u.engine) + (at ? ` on ${at.name}` : ''), modelOf(s, u, kind)].filter(Boolean).join(' · '); };
const usualFor = (s, job) => ({ engine: (talks(job) && s.partner) || s.engine, model: '' });

// On the server or on one of your computers. Nothing to choose when it is only on the server.
export function Places({ status, kind, value, on, onChange }) {
  const l = placesOf(status, kind, value, on); if (!l.some((x) => x.local || x.off)) return null;
  const label = `Where ${nameOf(kind)} runs`; return <Field group label={label}><Choices label={label} value={value} onChange={onChange} options={l.map((x) => [x.engine, <span className="where"><Icon name={x.local ? 'laptop' : 'server'} size={15} />{x.local ? 'Local' : 'Server'}</span>, x.off ? `${x.name}, not available now` : x.name])} /></Field>;
}
// The provider first, as one entry each. A computer that is online goes before one that is not.
export const firstPlace = (status, kind) => placesOf(status, kind)[0]?.engine || kind;

// The model, and how long it thinks where the program offers that
function Which({ engine, kind, model, effort, set, search }) {
  const s = useStore((x) => x.me.status); const of = useLoad(isPartner(engine) ? `partner/models?engine=${encodeURIComponent(engine)}${model ? `&model=${encodeURIComponent(model)}` : ''}` : null); const had = useRef({}); if (of.data) had.current = { engine, d: of.data };
  if (engine === 'local') { const l = (s.library || []).filter((m) => m.kind === kind); return <Field group label="Model"><Choose label="Model" value={model || 'now'} onChange={(v) => set({ model: v === 'now' ? '' : v })} options={[['now', `The one in use${inUse(s, kind) ? `, ${inUse(s, kind)}` : ''}`], ...l.map((m) => [m.id, m.name])]} /></Field>; }
  if (isCloud(engine)) return <Field group label="Model"><div className="row"><span className="grow cut">{model || s.models[engine]?.[kind] || 'None chosen'}</span>{model && <Btn type="button" variant="text" onClick={() => set({ model: '' })}>Use default</Btn>}<Btn type="button" onClick={search}>Change</Btn></div></Field>;
  const d = of.data || (had.current.engine === engine && !of.error && had.current.d); const show = (d) => <>{!!d.models.length && <Field group label="Model" hint={d.models.find((m) => m.id === (model || d.model))?.about}><Choose label="Model" value={model || d.model || undefined} placeholder="Choose" onChange={(v) => set({ model: v, effort: '', name: d.models.find((m) => m.id === v)?.name || v })} options={d.models.map((m) => [m.id, m.name || m.id])} /></Field>}
    {!!d.efforts.length && <Field group label="Thinking"><Choose label="Thinking" value={effort || d.effort || undefined} placeholder="Choose" onChange={(v) => set({ model: model || d.model, effort: v })} options={d.efforts.map((x) => [x.id, x.name || x.id])} /></Field>}{!d.models.length && !d.efforts.length && <p className="muted">{nameOf(engine)} chooses the model itself.</p>}</>;
  return d ? show(d) : <Loaded of={of}>{show}</Loaded>;
}

// One choice, in a sheet: provider, where it runs, model
function Use({ job, title, base, value, onSave, onClose }) {
  const s = useStore((x) => x.me.status); const [u, setU] = useState(value || { engine: '', model: '', effort: '' }); const [find, setFind] = useState(false); const kind = JOBS[job][1]; const who = kindOf(u.engine); const put = (v) => setU({ ...u, ...v });
  if (find) return <Pick engine={who} kind={kind} title={title} now={u.model} onClose={() => setFind(false)} onPick={(m) => { put({ model: m.id }); setFind(false); }} />;
  const offer = Object.keys(PROVIDERS).filter((k) => k === who || (k === 'local' ? !!inUse(s, kind) || s.library?.some((m) => m.kind === kind) : isCloud(k) ? keyed(s, k) : talks(job) && placesOf(s, k).length));
  return <Sheet title={title} onClose={onClose}><Field group label="Provider"><Choices label="Provider" value={who} onChange={(k) => setU(k === kindOf(value?.engine) ? value : { engine: k && isPartner(k) && job !== 'code' ? firstPlace(s, k) : k, model: '', effort: '' })} options={[['', base.title, base.text], ...offer.map((k) => [k, <span className="where"><Logo of={k} size={16} />{nameOf(k)}</span>])]} /></Field>
    {isPartner(who) && job !== 'code' && <Places status={s} kind={who} value={u.engine} on={u.on} onChange={(engine) => setU({ engine, model: '', effort: '' })} />}
    {job === 'code' && isPartner(who) && <p className="muted small">It works on the computer where the project is.</p>}
    {who && <Which key={u.engine} engine={job === 'code' && isPartner(who) ? firstPlace(s, who) : u.engine} kind={kind} model={u.model || ''} effort={u.effort || ''} set={put} search={() => setFind(true)} />}
    {!(s.hasKey && s.hasVenice) && <p className="muted small">{s.hasKey ? 'Venice appears' : s.hasVenice ? 'OpenRouter appears' : 'OpenRouter and Venice appear'} here when you add a key.</p>}
    <div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Do main act={async () => { await onSave(u.engine ? { engine: u.engine, model: u.model || '', effort: u.effort || '' } : null); onClose(); }}>Save</Do></div></Sheet>;
}
// A row for each part, with who does it now
function Uses({ jobs, uses, title, base, onSave }) {
  const s = useStore((x) => x.me.status); const [open, setOpen] = useState('');
  return <><ul className="list flat">{jobs.map(([job, name]) => { const u = uses[job]; const now = u || base(job); return <li key={job}><button type="button" className="item" aria-haspopup="dialog" onClick={() => setOpen(job)}><Logo of={now.engine} size={20} /><span className="tx"><span className="t">{name}</span><span className="d cut">{u ? said(s, u, JOBS[job][1]) : `${title} · ${said(s, now, JOBS[job][1])}`}</span></span><span className="muted small">Change</span></button></li>; })}</ul>
    {open && <Use job={open} title={jobs.find(([k]) => k === open)[1]} base={{ title, text: said(s, base(open), JOBS[open][1]) }} value={uses[open]} onSave={(u) => onSave(open, u)} onClose={() => setOpen('')} />}</>;
}
// In Settings: off is one choice for everything
export function Advanced() {
  const s = useStore((x) => x.me.status);
  return <section><Tick title="Advanced" text="Choose the provider and model for each section" checked={!!s.advanced} onChange={(advanced) => attempt(async () => { await patch('settings', { advanced }); await loadMe(); })} />
    {s.advanced && <Uses jobs={Object.entries(JOBS).map(([k, [n]]) => [k, n])} uses={s.uses || {}} title="Same as default" base={(job) => usualFor(s, job)} onSave={async (job, u) => { await patch('settings', { uses: { [job]: u } }); await loadMe(); }} />}</section>;
}
// On the page of an agent, when Settings let you choose
export function AgentModels({ value, onChange }) {
  const s = useStore((x) => x.me.status); if (!s.advanced) return null; const as = { chat: 'agent', image: 'image', speech: 'speech' };
  return <section><h2>Models</h2><Uses jobs={[['agent', 'Chat'], ['image', 'Images'], ['speech', 'Voice']]} uses={{ agent: value.chat, image: value.image, speech: value.speech }} title="As in Settings" base={(job) => s.uses?.[job] || usualFor(s, job)} onSave={(job, u) => { const k = Object.keys(as).find((x) => as[x] === job); const { [k]: _, ...rest } = value; onChange(u ? { ...rest, [k]: { engine: u.engine, model: u.model } } : rest); }} /></section>;
}

// The model of one session: a small button with its name, and a sheet to change it
export function ModelButton({ engine, value, name, disabled, onSave }) {
  const [open, setOpen] = useState(false); const [u, setU] = useState({}); const s = useStore((x) => x.me.status); const close = () => setOpen(false); const now = { model: value.model || '', effort: value.effort || '', ...u };
  return <><Btn type="button" size="small" variant="text" className="modelname" disabled={disabled} aria-label={`Model: ${name}`} aria-haspopup="dialog" onClick={() => { setU({}); setOpen(true); }}><span className="where"><Logo of={engine} size={14} /><span className="cut">{name}</span><Icon name="less" size={14} /></span></Btn>
    {open && (isCloud(engine) ? <Pick engine={engine} title="Model for this session" now={value.model || s.models[engine]?.chat} onClose={close} onPick={(m) => attempt(async () => { await onSave({ model: m.id, effort: '', name: m.name || m.id }); close(); })} />
      : <Sheet title="Model for this session" onClose={close} width={440}><Which engine={engine} kind="chat" model={now.model} effort={now.effort} set={(v) => setU({ ...u, ...v })} /><div className="ends"><Btn type="button" onClick={close}>Cancel</Btn><Do main act={async () => { if (Object.keys(u).length) await onSave(now); close(); }}>Save</Do></div></Sheet>)}</>;
}
export const SessionModel = ({ t, busy }) => { const s = useStore((x) => x.me.status); const engine = isPartner(t.provider) && t.place === 'device' ? `${t.provider}@${t.deviceId}` : t.provider; if (!engine) return null;
  return <ModelButton engine={engine} value={t} name={t.modelName || usualModel(s, t.provider)} disabled={busy || (t.place === 'device' && !t.online)} onSave={({ model, effort }) => patch(`threads/${t.id}`, { model, effort })} />; };
// What a session uses when you choose nothing
export const usualModel = (s, provider) => { const u = s.advanced && s.uses?.code; return (u && kindOf(u.engine) === provider && modelOf(s, u)) || (kindOf(s.partner) === provider && s.partnerModel) || (!isPartner(provider) && modelOf(s, { engine: provider, model: '' })) || 'Standard model'; };
