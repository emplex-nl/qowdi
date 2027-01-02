// Claude Code, Codex and OpenCode on this computer, as a program to talk to. They work with the sign-in of the person whose computer it is, and ask before they act.
import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

export const PARTNERS = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' };
const SCRIPT = join(import.meta.dirname, 'partner.sh');
const path = () => [join(homedir(), '.local/bin'), join(homedir(), '.claude/local'), join(homedir(), '.opencode/bin'), dirname(process.execPath), ...(process.env.PATH || '/usr/bin:/bin').split(':'), '/opt/homebrew/bin', '/usr/local/bin'];
export const has = (name) => path().some((d) => { try { accessSync(join(d, name), constants.X_OK); return true; } catch { return false; } });
export const partnersHere = () => Object.keys(PARTNERS).filter((k) => process.env.QOWDI_PARTNER || has(k));
const running = new Set();
// Nothing of Qowdi's own surroundings goes along, such as its keys
export const surroundings = () => ({ ...Object.fromEntries(['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'QOWDI_HOME', 'QOWDI_PARTNER'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])), PATH: [...new Set(path())].join(':') });
export function startPartner(cwd, kind, on, more) {
  if (!Object.hasOwn(PARTNERS, kind)) throw new Error('Unknown choice.');
  const p = spawn('/bin/sh', [SCRIPT, kind], { cwd, env: { ...surroundings(), ...more }, detached: true, stdio: ['pipe', 'pipe', 'ignore'] }); running.add(p); let over = false; const text = new StringDecoder('utf8');
  const end = (code) => { if (over) return; over = true; running.delete(p); kill(p, 'SIGTERM'); on.exit(code); };
  p.stdout.on('data', (d) => on.log(text.write(d))); p.stdin.on('error', () => {}); p.on('error', () => end(1)); p.on('exit', (code) => end(code ?? 1));
  return { feed: (t) => { if (!over) p.stdin.write(t); }, halt() { kill(p, 'SIGTERM'); setTimeout(() => { if (!over) kill(p, 'SIGKILL'); }, 1500).unref(); } };
}
const kill = (p, signal) => { try { process.kill(-p.pid, signal); } catch { /* gone */ } };
export const stopPartners = () => { for (const p of running) kill(p, 'SIGKILL'); };
