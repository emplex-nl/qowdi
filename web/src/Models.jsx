// Choosing a provider and a model: for everything, for one part of Qowdi, for an agent or for one session
import { useRef, useState } from 'react';
import { attempt, loadMe, patch, post, tell, useLoad, useStore } from './lib.js';
import { Btn, Choices, Choose, Do, Field, Form, Icon, Loaded, More, Part, Row, Sheet, Skeleton, Sure, Text, Tick, Trouble } from './ui.jsx';
import { CLOUDS, isCloud, isPartner, keyed, kindOf, Logo, nameOf, placesOf, PROVIDERS } from './providers.jsx';
import { TRUST } from './Chat.jsx';
import { Missing } from './Install.jsx';
import { Library } from './Library.jsx';
import { Live } from './Live.jsx';

export const price = (m, kind = 'chat') => kind !== 'chat' || !Number.isFinite(m.input + m.output) ? '' : m.input + m.output === 0 ? 'Free' : `$${+m.input.toFixed(2)} in · $${+m.output.toFixed(2)} out`;
// Search and choose a model from OpenRouter or Venice
export function Pick({ engine = 'openrouter', kind = 'chat', title, now, onPick, onClose }) {
  const list = useLoad(`${engine}/models?kind=${kind}`); const [q, setQ] = useState('');
  return <Sheet title={title} onClose={onClose}><Text type="search" aria-label="Search models" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
    <Loaded of={list}>{(l) => { const hit = l.filter((m) => `${m.name || ''} ${m.id}`.toLowerCase().includes(q.toLowerCase())); return hit.length ? <ul className="list flat models">{hit.slice(0, 120).map((m) => <li key={m.id}><button type="button" className="item" aria-current={m.id === now || undefined} onClick={() => onPick(m)}><span className="tx"><span className="t cut">{m.name || m.id}</span><span className="d cut">{m.id}</span></span><span className="muted small">{price(m, kind)}</span></button></li>)}</ul> : <p className="muted">No matches</p>; }}</Loaded>
    {kind === 'chat' && <p className="muted small">Price per million tokens</p>}</Sheet>;
}

// Every part of Qowdi that can have its own model, and the kind of model it needs. Claude, Codex and OpenCode talk and write code; Codex can also draw.
const JOBS = { chat: ['Chats', 'chat'], code: ['Code', 'chat'], agent: ['Agents', 'chat'], image: ['Pictures', 'image'], speech: ['Voice', 'speech'], transcribe: ['Dictation', 'transcribe'] };
const ALL = ['local', 'openrouter', 'venice', 'claude', 'codex', 'opencode']; const OWN = ALL.slice(0, 3);
const fits = (s, job) => JOBS[job][1] === 'chat' ? ALL : job === 'image' && s.pictures?.includes('codex') ? [...OWN, 'codex'] : OWN;
const inUse = (s, kind) => s.library?.find((m) => m.kind === kind && m.active)?.name || s.models.local[kind]?.name || '';
// What keeps a provider from working, in a word or two. Nothing when it is ready.
const lacks = (s, k, { kind = 'chat', now = '', on = '' } = {}) => { if (k === 'local') return inUse(s, kind) || s.library?.some((m) => m.kind === kind) || (kind === 'chat' && s.state.installed.chat) ? '' : 'No model yet'; if (isCloud(k)) return keyed(s, k) ? '' : 'Needs a key'; const l = placesOf(s, k, now, on); return !l.length ? 'Not installed' : l.every((x) => x.off) ? 'Offline' : ''; };
// The name of the model behind a choice; nothing when the program chooses it itself
export const modelOf = (s, u, kind = 'chat') => kindOf(u.engine) === 'local' ? (u.model ? s.library?.find((m) => m.id === u.model)?.name || 'No longer installed' : inUse(s, kind) || 'No model yet') : isCloud(u.engine) ? u.model || s.models[u.engine]?.[kind] || '' : kind === 'chat' ? u.model || (u.engine === s.partner && s.partnerModel) || '' : '';
const said = (s, u, kind) => { const at = u.engine.includes('@') && placesOf(s, kindOf(u.engine), u.engine, u.on || (u.engine === s.partner ? s.partnerOn : '')).find((x) => x.engine === u.engine); return [nameOf(u.engine) + (at ? ` on ${at.name}` : ''), isCloud(u.engine) && !keyed(s, u.engine) ? 'needs a key' : modelOf(s, u, kind).replace(/^[a-z]+$/, (w) => w[0].toUpperCase() + w.slice(1))].filter(Boolean).join(' · '); };
const usualFor = (s, job) => ({ engine: (['chat', 'code', 'agent'].includes(job) && s.partner) || s.engine, model: '' });

