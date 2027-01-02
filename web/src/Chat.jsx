import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { agentOf, ago, attempt, file, get, go, hear, patch, post, saveFile, store, upload, useHear, useLoad, useStore, wide } from './lib.js';
import { ArrowDown, ArrowUp, Square } from 'lucide-react';
import { Button, Highlighter, Tabs, TextArea } from '@lobehub/ui';
import { Calm, Btn, Burger, Choices, Do, Icon, IconButton, Loaded, Modes, More, Nothing, Sheet, Text, Trouble } from './ui.jsx';
import { Acts, Ask, Message } from './Messages.jsx';
import { ThreadMenu, Where } from './Threads.jsx';
import { useFollow } from './scroll.js';
import { look, useReading } from './news.jsx';
import { Face } from './Face.jsx';
import { MailPanel } from './Inbox.jsx';
import { ChatTasks } from './Working.jsx';
import { dial } from './Call.jsx';
import { Workspace } from './Workspace.jsx';
import { Context, Ring, useContext } from './Context.jsx';
import { usePlugin } from './Plugins.jsx';
import { Browser, Grip, catchLink, showFirst } from './Browser.jsx';
import { isHere, resume, useDevice } from './device.js';
import { makeEar, openMic } from './voice.js';
import { modelFor, SessionModel, SessionModelSheet } from './Models.jsx';
import { isPartner, usual } from './providers.jsx';

export const TRUST = [['ask', 'Ask first', 'Asks before it changes anything'], ['edits', 'Edit freely', 'Edits files and uses websites, asks before commands'], ['full', 'Full access', 'Never asks']];

// A session of another computer waits for that computer. One of this Mac just goes on here.
const MAC = /Mac/.test(navigator.platform) && !navigator.maxTouchPoints;
function Offline({ t, onOpen, big }) {
  const device = useDevice(); const id = device?.id; const here = !!device && isHere(device, t); const [state, set] = useState('');
  const open = useCallback(async () => { set('opening'); try { const ok = await resume(t.cwd); if (ok && id !== t.deviceId) await post(`threads/${t.id}/computer`, { deviceId: id }); set(ok ? '' : 'closed'); if (ok) onOpen(); } catch (e) { set(e.message); } }, [t.id, t.cwd, t.deviceId, id, onOpen]);
  useEffect(() => { if (here) open(); }, [here, open]);
  const button = (label) => <Btn type="button" size="small" onClick={open}>{label}</Btn>;
  const link = MAC && <a href={`qowdi://open/code/${t.id}`}>Open the Mac app</a>;
  if (big) return <Calm icon="laptop" role="status" title={state === 'opening' || (here && !state) ? 'Opening the folder…' : state === 'closed' ? `${t.cwd.split('/').at(-1)} is not open` : state || `${t.device} is offline`}>{state ? state !== 'opening' && button('Open folder') : here ? null : device ? button('Go on here') : <p className="small">{link || 'Open Qowdi there to go on'}</p>}</Calm>;
  return <p className="muted small offline" role="status">{state === 'opening' || (here && !state) ? 'Opening the folder…' : state ? <>{state === 'closed' ? `${t.cwd.split('/').at(-1)} is not open.` : state} {button('Open folder')}</>
    : <>{t.device} is offline. {device ? button('Go on here') : link || 'Open Qowdi there to go on.'}</>}</p>;
}

