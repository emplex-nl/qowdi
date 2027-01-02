// The programs that run local models: the one you already have, or else a fixed version of our own in ~/.qowdi/tools, checked by its fingerprint.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { HOME, dir } from './config.js';
import { which } from './engine.js';

const exec = promisify(execFile);
// Runs without holding up the server, and shows the last words of a program that fails.
export const run = (bin, args, o = {}) => exec(bin, args, { maxBuffer: 16 << 20, ...o }).catch((e) => { if (e.name === 'AbortError') throw e; throw new Error(String(e.stderr || e.message).trim().split('\n').slice(-3).join(' ').slice(0, 300)); });
const HERE = `${process.platform}-${process.arch}`; const LLAMA = 'b13880'; const UV = '0.14.0'; const MFLUX = '0.25.0';
const llama = (name, sha) => ({ url: `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA}/llama-${LLAMA}-bin-${name}.tar.gz`, sha });
const uv = (name, sha) => ({ url: `https://github.com/astral-sh/uv/releases/download/${UV}/uv-${name}.tar.gz`, sha });
const vulkan = process.platform === 'linux' && ['/usr/lib/x86_64-linux-gnu', '/usr/lib/aarch64-linux-gnu', '/usr/lib64', '/usr/lib'].some((d) => existsSync(join(d, 'libvulkan.so.1')));
const FILES = {
  'llama-server': {
    'darwin-arm64': llama('macos-arm64', '9f245b4069528caf10d583ab8a99d784d5419fbae10915ec8f6af888b120d782'),
    'linux-x64': vulkan ? llama('ubuntu-vulkan-x64', 'de8998146335e3b1b3a05833e465219c067ff10b4794c3b100fe20b45f6ddb35') : llama('ubuntu-x64', '968a0f3ce8e134d4495c13cbe3eedbbbd3f41e5955024181b2bdbf8d9d5cb2f6'),
    'linux-arm64': vulkan ? llama('ubuntu-vulkan-arm64', '9f9304d0878ad8d49e4eaa488d3b3418b582b349f85d69962712630c348aa38a') : llama('ubuntu-arm64', 'da51e4c1381085255733e5b2fb7b1d240ea63ec28e99ea19f57154dedd96fcb8'),
  },
  uv: {
    'darwin-arm64': uv('aarch64-apple-darwin', '9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1'), 'darwin-x64': uv('x86_64-apple-darwin', '07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45'),
    'linux-x64': uv('x86_64-unknown-linux-gnu', '5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9'), 'linux-arm64': uv('aarch64-unknown-linux-gnu', '8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef'),
  },
};
const PANDA = '1.0.12'; const panda = (name, sha) => ({ url: `https://github.com/lightpanda-io/browser/releases/download/${PANDA}/lightpanda-${name}`, sha });
FILES.lightpanda = { 'darwin-arm64': panda('aarch64-macos', '4d7687c0ef47dc4e3c14dec19c205551056e89fdd947908d7e1445c4c3f409ec'), 'darwin-x64': panda('x86_64-macos', 'e10a8b5ce7ed77fb02b0061bdda01a614752b8ac3c79b486b7883c6529a0f610') };
export const LIGHT = join(HOME, 'tools', `lightpanda-${PANDA}`, 'lightpanda');
const BY_HAND = { 'llama-server': 'llama.cpp', uv: 'uv', lightpanda: 'Lightpanda' };
export const offers = (name) => !!which(name) || !!FILES[name]?.[HERE];
const find = (d, name) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = join(d, f.name); if (f.isDirectory()) { const x = find(p, name); if (x) return x; } else if (f.name === name) return p; } return ''; };

export async function need(name, signal) {
  const have = name === 'lightpanda' ? existsSync(LIGHT) && LIGHT : which(name === 'mflux' ? 'mflux-generate-flux2' : name); if (have) return have;
  if (name === 'mflux') {
    const bin = dir('tools', 'bin'); await run(await need('uv', signal), ['tool', 'install', '-q', '--python', '3.12', `mflux==${MFLUX}`], { signal, env: { ...process.env, UV_TOOL_DIR: join(HOME, 'tools', 'python'), UV_TOOL_BIN_DIR: bin } });
    return which('mflux-generate-flux2');
  }
  const f = FILES[name]?.[HERE]; if (!f) throw new Error(`There is no ready-made ${BY_HAND[name]} for this computer. Install it yourself, then try again.`);
  const tmp = join(dir('tools'), `.${name}-${process.pid}`); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp);
  try {
    const r = await fetch(f.url, { signal }); if (!r.ok) throw new Error(`${BY_HAND[name]} could not be downloaded (${r.status}).`);
    const h = createHash('sha256'); const body = Readable.fromWeb(r.body); body.on('data', (d) => h.update(d)); const file = join(tmp, 'file.tar.gz'); await pipeline(body, createWriteStream(file));
    if (h.digest('hex') !== f.sha) throw new Error(`The download of ${BY_HAND[name]} is not the expected file. Nothing was installed.`);
    if (name === 'lightpanda') { const own = join(tmp, name); mkdirSync(own); renameSync(file, join(own, name)); chmodSync(join(own, name), 0o755); rmSync(dirname(LIGHT), { recursive: true, force: true }); renameSync(own, dirname(LIGHT)); return LIGHT; }
    const out = join(tmp, 'out'); mkdirSync(out); await run('tar', ['-xzf', file, '-C', out], { signal });
    const to = join(HOME, 'tools', name === 'uv' ? `uv-${UV}` : `llama-${LLAMA}`); rmSync(to, { recursive: true, force: true }); renameSync(out, to);
    const real = find(to, name); if (!real) throw new Error(`The download of ${BY_HAND[name]} is not complete.`);
    // A small script instead of a link: the program looks for its other files next to itself.
    const bin = join(dir('tools', 'bin'), name); writeFileSync(`${bin}.new`, `#!/bin/sh\nexec '${real.replaceAll("'", "'\\''")}' "$@"\n`); chmodSync(`${bin}.new`, 0o755); renameSync(`${bin}.new`, bin); return bin;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
