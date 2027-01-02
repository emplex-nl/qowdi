// Your garden on the server: read once, save a moment after each change, and put both together when another device saved in between.
import { fresh, merge, migrate } from './rules.js';
const copy = (o) => JSON.parse(JSON.stringify(o));
export function createKeep({ api, listen, wait = 1500 }) {
  let s = null, base = null, rev = 0, dirty = false, saving = null, timer = 0, dead = false, trouble = ''; const subs = new Set(); const tell = () => subs.forEach((f) => f());
  const later = (ms = wait) => { if (dead) return; clearTimeout(timer); timer = setTimeout(save, ms); };
  const take = (r) => { const theirs = r.state ? migrate(r.state) : fresh(); s = dirty && base && r.state ? merge(base, s, theirs) : theirs; base = copy(theirs); rev = r.rev; tell(); };
  async function save() {
    clearTimeout(timer); timer = 0; if (!dirty || !s) return; if (saving) return later(300); const sent = copy(s); dirty = false;
    saving = (async () => { try { const r = await api.put({ rev, state: sent }); rev = r.rev; base = sent; if (trouble) { trouble = ''; tell(); } }
      catch (e) { dirty = true; if (e.status === 409) { const r = await api.get().catch(() => null); if (r && r.rev !== rev) { take(r); later(50); return; } } if (dead) return; trouble = e.status === 409 ? e.message : 'Not saved yet. The garden keeps trying.'; tell(); later(8000); } })(); await saving; saving = null;
  }
  const stop = listen?.('changed', async (e) => { if (dead || e.what !== 'garden' && e.what !== 'all' || e.rev <= rev) return; if (saving) await saving; if (e.rev <= rev) return; const r = await api.get().catch(() => null); if (r && !dead && !saving && r.rev > rev) { if (!r.state) dirty = false; take(r); } });
  return { get state() { return s; }, get trouble() { return trouble; }, async load() { take(await api.get()); }, sub(f) { subs.add(f); return () => subs.delete(f); },
    // Every action works on a copy, so a half finished one never stays behind and React sees something new
    act(f) { if (!s) return { ok: false }; const d = copy(s); const r = f(d) || { ok: true }; if (r.ok) { s = d; dirty = true; tell(); later(); } return r; },
    flush() { if (!dirty || !s) return; if (saving) { saving.then(() => this.flush()); return; } clearTimeout(timer); dirty = false; const sent = copy(s); api.put({ rev, state: sent }, { keepalive: true }).then((r) => { rev = r.rev; base = sent; }, async (e) => { dirty = true; if (!dead) return later(3000); const r = e.status === 409 && await api.get().catch(() => null); if (r?.state) api.put({ rev: r.rev, state: merge(base, sent, migrate(r.state)) }, { keepalive: true }).catch(() => {}); }); },
    async reset() { clearTimeout(timer); if (saving) await saving; dirty = false; const r = await api.del(); rev = r.rev; s = fresh(); base = copy(s); tell(); }, close() { dead = true; clearTimeout(timer); stop?.(); subs.clear(); } };
}