// The last few conversations stay in memory, so going back to one shows it at once.
const kept = new Map(); const keep = (id, s) => { kept.delete(id); kept.set(id, s); if (kept.size > 20) kept.delete(kept.keys().next().value); };
const NONE = { messages: [], approvals: [] };
// What was just heard can be newer than what was asked for: an answer that is ready does not start running again, and no written words disappear.
const words = (m) => (m.steps || []).reduce((n, x) => n + (x.text || '').length + (x.thought || '').length + 1, 0);
const newer = (got, had) => got.map((m) => { const o = m.running && had.find((x) => x.id === m.id); return o && (!o.running || words(o) > words(m)) ? o : m; });
export function useThread(id) {
  const [s, set] = useState(() => kept.get(id) || NONE); const now = useRef(id); now.current = id;
  // Changes always land on the thread that is open, also when the screen still holds the one before.
  const change = useCallback((f) => set((o) => { const at = now.current; const n = f(o.id === at ? o : kept.get(at) || { ...NONE, id: at }); if (at && n.id === at) keep(at, n); return n; }), []);
  const load = useCallback(async (fresh) => { const i = now.current; if (!i) return; try { const d = await get(`threads/${i}`); if (now.current !== i) return; const top = d.messages.at(-1)?.id || 0; change((o) => ({ ...d, id: i, messages: fresh === true ? newer(d.messages, o.messages) : [...newer(d.messages, o.messages), ...o.messages.filter((m) => m.id > top)] })); } catch (error) { if (now.current === i) { kept.delete(i); set({ ...NONE, error, id: i }); } } }, [change]);
  useEffect(() => { load(); }, [id, load]);
  useHear('changed', (e) => { if (e.what === 'all') load(true); if ((e.what === 'threads' || (e.what === 'app' && e.threadId === id)) && id) get(`threads/${id}`).then((d) => now.current === id && change((o) => ({ ...o, thread: d.thread }))).catch(() => {}); });
  useHear('rewound', (e) => { if (e.threadId === id) load(true); });
  useHear('approval', (e) => { if (e.threadId === id) get(`threads/${id}`).then((d) => now.current === id && change((o) => ({ ...o, approvals: d.approvals }))).catch(() => {}); });
  useHear('message', (e) => { if (e.threadId !== id) return; change((o) => { const i = o.messages.findIndex((m) => m.id === e.message.id); const messages = i < 0 ? [...o.messages, e.message].sort((a, b) => a.id - b.id) : o.messages.with(i, e.message); return { ...o, messages }; }); });
  // Streamed words are collected and drawn once per frame.
  const pend = useRef([]); const frame = useRef(0); useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; pend.current = []; }, [id]);
  useHear('delta', (e) => { if (e.threadId !== id) return; pend.current.push(e); frame.current ||= requestAnimationFrame(() => { frame.current = 0; const list = pend.current; pend.current = []; change((o) => {
    const messages = [...o.messages]; for (const d of list) { const i = messages.findIndex((m) => m.id === d.messageId); if (i < 0 || !messages[i].running) continue; const steps = [...(messages[i].steps || [])]; while (steps.length <= d.step) steps.push({ text: '', thought: '', calls: [] }); const k = d.kind === 'text' ? 'text' : 'thought'; steps[d.step] = { ...steps[d.step], [k]: (steps[d.step][k] || '') + d.text }; messages[i] = { ...messages[i], steps }; } return { ...o, messages }; }); }); });
  const shown = !id ? NONE : s.id === id ? s : kept.get(id) || { ...NONE, loading: true }; return { ...shown, load };
}

