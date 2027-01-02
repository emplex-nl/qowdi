import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ago, attempt, call, copy, del, get, go, post, put, saveFile, tell, useHear, useLoad, useStore, when, wide } from '../lib.js';
import { Btn, Burger, Do, Empty, Icon, IconButton, Loaded, More, Page, Sheet, Skeleton, Sure, Text } from '../ui.jsx';
import { useNews } from '../news.jsx';
import { Grip } from '../Browser.jsx';
import { Changes } from './Changes.jsx';
import { Editor } from './Editor.jsx';
import { makeKeeper } from './keep.js';
import { save } from './markdown.js';
import { Side } from './Side.jsx';
import './pages.css';

const named = (p) => p.title || 'Untitled'; const Mark = ({ icon, size = 20 }) => icon ? <span className="emoji" aria-hidden="true">{icon}</span> : <Icon name="file" size={size} />;
const markdown = (p) => `${p.title ? `# ${p.title}\n\n` : ''}${p.body.trim()}\n`; const download = (p) => saveFile(`${named(p).replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 80) || 'page'}.md`, markdown(p), 'text/markdown');
const create = (p = {}) => attempt(async () => go(`/pages/${(await post('pages', p)).id}`));
const remove = (p) => attempt(async () => { await del(`pages/${p.id}`); tell('Deleted. It stays under Recently deleted for 30 days.'); return true; });
// A file begins with its title, or else its name is the title
async function bring(files) {
  const made = [];
  for (const f of files) await attempt(async () => { if (f.size > 2e6) throw new Error(`${f.name} is too long for one page.`); const text = (await f.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, ''); const m = /^\s*# +(.+?) *#*(?:\n+|$)/.exec(text); made.push(await post('pages', { title: m ? m[1].replace(/[*_`]/g, '') : f.name.replace(/\.\w+$/, ''), body: m ? text.slice(m[0].length) : text })); });
  if (made.length === 1) go(`/pages/${made[0].id}`); else if (made.length) tell(`${made.length} pages added`);
}

function Deleted({ onClose }) {
  const of = useLoad('pages?deleted=1', ['pages']); const [gone, setGone] = useState(null);
  return <Sheet title="Recently deleted" onClose={onClose}><Loaded of={of} rows={3}>{(l) => l.length ? <><p className="muted small">After 30 days a page is gone for good.</p><ul className="list">{l.map((p) => <li key={p.id} className="row"><Mark icon={p.icon} /><span className="tx"><span className="t cut">{named(p)}</span><span className="d">Deleted {ago(p.deleted)}</span></span><Do size="small" act={() => post(`pages/${p.id}/back`)}>Bring back</Do><IconButton icon="trash" label={`Delete ${named(p)} for good`} onClick={() => setGone(p)} /></li>)}</ul></> : <p className="muted">Nothing here</p>}</Loaded>
    {gone && <Sure title={`Delete “${named(gone)}” for good?`} text="The page, its history and its chats go. This cannot be undone." yes="Delete" onYes={() => del(`pages/${gone.id}`)} onClose={() => setGone(null)} />}</Sheet>;
}
function List() {
  const [q, setQ] = useState(''); const [want, setWant] = useState(''); const of = useLoad(`pages${want ? `?q=${encodeURIComponent(want)}` : ''}`, ['pages']); const kept = useRef(); if (of.data) kept.current = of.data; const list = of.data || kept.current; const pick = useRef(); const [bin, setBin] = useState(false); useEffect(() => { const t = setTimeout(() => setWant(q.trim()), 140); return () => clearTimeout(t); }, [q]);
  const more = (p) => [['copy', 'Duplicate', () => attempt(() => post(`pages/${p.id}/copy`))], ['download', 'Download', () => attempt(async () => download(await get(`pages/${p.id}`)))], '-', ['trash', 'Delete', () => remove(p), true]]; const none = list && !list.length && !want;
  return <Page title="Pages" actions={<>{!none && <Btn type="button" main onClick={() => create()}>New page</Btn>}<More items={[['upload', 'Import Markdown…', () => pick.current.click()], ['trash', 'Recently deleted', () => setBin(true)]]} /></>}>
    <input ref={pick} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" multiple hidden onChange={(e) => { const l = [...e.target.files]; e.target.value = ''; bring(l); }} />
    {none ? <Empty icon="file" title="No pages yet" text="Write something here, or ask an agent in a chat to write it for you."><Btn type="button" main onClick={() => create()}>New page</Btn></Empty>
      : <section className="pagelist"><Text type="search" aria-label="Search pages" placeholder="Search pages" value={q} onChange={(e) => setQ(e.target.value)} />
        <Loaded of={list ? { data: list } : of} rows={4} page>{(l) => l.length ? <ul className="list">{l.map((p) => <li key={p.id} className="row"><a className="item plainlink" href={`/pages/${p.id}`}><Mark icon={p.icon} /><span className="tx"><span className="t cut">{named(p)}</span><span className="d cut">{[p.by === 'me' ? ago(p.updated) : `${p.byName}, ${ago(p.updated)}`, p.text].filter(Boolean).join(' · ')}</span></span></a><More label={`More about ${named(p)}`} items={more(p)} /></li>)}</ul> : <p className="muted nomatch" role="status">No page has these words</p>}</Loaded></section>}
    {bin && <Deleted onClose={() => setBin(false)} />}</Page>;
}

const EMOJI = [...'📄📝📌📎📚📖📅📈📊💡🎯🏁🚀🧭🗺️🧠💬📣✉️🔖🏠🏢🛠️⚙️💻📱🔒🔑💰🧾🛒🎁🍽️🍲🥗☕🍷🌱🌿🌻🌍✈️🚗🚲🏖️🏔️⛺🎒🏃💪🧘❤️😀😎🤔🙌👋👶🐶🐱🐦🎵🎬🎨📷🎮⚽🎉🎂⭐🔥⚡☀️🌙❄️🌈✅❗❓♻️🧪🩺🎓'].reduce((l, c) => { if (c === '\uFE0F') l[l.length - 1] += c; else l.push(c); return l; }, []);
function Emoji({ icon, onPick, onClose }) {
  const pick = (x) => { onPick(x); onClose(); }; const typed = (e) => { const v = e.target.value.trim(); const one = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(v)].at(-1)?.segment || ''; if (/^\p{RGI_Emoji}$/v.test(one)) pick(one); };
  return <Sheet title="Icon" width={420} onClose={onClose}><div className="emojis">{EMOJI.map((x) => <button key={x} type="button" aria-label={x} aria-pressed={x === icon} onClick={() => pick(x)}>{x}</button>)}</div><div className="row"><div className="grow"><Text aria-label="Another emoji" placeholder="Or type another emoji" onChange={typed} /></div>{icon && <Btn type="button" onClick={() => pick('')}>Remove</Btn>}</div></Sheet>;
}
const NOTE = { restore: 'Brought an older version back', undo: 'Undid changes' };
function Past({ id, ready, onPage, onClose }) {
  const of = useLoad(`pages/${id}/versions`, ['pages']); const [at, setAt] = useState(0); const one = useLoad(at ? `pages/${id}/versions/${at}` : null); const v = of.data?.find((x) => x.id === at); const newest = of.data?.[0]?.id === at;
  return <Sheet title={v ? `${v.name}, ${when(v.updated)}` : 'History'} width={v ? 720 : 560} onClose={onClose}>{at ? <><Loaded of={one} rows={3}>{(x) => <Changes before={x.before || { title: x.title, icon: x.icon, body: '' }} after={x} />}</Loaded><div className="ends"><Btn type="button" onClick={() => setAt(0)}>Back</Btn>{!newest && <Do main act={async () => { await ready(); onPage(await post(`pages/${id}/versions/${at}/restore`)); onClose(); }} done="This version is back">Use this version</Do>}</div></>
    : <Loaded of={of} rows={4}>{(l) => <ul className="list">{l.map((x, i) => <li key={x.id} className="tap"><button type="button" className="item" onClick={() => setAt(x.id)}><span className="tx"><span className="t">{x.name}</span><span className="d">{[when(x.updated), i ? '' : 'Now', NOTE[x.note], x.undone && 'Undone'].filter(Boolean).join(' · ')}</span></span><Icon name="right" size={16} /></button></li>)}</ul>}</Loaded>}</Sheet>;
}

const draftOf = (id) => { try { const d = JSON.parse(sessionStorage.getItem(`page-${id}`)); return d?.base?.id === id && typeof d.body === 'string' ? d : null; } catch { return null; } };
const WORDS = { saved: 'Saved', waiting: 'Saving…', saving: 'Saving…', away: 'Not saved yet. Trying again…', failed: 'Could not save. Trying again…', clash: 'Not saved', gone: 'Deleted' };
function Open({ page, onAgain }) {
  const { id } = page; const me = useStore((s) => s.me); const news = useNews(); const draft = useRef(undefined); if (draft.current === undefined) draft.current = draftOf(id); const begin = draft.current || page;
  const [title, setTitle] = useState(begin.title); const [icon, setIcon] = useState(begin.icon); const [empty, setEmpty] = useState(!begin.body.trim()); const [how, setHow] = useState({ state: 'saved' }); const [by, setBy] = useState(null); const [sheet, setSheet] = useState(''); const [part, setPart] = useState('');
  const asked = useRef(new URLSearchParams(location.search).get('with')); const [side, setSide] = useState(() => asked.current !== null ? 'asked' : wide() && (localStorage.pageChat ? localStorage.pageChat === '1' : wide('(min-width: 1200px)')) ? 'self' : ''); const [agentId, setAgentId] = useState(() => asked.current ?? localStorage.pageAgent ?? ''); const agent = me.agents.find((a) => a.id === agentId) || me.plain;
  const ed = useRef(); const name = useRef(); const now = useRef({ title: begin.title, icon: begin.icon }); const keeper = useRef(); const last = useRef(null); const state = useRef('saved'); const rest = useRef(0);
  const hold = () => { const left = state.current === 'saved' || state.current === 'gone' ? null : keeper.current?.left(); try { left ? sessionStorage.setItem(`page-${id}`, JSON.stringify(left)) : sessionStorage.removeItem(`page-${id}`); } catch { /* too long to keep here: it stays on the screen */ } };
  useLayoutEffect(() => {
    last.current = null; const d = draft.current;
    const k = keeper.current = makeKeeper({ page: d ? d.base : page, heard: page.rev, dirty: !!d, load: () => get(`pages/${id}`), send: (b) => put(`pages/${id}`, b), restore: async (theirs) => { const v = (await get(`pages/${id}/versions`)).find((x) => x.rev === theirs.rev); return v ? post(`pages/${id}/versions/${v.id}/restore`) : get(`pages/${id}`); },
      mine: (base) => ({ ...now.current, body: last.current || ed.current ? save(last.current || ed.current.doc(), base.body) : base.body }),
      show: (next, theirs, was) => { now.current = { title: next.title, icon: next.icon }; setTitle(next.title); setIcon(next.icon); const other = theirs.by !== 'me'; if (!last.current) ed.current?.put(next.body, other); setEmpty(!next.body.trim()); if (theirs.rev > was.rev) setBy((o) => other ? { who: theirs.by, name: theirs.byName, from: o?.who === theirs.by ? o.from : was.rev, was: o?.who === theirs.by ? o.was : was, now: theirs } : null); },
      told: (x) => { state.current = x.state; setHow(x); if (x.state !== 'waiting' && x.state !== 'saving') hold(); } });
    if (d) k.flush();
    return () => { last.current = ed.current?.doc() || null; hold(); k.shut().then((ok) => { if (!now.current.title && !now.current.icon) call('DELETE', `pages/${id}?empty=1`).catch(() => {}); return ok; }); clearTimeout(rest.current); };
  }, []);
  useHear('changed', (e) => { if (e.what === 'all' || (e.what === 'pages' && e.page === id)) { if (state.current === 'gone') onAgain(); else keeper.current.hear(e.what === 'all' ? 0 : e.rev); } });
  useEffect(() => {
    const leave = (e) => { hold(); if (!['saved', 'gone'].includes(state.current)) { keeper.current.flush(); e.preventDefault(); } }; const hide = () => { if (document.hidden) { hold(); keeper.current.flush(); } }; addEventListener('beforeunload', leave); addEventListener('pagehide', hold); document.addEventListener('visibilitychange', hide); return () => { removeEventListener('beforeunload', leave); removeEventListener('pagehide', hold); document.removeEventListener('visibilitychange', hide); };
  }, []);
  useEffect(() => { if (!begin.title && !begin.body) name.current?.focus(); if (asked.current !== null) go(`/pages/${id}`, { replace: true }); }, []);
  useEffect(() => { document.title = `${title || 'Untitled'} · Qowdi`; return () => { document.title = 'Qowdi'; }; }, [title]);
  // The title grows with its words
  useLayoutEffect(() => { const t = name.current; const fit = () => { t.style.height = '0'; t.style.height = `${t.scrollHeight}px`; }; fit(); let w = t.clientWidth; const o = new ResizeObserver(() => { if (t.clientWidth !== w) { w = t.clientWidth; fit(); } }); o.observe(t); return () => o.disconnect(); }, [title]);
  const touch = () => { keeper.current.touch(); if (['away', 'failed', 'clash'].includes(state.current)) { clearTimeout(rest.current); rest.current = setTimeout(hold, 400); } };
  const set = (x) => { now.current = { ...now.current, ...x }; if ('title' in x) setTitle(x.title); if ('icon' in x) setIcon(x.icon); touch(); };
  const ready = async () => { if (!await keeper.current.flush()) throw new Error(state.current === 'clash' ? 'Choose first which text stays.' : state.current === 'gone' ? 'This page is deleted.' : 'The page is not saved yet. Try again in a moment.'); };
  const show = (on, x = 'asked') => { setSide(on ? x : ''); if (wide()) localStorage.pageChat = on ? '1' : '0'; if (!on) setPart(''); };
  const undo = async () => { await ready(); const mine = (await get(`pages/${id}/versions`)).filter((v) => v.rev > by.from && v.who === by.who && !v.undone); if (mine.length) await keeper.current.take(await post(`pages/${id}/undo`, { versions: mine.map((v) => v.id) })); setBy(null); ed.current?.calm(); };
  const all = () => ({ ...now.current, body: ed.current ? save(ed.current.doc(), keeper.current.base.body) : '' }); const waits = news.find((x) => x.page === id && x.state !== 'working');
  const items = () => [!wide() && ['history', 'History', () => setSheet('past')], ['copy', 'Duplicate', () => attempt(async () => { await ready(); go(`/pages/${(await post(`pages/${id}/copy`)).id}`); })], ['artifact', 'Copy as Markdown', () => copy(markdown(all()))], ['download', 'Download', () => download(all())], '-', ['trash', 'Delete', async () => { await keeper.current.flush(); if (await remove({ id })) go('/pages', { replace: true }); }, true]];
  const bar = how.state === 'gone' ? <div className="saybar" role="status"><span className="grow">This page is deleted</span><Do size="small" act={() => post(`pages/${id}/back`)}>Bring back</Do></div>
    : how.state === 'clash' ? <div className="saybar tall" role="alert"><span className="grow">{how.clash?.by === 'me' ? 'You changed the same words in another place' : `${how.clash?.byName} changed the same words as you`}. Which text stays? The other one is kept in the history.</span><Do size="small" act={() => keeper.current.choose('theirs')}>{how.clash?.by === 'me' ? 'The other one' : `From ${how.clash?.byName}`}</Do><Do size="small" main act={() => keeper.current.choose('mine')}>Mine</Do></div>
      : by && <div className="saybar" role="status"><span className="grow cut">{by.name} changed this page</span><Btn type="button" size="small" variant="text" onClick={() => setSheet('seen')}>See changes</Btn><Do size="small" act={undo}>Undo</Do><IconButton icon="close" size="small" label="Keep the changes" onClick={() => { setBy(null); ed.current?.calm(); }} /></div>;
  return <><header className="top"><Burger /><IconButton icon="back" label="All pages" href="/pages" /><span className="grow" /><span className={`kept small ${['away', 'failed', 'clash'].includes(how.state) ? '' : 'muted'}`} role={['away', 'failed'].includes(how.state) ? 'status' : undefined}>{WORDS[how.state]}</span><span className="desk"><IconButton icon="history" label="History" onClick={() => setSheet('past')} /></span><span className="newsy"><IconButton icon="chat" label="Chat about this page" on={!!side} onClick={() => show(!side)} />{waits && !side && <span className="dot" role="img" aria-label="New reply" />}</span><More items={items} /></header>
    <div className={`split paged ${side ? 'open' : ''}`}><div className="talk"><main className="sheet-page" onMouseDown={(e) => { if (e.target === e.currentTarget && e.nativeEvent.offsetX < e.currentTarget.clientWidth) { e.preventDefault(); ed.current?.focus('end'); } }}><div className="pagehead">{icon ? <button type="button" className="pageicon" aria-label="Change the icon" onClick={() => setSheet('icon')}>{icon}</button> : <button type="button" className="addicon small muted" onClick={() => setSheet('icon')}>Add icon</button>}
        <textarea ref={name} className="pagetitle" rows={1} maxLength={200} aria-label="Title" placeholder="Untitled" value={title} enterKeyHint="next" onChange={(e) => set({ title: e.target.value.replace(/\s*\n\s*/g, ' ') })} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; const end = e.target.selectionStart === title.length && e.target.selectionEnd === title.length; if (e.key === 'Enter' || (e.key === 'ArrowDown' && end)) { e.preventDefault(); ed.current?.focus('start'); } if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); keeper.current.flush(); } }} /></div>
        <Editor ref={ed} text={begin.body} label="Text of the page" agent={agent} onChange={() => { touch(); setEmpty(!!ed.current?.empty); }} onSave={() => keeper.current.flush()} onTop={() => { const t = name.current; t.focus(); t.setSelectionRange(t.value.length, t.value.length); }} onAsk={(x) => { setPart(x.slice(0, 8000)); show(true); }} /></main>{bar}</div>
      {side && <Grip />}{side && <aside className="panel" aria-label="Chat about this page"><Side page={id} agentId={agent.id} onAgent={(a) => { setAgentId(a); localStorage.pageAgent = a; }} part={part} onPart={setPart} ready={ready} titled={!!title.trim()} empty={empty} calm={side === 'self'} onClose={() => show(false)} /></aside>}</div>
    {sheet === 'icon' && <Emoji icon={icon} onPick={(x) => set({ icon: x })} onClose={() => setSheet('')} />}{sheet === 'past' && <Past id={id} ready={ready} onPage={(p) => keeper.current.take(p)} onClose={() => setSheet('')} />}{sheet === 'seen' && by && <Sheet title={`What ${by.name} changed`} width={720} onClose={() => setSheet('')}><Changes before={by.was} after={by.now} /></Sheet>}</>;
}
function One({ id }) {
  const [round, setRound] = useState(0); const [s, set] = useState({}); const again = () => setRound((n) => n + 1); useEffect(() => { let gone = false; get(`pages/${id}`).then((page) => !gone && set({ page, round }), (error) => !gone && set({ error })); return () => { gone = true; }; }, [round]);
  const { page, error } = s; if (page && !page.deleted) return <Open key={s.round} page={page} onAgain={again} />;
  return <><header className="top"><Burger /><IconButton icon="back" label="All pages" href="/pages" /></header>{error ? <Empty role="alert" icon={error.status === 404 ? 'file' : 'away'} title={error.message}>{error.status === 404 ? <Btn type="button" href="/pages">All pages</Btn> : <Btn type="button" onClick={again}>Try again</Btn>}</Empty> : page ? <Empty icon="trash" title={`“${named(page)}” is deleted`}><Do main act={async () => { await post(`pages/${id}/back`); again(); }}>Bring back</Do></Empty> : <main className="sheet-page"><div className="paper"><Skeleton rows={4} title /></div></main>}</>;
}
export const Pages = ({ id }) => id ? <One key={id} id={id} /> : <List />;
