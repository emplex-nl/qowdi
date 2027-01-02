import { Highlighter, Input, Tree } from '@lobehub/ui';
import { File, FileCode, FileCog, FileImage, FileText } from 'lucide-react';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { ago, attempt, complain, del, go, post, tell, useHear, useLoad, useStore, wide } from './lib.js';
import { Btn, Calm, Choices, Do, Field, Form, Icon, IconButton, Loaded, Nothing, Sheet, Text } from './ui.jsx';
import { isHere, look, picture, servePages, useDevice } from './device.js';
import { handheld } from './Apps.jsx';
import { Bar, Browser } from './Browser.jsx';
import { Patch, langOf } from './Messages.jsx';

// What happens in a code session, next to the conversation: its files, the app itself, its Git and a terminal
const Terminal = lazy(() => import('./Terminal.jsx'));
export const Workspace = ({ thread, tab, busy, agent, away, onClose }) => tab === 'terminal' ? <Suspense fallback={<div className="apptools" />}><Terminal thread={thread} /></Suspense> : tab === 'app' ? <Browser agent={agent} spot={thread.id} onClose={onClose} app={(close) => away ? <><Bar onClose={close} />{away}</> : <Running thread={thread} busy={busy} onClose={close} />} /> : tab === 'files' ? <Files key={String(thread.online)} thread={thread} /> : <Changes key={String(thread.online)} thread={thread} busy={busy} />;

const changedIn = (text = '') => { const m = new Map(); for (const p of text.split(/^(?=diff --git )/m)) { if (p.startsWith('diff --git ')) m.set(/^\+\+\+ b\/(.+)$/m.exec(p)?.[1] || /^--- a\/(.+)$/m.exec(p)?.[1] || p.split('\n')[0].split(' b/').at(-1), /^new file/m.test(p) ? 'New' : 'Changed'); else for (const l of p.split('\n')) if (l.startsWith('?? ')) m.set(l.slice(3), 'New'); } return m; };

