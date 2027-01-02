import { useEffect, useRef, useState } from 'react';
import { agentOf, ago, attempt, call, del, get, go, patch, post, useLoad, useStore } from './lib.js';
import { Do, Field, IconButton, Loaded, Page, Sure, Area, Btn, Choices, Choose, Form, Text, Tick } from './ui.jsx';
import { AgentAvatarPicker } from '@lobehub/ui';
import { Face, randomLook } from './Face.jsx';
import { TRUST } from './Chat.jsx';
import { Mail } from './Mailboxes.jsx';
import { AgentModels } from './Models.jsx';
import { Vault } from './Vault.jsx';
import { Files, MadeBy, Pay, Work } from './AgentParts.jsx';

const HELLO = { pl: 'Cześć, tu $. Miło cię poznać.', nl: 'Hoi, ik ben $. Leuk je te ontmoeten.', de: 'Hallo, ich bin $. Schön, dich kennenzulernen.', fr: 'Salut, moi c’est $. Ravi de te rencontrer.', es: 'Hola, soy $. Encantado de conocerte.', it: 'Ciao, sono $. Piacere di conoscerti.', pt: 'Olá, eu sou $. Prazer em conhecer você.' };
const hello = (name) => (HELLO[navigator.language.slice(0, 2)] || 'Hi, I am $. Nice to meet you.').replace('$', () => name);
const voiceName = (v) => v.replace(/^[a-z]{2}_/, (p) => ({ af_: 'American, ', am_: 'American, ', bf_: 'British, ', bm_: 'British, ' }[p] || `${p.slice(0, 2).toUpperCase()}, `)).replace(/, (\w)/, (_, c) => `, ${c.toUpperCase()}`).replaceAll('_', ' ');

const Maker = ({ look, set, name }) => <div className="maker"><div className="stage"><span className="figure"><Face look={look} size={128} name={name || 'Your character'} /><IconButton icon="reload" label="Another look" onClick={() => set({ ...look, ...randomLook(), portrait: '' })} /></span></div>
  <AgentAvatarPicker preview={false} value={{ shape: look.shape, color: look.color }} onChange={(v) => set({ ...look, ...v, portrait: '' })} /></div>;
function Voice({ value, set, name, use, agentId, listen }) {
  const own = useLoad(use ? `voices?engine=${use.engine}&model=${encodeURIComponent(use.model || '')}` : null); const usual = useStore((s) => s.me.status.voices) || []; const voices = use ? own.data || [] : usual; const player = useRef(); useEffect(() => () => player.current?.pause(), []);
  if (!voices.length) return null;
  return <Field group label="Voice"><div className="row"><Choose label="Voice" value={value || 'standard'} onChange={(v) => set(v === 'standard' ? '' : v)} options={[['standard', 'Standard'], ...voices.map((v) => [v, voiceName(v)])]} />{listen && <Do busy="Playing…" act={async () => { const r = await call('POST', 'speech', { text: hello(name || 'Qowdi'), voice: value, agentId, language: navigator.language }); const u = URL.createObjectURL(await r.blob()); player.current = new Audio(u); await player.current.play(); await new Promise((ok) => { player.current.onended = player.current.onpause = ok; }); URL.revokeObjectURL(u); }}>Listen</Do>}</div></Field>;
}