export function Composer({ busy, onSend, onStop, onCall, draftKey, hint, left, right, partner, first, research: canResearch, calm, call }) {
  const [text, setText] = useState(() => sessionStorage.getItem(draftKey) || ''); const [files, setFiles] = useState([]); const [think, setThink] = useState(false); const [research, setResearch] = useState(false); const sending = useRef(false); const [wait, setWait] = useState(false); const [mic, setMic] = useState(null); const [skills, setSkills] = useState([]);
  const area = useRef(); const pick = useRef(); const micRef = useRef();
  useEffect(() => { setText(sessionStorage.getItem(draftKey) || ''); setFiles(store.get().carry || []); setTimeout(() => store.set({ carry: null })); if (!calm && matchMedia('(pointer: fine)').matches) area.current?.focus(); }, [draftKey]); useEffect(() => { if (call) area.current?.focus(); }, [call]);
  useEffect(() => { text ? sessionStorage.setItem(draftKey, text) : sessionStorage.removeItem(draftKey); }, [text, draftKey]);
  useEffect(() => () => micRef.current?.close(), []); const [at, setAt] = useState(0); const [shut, setShut] = useState(false); useEffect(() => { setAt(0); setShut(false); }, [text]);
  const wants = /(?:^|\s)\$([\w-]*)$/.exec(text); useEffect(() => { if (wants) get('skills').then(setSkills).catch(() => {}); }, [!!wants]);
  const offers = wants && !shut ? skills.filter((s) => s.name.startsWith(wants[1])).slice(0, 6) : [];
  const add = async (list) => { setWait(true); for (const f of [...list].slice(0, 8 - files.length)) await attempt(async () => { if (f.size > 25e6) throw new Error(`${f.name} is larger than 25 MB.`); const r = await upload(f); setFiles((o) => [...o, r]); }); setWait(false); };
  const send = async (e) => { e?.preventDefault(); const content = text.trim(); if ((!content && !files.length) || wait || sending.current) return; const was = { text, files }; sending.current = true; setText(''); setFiles([]);
    try { await onSend({ content, files: files.map((f) => f.id), think: think && !partner, research: canResearch && research }, files); setResearch(false); } catch (x) { setText((t) => t || was.text); setFiles((l) => l.length ? l : was.files); attempt(() => { throw x; }); } sending.current = false; };
  const dictate = async () => {
    if (micRef.current) { micRef.current.close(); micRef.current = null; return setMic(null); }
    await attempt(async () => { let ear; const m = await openMic((c) => ear?.(c)); micRef.current = m; setMic('on'); ear = makeEar({ rate: m.rate, speaking: () => false, onStart() {}, onEnd: (blob, ms) => ms > 120 && attempt(async () => { setMic('writing'); const r = await post('transcribe', blob, { raw: true }).finally(() => micRef.current && setMic('on')); if (r.text) setText((t) => `${t}${t && !/\s$/.test(t) ? ' ' : ''}${r.text}`); }) }); });
  };
  const take = (s) => { setText(text.replace(/\$[\w-]*$/, `$${s.name} `)); area.current?.focus(); };
  const keys = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (offers.length) { const n = offers.length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return setAt((at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n); } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return take(offers[at] || offers[0]); } if (e.key === 'Escape') { e.preventDefault(); return setShut(true); } }
    if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) send(e);
  };
  return <form className="composer" onSubmit={send} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
    {!!offers.length && <ul className="sugg" role="listbox" aria-label="Skills">{offers.map((s, i) => <li key={s.id} role="option" aria-selected={i === at} className={i === at ? 'sg on' : 'sg'} onPointerDown={(e) => { e.preventDefault(); take(s); }}><strong>{s.name}</strong><span className="muted small cut">{s.description}</span></li>)}</ul>}
    <div className="box">
    {(!!files.length || wait) && <ul className="chips plain">{files.map((f) => <li key={f.id}>{f.mime.startsWith('image/') && <img src={file(f.id)} alt="" />}<span className="cut">{f.name}</span><IconButton icon="close" size="small" label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x !== f))} /></li>)}{wait && <li className="shine" role="status">Adding…</li>}</ul>}
    <TextArea ref={area} variant="borderless" autoSize={{ minRows: 1, maxRows: 9 }} aria-label="Message" placeholder={mic === 'writing' ? 'One moment…' : mic ? 'Listening…' : research ? 'What should I research?' : hint} enterKeyHint="enter" value={text} onChange={(e) => setText(e.target.value)} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files); } }} onKeyDown={keys} />
    <input ref={pick} type="file" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
    <div className="tools" onMouseDown={(e) => { if (e.target.closest('button')) e.preventDefault(); }}>{first}<IconButton icon="clip" label="Add files" onClick={() => pick.current.click()} />{!partner && <IconButton icon="think" label="Think longer" on={think} onClick={() => setThink(!think)} />}{canResearch && <IconButton icon="research" label="Deep research" on={research} onClick={() => setResearch(!research)} />}{left}<span className="grow" />{right}<IconButton icon="mic" label={mic ? 'Stop dictating' : 'Dictate'} on={!!mic} onClick={dictate} />
      {onCall && !text && !files.length && !busy && <IconButton icon="call" label="Start a voice call" onClick={onCall} />}
      {busy && !text ? <Button variant="primary" shape="circle" aria-label="Stop" icon={<Square size={14} fill="currentColor" />} onClick={onStop} /> : <Button variant="primary" shape="circle" htmlType="submit" aria-label="Send" icon={<ArrowUp size={18} />} disabled={wait || (!text.trim() && !files.length)} />}</div>
    </div></form>;
}