function Changes({ thread: t, busy }) {
  const diff = useLoad(`code/${t.id}/diff`, ['threads']); const ok = useStore((s) => s.me.status.github); const [sheet, setSheet] = useState(false); const text = diff.data?.text || ''; const n = useMemo(() => changedIn(text).size, [text]); const shown = useMemo(() => <Patch text={text} />, [text]); const [commit, setCommit] = useState(null); const log = diff.data?.commits || [];
  // Your own editor and terminal change files too, and nobody tells us when.
  useEffect(() => { if (t.place === 'cloud' || t.online === false) return; const look = () => { if (!document.hidden) diff.reload(); }; const timer = setInterval(look, 6000); addEventListener('focus', look); return () => { clearInterval(timer); removeEventListener('focus', look); }; }, [t.id]);
  // A project of its own goes straight to its repository. Work on an existing repository goes there as a pull request.
  const own = !t.repo || t.branch === t.base; const send = async (f) => { const r = await post(`code/${t.id}/${own ? 'push' : 'pr'}`, f); setSheet(false); diff.reload(); return r; }; const begin = () => ok ? setSheet(true) : go('/settings/github');
  const fresh = !t.repo || (!own && !t.pr);
  if (commit) return <Commit id={t.id} commit={commit} onBack={() => setCommit(null)} />;
  return <><div className="apptools"><span className="grow muted small cut">{diff.data?.branch ? [diff.data.branch, n && `${n}${diff.data.more ? '+' : ''} ${n === 1 ? 'file' : 'files'} changed`].filter(Boolean).join(' · ') : t.repo ? <a href={`https://github.com/${t.repo}`} target="_blank" rel="noreferrer">{t.repo}</a> : n ? `${n} ${n === 1 ? 'file' : 'files'} changed` : ''}</span>
      {t.place === 'cloud' && <>{t.pr && <Btn type="button" size="small" variant="text" href={t.pr} target="_blank" rel="noreferrer">View PR</Btn>}
        {fresh ? <Btn type="button" size="small" main disabled={busy || !n} onClick={begin}>{own ? 'Push to GitHub' : 'Create PR'}</Btn> : <Do size="small" busy={own ? 'Pushing…' : 'Updating…'} disabled={busy || !n} done={own ? 'Pushed' : 'Pull request updated'} act={() => send({})}>{own ? 'Push' : 'Update PR'}</Do>}</>}</div>
    <div className="fill"><Loaded of={diff}>{(d) => !d.git ? <Calm icon="git" title="No Git in this folder" /> : log.length ? <>{text.trim() ? shown : <p className="muted small">{d.more ? 'The changes are too large to show' : 'No changes since the last commit'}</p>}<h3 className="commits">Commits</h3><ul className="plain">{log.map((c) => <li key={c.id}><button type="button" className="item" onClick={() => setCommit(c)}><span className="cut grow">{c.title}</span><span className="muted small">{ago(c.at)}</span></button></li>)}</ul></> : !d.text.trim() ? <Calm icon="git" title={t.repo && own ? 'Everything is on GitHub' : 'No changes yet'} /> : shown}</Loaded></div>
    {sheet && (own ? <Sheet title="Push to GitHub" width={440} onClose={() => setSheet(false)}><Form onSend={async (f) => { const r = await send({ name: f.name.trim(), open: f.who === 'open' }); tell(`Pushed to ${r.repo}`); }}>{(w) => <><Field label="Repository name" name="name" required maxLength={100} pattern="[A-Za-z0-9._\-]+" title="Letters, numbers, dots and dashes" defaultValue={slug(t.title)} autoFocus autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /><Who /><div className="ends"><Btn main loading={w}>Push</Btn></div></>}</Form></Sheet>
      : <Sheet title="Create pull request" width={440} onClose={() => setSheet(false)}><Form onSend={async (f) => { const r = await send(f); if (r.pr) window.open(r.pr, '_blank', 'noopener'); }}>{(w) => <><p className="muted small mono">{t.branch} → {t.base}</p><Field label="Title" name="title" defaultValue={t.title} maxLength={120} /><div className="ends"><Btn main loading={w}>Create</Btn></div></>}</Form></Sheet>)}</>;
}
function Commit({ id, commit: c, onBack }) {
  const one = useLoad(`code/${id}/commit?id=${c.id}`);
  return <><div className="apptools"><IconButton icon="back" label="All changes" onClick={onBack} /><span className="grow cut small">{c.title}</span><span className="muted small">{ago(c.at)}</span></div>
    <div className="fill"><Loaded of={one}>{(d) => <>{d.text.trim() && <Patch text={d.text} />}{d.more ? <Nothing>The rest is too large to show</Nothing> : !d.text.trim() && <Calm icon="git" title="No files changed" />}</>}</Loaded></div></>;
}
const slug = (s = '') => s.normalize('NFKD').replace(/[^\w\s.-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 100);
function Who() { const [who, setWho] = useState('own'); return <><Choices label="Who can see it" value={who} onChange={setWho} options={[['own', 'Private', 'Only you'], ['open', 'Public', 'Everyone']]} /><input type="hidden" name="who" value={who} /></>; }

const KINDS = [[/\.(png|jpe?g|gif|webp|avif|ico|svg)$/i, FileImage], [/(^|\.)(json|ya?ml|toml|env\w*|lock|config|ini)$/i, FileCog], [/\.(md|mdx|txt|pdf|docx?)$/i, FileText], [/\.(jsx?|tsx?|mjs|cjs|py|rb|go|rs|swift|java|kt|c|h|cpp|cs|php|sh|css|scss|html?|vue|svelte|sql)$/i, FileCode]];
const FileIcon = ({ path }) => { const I = KINDS.find(([r]) => r.test(path))?.[1] || File; return <I size={16} aria-hidden="true" />; };
// A flat list of paths as folders in folders. A folder that holds only one folder shares its row.
function treeOf(paths) {
  const root = { dirs: new Map(), files: [] };
  for (const p of paths) { const parts = p.split('/'); let at = root; for (const d of parts.slice(0, -1)) { if (!at.dirs.has(d)) at.dirs.set(d, { dirs: new Map(), files: [] }); at = at.dirs.get(d); } at.files.push([parts.at(-1), p]); }
  const by = (a, b) => a[0].localeCompare(b[0], 'en', { numeric: true, sensitivity: 'base' });
  const rows = (n, under) => [...[...n.dirs].sort(by).map(([name, d]) => { let path = under + name; while (d.dirs.size === 1 && !d.files.length) { const [k, v] = [...d.dirs][0]; name += `/${k}`; path += `/${k}`; d = v; } return { key: `${path}/`, name, children: rows(d, `${path}/`) }; }), ...n.files.sort(by).map(([name, key]) => ({ key, name, isLeaf: true }))];
  return rows(root, '');
}
const foldersIn = (l) => l.flatMap((n) => n.children ? [n.key, ...foldersIn(n.children)] : []);
const seen = new Map();   // what was open, per session

function Files({ thread: { id, place } }) {
  const was = seen.get(id) || {}; const [open, setOpen] = useState(was.open || ''); const [dirs, setDirs] = useState(was.dirs); const [q, setQ] = useState('');
  const files = useLoad(`code/${id}/files`, ['threads']); const diff = useLoad(`code/${id}/diff`, ['threads']); const one = useLoad(open ? `code/${id}/file?path=${encodeURIComponent(open)}` : null, ['threads']);
  useEffect(() => { seen.set(id, { open, dirs }); }, [id, open, dirs]);
  const all = useMemo(() => (files.data || []).map((f) => typeof f === 'string' ? f : f.path), [files.data]); const found = q ? all.filter((p) => p.toLowerCase().includes(q.toLowerCase())) : all; const tree = useMemo(() => treeOf(found), [found.join('\n')]);
  const changed = useMemo(() => changedIn(diff.data?.text), [diff.data]); const touched = (k) => [...changed.keys()].some((p) => p.startsWith(k));
  // A small project opens in full; in a large one you start at the top
  const shown = q ? foldersIn(tree) : dirs || (all.length <= 60 ? foldersIn(tree) : tree.filter((n) => n.children && tree.length === 1).map((n) => n.key));
  const turn = (k) => setDirs(shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k]);
  return <Loaded of={files}>{() => !all.length ? <Calm icon="folder" title="No files yet" /> : <div className={`files ${open ? 'open' : ''}`}>
    <div className="filetree"><div className="apptools"><Input className="grow" size="small" type="search" aria-label="Find a file" placeholder="Find a file" prefix={<Icon name="search" size={14} />} value={q} onChange={(e) => setQ(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />{place === 'cloud' && <IconButton icon="download" label="Download project" href={`/api/code/${id}/zip`} download />}</div>
      <div className="fill">{tree.length ? <Tree blockNode size="small" indent={14} treeData={tree} expandedKeys={shown} onExpand={(k) => setDirs(k)} selectedKeys={open ? [open] : []} onSelect={(_, { node }) => node.children ? turn(node.key) : setOpen(node.key)}
        titleRender={(n) => { const c = n.children ? touched(n.key) && !shown.includes(n.key) && 'Changed inside' : changed.get(n.key); return <span className={`leaf ${c ? 'touched' : ''}`}>{n.children ? <Icon name={shown.includes(n.key) ? 'tree' : 'folder'} size={16} /> : <FileIcon path={n.key} />}<span className="cut">{n.name}</span>{c && <span className="spot" role="img" aria-label={c} title={c} />}</span>; }} /> : <Calm icon="search" title="No file with that name" />}</div></div>
    {open && <section className="fileview" aria-label={open}><div className="apptools"><span className="back"><IconButton icon="back" label="All files" onClick={() => setOpen('')} /></span><FileIcon path={open} /><span className="grow cut small crumbs"><span className="muted">{open.split('/').slice(0, -1).map((x) => `${x} / `).join('')}</span>{open.split('/').at(-1)}</span>{one.data?.text !== undefined && <IconButton icon="copy" label="Copy file" onClick={() => attempt(() => navigator.clipboard.writeText(one.data.text), 'Copied')} />}<span className="wideonly"><IconButton icon="close" label="Close file" onClick={() => setOpen('')} /></span></div>
      <div className="fill"><Loaded of={one}>{(f) => <Highlighter className="numbered" language={langOf(open)} variant="borderless" showLanguage={false} copyable={false}>{f.text || ' '}</Highlighter>}</Loaded></div></section>}</div>}</Loaded>;
}

// The Mac app lays the page of your app over this place. Under a menu or a dialog it steps aside and leaves a picture of itself.
function Here({ port, path, round, onPath, onFault }) {
  const box = useRef(); const on = useRef({}); on.current = { onPath, onFault };
  useEffect(() => { const f = (e) => { const d = e.detail; if (d.path) on.current.onPath(d.path); else on.current.onFault(d.fresh ? { fresh: true } : { text: d.text, path: d.at }); }; addEventListener('qowdi:look', f); return () => removeEventListener('qowdi:look', f); }, []);
  useEffect(() => {
    let was = ''; let load = true; let away = false; let n = 0; let raf; const el = box.current;
    const covered = (r) => { for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) { const x = r.left + 6 + (r.width - 12) * i / 8; const y = r.top + 6 + (r.height - 12) * j / 6; if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y) !== el) return true; } return false; };
    const step = () => {
      raf = requestAnimationFrame(step); const r = el.getBoundingClientRect(); if (r.width < 20 || r.height < 20) { if (was) { was = ''; look({ hide: true }).catch(() => {}); } return; }
      if (n++ % 6 === 0) { const c = covered(r); if (c !== away) { away = c; was = ''; if (c) picture().then((p) => { if (!away) return; if (p) el.style.backgroundImage = `url(${p})`; return look({ hide: true }); }).catch(() => {}); } }
      if (away) return; const at = { port, page: innerHeight, x: r.left, y: r.top, w: r.width, h: r.height, radius: innerWidth > 820 && !el.closest('.slim') ? 15 : 0 }; const now = JSON.stringify(at); if (now === was && !load) return;
      was = now; look(load ? { ...at, load: true, path } : at).then(() => { if (!away) el.style.backgroundImage = ''; }).catch(() => {}); load = false;
    };
    step(); return () => cancelAnimationFrame(raf);
  }, [port, round]);
  useEffect(() => () => { look({ off: true }).catch(() => {}); }, []);
  return <div ref={box} className="here" role="group" aria-label="App preview" />;
}

