import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { attempt, complain, call, del, go, post, store, useHear, useLoad, useStore } from './lib.js';
import { Btn, Calm, Icon, IconButton, More, Text } from './ui.jsx';
import { Face } from './Face.jsx';
import { linkOf } from './links.js';

// The browser next to a conversation: a page an agent works in, a link you opened, or the app of a code session. They share one look.
const MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const short = (url) => url.replace(/^https:\/\/(?=[^?#]*$)/, '').replace(/^([^/?#]+)\/$/, '$1'); const outside = (url) => window.open(url, '_blank', 'noopener');

export const Bar = ({ url = '', onGo, children, back, forward, onBack, onForward, loading, onReload, onStop, out, more, onClose }) => <div className="apptools webbar">
  <IconButton icon="back" label="Previous page" disabled={!back} onClick={onBack} /><IconButton icon="forward" className="next" label="Next page" disabled={!forward} onClick={onForward} /><IconButton icon={loading ? 'close' : 'reload'} label={loading ? 'Stop loading' : 'Reload'} disabled={!onReload} onClick={loading ? onStop : onReload} />
  {onGo ? <form className="grow" key={url} onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get('url')).trim(); if (to) { document.activeElement?.blur(); onGo(to); } }}><Text name="url" size="small" aria-label="Address" placeholder="Address" defaultValue={short(url)} onFocus={(e) => e.target.select()} inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" /></form> : <span className="grow muted small cut">{children}</span>}
  <IconButton icon="open" label="Open outside" disabled={!out} onClick={() => outside(out)} />{!!more?.filter(Boolean).length && <More label="More for this page" items={more} />}<IconButton icon="close" label="Close browser panel" onClick={onClose} /></div>;

// The line between the chat and the panel. The width you choose is for every panel, and is remembered on this device.
const LEAST = 340; const widen = (w) => { if (w) document.documentElement.style.setProperty('--panel', `${w}px`); else document.documentElement.style.removeProperty('--panel'); }; widen(Number(localStorage.panel));
export function Grip() {
  const ref = useRef(); const [now, set] = useState(0); const room = () => { const p = ref.current.nextElementSibling; const box = p.closest('.view') || p.parentElement; return [p.getBoundingClientRect(), box.getBoundingClientRect().width]; };
  const size = (w) => { const [, all] = room(); const v = Math.round(Math.max(LEAST, Math.min(all - LEAST - 8, w))); widen(v); localStorage.panel = v; set(v); }; const reset = () => { widen(0); delete localStorage.panel; set(0); };
  return <div ref={ref} className="grip" role="separator" aria-orientation="vertical" aria-label="Width of the panel" aria-valuemin={LEAST} aria-valuemax={2400} aria-valuenow={now || Number(localStorage.panel) || 600} tabIndex={0} onDoubleClick={reset}
    onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.dataset.on = e.clientX - room()[0].left; }} onPointerMove={(e) => { const { on } = e.currentTarget.dataset; if (on !== undefined) size(room()[0].right - e.clientX + Number(on)); }} onPointerUp={(e) => { delete e.currentTarget.dataset.on; }} onPointerCancel={(e) => { delete e.currentTarget.dataset.on; }}
    onKeyDown={(e) => { const d = { ArrowLeft: 32, ArrowRight: -32 }[e.key]; if (d) { e.preventDefault(); size(room()[0].width + d); } }} />;
}

// Which tab is in front, for each agent and each code session. "new" is a link that is on its way.
const front = (spot, x) => store.set({ web: { ...store.get().web, [spot]: x } }); export const showFirst = (spot) => front(spot, null);
async function openTab(spot, room, url, agent) {
  front(spot, { tab: 'new', url }); const still = () => store.get().web?.[spot]?.url === url;
  try { const r = await post(`browser/${room}/tabs`, { url, agent }); if (still()) front(spot, { tab: r.id }); } catch (e) { if (still()) front(spot, { tab: 'new', url, error: e.message, missing: e.status === 409 }); }
}
export function catchLink(e, spot, room, show) { const url = linkOf(e, location.origin); if (!url) return; e.preventDefault(); show(); openTab(spot, room, url); }