// On the server or on one of your computers. Nothing to choose when it is only on the server.
export function Places({ status, kind, value, on, onChange }) {
  const l = placesOf(status, kind, value, on); if (!l.some((x) => x.local || x.off)) return null;
  const label = `Where ${nameOf(kind)} runs`; return <Field group label={label}><Choices label={label} value={value} onChange={onChange} options={l.map((x) => [x.engine, <span className="where"><Icon name={x.local ? 'laptop' : 'server'} size={15} />{x.local ? 'Local' : 'Server'}</span>, x.off ? `${x.name}, not available now` : x.name])} /></Field>;
}
// The provider first, as one entry each. A computer that is online goes before one that is not.
export const firstPlace = (status, kind) => placesOf(status, kind)[0]?.engine || kind;

// The providers side by side. Buttons and not radios, so that the arrow keys never change the default by accident.
const Tiles = ({ label, of, value, onPick, word, first }) => <div className="tilebox"><div className="ptiles" role="group" aria-label={label}>{first && <button type="button" className="ptile" aria-pressed={!value} onClick={() => onPick('')}><Logo of={first.engine} size={22} /><span className="tx"><span className="t cut">{first.title}</span><span className="d cut">{first.text}</span></span></button>}
  {of.map((k) => { const [w, off] = word(k); return <button key={k} type="button" className={`ptile ${off ? 'off' : ''}`} aria-pressed={value === k} onClick={() => onPick(k)}><Logo of={k} size={22} /><span className="tx"><span className="t cut">{nameOf(k)}</span>{w && <span className="d cut">{w}</span>}</span></button>; })}</div></div>;

// What is still needed before this provider can answer, and the way to do it right here
function KeyForm({ of, onSaved, label = 'Save key' }) {
  return <Form className="stack setup" onSend={async (f) => { await patch('settings', { [CLOUDS[of].send]: f.key.trim() }); await onSaved?.(); await loadMe(); tell('Key saved'); }}>{(busy) => <><Field group label={`${nameOf(of)} key`}><div className="keyrow"><Text name="key" type="password" aria-label={`${nameOf(of)} key`} autoComplete="off" required placeholder={CLOUDS[of].like || 'Paste your key'} /><Btn main loading={busy}>{label}</Btn></div></Field><p className="muted small">You make one at <a href={CLOUDS[of].url} target="_blank" rel="noreferrer">{CLOUDS[of].site}</a>. Answers are paid per use, and your messages go there.</p></>}</Form>;
}
function Setup({ of, kind = 'chat', now, on, onSaved }) {
  const s = useStore((x) => x.me.status); const [shop, setShop] = useState(false); const word = lacks(s, of, { kind, now, on });
  if (isCloud(of)) return <KeyForm key={of} of={of} onSaved={onSaved} />;
  if (of === 'local') return <div className="stack setup"><Missing /><p className="quietline"><button type="button" className="wordlink" onClick={() => setShop(true)}>Choose models yourself</button></p>{shop && <LibrarySheet onClose={() => setShop(false)} />}</div>;
  const name = nameOf(of); return <div className="stack setup"><p className="muted">{word === 'Offline' ? `The computer with ${name} is offline. Open Qowdi on it and it is back here.` : `Install ${name} on this server or on a connected computer and sign in there. It then appears here by itself.`}</p>{word !== 'Offline' && <div><Btn type="button" href={PROVIDERS[of][2]} target="_blank" rel="noreferrer">How to install {name}</Btn></div>}</div>;
}
const LibrarySheet = ({ onClose }) => <Sheet title="Models on this server" onClose={onClose} width={620}><Library bare /></Sheet>;