// The Mac and iPhone apps from before previews had a name of their own do not show them.
const old = (url) => !!window.qowdiApp && Number(window.qowdiBuild || 0) <= 202701011641 && new URL(url).hostname !== location.hostname;
// The app this session makes. It runs on the computer with Qowdi, and shows here on a port of its own.
function Running({ thread, busy, onClose }) {
  const { id, place } = thread; const device = useDevice(); const mac = place === 'device' && !!device && isHere(device, thread); const [pages, setPages] = useState(0);
  const app = useLoad(`code/${id}/app`, ['app', 'faults', 'threads']); const a = app.data; const [round, setRound] = useState(0); const [slim, setSlim] = useState(false); const [log, setLog] = useState(false); const [other, setOther] = useState(false); const tried = useRef(false); const was = useRef(busy);
  // The page inside says where it is. You can also type where to go.
  const [path, setPath] = useState('/'); const [goal, setGoal] = useState('/'); const frame = useRef(); const port = a?.state === 'running' ? a.port || pages : 0; const here = mac && device.look; const host = port && (here || !a.url) ? `localhost:${port}` : a?.url ? new URL(a.url).host : '';
  useEffect(() => { setPages(0); if (here && a?.state === 'running' && a.root) servePages(thread.cwd, a.root).then(setPages, (e) => complain(e.message)); }, [here, a?.state, a?.root]);
  const heard = useRef(Promise.resolve()); const fault = (b) => { heard.current = heard.current.then(() => post(`code/${id}/faults`, b)).catch(() => {}); };
  useEffect(() => { const f = (e) => { if (e.source === frame.current?.contentWindow && e.data?.qowdi === 'page' && typeof e.data.path === 'string') been(e.data.path); }; addEventListener('message', f); return () => removeEventListener('message', f); }, []);
  // Where you have been in the app, for the two arrows
  const way = useRef({ list: ['/'], at: 0 }).current; const been = (to) => { if (way.list[way.at] !== to) { way.list.splice(++way.at, Infinity, to); } setPath(to); };
  const visit = (to) => { setGoal(to); been(to); setRound((n) => n + 1); }; const step = (d) => { way.at += d; visit(way.list[way.at]); }; const typed = (v) => visit(`/${v.trim().replace(/^https?:\/\//i, '').replace(new RegExp(`^(${host.replaceAll('.', '\\.')}|localhost(:\\d+)?)(?=/|$)`, 'i'), '').replace(/^\/+/, '')}`);
  useHear('changed', (e) => { if (e.what === 'app' && e.threadId === id) setLog(false); });
  const start = async (command) => { await post(`code/${id}/app`, command ? { command } : {}); setOther(false); await app.reload(); };
  // Opening the preview is enough to see the app. Only a command on your own files waits for a tap.
  useEffect(() => { if (tried.current || busy || a?.state !== 'none' || !(a.page || (a.command && place === 'cloud'))) return; tried.current = true; attempt(() => start()); }, [a, busy]);
  // Development servers refresh by themselves. Everything else shows the newest version when the agent is done.
  useEffect(() => { if (was.current && !busy && a && !/\b(dev|vite|next)\b/.test(a.command)) visit(path); was.current = busy; }, [busy]);
  // While it starts, its output is the progress
  useEffect(() => { if (a?.state !== 'starting' && !log) return; const t = setInterval(app.reload, 1500); return () => clearInterval(t); }, [a?.state, log]);
  const fix = (what, text) => post(`threads/${id}/messages`, { content: `${what}\n\n\`\`\`\n${text.replaceAll('```', "'''").trim()}\n\`\`\`` }); const wrong = a?.state === 'running' ? a.faults || [] : [];
  if (!a) return <><Bar onClose={onClose} /><div className="fill"><Loaded of={app}>{() => null}</Loaded></div></>;
  const local = (p) => `http://localhost:${port}${p}`; const native = !!(here && port); const at = (p) => native ? local(p) : p === '/' ? a.url : `${a.url}?to=${encodeURIComponent(p)}`; const on = a.state === 'running'; const output = () => <pre className="applog" ref={(e) => { if (e) e.scrollTop = e.scrollHeight; }}>{a.log.trim() || 'No output yet'}</pre>;
  const shows = on && (native || a.url); const stop = () => attempt(async () => { tried.current = true; await del(`code/${id}/app`); await app.reload(); });
  return <><Bar url={shows && !log ? `${host}${path === '/' ? '' : path}` : ''} onGo={shows && !log ? typed : undefined} back={shows && way.at > 0} forward={shows && way.at < way.list.length - 1} onBack={() => step(-1)} onForward={() => step(1)} onReload={shows ? () => visit(path) : undefined} out={shows ? at(path) : ''} onClose={onClose}
    more={[shows && wide() && ['phone', slim ? 'Full width' : 'Phone width', () => setSlim(!slim)], on && !a.page && ['terminal', log ? 'Show the app' : 'Output', () => setLog(!log)], (on || a.state === 'starting') && ['stop', 'Stop the app', stop]]}>{on ? a.command : a.state === 'starting' ? <span className="shine" role="status">Starting…</span> : ''}</Bar>
    {on && !busy && !!wrong.length && <div className="fault" role="status"><span className="grow lines">{wrong.length > 1 ? `${wrong.length} errors. ` : ''}{wrong[0].text.split('\n')[0]}</span><Do act={() => fix('The app shows this error. Fix it.', wrong.map((f) => `${f.path ? `${f.path}: ` : ''}${f.text}`).join('\n'))}>Fix</Do></div>}
    {on && log ? output() : native ? <div className={`stagebox ${slim ? 'slim' : ''}`}><Here port={port} path={goal} round={round} onPath={been} onFault={fault} /></div> : on && a.url && old(a.url) ? <div className="fill"><Calm icon="download" title="Update the app to see it here" /></div> : on && a.url ? <div className={`stagebox ${slim ? 'slim' : ''}`}><iframe ref={frame} key={`${a.url}${round}`} title="App preview" src={at(goal)} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock" allow="fullscreen; clipboard-write" /></div>
      : a.state === 'starting' ? output() : <div className="fill offapp">
        {on && a.near && !native && !mac && <Btn type="button" main href={a.near} target="_blank" rel="noreferrer">Open {new URL(a.near).host}</Btn>}{a.why && !(on && mac) && <p role={on ? undefined : 'alert'}>{a.why}</p>}{on && mac && !here && <p>Install the new Mac app to see it here</p>}{on && port > 0 && !native && !handheld && <Btn type="button" main href={local('/')} target="_blank" rel="noreferrer">Open localhost:{port}</Btn>}{a.state === 'stopped' && a.why && a.log.trim() && output()}
        {!on && (!a.command && !a.page && !other ? <><Calm icon="screen" title={busy ? 'Your app shows here when it runs' : 'Nothing to run yet'}>{!busy && <Btn type="button" size="small" onClick={() => setOther(true)}>Enter a command</Btn>}</Calm></>
          : other ? <Form className="stack" onSend={(f) => start(f.command.trim())}>{(w) => <><Text name="command" aria-label="Start command" defaultValue={a.command} placeholder="npm run dev" required autoFocus autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /><div><Btn main loading={w}>Start</Btn></div></>}</Form>
            : <><Do main busy="Starting…" act={() => start()}>{a.state === 'stopped' ? 'Start again' : 'Start'}</Do>{a.state === 'stopped' && a.why && !busy && <Do act={() => fix('The app does not start. Fix it.', `${a.why}\n${a.log.trim().slice(-1500)}`)}>Fix</Do>}{!a.page && <button type="button" className="linkish mono" onClick={() => setOther(true)}>{a.command}</button>}</>)}</div>}</>;
}
