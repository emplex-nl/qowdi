import { ConfigProvider, ToastHost } from '@lobehub/ui';
import { motion } from 'motion/react';
import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { Update } from './Update.jsx';
import { createRoot } from 'react-dom/client';
import './app.css';
import { agentOf, choose, follow, get, go, last, loadMe, paint, post, startEvents, store, useLoad, useMedia, useMode, useRoute, useStore } from './lib.js';
import { Btn, Field, Form, Icon, IconButton, Modes, More, Page, Slide, Trouble } from './ui.jsx';
import { ThreadMenu, Where } from './Threads.jsx';
import { AgentList, newsOf } from './AgentList.jsx';
import { Mark, calls, useNews, useNewsroom } from './news.jsx';
import { Project, Projects } from './Projects.jsx';
import { Palette } from './Palette.jsx';
import { Face, Logo } from './Face.jsx';
import { useKeyboardViewport } from './keyboard.js';
import { Chat } from './Chat.jsx';
import { Call } from './Call.jsx';
import { Agent, NewAgent } from './Agents.jsx';
import { Automations } from './Automations.jsx';
import { Tasks } from './Tasks.jsx';
import { Code } from './Code.jsx';
import { nameOf, usual } from './providers.jsx';
import { Me } from './Avatar.jsx';
import { Apps } from './Apps.jsx';
import { Settings, signOut } from './Settings.jsx';
// Passing messages: in the corner, and on a phone at the top, where neither the keyboard nor your thumb is
const Toasts = () => { const small = useMedia('(max-width: 820px)'); return <ToastHost position={small ? 'top' : 'bottom-right'} swipeDirection={small ? ['up', 'left', 'right'] : ['down', 'right']} />; };
const Welcome = lazy(() => import('./Welcome.jsx').then((m) => ({ default: m.Welcome })));
const Pictures = lazy(() => import('./studio/Studio.jsx').then((m) => ({ default: m.Pictures })));
const Calendar = lazy(() => import('./Calendar.jsx').then((m) => ({ default: m.Calendar })));
const Garden = lazy(() => import('./Garden.jsx').then((m) => ({ default: m.Garden })));
const Pages = lazy(() => import('./pages/Pages.jsx').then((m) => ({ default: m.Pages })));
const Board = lazy(() => import('./Board.jsx').then((m) => ({ default: m.Board })));
const Platform = lazy(() => import('./Platform.jsx').then((m) => ({ default: m.Platform })));

// Signing out ends the notifications of this device. Signing in brings them back if they were on.
const keepPush = async () => { const s = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription(); if (s) await post('push', s.toJSON()); };
function Door({ mode }) {
  const [state, setState] = useState('idle'); const first = mode === 'new'; useKeyboardViewport();
  return <main className="door"><Logo state={state} size={72} />
    {mode === 'wait' ? <form className="stack"><h1>Almost there</h1><p>Open <code>http://localhost:4747</code> on the computer that runs Qowdi to create your account.</p></form>
      : <Form onFocus={(e) => setState(e.target.type === 'password' ? 'done' : 'idle')} onSend={async (f) => { setState('thinking'); try { await post(first ? 'setup' : 'sign-in', f); await loadMe(); keepPush(); if (first || location.pathname === '/sign-in') go('/', { replace: true }); } catch (e) { setState('idle'); throw e; } }}>{(busy) => <><div className="mid"><h1>{first ? 'Welcome' : 'Qowdi'}</h1>{first && <p className="muted">Create your account</p>}</div>
        {first && <Field label="Your name" name="name" autoComplete="given-name" required maxLength={60} autoFocus />}<Field label="Email" name="email" type="email" autoComplete="username" required autoFocus={!first} autoCapitalize="none" /><Field label="Password" hint={first ? 'At least 8 characters' : undefined} name="password" type="password" minLength={first ? 8 : undefined} autoComplete={first ? 'new-password' : 'current-password'} required /><Btn main size="large" loading={busy}>{busy ? 'One moment…' : first ? 'Create account' : 'Sign in'}</Btn></>}</Form>}
  </main>;
}

