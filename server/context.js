// What an agent has in mind in a chat, and what its answers took: for the plugin "Context and details". Without the plugin this answers nothing.
import { busy, tidy, weigh } from './agent.js';
import { emit } from './bus.js';
import { answers } from './coders.js';
import { all, get, parse } from './db.js';
import { fail } from './fail.js';
import { fileOf } from './files.js';
import { hasPlugin } from './plugins.js';

const SHOWN = 30; // Answers in the list. The totals are about all of them.
const sum = (l) => l.length ? l.reduce((n, x) => n + x, 0) : null; const known = (l) => l.filter((x) => Number.isFinite(x));
// What is not known stays null, so it is never shown as zero.
function answerOf(m, ask) {
  const d = parse(m.data); const steps = d.steps || []; const use = steps.map((s) => s.use).filter((u) => u?.in || u?.out); const wrote = use.filter((u) => u.out > 4 && u.ms - u.first > 50);
  const time = sum(wrote.map((u) => u.ms - u.first)); const at = use.at(-1);
  return { id: m.id, created: m.created, ask, model: at?.model || d.partner?.model || '', engine: at?.engine || d.partner?.kind || '', ms: d.took ?? null, in: sum(known(use.map((u) => u.in))), out: sum(known(use.map((u) => u.out))), cost: at?.engine === 'local' ? null : sum(known(use.map((u) => u.cost))), speed: time ? Math.round(sum(wrote.map((u) => u.out)) / time * 1000 * 10) / 10 : null,
    state: d.error ? 'failed' : d.stopped ? 'stopped' : '', tools: steps.flatMap((s) => s.calls || []).map((c) => ({ id: c.id, title: c.title, status: c.status, ms: c.ms ?? null })) };
}
function filesOf(userId, rows) {
  const seen = new Map(); for (const m of rows) { const d = parse(m.data); for (const f of m.role === 'user' ? d.files || [] : (d.steps || []).flatMap((s) => s.calls || []).flatMap((c) => c.files || [])) if (f?.id && !seen.has(f.id)) seen.set(f.id, m.role === 'user' ? 'you' : 'agent'); }
  return [...seen].map(([id, from]) => { const f = fileOf(userId, id); return f && { id, name: f.name, mime: f.mime, size: f.size, from }; }).filter(Boolean);
}
// A model counts in tokens, we know characters. How many go into a token follows from the last answer of the same model, where it counted itself.
const USUAL = 0.28; const per = (rows, now) => { const u = rows.filter((m) => m.role === 'assistant').flatMap((m) => parse(m.data).steps || []).map((s) => s.use).findLast((x) => x?.in && x.sent && x.model === now.model && x.engine === now.engine); const r = u ? u.in / u.sent : 0; return r > 0.1 && r < 1 ? { rate: r, counted: u.in } : { rate: USUAL, counted: null }; };
async function fullness(t, agent, rows) {
  const by = answers(t).split('@')[0];
  // Claude, Codex and OpenCode keep their own memory. We only know what they tell.
  if (by) { const d = rows.filter((m) => m.role === 'assistant').map((m) => parse(m.data)).findLast((x) => x.partner); const mine = d?.partner.kind === by ? d : null; const c = mine?.context; return { partner: true, engine: by, model: mine?.partner.model || '', used: c?.used ?? null, limit: c?.size ?? null, spent: c?.cost ?? null, asked: !!mine, parts: [], notes: '', canTidy: false }; }
  const w = await weigh(t, agent); const { rate, counted } = per(rows, w); const parts = Object.entries(w.parts).map(([id, n]) => ({ id, tokens: Math.round(n * rate) })).filter((p) => p.tokens > 0);
  return { partner: false, engine: w.engine, model: w.model, used: sum(parts.map((p) => p.tokens)) || 0, limit: w.limit, counted, parts, notes: t.summary || '', notesAt: Math.round(w.notesAt * rate), canTidy: w.old > 0 };
}

const mine = (c) => { if (!hasPlugin(c.user.id, 'context')) fail(404, 'Add "Context and details" under Plugins first.'); return get("SELECT * FROM threads WHERE id=? AND user_id=? AND kind IN ('chat','code')", c.params.id, c.user.id) || fail(404, 'That does not exist any more.'); };
const agentOf = (t) => get('SELECT * FROM agents WHERE id=?', t.agent_id);
export const contextApi = {
  async 'GET /api/threads/:id/context'(c) {
    const t = mine(c); const rows = all('SELECT * FROM messages WHERE thread_id=? ORDER BY id', t.id); let ask = ''; const list = [];
    const writing = busy(t.id) ? rows.findLast((m) => m.role === 'assistant')?.id : 0; // That answer is not done yet.
    for (const m of rows) if (m.id === writing && parse(m.data).took === undefined) continue; else if (m.role === 'user') ask = m.content.slice(0, 120); else if (m.content || parse(m.data).steps?.length || parse(m.data).error) { list.push(answerOf(m, ask)); ask = ''; }
    c.send(200, { ...await fullness(t, agentOf(t), rows), answers: list.slice(-SHOWN).reverse(), totals: { answers: list.length, ms: sum(known(list.map((a) => a.ms))), in: sum(known(list.map((a) => a.in))), out: sum(known(list.map((a) => a.out))), cost: sum(known(list.map((a) => a.cost))) }, files: filesOf(c.user.id, rows) });
  },
  async 'POST /api/threads/:id/context/notes'(c) {
    const t = mine(c); if (answers(t)) fail(409, 'It looks after its own memory here.');
    if (get('SELECT COUNT(*) AS n FROM messages WHERE thread_id=? AND id>?', t.id, t.summary_upto).n <= 4) fail(409, 'This chat is still short. There is nothing to turn into notes yet.');
    await tidy(t, agentOf(t)); emit(c.user.id, 'changed', { what: 'context', threadId: t.id }); c.send(200, { ok: true });
  },
};