const said = (t) => { try { return new URL(t.url).host.replace(/^www\./, ''); } catch { return 'New tab'; } };
export function Browser({ agent, spot = agent.id, app, onClose }) {
  const room = agent.id; const tabs = useLoad(`browser/${room}/tabs`, ['tabs']); useHear('browser', (e) => e.agentId === room && tabs.reload()); const at = useStore((s) => s.web?.[spot]); const d = tabs.data; const box = useRef();
  const list = [...(app ? [{ id: 'app', name: 'App' }] : []), ...(d?.agent ? [{ id: 'agent', name: agent.name }] : []), ...(d?.tabs || []).map((t) => ({ id: t.id, name: t.title || said(t), mine: true }))]; if (at?.tab === 'new') list.push({ id: 'new', name: said(at), mine: true });
  const tab = at?.tab || (app ? 'app' : d?.agent ? 'agent' : d?.tabs.at(-1)?.id) || ''; const pick = (id) => front(spot, { tab: id });
  const close = () => { front(spot, null); onClose(); }; const shut = (id) => { if (id === tab) { const i = list.findIndex((t) => t.id === id); const next = list[i + 1] || list[i - 1]; front(spot, next ? { tab: next.id } : null); } if (id !== 'new') attempt(async () => { await del(`browser/${room}/tabs/${id}`); await tabs.reload(); }); };
  const open = (url) => openTab(spot, room, url, !app && !agent.plain && !(at?.tab === 'new')); const row = list.length > 1;
  const keys = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const n = list[(list.findIndex((t) => t.id === tab) + d + list.length) % list.length]; pick(n.id); requestAnimationFrame(() => box.current?.querySelector('[aria-selected=true]')?.focus()); };
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab, list.length]);
  const top = row && <div ref={box} className="webtabs" role="tablist" aria-label="Open pages" onKeyDown={keys}>{list.map((t) => <span key={t.id} role="presentation" className={t.id === tab ? 'webtab on' : 'webtab'}><button type="button" role="tab" aria-selected={t.id === tab} tabIndex={t.id === tab ? 0 : -1} title={t.name} onClick={() => t.id !== tab && pick(t.id)}>{t.id === 'agent' && <Face look={agent.look} size={16} />}<span className="cut">{t.name}</span></button>{t.mine && <button type="button" className="shut" tabIndex={t.id === tab ? 0 : -1} aria-label={`Close ${t.name}`} onClick={() => shut(t.id)}><Icon name="close" size={13} /></button>}</span>)}</div>;
  if (tab === 'app') return <>{top}{app(close)}</>;
  if (tab && tab !== 'new') return <>{top}<Page key={tab} room={room} tab={tab} name={tab === 'agent' ? agent.name : ''} onNext={pick} onClose={close} onGone={() => { front(spot, null); tabs.reload(); }} /></>;
  const missing = at?.missing || (d && !d.installed);
  return <>{top}<Bar url={at?.url} onGo={missing ? undefined : open} out={at?.url} onReload={at?.error && !missing ? () => open(at.url) : undefined} onClose={close} />
    <div className="webpage">{missing ? <Calm icon="screen" title="The browser is not installed yet"><div className="row">{at?.url && <Btn type="button" size="small" onClick={() => outside(at.url)}>Open outside</Btn>}<Btn type="button" size="small" onClick={() => go('/settings/models')}>Install it</Btn></div></Calm>
      : at?.error ? <Calm icon="screen" role="alert" title={at.error}><div className="row"><Btn type="button" size="small" onClick={() => open(at.url)}>Try again</Btn><Btn type="button" size="small" onClick={() => outside(at.url)}>Open outside</Btn></div></Calm>
      : at?.tab === 'new' ? <Calm role="status" title={<span className="shine">Opening…</span>} /> : tabs.error ? <Calm icon="screen" role="alert" title={tabs.error.message}><Btn type="button" size="small" onClick={tabs.reload}>Try again</Btn></Calm> : d && <Calm icon="screen" title={agent.plain ? 'Links from your chats open here' : `Type an address to open it in ${agent.name}’s browser`} />}</div></>;
}

