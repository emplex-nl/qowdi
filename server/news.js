// What the sidebar shows at each chat: who is working, who waits for you, and which answers you have not read yet.
import { emit } from './bus.js';
import { all, get, run } from './db.js';
import { fail } from './fail.js';

// An answer that is ready is news until someone looks at it, on any device. Only chats and sessions are kept this way: plans and long tasks report in Tasks.
export function tellNews(userId, threadId, news) {
  const r = run("UPDATE threads SET news=? WHERE id=? AND news<>? AND kind IN ('chat','code')", news, threadId, news);
  emit(userId, 'changed', { what: 'news', threadId }); return !!r.changes;
}

export const newsApi = (busy) => ({
  'GET /api/news'(c) {
    const asks = new Set(all("SELECT thread_id FROM approvals WHERE user_id=? AND status='waiting' UNION SELECT thread_id FROM goals WHERE user_id=? AND status='blocked'", c.user.id, c.user.id).map((x) => x.thread_id)); const on = busy().filter((x) => !asks.has(x)); const marks = (l) => l.map(() => '?').join(',') || "''";
    const rows = all(`SELECT t.id,t.kind,t.project,t.page,t.news,t.updated,t.agent_id,a.plain,(SELECT id FROM goals WHERE thread_id=t.id) task FROM threads t JOIN agents a ON a.id=t.agent_id WHERE t.user_id=? AND t.automation='' AND t.kind<>'quiet' AND (t.news<>'' OR t.id IN (${marks([...asks])}) OR t.id IN (${marks(on)})) ORDER BY t.updated DESC`, c.user.id, ...asks, ...on);
    c.send(200, rows.map((t) => ({ id: t.id, kind: t.kind, agentId: t.plain ? '' : t.agent_id, project: t.project, ...(t.page && { page: t.page }), ...(t.task && { task: t.task }), updated: t.updated, state: asks.has(t.id) ? 'needs' : on.includes(t.id) ? 'working' : t.news })));
  },
  'POST /api/threads/:id/seen'(c) { const t = get('SELECT id,news FROM threads WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'That does not exist any more.'); if (t.news) tellNews(c.user.id, t.id, ''); c.send(200, { ok: true }); },
});
