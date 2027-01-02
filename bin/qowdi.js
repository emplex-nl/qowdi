#!/usr/bin/env node
// What only the server itself can do. The program you use every day is the one in cli/, which hands these over.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) { console.error('Qowdi needs Node.js 22.13 or newer: https://nodejs.org'); process.exit(1); }
process.removeAllListeners('warning');

const [cmd = 'help', ...rest] = process.argv.slice(2);
const flag = (name) => { const i = rest.indexOf(`--${name}`); if (i < 0) return undefined; const v = rest[i + 1]; if (v === undefined || v.startsWith('--')) { rest.splice(i, 1); return true; } rest.splice(i, 2); return v; };
const tty = process.stdout.isTTY; const dim = (s) => tty ? `\x1b[2m${s}\x1b[0m` : s; const bold = (s) => tty ? `\x1b[1m${s}\x1b[0m` : s;
const HELP = `The Qowdi server

  qowdi up [--lan]         start the server (--lan also lets your phone in)
  qowdi setup              set it up here instead of in the browser
  qowdi doctor             see what is installed and what is missing
  qowdi service install    start by itself when you log in
  qowdi service remove
  qowdi host add <name>    also answer to this host name, such as a Tailscale name
  qowdi alias <email>      a second email that signs in to the same account
  qowdi password           set a new password
  qowdi restore [day]      go back to a backup, or see which there are`;

