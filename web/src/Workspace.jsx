import { Highlighter, Input, Tree } from '@lobehub/ui';
import { File, FileCode, FileCog, FileImage, FileText } from 'lucide-react';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { attempt, del, go, post, tell, useHear, useLoad, useStore } from './lib.js';
import { Btn, Choices, Do, Field, Form, Icon, IconButton, Loaded, Nothing, Sheet, Text } from './ui.jsx';
import { Patch, langOf } from './Messages.jsx';

// What happens in a code session, next to the conversation: its files, the app itself, its Git and a terminal
const Terminal = lazy(() => import('./Terminal.jsx'));
export const Workspace = ({ thread, tab, busy }) => tab === 'terminal' ? <Suspense fallback={<div className="apptools" />}><Terminal thread={thread} /></Suspense> : tab === 'app' ? <Running thread={thread} busy={busy} /> : tab === 'files' ? <Files key={String(thread.online)} thread={thread} /> : <Changes key={String(thread.online)} thread={thread} busy={busy} />;

const changedIn = (text = '') => { const m = new Map(); for (const p of text.split(/^(?=diff --git )/m)) { if (p.startsWith('diff --git ')) m.set(/^\+\+\+ b\/(.+)$/m.exec(p)?.[1] || /^--- a\/(.+)$/m.exec(p)?.[1] || p.split('\n')[0].split(' b/').at(-1), /^new file/m.test(p) ? 'New' : 'Changed'); else for (const l of p.split('\n')) if (l.startsWith('?? ')) m.set(l.slice(3), 'New'); } return m; };