// A page or drawing the agent made, live next to the chat
export function Preview({ made, onClose }) {
  const [tab, setTab] = useState('see'); const [id, setId] = useState(''); const [round, setRound] = useState(0); const html = made.kind === 'svg' ? `<!doctype html><style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#fff}svg{max-width:100%;max-height:100%}</style>${made.code}` : made.code;
  useEffect(() => { let gone = false; setId(''); attempt(async () => { const r = await post('previews', { html }); if (!gone) setId(r.id); }); return () => { gone = true; }; }, [html]);
  return <><header className="top"><Tabs className="grow" activeKey={tab} onChange={setTab} items={[{ key: 'see', label: 'Preview' }, { key: 'code', label: 'Code' }]} />{tab === 'see' && <IconButton icon="reload" label="Restart" onClick={() => setRound(round + 1)} />}<IconButton icon="download" label="Download" onClick={() => saveFile(`${made.title.replace(/[^\w .-]/g, '').trim() || 'page'}.${made.kind}`, made.code, made.kind === 'svg' ? 'image/svg+xml' : 'text/html')} /><IconButton icon="close" label="Close preview" onClick={onClose} /></header>
    {tab === 'see' ? id && <iframe key={id + round} className="made-page" title={made.title} src={`/api/previews/${id}`} sandbox="allow-scripts allow-forms allow-pointer-lock" /> : <div className="fill"><Highlighter language={made.kind === 'svg' ? 'xml' : 'html'} variant="borderless" copyable>{made.code}</Highlighter></div>}</>;
}

