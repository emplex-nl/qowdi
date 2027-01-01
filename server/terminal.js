// The terminal next to a code session. One shell per session, on the computer the project is on. It goes on when you look away.
import { fail } from './fail.js';

const open = new Map(); const KEEP = 200_000; const IDLE = 60 * 60_000; const MAX = 8;
const size = (b) => ({ cols: Math.min(500, Math.max(20, Number(b?.cols) || 80)), rows: Math.min(300, Math.max(5, Number(b?.rows) || 24)) });
export function closeTerminal(id) { const t = open.get(id); if (!t) return; open.delete(id); t.shell?.halt(); for (const v of t.views) v.end(); }
export const closeTerminals = () => { for (const id of [...open.keys()]) closeTerminal(id); };
setInterval(() => { for (const [id, t] of open) if (!t.views.size && Date.now() - t.used > IDLE) closeTerminal(id); }, 60_000).unref();

// Shows what was on the screen and then everything that comes, until the shell ends or the viewer leaves.
export async function watchTerminal(id, hands, at, view) {
  let t = open.get(id);
  if (!t) {
    if (open.size >= MAX) { const old = [...open].filter(([, x]) => !x.views.size).sort((a, b) => a[1].used - b[1].used)[0]; if (!old) fail(429, 'Close another terminal first.'); closeTerminal(old[0]); }
    t = { past: '', views: new Set(), used: Date.now() }; open.set(id, t);
    const log = (s) => { t.past = (t.past + s).slice(-KEEP); for (const v of t.views) v.write(s); }; const exit = () => { if (open.get(id) === t) open.delete(id); t.shell = null; t.over = true; for (const v of t.views) v.end(); };
    t.ready = (async () => { const shell = await (await hands()).terminal(size(at), { log, exit }); if (open.get(id) !== t && !t.over) return shell.halt(); if (!t.over) t.shell = shell; })(); t.ready.catch(() => { if (open.get(id) === t) open.delete(id); });
  }
  await t.ready; t.shell?.size(size(at)); if (view.gone()) { t.used = Date.now(); return; }
  view.begin(); if (t.past) view.write(t.past); if (t.over || open.get(id) !== t) return view.end(); t.views.add(view); return () => { t.views.delete(view); t.used = Date.now(); };
}
export function typeIn(id, b) { const t = open.get(id); if (!t?.shell) fail(409, 'This terminal has ended.'); t.used = Date.now(); if (typeof b.text === 'string') t.shell.feed(b.text.slice(0, 200_000)); if (b.cols) t.shell.size(size(b)); }
