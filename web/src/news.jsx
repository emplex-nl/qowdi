import { useEffect } from 'react';
import { get, hear, post, store, useStore } from './lib.js';

// Who works, who waits for you and which answers are new. The server keeps it, so it is the same on every device.
const FIRST = ['needs', 'failed', 'reply', 'working']; const fresh = (x) => x.state === 'reply' || x.state === 'failed'; const none = [];
export const useNews = () => useStore((s) => s.news) || none;
// The one thing to show for a group of chats: what needs you goes first, then the newest
export const top = (list) => FIRST.map((k) => list.find((x) => x.state === k)).find(Boolean);
export const calls = (list) => list.filter((x) => x.state !== 'working').length;

// An answer is read when its words are really on the screen of someone who is there, not when its page happens to be open behind something else.
let onScreen = null;
const there = () => !document.hidden && document.hasFocus() && !store.get().menu && !store.get().palette;
const read = (list) => { const gone = onScreen && there() ? list.filter((x) => fresh(x) && onScreen(x.id)) : []; for (const x of gone) post(`threads/${x.id}/seen`).catch(() => {}); return gone.length ? list.filter((x) => !gone.includes(x)) : list; };
export const look = () => { const was = store.get().news; if (!was?.length) return; const now = read(was); if (now !== was) store.set({ news: now }); };
// The chat tells which conversations are in view
export function useReading(seen, when) { useEffect(() => { onScreen = seen; look(); return () => { if (onScreen === seen) onScreen = null; }; }, when); }

let asked = 0; let soon = 0;
const load = async () => { const mine = ++asked; try { const l = await get('news'); if (mine === asked) store.set({ news: read(l) }); } catch { /* the next change asks again */ } };
export function useNewsroom() {
  useEffect(() => { load(); const ask = () => { clearTimeout(soon); soon = setTimeout(load, 40); }; const back = () => setTimeout(look, 50);
    const off = [hear('changed', (e) => ['news', 'goals', 'threads', 'all'].includes(e.what) && ask()), hear('approval', ask)]; addEventListener('focus', back); document.addEventListener('visibilitychange', back); return () => { clearTimeout(soon); for (const f of off) f(); removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); }; }, []);
  const { menu, palette } = useStore((s) => s); useEffect(look, [menu, palette]);
}
export const Mark = ({ state }) => state === 'working' ? <span className="live" role="img" aria-label="Working" /> : state === 'reply' ? <span className="dot" role="img" aria-label="New reply" /> : state ? <span className={`word ${state}`}>{state === 'needs' ? 'Needs you' : 'Failed'}</span> : null;
