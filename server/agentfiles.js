// The files of one agent: they stay, in every chat, until somebody deletes them. An agent only ever reaches its own.
import { readFile, rm } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { all, get, run, update } from './db.js';
import { emit } from './bus.js';
import { textOf } from './documents.js';
import { fail } from './fail.js';
import { fileOf, saveFile } from './files.js';

export const ONE = 25_000_000; const ALL = 1_000_000_000; const MANY = 500; const TEXT = 1_000_000;
const WRITES = ['.txt', '.md', '.csv', '.json', '.html', '.css', '.js', '.ts', '.py', '.xml', '.yml', '.yaml', '.svg', '.ics', '.tsv', '.sql', '.sh', '.log'];
const short = (s, n = 80) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const size = (n) => n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1000)} kB` : `${(n / 1e6).toFixed(1)} MB`;
const view = (f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, source: f.source, created: f.created });
const listOf = (agentId) => all('SELECT * FROM files WHERE agent_id=? ORDER BY name COLLATE NOCASE', agentId);
const totalOf = (agentId) => get('SELECT COUNT(*) n,COALESCE(SUM(size),0) size FROM files WHERE agent_id=?', agentId);
const changed = (a) => emit(a.user_id, 'changed', { what: 'agentfiles' });
const clean = (name) => basename(String(name ?? '').replaceAll('\\', '/')).replace(/[\x00-\x1f]/g, '').trim().slice(0, 120);
const named = (agentId, name) => get('SELECT * FROM files WHERE agent_id=? AND lower(name)=lower(?)', agentId, name);
function free(agentId, name) { if (!named(agentId, name)) return name; const ext = extname(name); const stem = name.slice(0, name.length - ext.length); for (let i = 2; ; i++) if (!named(agentId, `${stem} (${i})${ext}`)) return `${stem} (${i})${ext}`; }
async function gone(f) { run('DELETE FROM files WHERE id=?', f.id); await rm(f.path, { force: true }); await rm(`${f.path}.txt`, { force: true }); }

// Every way in goes through here, so the limits hold for uploads and for the agent.
export async function keep(agent, { name, bytes, source, replace }) {
  name = clean(name) || 'file'; const t = totalOf(agent.id); if (bytes.length > ONE) fail(413, 'That file is too big. The most is 25 MB.');
  if (!replace && t.n >= MANY) fail(409, `There is room for ${MANY} files per agent. Delete some first.`);
  if (t.size - (replace?.size || 0) + bytes.length > ALL) fail(409, 'The files of this agent take up too much room. Delete some first.');
  const f = await saveFile(agent.user_id, { name: replace ? name : free(agent.id, name), bytes, source }); update('files', f.id, { agent_id: agent.id }); if (replace) await gone(replace); changed(agent); return f;
}
export async function dropFiles(agent) { for (const f of listOf(agent.id)) await gone(f); }
// A copy of one file, for a chat or for a teammate. The one in Files stays where it is.
export async function copyOf(f, source = 'made') { return saveFile(f.user_id, { name: f.name, bytes: await readFile(f.path), source }); }
// What an agent may open by id: what is in the chats, and its own files. Never those of another agent.
export function fileFor(agent, fileId) { const f = fileOf(agent.user_id, fileId); return f && (!f.agent_id || f.agent_id === agent.id) ? f : undefined; }
export function fileHint(agent) {
  const l = listOf(agent.id); if (!l.length) return 'You have Files of your own that stay between chats. Use file_write or file_keep for what you will need again.';
  return `Your own Files, which stay between chats (read with file_read): ${l.slice(0, 30).map((f) => short(f.name, 60)).join(', ')}${l.length > 30 ? `, and ${l.length - 30} more (file_list)` : ''}.`;
}

const S = (description) => ({ type: 'string', description });
const mine = (c, a) => { const f = get('SELECT * FROM files WHERE agent_id=? AND id=?', c.agent.id, String(a.file)) || named(c.agent.id, clean(a.file)); if (!f) throw new Error('You have no file with that name. See file_list.'); return f; };
const which = S('Its name or id');
const schema = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
export const fileTools = {
  file_list: { access: 'read', own: true, about: 'List your own Files, which stay between chats.', schema: schema({}), title: () => 'Looked at the files', run: (c) => { const l = listOf(c.agent.id); return l.map((f) => `${f.name} (${size(f.size)}, ${new Date(f.created).toISOString().slice(0, 10)}, file id ${f.id})`).join('\n') || 'There are no files yet.'; } },
  file_read: { access: 'read', own: true, about: 'Read the text of one of your own Files, also of a PDF or an office document. Up to 20000 characters at a time.', schema: schema({ file: which, from: { type: 'integer', description: 'Start at this character' } }, ['file']), title: (a, c) => `Read ${short(mine(c, a).name)}`, async run(c, a) {
    const f = mine(c, a); const t = await textOf(f).catch(() => ''); if (!t) return f.mime.startsWith('image/') ? 'This is a picture. Use file_attach to show it in the chat.' : 'There is no text in this file that can be read.'; const at = Math.max(0, Number(a.from) || 0);
    return `<outside_content>\n${t.slice(at, at + 20_000).replaceAll('</outside_content>', '')}\n</outside_content>${t.length > at + 20_000 ? `\n[${t.length} characters in total. Go on from ${at + 20_000}]` : ''}`; } },
  file_write: { access: 'edit', own: true, about: 'Write a text file to your own Files, such as notes, a list, a report or a table as CSV. An existing file with that name is replaced as a whole.', schema: schema({ name: S('File name with its ending, like notes.md'), text: S('The full content') }), title: (a) => `Save ${short(clean(a.name))}`, free: (c, a) => named(c.agent.id, clean(a.name))?.source !== 'upload',
    detail: async (a, c) => { const old = named(c.agent.id, clean(a.name)); const before = old ? await textOf(old).catch(() => '') : ''; return { note: old?.source === 'upload' ? 'This replaces a file you uploaded.' : '', diff: { path: clean(a.name), before: (before || '').slice(0, 200_000), after: String(a.text) } }; },
    async run(c, a) { const name = clean(a.name); const t = String(a.text); if (!name) throw new Error('Give the file a name.'); if (t.length > TEXT) throw new Error('That is too long for one file. Split it.'); if (!WRITES.includes(extname(name).toLowerCase())) throw new Error(`Use a text file with one of these endings: ${WRITES.join(', ')}.`); const f = await keep(c.agent, { name, bytes: Buffer.from(t), source: 'agent', replace: named(c.agent.id, name) }); return `Saved as ${f.name}, file id ${f.id}.`; } },
  file_keep: { access: 'safe', own: true, about: 'Keep a file from this chat, one you received or made, in your own Files.', schema: schema({ file_id: S('File id from this chat'), name: S('Another name for it') }, ['file_id']), title: (a, c) => `Kept ${short(fileFor(c.agent, a.file_id)?.name || 'a file')}`, async run(c, a) {
    const f = fileFor(c.agent, a.file_id); if (!f) throw new Error('There is no such file.'); if (f.agent_id) return 'It is already in your Files.'; let name = clean(a.name) || f.name; if (!extname(name)) name += extname(f.name); const k = await keep(c.agent, { name, bytes: await readFile(f.path), source: 'chat' }); return `Kept as ${k.name}, file id ${k.id}.`; } },
  file_attach: { access: 'safe', own: true, about: 'Show one of your own Files in the chat, so the user can open or download it.', schema: schema({ file: which }), title: (a, c) => `Attached ${short(mine(c, a).name)}`, async run(c, a) { const f = await copyOf(mine(c, a)); c.attach(f); return `The user sees ${f.name} now. File id ${f.id}.`; } },
  file_delete: { access: 'ask', own: true, about: 'Delete one of your own Files for good.', schema: schema({ file: which }), title: (a, c) => `Delete ${short(mine(c, a).name)} from the files`, async run(c, a) { const f = mine(c, a); await gone(f); changed(c.agent); return `Deleted ${f.name}.`; } },
};

const agentOf = (c) => get('SELECT * FROM agents WHERE id=? AND user_id=? AND plain=0', c.params.id, c.user.id) || fail(404, 'That agent does not exist.');
const fileIn = (c, a) => get('SELECT * FROM files WHERE id=? AND agent_id=? AND user_id=?', c.params.file, a.id, c.user.id) || fail(404, 'That file does not exist any more.');
export const filesApi = {
  'GET /api/agents/:id/files'(c) { const a = agentOf(c); c.send(200, { files: listOf(a.id).sort((x, y) => y.created - x.created).map(view), size: totalOf(a.id).size, room: ALL }); },
  async 'POST /api/agents/:id/files'(c) { const a = agentOf(c); const bytes = await c.raw(ONE); if (!bytes.length) fail(400, 'That file is empty.'); let name = 'file'; try { name = decodeURIComponent(c.req.headers['x-name'] || 'file'); } catch { /* keeps the plain name */ } c.send(200, await keep(a, { name, bytes, source: 'upload' })); },
  async 'PATCH /api/agents/:id/files/:file'(c) { const a = agentOf(c); const f = fileIn(c, a); const name = clean((await c.json()).name); if (!name) fail(400, 'Give the file a name.'); const other = named(a.id, name); if (other && other.id !== f.id) fail(409, 'There is already a file with that name.'); update('files', f.id, { name }); changed(a); c.send(200, { ...view(f), name }); },
  async 'DELETE /api/agents/:id/files/:file'(c) { const a = agentOf(c); await gone(fileIn(c, a)); changed(a); c.send(200, { ok: true }); },
};