async function ask(q, hidden = false) {
  const quiet = hidden && tty;
  const rl = createInterface({ input: process.stdin, output: quiet ? new Writable({ write: (c, e, done) => done() }) : process.stdout, terminal: tty });
  const answer = rl.question(quiet ? '' : q); if (quiet) process.stdout.write(q); // only after the terminal stopped showing what is typed
  const a = await answer; rl.close(); if (quiet) process.stdout.write('\n'); return a;
}

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// A second server with a home folder of its own gets a service of its own, and leaves yours alone.
const HOME = process.env.QOWDI_HOME; const NAME = `qowdi${HOME ? `-${createHash('sha256').update(HOME).digest('hex').slice(0, 8)}` : ''}`; const PLIST = join(homedir(), `Library/LaunchAgents/nl.emplex.${NAME}.plist`);
const { ROOT } = await import('../server/config.js'); const PROGRAM = join(ROOT, 'bin', 'qowdi.js');
async function service(what) {
  if (process.platform === 'linux') return unit(what);
  if (process.platform !== 'darwin') throw new Error('This works on a Mac and on Linux.');
  const domain = `gui/${userInfo().uid}`; const { dir } = await import('../server/config.js');
  try { execFileSync('launchctl', ['bootout', domain, PLIST], { stdio: 'pipe' }); } catch { /* was not running */ }
  if (what === 'remove') { rmSync(PLIST, { force: true }); return console.log('Qowdi no longer starts by itself.'); }
  if (what !== 'install') throw new Error('Use: qowdi service install, or: qowdi service remove');
  const log = join(dir('logs'), 'server.log'); mkdirSync(join(PLIST, '..'), { recursive: true });
  writeFileSync(PLIST, `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>nl.emplex.${NAME}</string><key>ProgramArguments</key><array>${[process.execPath, PROGRAM, 'up'].map((a) => `<string>${xml(a)}</string>`).join('')}</array>${HOME ? `<key>EnvironmentVariables</key><dict><key>QOWDI_HOME</key><string>${xml(HOME)}</string></dict>` : ''}<key>RunAtLoad</key><true/><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict><key>ExitTimeOut</key><integer>15</integer><key>StandardOutPath</key><string>${xml(log)}</string><key>StandardErrorPath</key><string>${xml(log)}</string></dict></plist>`);
  for (let i = 0; ; i++) { try { execFileSync('launchctl', ['bootstrap', domain, PLIST], { stdio: 'pipe' }); break; } catch (e) { if (i > 10) throw new Error(String(e.stderr || e.message)); await new Promise((r) => setTimeout(r, 1000)); } }
  console.log(`Qowdi runs now and starts by itself when you log in.\nLog: ${log}`);
}
// Linux: a service of your own account, which also runs while you are logged out
async function unit(what) {
  const name = `${NAME}.service`; const file = join(homedir(), '.config', 'systemd', 'user', name); const ctl = (...a) => execFileSync('systemctl', ['--user', ...a], { stdio: 'pipe' });
  if (what === 'remove') { try { ctl('disable', '--now', name); } catch { /* was not running */ } rmSync(file, { force: true }); return console.log('Qowdi no longer starts by itself.'); }
  if (what !== 'install') throw new Error('Use: qowdi service install, or: qowdi service remove');
  const q = (s) => `"${s.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%').replace(/\$/g, '$$$$')}"`; mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, `[Unit]\nDescription=Qowdi\nAfter=network-online.target\n\n[Service]\nExecStart=${[process.execPath, PROGRAM, 'up'].map(q).join(' ')}\n${HOME ? `Environment=${q(`QOWDI_HOME=${HOME}`)}\n` : ''}Restart=on-failure\nRestartSec=2\nTimeoutStopSec=15\n\n[Install]\nWantedBy=default.target\n`);
  try { ctl('daemon-reload'); ctl('enable', name); ctl('restart', name); } catch (e) { throw new Error(`systemd did not start it: ${String(e.stderr || e.message).trim()}\nStart it yourself with: qowdi up`); }
  let stays = true; try { execFileSync('loginctl', ['enable-linger', userInfo().username], { stdio: 'pipe' }); } catch { stays = false; }
  console.log(`Qowdi runs now and starts by itself.${stays ? '' : `\nTo keep it running while you are logged out: sudo loginctl enable-linger ${userInfo().username}`}\nLog: journalctl --user -u ${NAME}`);
}
async function setup() {
  const s = await import('../server/setup.js'); const { config, saveConfig, saveSecret, secret } = await import('../server/config.js'); const auth = await import('../server/auth.js');
  console.log(`${bold('Welcome to Qowdi.')}\nThis computer has ${s.memoryGB} GB of memory and ${Math.round(await s.freeGB())} GB of free space.\n`);
  const picks = s.suggest(); const size = picks.reduce((n, p) => n + s.PACKS[p].gb, 0);
  let engine = flag('engine');
  if (!engine) {
    console.log(picks.length ? `Your computer can run its own models: ${picks.map((p) => s.PACKS[p].name).join(', ')} (${size.toFixed(0)} GB to download).\n  1  Local models. Private, no cost per message.\n  2  OpenRouter. Nothing to download, you pay per use.` : 'This computer has too little memory for good local models, so OpenRouter is the better choice.');
    engine = picks.length && (await ask('Choose 1 or 2 [1]: ')).trim() !== '2' ? 'local' : 'openrouter';
  }
  if (engine === 'local') {
    if (!picks.length) throw new Error('This computer has too little memory for local models.');
    let last = -1; await s.install(picks, (t) => console.log(`\r${t}          `), (p, name) => { const n = Math.floor(p * 100); if (n !== last) { last = n; if (tty) process.stdout.write(`\r${n}%  ${name}            `); } });
  } else if (!secret('OPENROUTER_API_KEY')) { const k = (await ask('OpenRouter key (from openrouter.ai/keys, empty to add it later in the app): ', true)).trim(); if (k) saveSecret('OPENROUTER_API_KEY', k); }
  saveConfig({ engine });
  const { browserInstalled } = await import('../server/browser.js'); if (!browserInstalled()) { console.log('\nInstalling the browser your agents use...'); await s.installBrowser(); }
  if (!auth.hasUser()) { console.log('\nMake your account. It exists only on this computer.'); const email = await ask('Email: '); const name = await ask('Your first name: '); const password = await ask('Password (8 characters or more): ', true); if (password !== await ask('Again: ', true)) throw new Error('The passwords are not the same. Run setup again.'); await auth.createUser(email, password, name); }
  console.log(`\nReady. Start it with: ${bold('qowdi up')}\nThen open http://localhost:${config.port}`);
}

