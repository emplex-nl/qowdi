import { toast } from '@lobehub/ui';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { shown, tidy } from './themes.js';

// Talking to the server
export class ServerError extends Error { constructor(status, message) { super(message); this.status = status; } }
export async function call(method, path, body, { raw, headers, signal, keepalive } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, signal, keepalive, headers: { ...(window.qowdiApp && { 'X-Client': window.qowdiApp === 'mac' ? 'mac' : 'iphone' }), ...(method !== 'GET' && { 'X-Qowdi': '1' }), ...(body !== undefined && !raw && { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  } catch (e) { if (e.name === 'AbortError') throw e; throw new ServerError(0, 'Qowdi cannot be reached. Check that your computer is on and connected.'); }
  if (!res.ok) {
    const { error } = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== 'sign-in' && path !== 'password') store.set({ me: null, door: 'in' });
    throw new ServerError(res.status, error?.message || error || 'Something went wrong. Try again.');
  }
  return res;
}
export const get = async (path, o) => (await call('GET', path, undefined, o)).json();
export const post = async (path, body = {}, o) => (await call('POST', path, body, o)).json();
export const patch = async (path, body) => (await call('PATCH', path, body)).json();
export const put = async (path, body) => (await call('PUT', path, body)).json();
export const del = async (path) => (await call('DELETE', path)).json();
export const upload = (file) => post('files', file, { raw: true, headers: { 'X-Name': encodeURIComponent(file.name || 'file') } });

// One small store: who you are, and a passing message
const makeStore = (state) => { const subs = new Set(); return { get: () => state, set(p) { state = { ...state, ...p }; for (const f of subs) f(); }, sub(f) { subs.add(f); return () => subs.delete(f); } }; };
export const store = makeStore({ me: undefined, door: '', online: true, menu: false, palette: false, call: null, callSmall: false, folded: localStorage.folded === '1', look: tidy({ mode: localStorage.theme, light: localStorage.lightSkin, dark: localStorage.darkSkin }), theme: 'dark', skin: '' });
export function useMedia(q) { const [on, set] = useState(() => matchMedia(q).matches); useEffect(() => { const m = matchMedia(q); const f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [q]); return on; }
export const useStore = (pick) => useSyncExternalStore(store.sub, () => pick(store.get()));
export const loadMe = async () => { try { const me = await get('me'); if (me.user.look && !localStorage.theme) paint(me.user.look); store.set({ me, door: '' }); } catch (e) { if (e.status !== 401) throw e; } };
export const tell = (text) => toast.success({ id: text, description: text, duration: 4000 });
export const complain = (text) => toast.error({ id: text, description: text, duration: 7000 });
export const attempt = async (work, done) => { try { const r = await work(); if (done) tell(done); return r ?? true; } catch (e) { if (e.name !== 'AbortError') complain(e.message); return undefined; } };

// The look: light, dark or what the device does, with a theme for each. Remembered on this device, and with your account for the next one.
const sunny = matchMedia('(prefers-color-scheme: light)'); const roomy = matchMedia('(min-width: 821px)');
export const paint = (change) => {
  const look = tidy({ ...store.get().look, ...change }); const theme = shown(look, sunny.matches); const skin = look[theme]; const page = document.documentElement;
  page.dataset.theme = theme; if (skin) page.dataset.skin = skin; else delete page.dataset.skin;
  // The bars of a phone and the window of the apps take the colour next to them
  const bar = skin ? getComputedStyle(page).getPropertyValue(roomy.matches ? '--frame' : '--card').trim() : theme === 'dark' ? '#000000' : roomy.matches ? '#f4f4f4' : '#ffffff'; for (const m of document.querySelectorAll('meta[name=theme-color]')) m.content = bar; localStorage.bar = bar;
  const strip = document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]'); if (strip) strip.content = theme === 'light' ? 'default' : 'black-translucent';
  if (change) { localStorage.theme = look.mode; localStorage.lightSkin = look.light; localStorage.darkSkin = look.dark; } store.set({ look, theme, skin });
};
for (const m of [sunny, roomy]) m.addEventListener('change', () => paint());
let saving; export const choose = (change) => { paint(change); clearTimeout(saving); saving = setTimeout(() => patch('me', { look: store.get().look }).catch(() => { /* this device remembers it anyway */ }), 600); };

// Live updates. The stream rests while the screen is hidden, so notifications can take over.
const hears = new Map(); let source; let dropped = false;
export const hear = (type, fn) => { if (!hears.has(type)) hears.set(type, new Set()); hears.get(type).add(fn); return () => hears.get(type).delete(fn); };
const spread = (e) => { for (const f of hears.get(e.type) || []) f(e); };
export function startEvents() {
  const open = () => {
    if (source || (document.hidden && !store.get().call)) return; // a call goes on behind another tab
    source = new EventSource('/api/events');
    source.onmessage = (m) => spread(JSON.parse(m.data));
    source.onopen = () => { store.set({ online: true }); if (dropped) { dropped = false; spread({ type: 'changed', what: 'all' }); } };
    source.onerror = () => { dropped = true; store.set({ online: false }); if (source?.readyState === 2) { source = null; setTimeout(open, 3000); } };
  };
  const visible = () => { if (document.hidden) { if (store.get().call) return; source?.close(); source = null; dropped = true; } else open(); };
  document.addEventListener('visibilitychange', visible); open();
  const off = hear('changed', (e) => { if (['agents', 'status', 'computers', 'feed', 'seen', 'all'].includes(e.what)) loadMe().catch(() => {}); }); const asked = hear('approval', () => loadMe().catch(() => {}));
  return () => { document.removeEventListener('visibilitychange', visible); source?.close(); source = null; off(); asked(); };
}
export const useHear = (type, fn) => { const latest = useRef(fn); latest.current = fn; useEffect(() => hear(type, (e) => latest.current(e)), [type]); };
export function useLoad(path, what = []) {
  const [state, set] = useState({ path: null }); const wanted = useRef(path); wanted.current = path;
  const reload = useCallback(async () => { const p = wanted.current; if (!p) return; try { const data = await get(p); if (wanted.current === p) set({ path: p, data }); } catch (error) { if (wanted.current === p) set((s) => ({ path: p, data: s.path === p ? s.data : undefined, error })); } }, []);
  useEffect(() => { reload(); }, [path, reload]);
  useHear('changed', (e) => { if (e.what === 'all' || what.includes(e.what)) reload(); });
  return { ...(state.path === path ? state : {}), reload };
}

// Addresses
const routeSubs = new Set(); const moved = () => { for (const f of routeSubs) f(); };
addEventListener('popstate', moved);
// The two sides of the app. Pages that belong to both, such as the settings, keep the side you came from.
export const last = { chat: '/', code: '/code' };
// Without an agent the work belongs to the plain assistant
export const agentOf = (me, id) => !id || id === me.plain.id ? me.plain : me.agents.find((a) => a.id === id);
// The conversation you have with an agent: the newest one, or a first one
export const chatOf = (threads, id) => { const t = (threads || []).filter((x) => x.agentId === id && x.kind !== 'code' && !x.project).sort((x, y) => y.created - x.created)[0]; return !t ? `/chat/new/${id}` : t.task ? `/tasks/${t.task}` : `/chat/${t.id}`; };
export const useMode = () => { const path = useRoute(); const mode = /^\/code(\/|$)/.test(path) ? 'code' : /^\/($|(chat|agent|projects|pictures|tasks|watching|garden|board|calendar|pages)(\/|$))/.test(path) ? 'chat' : ''; useEffect(() => { if (!mode) return; localStorage.mode = mode; if (mode === 'code' || /^\/($|chat)/.test(path)) last[mode] = path; }, [path, mode]); return mode || (localStorage.mode === 'code' ? 'code' : 'chat'); };
export const go = (to, { replace } = {}) => { if (to === location.pathname + location.search) return; history[replace ? 'replaceState' : 'pushState']({ inside: true }, '', to); moved(); };
export const back = (to) => { if (history.state?.inside) history.back(); else go(to, { replace: true }); };
export const useRoute = () => useSyncExternalStore((f) => { routeSubs.add(f); return () => routeSubs.delete(f); }, () => location.pathname);
export const follow = (e) => { const a = e.target.closest?.('a[href]'); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute('download') || a.origin !== location.origin || /^\/(api|v1)\//.test(a.pathname)) return; e.preventDefault(); go(a.pathname + a.search); };

// Words
const rel = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function ago(t) { const s = (t - Date.now()) / 1000; const a = Math.abs(s); return a < 45 ? 'just now' : a < 3600 ? rel.format(Math.round(s / 60), 'minute') : a < 86400 ? rel.format(Math.round(s / 3600), 'hour') : a < 7 * 86400 ? rel.format(Math.round(s / 86400), 'day') : new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' }); }
export const when = (t) => new Date(t).toLocaleString('en', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
export const count = (n) => new Intl.NumberFormat('en', { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);
export const money = (n) => n ? `$${n < 0.01 ? n.toFixed(5) : n.toFixed(2)}` : '$0';
export const copy = (text) => attempt(() => navigator.clipboard.writeText(text), 'Copied');
export const saveFile = (name, text, type = 'text/plain') => { const u = URL.createObjectURL(new Blob([text], { type })); const a = Object.assign(document.createElement('a'), { href: u, download: name }); a.click(); setTimeout(URL.revokeObjectURL, 5000, u); };
export const wide = (q = '(min-width: 821px)') => matchMedia(q).matches;
// In the demo a picture made on your device lives in the page itself.
export const file = (id) => window.qowdiPics?.[id] || `/api/files/${id}`;
