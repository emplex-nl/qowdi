import { ActionIcon, Button, Checkbox, DropdownMenu, Empty as Blank, Input, InputPassword, Modal, RadioGroup, Segmented, Select, Skeleton as Bones, Switch, TextArea } from '@lobehub/ui';
import { FileText, ListTodo, Users, CalendarDays, ChevronLeft, ChevronRight, ListFilter, Upload, Columns3, Sprout, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bell, Brain, Check as Tickmark, ChevronDown, Cloud, Code, Copy, Download, Ellipsis, ExternalLink, Eye, FileCode, Folder, FolderGit2, FolderOpen, GitBranch, GitPullRequest, Globe, History, Image, KeyRound, Laptop, LogOut, Mail, Menu, Mic, MicOff, Moon, PanelLeftClose, Paperclip, Pause, Pencil, Phone, Pin, PinOff, Play, Plus, RotateCw, Search, Settings2, Smartphone, Square, SquarePen, Server, MessageCircle, Sun, Telescope, Terminal, Trash2, Volume2, VolumeX, Workflow, X, CloudOff, UserRound, CreditCard, LockKeyhole, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { attempt, go, last, store, useMode, useStore } from './lib.js';
import { calls, useNews } from './news.jsx';
import './settings.css';

const ICONS = { away: CloudOff, person: UserRound, tasks: ListTodo, file: FileText, team: Users, expand: Maximize2, fit: Maximize2, zoomin: ZoomIn, zoomout: ZoomOut, server: Server, card: CreditCard, lock: LockKeyhole, automation: Workflow, check: Tickmark, open: ExternalLink, phone: Smartphone, play: Play, laptop: Laptop, down: ArrowDown, cloud: Cloud, copy: Copy, download: Download, more: Ellipsis, artifact: FileCode, folder: Folder, pr: GitPullRequest, edit: Pencil, pin: Pin, unpin: PinOff, search: Search, research: Telescope, terminal: Terminal, volume: Volume2, eye: Eye, pause: Pause, back: ArrowLeft, forward: ArrowRight, send: ArrowUp, bell: Bell, think: Brain, code: Code, tree: FolderOpen, git: GitBranch, screen: Globe, history: History, pictures: Image, garden: Sprout, board: Columns3, calendar: CalendarDays, left: ChevronLeft, right: ChevronRight, filter: ListFilter, upload: Upload, platform: KeyRound, out: LogOut, mail: Mail, menu: Menu, mic: Mic, muted: MicOff, quiet: VolumeX, less: ChevronDown, moon: Moon, fold: PanelLeftClose, clip: Paperclip, call: Phone, plus: Plus, reload: RotateCw, settings: Settings2, stop: Square, write: SquarePen, chat: MessageCircle, sun: Sun, trash: Trash2, close: X };
export const Icon = ({ name, size = 18 }) => { const I = ICONS[name]; return <I size={size} aria-hidden="true" />; };
export const IconButton = ({ icon, label, on, ...p }) => { const b = <ActionIcon icon={ICONS[icon]} title={label} aria-label={label} active={on} {...(on !== undefined && { 'aria-pressed': !!on })} {...(p.href ? { tabIndex: -1, 'aria-hidden': true } : p)} />; return p.href ? <a className={`iconlink ${p.className || ''}`} href={p.href} aria-label={label}>{b}</a> : b; };

// A menu behind three dots. Items: [icon, label, what to do, danger]; false leaves one out, '-' draws a line.
export const More = ({ label = 'More', items, children, placement = 'bottomRight', width }) => <DropdownMenu placement={placement} {...(width && { popupProps: { style: { width, maxWidth: 'none' } } })} items={() => (typeof items === 'function' ? items() : items).filter(Boolean).map((x, i) => x === '-' ? { type: 'divider', key: i } : { key: x[1], icon: ICONS[x[0]], label: x[1], danger: x[3], disabled: x[4], onClick: x[2] })}>{children || <ActionIcon icon={Ellipsis} aria-label={label} />}</DropdownMenu>;

export const Btn = ({ main, type = 'submit', children, ...p }) => <Button variant={main ? 'primary' : 'outline'} htmlType={type} className={main && p.href ? 'filled' : undefined} {...p}>{children}</Button>;
// A button that says it is busy without changing size
export function Do({ children, busy, act, done, main, ...p }) {
  const [on, set] = useState(false); const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return <Btn type="button" main={main} {...p} loading={on} disabled={on || p.disabled} aria-busy={on} onClick={async () => { set(true); await attempt(act, done); if (alive.current) set(false); }}>{on && busy ? busy : children}</Btn>;
}
export function Form({ onSend, children, className = 'stack', ...p }) {
  const [state, set] = useState({}); const id = useId();
  return <form className={className} {...p} aria-describedby={state.error ? id : undefined} onSubmit={async (e) => { e.preventDefault(); const f = e.currentTarget; set({ busy: true }); try { await onSend(Object.fromEntries(new FormData(f)), f); set({}); } catch (x) { set({ error: x.message }); } }}>
    {typeof children === 'function' ? children(state.busy) : children}{state.error && <p id={id} className="bad" role="alert">{state.error}</p>}
  </form>;
}
export const Text = (p) => p.type === 'password' ? <InputPassword {...p} /> : <Input {...p} />;
export const Area = ({ rows = 3, ...p }) => <TextArea autoSize={{ minRows: rows, maxRows: 16 }} {...p} />;
export const Field = ({ label, hint, children, group, ...p }) => { const T = group ? 'div' : 'label'; return <T className="field"><span>{label}</span>{hint && <small className="muted">{hint}</small>}{children || <Text {...p} />}</T>; };
export const Choose = ({ label, options, ...p }) => <Select aria-label={label} options={options.map(([value, label]) => ({ value, label }))} {...p} />;
export const Choices = ({ label, options, value, onChange }) => <RadioGroup className="choices" aria-label={label} value={value} onChange={onChange} options={options.map(([value, label, description]) => ({ value, label, description }))} />;
export const Tick = ({ title, text, checked, onChange }) => <label className="setrow"><span className="grow"><strong>{title}</strong>{text && <small className="muted">{text}</small>}</span><Switch checked={checked} onChange={(v) => onChange(v)} aria-label={typeof title === 'string' ? title : undefined} /></label>;
export const Check = Checkbox;

export const Sheet = ({ title, onClose, children, width = 560 }) => <Modal open centered title={title} footer={null} width={width} onCancel={onClose} destroyOnHidden><div className="stack sheet">{children}</div></Modal>;
export function Sure({ title, text, yes, onYes, onClose }) { return <Sheet title={title} onClose={onClose} width={440}><p>{text}</p><div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Do main danger act={async () => { await onYes(); onClose(); }}>{yes}</Do></div></Sheet>; }
export const Trouble = ({ error, retry }) => <div role="alert" className="stack"><p>{error.message}</p>{retry && <div><Btn type="button" onClick={retry}>Try again</Btn></div>}</div>;
// Rows as they will come, so nothing jumps when they are there
export const Skeleton = ({ rows = 3, title, end }) => <div className="bones" role="status" aria-label="Loading">{title && <i className="bone-title" />}<ul className="list" aria-hidden="true">{Array.from({ length: rows }, (_, i) => <li key={i} className="row"><span className="grow"><i style={{ width: `${[38, 26, 44, 31][i % 4]}%` }} /><i className="low" style={{ width: `${[56, 62, 48, 70][i % 4]}%` }} /></span>{end && <i className="bone-end" />}</li>)}</ul></div>;
// A whole page with nothing on it yet, or one that did not load: an icon, one sentence and one thing to do, in the middle of the free space
export const Empty = ({ icon, title, text, role, children }) => <div className="empty-page" role={role}>{icon && <span className="empty-icon"><Icon name={icon} size={24} /></span>}<p className="empty-title">{title}</p>{text && <p className="muted">{text}</p>}{children && <div className="empty-act">{children}</div>}</div>;
// With `rows` it waits with that many rows, and with `page` an error gets the middle of the page.
export const Loaded = ({ of, children, rows, page, title, end }) => of.data !== undefined ? children(of.data) : of.error ? page ? <Empty role="alert" icon="away" title={of.error.message}>{of.reload && <Btn type="button" onClick={of.reload}>Try again</Btn>}</Empty> : <Trouble error={of.error} retry={of.reload} /> : rows ? <Skeleton rows={rows} title={title} end={end} /> : <div role="status" aria-label="Loading"><Bones active paragraph={{ rows: 3 }} title={false} /></div>;
// Two lists that belong on one page arrive together
export const both = (...l) => { const bad = l.find((x) => x.error && x.data === undefined); return { data: l.every((x) => x.data !== undefined) ? l.map((x) => x.data) : undefined, error: bad?.error, reload: () => Promise.all(l.map((x) => x.reload())) }; };
// One part of a page: a heading, what belongs at its end, and the rows
export const Part = ({ title, text, action, children }) => <section>{(title || action) && <div className="part-head"><div className="grow">{title && <h2>{title}</h2>}{text && <p className="muted small">{text}</p>}</div>{action}</div>}{children}</section>;
// A row with a name, a few words and what you can do with it. With onClick the whole row is the button, and what it opens is a dialog.
export const Row = ({ start, name, text, end, onClick, children, ...p }) => { const x = <>{start}<span className="tx"><span className="t">{name}</span>{text && <span className="d">{text}</span>}</span></>; return onClick ? <li className="tap"><button type="button" className="item" aria-haspopup="dialog" onClick={onClick} {...p}>{x}{end && <span className="muted small end">{end}</span>}<Icon name="right" size={16} /></button></li> : <li className="row">{x}{children}</li>; };
export const Nothing = ({ children }) => <Blank description={children} />;
// A quiet word in the middle of a panel: nothing here, or its computer is away
export const Calm = ({ icon, title, role, children }) => <div className="calm" role={role}>{icon && <Icon name={icon} size={28} />}<p>{title}</p>{children}</div>;
export const Sub = ({ base, items, at, label }) => <nav className="subnav" aria-label={label}>{items.map(([k, name]) => <a key={k} href={`${base}/${k}`} ref={at === k ? (e) => { const n = e?.parentElement; if (n) n.scrollLeft = e.offsetLeft - (n.clientWidth - e.offsetWidth) / 2; } : undefined} aria-current={at === k ? 'page' : undefined}>{name}</a>)}</nav>;
export function Burger() { const folded = useStore((s) => s.folded); const needs = useStore((s) => s.me?.needs); const news = calls(useNews()); return <span className={folded ? 'burger always' : 'burger'}>{!!(needs || news) && <span className="dot" role="img" aria-label={needs ? 'Something needs you' : 'There is news'} />}<IconButton icon="menu" label="Open the menu" onClick={() => matchMedia('(max-width: 820px)').matches ? store.set({ menu: true }) : store.set({ folded: false })} /></span>; }
// Chat or Code, always in the same place. Each side opens where you left it.
export const Modes = ({ className = '' }) => { const mode = useMode(); const news = useNews(); const tab = (value, label) => ({ value, label: value !== mode && calls(news.filter((x) => (x.kind === 'code') === (value === 'code'))) ? <span className="tab">{label}<span className="dot" role="img" aria-label="News" /></span> : label }); return <div className={`modes ${className}`}><Segmented block aria-label="Mode" value={mode} onChange={(m) => go(last[m])} options={[tab('chat', 'Chat'), tab('code', 'Code')]} /></div>; };
export const Page = ({ title, back, actions, wide, full, bare, children, sub }) => <><header className="top"><Burger />{back && <IconButton icon="back" label="Back" href={back} />}{title ? <h1 className="grow cut">{title}</h1> : <span className="grow" />}{actions}</header>{sub}{bare ? children : <main className={`page ${full ? 'full' : wide ? 'wide' : ''}`}><div className="col">{children}</div></main>}</>;

// The sidebar on a phone. It lives inside the app, not on top of the page: iOS blurs and cuts off what floats over an installed web app.
export function Slide({ title, children }) {
  const open = useStore((s) => s.menu); const box = useRef(null); const veil = useRef(null); const drag = useRef(null); const all = useRef(null); const back = useRef(null); const [was, setWas] = useState(false); const close = () => store.set({ menu: false });
  useEffect(() => { if (open) setWas(true); }, [open]);
  useEffect(() => {
    if (!open) return; back.current = document.activeElement; if (back.current?.matches?.('input, textarea')) back.current.blur(); box.current?.focus({ preventScroll: true });
    const key = (e) => { if (e.key === 'Escape') close(); }; addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); if (box.current?.contains(document.activeElement)) back.current?.isConnected && !back.current.matches('input, textarea') ? back.current.focus({ preventScroll: true }) : document.activeElement.blur(); };
  }, [open]);
  const place = (x) => { const moves = x !== null; box.current.style.transition = veil.current.style.transition = moves ? 'none' : ''; box.current.style.transform = moves ? `translate3d(${x}px, 0, 0)` : ''; veil.current.style.opacity = moves ? String(1 + x / box.current.offsetWidth) : ''; };
  // Pushing it to the left closes it, and it follows your finger.
  const touch = { onTouchStart: (e) => { const t = e.touches[0]; drag.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: e.timeStamp, go: 0 } : null; },
    onTouchMove: (e) => { const d = drag.current; if (!d) return; const x = e.touches[0].clientX - d.x; const y = e.touches[0].clientY - d.y; if (!d.on) { if (Math.abs(y) > 10 && Math.abs(y) > Math.abs(x)) { drag.current = null; return; } if (x > -10) return; d.on = true; } d.go = Math.min(0, x + 10); place(d.go); },
    onTouchEnd: (e) => { const d = drag.current; drag.current = null; if (!d?.on) return; place(null); if (d.go < -90 || (d.go < -25 && e.timeStamp - d.at < 250)) close(); }, onTouchCancel: () => { if (drag.current?.on) place(null); drag.current = null; } };
  // A swipe from the left opens it, and it follows your finger. In a browser the edges would go back or forward a page, so a touch there is ours, and a tap or a scroll that starts there is passed on.
  useEffect(() => {
    let d = null; const phone = matchMedia('(max-width: 820px)'); const sideways = (e) => { for (; e && e !== document.body; e = e.parentElement) if (e.scrollLeft > 0 || e.matches('input[type=range], [role=slider]')) return true; return false; };
    const tall = (e) => { for (; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return null; };
    const start = (e) => {
      d = null; if (!phone.matches || e.touches.length !== 1) return; const t = e.touches[0]; const el = e.target; const edge = e.cancelable && (t.clientX < 20 || t.clientX > innerWidth - 20); if (edge) e.preventDefault();
      const mine = t.clientX < innerWidth / 2 && !store.get().menu && !el.closest('[role=dialog], .call') && !sideways(el) && !String(getSelection()); if (edge || mine) d = { el, edge, mine, x: t.clientX, y: t.clientY, last: t.clientY, at: e.timeStamp, go: 0 };
    };
    const move = (e) => {
      if (!d) return; if (!d.on && document.querySelector('.board.moving')) { d = null; return; } if (e.touches.length !== 1) { if (d.on) end(e); d = null; return; } const t = e.touches[0]; const x = t.clientX - d.x; const y = t.clientY - d.y;
      if (!d.way) { if (Math.hypot(x, y) < 10) return; d.way = d.mine && x > Math.abs(y) * 1.2 ? 'open' : Math.abs(y) > Math.abs(x) ? 'scroll' : 'none'; if (d.way === 'open') { d.on = true; setWas(true); all.current.classList.add('drag'); document.activeElement?.matches('input, textarea') && document.activeElement.blur(); } else if (!d.edge) { d = null; return; } else if (d.way === 'scroll') d.box = tall(d.el); }
      if (d.on) { if (e.cancelable) e.preventDefault(); d.go = Math.max(0, x - 10); place(Math.min(0, d.go - box.current.offsetWidth)); } else if (d.box) d.box.scrollTop -= t.clientY - d.last; d.last = t.clientY;
    };
    const end = (e) => {
      const g = d; d = null; if (!g) return; if (g.on) { if (e.type === 'touchend' && (g.go > 90 || (g.go > 25 && e.timeStamp - g.at < 250))) store.set({ menu: true }); all.current.classList.remove('drag'); return place(null); }
      if (!g.edge || g.way || e.type !== 'touchend' || e.timeStamp - g.at > 600) return; const o = { bubbles: true, cancelable: true, clientX: g.x, clientY: g.y }; g.el.dispatchEvent(new MouseEvent('mousedown', o)); g.el.closest('input, textarea, button, a, [tabindex]')?.focus({ preventScroll: true }); g.el.dispatchEvent(new MouseEvent('mouseup', o)); g.el.dispatchEvent(new MouseEvent('click', { ...o, detail: 1 }));
    };
    const on = [['touchstart', start], ['touchmove', move], ['touchend', end], ['touchcancel', end]]; for (const [n, f] of on) document.addEventListener(n, f, { passive: false }); return () => { for (const [n, f] of on) document.removeEventListener(n, f); };
  }, []);
  return <div ref={all} className={`slide ${open ? 'open' : ''}`} inert={!open} {...touch}><div ref={veil} className="veil" onClick={close} /><div ref={box} className="drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><header><strong className="grow">{title}</strong><IconButton icon="close" label="Close" onClick={close} /></header>{(open || was) && children}</div></div>;
}