const ME = Math.random().toString(36).slice(2); let count = 0; // who is looking, and the number of the last thing you did
const FILL = '\n'.repeat(12); // something for a phone to delete from a field that is always empty
const CHORD = /^[abiuxyz]$/; const KEYS = /^(Enter|Tab|Backspace|Delete|Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/;
const BOARD = { email: 'email', url: 'url', number: 'decimal', tel: 'tel', search: 'search' };

// One page that lives on the server. You see its picture, and what you do here happens there.
function Page({ room, tab, name, onNext, onClose, onGone }) {
  const [s, set] = useState(null); const [trouble, setTrouble] = useState(''); const [no, setNo] = useState(''); const [drawn, setDrawn] = useState(false); const [typing, setTyping] = useState(false); const [cursor, setCursor] = useState(''); const [picks, setPicks] = useState(null);
  const stage = useRef(); const canvas = useRef(); const area = useRef(); const now = useRef({}); now.current = { s, onNext, onGone, typing }; const path = `browser/${room}`;

  // ---- Looking. Every answer is asked for, so a slow line gets fewer pictures and never old ones.
  useEffect(() => {
    let gone = false; let turn; let timer; const size = { w: 0, h: 0 }; let was = ''; let next; const wake = () => turn?.abort();
    const o = new ResizeObserver(() => { const w = Math.round(stage.current?.clientWidth || 0); const h = Math.round(stage.current?.clientHeight || 0); if (w === size.w && h === size.h) return; const first = !size.w; clearTimeout(timer); timer = setTimeout(() => { size.w = w; size.h = h; wake(); }, first ? 0 : 150); }); o.observe(stage.current); document.addEventListener('visibilitychange', wake);
    (async () => {
      let of = ''; let after = 0;
      while (!gone) {
        if (document.hidden || size.w < 50 || size.h < 50) { await wait(120); continue; } turn = new AbortController();
        try {
          const r = await call('GET', `${path}/view?${new URLSearchParams({ tab, v: ME, w: size.w, h: size.h, dpr: Math.min(2, devicePixelRatio || 1), of, after })}`, undefined, { signal: turn.signal }); const b = await r.arrayBuffer(); const n = new DataView(b).getUint32(0); const { of: id, rev, ...x } = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))); if (gone) return; if (!id) { await wait(200); continue; } of = id; after = rev;
          const text = JSON.stringify(x); if (text !== was) { was = text; set(x); } setTrouble(''); if (next !== undefined && x.next && x.next !== next) now.current.onNext(x.next); next = x.next || '';
          if (b.byteLength > 4 + n) { const p = await createImageBitmap(new Blob([new Uint8Array(b, 4 + n)], { type: 'image/jpeg' })); const c = canvas.current; if (c) { if (c.width !== p.width || c.height !== p.height) { c.width = p.width; c.height = p.height; } c.getContext('2d').drawImage(p, 0, 0); setDrawn(true); } p.close(); }
        } catch (e) { if (gone) return; if (e.name === 'AbortError') continue; if (e.status === 404) return now.current.onGone(); of = ''; after = 0; setTrouble(e.message); await wait(2000); }
      }
    })();
    return () => { gone = true; turn?.abort(); clearTimeout(timer); o.disconnect(); document.removeEventListener('visibilitychange', wake); };
  }, [path, tab]);

  // ---- Doing. One parcel at a time and in order, and one that got lost on the way is sent again under its own number.
  const line = useRef({ list: [], busy: false, copied: null }).current;
  const flush = async () => {
    if (line.busy) return; line.busy = true;
    while (line.list.length) {
      if (line.list.every((e) => e.t === 'move')) await wait(40); const events = line.list.splice(0, 200); const n = ++count;
      for (let i = 0; ; i++) try { took(await post(`${path}/input`, { tab, v: ME, n, events })); break; } catch (e) { if ((!e.status || e.status >= 502) && i < 5) { await wait(300 * 2 ** i); continue; } line.list = []; line.copied?.(''); if (e.status !== 404) attempt(() => { throw e; }); break; }
    } line.busy = false;
  };
  const send = (e) => { const l = line.list; const p = l.at(-1); if (p && p.t === e.t && e.t === 'move') l[l.length - 1] = e; else if (p && p.t === e.t && e.t === 'wheel') l[l.length - 1] = { ...e, dx: p.dx + e.dx, dy: p.dy + e.dy }; else if (p && p.t === e.t && e.t === 'text') l[l.length - 1] = { ...p, s: p.s + e.s }; else l.push(e); flush(); };
  const took = (r) => { if (r.cursor !== undefined) setCursor(r.cursor); if (r.choose) setPicks(r.choose); if (r.copied !== undefined) { line.copied?.(r.copied); line.copied = null; } if (r.error) setNo(r.error); };
  // The clipboard has to be asked for during the key press, while the words are still on their way.
  const copy = (t) => { const words = new Promise((r) => { line.copied = r; }); send({ t }); const late = async () => { const w = await words; if (!w) return; try { await navigator.clipboard.writeText(w); } catch { const x = Object.assign(document.createElement('textarea'), { value: w, className: 'sr' }); document.body.append(x); x.select(); const ok = document.execCommand('copy'); x.remove(); area.current?.focus(); if (!ok) complain('Your browser does not let Qowdi copy here'); } };
    try { navigator.clipboard.write([new ClipboardItem({ 'text/plain': words.then((w) => w ? new Blob([w], { type: 'text/plain' }) : Promise.reject(new Error('nothing'))) })]).catch(late); } catch { late(); } };

  // Where the picture lies in the panel, and the point of the page under your finger
  const spot = (x, y) => { const r = canvas.current.getBoundingClientRect(); const { w = r.width, h = r.height } = now.current.s || {}; const k = Math.min(r.width / w, r.height / h) || 1; return { x: Math.round((x - r.left - (r.width - w * k) / 2) / k), y: Math.round((y - r.top) / k), k }; };
  const at = (e) => { const { x, y } = spot(e.clientX, e.clientY); return { x, y }; };
  const empty = () => { const a = area.current; if (a) { a.value = FILL; a.setSelectionRange(FILL.length, FILL.length); mind.current.text = FILL; } }; const mind = useRef({ text: FILL, clicks: 0 });
  const field = (x, y) => now.current.s?.fields?.find(([l, t, w, h]) => x > l - 4 && y > t - 4 && x < l + w + 4 && y < t + h + 4)?.[4];
  const write = (kind) => { const a = area.current; const words = kind === 'text' || kind === 'search'; a.inputMode = BOARD[kind] || 'text'; a.autocapitalize = kind === 'text' ? 'sentences' : 'none'; a.setAttribute('autocorrect', words ? 'on' : 'off'); a.spellcheck = false; empty(); a.focus({ preventScroll: true }); };
  const down = (e) => { if (e.pointerType === 'touch' || e.button || e.target.closest('button, .picks')) return; e.preventDefault(); setPicks(null); const m = mind.current; const near = m.at && e.timeStamp - m.at.t < 450 && Math.hypot(e.clientX - m.at.x, e.clientY - m.at.y) < 6; m.clicks = near ? m.clicks % 3 + 1 : 1; m.at = { t: e.timeStamp, x: e.clientX, y: e.clientY }; m.held = true; e.currentTarget.setPointerCapture(e.pointerId); write('none'); send({ t: 'down', ...at(e), n: m.clicks }); };
  const move = (e) => { if (e.pointerType !== 'touch') send({ t: 'move', ...at(e) }); }; const up = (e) => { const m = mind.current; if (e.pointerType === 'touch' || !m.held) return; m.held = false; send({ t: 'up', ...at(e), n: m.clicks }); };
  useEffect(() => {
    const b = stage.current; let f = null; let raf = 0; const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const wheel = (e) => { if (e.target.closest('.picks')) return; e.preventDefault(); if (e.ctrlKey) return; const { k, ...p } = spot(e.clientX, e.clientY); const u = (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? b.clientHeight : 1) / k; send({ t: 'wheel', ...p, dx: e.deltaX * u, dy: e.deltaY * u }); };
    const free = (e) => e.target.closest('button, .picks, .calm');
    const start = (e) => { stop(); if (free(e)) return; e.preventDefault(); e.stopPropagation(); setPicks(null); const t = e.touches[0]; f = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, lx: t.clientX, ly: t.clientY, at: e.timeStamp, lt: e.timeStamp, vx: 0, vy: 0 } : null; };
    const drag = (e) => { if (!f) return; e.stopPropagation(); const t = e.touches[0]; if (!f.on && Math.hypot(t.clientX - f.x, t.clientY - f.y) < 8) return; f.on = true; const dx = f.lx - t.clientX; const dy = f.ly - t.clientY; const ms = Math.max(1, e.timeStamp - f.lt); f.vx = f.vx * .6 + dx / ms * .4; f.vy = f.vy * .6 + dy / ms * .4; Object.assign(f, { lx: t.clientX, ly: t.clientY, lt: e.timeStamp }); const { k, ...p } = spot(f.x, f.y); send({ t: 'wheel', ...p, dx: dx / k, dy: dy / k }); };
    const end = (e) => {
      const g = f; f = null; if (!g) return; const { k, ...p } = spot(g.x, g.y); e.stopPropagation();
      // A page goes on rolling after a flick, slower and slower
      if (g.on) { if (e.timeStamp - g.lt > 80 || matchMedia('(prefers-reduced-motion: reduce)').matches) return; let { vx, vy } = g; let last = performance.now(); const roll = (t) => { const ms = Math.min(50, t - last); last = t; send({ t: 'wheel', ...p, dx: vx * ms / k, dy: vy * ms / k }); const slow = .996 ** ms; vx *= slow; vy *= slow; raf = Math.hypot(vx, vy) > .05 ? requestAnimationFrame(roll) : 0; }; raf = requestAnimationFrame(roll); return; }
      if (e.type !== 'touchend') return; const m = mind.current; m.clicks = m.at && e.timeStamp - m.at.t < 350 && Math.hypot(g.x - m.at.x, g.y - m.at.y) < 24 ? m.clicks % 3 + 1 : 1; m.at = { t: e.timeStamp, x: g.x, y: g.y };
      // iOS only shows its keyboard during the tap itself, so the page told us before where its fields are.
      const kind = field(p.x, p.y); if (kind) write(kind); else area.current.blur(); send({ t: 'down', ...p, n: m.clicks }); send({ t: 'up', ...p, n: m.clicks });
    };
    const on = [['wheel', wheel], ['touchstart', start], ['touchmove', drag], ['touchend', end], ['touchcancel', end]]; for (const [n, h] of on) b.addEventListener(n, h, { passive: false }); return () => { stop(); for (const [n, h] of on) b.removeEventListener(n, h); };
  }, [path, tab]);

  // ---- Typing. An unseen field takes the words, so accents, other scripts, dictation and corrections work the way your device does them.
  const words = () => { const a = area.current; const { text } = mind.current; const v = a.value; if (v === text) return; let i = 0; while (i < v.length && i < text.length && v[i] === text[i]) i++; const back = [...text.slice(i)].length; for (let n = 0; n < back; n++) send({ t: 'key', k: 'Backspace', m: [], mac: MAC }); for (const [n, part] of v.slice(i).split('\n').entries()) { if (n) send({ t: 'key', k: 'Enter', m: [], mac: MAC }); if (part) send({ t: 'text', s: part }); } mind.current.text = v; if (v.length < 6 || v.length > 300) empty(); };
  const press = (e) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; const mod = MAC ? e.metaKey : e.ctrlKey; const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; const take = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Escape') { take(); send({ t: 'key', k, m: [], mac: MAC }); return stage.current.focus({ preventScroll: true }); }
    if (mod && !e.altKey && (k === 'c' || k === 'x')) { take(); return copy(k === 'c' ? 'copy' : 'cut'); }
    if (KEYS.test(k) || (mod && !e.altKey && CHORD.test(k))) { take(); empty(); send({ t: 'key', k, m: [e.metaKey && 'Meta', e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean), mac: MAC }); }
  };
  useLayoutEffect(empty, []);
  const field0 = { ref: area, className: 'webkeys', tabIndex: -1, rows: 1, defaultValue: FILL, 'aria-label': 'Typing in the page. Escape leaves it.', autoComplete: 'off', 'data-1p-ignore': true, 'data-lpignore': 'true', onKeyDown: press, onFocus: () => setTyping(true), onBlur: () => { setTyping(false); empty(); },
    onInput: () => { if (!mind.current.making) words(); }, onCompositionStart: (e) => { mind.current.making = true; for (const _ of e.data || '') send({ t: 'key', k: 'Backspace', m: [], mac: MAC }); }, onCompositionUpdate: (e) => send({ t: 'ime', s: e.data || '' }), onCompositionEnd: (e) => { mind.current.making = false; send({ t: 'said', s: e.data || '' }); empty(); },
    onPaste: (e) => { e.preventDefault(); const t = e.clipboardData.getData('text/plain'); if (t) send({ t: 'paste', s: t }); else if (e.clipboardData.files.length) complain('Only text can be pasted here'); } };
  const url = s?.url || ''; const act = (t, x) => { setNo(''); send({ t, ...x }); }; const bad = s?.error || (!drawn && trouble); const note = s?.notice || no || (drawn && trouble); const blank = s && !url && !s.loading;
  return <><Bar url={url} onGo={(to) => act('open', { url: to })} back={s?.back} forward={s?.forward} onBack={() => act('back')} onForward={() => act('forward')} loading={s?.loading} onReload={url ? () => act('reload') : undefined} onStop={() => act('stop')} out={url} onClose={onClose} />
    {s?.ask && <div className="webnote" role="alertdialog" aria-label="The page asks"><span className="grow lines">{s.ask.text}</span>{s.ask.kind !== 'alert' && <Btn type="button" size="small" onClick={() => answer(false)}>Cancel</Btn>}<Btn type="button" main size="small" onClick={() => answer(true)}>OK</Btn></div>}
    {note && <div className="webnote" role="status"><span className="grow lines">{note}</span>{s?.notice && <Btn type="button" size="small" onClick={() => outside(s.file || url)}>Open outside</Btn>}<IconButton icon="close" size="small" label="Close this message" onClick={() => act('quiet')} /></div>}
    <div ref={stage} className={`webpage hands ${typing ? 'typing' : ''}`} style={{ cursor: cursor || 'default' }} role="group" tabIndex={0} aria-label={`${s?.title || 'Web page'}${name ? `, ${name}’s browser` : ''}. Press Enter to use the page and Escape to leave it.`} aria-busy={!!s?.loading}
      onPointerDown={bad ? undefined : down} onPointerMove={bad ? undefined : move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.target === stage.current && e.key === 'Enter' && !bad) { e.preventDefault(); write('none'); } }}>
      <canvas ref={canvas} aria-hidden="true" hidden={!drawn || !!bad || blank} /><textarea {...field0} />{s?.loading && <span className="webload" aria-hidden="true" />}
      {bad ? <Calm icon="screen" role="alert" title={bad}><div className="row">{s && <Btn type="button" size="small" onClick={() => act('reload')}>Try again</Btn>}{url && <Btn type="button" size="small" onClick={() => outside(url)}>Open outside</Btn>}</div></Calm> : blank ? <Calm icon="screen" title="No page is open" /> : !drawn && <Calm role="status" title={<span className="shine">Opening…</span>} />}
      {!typing && !!s?.focus && !bad && <span className="touchonly"><Btn type="button" onClick={() => write(s.focus)}>Type</Btn></span>}
      {picks && <Picks of={picks} k={canvas.current ? spot(0, 0).k : 1} onClose={() => { setPicks(null); write('none'); }} onPick={(i) => { setPicks(null); write('none'); send({ t: 'choose', i }); }} />}</div></>;
  function answer(yes) { attempt(() => post(`${path}/input`, { tab, v: ME, n: ++count, events: [{ t: 'answer', yes }] })); }
}

// The list of a choice field. The page itself leaves that to the system.
function Picks({ of, k, onPick, onClose }) {
  const box = useRef(); useLayoutEffect(() => { const b = box.current; const p = b.parentElement; b.style.left = `${Math.max(8, Math.min(of.x * k, p.clientWidth - b.offsetWidth - 8))}px`; b.style.top = `${Math.max(8, Math.min(of.y * k, p.clientHeight - b.offsetHeight - 8))}px`; (b.children[of.at] || b.children[0])?.focus(); }, []);
  const keys = (e) => { e.stopPropagation(); const l = [...box.current.children]; const i = l.indexOf(document.activeElement); const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: l.length - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); l[Math.max(0, Math.min(l.length - 1, to))].focus(); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); } };
  return <div ref={box} className="picks" role="listbox" aria-label="Choices" onKeyDown={keys} onPointerDown={(e) => e.stopPropagation()}>{of.options.map(([t, off], i) => <button key={i} type="button" role="option" aria-selected={i === of.at} disabled={off} onClick={() => onPick(i)}>{t || '–'}</button>)}</div>;
}
