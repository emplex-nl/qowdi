// The themes: every one that can be chosen exists, and text stays readable on everything it can lie on.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { THEMES, shown, tidy } from '../web/src/themes.js';

const read = (path) => readFileSync(new URL(`../web/${path}`, import.meta.url), 'utf8');
const app = read('src/app.css'); const css = read('src/skins.css').replace(/\/\*[^]*?\*\//g, '');
// The names a rule gives a value, for the rules with exactly this selector
const names = (selector) => Object.fromEntries(css.split('}').filter((r) => r.split('{')[0].trim() === selector).flatMap((r) => [...r.slice(r.indexOf('{') + 1).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])));
const skin = (kind, id) => ({ ...names('[data-theme][data-skin]'), ...(kind === 'light' && names('[data-theme=light][data-skin]')), ...names(`[data-theme][data-skin=${id}]`) });

// A colour as red, green, blue (0 to 255) and how solid it is, worked out the way a browser does
const outside = (s) => { let depth = 0; const out = ['']; for (const c of s) { if (c === ',' && !depth) { out.push(''); continue; } depth += c === '(' ? 1 : c === ')' ? -1 : 0; out[out.length - 1] += c; } return out.map((x) => x.trim()); };
const colour = (v, all) => {
  v = v.replace(/var\((--[\w-]+)\)/g, (_, n) => { assert.ok(all[n], `${n} has no value`); return all[n]; }); if (v.includes('var(')) return colour(v, all);
  if (v === 'transparent') return [0, 0, 0, 0];
  if (/^#[\da-f]{6}$/i.test(v)) return [...[1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)), 1];
  const [space, one, two] = outside(/^color-mix\((.*)\)$/s.exec(v)?.[1] ?? assert.fail(`Not a colour: ${v}`)); assert.equal(space, 'in srgb');
  const [, a, p] = /^(.*) ([\d.]+)%$/s.exec(one); const [A, B, k] = [colour(a, all), colour(two, all), p / 100]; const solid = A[3] * k + B[3] * (1 - k);
  return [...[0, 1, 2].map((i) => solid && (A[i] * A[3] * k + B[i] * B[3] * (1 - k)) / solid), solid];
};
const on = (top, under) => [...[0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])), 1];
const light = ([r, g, b]) => [[r, .2126], [g, .7152], [b, .0722]].reduce((sum, [x, w]) => sum + w * ((x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4), 0);
const contrast = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };
const each = (check) => { for (const kind of ['light', 'dark']) for (const [id] of THEMES[kind]) if (id) { const all = skin(kind, id); check(id, (v) => colour(v.startsWith('--') ? `var(${v})` : v, all), kind); } };

