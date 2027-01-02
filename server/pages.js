// Pages: documents the user and the agents write together. The text is plain Markdown. Every change is kept as a version, so what an agent did can be seen and taken back.
import { all, get, id, insert, now, run, update } from './db.js';
import { emit } from './bus.js';
import { stopTurn } from './agent.js';
import { fail } from './fail.js';
import { merge } from './merge.js';
import { hasPlugin } from './plugins.js';
import { dropTask } from './tasks.js';

run("CREATE TABLE IF NOT EXISTS pages(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 1, by TEXT NOT NULL DEFAULT 'me', created INTEGER NOT NULL, updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)");
run("CREATE TABLE IF NOT EXISTS page_versions(id INTEGER PRIMARY KEY AUTOINCREMENT, page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE, user_id TEXT NOT NULL, title TEXT NOT NULL, icon TEXT NOT NULL, body TEXT NOT NULL, rev INTEGER NOT NULL, who TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', undone INTEGER NOT NULL DEFAULT 0, thread_id TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL)");
run('CREATE INDEX IF NOT EXISTS pages_of ON pages(user_id,deleted,updated)'); run('CREATE INDEX IF NOT EXISTS versions_of ON page_versions(page_id,id)');

export const MOST = 500_000; const PAGES = 5000; const KEEP = 200; const ROOM = 10_000_000; const SITTING = 10 * 60_000; const MONTH = 30 * 86400_000;
const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max); const short = (s, n = 60) => { s = line(s, 400); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const icon = (v) => { const s = String(v ?? '').trim(); return s.length <= 32 && /^\p{RGI_Emoji}$/v.test(s) ? s : ''; };
const body = (v) => { if (typeof v !== 'string') fail(400, 'A page needs text.'); const s = v.replace(/\r\n?/g, '\n').replaceAll('\0', ''); if (s.length > MOST) fail(413, 'This page is too long. Split it into more pages.'); return s; };
const changed = (p, more) => emit(p.user_id, 'changed', { what: 'pages', page: p.id, ...more });
const nameOf = (who) => who === 'me' ? 'You' : get('SELECT name FROM agents WHERE id=? AND plain=0', who)?.name || 'Qowdi';
const plain = (s) => s.replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, (m, t) => m[0] === '!' ? '' : t).replace(/^[\s>]*(?:#{1,6}\s|[-*+]\s(?:\[[ xX]\]\s)?|\d+[.)]\s|`{3,}.*$|\|?[\s:|-]+$)/gm, '').replace(/\\([^\w\s])/g, '$1').replace(/[*_`~|]/g, '').replace(/\s+/g, ' ').trim();
const row = (p) => ({ id: p.id, title: p.title, icon: p.icon, text: plain(p.body.slice(0, 1200)).slice(0, 200), by: p.by, byName: nameOf(p.by), updated: p.updated, ...(p.deleted && { deleted: p.deleted }) });
const view = (p) => ({ id: p.id, title: p.title, icon: p.icon, body: p.body, rev: p.rev, by: p.by, byName: nameOf(p.by), created: p.created, updated: p.updated, deleted: p.deleted });
const beforeOf = (v) => get('SELECT * FROM page_versions WHERE page_id=? AND id<? ORDER BY id DESC LIMIT 1', v.page_id, v.id);

// Typing for a while is one version. What an agent does, and what is brought back, always stands on its own.
function keep(p, who, { note = '', thread = '' } = {}) {
  const last = get('SELECT id,who,note,created FROM page_versions WHERE page_id=? ORDER BY id DESC LIMIT 1', p.id); const v = { title: p.title, icon: p.icon, body: p.body, rev: p.rev, updated: now() };
  if (last && who === 'me' && last.who === 'me' && !note && !last.note && now() - last.created < SITTING) { update('page_versions', last.id, v); return last.id; }
  const key = Number(insert('page_versions', { page_id: p.id, user_id: p.user_id, ...v, who, note, thread_id: thread, created: now() }).lastInsertRowid); let size = 0;
  for (const [i, old] of all('SELECT id,length(body) n FROM page_versions WHERE page_id=? ORDER BY id DESC', p.id).entries()) { size += old.n; if (i > 1 && (i >= KEEP || size > ROOM)) { run('DELETE FROM page_versions WHERE page_id=? AND id<=?', p.id, old.id); break; } }
  return key;
}
function write(p, b, who, how) {
  const next = { title: b.title === undefined ? p.title : line(b.title, 200), icon: b.icon === undefined ? p.icon : icon(b.icon), body: b.body === undefined ? p.body : body(b.body) };
  if (next.title === p.title && next.icon === p.icon && next.body === p.body) return { page: p, version: 0 };
  update('pages', p.id, { ...next, rev: p.rev + 1, by: who, updated: now() }); const page = get('SELECT * FROM pages WHERE id=?', p.id); const version = keep(page, who, how);
  changed(page, { rev: page.rev, by: who }); return { page, version };
}
function make(userId, b, who, how) {
  if (get('SELECT COUNT(*) n FROM pages WHERE user_id=?', userId).n >= PAGES) fail(400, 'There is no room for more pages. Delete some first.');
  const key = id(); insert('pages', { id: key, user_id: userId, title: line(b.title, 200), icon: icon(b.icon), body: body(b.body ?? ''), by: who, created: now(), updated: now() });
  const page = get('SELECT * FROM pages WHERE id=?', key); const version = keep(page, who, how); changed(page, { rev: 1, by: who }); return { page, version };
}
const again = (v) => line(v, 190) && `${line(v, 190)} (copy)`;
// A chat next to a page goes with it.
function erase(p) { for (const t of all('SELECT id FROM threads WHERE page=? AND user_id=?', p.id, p.user_id)) { stopTurn(t.id); dropTask(t.id); run('DELETE FROM threads WHERE id=?', t.id); } run('DELETE FROM pages WHERE id=?', p.id); changed(p); }
const sweep = () => { for (const p of all('SELECT id,user_id FROM pages WHERE deleted>0 AND deleted<?', now() - MONTH)) erase(p); };
setInterval(sweep, 6 * 3600_000).unref();

const on = (fn) => (c) => { if (!hasPlugin(c.user.id, 'pages')) fail(404, 'Pages is off. You can turn it on under Plugins.'); return fn(c); };
const own = (c) => get('SELECT * FROM pages WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'That page does not exist any more.');
const here = (c) => { const p = own(c); if (p.deleted) fail(410, 'This page is deleted. Bring it back first.'); return p; };
const versionOf = (p, key) => get('SELECT * FROM page_versions WHERE id=? AND page_id=?', Number(key) || 0, p.id) || fail(404, 'That version is not kept any more.');
const told = (v) => ({ id: v.id, who: v.who, name: nameOf(v.who), note: v.note, undone: !!v.undone, rev: v.rev, title: v.title, icon: v.icon, created: v.created, updated: v.updated });

export const pagesApi = {
  'GET /api/pages': on((c) => {
    const q = line(c.query.get('q'), 100); const gone = c.query.get('deleted') ? 1 : 0; if (gone) sweep();
    c.send(200, all(`SELECT id,title,icon,substr(body,1,1200) body,by,updated,deleted FROM pages WHERE user_id=? AND (deleted>0)=? ${q ? 'AND (instr(lower(title),lower(?))>0 OR instr(lower(body),lower(?))>0)' : ''} ORDER BY updated DESC LIMIT 1000`, c.user.id, gone, ...(q ? [q, q] : [])).map(row));
  }),
  'POST /api/pages': on(async (c) => { const b = await c.json(4_000_000); c.send(200, view(make(c.user.id, b, 'me').page)); }),
  'GET /api/pages/:id': on((c) => c.send(200, view(own(c)))),
  // Saving says which version it was made from. Did somebody else write in between, then the app puts both together and tries again.
  'PUT /api/pages/:id': on(async (c) => { const b = await c.json(4_000_000); const p = here(c); if (b.rev !== p.rev) return c.send(409, { error: 'This page was changed in another place.' }); c.send(200, { rev: write(p, b, 'me').page.rev }); }),
  'POST /api/pages/:id/copy': on((c) => { const p = here(c); c.send(200, view(make(c.user.id, { title: again(p.title), icon: p.icon, body: p.body }, 'me').page)); }),
  // Away for a month first, and only then for good.
  // A new page that was left without a word leaves nothing behind.
  'DELETE /api/pages/:id': on((c) => { const p = own(c); if (c.query.get('empty')) { const used = p.rev > 1 || p.title || p.body || p.icon || get('SELECT 1 FROM threads WHERE page=?', p.id); if (!used) erase(p); return c.send(200, { ok: !used }); } if (p.deleted) erase(p); else { update('pages', p.id, { deleted: now() }); changed(p, { deleted: true }); } c.send(200, { ok: true }); }),
  'POST /api/pages/:id/back': on((c) => { const p = own(c); update('pages', p.id, { deleted: 0 }); changed(p); c.send(200, { ok: true }); }),
  'GET /api/pages/:id/versions': on((c) => c.send(200, all('SELECT id,who,note,undone,rev,title,icon,created,updated FROM page_versions WHERE page_id=? ORDER BY id DESC', own(c).id).map(told))),
  'GET /api/pages/:id/versions/:v': on((c) => { const p = own(c); const v = versionOf(p, c.params.v); const was = beforeOf(v); c.send(200, { ...told(v), body: v.body, before: was && { title: was.title, icon: was.icon, body: was.body } }); }),
  'POST /api/pages/:id/versions/:v/restore': on((c) => { const p = here(c); const v = versionOf(p, c.params.v); c.send(200, view(write(p, v, 'me', { note: 'restore' }).page)); }),
  // Takes back what these versions did, and leaves everything that was written since.
  'POST /api/pages/:id/undo': on(async (c) => {
    const b = await c.json(); const p = here(c); const list = [...new Set(Array.isArray(b.versions) ? b.versions.slice(0, 50).map(Number) : [])].sort((x, y) => y - x).map((v) => versionOf(p, v)).filter((v) => !v.undone); if (!list.length) fail(400, 'There is nothing to undo.');
    const to = { title: p.title, icon: p.icon, body: p.body };
    for (const v of list) {
      const was = beforeOf(v) || fail(409, 'What was there before is not kept any more.'); const text = merge(v.body, was.body, to.body);
      if (text === null) fail(409, 'This part was changed again since. Choose an earlier version in the history.');
      to.body = text; for (const k of ['title', 'icon']) if (to[k] === v[k]) to[k] = was[k];
    }
    const done = write(p, to, 'me', { note: 'undo' }); for (const v of list) update('page_versions', v.id, { undone: 1 }); changed(done.page, { rev: done.page.rev, by: 'me', undone: list.map((v) => v.id) }); c.send(200, view(done.page));
  }),
  'GET /api/pages/:id/chat': on((c) => { const p = own(c); const a = get(`SELECT id FROM agents WHERE user_id=? AND ${c.query.get('agent') ? 'id=?' : 'plain=1'}`, c.user.id, ...(c.query.get('agent') ? [c.query.get('agent')] : [])); c.send(200, { id: a && get('SELECT id FROM threads WHERE page=? AND agent_id=? AND user_id=? ORDER BY created DESC LIMIT 1', p.id, a.id, c.user.id)?.id || '' }); }),
};
// A chat can only be next to a page of the same person.
export const pageFor = (userId, key) => { const p = hasPlugin(userId, 'pages') && get('SELECT id FROM pages WHERE id=? AND user_id=? AND deleted=0', String(key), userId); return p ? p.id : fail(404, 'That page does not exist any more.'); };
// What the user has open and selected while they write to an agent
export const pageNote = (userId, b) => { const p = b && hasPlugin(userId, 'pages') && get('SELECT id,title FROM pages WHERE id=? AND user_id=? AND deleted=0', String(b.id), userId); return p ? { id: p.id, title: p.title, ...(typeof b.text === 'string' && b.text.trim() && { text: b.text.slice(0, 8000) }) } : null; };

export const PAGES_LINE = 'The user has Pages here: documents that you and the user both read and write. When the user asks for a text to keep or to work on further, such as a letter, a plan, notes or a report, make it with page_create and say in one sentence what you made, instead of writing it out in the chat. Change an existing page with page_edit, only the part it is about. Everything you change is shown, and the user can undo it.';
const S = (description, extra) => ({ type: 'string', description, ...extra }); const schema = (properties, required = []) => ({ type: 'object', properties, required });
const seen = new Map(); // which version of a page this chat knows, so nobody writes over what it never read
const know = (c, p) => { const k = `${c.thread.id}:${p.id}`; seen.delete(k); seen.set(k, p.rev); if (seen.size > 2000) seen.delete(seen.keys().next().value); };
const mine = (c, key) => get('SELECT * FROM pages WHERE id=? AND user_id=? AND deleted=0', String(key || c.thread.page || '').replace(/[[\]\s]/g, ''), c.agent.user_id) || (() => { throw new Error('There is no page with that id. Use page_list to find it.'); })();
const called = (c, key) => `“${short(mine(c, key).title) || 'Untitled'}”`; const md = (v) => String(v ?? '').replace(/\r\n?/g, '\n');
const PAGE = S('Page id. Left out: the page the user has open next to this chat');
const TEXT = 'Markdown with headings, lists, to-do lists, quotes, tables, links and code. No HTML';
// The title stands above the text already
const bare = (text, title) => { const m = /^\s*# +(.+?) *#*(?:\n+|$)/.exec(text); return (m && line(m[1], 200) === line(title, 200) ? text.slice(m[0].length) : text).trim(); };
function done(c, r, what) { know(c, r.page); if (!r.version) return 'Nothing changed: the page already says this.'; c.card({ type: 'page', id: r.page.id, title: r.page.title, icon: r.page.icon, version: r.version, ...(what === 'made' && { made: true }) }); return what === 'made' ? `Made page [${r.page.id}].` : `Changed page [${r.page.id}]. The user sees it and can undo it.`; }
export const pageTools = (outside) => ({
  page_list: { access: 'read', plugin: 'pages', about: 'See the pages of the user, newest first, or find the ones with certain words.', schema: schema({ query: S('Words to look for in titles and text') }), title: (a) => a.query ? `Looked for “${short(a.query)}” in the pages` : 'Looked at the pages',
    run(c, a) { const q = line(a.query, 100); const list = all(`SELECT id,title,icon,substr(body,1,600) body,by,updated,deleted FROM pages WHERE user_id=? AND deleted=0 ${q ? 'AND (instr(lower(title),lower(?))>0 OR instr(lower(body),lower(?))>0)' : ''} ORDER BY updated DESC LIMIT 60`, c.agent.user_id, ...(q ? [q, q] : [])); return list.length ? outside(list.map((p) => `[${p.id}] ${p.title || 'Untitled'} (changed ${new Date(p.updated).toLocaleString('sv-SE').slice(0, 16)}): ${plain(p.body).slice(0, 120)}`).join('\n')) : q ? 'No page has these words.' : 'There are no pages yet.'; } },
  page_read: { access: 'read', plugin: 'pages', about: 'Read a page of the user, as Markdown.', schema: schema({ page: PAGE, from: { type: 'number', description: 'Start at this character, for a long page' } }), title: (a, c) => `Read ${called(c, a.page)}`,
    run(c, a) { const p = mine(c, a.page); know(c, p); const at = Math.max(0, Math.floor(Number(a.from) || 0)); const to = at + 20_000; return `Page [${p.id}]${p.body.length > to || at ? `, ${p.body.length} characters in total` : ''}${p.body.length > to ? `. Go on from ${to}` : ''}.\n${outside(`Title: ${p.title || 'Untitled'}\n\n${p.body.slice(at, to) || '(empty)'}`)}`; } },
  page_create: { access: 'safe', plugin: 'pages', about: 'Make a new page: a document for the user to keep, read and change.', schema: schema({ title: S('Short title, in the language of the user'), text: S(`The whole text. ${TEXT}`), icon: S('One emoji that fits') }, ['title', 'text']), title: (a) => `Wrote “${short(a.title)}”`,
    run: (c, a) => done(c, make(c.agent.user_id, { title: a.title, icon: a.icon, body: bare(md(a.text), a.title) }, c.agent.id, { thread: c.home || c.thread.id }), 'made') },
  page_edit: { access: 'safe', plugin: 'pages', about: 'Change a part of a page. Give old_text exactly as page_read shows it and the new_text in its place, or append to add at the end. Can also change the title or icon. For more places, use it more than once.', schema: schema({ page: PAGE, old_text: S('The text to replace, exactly as it is in the page, long enough to be there only once'), new_text: S(`What comes in its place. Empty removes it. ${TEXT}`), append: S('Text to add at the end instead'), title: S('New title'), icon: S('New emoji') }), title: (a, c) => `Changed ${called(c, a.page)}`,
    run(c, a) {
      const p = mine(c, a.page); let text = p.body; const old = md(a.old_text);
      if (old) {
        if (a.new_text === undefined || a.new_text === null) throw new Error('Say what comes in its place with new_text. Empty text removes it.');
        const n = text.split(old).length - 1; if (!n) throw new Error('That text is not in the page like this. Read it with page_read and copy the part exactly.'); if (n > 1) throw new Error(`That text is ${n} times in the page. Give more of the text around it.`); const i = text.indexOf(old); text = text.slice(0, i) + md(a.new_text) + text.slice(i + old.length);
      } else if (a.new_text && !a.append) { if (p.body.trim()) throw new Error('Say which text to replace with old_text, or use append to add at the end.'); text = bare(md(a.new_text), p.title); }
      if (a.append) text = `${text.trimEnd()}${text.trim() ? '\n\n' : ''}${md(a.append).trim()}`;
      if (text === p.body && a.title === undefined && a.icon === undefined) throw new Error('Nothing to change. Give old_text and new_text, or append.');
      return done(c, write(p, { body: text, ...(line(a.title, 200) && { title: a.title }), ...(icon(a.icon) && { icon: a.icon }) }, c.agent.id, { thread: c.home || c.thread.id }));
    } },
  page_write: { access: 'safe', plugin: 'pages', about: 'Replace the whole text of a page, for when nearly everything changes, such as a translation. Read the page first.', schema: schema({ page: PAGE, text: S(`The whole new text. ${TEXT}`) }, ['text']), title: (a, c) => `Rewrote ${called(c, a.page)}`,
    run(c, a) { const p = mine(c, a.page); if (p.body.trim() && seen.get(`${c.thread.id}:${p.id}`) !== p.rev) throw new Error('The page is newer than what you read. Read it with page_read first.'); if (!md(a.text).trim()) throw new Error('This would leave the page empty. Use page_delete when the user wants it gone.'); return done(c, write(p, { body: bare(md(a.text), p.title) }, c.agent.id, { thread: c.home || c.thread.id })); } },
  page_delete: { access: 'ask', plugin: 'pages', about: 'Delete a page. Only when the user asks for it.', schema: schema({ page: S('Page id') }, ['page']), title: (a, c) => `Delete ${called(c, a.page)}`,
    run(c, a) { const p = mine(c, a.page); update('pages', p.id, { deleted: now() }); changed(p, { deleted: true }); return 'Deleted. The user can bring it back for 30 days under Recently deleted.'; } },
});
