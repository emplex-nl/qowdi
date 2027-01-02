import react from '@vitejs/plugin-react';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';
import { defineConfig } from 'vite';

// The terminal app, for every computer it runs on. Without Go on this computer the web app is built and the terminal app is left out.
const terminal = {
  name: 'terminal', apply: 'build',
  async closeBundle() {
    const go = (args, env) => promisify(execFile)('go', args, { cwd: 'cli', env: { ...process.env, ...env } }); if (!await go(['version']).catch(() => null)) return;
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')); mkdirSync('build/cli', { recursive: true });
    await Promise.all(['darwin-arm64', 'darwin-amd64', 'linux-arm64', 'linux-amd64'].map((p) => { const [GOOS, GOARCH] = p.split('-'); return go(['build', '-trimpath', '-buildvcs=false', '-ldflags', `-s -w -X main.version=${version}`, '-o', `../build/cli/qowdi-${p}`, '.'], { GOOS, GOARCH, CGO_ENABLED: '0' }); }));
  },
};
// A mark of this build: the web app, the terminal app and the server together. A running server sees from it that something newer is ready.
const walk = (d) => readdirSync(d).sort().flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
let out; const mark = {
  name: 'mark', apply: 'build', configResolved(c) { out = c.build.outDir; },
  closeBundle: { order: 'post', sequential: true, handler() { const to = resolve('web', out); const h = createHash('sha256'); for (const f of [...walk('server'), ...walk('cli'), 'bin/qowdi.js', 'package.json', join(to, 'index.html')]) h.update(readFileSync(f)); writeFileSync(join(to, 'build.json'), JSON.stringify({ id: h.digest('hex').slice(0, 16) })); } },
};
// Files are sent compressed, also at home where nothing in between does that. Made once here, so the server has no work on it.
const shrink = {
  name: 'shrink', apply: 'build',
  async closeBundle() { await Promise.all(walk(resolve('web', out)).filter((f) => /\.(js|css|html|svg|json)$/.test(f) && statSync(f).size > 2000).map(async (f) => writeFileSync(`${f}.br`, await promisify(brotliCompress)(readFileSync(f))))); },
};
// Notes in an answer ("Tip", "Warning") use five icons, but their library brings every icon of GitHub: more than a megabyte.
const ICONS = ['info', 'report', 'alert', 'light-bulb', 'stop'];
const icons = { name: 'icons', enforce: 'pre', transform: { filter: { id: /@primer\/octicons\/build\/data\.json$/ }, handler(code) { const all = JSON.parse(code); return { code: JSON.stringify(Object.fromEntries(ICONS.map((k) => [k, all[k]]))), map: null }; } } };
// Our own Diagram.jsx draws Mermaid, and only once there is a diagram. The library would put a second copy in the first load.
const nodiagrams = { name: 'nodiagrams', enforce: 'pre', transform: { filter: { id: /@lobehub\/ui\/es\/hooks\/useMermaid\.mjs$/ }, handler(code) { const own = code.replace('import { render } from "pele";', "const render = () => { throw new Error('Diagram.jsx draws these.'); };"); if (own === code) this.warn('The drawing part of @lobehub/ui is in the first load again.'); return { code: own, map: null }; } } };
export default defineConfig({ root: 'web', plugins: [icons, nodiagrams, react(), terminal, shrink, mark], build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0, rolldownOptions: { input: ['web/index.html', 'web/demo.html', 'web/site.html'].map((f) => resolve(f)) } }, server: { proxy: { '/api': 'http://localhost:4747', '/v1': 'http://localhost:4747' } } });