// The model, and how long it thinks where the program offers that
function Which({ engine, kind, model, effort, set, search }) {
  const s = useStore((x) => x.me.status); const of = useLoad(isPartner(engine) ? `partner/models?engine=${encodeURIComponent(engine)}${model ? `&model=${encodeURIComponent(model)}` : ''}` : null); const had = useRef({}); if (of.data) had.current = { engine, d: of.data };
  if (engine === 'local') { const l = (s.library || []).filter((m) => m.kind === kind); return <Field group label="Model"><Choose label="Model" value={model || 'now'} onChange={(v) => set({ model: v === 'now' ? '' : v })} options={[['now', `The one in use${inUse(s, kind) ? `, ${inUse(s, kind)}` : ''}`], ...l.map((m) => [m.id, m.name])]} /></Field>; }
  if (isCloud(engine)) return <Field group label="Model"><div className="row"><span className="grow cut">{model || s.models[engine]?.[kind] || 'None chosen'}</span>{model && <Btn type="button" variant="text" onClick={() => set({ model: '' })}>Use default</Btn>}<Btn type="button" onClick={search}>Change</Btn></div></Field>;
  const d = of.data || (had.current.engine === engine && !of.error && had.current.d); const show = (d) => <>{!!d.models.length && <Field group label="Model" hint={d.models.find((m) => m.id === (model || d.model))?.about}><Choose label="Model" value={model || d.model || undefined} placeholder="Choose" onChange={(v) => set({ model: v, effort: '', name: d.models.find((m) => m.id === v)?.name || v })} options={d.models.map((m) => [m.id, m.name || m.id])} /></Field>}
    {!!d.efforts.length && <Field group label="Thinking"><Choose label="Thinking" value={effort || d.effort || undefined} placeholder="Choose" onChange={(v) => set({ model: model || d.model, effort: v })} options={d.efforts.map((x) => [x.id, x.name || x.id])} /></Field>}{!d.models.length && !d.efforts.length && <p className="muted">{nameOf(engine)} chooses the model itself.</p>}</>;
  return d ? show(d) : <Loaded of={of}>{show}</Loaded>;
}

// The voice that goes with a model in the cloud
function VoiceOf({ engine, model, value, set }) { const of = useLoad(`voices?engine=${engine}&model=${encodeURIComponent(model)}`); const l = of.data || []; return l.length ? <Field group label="Voice"><Choose label="Voice" showSearch value={l.includes(value) ? value : l[0]} onChange={set} options={l.map((v) => [v, v.replace(/^[a-z]{2}_/, '').replaceAll('_', ' ').replace(/^\w/, (c) => c.toUpperCase())])} /></Field> : null; }