const commands = {
  help: () => console.log(HELP), setup, service: () => service(rest[0]),
  async up() { const { saveConfig } = await import('../server/config.js'); if (flag('lan')) saveConfig({ lan: true }); if (flag('no-lan')) saveConfig({ lan: false }); await (await import('../server/main.js')).up(); },
  async doctor() { const { checks } = await import('../server/setup.js'); for (const [name, ok, fix] of await checks()) console.log(`${ok ? 'ok     ' : 'missing'}  ${name}${ok ? '' : dim(`   ${fix}`)}`); },
  async host() { const h = (rest[1] || '').toLowerCase(); const key = { add: 'publicHosts', preview: 'previewHosts' }[rest[0]]; if (!key || !(key === 'previewHosts' ? /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/ : /^[a-z0-9.-]+$/).test(h)) throw new Error(key === 'previewHosts' ? "Use: qowdi host preview '*.qowdi.example.com'" : 'Use: qowdi host add my-mac.example.ts.net'); const { config, saveConfig } = await import('../server/config.js'); if (config[key === 'publicHosts' ? 'previewHosts' : 'publicHosts'].includes(h)) throw new Error('That name is already in use for something else.'); saveConfig({ [key]: [...new Set([...config[key], h])] }); console.log(`Added ${h}. Restart the server if it is running.`); },
  async alias() { const { all, parse, update } = await import('../server/db.js'); const u = all('SELECT * FROM users')[0]; const e = (rest[0] || '').trim().toLowerCase(); if (!u || !/^\S+@\S+$/.test(e)) throw new Error('Use: qowdi alias other@example.com (after setup)'); update('users', u.id, { aliases: JSON.stringify([...new Set([...parse(u.aliases, []), e])]) }); console.log(`${e} now signs in to the same account.`); },
  async password() { const { all, run, update } = await import('../server/db.js'); const { checkPassword, hashPassword } = await import('../server/auth.js'); const u = all('SELECT * FROM users')[0]; if (!u) throw new Error('There is no account yet. Run: qowdi setup'); const p = await ask(`New password for ${u.email}: `, true); checkPassword(p); if (p !== await ask('Again: ', true)) throw new Error('The passwords are not the same.'); update('users', u.id, { pw: await hashPassword(p) }); run('DELETE FROM sessions WHERE user_id=?', u.id); console.log('Changed. Every device has to sign in again.'); },
  async restore() {
    const { backups, restore } = await import('../server/backup.js'); const day = rest[0]; const l = backups();
    if (!day) return console.log(l.length ? `${l.map((b) => `  ${b.day}  ${(b.size / 1e6).toFixed(1)} MB`).join('\n')}\n\nGo back to one with: qowdi restore ${l[0].day}` : 'There are no backups yet. Qowdi makes one every night.');
    if (l.some((b) => b.day === day) && (await ask(`Your chats, agents and settings in the app go back to ${day}. What came after it is put aside. Type yes to go on: `)).trim().toLowerCase() !== 'yes') return console.log('Nothing was changed.');
    const old = await restore(day); console.log(`Qowdi is back to ${day}. Sign in again on every device, with the password of that day.\nWhat you had is in ${old}\nStart it again with: qowdi service install`);
  },
};
const go = Object.hasOwn(commands, cmd) ? commands[cmd] : cmd === '--help' || cmd === '-h' ? commands.help : null;
if (!go) { console.error(`There is no "${cmd}".\n\n${HELP}`); process.exit(1); }
try { await go(); } catch (e) { console.error(e.message); process.exit(1); }
