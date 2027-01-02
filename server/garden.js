// The garden: one small saved game per user, and how the agents are doing. What is said in a chat never comes near it: only a name, a look and a kind of state leave this file.
import { doing, busyThreads } from './agent.js';
import { cleanLook } from './agents.js';
import { emit } from './bus.js';
import { all, get, parse, run } from './db.js';
import { fail } from './fail.js';
import { hasPlugin } from './plugins.js';

export const VERSION = 1, MOST = 48_000; const key = (userId) => `garden:${userId}`;
// What another kind of face is drawn from, and nothing else of it
const faceOf = (l) => { const { about, portrait, ...face } = cleanLook(l); return face; };
const obj = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const int = (v, max, min = 0) => Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : min;
const word = (v) => typeof v === 'string' && /^[a-z][a-z0-9]{0,11}$/.test(v) ? v : ''; const day = (v) => /^\d{4}-\d\d-\d\d$/.test(v) ? v : '';
const counts = (v, max = 999) => Object.fromEntries(Object.entries(obj(v)).filter(([k, n]) => word(k) && n >= 1).slice(0, 120).map(([k, n]) => [k, int(n, max)]));
// Keeps what belongs in a garden and drops all the rest. There is no place for free text: words are short ids, agents are ones you have.
export function cleanGarden(s, agents) {
  s = obj(s); if (!(s.v >= 1)) fail(400, 'This is not a garden.'); if (s.v > VERSION) fail(409, 'This garden was saved by a newer version.'); const T = 8e12; const mine = new Set(agents); const d = obj(s.day); const me = obj(s.me);
  return { v: VERSION, made: int(s.made, T), coins: int(s.coins, 9_999_999), xp: int(s.xp, 9_999_999), seeds: counts(s.seeds), bag: counts(s.bag), stock: counts(s.stock),
    plots: Object.fromEntries(Object.entries(obj(s.plots)).filter(([k, p]) => /^(b[0-3]([0-9]|1[01])|g[0]\d)$/.test(k) && word(p?.c)).map(([k, p]) => [k, { c: p.c, g: int(p.g, T), t: int(p.t, T), w: int(p.w, T) }])),
    trees: Object.fromEntries(Object.entries(obj(s.trees)).filter(([k]) => /^[tgh]\d$/.test(k)).map(([k, t]) => [k, int(t, T)])),
    decor: (Array.isArray(s.decor) ? s.decor : []).filter((x) => Array.isArray(x) && word(x[0])).slice(0, 150).map(([k, x, y]) => [k, int(x, 99), int(y, 99)]), up: counts(s.up, 9),
    book: Object.fromEntries(Object.entries(obj(s.book)).filter(([k, v]) => word(k) && Array.isArray(v)).slice(0, 200).map(([k, v]) => [k, [int(v[0], 99_999, 1), int(v[1], T)]])),
    friends: Object.fromEntries(Object.entries(obj(s.friends)).filter(([k]) => mine.has(k)).map(([k, f]) => [k, { p: int(f?.p, 9999), hi: day(f?.hi), gift: day(f?.gift) }])),
    day: day(d.d) ? { d: d.d, gift: d.gift ? 1 : 0, finds: (Array.isArray(d.finds) ? d.finds : []).slice(0, 9).map((n) => int(n, 9)), games: counts(d.games, 99), orders: (Array.isArray(d.orders) ? d.orders : []).filter((o) => Array.isArray(o) && mine.has(o[0]) && word(o[1])).slice(0, 5).map((o) => [o[0], o[1], int(o[2], 99, 1), o[3] ? 1 : 0]) } : {},
    me: { hat: word(me.hat), shirt: word(me.shirt), skin: int(me.skin, 9), hair: word(me.hair) }, south: s.south === true, told: int(s.told, 99), photos: int(s.photos, 99_999) };
}
// The kind of work, from the name of the tool. Something unknown is just work.
const KINDS = [['picture', /image|picture|photo/], ['mail', /mail/], ['browse', /browser|navigate|click/], ['plan', /plan|todo|goal|watch|remember|recall|forget|skill|task|calendar|board/], ['talk', /teammate|hand_over/], ['research', /web|search_web|research/], ['code', /command|bash|shell|exec|_app|app_|terminal|control/], ['write', /write|edit|patch/], ['read', /read|list|find|search|grep|glob/]];
export const kindOf = (tool) => !tool ? 'talk' : KINDS.find(([, r]) => r.test(String(tool).toLowerCase()))?.[0] || 'work';
const mineOf = (c) => { if (!hasPlugin(c.user.id, 'garden')) fail(404, 'The garden is not switched on.'); return c.user.id; };
const saved = (userId) => parse(get('SELECT value FROM kv WHERE key=?', key(userId))?.value || 'null', null) || { rev: 0, state: null };
const agentsOf = (userId) => all('SELECT id,name,look FROM agents WHERE user_id=? AND plain=0 ORDER BY created', userId);
const keep = (userId, v) => { run('INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key(userId), JSON.stringify(v)); emit(userId, 'changed', { what: 'garden', rev: v.rev }); };

export function lifeOf(userId) {
  const per = (sql) => new Map(all(sql, userId).map((r) => [r.agent_id, r])); const busy = new Map();
  for (const id of busyThreads()) { const t = get('SELECT agent_id,kind,automation FROM threads WHERE id=? AND user_id=?', id, userId); if (t) busy.set(t.agent_id, { id, kind: t.kind, automation: !!t.automation, doing: kindOf(doing(id)) }); }
  const asks = per("SELECT a.agent_id, a.thread_id, t.kind, t.automation FROM approvals a JOIN threads t ON t.id=a.thread_id WHERE a.user_id=? AND a.status='waiting' ORDER BY a.created DESC"); const last = per("SELECT agent_id, id thread_id, kind, MAX(updated) FROM threads WHERE user_id=? AND automation='' GROUP BY agent_id");
  const news = per('SELECT agent_id, COUNT(*) n FROM feed WHERE user_id=? AND seen=0 GROUP BY agent_id'); const goals = per("SELECT agent_id, COUNT(*) n FROM goals WHERE user_id=? AND status='working' GROUP BY agent_id");
  const plans = per('SELECT agent_id, COUNT(*) n, MIN(next) next FROM schedules WHERE user_id=? AND enabled=1 GROUP BY agent_id'); const worked = per("SELECT t.agent_id, COUNT(*) n FROM messages m JOIN threads t ON t.id=m.thread_id WHERE t.user_id=? AND m.role='user' GROUP BY t.agent_id");
  return agentsOf(userId).map((a) => { const l = obj(parse(a.look)); const b = busy.get(a.id); const q = asks.get(a.id); const t = q || (b && { thread_id: b.id, kind: b.kind, automation: b.automation }) || last.get(a.id);
    return { id: a.id, name: a.name, shape: word(l.shape) || 'lobot', color: word(l.color) || 'geekblue', ...(l.kind && { look: faceOf(l) }), waiting: !!q, busy: b?.doing || '', unread: news.get(a.id)?.n || 0, goals: goals.get(a.id)?.n || 0, plans: plans.get(a.id)?.n || 0, next: plans.get(a.id)?.next || 0, worked: worked.get(a.id)?.n || 0, open: t ? t.automation ? '/code/automations' : `/${t.kind === 'code' ? 'code' : 'chat'}/${t.thread_id}` : `/chat/new/${a.id}` }; });
}

export const gardenApi = {
  'GET /api/garden': (c) => c.send(200, saved(mineOf(c))),
  'GET /api/garden/life': (c) => c.send(200, lifeOf(mineOf(c))),
  // Saving says which version it was made from. Did another device save in between, then it gets that one back and puts both together.
  async 'PUT /api/garden'(c) { const userId = mineOf(c); const b = await c.json(MOST); const was = saved(userId); if (b.rev !== was.rev) return c.send(409, { ...was, error: 'The garden was changed on another device.' }); const state = cleanGarden(b.state, agentsOf(userId).map((a) => a.id)); const v = { rev: was.rev + 1, state }; keep(userId, v); c.send(200, { rev: v.rev }); },
  'DELETE /api/garden': (c) => { const userId = mineOf(c); const rev = saved(userId).rev + 1; keep(userId, { rev, state: null }); c.send(200, { rev }); },
};