const NAV = [['/tasks', 'Tasks', 'tasks'], ['/projects', 'Projects', 'folder'], ['/pages', 'Pages', 'file', 'pages'], ['/pictures', 'Pictures', 'pictures'], ['/garden', 'Garden', 'garden', 'garden'], ['/board', 'Board', 'board', 'board'], ['/calendar', 'Calendar', 'calendar', 'calendar']];
const KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
const navOf = (me) => NAV.filter(([, , , plugin]) => !plugin || me.status.plugins?.includes(plugin));
const Waiting = ({ me }) => me.needs ? <span className="count" aria-label={`${me.needs} ${me.needs === 1 ? 'needs' : 'need'} you`}>{me.needs}</span> : !!me.unseen && <span className="dot" role="img" aria-label="New" />;
const agentAt = (threads, path) => threads.find((t) => path === `/chat/${t.id}`)?.agentId || path.match(/^\/(?:chat\/new|agent)\/([^/]+)/)?.[1];
const useAccount = () => { const theme = useStore((s) => s.theme); return () => [['platform', 'API', () => go('/platform/usage')], '-', ['settings', 'Settings', () => go('/settings/models')], ['download', 'Get the app', () => go('/apps')], [theme === 'dark' ? 'sun' : 'moon', theme === 'dark' ? 'Light mode' : 'Dark mode', () => choose({ mode: theme === 'dark' ? 'light' : 'dark' })], '-', ['out', 'Sign out', signOut]]; };
// The sidebar when it is folded: the same places as icons
function Rail({ path }) {
  const me = useStore((s) => s.me); const threads = useLoad('threads?kind=all', ['threads']).data || []; const news = useNews(); const coding = useMode() === 'code'; const account = useAccount(); const at = agentAt(threads, path); const home = coding ? '/code' : '/'; const other = coding ? 'chat' : 'code';
  const spot = (to, name, icon, extra, on = path.startsWith(`/${to.split('/')[1]}`)) => <a key={to + name} className="nav" href={to} title={name} aria-label={name} aria-current={on ? 'page' : undefined}><Icon name={icon} />{extra}</a>;
  const quiet = calls(news.filter((x) => !x.agentId || x.kind === 'code'));
  return <div className="side-in rail"><button type="button" className="nav" title="Show sidebar" aria-label="Show sidebar" onClick={() => store.set({ folded: false })}><Icon name="unfold" />{!!quiet && <span className="dot" role="img" aria-label="There is news" />}</button>
    <nav className="nave" aria-label="Main">{spot(home, coding ? 'New session' : 'New chat', 'write', null, path === home)}<button type="button" className="nav" title="Search" aria-label="Search" onClick={() => store.set({ palette: true })}><Icon name="search" /></button>{coding ? spot('/code/automations', 'Automations', 'automation', null, path.startsWith('/code/automations')) : navOf(me).map(([to, n, icon]) => spot(to, n, icon, to === '/tasks' && <Waiting me={me} />))}{spot(last[other], coding ? 'Chat' : 'Code', coding ? 'chat' : 'code', null, false)}</nav>
    <div className="scroll">{!coding && me.agents.map((a) => { const { href, state, busy } = newsOf(a, threads, news); return <a key={a.id} className="nav" href={href} title={a.name} aria-label={`${a.name}${{ needs: ', needs you', failed: ', failed', reply: ', new reply', working: ', working' }[state] || ''}`} aria-current={a.id === at ? 'page' : undefined}><Face look={a.look} size={30} state={busy ? 'working' : 'idle'} />{state && state !== 'working' && <span className={`dot ${state}`} />}</a>; })}</div>
    <div className="foot"><More placement="topLeft" width="var(--menu-w)" items={account}><button type="button" className="nav" title={me.user.name} aria-label={`Menu of ${me.user.name}`}><Me /></button></More></div></div>;
}
function Side({ path, drawer }) {
  const me = useStore((s) => s.me); const account = useAccount(); const threads = useLoad('threads?kind=all', ['threads']); const news = useNews(); const stateOf = (t) => news.find((x) => x.id === t.id)?.state; const coding = useMode() === 'code'; const all = threads.data || []; const list = all.filter((t) => coding ? t.kind === 'code' : t.kind !== 'code' && !t.agentId);
  const at = agentAt(all, path); const name = (t) => agentOf(me, t.agentId)?.name;
  const pages = navOf(me); const here = (to) => path.startsWith(`/${to.split('/')[1]}`); const [more, setMore] = useState(() => pages.slice(1).some(([to]) => here(to)));
  const link = ([to, n, icon]) => <a key={to} className="nav" href={to} aria-current={here(to) ? 'page' : undefined}><Icon name={icon} /><span className="grow">{n}</span>{to === '/tasks' && <Waiting me={me} />}</a>;
  const rows = (l) => <ul className="plain">{l.map((t) => { const to = `/${coding ? 'code' : 'chat'}/${t.id}`; const state = stateOf(t); return <li key={t.id} className={`withmenu ${state || ''}`}><a className="item line" href={to} aria-current={path === to ? 'page' : undefined}><span className="tx"><span className="t cut">{t.title || (coding ? 'New session' : 'New chat')}</span>{coding && <span className="d"><Where t={t} /></span>}</span><Mark state={state} /></a><ThreadMenu t={t} name={name(t)} /></li>; })}</ul>;
  const pinned = list.filter((t) => t.pinned); const rest = list.filter((t) => !t.pinned).slice(0, 40);
  return <div className="side-in">{!drawer && <div className="brand"><Logo size={24} /><strong className="grow">Qowdi</strong><IconButton icon="fold" label="Hide sidebar" onClick={() => store.set({ folded: true })} /></div>}<Modes />
    <nav className="nave" aria-label="Main"><a className="nav" href={coding ? '/code' : '/'} aria-current={path === (coding ? '/code' : '/') ? 'page' : undefined}><Icon name="write" /><span className="grow">{coding ? 'New session' : 'New chat'}</span></a><button type="button" className="nav" onClick={() => store.set({ palette: true, menu: false })}><Icon name="search" /><span className="grow">Search</span>{!drawer && <kbd className="muted">{KEY}</kbd>}</button>
      {coding && <a className="nav" href="/code/automations" aria-current={path.startsWith('/code/automations') ? 'page' : undefined}><Icon name="automation" /><span className="grow">Automations</span></a>}{!coding && <>{pages.slice(0, drawer ? 1 : undefined).map(link)}{drawer && <><button type="button" className="nav" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" /><span className="grow">More</span><Icon name={more ? 'less' : 'right'} size={15} /></button>{more && pages.slice(1).map(link)}</>}</>}</nav>
    <div className="scroll">
      {!coding && <AgentList at={at} threads={all} news={news} />}
      {!!pinned.length && <><p className="label">Pinned</p>{rows(pinned)}</>}{!!rest.length && <><p className="label">{coding ? 'Sessions' : 'Recent'}</p>{rows(rest)}</>}</div>
    <Update /><div className="foot"><More placement="topLeft" width="var(--menu-w)" items={account}><button type="button" className="item"><Me /><span className="tx"><span className="t cut">{me.user.name}</span><span className="d cut">{nameOf(usual(me.status))}</span></span><Icon name="more" /></button></More><IconButton icon="settings" label="Settings" href="/settings/models" /></div></div>;
}

function App() {
  const path = useRoute(); const me = useStore((s) => s.me); const folded = useStore((s) => s.folded); const palette = useStore((s) => s.palette); const call = useStore((s) => s.call); const [, one, two, three] = path.split('/');
  useEffect(() => startEvents(), []); useNewsroom(); const waiting = calls(useNews()); useKeyboardViewport(); useEffect(() => store.set({ menu: false }), [path]); useEffect(() => { localStorage.folded = folded ? '1' : ''; }, [folded]);
  // The Mac menus and notifications ask for a page this way.
  useEffect(() => { const f = ({ detail }) => { if (typeof detail === 'string' && detail.startsWith('/')) go(detail === '/chat/new' ? '/' : detail); }; addEventListener('qowdi:go', f); return () => removeEventListener('qowdi:go', f); }, []);
  useEffect(() => { const f = (e) => { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && !e.defaultPrevented && e.key.toLowerCase() === 'k') { e.preventDefault(); store.set({ palette: !store.get().palette }); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  useEffect(() => { const names = { tasks: 'Tasks', apps: 'Get the app', code: 'Code', pictures: 'Pictures', garden: 'Garden', board: 'Board', calendar: 'Calendar', pages: 'Pages', projects: 'Projects', platform: 'API', settings: 'Settings' }; document.title = `${waiting ? `(${waiting}) ` : ''}${names[one] ? `${names[one]} · Qowdi` : 'Qowdi'}`; }, [one, waiting]);
  // The old addresses still work, also from older notifications
  useEffect(() => { if (one === 'activity' || one === 'watching') go(`/tasks${path.slice(one.length + 1)}`, { replace: true }); }, [one, path]);
  // One chat screen for every chat: the message field stays put when a new chat gets its address.
  const screen = !one || one === 'chat' ? <Chat key="chat" id={two === 'new' ? undefined : two} agentId={two === 'new' ? three : undefined} /> : one === 'agent' ? two === 'new' ? <NewAgent /> : <Agent id={two} /> : ['tasks', 'watching', 'activity'].includes(one) ? <Tasks key={two === 'agent' ? three : ''} id={two === 'agent' || two === 'talk' ? undefined : two} of={two === 'agent' ? three : undefined} talk={two === 'talk' ? three : undefined} /> : one === 'code' && two === 'automations' ? <Automations id={three} /> : one === 'code' ? <Code key="code" id={two} /> : one === 'projects' ? two ? <Project key={two} id={two} /> : <Projects /> : one === 'pictures' ? <Pictures id={two} /> : one === 'calendar' ? <Calendar view={two} day={three} /> : one === 'pages' ? <Pages id={two} /> : one === 'garden' ? <Garden /> : one === 'board' ? <Board id={two} /> : one === 'apps' ? <Apps /> : one === 'platform' ? <Platform tab={two} /> : one === 'settings' ? <Settings tab={two} /> : <Page title="Page not found"><p><a href="/">Back to chat</a></p></Page>;
  if (one === 'platform') return <><Suspense fallback={null}><Platform tab={two} /></Suspense>{palette && <Palette />}</>;
  return <div className={`app ${folded ? 'folded' : ''}`}><aside className="side">{folded ? <Rail path={path} /> : <Side path={path} />}</aside><div className="view">{call && <Call key={call.at} {...call} />}<Suspense fallback={<main className="page" aria-busy="true" />}>{screen}</Suspense></div>
    <Slide title="Qowdi"><Side path={path} drawer /></Slide>{palette && <Palette />}</div>;
}
function Root() {
  const { me, door } = useStore((s) => s); const [error, setError] = useState(null);
  const start = () => { setError(null); get('hello').then((h) => h.ready ? loadMe().catch((e) => { if (e.status !== 401) throw e; }) : store.set({ me: null, door: h.setup ? 'new' : 'wait' })).catch(setError); };
  useEffect(start, []); useEffect(() => { document.addEventListener('click', follow); return () => document.removeEventListener('click', follow); }, []);
  return <ConfigProvider motion={motion} enableCustomFonts={false}>{error ? <main className="page"><div className="col"><h1>Qowdi</h1><Trouble error={error} retry={start} /></div></main> : me === undefined ? null : me ? me.status.welcome ? <Suspense fallback={null}><Welcome /></Suspense> : <App /> : <Door key={door} mode={door} />}<Toasts /></ConfigProvider>;
}
paint();
createRoot(document.getElementById('root')).render(<StrictMode><Root /></StrictMode>);
if ('serviceWorker' in navigator && !window.qowdiDemo && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