export function NewAgent() {
  const catalog = useLoad('catalog'); const [a, set] = useState(null);
  if (a) return <Edit agent={a} fresh onBack={() => set(null)} />;
  return <Page title="New agent" back="/" wide actions={<Btn type="button" main onClick={() => set({ name: '', role: '', instructions: '', voice: '', trust: 'ask', proactive: true, look: randomLook() })}>Start from scratch</Btn>}>
    <Loaded of={catalog}>{(c) => <div className="cast">{c.agents.map((x) => <button key={x.name} type="button" className="item" onClick={() => set({ voice: '', trust: 'ask', proactive: true, ...x })}><Face look={x.look} size={48} /><span><strong>{x.name}</strong><br /><span className="muted small">{x.role}</span></span></button>)}</div>}</Loaded></Page>;
}
export function Memories({ id, titled }) {
  const list = useLoad(`agents/${id}/memories`, ['memories', 'threads']);
  return <section className="stack">{titled && <h2>Memory</h2>}
    <Loaded of={list}>{(l) => <>{!!l.length && <ul className="list">{l.map((m) => <li key={m.id} className="row"><span className="grow">{m.text}<br /><span className="muted small">{ago(m.created)}</span></span><Do act={async () => { await del(`memories/${m.id}`); list.reload(); }}>Forget</Do></li>)}</ul>}<form className="row" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; attempt(async () => { await post(`agents/${id}/memories`, { text: new FormData(f).get('text') }); f.reset(); list.reload(); }); }}><Text name="text" required maxLength={500} aria-label="New memory" placeholder="Something to remember" /><Btn>Add</Btn></form></>}</Loaded></section>;
}
export function Edit({ agent, fresh, onBack }) {
  const [a, set] = useState(agent); const advanced = useStore((s) => s.me.status.advanced); const [gone, setGone] = useState(false); const put = (k) => (e) => set({ ...a, [k]: e.target.value });
  const save = async () => { if (fresh) { const n = await post('agents', a); go(`/chat/new/${n.id}`, { replace: true }); } else { await patch(`agents/${agent.id}`, a); } };
  return <Page title={fresh ? a.name || 'New agent' : agent.name} back={fresh ? undefined : '/'} actions={<>{fresh && <Btn type="button"  onClick={onBack}>Back</Btn>}<Do main busy="Saving…" disabled={!a.name.trim()} act={save} done={fresh ? undefined : 'Saved'}>{fresh ? ('Create') : 'Save'}</Do></>}>
    <Maker look={a.look} set={(look) => set({ ...a, look })} name={a.name} />
    {!fresh && <MadeBy agent={agent} />}
    <section className="stack"><Field label="Name" value={a.name} onChange={put('name')} maxLength={40} autoComplete="off" /><Field label="Role" value={a.role} onChange={put('role')} maxLength={160} placeholder="Meal planner" autoComplete="off" /><Field label="Instructions"><Area rows={5} placeholder="Tone, habits, things to always or never do" value={a.instructions} onChange={put('instructions')} maxLength={8000} /></Field><Voice value={a.voice} set={(voice) => set({ ...a, voice })} name={a.name} use={advanced && a.models?.speech} agentId={fresh ? undefined : agent.id} listen={!advanced || JSON.stringify(a.models?.speech) === JSON.stringify(agent.models?.speech)} /></section>
    <AgentModels value={a.models || {}} onChange={(models) => set({ ...a, models, ...(JSON.stringify(models.speech) !== JSON.stringify(a.models?.speech) && { voice: '' }) })} />
    <section><h2>Permissions</h2><Choices label="Permissions" value={a.trust} onChange={(trust) => set({ ...a, trust })} options={TRUST} />{!fresh && <Pay agent={agent} />}</section>
    <section><Tick title="Takes initiative" text="Keeps an eye on things you mention, looks around every few hours and tells you when something is useful" checked={!!a.proactive} onChange={(proactive) => set({ ...a, proactive })} /></section>
    {!fresh && <><Work agent={agent} /><Files agent={agent} /><Memories id={agent.id} titled /><Mail agent={agent} /><Vault agent={agent} /><section><Btn type="button"  onClick={() => setGone(true)}>Delete {agent.name}</Btn></section></>}
    {gone && <Sure title={`Delete ${agent.name}?`} text={`Chats, files, tasks, memory, the vault, its mail, everything it watches and browser sign-ins are deleted too. You cannot undo this.`} yes="Delete" onClose={() => setGone(false)} onYes={async () => { await del(`agents/${agent.id}`); go('/', { replace: true }); }} />}
  </Page>;
}
export function Agent({ id }) { const a = useStore((s) => s.me.agents.find((x) => x.id === id)); return a ? <Edit key={id} agent={a} /> : <Page title="Agent" back="/"><p>This agent was deleted.</p></Page>; }

// Who does the work: nobody in particular, or one of your agents
export function AgentPick({ value, onChange }) {
  const me = useStore((s) => s.me); const a = agentOf(me, value); if (!me.agents.length) return null;
  return <div className="pick">{a && !a.plain && <Face look={a.look} size={18} />}<Choose variant="borderless" label="Agent" value={a && !a.plain ? a.id : 'none'} onChange={(v) => onChange(v === 'none' ? '' : v)} options={[['none', 'No agent'], ...me.agents.map((x) => [x.id, x.name])]} /></div>;
}