// Everything you said to an agent before this chat, a few chats at a time. Starting a new chat only draws a line.
function useEarlier(agentId, id, box) {
  const [s, set] = useState({ of: '', list: [] }); const now = useRef({}); const was = useRef({}); const busy = useRef(false); now.current = { agentId, id, s }; const jump = useStore((x) => x.jump);
  const load = async (older) => { const a = now.current; if (!a.agentId || (older && busy.current)) return; busy.current = true; const mine = a.s.of === a.agentId ? a.s.list : []; const top = mine[0]?.thread.id; const until = store.get().jump || top || '';
    try { const r = await get(`agents/${a.agentId}/chat?before=${older ? top : a.id || ''}&until=${until}`); const n = now.current; if (n.agentId !== a.agentId || n.id !== a.id) return;
      // An older chat opens inside the whole conversation, at its own place
      if (!older && a.id && r.latest && r.latest !== a.id && was.current.fresh) { store.set({ jump: a.id }); return go(`/chat/${r.latest}`, { replace: true }); }
      was.current.fresh = false; set((o) => ({ of: a.agentId, more: r.more, list: older ? [...r.chats, ...(o.of === a.agentId ? o.list : [])] : r.chats })); } catch (e) { if (!older) set((o) => o.of === a.agentId ? o : { of: a.agentId, list: [] }); } finally { busy.current = false; } };
  useLayoutEffect(() => { const w = was.current; was.current = { agentId, id, fresh: !(w.agentId === agentId && !w.id && id) }; if (!agentId) return;
    const before = w.agentId === agentId && !id && w.id && kept.get(w.id); if (before && before.messages.length) set((o) => o.list.some((x) => x.thread.id === w.id) ? o : { ...o, of: agentId, list: [...o.list, before] }); load(); }, [agentId, id]);
  useLayoutEffect(() => { const l = box(); if (l && s.more && s.of === agentId && l.scrollHeight < l.clientHeight + 300) load(true); }, [s]);
  const soon = useRef(0); const again = () => { clearTimeout(soon.current); soon.current = setTimeout(load, 250); }; useEffect(() => () => clearTimeout(soon.current), []); const has = (e) => now.current.s.list.some((x) => x.thread.id === e.threadId);
  useHear('message', (e) => has(e) && again()); useHear('approval', (e) => has(e) && again()); useHear('changed', (e) => ['threads', 'all'].includes(e.what) && again());
  const ready = !agentId || s.of === agentId; return { list: ready && agentId ? s.list.filter((x) => x.thread.id !== id) : [], ready, jump, older: () => s.more && load(true) };
}
// The newest words of a chat further up in the conversation
const tail = (e) => { while (e?.nextElementSibling && !e.nextElementSibling.querySelector(':scope > .since')) e = e.nextElementSibling; return e; };
const Since = ({ t, name }) => <div className="since"><span className="cut">{t ? [new Date(t.created).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' }), t.title].filter(Boolean).join(' · ') : 'New chat'}</span>{t && <ThreadMenu t={t} name={name} />}</div>;
const Past = memo(({ chat: { thread, messages, approvals }, agent, acts }) => <Acts value={acts}><li id={`chat-${thread.id}`}><Since t={thread} name={agent.name} /></li>{messages.map((m) => <Message key={m.id} m={m} agent={agent} />)}{approvals?.map((a) => <li key={a.id}><Ask ask={a} /></li>)}</Acts>);

const IDEAS = [['Today’s news', 'What is worth knowing in the news today? Give me five lines with links.'], ['Draw something', 'Draw a picture of a lighthouse in a storm, wide.'], ['Build a page', 'Make a small web page: a calm breathing timer with a slowly growing circle. One HTML file.'], ['Plan my mornings', 'Every weekday at 8:00, tell me the weather and one thing to look forward to.']];

export function Chat({ id, agentId, code, start, ideas, under, first, project, provider }) {
  const me = useStore((s) => s.me); const t = useThread(id); const online = useStore((s) => s.online); const thread = t.thread; const off = thread?.place === 'device' && !thread.online;
  const agent = id && !thread ? null : agentOf(me, thread ? thread.agentId : agentId) || (id ? null : me.plain); const plain = !!agent?.plain;
  const [panel, setPanel] = useState(''); const spot = code ? id : agent?.id; const [made, setMade] = useState(null); const [trust, setTrust] = useState(false); const [models, setModels] = useState(false); const [pending, setPending] = useState(null);
  const { ref, away, open, settle, follow, box, show } = useFollow(); const flow = !!agent && !plain && !code && (!thread || (thread.kind === 'chat' && !thread.project && !thread.page)); const before = useEarlier(flow ? agent.id : '', id, box); const born = useRef(null); const own = useRef(null);
  const by = code ? thread?.provider || provider : plain ? usual(me.status) : thread?.provider || agent?.use?.provider || me.status.engine; const partner = isPartner(by); // Claude, Codex or OpenCode answers, as chosen for the session, the agent or in Settings
  // A new chat gets its address while you are already in it. That is the same place, so nothing moves.
  useLayoutEffect(() => { if (id && id === own.current) return; own.current = null; born.current = null; setPending(null); setMade(null); setPanel(code && id && wide('(min-width: 1200px)') ? 'changes' : ''); open(); }, [id, agentId, code]);
  useLayoutEffect(settle, [t.loading, before.ready]);
  // An app that starts shows itself, where there is room for it
  const app = !!thread?.app; useEffect(() => { if (app) showFirst(id); if (app && wide('(min-width: 1000px)')) setPanel('app'); }, [app, id]);
  const latest = useRef(); latest.current = agent?.id; useEffect(() => hear('browser', (e) => { if (e.agentId === latest.current && wide('(min-width: 1100px)') && !code && !plain) setPanel((p) => p || 'browser'); }), [code, plain]);
  const messages = useMemo(() => pending && !t.messages.some((m) => m.role === 'user' && m.id > pending.after) ? [...t.messages, pending] : t.messages, [t.messages, pending]);
  const running = t.messages.findLast((m) => m.role === 'assistant')?.running; const last = messages.at(-1); const busy = running || !!last?.pending || (last?.role === 'user' && thread?.busy !== false && !!id && !t.loading);
  const details = usePlugin('context'); const context = useContext(details && id ? id : '', !!busy); const full = running && t.messages.findLast((m) => m.role === 'assistant')?.context; const inside = panel === 'context' && details;
  const ensure = async (m) => { if (id) return id; if (!born.current) { const n = start ? await start(m) : await post('threads', { agentId: agentId && agent.id }); born.current = n.id; } return born.current; };
  const send = async (m, files) => {
    setPending({ id: 'pending', role: 'user', content: m.content, files, pending: true, after: t.messages.at(-1)?.id || 0 }); follow();
    try { const tid = await ensure(m); if (!id) { const d = sessionStorage.getItem(draft); if (d) { sessionStorage.setItem(`draft-${tid}`, d); sessionStorage.removeItem(draft); } own.current = tid; go(`${code ? '/code' : '/chat'}/${tid}`, { replace: true }); } await post(`threads/${tid}/messages`, m); t.load(); } catch (e) { setPending(null); throw e; }
  };
  const ring = async () => { const tid = await ensure(); if (!id) { own.current = tid; go(`/chat/${tid}`, { replace: true }); } return tid; };
  // A chat next to a page opens with that page
  useEffect(() => { if (thread?.page) go(`/pages/${thread.page}?with=${thread.agentId}`, { replace: true }); }, [thread?.page]);
  const now = useRef({}); now.current = { edit: async (m, content) => { await post(`threads/${id}/edit`, { messageId: m.id, content }); setPending(null); follow(); }, retry: async () => { await post(`threads/${id}/retry`); follow(); }, preview: (x) => { setMade(x); setPanel('made'); }, app: () => { showFirst(id); setPanel('app'); }, browser: () => setPanel('browser'), mailbox: () => go(`/agent/${agent.id}?mail`) };
  const acts = useMemo(() => ({ busy: !!busy, voice: agent?.voice, agentId: agent?.id, edit: id && ((...a) => now.current.edit(...a)), retry: id && (() => now.current.retry()), preview: (x) => now.current.preview(x), app: () => now.current.app(), browser: () => now.current.browser(), mailbox: () => now.current.mailbox() }), [!!busy, agent?.voice, agent?.id, id]);
  const past = useMemo(() => ({ busy: true, voice: agent?.voice, agentId: agent?.id, preview: (x) => now.current.preview(x), browser: () => now.current.browser(), mailbox: () => now.current.mailbox() }), [agent?.voice, agent?.id]); const { jump } = before;
  useLayoutEffect(() => { const e = jump && before.list.length && document.getElementById(`chat-${jump}`); if (e) { show(store.get().news?.some((x) => x.id === jump && x.state !== 'working') ? tail(e) : e); store.set({ jump: '' }); } }, [jump, before.list.length]);
  const pull = useRef(null); const seen = useRef(0);
  useReading((tid) => { const l = box(); if (!l?.clientHeight || t.loading || !before.ready || jump) return false; const e = tid === id ? l.querySelector('ol')?.lastElementChild : tail(document.getElementById(`chat-${tid}`)); if (!e) return false; const a = e.getBoundingClientRect(); const b = l.getBoundingClientRect(); return a.top < b.bottom && a.bottom > b.top; }, [id, t.loading, before.ready, before.list.length, messages.length, panel, jump]);
  if (t.error) return <><header className="top"><Burger /><h1>{code ? 'Code' : 'Chat'}</h1></header><main className="page"><Trouble error={t.error} retry={t.error.status === 404 ? undefined : t.load} /></main></>;
  if (!agent) return <><header className="top"><Burger /></header><main className="page" aria-busy="true" /></>;
  const newest = last?.steps?.at(-1); const quiet = running && !newest?.text && !newest?.calls?.some((c) => c.status === 'running'); const mode = thread?.trust || agent.trust; const draft = `draft-${id || (code ? 'new-code' : `new-${agent.id}`)}`;
  const empty = !messages.length && !t.loading && before.ready && !before.list.length; const shut = () => { setPanel(''); if (inside) setTimeout(() => document.querySelector('.ring')?.focus()); };
  const doing = me.status.state.drawing ? 'Making a picture…' : by === 'local' && !me.status.state.ready.chat ? 'Waking up the model…' : 'Thinking…'; const waits = busy && quiet !== false && !t.approvals.length;
  const menu = () => code ? [] : [!wide() && ['screen', 'Browser', () => setPanel('browser')], !wide() && !plain && ['mail', 'Mailbox', () => setPanel('mail')], ...(plain ? [] : [['settings', `Edit ${agent.name}`, () => go(`/agent/${agent.id}`)], ['tasks', `Tasks of ${agent.name}`, () => go(`/tasks/agent/${agent.id}`)], '-'])];
  return <Acts value={acts}><header className={`top ${empty && !id ? 'begin' : ''}`}><Burger />{empty && !id && <Modes className="attop" />}<div className="who grow">{!code && !plain && <a href={`/agent/${agent.id}`} aria-label={`Edit ${agent.name}`}><Face look={agent.look} size={30} state={busy ? 'working' : 'idle'} /></a>}<div className="grow"><h1 className="cut">{code ? thread?.title || (id ? 'New session' : 'Code') : plain ? thread?.title || 'New chat' : agent.name}</h1>{code ? thread && <p className="muted small"><Where t={thread} long /></p> : !plain && !empty && (thread?.kind === 'goal' ? thread.title : agent.role) && <p className="muted small cut">{thread?.kind === 'goal' ? thread.title : agent.role}</p>}</div></div>
    {code ? thread && <>{[['files', 'folder', 'Files'], ['app', 'screen', 'Browser'], ['changes', 'git', 'Git'], ['terminal', 'terminal', 'Terminal']].map(([k, icon, label]) => <span key={k} className={k === 'terminal' ? 'desk' : 'same'}><IconButton icon={icon} label={label} on={panel === k} onClick={() => setPanel(panel === k ? '' : k)} /></span>)}<ThreadMenu t={thread} name={agent.name} extra={() => { if (wide() || !thread.provider) return []; const m = modelFor(me.status, thread); return [['think', `Model: ${m.name}`, () => setModels(true), false, !!busy || m.fixed]]; }} /></>
      : <><span className="desk"><IconButton icon="screen" label="Browser" on={panel === 'browser'} onClick={() => setPanel(panel === 'browser' ? '' : 'browser')} />{!plain && <IconButton icon="mail" label="Mailbox" on={panel === 'mail'} onClick={() => setPanel(panel === 'mail' ? '' : 'mail')} />}</span>{id && <IconButton icon="write" label="New chat" href={plain ? '/' : `/chat/new/${agent.id}`} />}{thread ? <ThreadMenu t={thread} name={agent.name} extra={menu} /> : !plain && <More items={() => menu().slice(0, -1)} />}</>}</header>
    <div className={`split ${panel && (panel !== 'context' || inside) ? 'open' : ''}`}><div className={`talk ${empty ? 'fresh' : ''}`} onClick={(e) => agent && catchLink(e, spot, agent.id, () => setPanel(code ? 'app' : 'browser'))}>
      {empty ? <main key="hero" className="hero">{!plain && <Face look={agent.look} name={agent.name} size={88} />}<h1>{code ? 'What shall we build?' : plain ? 'What can I help with?' : `Hi, I’m ${agent.name}`}</h1>{!code && agent.role && <p className="sub">{agent.role}</p>}</main>
        : <div key="log" className="logs"><main className="log" ref={ref} tabIndex={0} aria-label="Conversation" onScroll={(e) => { if (e.currentTarget.scrollTop < 500) before.older(); seen.current ||= setTimeout(() => { seen.current = 0; look(); }, 300); }} onTouchStart={(e) => { pull.current = e.touches[0].clientY; }} onTouchMove={(e) => { if (pull.current !== null && e.touches[0].clientY - pull.current > 48 && document.documentElement.classList.contains('kb')) { pull.current = null; document.activeElement?.blur(); } }}>
          <ol className="col" aria-live="polite" aria-busy={!!running}>{before.list.map((x) => <Past key={x.thread.id} chat={x} agent={agent} acts={past} />)}{!!before.list.length && !t.loading && <li><Since t={messages.length ? thread : undefined} name={agent.name} /></li>}{messages.map((m, i) => <Message key={m.pending || (pending && m.role === 'user' && m === messages.find((x) => x.role === 'user' && x.id > pending.after)) ? `sent-${pending.after}` : m.id} m={m} code={code} agent={agent} last={i === messages.length - 1} extra={waits && m === last && m.running ? <p className="shine" role="status">{doing}</p> : null} />)}
          {t.approvals.map((a) => <li key={a.id}><Ask ask={a} /></li>)}
          {waits && !last?.running && <li className="now">{!plain && <Face look={agent.look} size={32} state="thinking" />}<span className="shine" role="status">{doing}</span></li>}
          {!busy && last?.error && <li className="stack" role="alert"><p className="bad">{last.error}</p><div className="row"><Do act={() => now.current.retry()}>Try again</Do></div></li>}</ol></main>
          {away && <button type="button" className="jump" aria-label="Go to the latest message" onMouseDown={(e) => e.preventDefault()} onClick={follow}><ArrowDown size={18} aria-hidden="true" /></button>}</div>}
      {off && !(panel && !['made', 'context', 'mail'].includes(panel)) && <Offline key={id} t={thread} onOpen={t.load} />}
      {!code && id && <ChatTasks id={id} />}
      <Composer key="composer" busy={!!busy} draftKey={draft} hint={code ? 'Describe a task' : plain ? 'Ask anything' : `Message ${agent.name}`} research={!code && !(plain && partner)} onSend={send} onStop={() => attempt(() => post(`threads/${id}/stop`))} partner={partner} onCall={code || plain ? undefined : () => dial(agent, ring)} first={!id && first}
        left={<>{!id && project}{code && thread && <span className="desk"><SessionModel t={thread} busy={!!busy} /></span>}{code && id && thread?.place !== 'cloud' && <Btn type="button" size="small" variant="text" onClick={() => setTrust(true)}>{TRUST.find(([k]) => k === mode)?.[1]}</Btn>}</>} right={details && id && <Ring of={context} live={full} on={inside} onClick={() => setPanel(inside ? '' : 'context')} />} />
      {empty && !id && under}
      {empty && ideas?.length !== 0 && <div className="start">{(ideas || IDEAS).map(([n, x]) => <Btn key={n} type="button" shape="round" size="small" onClick={() => attempt(() => send({ content: x }))}>{n}</Btn>)}</div>}
      {!online && <p className="muted small offline" role="status">Reconnecting…</p>}
    </div>{panel && (panel !== 'context' || inside) && <Grip />}{panel && (panel !== 'context' || inside) && <aside className={`panel ${panel === 'browser' || (code && !['made', 'context'].includes(panel)) ? 'work' : ''}`} aria-label={{ browser: 'Browser', mail: 'Mailbox', app: 'Browser', changes: 'Git', files: 'Files', terminal: 'Terminal', context: 'Context and details' }[panel] || 'Preview'}>{panel === 'context' ? <Context key={id} of={context} id={id} live={full} busy={!!busy} onClose={shut} /> : panel === 'browser' ? <Browser key={agent.id} agent={agent} onClose={shut} /> : panel === 'mail' ? <MailPanel key={agent.id} agent={agent} onClose={shut} /> : panel === 'made' ? made && <Preview made={made} onClose={shut} /> : off && panel !== 'app' ? <Offline key={id} big t={thread} onOpen={t.load} /> : thread && <Workspace key={id} thread={thread} tab={panel} busy={!!busy} agent={agent} away={off && <Offline big t={thread} onOpen={t.load} />} onClose={shut} />}</aside>}</div>
    {models && thread && <SessionModelSheet t={thread} onClose={() => setModels(false)} />}
    {trust && <Sheet title="Permissions" onClose={() => setTrust(false)} width={440}><Choices label="Permissions" value={mode} onChange={(k) => attempt(() => patch(`threads/${id}`, { trust: k }))} options={TRUST} /></Sheet>}
  </Acts>;
}
