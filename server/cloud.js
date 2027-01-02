// Code Cloud: a task gets a sandbox of its own on this computer, with a fresh copy of a repository or an empty project.
// It works there on its own. With a repository it ends in a pull request.
// Two copies per task: `origin.git` belongs to the server and is the only one that ever meets the GitHub token.
// `repo` belongs to the agent. Work moves from one to the other as a bundle, so nothing the agent leaves in its copy runs with the token.
import { spawn } from 'node:child_process';
import { constants, existsSync, realpathSync } from 'node:fs';
import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HOME, config, dir, secret } from './config.js';
import { get, update } from './db.js';
import { emit } from './bus.js';
import { fail } from './fail.js';
import { freeGB } from './setup.js';
import { command, single } from './shell.js';

const API = () => (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');
const WEB = () => (process.env.GITHUB_URL || 'https://github.com').replace(/\/$/, '');
export const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
const BRANCH = /^(?!-)(?!.*(\.\.|@\{|\/\/|\.lock$))[\w./-]{1,200}$/;
export const place = (id) => join(HOME, 'sandboxes', id);
export const folder = (id) => join(place(id), 'repo');

export async function github(path, body, { token = secret('GITHUB_TOKEN'), method = body ? 'POST' : 'GET', denied, etag } = {}) {
  let r; try { r = await fetch(API() + path, { method, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'qowdi', 'X-GitHub-Api-Version': '2022-11-28', ...(token && { Authorization: `Bearer ${token}` }), ...(etag && { 'If-None-Match': etag }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000) }); } catch { fail(502, 'GitHub did not answer. Try again.'); }
  if (r.status === 304) return { same: true };
  const d = await r.json().catch(() => ({}));
  if (!r.ok) fail(r.status === 401 ? 400 : r.status === 404 ? 404 : 502, r.status === 401 ? 'GitHub did not accept the token. Add a new one under Settings, GitHub.' : r.status === 403 ? denied || 'The GitHub token may not do this. It needs access to this repository, with write access to contents and pull requests.' : r.status === 404 ? 'GitHub cannot find this repository, or your token has no access to it.' : `GitHub: ${d.errors?.[0]?.message || d.message || r.status}`);
  // Who asks for news also gets the mark to ask with next time.
  return etag === undefined ? d : { etag: r.headers.get('etag') || '', data: d };
}

// Git by the server itself: no hooks, no settings from elsewhere, and the token only in the environment of this one process.
function git(args, { cwd = HOME, token = '', timeout = 600_000 } = {}) {
  const env = { PATH: process.env.PATH, HOME: dir('sandboxes'), LANG: 'en_US.UTF-8', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', ...(token && { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `http.${WEB()}/.extraheader`, GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` }) };
  return new Promise((ok, no) => {
    const child = spawn('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'credential.helper=', '-c', 'gc.auto=0', ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], timeout, killSignal: 'SIGKILL' });
    let out = ''; let err = ''; child.stdout.on('data', (d) => { if (out.length < 1e6) out += d; }); child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.once('error', (e) => no(new Error(e.code === 'ENOENT' ? 'Git is not installed on this computer.' : e.message)));
    child.once('close', (code) => code === 0 ? ok(out.trim()) : no(new Error(/could not read Username|not found|Authentication failed|403/i.test(err) ? 'GitHub did not give access to this repository. Check its name, or add a token under Settings, GitHub.' : /rejected|non-fast-forward/i.test(err) ? 'GitHub has newer work on this branch. Ask the agent to bring it in first.' : /Remote branch .* not found/i.test(err) ? 'That branch does not exist in this repository.' : /No space left/i.test(err) ? 'There is not enough free space for this repository.' : `Git: ${err.trim().split('\n').at(-1) || `stopped with ${code}`}`)));
  });
}
async function inside(t, line, timeout = 60_000) { const r = await command(folder(t.id), line, { timeout }); if (r.code) throw new Error(`Git: ${r.out.split('\n').at(-1).slice(0, 300)}`); return r.out; }

export function cleanTask({ repo, base }) {
  repo = String(repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''); base = String(base || '').trim();
  if (!repo) return { repo: '', base: '' };
  if (!REPO.test(repo) || repo.split('/').some((x) => /^\.+$/.test(x))) fail(400, 'Choose a repository, such as owner/name.');
  if (base && !BRANCH.test(base)) fail(400, 'That is not a branch name.');
  return { repo, base };
}

const preparing = new Map();
// The copy is made when the first turn starts, so a new task opens at once.
export function ready(t) {
  if (existsSync(folder(t.id))) return folder(t.id);
  if (!preparing.has(t.id)) preparing.set(t.id, prepare(t).finally(() => preparing.delete(t.id)));
  return preparing.get(t.id);
}
async function author() { const me = secret('GITHUB_TOKEN') ? await github('/user').catch(() => null) : null; return [['user.name', me?.name || me?.login || 'Qowdi'], ['user.email', me ? `${me.id}+${me.login}@users.noreply.github.com` : 'qowdi@localhost']]; }
async function prepare(t) {
  if (await freeGB() < config.keepFreeGB + 1) throw new Error(`This would leave less than ${config.keepFreeGB} GB free on this computer.`);
  const at = place(t.id); await rm(at, { recursive: true, force: true }); dir('sandboxes', t.id); dir('sandboxes', t.id, 'tmp');
  const token = secret('GITHUB_TOKEN'); const origin = join(at, 'origin.git'); const draft = join(at, 'draft');
  if (!t.repo) return await fresh(t, draft);
  await git(['clone', '--bare', '--depth', '100', '--single-branch', ...(t.base ? ['--branch', t.base] : []), `${WEB()}/${t.repo}.git`, origin], { token });
  const base = t.base || await git(['--git-dir', origin, 'symbolic-ref', '--short', 'HEAD']);
  await git(['clone', '--no-local', '--branch', base, origin, draft]);
  for (const [k, v] of [...await author(), ['remote.origin.url', `${WEB()}/${t.repo}.git`]]) await git(['config', k, v], { cwd: draft });
  await git(['checkout', '-q', '-b', t.branch], { cwd: draft });
  return await done(t, draft, base);
}
// A new project starts empty. Its first, empty commit is what changes are compared with.
async function fresh(t, draft) {
  await git(['init', '-q', '-b', 'main', draft]);
  for (const [k, v] of await author()) await git(['config', k, v], { cwd: draft });
  await git(['commit', '-q', '--allow-empty', '-m', 'Start'], { cwd: draft }); await git(['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: draft });
  await mkdir(join(draft, '.git', 'info'), { recursive: true }); await writeFile(join(draft, '.git', 'info', 'exclude'), ['node_modules', 'dist', 'build', '.next', '.venv', '__pycache__', '.DS_Store', '*.log', ''].join('\n'));
  return await done(t, draft, 'main');
}
async function done(t, draft, base) {
  await rename(draft, folder(t.id));
  if (!get('SELECT 1 FROM threads WHERE id=?', t.id)) { await removeSandbox(t.id); throw new Error('This task was deleted.'); }
  update('threads', t.id, { base }); t.base = base; emit(t.user_id, 'changed', { what: 'threads' });
  return folder(t.id);
}
export const removeSandbox = (id) => /^[\w-]{12}$/.test(id) ? rm(place(id), { recursive: true, force: true }) : null;

const SAFE = 'git -c core.fsmonitor=false -c core.hooksPath=/dev/null';
export async function cloudDiff(t) {
  if (!existsSync(folder(t.id))) return '';
  // A copy of the index, so that looking never gets in the way of the agent's own git, or of a second device that looks too.
  return await inside(t, `export GIT_INDEX_FILE=.git/qowdi.look.$$; trap 'rm -f "$GIT_INDEX_FILE"' EXIT; cp .git/index "$GIT_INDEX_FILE" 2>/dev/null; ${SAFE} add -A -N . && ${SAFE} diff --no-ext-diff --no-textconv ${single(`origin/${t.base}`)}`, 20_000);
}

const pushing = new Set();
export async function pullRequest(t, { title, body }) {
  if (!t.repo) fail(409, 'This project is not connected to a repository.');
  const token = secret('GITHUB_TOKEN'); if (!token) fail(409, 'Add a GitHub token first, under Settings, GitHub.');
  if (!existsSync(folder(t.id))) fail(409, 'This task has not started yet.');
  if (pushing.has(t.id)) fail(409, 'The pull request is already on its way.');
  pushing.add(t.id);
  try {
    // Fenced in, without the token: collect the work on the branch and pack it.
    await inside(t, `${SAFE} add -A && (${SAFE} diff --cached --quiet || ${SAFE} commit -q --no-verify --no-gpg-sign -m ${single(title)})`);
    const n = Number(await inside(t, `${SAFE} rev-list --count ${single(`origin/${t.base}..HEAD`)}`)); if (!n) fail(409, 'There are no changes to send yet.');
    await inside(t, `rm -f .git/qowdi.bundle && ${SAFE} update-ref ${single(`refs/heads/${t.branch}`)} HEAD && ${SAFE} bundle create -q .git/qowdi.bundle ${single(`refs/heads/${t.branch}`)} ${single(`^origin/${t.base}`)}`);
    const origin = join(place(t.id), 'origin.git'); const bundle = realpathSync(join(folder(t.id), '.git', 'qowdi.bundle'));
    if (!bundle.startsWith(realpathSync(folder(t.id)))) fail(400, 'The work of this task could not be read.');
    await git(['--git-dir', origin, 'fetch', '-q', '--no-tags', bundle, `+refs/heads/${t.branch}:refs/heads/${t.branch}`]);
    await git(['--git-dir', origin, 'push', '-q', `${WEB()}/${t.repo}.git`, `refs/heads/${t.branch}:refs/heads/${t.branch}`], { token });
    if (!get('SELECT pr FROM threads WHERE id=?', t.id)?.pr) {
      const pr = await github(`/repos/${t.repo}/pulls`, { title, body, head: t.branch, base: t.base });
      if (!/^https?:\/\//.test(pr.html_url || '')) fail(502, 'GitHub did not return a pull request.');
      update('threads', t.id, { pr: pr.html_url });
    }
    emit(t.user_id, 'changed', { what: 'threads' });
    return get('SELECT * FROM threads WHERE id=?', t.id);
  } catch (e) { if (e.status) throw e; fail(502, e.message); } finally { pushing.delete(t.id); }
}
// A project of its own: the first time this makes the repository, and after that it sends new work to the same place.
export async function publish(t, { name, open, title }) {
  const token = secret('GITHUB_TOKEN'); if (!token) fail(409, 'Add a GitHub token first, under Settings, GitHub.');
  if (t.repo && t.branch !== t.base) fail(409, 'This session works on a repository. Create a pull request instead.');
  if (!existsSync(folder(t.id))) fail(409, 'This project is still empty.');
  if (!t.repo && (!/^[\w.-]{1,100}$/.test(name) || /^\.+$|\.git$/i.test(name))) fail(400, 'Use letters, numbers, dots and dashes in the name.');
  if (pushing.has(t.id)) fail(409, 'This project is already on its way.');
  pushing.add(t.id);
  try {
    const me = await github('/user', null, { token }); const by = `-c user.name=${single(me.name || me.login)} -c user.email=${single(`${me.id}+${me.login}@users.noreply.github.com`)}`;
    await inside(t, `${SAFE} add -A && (${SAFE} diff --cached --quiet || ${SAFE} ${by} commit -q --no-verify --no-gpg-sign -m ${single(title)})`);
    if (!Number(await inside(t, `${SAFE} rev-list --count refs/remotes/origin/main..HEAD`))) fail(409, 'There is nothing new to push.');
    const origin = join(place(t.id), 'origin.git');
    if (!t.repo) {
      const made = await github('/user/repos', { name, private: !open }, { token, denied: 'The GitHub token may not create repositories. Give it write access to Administration for all repositories, or make an empty repository on GitHub and start a session on that.' }).catch((e) => { if (/already exists/i.test(e.message)) fail(409, `You already have a repository named ${name}.`); throw e; });
      if (!REPO.test(made.full_name || '')) fail(502, 'GitHub did not return a repository.');
      update('threads', t.id, { repo: made.full_name, base: 'main', branch: 'main' }); Object.assign(t, { repo: made.full_name, base: 'main', branch: 'main' });
    }
    if (!existsSync(origin)) await git(['init', '-q', '--bare', origin]);
    await inside(t, `rm -f .git/qowdi.bundle && ${SAFE} bundle create -q .git/qowdi.bundle HEAD`);
    const bundle = realpathSync(join(folder(t.id), '.git', 'qowdi.bundle')); if (!bundle.startsWith(realpathSync(folder(t.id)))) fail(400, 'The work of this project could not be read.');
    await git(['--git-dir', origin, 'fetch', '-q', '--no-tags', bundle, '+HEAD:refs/heads/main']);
    const sent = await git(['--git-dir', origin, 'rev-parse', 'refs/heads/main']);
    await git(['--git-dir', origin, 'push', '-q', `${WEB()}/${t.repo}.git`, 'refs/heads/main:refs/heads/main'], { token });
    await inside(t, `rm -f .git/qowdi.bundle && ${SAFE} update-ref refs/remotes/origin/main ${single(sent)}`);
    return get('SELECT * FROM threads WHERE id=?', t.id);
  } catch (e) { if (e.status) throw e; fail(502, e.message); } finally { pushing.delete(t.id); emit(t.user_id, 'changed', { what: 'threads' }); }
}
// The project as one file to take along. Packed inside the fence, without what can be installed again.
export async function packed(t) {
  if (!existsSync(folder(t.id))) fail(409, 'This project is still empty.');
  await inside(t, `rm -f "$TMPDIR/project.zip" && zip -qry "$TMPDIR/project.zip" . -x '.git/*' 'node_modules/*' '*/node_modules/*' '.venv/*' '*/.venv/*' '*.DS_Store'`).catch(() => fail(409, 'This project is still empty.'));
  const f = await open(join(realpathSync(place(t.id)), 'tmp', 'project.zip'), constants.O_RDONLY | constants.O_NOFOLLOW); const info = await f.stat();
  if (!info.isFile() || info.size > 1e9) { await f.close(); fail(413, 'This project is too large to download.'); }
  return { file: f, size: info.size };
}
export async function repos() {
  if (!secret('GITHUB_TOKEN')) return { connected: false, login: '', repos: [] };
  const me = await github('/user'); const list = [];
  // Everything the token may see: your own, shared with you, and of your organisations
  for (let page = 1; page <= 30; page++) { const l = await github(`/user/repos?sort=pushed&per_page=100&page=${page}`); list.push(...l); if (l.length < 100) break; }
  return { connected: true, login: me.login, repos: list.map((r) => ({ name: r.full_name, base: r.default_branch, private: r.private, about: r.description || '', pushed: Date.parse(r.pushed_at) || 0, url: r.html_url, archived: !!r.archived, write: r.permissions?.push !== false })) };
}
export async function branches(repo) { return (await github(`/repos/${cleanTask({ repo }).repo}/branches?per_page=100`)).map((b) => b.name); }
