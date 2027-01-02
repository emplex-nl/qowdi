import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { file, get, money, post, useLoad } from '../lib.js';
import { onWhite, pen, picture, sheet, toFile } from './pixels.js';

export const full = file;
export const thumb = (id, size = 480) => window.qowdiPics?.[id] || `/api/studio/thumb/${id}?size=${size}`;
export const shapeOf = (p) => p.width && p.height ? p.width / p.height : 1;
export const useMedia = (q) => useSyncExternalStore((f) => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(q).matches);
export const typing = (e) => !!e.target.closest?.('input:not([type=range]), textarea, select, [contenteditable=true], .lobe-modal__wrapper, [role=menu], [role=listbox]');

const KINDS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
// A picture from your device. What the server can not read, such as the format of an iPhone, is turned into a JPEG where the browser knows it.
export async function bring(f, as = 'upload', extra = '') {
  let b = f; let name = f.name || 'Picture'; if (!KINDS.includes(f.type)) { const i = await createImageBitmap(f).catch(() => { throw new Error(`${name} is not a picture that can be used.`); }); const c = sheet(i.width, i.height); pen(c).drawImage(i, 0, 0); i.close(); b = await toFile(onWhite(c), 'image/jpeg'); name = name.replace(/\.\w+$/, '.jpg'); }
  if (b.size > 40e6) throw new Error(`${name} is larger than 40 MB.`); return post(`studio/pictures?as=${as}${extra}`, b, { raw: true, headers: { 'X-Name': encodeURIComponent(name) } });
}
export const picturesIn = (d) => [...(d?.files || [])].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));

// Which model you use and how, remembered on this device: per kind of work the model, and per model its settings
const KEY = 'studio'; let kept; try { kept = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { kept = {}; } const ears = new Set();
const keep = (p) => { kept = { ...kept, ...p }; try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* a full or closed storage only means it is not remembered */ } for (const f of ears) f(); };
const idOf = (m) => `${m.engine}:${m.id}`;
const clean = (can, s = {}) => { const o = {}; for (const [k, list] of [['shape', can.shapes], ['size', can.sizes], ['quality', can.qualities]]) if (list?.includes(s[k])) o[k] = s[k]; for (const k of ['steps', 'guidance']) if (can[k] && Number.isFinite(s[k])) o[k] = Math.min(can[k].max, Math.max(can[k].min, s[k])); if (can.canvas && s.width && s.height) { o.width = s.width; o.height = s.height; } if (can.negative && s.negative) o.negative = s.negative; if (can.styles && s.style) o.style = s.style; if (can.seed && s.seed !== undefined && s.seed !== '') o.seed = s.seed; if (can.glass && s.glass) o.glass = true; return o; };
export function useChoice(data, op) {
  const mem = useSyncExternalStore((f) => { ears.add(f); return () => ears.delete(f); }, () => kept); const list = (data?.engines || []).flatMap((e) => e.models.filter((m) => m[op]).map((m) => ({ ...m, engine: e.engine, can: m[op] })));
  const wish = [mem[op], op === 'edit' && mem.make, data?.usual].filter(Boolean); const same = wish.map((w) => list.find((m) => m.engine === w.engine && m.id === w.model)).find(Boolean); const now = same || wish.map((w) => list.find((m) => m.engine === w.engine)).find(Boolean) || list[0];
  const asked = useLoad(now?.can.ask && !window.qowdiDemo ? `studio/price?model=${encodeURIComponent(now.id)}` : null); const can = now && { ...now.can, price: now.can.price || asked.data?.price || null }; const raw = (now && mem.set?.[idOf(now)]) || {}; const set = can ? clean(can, raw) : {};
  return { list, now: now && { ...now, can }, set, count: Math.min(4, Math.max(1, mem.count || 1)), many: (n) => keep({ count: n }), choose: (m) => keep({ [op]: { engine: m.engine, model: m.id } }), change: (p) => keep({ set: { ...kept.set, [idOf(now)]: { ...raw, ...p } } }), reset: () => keep({ set: { ...kept.set, [idOf(now)]: {} } }) };
}
// Settings of a picture, put back in the field: the model it was made with, if that is still there
export function reuse(s, data, op) { const e = data?.engines.find((x) => x.engine === s.engine); const m = e?.models.find((x) => (x.id === s.model || x.name === s.name) && x[op]); if (!m) return false; const { shape, size, quality, width, height, negative, steps, guidance, style, seed, glass } = s; keep({ [op]: { engine: s.engine, model: m.id }, set: { ...kept.set, [`${s.engine}:${m.id}`]: { shape, size, quality, ...(!shape && { width, height }), negative, steps, guidance, style, seed, glass } } }); return true; }

export const priceOf = (can, s = {}, sources = 0) => { const p = can?.price; if (!p) return null; const size = s.size || can.size; const q = s.quality || can.quality; const one = p.quality?.[size]?.[q] ?? p.sizes?.[size] ?? p.base ?? Object.values(p.sizes || {})[0]; return one === undefined ? null : one + (p.extra ? Math.max(0, sources - p.extra.free) * p.extra.each : 0); };
export const cash = (n) => n === null || n === undefined ? '' : n < .01 ? money(n) : `$${(Math.round(n * 1000) / 1000).toFixed(n * 100 % 1 > .001 ? 3 : 2)}`;
export const costOf = (c, sources, count = c.count) => { if (!c.now) return ''; if (c.now.can.free) return 'Free'; const p = priceOf(c.now.can, c.set, sources); return p === null ? '' : cash(p * count); };

// The gallery, in pages. When something changes it is read again as far as you had come.
export function usePictures(q, show) {
  const key = `${q}\n${show}`; const [s, set] = useState({}); const last = useRef(0); const now = useRef(s); now.current = s; const [busy, setBusy] = useState(false);
  const page = (before, limit = 40) => get(`studio/pictures?${new URLSearchParams({ ...(q && { q }), ...(show && { show }), ...(before && { before }), limit })}`);
  const reload = async () => { const turn = ++last.current; const want = now.current.key === key ? now.current.list.length : 0; try { let list = []; let next = null; do { const r = await page(next, Math.min(100, Math.max(40, want - list.length))); list = [...list, ...r.pictures]; next = r.next; } while (next && list.length < want); if (turn === last.current) set({ key, list, next }); } catch (error) { if (turn === last.current) set((o) => ({ ...o, error: o.key === key && o.list ? undefined : error, key })); } };
  const more = async () => { if (busy || !now.current.next || now.current.key !== key) return; const turn = last.current; setBusy(true); try { const r = await page(now.current.next); if (turn === last.current) set((o) => ({ ...o, next: r.next, list: [...o.list, ...r.pictures.filter((p) => !o.list.some((x) => x.id === p.id))] })); } catch { /* the button stays */ } setBusy(false); };
  useEffect(() => { reload(); }, [key]); return { list: s.key === key ? s.list : undefined, error: s.key === key ? s.error : undefined, next: s.next, busy, more, reload };
}
// The bytes of a saved picture. What only lives in this page is drawn again, because the page may not fetch it.
export async function bytesOf(p) { const u = full(p.id); if (u.startsWith('/')) { const r = await fetch(u); if (!r.ok) throw new Error('This picture is gone.'); return r.blob(); } const i = await picture(u); const c = sheet(i.naturalWidth, i.naturalHeight); pen(c).drawImage(i, 0, 0); return toFile(c, p.mime || 'image/png'); }