// One choice, in a sheet: the provider, and then only what belongs to it
function Use({ job, title, base, value, onSave, onClose, voices }) {
  const s = useStore((x) => x.me.status); const [u, setU] = useState(value || { engine: '', model: '', effort: '' }); const [find, setFind] = useState(false); const kind = JOBS[job][1]; const who = kindOf(u.engine); const put = (v) => setU({ ...u, ...v });
  const lack = (k) => lacks(s, k, { kind, ...(k === kindOf(value?.engine) && job !== 'code' && { now: value.engine, on: value.on }) }); const wait = !!who && lack(who); const model = who && isCloud(who) ? u.model || s.models[who]?.[kind] || '' : '';
  if (find) return <Pick engine={who} kind={kind} title={title} now={model} onClose={() => setFind(false)} onPick={(m) => { put({ model: m.id, voice: m.voices?.[0] }); setFind(false); }} />;
  const save = async () => { if (voices && job === 'speech' && isCloud(who)) { await patch('settings', { [who]: { ...(u.model && { speech: u.model }), ...(u.voice && { voice: u.voice }) } }); return onSave({ engine: who, model: '', effort: '' }); } await onSave(u.engine ? { engine: u.engine, model: u.model || '', effort: u.effort || '' } : null); };
  return <Sheet title={title} onClose={onClose}><Tiles label="Provider" of={fits(s, job)} value={who} first={base} word={(k) => [lack(k), lack(k)]} onPick={(k) => setU(k === kindOf(value?.engine) ? value || { engine: '', model: '', effort: '' } : { engine: k && isPartner(k) && job !== 'code' && kind === 'chat' ? firstPlace(s, k) : k, model: '', effort: '' })} />
    {wait ? <Setup of={who} kind={kind} now={u.engine} on={u.on} /> : who && <>{isPartner(who) && job !== 'code' && kind === 'chat' && <Places status={s} kind={who} value={u.engine} on={u.on} onChange={(engine) => setU({ engine, model: '', effort: '' })} />}
      {job === 'code' && isPartner(who) && <p className="muted small">It works on the computer where the project is.</p>}
      {isPartner(who) && kind !== 'chat' ? <p className="muted small">{nameOf(who)} draws with a model of its own, on your own account.</p> : <Which key={u.engine} engine={job === 'code' && isPartner(who) ? firstPlace(s, who) : u.engine} kind={kind} model={u.model || ''} effort={u.effort || ''} set={put} search={() => setFind(true)} />}
      {voices && job === 'speech' && isCloud(who) && model && <VoiceOf key={model} engine={who} model={model} value={u.voice || s.models[who]?.voice} set={(voice) => put({ voice })} />}</>}
    <div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Do main disabled={!!wait} act={async () => { await save(); onClose(); }}>Save</Do></div></Sheet>;
}
// A row for each part, with who does it now
function Uses({ jobs, uses, title, base, onSave, voices, children }) {
  const s = useStore((x) => x.me.status); const [open, setOpen] = useState('');
  return <><ul className="list">{jobs.map(([job, name]) => { const u = uses[job]; const now = u || base(job); return <Row key={job} start={<Logo of={now.engine} size={20} />} name={name} text={said(s, now, JOBS[job][1])} end={!u && title} onClick={() => setOpen(job)} />; })}{children}</ul>
    {open && <Use job={open} voices={voices} title={jobs.find(([k]) => k === open)[1]} base={{ title, text: nameOf(base(open).engine), engine: base(open).engine }} value={uses[open]} onSave={(u) => onSave(open, u)} onClose={() => setOpen('')} />}</>;
}

