import { existsSync, realpathSync, statSync } from 'node:fs';
import { readFile, rm, statfs } from 'node:fs/promises';
import { homedir, hostname, totalmem } from 'node:os';
import { join, sep } from 'node:path';
import * as agentLoop from './agent.js';
import { boardApi, dropWorker } from './board.js';
import { dropMate, teamApi } from './team.js';
import { deskState } from './desk.js';
import { dropFiles, filesApi } from './agentfiles.js';
import { TRUST, agentFields, cleanLook, createAgent, madeBy } from './agents.js';
import { facesApi } from './faces.js';
import { STYLES } from './looks.js';
import { createKey, createUser, hasUser, openSession, signIn } from './auth.js';
import * as browser from './browser.js';
import { emit, emitAll, listen } from './bus.js';
import { branches, cleanTask, cloudDiff, folder, github, packed, publish, pullRequest, ready, removeSandbox, repos } from './cloud.js';
import { hasKey, isCloud, needKey } from './services.js';
import { checkVenice, veniceApi, veniceVoices, voiceKey } from './venice.js';
import { make, picturesBy, studioApi } from './studio.js';
import { closeTerminal, typeIn, watchTerminal } from './terminal.js';
import * as apps from './apps.js';
import * as automations from './automations.js';
import { AGENTS, CONNECTORS, SKILLS } from './catalog.js';
import { HOME, ROOT, config, saveConfig, saveSecret, secret } from './config.js';
import { all, get, id, insert, now, parse, run, update, plainOf } from './db.js';
import { canShrink, engineState, freeMemory, stopAll, warm, warmCall } from './engine.js';
import { computers, folderOn, hands, online, reach } from './devices.js';
import { closeCoder, forget, partnerModels, partners } from './coders.js';
import { agentModels, agentUse, changeModel, chooseApi, choicesView, learnVoices, sessionModel, sessionView, usesFrom } from './choose.js';
import { downloading, libraryApi, resumeDownloads } from './library.js';
import { modelsOf } from './uses.js';
import { fileOf, saveFile } from './files.js';
import { avatarApi, avatarOf } from './avatar.js';
import { commitOf, gitOf } from './git.js';
import { fail } from './fail.js';
import { command, install, phoneApp, terminalCommand } from './install.js';
import { door, setLan } from './lan.js';
import * as mcp from './mcp.js';
import { checkUrl } from './net.js';
import { platform, platformApi } from './platform.js';
import { image, loadVoices, modelName, speech, transcribe, voices } from './provider.js';
import { begin, halt, offer } from './setup.js';
import { vapid } from './push.js';
import { cleanLive, liveApi, liveState } from './live.js';
import { dropTask, startTask, stopThread, taskApi, taskView, wake } from './tasks.js';
import { contextApi } from './context.js';
import { doorApi } from './door.js';
import { memoryApi } from './memory.js';
import { newsApi } from './news.js';
import { gardenApi } from './garden.js';
import { pageFor, pageNote, pagesApi } from './pages.js';
import { pluginApi, pluginsOf } from './plugins.js';
import { calendarApi } from './calendar.js';
import { closeRoom, tabsApi } from './tabs.js';
import * as vault from './vault.js';
import { leaf, leafView, peek } from './mail.js';
import * as mailboxes from './mailboxes.js';
import { check as checkRecords, isHere, postApi } from './post.js';
import { restart, terminalFor, updates } from './updates.js';

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const own = (table, c, key = c.params.id) => get(`SELECT * FROM ${table} WHERE id=? AND user_id=?`, key, c.user.id) || fail(404, 'That does not exist any more.');
// A proxy such as Tailscale also connects from this computer, but it says for whom.
const atHome = (c) => c.home;
const https = (c) => c.secure;
const previews = new Map();

const agentView = (a) => ({ id: a.id, name: a.name, role: a.role, instructions: a.instructions, look: cleanLook(parse(a.look)), voice: a.voice, trust: a.trust, pay: !!a.pay, server: !!a.server, folder: a.folder, proactive: !!a.proactive, madeBy: madeBy(a), models: modelsOf(a), use: agentUse(a), ...(a.plain && { plain: true }) });
const foldersOf = (userId) => parse(get('SELECT folders FROM users WHERE id=?', userId).folders, []);
// Without an agent: a plain chat, session, goal or schedule
const agentFor = (c, b) => b.agentId ? own('agents', c, text(b.agentId)) : plainOf(c.user.id);
const realAgent = (c) => { const a = own('agents', c); if (a.plain) fail(404, 'That agent does not exist.'); return a; };
const host = hostname().replace(/\.local$/i, '').replaceAll('-', ' ');
// The app a session was started from, as it says itself. Only used as a label.
function from(c) {
  const says = c.req.headers['x-client']; const ua = c.req.headers['user-agent'] || ''; let device = ''; try { device = text(decodeURIComponent(c.req.headers['x-device'] || ''), 60).replace(/\.local$/i, ''); } catch { /* no label then */ }
  return { origin: ['web', 'mac', 'iphone', 'terminal'].includes(says) ? says : /iPhone|Android/.test(ua) ? 'phone' : /Mozilla/.test(ua) ? 'web' : 'api', device };
}
// What reaches the project of a session: this computer, its sandbox, or the computer it was started on. For looking there is no long wait.
const codeOn = async (t) => { if (t.place === 'device') await reach(t); return hands(t, t.place === 'cloud' ? realpathSync(await ready(t)) : t.place ? t.cwd : projectPath(t.cwd)); };
const codeNow = (t) => { try { return t.place === 'cloud' ? existsSync(folder(t.id)) ? hands(t, realpathSync(folder(t.id))) : null : hands(t, t.place ? t.cwd : projectPath(t.cwd)); } catch { return null; } };
const home = (p) => p.replace(homedir(), '~').replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, '~');
const isPlain = (agentId) => !!get('SELECT 1 FROM agents WHERE id=? AND plain=1', agentId);
const threadView = (t) => ({ id: t.id, agentId: isPlain(t.agent_id) ? '' : t.agent_id, created: t.created, kind: t.kind, title: t.title, cwd: t.cwd, folder: t.place === 'cloud' ? '' : home(t.cwd), trust: t.trust, origin: t.origin, device: t.device, deviceId: t.device_id, online: online(t), place: t.place || 'local', host, repo: t.repo, base: t.base, branch: t.branch, pr: t.pr, automation: t.automation, ...sessionView(t), project: t.project, page: t.page, pinned: !!t.pinned, updated: t.updated, busy: agentLoop.busy(t.id), app: apps.running(t.id) });
// A question of a background task is also asked in the chat it came from.
const waitingIn = (threadId) => all("SELECT a.id,a.title,a.detail,a.repeatable,CASE WHEN a.thread_id=? THEN '' ELSE a.thread_id END AS task FROM approvals a WHERE (a.thread_id=? OR a.thread_id IN (SELECT thread_id FROM goals WHERE home=?)) AND a.status='waiting' ORDER BY a.created", threadId, threadId, threadId).map((a) => ({ ...a, detail: parse(a.detail) }));
// Made by hand in the app: the same limits as when an agent does it, with the time given as a rule
function planned(agent, b, kind) {
  let r; try { r = agentLoop.plan(agent, { ...b, ...agentLoop.cleanRule(b.rule) }, kind); } catch (e) { fail(400, e.message); }
  if (r.same) fail(409, `${r.same.title} is already on the list.`); return { id: r.item.id };
}
// What a session runs with has to be there, at the place where it works. Nothing chosen means: as Settings say.
function providerFor(c, name, on) {
  if (!name) return ''; if (name === 'local') return engineState().installed.chat ? name : fail(400, 'No local model is installed yet. Install one first.'); if (isCloud(name)) return needKey(name) && name;
  return partners(c.user.id).some((p) => p.kind === name && p.on === on) ? name : fail(400, 'That is not installed there.');
}
const needs = (u) => get("SELECT (SELECT COUNT(*) FROM approvals WHERE user_id=? AND status='waiting')+(SELECT COUNT(*) FROM feed WHERE user_id=? AND need=1) n", u, u).n;
const setCookie = (c, token) => c.res.setHeader('Set-Cookie', `qowdi=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? 60 * 24 * 3600 : 0}${https(c) ? '; Secure' : ''}`);
const roots = () => [...config.codeRoots, join(HOME, 'projects')].filter((r) => existsSync(r)).map((r) => realpathSync(r));
function projectPath(path) {
  let real; try { real = realpathSync(String(path)); } catch { fail(400, 'That folder does not exist.'); }
  if (!statSync(real).isDirectory()) fail(400, 'That is not a folder.');
  if (!roots().some((r) => real === r || real.startsWith(r + sep))) fail(403, 'That folder is not open to agents.');
  return real;
}
async function status(userId) {
  const disk = await statfs(HOME); const others = partners(userId);
  return {
    engine: config.engine, codeTrust: config.codeTrust, memory: config.memory, shrinks: canShrink(), partner: config.partner, partnerOn: config.partnerOn, partnerModel: config.partnerModels[config.partner.split('@')[0]]?.model || '', plugins: pluginsOf(userId), partners: others, pictures: await picturesBy(), state: engineState(), hasKey: hasKey('openrouter'), hasVenice: hasKey('venice'), live: liveState(), github: !!secret('GITHUB_TOKEN'), host, browser: browser.browserInstalled(), mac: process.platform === 'darwin',
    models: { local: Object.fromEntries(Object.entries(config.local).map(([k, v]) => [k, v ? { name: v.name } : null])), openrouter: { ...config.openrouter, voices: undefined, voicesOf: undefined }, venice: config.venice },
    ...choicesView(), voices: voices(), welcome: !!config.welcome, lan: config.lan, freeGB: Math.round(disk.bavail * disk.bsize / 1e9), memoryGB: Math.round(totalmem() / 1024 ** 3),
  };
}

