import { createContext, memo, useContext, useRef, useState } from 'react';
import { CodeDiff, Markdown, PatchDiff } from '@lobehub/ui';
import { ChatItem } from '@lobehub/ui/chat';
import { AppWindow, BookOpen, Brain, CalendarClock, ChevronRight, Circle, CircleCheck, CircleDot, CircleX, Clock, Columns3, Eye, FileDiff, FilePenLine, FileText, FolderTree, Globe, Hand, Image, KeyRound, Keyboard, ListTodo, LoaderCircle, Mail, Monitor, MousePointerClick, Play, Plug, Search, ShieldQuestion, Square, SquareTerminal, Users, PhoneOff } from 'lucide-react';
import { attempt, copy, file, go, post } from './lib.js';
import { Face } from './Face.jsx';
import { Area, Btn, Do, Icon, IconButton } from './ui.jsx';
import { Item, Note } from './Working.jsx';
import { useVoice } from './read.js';
import { Diagram } from './Diagram.jsx';
import { usePlugin } from './Plugins.jsx';

// What you can do with a message. The chat fills this in.
export const Acts = createContext({});

const parts = {
  // Outside pictures are not loaded: their address could carry private text away.
  img: ({ src = '', alt }) => src.startsWith('/api/files/') ? <img src={src} alt={alt} /> : <a href={src} target="_blank" rel="noreferrer noopener">{alt || 'Picture'}</a>,
  a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
};
export const Md = memo(({ children, live }) => <Markdown className="md" variant="chat" animated={live} components={parts} enableGithubAlert enableMermaid={false} enableImageGallery={false}>{children}</Markdown>);
export const Pics = ({ files }) => { const p = files.filter((f) => f.mime.startsWith('image/')); const o = files.filter((f) => !f.mime.startsWith('image/')); return <>{!!p.length && <div className="pics">{p.map((f) => <a key={f.id} href={file(f.id)} target="_blank" rel="noreferrer"><img src={file(f.id)} alt={f.name} /></a>)}</div>}{o.map((f) => <p key={f.id}><a href={`${file(f.id)}?download`} download>{f.name}</a></p>)}</>; };