// Settings, Models: one provider for everything, and under it only what belongs to that one
export function Models() {
  const s = useStore((x) => x.me.status); const [view, setView] = useState(''); const set = kindOf(s.partner) || s.engine; const at = view || set; const lack = (k) => lacks(s, k, k === kindOf(s.partner) ? { now: s.partner, on: s.partnerOn } : {});
  const use = async (engine) => { const ok = await attempt(async () => { await patch('settings', isPartner(engine) ? { partner: engine } : { engine, partner: '' }); await loadMe(); }); setView(''); return ok; };
  const pick = (k) => { if (k === set) return setView(''); setView(k); if (!lack(k)) use(isPartner(k) ? firstPlace(s, k) : k); };
  const word = (k) => { const l = lack(k); if (l) return [l, true]; if (k === set && at !== set) return ['In use']; const p = isPartner(k) ? placesOf(s, k) : []; return [p.length && p.every((x) => x.local) ? p.length > 1 ? 'On your computers' : `On ${p[0].name}` : '']; };
  return <><Part title="Provider" text="Answers everything, unless you choose otherwise."><Tiles label="Provider" of={ALL} value={at} word={word} onPick={pick} />
      <Panel key={at} of={at} lack={lack(at)} isSet={at === set} use={use} />{at !== set && !!lack(at) && !lacks(s, set, { now: s.partner, on: s.partnerOn }) && <p className="muted small">Until then, {set === 'local' ? 'this server' : nameOf(set)} answers.</p>}
      {!s.advanced && at === set && <Helper set={set} />}</Part>
    <section><Tick title="Advanced" text="Choose a provider and model per part" checked={!!s.advanced} onChange={(advanced) => attempt(async () => { await patch('settings', { advanced }); await loadMe(); })} />
      {s.advanced && <Uses voices jobs={Object.entries(JOBS).map(([k, [n]]) => [k, n])} uses={s.uses || {}} title="Default" base={(job) => usualFor(s, job)} onSave={async (job, u) => { await patch('settings', { uses: { [job]: u } }); await loadMe(); }}><Live /></Uses>}{!s.advanced && <ul className="list"><Live /></ul>}</section>
    <Part title="Code"><ul className="list"><Row name="What a session may do" text={TRUST.find(([k]) => k === (s.codeTrust || 'ask'))?.[2]}><Choose label="What a session may do" className="pickright" popupMatchSelectWidth={false} placement="bottomRight" value={s.codeTrust || 'ask'} onChange={(codeTrust) => attempt(async () => { await patch('settings', { codeTrust }); await loadMe(); }, 'Changed')} options={TRUST.map(([k, n]) => [k, n])} /></Row></ul></Part></>;
}
function Panel({ of, lack, isSet, use }) {
  const s = useStore((x) => x.me.status); if (lack) return <><Setup of={of} now={isSet ? s.partner : ''} on={s.partnerOn} onSaved={() => patch('settings', { engine: of, partner: '' })} />{isPartner(of) && isSet && <PartnerRows places />}</>;
  // Just chosen, and the server is still on it: the rows of the new one show when it answers.
  if (!isSet) return of === 'local' ? <div><Do main act={() => use(of)}>Use this server</Do></div> : <Skeleton rows={2} end />;
  return of === 'local' ? <LocalRows /> : isCloud(of) ? <CloudRows of={of} /> : <PartnerRows />;
}
const KEEP = (s) => [['full', 'Always ready', 'Full speed. The model stays in memory.'], ['balanced', 'Balanced', 'Full speed. Leaves memory after 10 minutes without use.'], ['low', 'Low', s.shrinks ? 'About a third of the memory at half the speed or less. Leaves after 5 minutes.' : 'Leaves memory after 5 minutes without use.']];
function LocalRows() {
  const s = useStore((x) => x.me.status); const [open, setOpen] = useState(''); const close = () => setOpen(''); const keep = KEEP(s); const awake = Object.values(s.state.ready).some(Boolean);
  return <><ul className="list"><Row name="Model" text={inUse(s, 'chat')} end="All models" onClick={() => setOpen('library')} /><Row name="Memory use" text={keep.find(([k]) => k === s.memory)?.[2]} end={keep.find(([k]) => k === s.memory)?.[1]} onClick={() => setOpen('memory')} /></ul>
    {open === 'library' && <LibrarySheet onClose={close} />}
    {open === 'memory' && <Sheet title="Memory use" onClose={close} width={480}><Choices label="Memory use" value={s.memory} onChange={(memory) => attempt(async () => { await patch('settings', { memory }); await loadMe(); })} options={keep} />{awake && <div className="ends"><Do busy="Freeing…" act={async () => { await post('memory/free'); await loadMe(); }} done="Memory is free">Free up now</Do></div>}</Sheet>}</>;
}
function CloudRows({ of }) {
  const s = useStore((x) => x.me.status); const [open, setOpen] = useState(''); const close = () => setOpen(''); const name = nameOf(of); const now = s.models[of]?.chat;
  return <><ul className="list"><Row name="Model" text={now || 'None chosen'} onClick={() => setOpen('model')} /><Row name="Key" text="Saved"><More label={`More about the ${name} key`} items={[['edit', 'Replace', () => setOpen('key')], ['trash', 'Remove', () => setOpen('drop'), true]]} /></Row></ul>
    {open === 'model' && <Pick engine={of} title={`${name} model`} now={now} onClose={close} onPick={(m) => attempt(async () => { await patch('settings', { [of]: { chat: m.id } }); await loadMe(); close(); }, 'Model changed')} />}
    {open === 'key' && <Sheet title={`Replace the ${name} key`} onClose={close} width={480}><KeyForm of={of} onSaved={close} /></Sheet>}
    {open === 'drop' && <Sure title={`Remove the ${name} key?`} text={s.state.installed.chat ? 'This server answers from now on.' : 'Nothing can answer until you add a key or choose another provider.'} yes="Remove" onClose={close} onYes={async () => { if (s.state.installed.chat) await patch('settings', { engine: 'local' }); await patch('settings', { [CLOUDS[of].send]: '' }); await loadMe(); }} />}</>;
}
// What Claude, Codex or OpenCode offers comes from the program itself
function PartnerRows({ places }) {
  const s = useStore((x) => x.me.status); const who = kindOf(s.partner); const name = nameOf(who); const l = placesOf(s, who, s.partner, s.partnerOn); const of = useLoad(places ? null : `partner/models?engine=${encodeURIComponent(s.partner)}`); const save = (b) => attempt(async () => { await patch('settings', b); await Promise.all([of.reload(), loadMe()]); }, 'Changed');
  const line = (label, now, all, field) => !!all.length && <Row name={label} text={all.find((x) => x.id === now)?.about}><Choose label={label} className="pickright" value={now || undefined} placeholder="Choose" popupMatchSelectWidth={false} placement="bottomRight" onChange={(v) => save({ [field]: v })} options={all.map((x) => [x.id, x.name || x.id])} /></Row>;
  const where = l.length > 1 && <Row name="Runs on" text={l.find((x) => x.engine === s.partner)?.local ? 'Your computer, when it is on' : 'This server'}><Choose label={`Where ${name} runs`} className="pickright" popupMatchSelectWidth={false} placement="bottomRight" value={s.partner} onChange={(partner) => save({ partner })} options={l.map((x) => [x.engine, x.off ? `${x.name}, offline` : x.name])} /></Row>;
  if (places) return where ? <ul className="list">{where}</ul> : null; if (of.error && !of.data) return <>{where && <ul className="list">{where}</ul>}<Trouble error={of.error} retry={of.reload} /><p className="muted small">{!/sign in/i.test(of.error.message) && `Not signed in yet? Start ${name} once on that computer and sign in. `}<a href={PROVIDERS[who][2]} target="_blank" rel="noreferrer">How {name} signs in</a></p></>;
  if (!of.data) return <Skeleton rows={where ? 3 : 2} end />; const d = of.data; return where || d.models.length + d.efforts.length ? <ul className="list">{where}{line('Model', d.model, d.models, 'partnerModel')}{line('Thinking', d.effort, d.efforts, 'partnerEffort')}</ul> : <p className="muted small">{name} chooses the model itself.</p>;
}
// One line on what the default cannot do by itself, and nothing when it can do everything
function Helper({ set }) {
  const s = useStore((x) => x.me.status); const [open, setOpen] = useState(false); const e = s.engine; const can = (kind) => isCloud(e) ? keyed(s, e) : !!inUse(s, kind); const [draws, speaks] = [can('image'), can('speech')]; if (!isPartner(set) && draws && speaks) return null; if (set === 'local' && !s.state.installed.chat) return null;
  const by = e === 'local' ? 'this server' : nameOf(e); const text = draws && speaks ? `Pictures and voice use ${by}.` : !draws && !speaks ? 'Pictures and voice are not set up yet.' : draws ? `Pictures use ${by}. Voice is not set up yet.` : `Voice uses ${by}. Pictures are not set up yet.`;
  return <><p className="quietline"><span>{text}</span><button type="button" className="wordlink" aria-haspopup="dialog" onClick={() => setOpen(true)}>{draws && speaks ? 'Change' : 'Set up'}</button></p>{open && (isPartner(set) ? <HelperSheet onClose={() => setOpen(false)} /> : <LibrarySheet onClose={() => setOpen(false)} />)}</>;
}
function HelperSheet({ onClose }) {
  const s = useStore((x) => x.me.status); const [e, setE] = useState(s.engine); const [shop, setShop] = useState(false); const wait = lacks(s, e);
  if (shop) return <LibrarySheet onClose={() => setShop(false)} />;
  return <Sheet title="Pictures and voice" onClose={onClose}><p className="muted">Another provider does this next to {nameOf(s.partner)}.</p><Tiles label="Provider" of={OWN} value={e} word={(k) => [lacks(s, k), lacks(s, k)]} onPick={setE} />
    {wait ? <Setup of={e} /> : <ul className="list">{[['Pictures', 'image'], ['Voice', 'speech']].map(([n, kind]) => <Row key={kind} name={n} text={modelOf(s, { engine: e }, kind)} />)}</ul>}{!wait && e === 'local' && <div><Btn type="button" onClick={() => setShop(true)}>All models</Btn></div>}
    <div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Do main disabled={!!wait} act={async () => { if (e !== s.engine) { await patch('settings', { engine: e }); await loadMe(); } onClose(); }}>Save</Do></div></Sheet>;
}
// On the page of an agent: who answers, and behind a quiet More who draws and speaks
const AS = { agent: 'chat', image: 'image', speech: 'speech' };
export function AgentModels({ value, onChange, children }) {
  const s = useStore((x) => x.me.status); const base = (job) => (s.advanced && s.uses?.[job]) || usualFor(s, job); const uses = { agent: value.chat, image: value.image, speech: value.speech }; const save = (job, u) => { const { [AS[job]]: _, ...rest } = value; onChange(u ? { ...rest, [AS[job]]: { engine: u.engine, model: u.model, ...(u.effort && { effort: u.effort }) } } : rest); };
  return <section><h2>Model</h2><Uses jobs={[['agent', 'Answers with']]} uses={uses} title="As in Settings" base={base} onSave={save} />
    <details className="agentmore" open={!!(value.image || value.speech) || undefined}><summary>Pictures and voice<Icon name="less" size={15} /></summary><div className="stack"><Uses jobs={[['image', 'Pictures'], ['speech', 'Voice']]} uses={uses} title="As in Settings" base={base} onSave={save} />{children}</div></details></section>;
}

