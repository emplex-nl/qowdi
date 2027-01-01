// An installed server finds a newer release, checks it and puts it next to the one that runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const ROOT = join(import.meta.dirname, '..');
test('a newer release is taken only when it is exactly the expected file', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-release-'))); const app = join(home, 'app');
  const place = (to, version) => { mkdirSync(to, { recursive: true }); for (const d of ['bin', 'server']) cpSync(join(ROOT, d), join(to, d), { recursive: true }); writeFileSync(join(to, 'package.json'), JSON.stringify({ type: 'module', version })); };
  place(join(app, '0.1.0'), '0.1.0'); symlinkSync('0.1.0', join(app, 'current')); place(join(home, 'out', 'qowdi'), '0.10.0'); execFileSync('tar', ['-czf', join(home, 'new.tar.gz'), '-C', join(home, 'out'), 'qowdi']);
  const file = readFileSync(join(home, 'new.tar.gz')); const good = createHash('sha256').update(file).digest('hex'); let release;
  const web = createServer((q, r) => q.url === '/release.json' ? r.end(JSON.stringify(release)) : q.url === '/qowdi-server.tar.gz' ? r.end(file) : r.writeHead(404).end()); await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
  const look = async (version, sha256) => { release = { version, files: { 'qowdi-server.tar.gz': { sha256, size: file.length } } }; return (await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `const { look } = await import(${JSON.stringify(join(app, 'current', 'server', 'release.js'))}); console.log('got:' + await look().catch((e) => e.message));`], { env: { ...process.env, QOWDI_NO_LIGHT: '1', QOWDI_HOME: home, QOWDI_RELEASES: `http://127.0.0.1:${web.address().port}` } })).stdout.trim(); };
  try {
    assert.equal(await look('0.1.0', good), 'got:'); assert.equal(await look('0.0.9', good), 'got:'); assert.equal(await look('../0.2.0', good), 'got:');
    assert.match(await look('0.10.0', 'a'.repeat(64)), /not the expected file/); assert.equal(readlinkSync(join(app, 'current')), '0.1.0'); assert.equal(existsSync(join(app, '0.10.0')), false);
    assert.equal(await look('0.10.0', good), 'got:0.10.0'); assert.equal(readlinkSync(join(app, 'current')), '0.10.0'); assert.ok(existsSync(join(app, '0.1.0', 'bin', 'qowdi.js'))); assert.equal(existsSync(join(app, '0.10.0.new.tar.gz')), false);
  } finally { web.close(); rmSync(home, { recursive: true, force: true }); }
});