function Changes({ thread: t, busy }) {
  const diff = useLoad(`code/${t.id}/diff`, ['threads']); const ok = useStore((s) => s.me.status.github); const [sheet, setSheet] = useState(false); const text = diff.data?.text || ''; const n = changedIn(text).size;
  // A project of its own goes straight to its repository. Work on an existing repository goes there as a pull request.
  const own = !t.repo || t.branch === t.base; const send = async (f) => { const r = await post(`code/${t.id}/${own ? 'push' : 'pr'}`, f); setSheet(false); diff.reload(); return r; }; const begin = () => ok ? setSheet(true) : go('/settings/github');
  const fresh = !t.repo || (!own && !t.pr);
  return <><div className="apptools"><span className="grow muted small cut">{t.repo ? <a href={`https://github.com/${t.repo}`} target="_blank" rel="noreferrer">{t.repo}</a> : n ? `${n} ${n === 1 ? 'file' : 'files'} changed` : ''}</span>
      {t.place === 'cloud' && <>{t.pr && <Btn type="button" size="small" variant="text" href={t.pr} target="_blank" rel="noreferrer">View PR</Btn>}
        {fresh ? <Btn type="button" size="small" main disabled={busy || !n} onClick={begin}>{own ? 'Push to GitHub' : 'Create PR'}</Btn> : <Do size="small" busy={own ? 'Pushing…' : 'Updating…'} disabled={busy || !n} done={own ? 'Pushed' : 'Pull request updated'} act={() => send({})}>{own ? 'Push' : 'Update PR'}</Do>}</>}</div>
    <div className="fill"><Loaded of={diff}>{(d) => !d.git ? <Nothing>No Git in this folder</Nothing> : !d.text.trim() ? <Nothing>{t.repo && own ? 'Everything is on GitHub' : 'No changes yet'}</Nothing> : <Patch text={d.text} />}</Loaded></div>
    {sheet && (own ? <Sheet title="Push to GitHub" width={440} onClose={() => setSheet(false)}><Form onSend={async (f) => { const r = await send({ name: f.name.trim(), open: f.who === 'open' }); tell(`Pushed to ${r.repo}`); }}>{(w) => <><Field label="Repository name" name="name" required maxLength={100} pattern="[A-Za-z0-9._\-]+" title="Letters, numbers, dots and dashes" defaultValue={slug(t.title)} autoFocus autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /><Who /><div className="ends"><Btn main loading={w}>Push</Btn></div></>}</Form></Sheet>
      : <Sheet title="Create pull request" width={440} onClose={() => setSheet(false)}><Form onSend={async (f) => { const r = await send(f); if (r.pr) window.open(r.pr, '_blank', 'noopener'); }}>{(w) => <><p className="muted small mono">{t.branch} → {t.base}</p><Field label="Title" name="title" defaultValue={t.title} maxLength={120} /><div className="ends"><Btn main loading={w}>Create</Btn></div></>}</Form></Sheet>)}</>;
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
  return <Loaded of={files}>{() => !all.length ? <div className="fill offapp"><Nothing>No files yet</Nothing></div> : <div className={`files ${open ? 'open' : ''}`}>
    <div className="filetree"><div className="apptools"><Input className="grow" size="small" type="search" aria-label="Find a file" placeholder="Find a file" prefix={<Icon name="search" size={14} />} value={q} onChange={(e) => setQ(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />{place === 'cloud' && <IconButton icon="download" label="Download project" href={`/api/code/${id}/zip`} download />}</div>
      <div className="fill">{tree.length ? <Tree blockNode size="small" indent={14} treeData={tree} expandedKeys={shown} onExpand={(k) => setDirs(k)} selectedKeys={open ? [open] : []} onSelect={(_, { node }) => node.children ? turn(node.key) : setOpen(node.key)}
        titleRender={(n) => { const c = n.children ? touched(n.key) && !shown.includes(n.key) && 'Changed inside' : changed.get(n.key); return <span className={`leaf ${c ? 'touched' : ''}`}>{n.children ? <Icon name={shown.includes(n.key) ? 'tree' : 'folder'} size={16} /> : <FileIcon path={n.key} />}<span className="cut">{n.name}</span>{c && <span className="spot" role="img" aria-label={c} title={c} />}</span>; }} /> : <Nothing>No file with that name</Nothing>}</div></div>
    {open && <section className="fileview" aria-label={open}><div className="apptools"><span className="back"><IconButton icon="back" label="All files" onClick={() => setOpen('')} /></span><span className="grow cut small crumbs"><span className="muted">{open.split('/').slice(0, -1).map((x) => `${x} / `).join('')}</span>{open.split('/').at(-1)}</span>{one.data?.text !== undefined && <IconButton icon="copy" label="Copy file" onClick={() => attempt(() => navigator.clipboard.writeText(one.data.text), 'Copied')} />}<span className="wideonly"><IconButton icon="close" label="Close file" onClick={() => setOpen('')} /></span></div>
      <div className="fill"><Loaded of={one}>{(f) => <Highlighter language={langOf(open)} variant="borderless" showLanguage={false} copyable={false}>{f.text || ' '}</Highlighter>}</Loaded></div></section>}</div>}</Loaded>;
}

// The app this session makes. It runs on the computer with Qowdi, and shows here on a port of its own.
function Running({ thread: { id, place }, busy }) {
  const app = useLoad(`code/${id}/app`, ['app', 'faults', 'threads']); const a = app.data; const [round, setRound] = useState(0); const [slim, setSlim] = useState(false); const [log, setLog] = useState(false); const [other, setOther] = useState(false); const tried = useRef(false); const was = useRef(busy);
  // The page inside says where it is. You can also type where to go.
  const [path, setPath] = useState('/'); const [goal, setGoal] = useState('/'); const frame = useRef(); const host = a?.url ? new URL(a.url).host : '';
  useEffect(() => { const f = (e) => { if (e.source === frame.current?.contentWindow && e.data?.qowdi === 'page' && typeof e.data.path === 'string') setPath(e.data.path); }; addEventListener('message', f); return () => removeEventListener('message', f); }, []);
  const visit = (to) => { setGoal(to); setPath(to); setRound((n) => n + 1); }; const typed = (v) => visit(`/${v.trim().replace(/^https?:\/\//i, '').replace(new RegExp(`^(${host.replaceAll('.', '\\.')}|localhost(:\\d+)?)(?=/|$)`, 'i'), '').replace(/^\/+/, '')}`);
  useHear('changed', (e) => { if (e.what === 'app' && e.threadId === id) setLog(false); });
  const start = async (command) => { await post(`code/${id}/app`, command ? { command } : {}); setOther(false); await app.reload(); };
  // Opening the preview is enough to see the app. Only a command on your own files waits for a tap.
  useEffect(() => { if (tried.current || busy || a?.state !== 'none' || !(a.page || (a.command && place === 'cloud'))) return; tried.current = true; attempt(() => start()); }, [a, busy]);
  // Development servers refresh by themselves. Everything else shows the newest version when the agent is done.
  useEffect(() => { if (was.current && !busy && a && !/\b(dev|vite|next)\b/.test(a.command)) visit(path); was.current = busy; }, [busy]);
  // While it starts, its output is the progress
  useEffect(() => { if (a?.state !== 'starting' && !log) return; const t = setInterval(app.reload, 1500); return () => clearInterval(t); }, [a?.state, log]);
  const fix = (what, text) => post(`threads/${id}/messages`, { content: `${what}\n\n\`\`\`\n${text.replaceAll('```', "'''").trim()}\n\`\`\`` }); const wrong = a?.state === 'running' ? a.faults || [] : [];
  if (!a) return <div className="fill"><Loaded of={app}>{() => null}</Loaded></div>;
  const at = (p) => p === '/' ? a.url : `${a.url}?to=${encodeURIComponent(p)}`; const on = a.state === 'running'; const output = () => <pre className="applog" ref={(e) => { if (e) e.scrollTop = e.scrollHeight; }}>{a.log.trim() || 'No output yet'}</pre>;
  return <><div className="apptools">{on && a.url && !log ? <form className="grow" key={path} onSubmit={(e) => { e.preventDefault(); typed(new FormData(e.currentTarget).get('url')); }}><Text name="url" size="small" aria-label="Address" defaultValue={`${host}${path === '/' ? '' : path}`} onFocus={(e) => e.target.select()} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" /></form> : <span className="grow muted small cut">{on ? a.command : a.state === 'starting' ? <span className="shine" role="status">Starting…</span> : ''}</span>}
      {on && a.url && <><IconButton icon="reload" label="Reload" onClick={() => visit(path)} /><span className="desk"><IconButton icon="phone" label="Phone width" on={slim} onClick={() => setSlim(!slim)} /></span><IconButton icon="open" label="Open in a new tab" onClick={() => window.open(at(path), '_blank', 'noopener')} /></>}
      {on && !a.page && <IconButton icon="terminal" label="Output" on={log} onClick={() => setLog(!log)} />}{(on || a.state === 'starting') && <IconButton icon="stop" label="Stop the app" onClick={() => attempt(async () => { tried.current = true; await del(`code/${id}/app`); await app.reload(); })} />}</div>
    {on && !busy && !!wrong.length && <div className="fault" role="status"><span className="grow lines">{wrong.length > 1 ? `${wrong.length} errors. ` : ''}{wrong[0].text.split('\n')[0]}</span><Do act={() => fix('The app shows this error. Fix it.', wrong.map((f) => `${f.path ? `${f.path}: ` : ''}${f.text}`).join('\n'))}>Fix</Do></div>}
    {on && log ? output() : on && a.url ? <div className={`stagebox ${slim ? 'slim' : ''}`}><iframe ref={frame} key={`${a.url}${round}`} title="App preview" src={at(goal)} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock" allow="fullscreen; clipboard-write" /></div>
      : a.state === 'starting' ? output() : <div className="fill offapp">
        {a.why && <p role={on ? undefined : 'alert'}>{a.why}</p>}{a.state === 'stopped' && a.why && a.log.trim() && output()}
        {!on && (!a.command && !a.page && !other ? <>{busy ? <p className="muted">Your app shows here when it runs</p> : <><Nothing>Nothing to run yet</Nothing><Btn type="button" size="small" variant="text" onClick={() => setOther(true)}>Enter a command</Btn></>}</>
          : other ? <Form className="stack" onSend={(f) => start(f.command.trim())}>{(w) => <><Text name="command" aria-label="Start command" defaultValue={a.command} placeholder="npm run dev" required autoFocus autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /><div><Btn main loading={w}>Start</Btn></div></>}</Form>
            : <><Do main busy="Starting…" act={() => start()}>{a.state === 'stopped' ? 'Start again' : 'Start'}</Do>{a.state === 'stopped' && a.why && !busy && <Do act={() => fix('The app does not start. Fix it.', `${a.why}\n${a.log.trim().slice(-1500)}`)}>Fix</Do>}{!a.page && <button type="button" className="linkish mono" onClick={() => setOther(true)}>{a.command}</button>}</>)}</div>}</>;
}
