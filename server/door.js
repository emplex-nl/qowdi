// The door through which Claude, Codex and OpenCode use the tools of Qowdi, as an MCP server. Behind it is the same way in as for any model: useTool and allow in agent.js.
// A door belongs to one program that answers in one chat for one agent. It is only open while that answer is being made.
// On this server the program comes in over http on this computer. On another computer it asks over the line it already talks through (MCP over ACP), so nothing is opened up for it.
// Protocol: https://modelcontextprotocol.io and https://agentclientprotocol.com
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { get } from './db.js';
import { fail } from './fail.js';

const doors = new Set(); const hash = (s) => createHash('sha256').update(String(s)).digest();
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']; const NEWEST = '2026-07-28'; // the last one is what comes over ACP
const BEAT = 15_000; // a sign of life while the user thinks about a question
const WAIT = 'wait_for_tool';
const text = (t, isError = false, image) => ({ content: [{ type: 'text', text: t }, ...(image ? [{ type: 'image', data: image.bytes.toString('base64'), mimeType: image.mime }] : [])], ...(isError && { isError }) });

// `patience` is how long the program waits for one tool, in ms. After that it gets a number to ask again with. 0 is as long as it takes.
export function makeDoor({ userId, threadId, agentId }) {
  const secret = randomBytes(32).toString('base64url'); let now = null; let line = Promise.resolve(); const running = new Map(); const late = new Map();
  const door = {
    name: `qowdi_${randomBytes(4).toString('hex')}`, id: randomUUID(), key: hash(secret), url: `http://127.0.0.1:${config.port}/api/door`, secret, names: new Set(), patience: 0,
    // Read from the database each time: a chat or an agent that is gone has no door any more.
    get live() { return !!now && !now.signal.aborted && !!get('SELECT 1 FROM threads t JOIN agents a ON a.user_id=t.user_id WHERE t.id=? AND t.user_id=? AND a.id=?', threadId, userId, agentId); },
    // `turn`: the signal of this answer, the tools, and what runs one
    open(turn) { now = turn; door.names = new Set([...turn.tools.map((t) => t.name), WAIT]); late.clear(); },
    close() { now = null; for (const c of running.values()) c.abort(); running.clear(); late.clear(); },
    settle: () => Promise.race([line, new Promise((ok) => { setTimeout(ok, 5000).unref(); })]), // what was running has written down how it ended
    drop() { door.close(); doors.delete(door); },
    async answer(m, { signal, modern = false } = {}) {
      const { patience } = door;
      const ok = (r) => ({ result: modern ? { resultType: 'complete', ...r } : r }); const no = (code, message) => ({ error: { code, message } });
      if (!door.live) return no(-32001, 'This answer is over.'); const p = m.params || {};
      if (m.method === 'initialize' && !modern) return ok({ protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'qowdi', version: '1' } });
      if (m.method === 'server/discover' && modern) return ok({ ttlMs: 0, cacheScope: 'private', supportedVersions: [NEWEST], capabilities: { tools: {} } });
      if (m.method === 'ping') return ok({});
      if (m.method === 'notifications/cancelled') { running.get(p.requestId)?.abort(); return ok({}); }
      if (m.method === 'tools/list') return ok({ ...(modern && { ttlMs: 0, cacheScope: 'private' }), tools: [...now.tools.map((t) => ({ name: t.name, description: t.about, inputSchema: t.schema })), ...(patience ? [{ name: WAIT, description: 'Wait on for a tool that was not finished yet, such as one the user still has to allow.', inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The id from the earlier answer' } }, required: ['id'] } }] : [])] });
      if (m.method !== 'tools/call') return no(-32601, 'Not available');
      const args = p.arguments && typeof p.arguments === 'object' ? p.arguments : {}; let work;
      if (p.name === WAIT) { work = late.get(String(args.id)); if (!work) return ok(text('There is nothing to wait for with that id.', true)); }
      else {
        if (!now.tools.some((t) => t.name === p.name)) return no(-32602, 'There is no such tool.');
        // One at a time, in the order they were asked, as with any model.
        const own = new AbortController(); const key = m.id ?? own; running.set(key, own); const turn = now; const both = AbortSignal.any([turn.signal, own.signal, ...(signal ? [signal] : [])]);
        work = line = line.then(async () => { if (now !== turn || both.aborted) return { text: 'Stopped.', failed: true }; try { return await turn.use(p.name, args, both); } catch (e) { return { text: e.message, failed: true }; } }).finally(() => running.delete(key));
      }
      const r = await soon(work, patience); if (!door.live) return no(-32001, 'This answer is over.');
      if (r) { if (p.name === WAIT) late.delete(String(args.id)); return ok(text(r.text, r.failed, r.image)); }
      const id = p.name === WAIT ? String(args.id) : randomBytes(4).toString('hex'); late.set(id, work);
      return ok(text(`Not finished yet. It may be waiting for the user. Call ${WAIT} with id "${id}" now and go on when you have the result. Do not call ${p.name === WAIT ? 'the tool' : p.name} again for this.`));
    },
  };
  doors.add(door); return door;
}
const soon = (work, ms) => { if (!ms) return work; let t; return Promise.race([work, new Promise((ok) => { t = setTimeout(ok, ms, null); })]).finally(() => clearTimeout(t)); };

const shut = (c) => { c.res.setHeader('Allow', 'POST'); fail(405, 'That method is not allowed here.'); };
export const doorApi = {
  // No 401 here: that would send the program looking for a way to sign in.
  async 'POST /api/door'(c) {
    const key = hash(/^Bearer (\S+)$/.exec(c.req.headers.authorization || '')?.[1] || ''); let door; for (const d of doors) if (timingSafeEqual(d.key, key)) door = d;
    if (!c.home || c.req.headers.origin || !door?.live) fail(403, 'This door is closed.');
    const m = await c.json(4_000_000); if (typeof m.method !== 'string') return c.res.writeHead(202).end();
    if (m.id === undefined || m.id === null) { await door.answer(m); return c.res.writeHead(202).end(); }
    const out = (r) => ({ jsonrpc: '2.0', id: m.id, ...r });
    if (m.method !== 'tools/call' || !/text\/event-stream/.test(c.req.headers.accept || '')) return c.send(200, out(await door.answer(m, { signal: c.signal })));
    // A question to the user can take a while, so the answer begins at once and shows that it is still there.
    c.res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); c.res.write(': here\n\n'); const say = (d) => c.res.write(`event: message\ndata: ${JSON.stringify(d)}\n\n`); let n = 0; const token = m.params?._meta?.progressToken;
    const beat = setInterval(() => token === undefined ? c.res.write(': here\n\n') : say({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, progress: ++n } }), BEAT);
    try { say(out(await door.answer(m, { signal: c.signal }))); } finally { clearInterval(beat); } c.res.end();
  },
  'GET /api/door': shut, 'DELETE /api/door': shut,
};
// A request that came over the line to another computer. It names the door, and only the one of this program counts.
export async function overLine(door, p = {}) {
  if (!door || p.serverId !== door.id) return { error: { code: -32002, message: 'There is no such server.' } };
  return { result: await door.answer({ id: p.requestId, method: p.method, params: p.params }, { modern: true }) };
}
