// Makes everything a release needs in build/release: the terminal app for every computer, the whole server in one file, and their checksums.
// Run `npm run build` first. The Mac app goes in when it was built.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..'); const OUT = join(ROOT, 'build', 'release'); const SET = join(ROOT, 'build', 'server', 'qowdi'); const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
rmSync(OUT, { recursive: true, force: true }); rmSync(join(SET, '..'), { recursive: true, force: true }); mkdirSync(OUT, { recursive: true }); mkdirSync(SET, { recursive: true });
const programs = readdirSync(join(ROOT, 'build', 'cli')); if (programs.length !== 4 || !existsSync(join(ROOT, 'web', 'dist', 'index.html'))) throw new Error('Run this first, with Go installed: npm run build');
for (const f of programs) copyFileSync(join(ROOT, 'build', 'cli', f), join(OUT, f));
for (const f of ['bin', 'server', 'package.json', 'package-lock.json', 'LICENSE', 'THIRD-PARTY.md', 'README.md', 'build/cli', 'web/dist', 'apple/build/Qowdi.zip', 'apple/build/Qowdi.json']) if (existsSync(join(ROOT, f))) cpSync(join(ROOT, f), join(SET, f), { recursive: true, filter: (p) => !/__pycache__|\.DS_Store/.test(p) });
// The Mac app for everybody carries no name: a developer certificate holds the name of its owner.
if (existsSync(join(SET, 'apple'))) {
  const zip = join(SET, 'apple/build/Qowdi.zip'); const work = mkdtempSync(join(tmpdir(), 'qowdi-')); const app = join(work, 'Qowdi.app'); const run = (...a) => execFileSync(a[0], a.slice(1), { stdio: ['ignore', 'ignore', 'inherit'] });
  run('ditto', '-xk', zip, work); rmSync(join(app, 'Contents/embedded.provisionprofile'), { force: true });
  run('codesign', '--force', '--deep', '--sign', '-', '--options', 'runtime', '--preserve-metadata=entitlements,identifier', app); run('codesign', '--verify', '--deep', '--strict', app);
  rmSync(zip); run('ditto', '-ck', '--keepParent', app, zip); rmSync(work, { recursive: true, force: true }); copyFileSync(zip, join(OUT, 'Qowdi-mac.zip'));
}
execFileSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: SET, stdio: 'inherit' });
execFileSync('tar', ['--no-xattrs', '--uid', '0', '--gid', '0', '--uname', '', '--gname', '', '-czf', join(OUT, 'qowdi-server.tar.gz'), '-C', join(SET, '..'), 'qowdi'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
const files = Object.fromEntries(readdirSync(OUT).sort().map((f) => [f, { sha256: createHash('sha256').update(readFileSync(join(OUT, f))).digest('hex'), size: statSync(join(OUT, f)).size }]));
writeFileSync(join(OUT, 'release.json'), `${JSON.stringify({ version, files }, null, 2)}\n`); writeFileSync(join(OUT, 'checksums.txt'), Object.entries(files).map(([f, x]) => `${x.sha256}  ${f}\n`).join(''));
console.log(Object.entries(files).map(([f, x]) => `${f}  ${(x.size / 1e6).toFixed(1)} MB`).join('\n'));