export const open = {
  ...install, ...doorApi,
  'POST /api/mail/in/:token': mailboxes.receive,
  'GET /api/hello': (c) => c.send(200, { name: 'qowdi', ready: hasUser(), setup: !hasUser() && atHome(c) }),
  async 'POST /api/setup'(c) {
    if (hasUser()) fail(409, 'This server already has an owner.');
    if (!atHome(c)) fail(403, 'Create the owner on the computer that runs Qowdi.');
    const b = await c.json(); const u = await createUser(b.email, b.password, b.name); saveConfig({ welcome: true }); const t = openSession(u.id, b.label); setCookie(c, t); c.send(200, { ok: true });
  },
  async 'POST /api/sign-in'(c) {
    const b = await c.json(); const u = await signIn(b.email, b.password, atHome(c) ? 'home' : c.address); const t = openSession(u.id, b.label || c.req.headers['user-agent']);
    if (b.app) return c.send(200, { token: t }); setCookie(c, t); c.send(200, { ok: true });
  },
};

// A theme is a short name of our own. The app decides which ones exist, so an older server never loses a newer one.
const lookOf = ({ mode, light, dark }) => { if (!['light', 'dark', 'system'].includes(mode) || ![light, dark].every((x) => typeof x === 'string' && /^[a-z-]{0,40}$/.test(x))) fail(400, 'This theme does not exist.'); return { mode, light, dark }; };
export const api = {
  ...pluginApi, ...memoryApi, ...chooseApi, ...libraryApi, ...veniceApi, ...studioApi, ...calendarApi, ...liveApi, ...postApi, ...avatarApi, ...facesApi,
  ...taskApi,
  ...filesApi,
  ...boardApi,
  ...teamApi,
  ...newsApi(agentLoop.busyThreads),
  ...contextApi,
  ...tabsApi, ...gardenApi, ...pagesApi,
  'POST /api/sign-out'(c) { run('DELETE FROM sessions WHERE hash=?', c.user.hash); setCookie(c, ''); c.send(200, { ok: true }); },
  async 'GET /api/me'(c) { const mine = get('SELECT look,faces FROM users WHERE id=?', c.user.id); c.send(200, { user: { name: c.user.name, email: c.user.email, avatar: avatarOf(c.user.id), look: parse(mine.look, null), faces: mine.faces }, agents: all('SELECT * FROM agents WHERE user_id=? AND plain=0 ORDER BY place,created', c.user.id).map(agentView), folders: foldersOf(c.user.id), plain: agentView(plainOf(c.user.id)), status: await status(c.user.id), unseen: get('SELECT COUNT(*) n FROM feed WHERE user_id=? AND seen=0', c.user.id).n, needs: needs(c.user.id) }); },
  async 'POST /api/password'(c) {
    const b = await c.json(); await signIn(c.user.email, b.current, 'home'); const { checkPassword, hashPassword } = await import('./auth.js'); checkPassword(b.next);
    update('users', c.user.id, { pw: await hashPassword(b.next) }); run('DELETE FROM sessions WHERE user_id=? AND hash<>?', c.user.id, c.user.hash); c.send(200, { ok: true });
  },
  async 'PATCH /api/me'(c) { const b = await c.json(); if (b.faces !== undefined && !STYLES.includes(b.faces)) fail(400, 'This kind of avatar does not exist.'); if (b.look || b.faces) { update('users', c.user.id, { ...(b.look && { look: JSON.stringify(lookOf(b.look)) }), ...(b.faces && { faces: b.faces }) }); if (b.name === undefined) return c.send(200, { ok: true }); } const name = text(b.name, 80); if (!name) fail(400, 'Enter a name.'); update('users', c.user.id, { name }); c.send(200, { ok: true }); },
  'GET /api/sessions': (c) => c.send(200, all('SELECT hash,label,created,seen FROM sessions WHERE user_id=? ORDER BY seen DESC', c.user.id).map((s) => ({ id: s.hash.slice(0, 16), label: s.label, seen: s.seen, current: s.hash === c.user.hash }))),
  'DELETE /api/sessions/:id'(c) { run('DELETE FROM sessions WHERE user_id=? AND substr(hash,1,16)=?', c.user.id, c.params.id); c.send(200, { ok: true }); },
  'GET /api/events'(c) {
    c.res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); c.res.write(': hello\n\n');
    const quiet = c.query.get('only') === 'notify';
    // A device that was signed out hears nothing more, also when its stream was already open.
    const write = (t) => get('SELECT 1 FROM sessions WHERE hash=?', c.user.hash) ? c.res.write(t) : c.res.end();
    const off = listen(c.user.id, (e) => { if (!quiet || e.type === 'notify') write(`data: ${JSON.stringify(e)}\n\n`); }, quiet); const beat = setInterval(() => write(': beat\n\n'), 20_000);
    c.res.on('close', () => { clearInterval(beat); off(); });
  },

  // Agents
  async 'POST /api/agents'(c) { const b = await c.json(); c.send(200, agentView(createAgent(c.user.id, b, b.models ? { models: agentModels(c.user.id, b.models) } : {}))); },
  async 'PATCH /api/agents/:id'(c) { const a = realAgent(c); const b = await c.json(); update('agents', c.params.id, { ...agentFields(b, true), ...(b.models && { models: agentModels(c.user.id, b.models, a) }) }); if (b.models) learnVoices(); emit(c.user.id, 'changed', { what: 'agents' }); c.send(200, agentView(own('agents', c))); },
  async 'DELETE /api/agents/:id'(c) { const a = realAgent(c); const mine = all('SELECT id,place FROM threads WHERE agent_id=?', a.id); for (const t of mine) { stopThread(t.id); apps.stop(t.id); closeTerminal(t.id); } await browser.closeBrowser(a.id); await dropFiles(a); dropMate(a); dropWorker(a); closeRoom(c.user.id, a.id); run('DELETE FROM agents WHERE id=?', a.id); await rm(join(HOME, 'profiles', a.id), { recursive: true, force: true }); for (const t of mine) if (t.place === 'cloud') await removeSandbox(t.id); emit(c.user.id, 'changed', { what: 'agents' }); c.send(200, { ok: true }); },

  // The order in the side bar, and the folders there. What is not in the list keeps its folder and comes last.
  async 'PUT /api/agents/order'(c) {
    const b = await c.json(); if (!Array.isArray(b.folders) || !Array.isArray(b.agents)) fail(400, 'Send the folders and the agents.'); if (b.folders.length > 50) fail(400, 'There is room for 50 folders.');
    const folders = []; for (const f of b.folders) { const key = text(f?.id, 40); const name = text(f?.name, 40); if (!/^[\w-]+$/.test(key) || folders.some((x) => x.id === key)) fail(400, 'That folder is not right.'); if (!name) fail(400, 'Give the folder a name.'); folders.push({ id: key, name }); }
    const mine = all('SELECT id,folder FROM agents WHERE user_id=? AND plain=0 ORDER BY place,created', c.user.id); const known = new Map(mine.map((a) => [a.id, a])); const list = []; const there = (k) => folders.some((f) => f.id === k) ? k : '';
    for (const a of b.agents) { const key = text(a?.id, 40); if (!known.delete(key)) continue; list.push({ id: key, folder: there(text(a.folder, 40)) }); } for (const a of known.values()) list.push({ id: a.id, folder: there(a.folder) });
    run('BEGIN IMMEDIATE'); try { update('users', c.user.id, { folders: JSON.stringify(folders) }); list.forEach((a, i) => update('agents', a.id, { folder: a.folder, place: i + 1 })); run('COMMIT'); } catch (e) { run('ROLLBACK'); throw e; }
    emit(c.user.id, 'changed', { what: 'agents' }); c.send(200, { folders, agents: list });
  },

  // Chats
  // One conversation per agent: its chats in order, a few at a time, from just before one chat back to another
  // What is kept in a vault only goes in. No answer of this server ever holds a value again.
  'GET /api/agents/:id/vault': (c) => { realAgent(c); c.send(200, vault.list(c.params.id)); },
  async 'POST /api/agents/:id/vault'(c) { c.send(200, vault.add(realAgent(c), await c.json())); },
  async 'PATCH /api/vault/:id'(c) { c.send(200, vault.change(own('vault', c), await c.json())); },
  'DELETE /api/vault/:id'(c) { vault.remove(own('vault', c)); c.send(200, { ok: true }); },
  'GET /api/agents/:id/chat'(c) {
    const a = own('agents', c); const list = all("SELECT * FROM threads t WHERE agent_id=? AND kind='chat' AND project='' AND page='' AND EXISTS(SELECT 1 FROM messages WHERE thread_id=t.id) ORDER BY created DESC", a.id); const at = (key) => list.findIndex((t) => t.id === c.query.get(key));
    const from = at('before') + 1; const to = Math.min(list.length, Math.max(from + 4, at('until') + 1)); const waiting = (t) => waitingIn(t.id);
    c.send(200, { latest: list[0]?.id || '', more: to < list.length, chats: list.slice(from, to).reverse().map((t) => ({ thread: threadView(t), messages: agentLoop.messagesOf(t.id), approvals: waiting(t) })) });
  },
  'GET /api/threads'(c) { const kind = c.query.get('kind') || 'chat'; const agent = c.query.get('agent'); c.send(200, all(`SELECT * FROM threads WHERE user_id=? AND automation='' AND page='' AND ${kind === 'all' ? "kind IN ('chat','code')" : 'kind=?'} ${agent ? 'AND agent_id=?' : ''} ORDER BY pinned<>'' DESC,updated DESC LIMIT 300`, c.user.id, ...(kind === 'all' ? [] : [kind]), ...(agent ? [agent] : [])).map(threadView)); },
  async 'POST /api/threads'(c) { const b = await c.json(); const a = agentFor(c, b); const code = b.kind === 'code'; const cloud = code && b.cloud ? cleanTask(b) : undefined; const on = code && !cloud ? await folderOn(c.user.id, text(b.deviceId, 60), typeof b.cwd === 'string' ? b.cwd : '') : undefined; const provider = code ? providerFor(c, text(b.provider, 20), on?.device_id || '') : ''; c.send(200, threadView(agentLoop.newThread(a, { provider, ...(code && sessionModel(provider, b)), kind: code ? 'code' : 'chat', title: text(b.title, 80), ...from(c), ...(on && { device: on.device }), cloud, on, project: !code && b.project ? own('projects', c, text(b.project)).id : '', page: !code && b.page ? pageFor(c.user.id, b.page) : '', cwd: on?.cwd || '', trust: !code ? '' : TRUST.includes(b.trust) ? b.trust : c.agent ? '' : config.codeTrust }))); },
  'GET /api/threads/:id': (c) => { const t = own('threads', c); c.send(200, { thread: threadView(t), messages: agentLoop.messagesOf(t.id), approvals: waitingIn(t.id) }); },
  async 'PATCH /api/threads/:id'(c) { const t = own('threads', c); const b = await c.json();
    if (t.kind === 'chat' && !isPlain(t.agent_id) && (b.title !== undefined || b.project !== undefined)) fail(400, 'A chat with an agent keeps its name and place.');
    update('threads', c.params.id, { ...changeModel(t, b), ...(b.title !== undefined && { title: text(b.title, 80) }), ...(TRUST.includes(b.trust) && { trust: b.trust }), ...(b.pinned !== undefined && { pinned: b.pinned ? '1' : '' }), ...(b.project !== undefined && { project: b.project ? own('projects', c, text(b.project)).id : '' }) }); emit(c.user.id, 'changed', { what: 'threads' }); c.send(200, threadView(own('threads', c))); },
  // A computer can come back under a new id, for example after a new installation. You open the session there, and it goes on there.
  async 'POST /api/threads/:id/computer'(c) { const t = own('threads', c); if (t.place !== 'device') fail(400, 'This session does not run on one of your computers.'); const id = text((await c.json()).deviceId, 60);
    if (id !== t.device_id) { if (online(t) || agentLoop.busy(t.id)) fail(409, `This session is open on ${t.device}.`); const on = await folderOn(c.user.id, id, t.cwd); closeCoder(t.id); apps.stop(t.id); closeTerminal(t.id); update('threads', t.id, { device_id: on.device_id, device: on.device, cwd: on.cwd }); emit(c.user.id, 'changed', { what: 'threads' }); }
    c.send(200, threadView(own('threads', c))); },
  'DELETE /api/threads/:id'(c) { const t = own('threads', c); agentLoop.stopTurn(c.params.id); dropTask(t.id); closeCoder(t.id); apps.stop(t.id); closeTerminal(t.id); run('DELETE FROM threads WHERE id=?', c.params.id); if (t.place === 'cloud') removeSandbox(t.id)?.catch((e) => console.error(e.message)); emit(c.user.id, 'changed', { what: 'threads' }); c.send(200, { ok: true }); },
  async 'POST /api/threads/:id/messages'(c) {
    const t = own('threads', c); const b = await c.json(); const content = text(b.content, 40_000); await reach(t);
    const files = (Array.isArray(b.files) ? b.files : []).slice(0, 8).map((f) => fileOf(c.user.id, f)).filter(Boolean).map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size }));
    if (!content && !files.length) fail(400, 'Write a message first.');
    if (agentLoop.answered(t.id)) emit(c.user.id, 'changed', { what: 'feed' });
    const page = pageNote(c.user.id, b.page);
    const m = agentLoop.say(t.id, content, { ...(b.setup && { setup: true }), ...(page && { page }), ...(files.length && { files }), ...(b.voice && { voice: true, greeting: agentLoop.greeting(t.id) }), ...(b.think && { think: true }), ...(b.research && { research: true }) });
    emit(c.user.id, 'message', { threadId: t.id, message: m });
    wake(t.id).catch((e) => console.error(e));
    c.send(200, m);
  },
  async 'POST /api/threads/:id/greet'(c) {
    const t = own('threads', c); const b = await c.json(); const agent = get('SELECT * FROM agents WHERE id=?', t.agent_id); warmCall(agent);
    c.send(200, { text: await agentLoop.pickUp(t, agent, c.user.name, text(b.language, 12).replace(/[^\w-]/g, '') || 'en', c.signal) || 'Hi!' });
    agentLoop.prime(t.id); // it reads the chat while it says hello, so the first answer comes fast
  },
  'POST /api/threads/:id/stop'(c) { own('threads', c); stopThread(c.params.id); c.send(200, { ok: true }); },
  async 'POST /api/threads/:id/retry'(c) { const t = own('threads', c); await reach(t); if (agentLoop.busy(t.id)) fail(409, 'This chat is still busy.'); const last = get('SELECT * FROM messages WHERE thread_id=? ORDER BY id DESC LIMIT 1', t.id); if (parse(last?.data).watch) fail(409, 'There is nothing to answer again here.'); if (t.engine) forget(t.id); if (last?.role === 'assistant') run('DELETE FROM messages WHERE id=?', last.id); emit(c.user.id, 'rewound', { threadId: t.id }); wake(t.id).catch((e) => console.error(e)); c.send(200, { ok: true }); },
  async 'POST /api/threads/:id/edit'(c) {
    const t = own('threads', c); await reach(t); const b = await c.json(); const content = text(b.content, 40_000); await reach(t); if (!content) fail(400, 'Write a message first.'); if (agentLoop.busy(t.id)) fail(409, 'This chat is still busy.');
    const data = agentLoop.rewind(t, Number(b.messageId)) || fail(404, 'That message does not exist any more.');
    const m = agentLoop.say(t.id, content, data); emit(c.user.id, 'rewound', { threadId: t.id }); wake(t.id).catch((e) => console.error(e)); c.send(200, m);
  },
  async 'POST /api/approvals/:id'(c) { agentLoop.decide(c.user.id, c.params.id, (await c.json()).answer); c.send(200, { ok: true }); },
  'GET /api/search'(c) { const q = text(c.query.get('q'), 100); c.send(200, q.length < 2 ? [] : [...all("SELECT id,title,kind,agent_id AS agentId,'' AS text,updated AS created FROM threads WHERE user_id=? AND automation='' AND kind IN ('chat','code') AND instr(lower(title),lower(?))>0 ORDER BY updated DESC LIMIT 12", c.user.id, q), ...all("SELECT t.id,t.title,t.kind,t.agent_id AS agentId,substr(m.content,max(1,instr(lower(m.content),lower(?))-40),140) AS text,m.created FROM messages m JOIN threads t ON t.id=m.thread_id WHERE t.user_id=? AND t.automation='' AND instr(lower(m.content),lower(?))>0 ORDER BY m.id DESC LIMIT 30", q, c.user.id, q)].filter((x, i, l) => l.findIndex((y) => y.id === x.id) === i)); },

  // Projects: instructions and files that every chat in them knows
  'GET /api/projects': (c) => c.send(200, all('SELECT p.id,p.name,p.updated,p.instructions,p.files,(SELECT COUNT(*) FROM threads t WHERE t.project=p.id) AS chats FROM projects p WHERE p.user_id=? ORDER BY p.updated DESC', c.user.id).map((p) => ({ ...p, instructions: p.instructions.slice(0, 200), files: parse(p.files, []).length, agents: all('SELECT agent_id id,MAX(updated) at FROM threads WHERE project=? AND user_id=? GROUP BY agent_id ORDER BY at DESC', p.id, c.user.id).map((x) => x.id).filter((x) => !isPlain(x)).slice(0, 4) }))),
  async 'POST /api/projects'(c) { const name = text((await c.json()).name, 80); if (!name) fail(400, 'Give the project a name.'); const row = { id: id(), user_id: c.user.id, name, created: now(), updated: now() }; insert('projects', row); emit(c.user.id, 'changed', { what: 'projects' }); c.send(200, { id: row.id }); },
  'GET /api/projects/:id'(c) { const p = own('projects', c); c.send(200, { id: p.id, name: p.name, instructions: p.instructions, files: parse(p.files, []).map((f) => fileOf(c.user.id, f)).filter(Boolean).map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size })), threads: all('SELECT * FROM threads WHERE user_id=? AND project=? ORDER BY updated DESC LIMIT 200', c.user.id, p.id).map(threadView) }); },
  async 'PATCH /api/projects/:id'(c) {
    own('projects', c); const b = await c.json(); const p = { updated: now() };
    if (b.name !== undefined) p.name = text(b.name, 80) || fail(400, 'Give the project a name.'); if (b.instructions !== undefined) p.instructions = text(b.instructions, 8000);
    if (Array.isArray(b.files)) p.files = JSON.stringify(b.files.slice(0, 40).map((f) => fileOf(c.user.id, f)?.id).filter(Boolean));
    update('projects', c.params.id, p); emit(c.user.id, 'changed', { what: 'projects' }); c.send(200, { ok: true });
  },
  'DELETE /api/projects/:id'(c) { const p = own('projects', c); run("UPDATE threads SET project='' WHERE project=? AND user_id=?", p.id, c.user.id); run('DELETE FROM projects WHERE id=?', p.id); emit(c.user.id, 'changed', { what: 'projects' }); c.send(200, { ok: true }); },

  // A page an agent wrote, shown in a frame of its own: it runs, but without network, cookies or a way to the app.
  async 'POST /api/previews'(c) { const { html } = await c.json(2_000_000); if (typeof html !== 'string' || !html) fail(400, 'There is nothing to show.'); const key = id(); previews.set(key, { user: c.user.id, html }); if (previews.size > 50) previews.delete(previews.keys().next().value); c.send(200, { id: key }); },
  'GET /api/previews/:id'(c) { const p = previews.get(c.params.id); if (p?.user !== c.user.id) fail(404, 'This preview has closed. Open it again.'); c.bytes(Buffer.from(p.html), 'text/html; charset=utf-8', { 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'" }); },

  // Tasks
  'GET /api/activity': (c) => { const u = c.user.id; c.send(200, {
    approvals: all("SELECT id,agent_id AS agentId,thread_id AS threadId,title,detail,repeatable FROM approvals WHERE user_id=? AND status='waiting' ORDER BY created", u).map((a) => ({ ...a, detail: parse(a.detail) })),
    feed: all('SELECT id,agent_id AS agentId,thread_id AS threadId,title,body,seen,need,schedule_id AS scheduleId,created FROM feed WHERE user_id=? ORDER BY need DESC,created DESC LIMIT 60', u).map((f) => ({ ...f, need: !!f.need })),
    goals: all('SELECT * FROM goals WHERE user_id=? ORDER BY updated DESC LIMIT 60', u).map(taskView),
    schedules: all('SELECT * FROM schedules WHERE user_id=? ORDER BY enabled DESC,next', u).map((s) => ({ id: s.id, agentId: s.agent_id, kind: s.kind, title: s.title, prompt: s.prompt, rule: parse(s.rule), when: agentLoop.describe(parse(s.rule)), next: s.next, last: s.last, enabled: !!s.enabled, note: s.note, outcome: s.outcome, until: s.until, nights: !!s.nights, fails: s.fails, busy: !!s.thread_id && agentLoop.busy(s.thread_id) })),
  }); },
  'POST /api/feed/seen'(c) { run('UPDATE feed SET seen=1 WHERE user_id=?', c.user.id); emit(c.user.id, 'changed', { what: 'seen' }); c.send(200, { ok: true }); },
  'POST /api/feed/:id/done'(c) { own('feed', c); update('feed', c.params.id, { need: 0, seen: 1 }); emit(c.user.id, 'changed', { what: 'feed' }); c.send(200, { ok: true }); },
  'DELETE /api/feed/:id'(c) { own('feed', c); run('DELETE FROM feed WHERE id=?', c.params.id); emit(c.user.id, 'changed', { what: 'feed' }); c.send(200, { ok: true }); },
  'GET /api/audit': (c) => c.send(200, all('SELECT a.id,a.tool,a.access,a.title,a.status,a.created,a.thread_id AS threadId,g.name AS agent FROM audit a LEFT JOIN agents g ON g.id=a.agent_id WHERE a.user_id=? ORDER BY a.id DESC LIMIT 200', c.user.id)),
  async 'POST /api/goals'(c) { const b = await c.json(); const a = agentFor(c, b); const task = text(b.task, 8000); if (!task) fail(400, 'Describe the goal.'); const g = startTask({ agent: a, title: text(b.title, 80) || task.slice(0, 60), text: task }); c.send(200, { id: g.id, threadId: g.thread_id }); },
  async 'POST /api/schedules'(c) { const b = await c.json(); c.send(200, planned(agentFor(c, b), { ...b, title: text(b.title, 80) || text(b.prompt, 60) }, b.kind === 'watch' ? 'watch' : 'do')); },
  async 'PATCH /api/schedules/:id'(c) {
    const s = own('schedules', c); const b = await c.json(); const o = {};
    if (['title', 'prompt', 'rule', 'until', 'nights'].some((k) => b[k] !== undefined)) planned(get('SELECT * FROM agents WHERE id=?', s.agent_id), { title: s.title, prompt: s.prompt, rule: parse(s.rule), until: s.until, nights: s.nights, ...b, replaces: s.id }, s.kind);
    if (b.enabled !== undefined) { o.enabled = b.enabled ? 1 : 0; if (b.enabled) { o.next = agentLoop.nextOf(own('schedules', c)); o.fails = 0; if (!o.next) fail(400, 'That time is in the past. Pick a new one.'); } } else if (!s.enabled && s.next) o.enabled = 0;
    update('schedules', s.id, o); emit(c.user.id, 'changed', { what: 'schedules' }); c.send(200, { ok: true });
  },
  'POST /api/schedules/:id/run'(c) { agentLoop.testSchedule(own('schedules', c)).catch((e) => console.error(e)); c.send(200, { ok: true }); },
  // Paying without asking. Only here, only for somebody who is signed in to the app, and only with the yes of the dialog that says what it means.
  async 'POST /api/agents/:id/pay'(c) { const a = realAgent(c); const b = await c.json(); if (typeof b.on !== 'boolean') fail(400, 'Say on or off.'); if (b.on && b.sure !== true) fail(400, 'Confirm this first.'); update('agents', a.id, { pay: b.on ? 1 : 0 });
    insert('audit', { user_id: c.user.id, agent_id: a.id, thread_id: '', tool: 'pay_setting', access: 'owner', title: b.on ? 'Turned on paying without asking' : 'Turned off paying without asking', status: 'done', created: now() }); emit(c.user.id, 'changed', { what: 'agents' }); c.send(200, { pay: b.on }); },
  // The whole computer, in the same way.
  async 'GET /api/agents/:id/server'(c) { c.send(200, await deskState(realAgent(c))); },
  async 'POST /api/agents/:id/server'(c) { const a = realAgent(c); const b = await c.json(); if (typeof b.on !== 'boolean') fail(400, 'Say on or off.'); if (b.on && b.sure !== true) fail(400, 'Confirm this first.'); update('agents', a.id, { server: b.on ? 1 : 0 });
    insert('audit', { user_id: c.user.id, agent_id: a.id, thread_id: '', tool: 'server_setting', access: 'owner', title: b.on ? 'Turned on server access' : 'Turned off server access', status: 'done', created: now() }); emit(c.user.id, 'changed', { what: 'agents' }); c.send(200, { server: b.on }); },
  // macOS asks on the screen of the server itself; only somebody there can say yes.
  async 'POST /api/agents/:id/server/ask'(c) { const a = realAgent(c); if (!a.server) fail(400, 'Turn on server access first.'); c.send(200, await deskState(a, true)); },
  'DELETE /api/schedules/:id'(c) { const s = own('schedules', c); if (s.thread_id) agentLoop.stopTurn(s.thread_id); run('DELETE FROM schedules WHERE id=?', s.id); emit(c.user.id, 'changed', { what: 'schedules' }); c.send(200, { ok: true }); },

  // Files, pictures, voice
  async 'POST /api/files'(c) { const bytes = await c.raw(25_000_000); if (!bytes.length) fail(400, 'That file is empty.'); c.send(200, await saveFile(c.user.id, { name: decodeURIComponent(c.req.headers['x-name'] || 'file'), bytes, source: 'upload' })); },
  'GET /api/files': (c) => c.send(200, all("SELECT id,name,mime,size,source,prompt,created FROM files WHERE user_id=? AND agent_id='' AND source NOT IN ('part','desktop') ORDER BY created DESC LIMIT 300", c.user.id)),
  async 'GET /api/files/:id'(c) { const f = own('files', c); const safe = /^(image|audio)\//.test(f.mime); const b = await readFile(f.path).catch(() => fail(404, 'That file is gone.')); c.bytes(b, safe ? f.mime : 'application/octet-stream', { 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Content-Disposition': `${safe && !c.query.has('download') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}` }); },
  async 'DELETE /api/files/:id'(c) { const f = own('files', c); if (f.agent_id) fail(400, 'Delete this file on the page of the agent.'); run('DELETE FROM files WHERE id=?', f.id); await rm(f.path, { force: true }); await rm(`${f.path}.txt`, { force: true }); run('DELETE FROM studio_pictures WHERE id=? AND user_id=?', f.id, c.user.id); c.send(200, { ok: true }); },
  async 'POST /api/images'(c) { const b = await c.json(); const [width, height] = b.shape === 'wide' ? [1152, 864] : b.shape === 'tall' ? [864, 1152] : [1024, 1024]; c.send(200, await make(c.user.id, { prompt: text(b.prompt, 2000), ...(b.edit && { sources: [text(b.edit)], parent: text(b.edit) }) }, { width, height })); },
  async 'POST /api/speech'(c) { const b = await c.json(); const t = text(b.text, 2000); if (!t) fail(400, 'Nothing to say.'); const r = await speech({ text: t, agent: b.agentId ? own('agents', c, text(b.agentId)) : undefined, voice: text(b.voice, 80), hint: text(b.hint, 600), language: text(b.language, 12).slice(0, 2).toLowerCase(), signal: c.signal, meta: { userId: c.user.id } }); c.bytes(r.bytes, r.mime, { ...(/^[a-z]{2}$/.test(r.language) && { 'X-Language': r.language }) }); },
  async 'POST /api/transcribe'(c) { c.send(200, { text: await transcribe({ bytes: await c.raw(25_000_000), mime: 'audio/wav', language: /^[a-z]{2}$/.test(c.query.get('language')) ? c.query.get('language') : undefined, signal: c.signal, meta: { userId: c.user.id } }) }); },


  // Code
  // The computers that have Qowdi open now, with the folders they opened there.
  'GET /api/code/computers': (c) => c.send(200, computers(c.user.id).map((d) => ({ ...d, folders: d.folders.map((p) => ({ path: p, name: home(p) })) }))),
  async 'GET /api/code/:id/files'(c) { const t = own('threads', c); if (t.kind !== 'code') fail(400, 'This chat has no project.'); c.send(200, await (await codeOn(t)).list({ limit: 1500 })); },
  async 'GET /api/code/:id/file'(c) { const t = own('threads', c); const on = await codeOn(t); let r; try { r = await on.read({ path: c.query.get('path'), max: 500_000 }); } catch (e) { fail(e.status || 404, e.message); } c.send(200, { text: r.text }); },
  async 'GET /api/code/:id/diff'(c) { const t = own('threads', c); if (t.kind !== 'code') fail(400, 'This chat has no project.'); c.send(200, t.place === 'cloud' ? { git: true, text: await cloudDiff(t) } : await gitOf(await codeOn(t))); },
  async 'GET /api/code/:id/commit'(c) { const t = own('threads', c); if (t.kind !== 'code' || t.place === 'cloud') fail(400, 'This chat has no project on a computer.'); c.send(200, await commitOf(await codeOn(t), c.query.get('id') || '')); },
  // The app of a session and where to look at it.
  async 'GET /api/code/:id/app'(c) { const t = own('threads', c); c.send(200, await apps.view(t, codeNow(t), { secure: c.secure, host: c.req.headers.host })); },
  async 'POST /api/code/:id/app'(c) { const t = own('threads', c); if (t.kind !== 'code') fail(400, 'This chat has no project.'); const b = await c.json(); const on = await codeOn(t); await apps.start(t, on, { command: text(b.command, 2000) }); c.send(200, await apps.view(t, on, { secure: c.secure, host: c.req.headers.host })); },
  async 'POST /api/code/:id/faults'(c) { const t = own('threads', c); const app = apps.appOf(t.id); if (app) apps.hear(app, await c.json()); c.send(200, { ok: true }); },
  'DELETE /api/code/:id/app'(c) { own('threads', c); apps.stop(c.params.id); c.send(200, { ok: true }); },
  // What is on the terminal's screen, for as long as you look
  async 'GET /api/code/:id/terminal'(c) {
    const t = own('threads', c); if (t.kind !== 'code') fail(400, 'This chat has no project.'); let beat; const { res } = c; const live = () => get('SELECT 1 FROM sessions WHERE hash=?', c.user.hash);
    const off = await watchTerminal(t.id, () => codeOn(t), { cols: c.query.get('cols'), rows: c.query.get('rows') }, { gone: () => res.destroyed, begin() { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); res.flushHeaders(); }, write: (s) => live() ? res.write(s) : res.end(), end: () => res.end() });
    if (!off) return; if (res.destroyed) return off(); beat = setInterval(() => { if (!live()) res.end(); }, 20_000); res.once('close', () => { clearInterval(beat); off(); });
  },
  async 'POST /api/code/:id/terminal'(c) { const t = own('threads', c); typeIn(t.id, await c.json()); c.send(200, { ok: true }); },
  'DELETE /api/code/:id/terminal'(c) { closeTerminal(own('threads', c).id); c.send(200, { ok: true }); },
  async 'GET /api/code/:id/zip'(c) {
    const t = own('threads', c); if (t.place !== 'cloud') fail(400, 'These files are already on your computer.'); const { file, size } = await packed(t);
    c.res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': size, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${(t.title || 'project').replace(/[^\w -]/g, '').trim().slice(0, 60) || 'project'}.zip"` });
    const s = file.createReadStream(); s.once('error', () => c.res.destroy()); c.res.once('close', () => s.destroy()); s.pipe(c.res);
  },
  async 'POST /api/code/:id/pr'(c) {
    const t = own('threads', c); if (t.place !== 'cloud') fail(400, 'Only a cloud task can open a pull request.'); if (agentLoop.busy(t.id)) fail(409, 'The agent is still working. Wait until it is done.');
    const b = await c.json(); const last = get("SELECT content FROM messages WHERE thread_id=? AND role='assistant' AND content<>'' ORDER BY id DESC LIMIT 1", t.id)?.content || '';
    c.send(200, threadView(await pullRequest(t, { title: text(b.title, 120).split('\n')[0] || t.title || text(get("SELECT content FROM messages WHERE thread_id=? AND role='user' ORDER BY id LIMIT 1", t.id)?.content, 72).split('\n')[0] || 'Changes', body: text(b.body, 8000) || last.slice(0, 8000) })));
  },
  async 'POST /api/code/:id/push'(c) {
    const t = own('threads', c); if (t.place !== 'cloud') fail(400, 'Only a cloud project can be pushed from here.'); if (agentLoop.busy(t.id)) fail(409, 'The agent is still working. Wait until it is done.');
    const b = await c.json(); c.send(200, threadView(await publish(t, { name: text(b.name, 100), open: b.open === true, title: t.title || 'Changes' })));
  },
  // Mailboxes, and which agent has which. Passwords only go in.
  'GET /api/mailboxes': (c) => c.send(200, all('SELECT * FROM mailboxes WHERE user_id=? ORDER BY created', c.user.id).map((b) => mailboxes.view(b))),
  async 'POST /api/mailboxes'(c) { c.send(200, await mailboxes.make(c.user, await c.json())); },
  'GET /api/mailboxes/:id': (c) => c.send(200, mailboxes.view(own('mailboxes', c), true)),
  async 'PATCH /api/mailboxes/:id'(c) { c.send(200, await mailboxes.change(own('mailboxes', c), await c.json())); },
  async 'DELETE /api/mailboxes/:id'(c) { await mailboxes.remove(own('mailboxes', c)); c.send(200, { ok: true }); },
  async 'POST /api/mailboxes/:id/check'(c) { const b = own('mailboxes', c); if (isHere(b)) return c.send(200, await checkRecords(b)); mailboxes.checkNow(b); c.send(200, { ok: true }); },
  'GET /api/connectors/:id/mail': (c) => c.send(200, mailboxes.guess(own('connectors', c))),
  'GET /api/mail': (c) => c.send(200, mailboxes.allLinks(c.user)),
  'GET /api/agents/:id/mail': (c) => c.send(200, mailboxes.linksOf(realAgent(c))),
  // Its mail, to read next to the chat
  async 'GET /api/agents/:id/mail/:link/messages'(c) { c.send(200, await peek(realAgent(c), c.params.link, c.query.get('q') || '')); },
  async 'GET /api/agents/:id/mail/:link/messages/:key'(c) { c.send(200, leafView(await leaf(realAgent(c), c.params.link, c.params.key))); },
  async 'GET /api/agents/:id/mail/:link/messages/:key/files/:n'(c) { const m = await leaf(realAgent(c), c.params.link, c.params.key, true); const f = m.files[Number(c.params.n)] || fail(404, 'This attachment is not there any more.'); c.bytes(Buffer.from(f.content), 'application/octet-stream', { 'Cache-Control': 'no-store', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name || 'file')}` }); },
  async 'POST /api/agents/:id/mail'(c) { c.send(200, await mailboxes.link(realAgent(c), await c.json())); },
  async 'PATCH /api/mail/:id'(c) { c.send(200, await mailboxes.changeLink(own('mailbox_agents', c), await c.json())); },
  'DELETE /api/mail/:id'(c) { mailboxes.unlink(own('mailbox_agents', c)); c.send(200, { ok: true }); },
  'GET /api/automations': (c) => c.send(200, all('SELECT * FROM automations WHERE user_id=? ORDER BY enabled DESC,created DESC', c.user.id).map((a) => automations.view(a))),
  async 'POST /api/automations'(c) { c.send(200, await automations.make(c.user, await c.json())); },
  'GET /api/automations/:id': (c) => c.send(200, automations.view(own('automations', c), true)),
  async 'PATCH /api/automations/:id'(c) { c.send(200, await automations.change(own('automations', c), await c.json())); },
  'DELETE /api/automations/:id'(c) { automations.remove(own('automations', c)); c.send(200, { ok: true }); },
  'POST /api/automations/:id/run'(c) { automations.start(own('automations', c)); c.send(200, { ok: true }); },
  async 'GET /api/github'(c) { c.send(200, await repos()); },
  async 'GET /api/github/branches'(c) { c.send(200, await branches(c.query.get('repo'))); },

  // Skills, connectors, catalog
  'GET /api/skills': (c) => c.send(200, all('SELECT id,name,description,instructions FROM skills WHERE user_id=? ORDER BY name', c.user.id)),
  async 'POST /api/skills'(c) { const b = await c.json(); const name = text(b.name, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); const instructions = text(b.instructions, 12_000); if (!name || !instructions) fail(400, 'Give the skill a name and instructions.'); run('INSERT INTO skills(id,user_id,name,description,instructions,created) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,name) DO UPDATE SET description=excluded.description,instructions=excluded.instructions', id(), c.user.id, name, text(b.description, 200), instructions, now()); c.send(200, { ok: true }); },
  'DELETE /api/skills/:id'(c) { own('skills', c); run('DELETE FROM skills WHERE id=?', c.params.id); c.send(200, { ok: true }); },
  'GET /api/catalog': (c) => c.send(200, { agents: AGENTS, skills: SKILLS, connectors: CONNECTORS }),
  'GET /api/connectors': (c) => c.send(200, all('SELECT * FROM connectors WHERE user_id=? ORDER BY name', c.user.id).map((r) => ({ id: r.id, name: r.name, url: r.url, enabled: !!r.enabled, free: !!r.free, tools: parse(r.tools, []).map((t) => ({ name: t.name, read: t.read })) }))),
  async 'POST /api/connectors'(c) {
    const b = await c.json(); let url; try { url = await checkUrl(b.url, true); } catch (e) { fail(400, e.message); }
    const row = { id: id(), user_id: c.user.id, name: text(b.name, 40) || new URL(url).hostname, url, auth: JSON.stringify(b.token ? { token: text(b.token, 4000) } : {}), created: now() };
    try { row.tools = JSON.stringify(await mcp.listTools(url, text(b.token, 4000))); insert('connectors', row); return c.send(200, { id: row.id }); } catch (e) {
      if (e.status !== 401 || b.token) fail(400, e.message);
      row.enabled = 0; insert('connectors', row);
      try { return c.send(200, { id: row.id, signIn: await mcp.startOAuth(row, `${https(c) ? 'https' : 'http'}://${c.req.headers.host}/api/oauth/done`, e.www) }); } catch (x) { run('DELETE FROM connectors WHERE id=?', row.id); fail(400, x.message); }
    }
  },
  async 'PATCH /api/connectors/:id'(c) { own('connectors', c); const b = await c.json(); update('connectors', c.params.id, Object.fromEntries(['enabled', 'free'].filter((k) => typeof b[k] === 'boolean').map((k) => [k, b[k] ? 1 : 0]))); c.send(200, { ok: true }); },
  'DELETE /api/connectors/:id'(c) { own('connectors', c); run('DELETE FROM connectors WHERE id=?', c.params.id); c.send(200, { ok: true }); },
  async 'GET /api/oauth/done'(c) {
    const state = c.query.get('state'); const row = state && all('SELECT * FROM connectors WHERE user_id=?', c.user.id).find((r) => parse(r.auth).oauth?.state === state); let note = 'connected';
    try { if (!row || !c.query.get('code')) throw new Error('no code'); await mcp.finishOAuth(row, c.query.get('code')); update('connectors', row.id, { tools: JSON.stringify(await mcp.listTools(row.url, await mcp.authFor(row))), enabled: 1 }); } catch (e) { console.error('Connector sign-in failed:', e.message); note = 'failed'; }
    c.res.writeHead(302, { Location: `/settings/mcp?${note}` }).end();
  },

  // Settings and platform
  async 'PATCH /api/settings'(c) {
    const b = await c.json();
    if (b.openrouterKey !== undefined) { const k = text(b.openrouterKey, 300); if (k && !/^sk-or-[\w-]+$/.test(k)) fail(400, 'An OpenRouter key starts with sk-or-.'); saveSecret('OPENROUTER_API_KEY', k); }
    if (b.veniceKey !== undefined) { const k = text(b.veniceKey, 300); if (k) { if (!/^[\w.~-]{8,}$/.test(k)) fail(400, 'That is not a Venice key.'); await checkVenice(k); } saveSecret('VENICE_API_KEY', k); }
    if (b.githubToken !== undefined) { const k = text(b.githubToken, 300); if (k) { if (!/^[\w-]+$/.test(k)) fail(400, 'That is not a GitHub token.'); await github('/user', null, { token: k }); } saveSecret('GITHUB_TOKEN', k); }
    if (b.openrouter) { const p = {}; for (const k of ['chat', 'image', 'speech', 'transcribe', 'voice']) if (b.openrouter[k] !== undefined) { const v = text(b.openrouter[k], 120); if (!v || (k !== 'voice' && !v.includes('/'))) fail(400, 'Use a model id such as maker/model.'); p[k] = v; } saveConfig({ openrouter: p }); if (p.speech) await loadVoices().catch(() => {}); }
    if (b.live !== undefined) saveConfig({ live: cleanLive(b.live) });
    if (b.venice) { const p = {}; for (const k of ['chat', 'image', 'edit', 'speech', 'transcribe', 'voice']) if (b.venice[k] !== undefined) { const v = text(b.venice[k], 120); if (!/^[\w.:~/ -]+$/.test(v)) fail(400, 'That is not the name of a model.'); p[k] = v; } if (p.speech && p.speech !== config.venice.speech) { await veniceVoices(p.speech).catch(() => {}); const list = config.voiceLists[voiceKey(p.speech)] || []; if (list.length && !list.includes(p.voice || config.venice.voice)) p.voice = list[0]; } saveConfig({ venice: p }); }
    if (b.engine) { if (!['local', 'openrouter', 'venice'].includes(b.engine)) fail(400, 'Unknown choice.'); if (b.engine === 'local' && !engineState().installed.chat) fail(400, 'No local model is installed yet. Install one first.'); if (isCloud(b.engine)) needKey(b.engine); if (b.engine !== config.engine) { agentLoop.stopAllTurns(); saveConfig({ engine: b.engine }); await stopAll(); warm(); } }
    if (b.memory) { if (!['full', 'balanced', 'low'].includes(b.memory)) fail(400, 'Unknown choice.'); if (b.memory !== config.memory) { const again = 'low' === b.memory || 'low' === config.memory; if (again) agentLoop.stopAllTurns(); saveConfig({ memory: b.memory }); if (again) await stopAll(); warm(); } }
    if (b.partner !== undefined) { const p = b.partner && partners(c.user.id).find((x) => (x.on ? `${x.kind}@${x.on}` : x.kind) === b.partner); if (b.partner && !p) fail(400, 'That is not installed there, or that computer is offline.'); saveConfig({ partner: b.partner || '', partnerOn: p?.name || '' }); }
    for (const [k, list, what] of [['partnerModel', 'models', 'model'], ['partnerEffort', 'efforts', 'effort']]) if (b[k] !== undefined) { if (!config.partner) fail(400, 'Choose Claude, Codex or OpenCode first.'); const all = (await partnerModels(c.user.id).catch((e) => fail(409, e.message)))[list]; if (!all.some((x) => x.id === b[k])) fail(400, all.length ? `Choose one of: ${all.map((x) => x.id).join(', ')}.` : 'There is nothing to choose here.'); const kind = config.partner.split('@')[0]; saveConfig({ partnerModels: { [kind]: { ...config.partnerModels[kind], [what]: b[k] } } }); }
    if (b.codeTrust !== undefined) { if (!TRUST.includes(b.codeTrust)) fail(400, 'Unknown choice.'); saveConfig({ codeTrust: b.codeTrust }); }
    if (b.welcome === false) saveConfig({ welcome: false });
    if (typeof b.lan === 'boolean') await setLan(b.lan).catch((e) => fail(500, `Could not open the door: ${e.message}`));
    if (typeof b.advanced === 'boolean') saveConfig({ advanced: b.advanced }); if (b.uses) saveConfig({ uses: usesFrom(c.user.id, b.uses) }); if (b.uses || typeof b.advanced === 'boolean') { warm(); emitAll('changed', { what: 'threads' }); }
    await learnVoices();
    emit(c.user.id, 'changed', { what: 'status' }); c.send(200, await status(c.user.id));
  },
  async 'POST /api/memory/free'(c) { if (!await freeMemory()) fail(409, 'The model is working. Try again when it is done.'); emitAll('changed', { what: 'status' }); c.send(200, {}); },
  async 'GET /api/openrouter/models'(c) { const kind = c.query.get('kind') || 'chat'; const q = { image: '?output_modalities=image', speech: '?output_modalities=speech', transcribe: '?output_modalities=transcription' }[kind] || ''; const r = await fetch(`https://openrouter.ai/api/v1/models${q}`, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) fail(502, 'OpenRouter did not answer.'); const d = await r.json(); c.send(200, d.data.filter((m) => !/^~|:batch$/.test(m.id) && (kind !== 'chat' || m.supported_parameters?.includes('tools'))).map((m) => ({ id: m.id, name: m.name, input: Number(m.pricing?.prompt) * 1e6, output: Number(m.pricing?.completion) * 1e6, voices: m.supported_voices || undefined }))); },
  'POST /api/playground': (c) => platform['POST /v1/chat/completions'](c),
  ...platformApi,
  'GET /api/keys': (c) => c.send(200, all('SELECT id,name,prefix,created,used FROM api_keys WHERE user_id=? AND revoked IS NULL ORDER BY created DESC', c.user.id)),
  async 'POST /api/keys'(c) { c.send(200, createKey(c.user.id, text((await c.json()).name, 80))); },
  'DELETE /api/keys/:id'(c) { own('api_keys', c); update('api_keys', c.params.id, { revoked: now() }); c.send(200, { ok: true }); },
  'GET /api/usage'(c) { const since = now() - Math.min(90, Number(c.query.get('days')) || 30) * 86400_000; const u = c.user.id; c.send(200, { days: all("SELECT date(created/1000,'unixepoch','localtime') AS day,COUNT(*) AS requests,SUM(CASE WHEN kind='chat' THEN input+output ELSE 0 END) AS tokens,SUM(cost) AS cost FROM usage WHERE user_id=? AND created>? GROUP BY day ORDER BY day", u, since), models: all("SELECT model,engine,kind,COUNT(*) AS requests,SUM(input) AS input,SUM(output) AS output,SUM(cost) AS cost FROM usage WHERE user_id=? AND created>? GROUP BY model,engine,kind ORDER BY requests DESC", u, since), log: all('SELECT u.id,u.kind,u.engine,u.model,u.input,u.output,u.cost,u.ms,u.status,u.created,k.name AS keyName FROM usage u LEFT JOIN api_keys k ON k.id=u.key_id WHERE u.user_id=? ORDER BY u.id DESC LIMIT 100', u) }); },
  'GET /api/devices': (c) => c.send(200, door()),
  // The apps to install: the line that installs the Mac app, and the command line in one file
  'GET /api/updates': (c) => c.send(200, updates(c.query.get('platform') || '')),
  'GET /api/restart': (c) => c.send(200, { working: agentLoop.busyThreads().length }),
  'POST /api/restart'(c) { if (!restart()) fail(503, 'This Qowdi cannot restart itself.'); c.send(200, { ok: true }); },
  // Installing local models and the browser from the app
  async 'GET /api/parts'(c) { c.send(200, await offer()); },
  async 'POST /api/parts'(c) { const { parts } = await c.json(); if (downloading()) fail(409, 'A model is still coming in. Wait until it is done, or pause it in Settings, Models.'); begin(Array.isArray(parts) ? parts : [], () => { emitAll('changed', { what: 'status' }); resumeDownloads(); }); c.send(200, await offer()); },
  async 'DELETE /api/parts'(c) { halt(); c.send(200, await offer()); },
  'GET /api/downloads': (c) => c.send(200, { mac: command(c), terminal: terminalCommand(c), phone: phoneApp() }),
  async 'GET /api/downloads/terminal'(c) { const file = terminalFor(c.query.get('platform') || ''); if (!file) fail(404, 'There is no terminal app for that computer here.'); c.bytes(await readFile(file), 'application/octet-stream', { 'Content-Disposition': 'attachment; filename="qowdi"' }); },
  'GET /api/push': (c) => c.send(200, { key: vapid().publicKey }),
  async 'POST /api/push'(c) { const s = await c.json(); let u; try { u = await checkUrl(s.endpoint, true); } catch { fail(400, 'That is not a push address.'); } run('INSERT OR REPLACE INTO push_subs(endpoint,user_id,sub,session) VALUES(?,?,?,?)', u, c.user.id, JSON.stringify({ endpoint: u, keys: s.keys }), c.user.hash); c.send(200, { ok: true }); },
};