const LANG = { js: 'javascript', jsx: 'jsx', mjs: 'javascript', ts: 'typescript', tsx: 'tsx', py: 'python', rb: 'ruby', rs: 'rust', go: 'go', md: 'markdown', sh: 'bash', yml: 'yaml', yaml: 'yaml', json: 'json', css: 'css', html: 'html', swift: 'swift', sql: 'sql' };
export const langOf = (p = '') => LANG[p.split('.').at(-1).toLowerCase()] || 'text';
const LOOK = { diffStyle: 'unified', overflow: 'scroll', disableFileHeader: true };
const FileHead = ({ path, add, del }) => <div className="filehead"><FileDiff size={15} aria-hidden="true" /><span className="grow cut mono">{path}</span><span className="plusn">+{add}</span><span className="minusn">−{del}</span></div>;
const ended = (s) => !s || s.endsWith('\n') ? s || '' : `${s}\n`;
// One file that changed: name, how much, and the lines themselves
export function Diff({ diff }) {
  const a = diff.before ? diff.before.split('\n') : []; const b = diff.after ? diff.after.split('\n') : []; let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++; let e = 0; while (e < a.length - s && e < b.length - s && a.at(-1 - e) === b.at(-1 - e)) e++;
  return <div className="change" role="region" aria-label={`Change in ${diff.path}`}><FileHead path={diff.path} add={b.length - s - e} del={a.length - s - e} /><CodeDiff oldContent={ended(diff.before)} newContent={ended(diff.after)} fileName={diff.path} language={langOf(diff.path)} viewMode="unified" variant="borderless" showHeader={false} fullFeatured={false} diffOptions={{ ...LOOK, disableLineNumbers: true }} /></div>;
}
export function Patch({ text }) {
  const files = text.split(/^(?=diff --git )/m).filter((x) => x.startsWith('diff --git ')); const loose = text.split(/^diff --git /m)[0].split('\n').filter((l) => l.startsWith('?? ')).map((l) => l.slice(3));
  return <div className="stack">{files.map((p, i) => { const path = /^\+\+\+ b\/(.+)$/m.exec(p)?.[1] || /^--- a\/(.+)$/m.exec(p)?.[1] || p.split('\n')[0].split(' b/').at(-1); const all = p.split('\n'); const l = all.slice(all.findIndex((x) => x.startsWith('@@'))); return <div key={path + i} className="change" role="region" aria-label={`Change in ${path}`}><FileHead path={path} add={l.filter((x) => x[0] === '+').length} del={l.filter((x) => x[0] === '-').length} />{/^@@/m.test(p) && <PatchDiff patch={p} fileName={path} language={langOf(path)} viewMode="unified" variant="borderless" showHeader={false} fullFeatured={false} diffOptions={LOOK} />}</div>; })}
    {!!loose.length && <div><h3>New files</h3><ul className="plain mono muted">{loose.map((x) => <li key={x}>{x}</li>)}</ul></div>}</div>;
}
export const Term = ({ command, output, code }) => <div className="term" role="region" aria-label="Command">{command && <pre><span className="muted" aria-hidden="true">$ </span>{command}</pre>}{output && <pre className="out">{output}</pre>}{code > 0 && <p className="bad small">Stopped with code {code}</p>}</div>;
// The agent that another agent wants to make, as it would look
const NewFace = ({ a }) => <div className="stack tight"><div className="row"><Face look={a.look} size={44} name={a.name} /><div className="grow"><strong>{a.name}</strong><p className="small muted">{a.role}</p></div></div>{a.instructions && <p className="small said-it">{a.instructions}</p>}</div>;
export function Ask({ ask, who }) {
  const answer = (v) => () => post(`approvals/${ask.id}`, { answer: v });
  return <div className="ask" role="group" aria-label="Permission needed"><div className="row"><ShieldQuestion size={20} aria-hidden="true" /><div className="grow"><h3>{who ? `${who} asks for permission` : 'Is this okay?'}</h3><p className="small muted">{ask.detail.note || ask.title}</p></div></div>{ask.detail.agent ? <NewFace a={ask.detail.agent} /> : ask.detail.code ? <Term command={ask.detail.code} /> : ask.detail.note && <p>{ask.title}</p>}{ask.detail.diff && <Diff diff={ask.detail.diff} />}
    <div className="row wrap"><Do main act={answer('once')}>Allow</Do>{!!ask.repeatable && <Do act={answer('chat')}>Allow in this chat</Do>}<Do variant="text" act={answer('no')}>Don’t allow</Do>{ask.task && <a className="small muted" href={`/chat/${ask.task}`}>Open the task</a>}</div></div>;
}

