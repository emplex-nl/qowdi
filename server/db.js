import { chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { HOME } from './config.js';

const file = join(HOME, 'qowdi.db');
const sqlite = new DatabaseSync(file);
chmodSync(file, 0o600);
sqlite.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, aliases TEXT NOT NULL DEFAULT '[]', name TEXT NOT NULL, pw TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, label TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS api_keys(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, prefix TEXT NOT NULL, hash TEXT UNIQUE NOT NULL, created INTEGER NOT NULL, used INTEGER, revoked INTEGER);
CREATE TABLE IF NOT EXISTS usage(id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, key_id TEXT, kind TEXT NOT NULL, engine TEXT NOT NULL, model TEXT NOT NULL, input INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0, ms INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 200, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS usage_time ON usage(user_id, created);
CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', instructions TEXT NOT NULL DEFAULT '', look TEXT NOT NULL DEFAULT '{}', voice TEXT NOT NULL DEFAULT '', trust TEXT NOT NULL DEFAULT 'ask', proactive INTEGER NOT NULL DEFAULT 0, checked INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'chat', title TEXT NOT NULL DEFAULT '', cwd TEXT NOT NULL DEFAULT '', trust TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', summary_upto INTEGER NOT NULL DEFAULT 0, allowed TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE, role TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS message_thread ON messages(thread_id, id);
CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL, thread_id TEXT NOT NULL, tool TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, repeatable INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'waiting', created INTEGER NOT NULL, decided INTEGER);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL, thread_id TEXT NOT NULL, tool TEXT NOT NULL, access TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS memories(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, text TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS goals(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, thread_id TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'working', note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS schedules(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, thread_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, prompt TEXT NOT NULL, rule TEXT NOT NULL, next INTEGER, last INTEGER, enabled INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feed(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, thread_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, body TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, path TEXT NOT NULL, size INTEGER NOT NULL, source TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS skills(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, instructions TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(user_id,name));
CREATE TABLE IF NOT EXISTS connectors(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, auth TEXT NOT NULL DEFAULT '{}', tools TEXT NOT NULL DEFAULT '[]', enabled INTEGER NOT NULL DEFAULT 1, free INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, sub TEXT NOT NULL, session TEXT NOT NULL REFERENCES sessions(hash) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '', files TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS automations(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, repo TEXT NOT NULL, base TEXT NOT NULL, prompt TEXT NOT NULL, trigger TEXT NOT NULL, pr INTEGER NOT NULL DEFAULT 1, reply INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, next INTEGER, last INTEGER, state TEXT NOT NULL DEFAULT '{}', outcome TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', problem TEXT NOT NULL DEFAULT '', fails INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS vault(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, kind TEXT NOT NULL, name TEXT NOT NULL, site TEXT NOT NULL DEFAULT '', hint TEXT NOT NULL DEFAULT '', code INTEGER NOT NULL DEFAULT 0, sealed TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER);
CREATE TABLE IF NOT EXISTS mailboxes(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', conf TEXT NOT NULL DEFAULT '{}', sealed TEXT NOT NULL DEFAULT '', hook TEXT NOT NULL DEFAULT '', connector_id TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL DEFAULT '{}', next INTEGER NOT NULL DEFAULT 0, checked INTEGER, fails INTEGER NOT NULL DEFAULT 0, problem TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mailbox_agents(id TEXT PRIMARY KEY, mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, user_id TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', prompt TEXT NOT NULL DEFAULT '', watch INTEGER NOT NULL DEFAULT 1, reply INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, UNIQUE(mailbox_id, agent_id));
CREATE TABLE IF NOT EXISTS mails(id INTEGER PRIMARY KEY, mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE, address TEXT NOT NULL, mark TEXT NOT NULL, out INTEGER NOT NULL DEFAULT 0, mail TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mails_of ON mails(mailbox_id, address, id);
CREATE TABLE IF NOT EXISTS mail_runs(id TEXT PRIMARY KEY, mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE, link_id TEXT NOT NULL REFERENCES mailbox_agents(id) ON DELETE CASCADE, agent_id TEXT NOT NULL, user_id TEXT NOT NULL, mail TEXT NOT NULL, sender TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', thread_id TEXT NOT NULL DEFAULT '', replied INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mail_queue(id INTEGER PRIMARY KEY, mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE, agent_id TEXT NOT NULL, user_id TEXT NOT NULL, file TEXT NOT NULL, sender TEXT NOT NULL, rcpt TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0, next INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '', told INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, done INTEGER);
CREATE INDEX IF NOT EXISTS mail_runs_of ON mail_runs(link_id, created);
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
// Where a session was started, where its work happens, its project and whether it is pinned. Added later, so older databases get the columns here.
const has = new Set(sqlite.prepare('PRAGMA table_info(threads)').all().map((c) => c.name));
for (const c of ['origin', 'device', 'device_id', 'place', 'repo', 'base', 'branch', 'pr', 'project', 'pinned', 'app', 'automation', 'engine', 'session', 'provider', 'news', 'model', 'effort', 'page']) if (!has.has(c)) sqlite.exec(`ALTER TABLE threads ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
// A chat or session without an agent belongs to one plain, hidden row, so everything else works the same for it.
if (!sqlite.prepare('PRAGMA table_info(agents)').all().some((c) => c.name === 'plain')) sqlite.exec('ALTER TABLE agents ADD COLUMN plain INTEGER NOT NULL DEFAULT 0');
// What an agent keeps an eye on is a schedule that remembers what it saw and the chat it came from. An update can ask for the user.
const add = (table, columns) => { const there = new Set(sqlite.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)); for (const [c, type] of columns) if (!there.has(c)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${type}`); };
add('schedules', [['kind', "TEXT NOT NULL DEFAULT 'do'"], ['note', "TEXT NOT NULL DEFAULT ''"], ['outcome', "TEXT NOT NULL DEFAULT ''"], ['until', 'INTEGER'], ['origin', "TEXT NOT NULL DEFAULT ''"], ['nights', 'INTEGER NOT NULL DEFAULT 0'], ['fails', 'INTEGER NOT NULL DEFAULT 0'], ['server', 'INTEGER NOT NULL DEFAULT 1']]);
// An agent can have models of its own, files of its own, and may pay without asking when its owner says so.
add('agents', [['models', "TEXT NOT NULL DEFAULT '{}'"], ['pay', 'INTEGER NOT NULL DEFAULT 0'], ['made_by', "TEXT NOT NULL DEFAULT ''"], ['server', 'INTEGER NOT NULL DEFAULT 0'], ['folder', "TEXT NOT NULL DEFAULT ''"], ['place', 'INTEGER NOT NULL DEFAULT 0']]);
add('files', [['agent_id', "TEXT NOT NULL DEFAULT ''"]]);
add('goals', [['home', "TEXT NOT NULL DEFAULT ''"], ['by_whom', "TEXT NOT NULL DEFAULT 'user'"], ['card_id', "TEXT NOT NULL DEFAULT ''"], ['queued', 'INTEGER NOT NULL DEFAULT 0'], ['started', 'INTEGER'], ['finished', 'INTEGER'], ['spent', 'INTEGER NOT NULL DEFAULT 0'], ['steps', 'INTEGER NOT NULL DEFAULT 0'], ['tries', 'INTEGER NOT NULL DEFAULT 0'], ['pay', 'INTEGER NOT NULL DEFAULT 1']]);
add('feed', [['need', 'INTEGER NOT NULL DEFAULT 0'], ['schedule_id', "TEXT NOT NULL DEFAULT ''"]]);
// Agents take initiative now. Switched on once for the ones that were there; who turns it off again keeps it off.
if (!sqlite.prepare("SELECT 1 FROM kv WHERE key='initiative'").get()) { sqlite.prepare('UPDATE agents SET proactive=1,checked=? WHERE plain=0').run(Date.now()); sqlite.exec("INSERT INTO kv(key,value) VALUES('initiative','1')"); }
add('mails', [['size', 'INTEGER NOT NULL DEFAULT 0']]);
// The themes someone chose, for the next device they sign in on, the name of the file with their picture, and the style new avatars are made in.
add('users', [['look', "TEXT NOT NULL DEFAULT ''"], ['avatar', "TEXT NOT NULL DEFAULT ''"], ['faces', "TEXT NOT NULL DEFAULT 'lobe'"], ['folders', "TEXT NOT NULL DEFAULT '[]'"]]);
sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS one_plain ON agents(user_id) WHERE plain=1');
// What an agent remembers (memory.js). `n` is a number of our own for the word index, because a copy of the database may number its rows anew.
add('memories', [['n', 'INTEGER'], ['kind', "TEXT NOT NULL DEFAULT ''"], ['subject', "TEXT NOT NULL DEFAULT ''"], ['importance', 'INTEGER NOT NULL DEFAULT 2'], ['pinned', 'INTEGER NOT NULL DEFAULT 0'], ['source', "TEXT NOT NULL DEFAULT ''"], ['used', 'INTEGER'], ['uses', 'INTEGER NOT NULL DEFAULT 0'], ['until', 'INTEGER'], ['ended', 'INTEGER'], ['replaced_by', "TEXT NOT NULL DEFAULT ''"], ['vector', 'BLOB'], ['vector_of', "TEXT NOT NULL DEFAULT ''"]]);
// Server access belongs to the agent. A 0 here means this conversation never has it, whatever the agent may do.
add('threads', [['learned', 'INTEGER NOT NULL DEFAULT 0'], ['server', 'INTEGER NOT NULL DEFAULT 1']]);
sqlite.exec('CREATE INDEX IF NOT EXISTS memories_of ON memories(agent_id, ended); CREATE INDEX IF NOT EXISTS memories_n ON memories(n); CREATE INDEX IF NOT EXISTS memories_next ON memories(replaced_by)');
// The index follows the table by itself, also when an agent is deleted. A Node without full text search gets by without it.
export const fullText = (() => {
  const L = (c) => `replace(replace(${c},'ł','l'),'Ł','L')`; // the one Polish letter that SQLite does not take as its plain letter
  try { const fresh = !sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name='memory_words'").get(); sqlite.exec("CREATE VIRTUAL TABLE IF NOT EXISTS memory_words USING fts5(agent_id UNINDEXED, text, subject, prefix='3 4 5', tokenize='unicode61 remove_diacritics 2')"); sqlite.prepare('SELECT 1 FROM memory_words LIMIT 1').get(); if (fresh) sqlite.exec("INSERT INTO memory_words(memory_words,rank) VALUES('secure-delete',1)"); }
  catch { for (const t of ['memory_add', 'memory_change', 'memory_gone']) sqlite.exec(`DROP TRIGGER IF EXISTS ${t}`); return false; }
  const put = `INSERT INTO memory_words(rowid,agent_id,text,subject) SELECT n,agent_id,${L('text')},${L('subject')} FROM memories`;
  sqlite.exec(`BEGIN; UPDATE memories SET n=(SELECT COALESCE(MAX(n),0) FROM memories)+rowid WHERE n IS NULL;
${put} WHERE n NOT IN (SELECT rowid FROM memory_words); DELETE FROM memory_words WHERE rowid NOT IN (SELECT n FROM memories);
CREATE TRIGGER IF NOT EXISTS memory_add AFTER INSERT ON memories BEGIN UPDATE memories SET n=(SELECT COALESCE(MAX(n),0)+1 FROM memories) WHERE id=new.id; ${put} WHERE id=new.id; END;
CREATE TRIGGER IF NOT EXISTS memory_change AFTER UPDATE OF text,subject ON memories BEGIN UPDATE memory_words SET text=${L('new.text')},subject=${L('new.subject')} WHERE rowid=new.n; END;
CREATE TRIGGER IF NOT EXISTS memory_gone AFTER DELETE ON memories BEGIN DELETE FROM memory_words WHERE rowid=old.n; END; COMMIT`);
  return true;
})();

const cache = new Map();
const prepare = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = sqlite.prepare(sql)); return s; };
export const all = (sql, ...args) => prepare(sql).all(...args);
export const get = (sql, ...args) => prepare(sql).get(...args);
export const run = (sql, ...args) => prepare(sql).run(...args);
// Column names come from our own code, never from a request.
export function insert(table, row) {
  const keys = Object.keys(row);
  return run(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, ...Object.values(row));
}
export function update(table, id, row) {
  const keys = Object.keys(row);
  if (keys.length) run(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...Object.values(row), id);
}
export const id = () => randomBytes(9).toString('base64url');
export const now = () => Date.now();
export const parse = (text, fallback = {}) => { try { return JSON.parse(text) ?? fallback; } catch { return fallback; } };
export function plainOf(userId) { run("INSERT OR IGNORE INTO agents(id,user_id,name,look,created,plain) VALUES(?,?,'Qowdi','{\"shape\":\"lobot\",\"color\":\"ink\"}',?,1)", id(), userId, now()); return get('SELECT * FROM agents WHERE user_id=? AND plain=1', userId); }
export const close = () => sqlite.close();
