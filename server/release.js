// A server that was installed with `qowdi host` looks twice a day for a newer release and puts it next to the one that runs. Nothing
// changes until you press Restart: the service always starts what `app/current` points to. Started from its source, this does nothing.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { HOME, ROOT, config } from './config.js';

const APP = join(HOME, 'app'); const NOW = join(APP, 'current'); const FROM = /^http:\/\/(localhost|127\.0\.0\.1):/.test(process.env.QOWDI_RELEASES || '') ? process.env.QOWDI_RELEASES : 'https://qowdi.emplex.nl/releases';
const newer = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const get = async (name, ms) => { const r = await fetch(`${FROM}/${name}`, { headers: { 'User-Agent': 'qowdi' }, signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r; };
const started = (() => { try { return readlinkSync(NOW); } catch { return ''; } })();

// Gives back the version that is now ready, or nothing when there is nothing newer.
export async function look() {
  if (ROOT !== NOW) return '';
  const next = await (await get('release.json', 30_000)).json(); const have = JSON.parse(readFileSync(join(NOW, 'package.json'), 'utf8')).version; const file = next.files?.['qowdi-server.tar.gz'];
  if (!/^\d+\.\d+\.\d+$/.test(next.version) || !/^[0-9a-f]{64}$/.test(file?.sha256) || !newer(next.version, have)) return '';
  const tmp = join(APP, `${next.version}.new`); const zip = `${tmp}.tar.gz`; const place = join(APP, next.version);
  try {
    rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true, mode: 0o700 }); const h = createHash('sha256');
    await pipeline(Readable.fromWeb((await get('qowdi-server.tar.gz', 20 * 60_000)).body), new Transform({ transform(d, e, done) { h.update(d); done(null, d); } }), createWriteStream(zip));
    if (h.digest('hex') !== file.sha256) throw new Error('The new version is not the expected file, so it was not used.');
    await promisify(execFile)('tar', ['-xzf', zip, '-C', tmp, '--strip-components', '1']); if (!existsSync(join(tmp, 'bin', 'qowdi.js'))) throw new Error('The new version is not complete.');
    rmSync(place, { recursive: true, force: true }); renameSync(tmp, place);
    const link = `${NOW}.new`; rmSync(link, { force: true }); symlinkSync(next.version, link); renameSync(link, NOW); return next.version;
  } finally { rmSync(zip, { force: true }); rmSync(tmp, { recursive: true, force: true }); }
}
export function follow() {
  if (ROOT !== NOW) return;
  for (const d of readdirSync(APP)) if (/^\d+\.\d+\.\d+$/.test(d) && d !== started) rmSync(join(APP, d), { recursive: true, force: true }); // versions from before this start
  if (config.updates === false) return;
  const go = () => look().catch((e) => console.error(`No look for a new version: ${e.message}`)); setTimeout(go, 60_000).unref(); setInterval(go, 12 * 3_600_000).unref();
}