test('there are exactly 14 light and 14 dark themes, and each has its colours', () => {
  for (const kind of ['light', 'dark']) { assert.deepEqual(THEMES[kind][0], ['', 'Qowdi']); assert.equal(THEMES[kind].length, 14, kind); assert.equal(new Set(THEMES[kind].map(([, name]) => name)).size, 14); }
  const ids = [...THEMES.light, ...THEMES.dark].map(([id]) => id).filter(Boolean); assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...css.matchAll(/\[data-skin=([\w-]+)\] \{/g)].map((m) => m[1]).sort(), [...ids].sort());
  each((id, c, kind) => assert.equal(light(c('--card')) > .5, kind === 'light', id));
  // The terminal has its 16 colours, and the window and the bars of a phone get a plain colour
  each((id, c, kind) => { const own = names(`[data-theme][data-skin=${id}]`); const ansi = own['--ansi'].split(/\s+/); assert.equal(ansi.length, 16, id); for (const x of ansi) assert.match(x, /^#[\da-f]{6}$/i, id); for (const n of ['--frame', '--card']) assert.match(own[n], /^#[\da-f]{6}$/i, `${id} ${n}`); assert.equal(light(c('--frame')) > .4, kind === 'light', id); });
});

test('text is readable on every surface of every theme', () => {
  const low = []; each((id, c, kind) => {
    const say = (what, text, under, least) => { const r = contrast(text, under); if (r < least) low.push(`${id}: ${what} is ${r.toFixed(2)}, needs ${least}`); };
    for (const base of ['--frame', '--card', '--raised']) {
      const plain = c(base); const soft = on(c('--surface'), plain); const soft2 = on(c('--surface-2'), plain);
      for (const [n, under] of Object.entries({ plain, soft, soft2, both: on(c('--surface-2'), soft), row: on(c('--row'), plain), bubble: on(c('--bubble'), plain) })) { say(`text on ${base} ${n}`, c('--ink'), under, 4.5); say(`quiet text on ${base} ${n}`, c('--muted'), under, 4.5); }
      for (const [n, under] of Object.entries(base === '--frame' ? { plain } : { plain, soft, soft2 })) for (const t of ['--accent', '--bad', '--link', '--orange', '--yellow', '--green', '--cyan', '--blue', '--purple', '--pink']) say(`${t} on ${base} ${n}`, c(t), under, 4.5);
      for (const ring of ['--accent', '--muted']) say(`${ring} around a control on ${base}`, c(ring), plain, 3);
    }
    for (const under of [c('--card'), on(c('--surface-2'), c('--card'))]) say('the hint in a field', c('--lobe-color-text-placeholder'), under, 4.5);
    say('text on a main button', c('--card'), c('--lobe-color-bg-solid'), 4.5); say('text on a main button under the mouse', c('--card'), c('--lobe-color-bg-solid-hover'), 4.5); say('a count', c('--badge-ink'), c('--badge'), 4.5); say('selected text', c('--ink'), c('--pick'), 4.5);
    // A diagram: its words and lines on the page, in its boxes and in a large view
    const [, drawn] = /\.drawn, \.diagram \{([^}]*)\}/.exec(app); const pele = (n) => new RegExp(`--pele-${n}: ([^;]+);`).exec(drawn)[1];
    for (const canvas of ['--card', '--raised']) { const d = (n) => c(pele(n).replaceAll('var(--canvas)', `var(${canvas})`)); for (const box of ['bg', 'surface', 'surface-alt']) for (const t of ['fg', 'muted', 'critical']) say(`${t} in a diagram on ${box}`, d(t), d(box), t === 'critical' ? 3 : 4.5); say('a line in a diagram', d('line'), d('bg'), 3); say('the edge of a box in a diagram', d('border'), d('bg'), 2); }
    // Code, also on the added and removed lines of a change
    const diff = names('[data-skin] diffs-container'); const code = on(c('--surface'), c('--card')); const lines = ['addition', 'deletion'].map((x) => { const [r, g, b, a] = c(diff[`--diffs-bg-${x}-override`]); return on([r, g, b, a * (kind === 'light' ? .12 : .2)], code); });
    for (const t of ['--ink', '--key', '--op', '--fn', '--num', '--str', '--type']) for (const under of [code, ...lines]) say(`${t} in code`, c(t), under, 4.5);
  });
  assert.deepEqual(low, []);
});

test('a skin changes no sizes: only colours, corners, lines and the weight of headings', () => {
  const rules = css.replace(/@media[^{]*\{/g, '').split('}').map((r) => r.split('{')).filter((r) => r[1]);
  for (const [selector, body] of rules) for (const d of body.split(';').map((x) => x.split(':')[0].trim()).filter((n) => n && !n.startsWith('--'))) assert.ok(['color', 'background', 'border-color', 'border-radius', 'box-shadow', 'font-weight'].includes(d), `${selector.trim()} sets ${d}`);
});

test('a choice that does not exist becomes Qowdi, dark', () => {
  assert.deepEqual(tidy(undefined), { mode: 'dark', light: '', dark: '' });
  assert.deepEqual(tidy({ mode: 'pink', light: 'nord', dark: 'nord', x: 1 }), { mode: 'dark', light: '', dark: 'nord' });
  assert.equal(shown({ mode: 'system' }, true), 'light'); assert.equal(shown({ mode: 'system' }, false), 'dark'); assert.equal(shown({ mode: 'light' }, false), 'light');
});

test('the page has its theme before anything is drawn', () => {
  const code = read('public/paint.js'); const start = (store, sunny, wide = false) => { const page = { dataset: {} }; const bar = {}; runInNewContext(code, { localStorage: store, matchMedia: (q) => ({ matches: q.includes('light') ? sunny : wide }), document: { documentElement: page, querySelector: () => bar } }); return [page.dataset.theme, page.dataset.skin, bar.content]; };
  assert.deepEqual(start({}, true), ['dark', undefined, '#000000']); assert.deepEqual(start({ theme: 'light' }, false), ['light', undefined, '#ffffff']); assert.deepEqual(start({ theme: 'light' }, false, true), ['light', undefined, '#f4f4f4']);
  assert.deepEqual(start({ theme: 'system', lightSkin: 'nord-light', darkSkin: 'nord', bar: '#eceff4' }, true), ['light', 'nord-light', '#eceff4']); assert.deepEqual(start({ theme: 'system', darkSkin: 'nord' }, false).slice(0, 2), ['dark', 'nord']);
  for (const page of ['index.html', 'demo.html']) { const html = read(page); assert.ok(html.indexOf('/paint.js') > 0 && html.indexOf('/paint.js') < html.indexOf('type="module"'), page); }
});

test('a theme is kept with the account', async () => {
  const free = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
  const home = mkdtempSync(join(tmpdir(), 'qowdi-look-')); const port = await free(); writeFileSync(join(home, 'config.json'), JSON.stringify({ port, lanPort: await free(), previewPort: 20000 + Math.floor(Math.random() * 500) * 40, engine: 'openrouter' }));
  const child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: resolve(import.meta.dirname, '..'), stdio: 'ignore', env: { ...process.env, QOWDI_HOME: home, QOWDI_NO_LIGHT: '1', XPC_SERVICE_NAME: '', INVOCATION_ID: '' } });
  let jar = ''; const ask = (method, path, body) => fetch(`http://127.0.0.1:${port}/api/${path}`, { method, headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json', Cookie: jar }, body: body && JSON.stringify(body) });
  try {
    for (let i = 0; i < 200 && !await ask('GET', 'hello').then((r) => r.ok, () => false); i++) await new Promise((r) => setTimeout(r, 50));
    const r = await ask('POST', 'setup', { email: 'sam@example.com', name: 'Sam', password: 'correct horse' }); assert.equal(r.status, 200); jar = r.headers.get('set-cookie').split(';')[0];
    const look = async () => (await (await ask('GET', 'me')).json()).user.look; assert.equal(await look(), null);
    const mine = { mode: 'system', light: 'nord-light', dark: 'dracula' }; assert.equal((await ask('PATCH', 'me', { look: { ...mine, extra: 1 } })).status, 200); assert.deepEqual(await look(), mine);
    for (const wrong of [{ ...mine, mode: 'pink' }, { ...mine, dark: '<b>' }, { mode: 'dark' }, 'dark']) assert.equal((await ask('PATCH', 'me', { look: wrong })).status, 400);
    assert.equal((await ask('PATCH', 'me', {})).status, 400); assert.equal((await ask('PATCH', 'me', { name: 'Sam B' })).status, 200); assert.deepEqual(await look(), mine);
    jar = ''; assert.equal((await ask('PATCH', 'me', { look: mine })).status, 401);
  } finally { child.kill(); await new Promise((ok) => child.once('exit', ok)); rmSync(home, { recursive: true, force: true }); }
});
