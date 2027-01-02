// Commands. In a folder of yours they run like you typed them: your shell, your tools, your settings.
// Only what runs in Qowdi's own folder is fenced in on a Mac: a cloud sandbox, and the work folder of an agent you chat with.
import { execFile, spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';

// Qowdi's own folder. Worked out here, because this file also runs on computers without the server.
const HOME = resolve(process.env.QOWDI_HOME || join(homedir(), '.qowdi'));

const quote = (p) => JSON.stringify(p);
// One word for a shell, whatever is in it
export const single = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
const PRIVATE = ['.ssh', '.aws', '.gnupg', '.config/gh', '.config/gcloud', '.config/op', '.azure', '.claude', '.codex', '.netrc', '.npmrc', '.pypirc', '.git-credentials', '.zsh_history', '.bash_history', '.docker', '.kube', '.cloudflared', 'Library/Keychains', 'Library/Cookies', 'Library/Messages', 'Library/Mail', 'Library/Application Support', 'Library/Containers', 'Library/Group Containers'].map((p) => join(homedir(), p));
// A cloud task works on someone's repository without asking, so its fence is tighter: of your home folder it reads only its own copy and developer tools.
const TOOLS = ['.nvm', '.volta', '.fnm', '.asdf', '.local/share/mise', '.local/bin', '.local/share/uv', '.pyenv', '.rbenv', '.cargo/bin', '.rustup', '.bun/bin', '.deno/bin', 'go/bin'].map((p) => join(homedir(), p));
const sandboxOf = (cwd) => { const all = join(real(HOME), 'sandboxes') + sep; return cwd.startsWith(all) ? join(all, cwd.slice(all.length).split(sep)[0]) : ''; };
const above = (p) => { const out = []; while (dirname(p) !== p) out.push(p = dirname(p)); return out; };
function strict(cwd, box) {
  const list = (kind, paths) => paths.map((p) => `(${kind} ${quote(p)})`).join(' ');
  return `(version 1)(allow default)
(deny appleevent-send) (deny lsopen) (deny job-creation)
(deny file-read* file-write* ${list('subpath', [real(dirname(homedir())), real(homedir()), real(HOME), '/Volumes', '/private/tmp', real(tmpdir())])})
(deny file-write*)
(allow file-read-metadata ${list('literal', above(cwd))})
(allow file-read* ${list('subpath', TOOLS.map(real))})
(allow file-read* file-write* ${list('subpath', [cwd, join(box, 'tmp')])})
(allow file-write* (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/fd/"))
(deny file-write* (subpath ${quote(join(cwd, '.git', 'hooks'))}) (literal ${quote(join(cwd, '.git', 'config'))}))
(deny file-write-unlink (literal ${quote(join(cwd, '.git'))}))`;
}
function profile(cwd) {
  const box = sandboxOf(cwd); if (box) return strict(cwd, box);
  const write = [cwd, real(tmpdir()), '/private/tmp'];
  return `(version 1)(allow default)
(deny appleevent-send) (deny lsopen) (deny job-creation)
(deny file-read* ${[HOME, ...PRIVATE].map((p) => `(subpath ${quote(real(p))})`).join(' ')})
(deny file-write*)
(allow file-write* ${write.map((p) => `(subpath ${quote(p)})`).join(' ')} (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/fd/"))
(allow file-read-metadata ${above(cwd).map((p) => `(literal ${quote(p)})`).join(' ')})
(allow file-read* file-write* (subpath ${quote(cwd)}))
(deny file-write* (regex #"/T/xcrun_db"))
(deny file-write* (subpath ${quote(join(cwd, '.git', 'hooks'))}) (literal ${quote(join(cwd, '.git', 'config'))}))
(deny file-write-unlink (literal ${quote(join(cwd, '.git'))}))`;
}
// Tools get their own cache here. Programs outside the fence never run what is in it.
const CACHE = join(real(tmpdir()), 'qowdi-cache');
// The real developer tools go first: Apple's stand-ins in /usr/bin keep a note of where tools live, which nobody inside the fence may touch.
const DEV = ['/var/db/xcode_select_link', '/Library/Developer/CommandLineTools'].map((p) => join(real(p), 'usr', 'bin')).find((p) => existsSync(join(p, 'git')));
const ENV = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM'];
export const fenced = process.platform === 'darwin';
// Yours, so without the fence. Everything Qowdi keeps itself is closed off.
const yours = (cwd) => !(cwd + sep).startsWith(real(HOME) + sep);
const SHELL = process.env.SHELL || (fenced ? '/bin/zsh' : '/bin/sh');
// Agents write for these two shells. With another one, commands go to the system's.
const PLAIN = ['zsh', 'bash'].includes(basename(SHELL)) ? SHELL : fenced ? '/bin/zsh' : '/bin/sh';
const shell = (cwd, line) => yours(cwd) ? [PLAIN, ['-c', line]] : fenced ? ['/usr/bin/sandbox-exec', ['-p', profile(cwd), '/bin/zsh', '-c', line]] : ['/bin/sh', ['-c', line]];
// A program the system started does not know where your tools are, so your own shell is asked once.
let found; let places = '';
export const tools = () => found ??= new Promise((ok) => { const mark = 'qowdi-path:'; const c = execFile(SHELL, ['-ilc', `printf '\\n${mark}%s\\n' "$PATH"`], { cwd: homedir(), timeout: 6000, killSignal: 'SIGKILL', env: own() }, (e, out) => { places = String(out || '').split('\n').findLast((l) => l.startsWith(mark))?.slice(mark.length) || ''; ok(); }); c.stdin?.end(); });
const own = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(QOWDI_|NODE_|npm_|XPC_)/.test(k)));
const open = () => ({ ...own(), PATH: [...new Set([...places.split(':'), ...PATH.split(':').filter((p) => p !== DEV)].filter(Boolean))].join(':'), CI: '1', NO_COLOR: '1' });
const around = (cwd) => yours(cwd) ? open() : environment(tmpOf(cwd));
const tmpOf = (cwd) => { const box = sandboxOf(cwd); return box && join(box, 'tmp'); };
// `free`: without the fence wherever it starts, for an agent with server access
export async function command(cwd, line, { signal, timeout = 120_000, free = false } = {}) {
  cwd = realpathSync(cwd); if (free || yours(cwd)) await tools();
  return exec(...free ? [PLAIN, ['-c', line]] : shell(cwd, line), { cwd, signal, timeout, env: free ? open() : around(cwd) });
}
// A program that keeps running, such as a web app. 
export function spawnApp(cwd, line, env) {
  cwd = realpathSync(cwd);
  const [bin, args] = shell(cwd, line);
  return spawn(bin, args, { cwd, env: { ...around(cwd), ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
}
// A shell to type in: your own, with your own settings. In a sandbox it is a bare one, in the fence. The system's own `script` gives it a real screen, so no extra parts are needed.
// Its first line says which screen it got. That is how its size changes later and how everything in it stops.
const wide = (n, or) => Math.min(500, Math.max(2, Math.round(Number(n)) || or));
export function spawnTerminal(cwd, { cols, rows } = {}) {
  cwd = realpathSync(cwd); const size = `stty rows ${wide(rows, 24)} cols ${wide(cols, 80)}`;
  const mine = yours(cwd); const { CI, NO_COLOR, ...env } = around(cwd); const all = { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', CLICOLOR: '1', ...(!mine && { PS1: fenced ? '%1~ %# ' : '\\W \\$ ', PROMPT_EOL_MARK: '' }) };
  const inner = mine ? [SHELL, '-l', '-i'] : ['/usr/bin/sandbox-exec', '-p', fenced && !mine ? profile(cwd) : '', '/bin/zsh', '-f', '-i'];
  // Node hands over a socket, which `script` refuses as its input. A plain pipe in between solves that.
  const args = fenced ? ['-f', '-c', '/usr/bin/script "$@" < <(/bin/cat)', 'zsh', '-q', '/dev/null', '/bin/zsh', '-c', `tty; ${size}; exec "$@"`, 'zsh', ...inner] : ['-qfec', `tty; ${size}; exec ${mine ? `${single(SHELL)} -l -i` : existsSync('/bin/bash') ? '/bin/bash --norc -i' : '/bin/sh -i'}`, '/dev/null'];
  return spawn(fenced ? '/bin/zsh' : 'script', args, { cwd, env: all, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
}
export const resize = (tty, { cols, rows }) => spawn('stty', [fenced ? '-f' : '-F', tty, 'rows', String(wide(rows, 24)), 'cols', String(wide(cols, 80))], { stdio: 'ignore' }).on('error', () => {});
export const endTerminal = (tty) => spawn('pkill', ['-KILL', '-t', tty.replace('/dev/', '')], { stdio: 'ignore' }).on('error', () => {});
export const appleScript = (script, signal) => exec('/usr/bin/osascript', ['-e', script], { cwd: homedir(), signal, timeout: 60_000, env: environment() });
// A script in Apple's other language: asked with JSON, answered with JSON
export const macScript = (source, input, { signal, timeout = 20_000 } = {}) => new Promise((ok, no) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', source, JSON.stringify(input)], { cwd: homedir(), signal, timeout, killSignal: 'SIGKILL', maxBuffer: 4_000_000, env: environment() }, (e, out) => {
  if (e) return no(new Error(signal?.aborted ? 'Stopped.' : e.killed ? 'The desktop did not answer in time. Look again.' : `The desktop did not answer. ${String(e.message).split('\n').slice(1).join(' ').trim().slice(0, 300)}`)); try { ok(JSON.parse(out)); } catch { no(new Error('The desktop gave an answer that could not be read.')); }
}));
// Started by the system, this server gets a bare PATH: add where Node itself lives and the usual places for developer tools.
const PATH = [...new Set([...(fenced && DEV ? [DEV] : []), ...(process.env.PATH || '/usr/bin:/bin').split(':'), dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin'])].join(':');
function environment(tmp) {
  const cache = tmp ? join(tmp, 'cache') : CACHE; const env = Object.fromEntries(ENV.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  return { ...env, PATH, CI: '1', NO_COLOR: '1', ...(fenced && { XDG_CACHE_HOME: cache, npm_config_cache: join(cache, 'npm'), npm_config_userconfig: '/dev/null', PIP_CACHE_DIR: join(cache, 'pip') }), ...(tmp && { TMPDIR: tmp, GIT_CONFIG_GLOBAL: '/dev/null' }) };
}
function exec(bin, args, { cwd, signal, timeout, env }) {
  return new Promise((ok) => {
    const child = spawn(bin, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let note = '';
    const add = (d) => { out += d; if (out.length > 40_000) out = `${out.slice(0, 8000)}\n[…]\n${out.slice(-24_000)}`; };
    child.stdout.on('data', add); child.stderr.on('data', add);
    const kill = (why) => { note = why; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } };
    const timer = setTimeout(() => kill(`Stopped after ${timeout / 1000} seconds.`), timeout);
    const abort = () => kill('Stopped by the user.');
    signal?.addEventListener('abort', abort, { once: true });
    const finish = (code) => { clearTimeout(timer); signal?.removeEventListener('abort', abort); ok({ code, out: `${out.trim()}${note ? `\n${note}` : ''}` }); };
    child.once('error', (e) => { out += e.message; finish(1); });
    child.once('close', (code) => finish(code ?? 1));
  });
}