// The model of one session: a sheet to change it, and a small button with its name that opens it
export function ModelSheet({ engine, value, onSave, onClose, onDefault }) {
  const [u, setU] = useState({}); const s = useStore((x) => x.me.status); const now = { model: value.model || '', effort: value.effort || '', ...u };
  return isCloud(engine) ? <Pick engine={engine} title="Model for this session" now={value.model || s.models[engine]?.chat} onClose={onClose} onPick={(m) => attempt(async () => { await onSave({ model: m.id, effort: '', name: m.name || m.id }); onClose(); })} />
    : <Sheet title="Model for this session" onClose={onClose} width={440}><Which engine={engine} kind="chat" model={now.model} effort={now.effort} set={(v) => setU({ ...u, ...v })} /><div className="ends">{onDefault && <><Btn type="button" variant="text" onClick={() => { onDefault(); onClose(); }}>Use default</Btn><span className="grow" /></>}<Btn type="button" onClick={onClose}>Cancel</Btn><Do main act={async () => { if (Object.keys(u).length) await onSave(now); onClose(); }}>Save</Do></div></Sheet>;
}
export function ModelButton({ engine, value, name, disabled, onSave }) {
  const [open, setOpen] = useState(false);
  return <><Btn type="button" size="small" variant="text" className="modelname" disabled={disabled} aria-label={`Model: ${name}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><span className="where"><Logo of={engine} size={14} /><span className="cut">{name}</span><Icon name="less" size={14} /></span></Btn>
    {open && <ModelSheet engine={engine} value={value} onSave={onSave} onClose={() => setOpen(false)} />}</>;
}
const engineFor = (t) => isPartner(t.provider) && t.place === 'device' ? `${t.provider}@${t.deviceId}` : t.provider; const saveFor = (t) => ({ model, effort }) => patch(`threads/${t.id}`, { model, effort });
// The name of the model a session uses, and whether it can change now
export const modelFor = (s, t) => ({ name: t.modelName || usualModel(s, t.provider), fixed: t.place === 'device' && !t.online });
export const SessionModel = ({ t, busy }) => { const s = useStore((x) => x.me.status); if (!t.provider) return null; const { name, fixed } = modelFor(s, t); return <ModelButton engine={engineFor(t)} value={t} name={name} disabled={busy || fixed} onSave={saveFor(t)} />; };
export const SessionModelSheet = ({ t, onClose }) => <ModelSheet engine={engineFor(t)} value={t} onSave={saveFor(t)} onClose={onClose} />;
// What a session uses when you choose nothing
export const usualModel = (s, provider) => { const u = s.advanced && s.uses?.code; return (u && kindOf(u.engine) === provider && modelOf(s, u)) || (kindOf(s.partner) === provider && s.partnerModel) || (!isPartner(provider) && modelOf(s, { engine: provider, model: '' })) || 'Standard model'; };