// What the agent did, step by step
// Many changes in one page are one card
const onePage = (l) => l.filter((c, i) => c.item.type !== 'page' || !l.slice(i + 1).some((x) => x.item.type === 'page' && x.item.id === c.item.id)).map((c) => { if (c.item.type !== 'page') return c; const all = l.filter((x) => x.item.type === 'page' && x.item.id === c.item.id).map((x) => x.item); return { ...c, item: { ...c.item, made: all.some((x) => x.made), versions: all.map((x) => x.version) } }; });
const KIND = { start_app: Play, check_app: AppWindow, find_files: Search, app_log: SquareTerminal, stop_app: Square, run_command: SquareTerminal, control_mac: Monitor, desktop_look: Monitor, desktop_open: AppWindow, desktop_click: MousePointerClick, desktop_scroll: MousePointerClick, desktop_type: Keyboard, desktop_keys: Keyboard, write_file: FileDiff, edit_file: FileDiff, read_file: FileText, list_files: FolderTree, search_files: Search, web_search: Search, web_read: Globe, browser_open: Globe, browser_read: Globe, browser_scroll: Globe, browser_click: MousePointerClick, browser_type: MousePointerClick, make_image: Image, remember: Brain, forget: Brain, recall: Brain, watch: Eye, stop_watching: Eye, plan_later: CalendarClock, ask_teammate: Users, message_teammate: Users, list_teammates: Users, hand_over: Users, start_task: ListTodo, list_tasks: ListTodo, message_task: ListTodo, stop_task: ListTodo, create_agent: Users, update_agent: Users, file_list: FolderTree, file_read: FileText, file_write: FileText, file_keep: FileText, file_attach: FileText, file_delete: FileText, board_list: Columns3, board_create: Columns3, board_update: Columns3, board_move: Columns3, board_comment: Columns3, use_skill: BookOpen, thought: Brain, page_list: FileText, page_read: FileText, page_create: FilePenLine, page_edit: FilePenLine, page_write: FilePenLine, page_delete: FileText, calendar_show: CalendarClock, calendar_remove: CalendarClock, calendar_put: CalendarClock, user_step: Hand, hang_up: PhoneOff }; const kindOf = (n = '') => KIND[n] || (n.startsWith('vault_') ? KeyRound : n.startsWith('mail_') ? Mail : Plug);
const Mark = ({ c }) => { const M = c.status === 'running' ? LoaderCircle : c.status === 'waiting' ? Clock : ['failed', 'declined', 'stopped'].includes(c.status) ? CircleX : kindOf(c.name); return <M size={15} aria-hidden="true" className={`mark ${c.status}`} />; };
const NOTE = { failed: 'failed', declined: 'you said no', stopped: 'stopped', waiting: 'needs your okay' };
function Step({ c, code: coding }) {
  const out = c.result?.replace(/<\/?outside_content>\n?/g, '').slice(0, 6000); const ran = c.name === 'run_command'; const code = ran ? Number(/^Exit code (\d+)/.exec(out || '')?.[1] || 0) : 0; const diff = c.diff && c.status === 'done';
  const args = c.args && !c.diff ? Object.entries(c.args).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n').slice(0, 4000) : '';
  return <details className="step" open={coding && !!diff || undefined}><summary><Mark c={code ? { ...c, status: 'failed' } : c} /><span className={`cut ${ran ? 'mono' : ''}`}>{ran ? c.args?.command || c.title : c.title}</span>{(NOTE[c.status] || code > 0) && <span className={`small ${['waiting', 'stopped'].includes(c.status) ? '' : 'bad'}`}>{NOTE[c.status] || `code ${code}`}</span>}<ChevronRight size={14} aria-hidden="true" className="turn" /></summary>
    {ran ? <Term command={c.args?.command} output={out?.replace(/^Exit code \d+\n?/, '')} code={code} /> : diff ? <Diff diff={c.diff} /> : <div className="term">{args && <pre>{args}</pre>}{out && <pre className="out">{out}</pre>}</div>}{c.shot && <img className="shot" loading="lazy" src={file(c.shot)} alt="The screen at this step" onError={(e) => { e.currentTarget.hidden = true; }} />}</details>;
}
// The plan of a bigger job. It stands where it was made and shows how far it is.
const PLAN = { done: CircleCheck, doing: CircleDot };
const Plan = ({ steps }) => <ul className="plan" aria-label="Plan">{steps.map((s, i) => { const M = PLAN[s.state] || Circle; return <li key={i} className={s.state}><M size={16} aria-hidden="true" /><span>{s.text}{s.state === 'done' && <span className="sr"> (done)</span>}</span></li>; })}</ul>;
function Did({ calls: every, thoughts, running, code }) {
  // Something to keep an eye on shows as a card, so its step stays out of the list
  const cards = onePage(every.filter((c) => c.item && c.status === 'done')); const calls = every.filter((c) => !(c.item && c.status === 'done'));
  const last = calls.at(-1); const bad = calls.filter((c) => c.status === 'failed').length; const busy = running && last && ['running', 'waiting'].includes(last.status);
  const think = !!thoughts.length && <details className="step"><summary><Brain size={15} aria-hidden="true" className="mark" /><span className="cut">{running && !last ? 'Thinking it through' : 'Thought about it'}</span><ChevronRight size={14} aria-hidden="true" className="turn" /></summary><div className="thought">{thoughts.map((t, i) => <p key={i}>{t}</p>)}</div></details>;
  const steps = <>{think}{calls.map((c) => <Step key={c.id} c={c} code={code} />)}</>;
  return <div className="did">{code || calls.length < 2 ? (think || !!calls.length) && steps : <details className="step"><summary><Mark c={busy ? last : { name: last.name, status: calls.length === bad ? 'failed' : 'done' }} /><span className="cut">{busy ? last.title : `${calls.length} steps`}</span><ChevronRight size={14} aria-hidden="true" className="turn" /></summary><div className="steps">{steps}</div></details>}
    {calls.findLast((c) => c.name === 'start_app')?.status === 'done' && <AppCard />}
    {cards.map((c) => c.item.hand ? <Hands key={`i${c.id}`} item={c.item} /> : c.item.type ? <Item key={`i${c.id}`} item={c.item} /> : <button key={`i${c.id}`} type="button" className="made" onClick={() => go(`/tasks/${c.item.id}`)}><Icon name="eye" size={20} /><span className="tx"><span className="t cut">{c.item.title}</span><span className="d">{c.item.when}</span></span><span className="muted small">Change</span></button>)}
    {calls.some((c) => c.files) && <Pics files={calls.flatMap((c) => c.files || [])} />}</div>;
}
// Pages and drawings an agent writes become something you can open, not a wall of code.
const MADE = /^```(html|svg)[^\n]*\n([\s\S]*?)(?:^```[ \t]*$|(?![\s\S]))/gm;
// A diagram may stand in a list, so a few spaces before it are fine. A longer fence around it means somebody shows how to write one.
const DRAWN = /^(`{4,}|~{3,})[^\n]*\n[\s\S]*?^\1[`~]*[ \t]*$|^( {0,4})```mermaid[ \t]*\n([\s\S]*?)(?:^ *```[ \t]*$|(?![\s\S]))/gm;
function drawn(text) {
  const out = []; let at = 0;
  for (const x of text.matchAll(DRAWN)) { if (x[3] === undefined) continue; if (x.index > at) out.push({ text: text.slice(at, x.index) }); out.push({ code: (x[2] ? x[3].replace(new RegExp(`^ {1,${x[2].length}}`, 'gm'), '') : x[3]).trimEnd(), done: /(^|\n) *```[ \t]*$/.test(x[0]) }); at = x.index + x[0].length; }
  if (at < text.length) out.push({ text: text.slice(at) }); return out;
}
function pieces(text) {
  const out = []; let at = 0;
  for (const x of text.matchAll(MADE)) { const body = x[2]; const done = x[0].trimEnd().endsWith('```') && x[0].length > x[1].length + 6; if (done && body.length < 200 && !/<(svg|body|html|canvas)/i.test(body)) continue; if (x.index > at) out.push({ text: text.slice(at, x.index) }); out.push({ made: { kind: x[1], code: body, done, title: /<title>([^<]{1,80})<\/title>/i.exec(body)?.[1].trim() || (x[1] === 'svg' ? 'Drawing' : 'Web page') } }); at = x.index + x[0].length; }
  if (at < text.length) out.push({ text: text.slice(at) }); return out;
}
// Something only the user can do. The button opens the place.
function Hands({ item }) { const act = useContext(Acts)[item.hand]; const mail = item.hand === 'mailbox'; return <button type="button" className="made" disabled={!act} onClick={act}><Icon name={mail ? 'mail' : 'screen'} size={20} /><span className="tx"><span className="t lines">{item.title || (mail ? 'Connect a mailbox' : 'Your turn')}</span><span className="d">{mail ? 'Connect a mailbox' : 'Open the browser'}</span></span></button>; }
function AppCard() { const { app } = useContext(Acts); return app && <button type="button" className="made" onClick={app}><Icon name="play" size={20} /><span className="tx"><span className="t">Your app</span><span className="d">Open preview</span></span></button>; }
function Made({ made, running }) {
  const { preview } = useContext(Acts); const busy = running && !made.done;
  return <button type="button" className="made" disabled={busy || !preview} onClick={() => preview(made)}><Icon name="artifact" size={20} /><span className="tx"><span className="t cut">{made.title}</span><span className={`d ${busy ? 'shine' : ''}`}>{busy ? `${made.code.split('\n').length} lines…` : 'Open preview'}</span></span></button>;
}
function Words({ text, live }) {
  const draws = usePlugin('mermaid'); const all = draws ? drawn(text).flatMap((p) => p.text === undefined ? [p] : pieces(p.text)) : pieces(text);
  return all.map((p, i, l) => p.made ? <Made key={i} made={p.made} running={live} /> : p.code !== undefined ? <Diagram key={i} code={p.code} done={p.done || !live} /> : p.text.trim() ? <Md key={i} live={live && i === l.length - 1}>{p.text}</Md> : null);
}

// The pages an answer was read from, whether or not the model names them itself
function Sources({ m }) {
  const seen = new Map();
  for (const c of (m.steps || []).flatMap((x) => x.calls || [])) if (['web_read', 'browser_open'].includes(c.name) && c.status === 'done') { try { const u = new URL(c.args.url); if (/^https?:$/.test(u.protocol)) seen.set(u.href, u.hostname.replace(/^www\./, '')); } catch { /* not an address */ } }
  return seen.size ? <p className="sources"><span>Sources</span>{[...seen].slice(0, 8).map(([href, host]) => <a key={href} href={href} title={href} target="_blank" rel="noreferrer noopener">{host}</a>)}</p> : null;
}
function Mine({ m }) {
  const { edit, busy } = useContext(Acts); const [text, setText] = useState(null); const form = useRef();
  if (text !== null) return <form ref={form} className="rewrite" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && await attempt(() => edit(m, text.trim()))) setText(null); }}><Area rows={1} autoFocus aria-label="Edit message" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setText(null); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); form.current.requestSubmit(); } }} /><div className="ends"><Btn type="button" onClick={() => setText(null)}>Cancel</Btn><Btn main disabled={!text.trim() || busy}>Send</Btn></div></form>;
  return <div className="mine-row"><div className="mine" tabIndex={-1}>{m.content}{m.files && <Pics files={m.files} />}</div>{!m.pending && <div className="acts">{!!m.content && <IconButton icon="copy" size="small" label="Copy" onClick={() => copy(m.content)} />}{edit && !busy && !!m.content && <IconButton icon="edit" size="small" label="Edit" onClick={() => setText(m.content)} />}</div>}</div>;
}
function Tools({ m, words, last }) {
  const { retry, busy, voice, agentId } = useContext(Acts); const v = useVoice(m.id);
  return <div className="acts"><IconButton icon="copy" size="small" label="Copy" onClick={() => copy(words)} /><IconButton icon={v.on ? 'stop' : 'volume'} size="small" label={v.on ? 'Stop reading' : 'Read aloud'} on={v.on || undefined} onClick={() => v.toggle(words, voice, agentId)} />{last && retry && !busy && !m.watch && <IconButton icon="reload" size="small" label="Try again" onClick={() => attempt(retry)} />}</div>;
}
export const Message = memo(({ m, code, agent, extra, last }) => {
  if (m.role === 'user' && (m.auto || m.team)) return <li><Note m={m} /></li>;
  if (m.role === 'user') return <li className={m.pending ? 'in' : undefined}><span className="sr">You: </span><Mine m={m} /></li>;
  const groups = []; let g; const plan = { plan: null };
  for (const { calls: made, ...s } of m.steps || []) {
    const plans = made?.filter((c) => c.name === 'plan_steps' && Array.isArray(c.args?.steps)) || []; if (plans.length) { if (!plan.plan) { groups.push(plan); g = null; } plan.plan = plans.at(-1).args.steps; } s.calls = made?.filter((c) => !plans.includes(c));
    if (s.thought) { if (!g) groups.push(g = { calls: [], thoughts: [] }); g.thoughts.push(s.thought); }
    if (s.text?.trim()) { groups.push({ text: s.text }); g = null; }
    if (s.calls?.length) { if (!g) groups.push(g = { calls: [], thoughts: [] }); g.calls.push(...s.calls); }
  }
  const words = m.steps ? groups.map((x) => x.text).filter(Boolean).join('\n\n') : m.content;
  return <li><ChatItem variant="docs" placement="left" showAvatar={!agent.plain} showTitle={false} avatarProps={{ size: 32 }} avatar={{ avatar: <Face look={agent.look} size={32} state={m.running ? 'working' : 'idle'} />, title: agent.name }} message=" "
    renderMessage={() => <div className="said">{m.watch && (m.watch.id ? <a className="from" href={m.watch.kind === 'task' ? `/chat/${m.watch.threadId}` : `/tasks/${m.watch.kind === 'team' ? 'talk/' : ''}${m.watch.id}`}><Icon name={{ task: 'tasks', team: 'team', do: 'tasks' }[m.watch.kind] || 'eye'} size={14} /><span className="cut">{{ task: 'Task', team: 'Teamwork', do: 'Planned' }[m.watch.kind] || 'Watching'}: {m.watch.title}</span></a> : <p className="from"><Icon name={m.watch.kind === 'mail' ? 'mail' : 'eye'} size={14} /><span className="cut">{m.watch.kind === 'mail' ? 'Mail' : 'Noticed'}: {m.watch.title}</span></p>)}{groups.map((x, i) => x.plan ? <Plan key={i} steps={x.plan} /> : x.text ? <Words key={i} text={x.text} live={m.running && i === groups.length - 1} /> : <Did key={i} {...x} running={m.running} code={code} />)}{!m.steps && m.content && <Words text={m.content} />}{!m.running && words && <Sources m={m} />}{m.stopped && <p className="muted small">Stopped</p>}{extra}</div>} actions={words && !m.running ? <Tools m={m} words={words} last={last} /> : null} /></li>;
});
