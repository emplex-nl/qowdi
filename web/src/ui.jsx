import { ActionIcon, Button, Checkbox, DropdownMenu, Empty as Blank, Input, InputPassword, Modal, RadioGroup, Segmented, Select, Skeleton as Bones, Switch, TextArea } from '@lobehub/ui';
import { FileText, ListTodo, Users, CalendarDays, ChevronLeft, ChevronRight, ListFilter, Upload, Columns3, Sprout, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bell, Brain, Check as Tickmark, ChevronDown, Cloud, Code, Copy, Download, Ellipsis, ExternalLink, Eye, FileCode, Folder, FolderGit2, FolderOpen, GitBranch, GitPullRequest, Globe, History, Image, KeyRound, Laptop, LogOut, Mail, Menu, Mic, MicOff, Moon, PanelLeftClose, PanelLeftOpen, Paperclip, Pause, Pencil, Phone, Pin, PinOff, Play, Plus, RotateCw, Search, Settings2, Smartphone, Square, SquarePen, Server, MessageCircle, Sun, Telescope, Terminal, Trash2, Volume2, VolumeX, Workflow, X, CloudOff, UserRound, CreditCard, LockKeyhole, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { attempt, go, last, store, useMode, useStore } from './lib.js';
import { calls, useNews } from './news.jsx';
import './settings.css';

const ICONS = { away: CloudOff, person: UserRound, tasks: ListTodo, file: FileText, team: Users, expand: Maximize2, fit: Maximize2, zoomin: ZoomIn, zoomout: ZoomOut, server: Server, card: CreditCard, lock: LockKeyhole, automation: Workflow, check: Tickmark, open: ExternalLink, phone: Smartphone, play: Play, laptop: Laptop, down: ArrowDown, cloud: Cloud, copy: Copy, download: Download, more: Ellipsis, artifact: FileCode, folder: Folder, pr: GitPullRequest, edit: Pencil, pin: Pin, unpin: PinOff, search: Search, research: Telescope, terminal: Terminal, volume: Volume2, eye: Eye, pause: Pause, back: ArrowLeft, forward: ArrowRight, send: ArrowUp, bell: Bell, think: Brain, code: Code, tree: FolderOpen, git: GitBranch, screen: Globe, history: History, pictures: Image, garden: Sprout, board: Columns3, calendar: CalendarDays, left: ChevronLeft, right: ChevronRight, filter: ListFilter, upload: Upload, platform: KeyRound, out: LogOut, mail: Mail, menu: Menu, mic: Mic, muted: MicOff, quiet: VolumeX, less: ChevronDown, moon: Moon, fold: PanelLeftClose, unfold: PanelLeftOpen, clip: Paperclip, call: Phone, plus: Plus, reload: RotateCw, settings: Settings2, stop: Square, write: SquarePen, chat: MessageCircle, sun: Sun, trash: Trash2, close: X };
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
export function Burger() { const needs = useStore((s) => s.me?.needs); const news = calls(useNews()); return <span className="burger">{!!(needs || news) && <span className="dot" role="img" aria-label={needs ? 'Something needs you' : 'There is news'} />}<IconButton icon="menu" label="Open the menu" onClick={() => store.set({ menu: true })} /></span>; }
// Chat or Code, always in the same place. Each side opens where you left it.
export const Modes = ({ className = '' }) => { const mode = useMode(); const news = useNews(); const tab = (value, label) => ({ value, label: value !== mode && calls(news.filter((x) => (x.kind === 'code') === (value === 'code'))) ? <span className="tab">{label}<span className="dot" role="img" aria-label="News" /></span> : label }); return <div className={`modes ${className}`}><Segmented block aria-label="Mode" value={mode} onChange={(m) => go(last[m])} options={[tab('chat', 'Chat'), tab('code', 'Code')]} /></div>; };
export const Page = ({ title, back, actions, wide, full, bare, children, sub }) => <><header className="top"><Burger />{back && <IconButton icon="back" label="Back" href={back} />}{title ? <h1 className="grow cut">{title}</h1> : <span className="grow" />}{actions}</header>{sub}{bare ? children : <main className={`page ${full ? 'full' : wide ? 'wide' : ''}`}><div className="col">{children}</div></main>}</>;

// The sidebar on a phone. It lives inside the app, not on top of the page: iOS blurs and cuts off what floats over an installed web app.
// It moves like a sheet of iOS: page and sidebar follow the finger one to one, and a spring takes over with the speed the finger had.
const phone = matchMedia('(max-width: 820px)'); const SPRING = 17; // higher is quicker
function glider(all, box, veil) {
  let x = 0; let run = null; const view = () => all.parentElement?.querySelector(':scope > .view'); const width = () => box.offsetWidth; const shift = (v) => `translate3d(${v}px, 0, 0)`; const fade = (v, w) => String(.6 * v / w);
  const here = () => run ? run.at((performance.now() - run.start) / 1000) : x; const halt = () => { x = here(); if (run) for (const a of run.list) { a.onfinish = null; a.cancel(); } run = null; };
  const put = (v) => { halt(); x = v; const w = width(); const on = v > 0 && w > 0; all.classList.toggle('on', on); box.style.transform = on ? shift(v - w) : ''; veil.style.transform = on ? shift(v) : ''; veil.style.opacity = on ? fade(v, w) : ''; const p = view(); if (p) p.style.transform = on ? shift(v) : ''; };
  const glide = (open, speed = 0) => {
    if (!phone.matches) return put(0); const w = width(); const to = open ? w : 0; const from = here(); if (Math.abs(from - to) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return put(to); put(Math.max(from, .01));
    const a = from - to; const b = speed + SPRING * a; const at = (t) => Math.min(w, Math.max(0, to + (a + b * t) * Math.exp(-SPRING * t))); const path = [from]; for (let i = 1; i < 90; i++) { const v = at(i / 60); if (Math.abs(v - to) < .5) break; path.push(v); } path.push(to);
    const o = { duration: (path.length - 1) * 1000 / 60, fill: 'both' }; const p = view(); const list = [box.animate(path.map((v) => ({ transform: shift(v - w) })), o), veil.animate(path.map((v) => ({ transform: shift(v), opacity: fade(v, w) })), o)]; if (p) list.push(p.animate(path.map((v) => ({ transform: shift(v) })), o)); list[0].onfinish = () => put(to); run = { at, start: performance.now(), list };
  };
  return { here, put, glide, width };
}
export function Slide({ title, children }) {
  const open = useStore((s) => s.menu); const all = useRef(null); const box = useRef(null); const veil = useRef(null); const back = useRef(null); const moves = useRef(null); const speed = useRef(0); const [was, setWas] = useState(false); const close = () => store.set({ menu: false });
  // Ready before the first swipe, so that one is as smooth as the next
  useEffect(() => { const t = setTimeout(() => phone.matches && setWas(true), 1200); return () => clearTimeout(t); }, []);
  useEffect(() => { const g = moves.current = glider(all.current, box.current, veil.current); const fit = () => { if (!phone.matches) { g.put(0); if (store.get().menu) close(); } else if (store.get().menu) g.put(g.width()); }; addEventListener('resize', fit); return () => { removeEventListener('resize', fit); g.put(0); }; }, []);
  useEffect(() => { if (open) setWas(true); moves.current.glide(open, speed.current); speed.current = 0; }, [open]);
  useEffect(() => {
    if (!open) return; back.current = document.activeElement; if (back.current?.matches?.('input, textarea')) back.current.blur(); box.current?.focus({ preventScroll: true });
    const key = (e) => { if (e.key === 'Escape') close(); }; addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); if (box.current?.contains(document.activeElement)) back.current?.isConnected && !back.current.matches('input, textarea') ? back.current.focus({ preventScroll: true }) : document.activeElement.blur(); };
  }, [open]);
  // A swipe to the right opens it from anywhere on the page, one to the left closes it. In a browser the edges would go back or forward a page, so a touch there is ours, and a tap or a scroll that starts there is passed on. The iPhone app has no such edges.
  useEffect(() => {
    let d = null; const g = () => moves.current;
    const taken = (e) => { for (; e && e !== document.body; e = e.parentElement) if (e.scrollLeft > 0 || e.matches('input[type=range], [role=slider]') || getComputedStyle(e).touchAction === 'none') return true; return false; };
    const tall = (e) => { for (; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return null; };
    const settle = (yes, v) => { if (store.get().menu === yes) g().glide(yes, v); else { speed.current = v; store.set({ menu: yes }); } };
    const start = (e) => {
      if (d?.on) settle(store.get().menu, 0); d = null; if (!phone.matches || e.touches.length !== 1) return; const t = e.touches[0]; const el = e.target; const { menu } = store.get(); const edge = !window.qowdiApp && e.cancelable && (t.clientX < 20 || t.clientX > innerWidth - 20); if (edge) e.preventDefault();
      const mine = menu ? all.current.contains(el) : !el.closest('[role=dialog], .call') && (t.clientX < 20 || !taken(el)) && !String(getSelection()); if (edge || mine) d = { el, edge, mine, menu, x: t.clientX, y: t.clientY, last: t.clientY, at: e.timeStamp };
    };
    const move = (e) => {
      if (!d) return; if (!d.on && document.querySelector('.board.moving, .agents.moving')) { d = null; return; } if (e.touches.length !== 1) { if (d.on) settle(d.menu, 0); d = null; return; } const t = e.touches[0]; const x = t.clientX - d.x; const y = t.clientY - d.y;
      if (!d.way) {
        if (Math.hypot(x, y) < 8) return; const along = d.menu ? -x : x; d.way = d.mine && along > Math.abs(y) * 1.2 ? 'slide' : Math.abs(y) > Math.abs(x) ? 'scroll' : 'none';
        if (d.way === 'slide' && (e.cancelable || d.edge)) { d.on = true; d.grip = t.clientX; d.from = g().here(); d.trail = []; setWas(true); if (document.activeElement?.matches('input, textarea')) document.activeElement.blur(); } else if (!d.edge) { d = null; return; } else if (d.way === 'scroll') d.box = tall(d.el);
      }
      if (d.on) { if (e.cancelable) e.preventDefault(); d.trail = [...d.trail.filter((p) => e.timeStamp - p[0] < 90), [e.timeStamp, t.clientX]]; g().put(Math.min(g().width(), Math.max(0, d.from + t.clientX - d.grip))); } else if (d.box) d.box.scrollTop -= t.clientY - d.last; d.last = t.clientY;
    };
    const end = (e) => {
      const s = d; d = null; if (!s) return;
      if (s.on) { if (e.type !== 'touchend') return settle(s.menu, 0); const [a, z] = [s.trail[0], s.trail.at(-1)]; const v = a && z[0] - a[0] > 8 && e.timeStamp - z[0] < 60 ? (z[1] - a[1]) / (z[0] - a[0]) * 1000 : 0; return settle(Math.abs(v) > 250 ? v > 0 : g().here() > g().width() / 2, v); }
      if (!s.edge || s.way || e.type !== 'touchend' || e.timeStamp - s.at > 600) return; const o = { bubbles: true, cancelable: true, clientX: s.x, clientY: s.y }; s.el.dispatchEvent(new MouseEvent('mousedown', o)); s.el.closest('input, textarea, button, a, [tabindex]')?.focus({ preventScroll: true }); s.el.dispatchEvent(new MouseEvent('mouseup', o)); s.el.dispatchEvent(new MouseEvent('click', { ...o, detail: 1 }));
    };
    const on = [['touchstart', start], ['touchmove', move], ['touchend', end], ['touchcancel', end]]; for (const [n, f] of on) document.addEventListener(n, f, { passive: false }); return () => { for (const [n, f] of on) document.removeEventListener(n, f); };
  }, []);
  return <div ref={all} className={`slide ${open ? 'open' : ''}`} inert={!open}><div ref={veil} className="veil" onClick={close} /><div ref={box} className="drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><header><strong className="grow">{title}</strong><IconButton icon="close" label="Close" onClick={close} /></header>{(open || was) && children}</div></div>;
}
