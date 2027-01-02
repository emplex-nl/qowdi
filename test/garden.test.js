// The garden: its rules without a screen, saving from two devices, and the server part in a real server with an empty home folder.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { mock } from './mock.js';

// Importing a server file opens the database, so the home folder is set before any of them.
const home = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-garden-'))); const own = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-garden-own-'))); process.env.QOWDI_HOME = own;
const R = await import('../web/src/garden/rules.js'); const M = await import('../web/src/garden/map.js'); const { createKeep } = await import('../web/src/garden/keep.js'); const { cleanGarden, kindOf, MOST } = await import('../server/garden.js');
const { MIN, HOUR, DAY, CROPS } = R; const copy = (o) => JSON.parse(JSON.stringify(o)); const noon = new Date(2026, 5, 20, 12).getTime(); const dry = { glass: true }; const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('seasons follow the calendar, on both halves of the world', () => {
  const at = (m, south) => R.seasonOf(new Date(2026, m - 1, 15), south); assert.deepEqual([3, 5, 6, 8, 9, 11, 12, 2].map((m) => at(m)), ['spring', 'spring', 'summer', 'summer', 'autumn', 'autumn', 'winter', 'winter']); assert.equal(at(7, true), 'winter'); assert.equal(at(1, true), 'summer');
  const sky = (h, m = 6) => R.skyOf(new Date(2026, m - 1, 21, h).getTime()).part; assert.equal(sky(13), 'day'); assert.equal(sky(1), 'night'); assert.equal(sky(13, 12), 'day'); assert.equal(sky(20, 12), 'night'); assert.equal(sky(20, 6), 'day');
  assert.equal(R.weatherAt(noon), R.weatherAt(noon)); for (let d = 0; d < 200; d++) assert.notEqual(R.weatherAt(new Date(2026, 5, 1 + d % 90, d % 24).getTime()), 'snow');
});
test('wet plants grow faster, dry ones still grow, and nothing ever dies', () => {
  const p = { c: 'carrot', g: 0, t: noon, w: 0 }; const wet = { ...p, w: noon + R.WET };
  assert.equal(R.grown(wet, noon + 20 * MIN, dry).g, 20 * MIN); assert.equal(R.grown(p, noon + 20 * MIN, dry).g, 20 * MIN * R.DRY);
  assert.ok(R.ripe(R.grown(wet, noon + 45 * MIN, dry))); assert.ok(!R.ripe(R.grown(p, noon + 45 * MIN, dry)));
  for (const c in CROPS) for (const away of [30 * DAY, 400 * DAY]) assert.ok(R.ripe(R.grown({ c, g: 0, t: noon, w: 0 }, noon + away, dry)), c);
  // In small steps or at once comes to the same, and a clock that goes back changes nothing
  let q = wet; for (let i = 1; i <= 40; i++) q = R.grown(q, noon + i * MIN, dry); assert.equal(q.g, R.grown(wet, noon + 40 * MIN, dry).g); assert.equal(R.grown(wet, noon - DAY, dry).g, 0);
  const long = { c: 'pumpkin', g: 0, t: noon, w: 0 }; assert.equal(R.grown(long, noon + 6 * HOUR, { ...dry, drip: true }).g, 6 * HOUR);
  assert.equal(R.minsLeft(wet, noon), 45); assert.equal(R.minsLeft(p, noon), 75);
});
test('rain waters the beds outside and not the greenhouse', () => {
  let t = noon; while (!R.wets(R.weatherAt(t))) t += HOUR; const p = { c: 'pumpkin', g: 0, t, w: 0 }; const end = (Math.floor(t / HOUR) + 1) * HOUR;
  assert.equal(R.grown(p, end).g, end - t); assert.ok(R.grown(p, end, dry).g < end - t || end === t);
});
test('sow, water, harvest, sell, and a wish come true', () => {
  const s = R.fresh(noon); assert.equal(R.sow(s, 'b00', 'kale', noon).ok, false, 'not outdoors in summer'); assert.ok(R.sow(s, 'g00', 'kale', noon).ok); assert.equal(R.sow(s, 'b10', 'radish', noon).ok, false, 'that bed is still closed');
  assert.ok(R.sow(s, 'b00', 'radish', noon).ok); assert.equal(s.seeds.radish, 3); assert.equal(R.sow(s, 'b00', 'radish', noon).ok, false); assert.ok(R.water(s, 'b00', noon).ok); assert.equal(R.water(s, 'b00', noon).ok, false);
  assert.match(R.pickCrop(s, 'b00', noon + MIN).say, /Ripe in 7 min/); const got = R.pickCrop(s, 'b00', noon + 8 * MIN, () => .9); assert.ok(got.ok && got.first); assert.deepEqual(got.got, ['radish', 2]); assert.equal(s.plots.b00, undefined); assert.equal(s.book.radish[0], 2);
  s.day = { d: R.dayOf(noon), orders: [['a1', 'radish', 2, 0]] }; const was = s.coins; assert.ok(R.deliver(s, 0).ok); assert.equal(R.deliver(s, 0).ok, false); assert.equal(s.coins, was + R.payFor(['a1', 'radish', 2])); assert.ok(s.friends.a1.p > 0); assert.equal(s.bag.radish, undefined);
  assert.equal(R.sell(s, 'radish', 1).ok, false); s.bag.plum = 3; R.sell(s, 'plum', 99); assert.equal(s.bag.plum, undefined); s.coins = 0; assert.equal(R.buySeed(s, 'radish', 1).ok, false); assert.equal(R.buyDecor(s, 'lamp').ok, false); assert.equal(R.upgrade(s, 'can').ok, false);
  assert.ok(R.place(s, 'pot', 10, 30).ok); assert.equal(R.place(s, 'pot', 11, 30).ok, false); assert.ok(R.lift(s, 10, 30).ok); assert.equal(s.stock.pot, 1);
});
test('a day brings one parcel, wishes you can meet, and three paid games', () => {
  for (let i = 0; i < 40; i++) { const now = noon + i * 9 * DAY; const s = R.fresh(now - DAY); R.startDay(s, ['a1', 'a2', 'a3'], now); assert.equal(s.day.orders.length, 3); for (const [who, id, n] of s.day.orders) { assert.ok(['a1', 'a2', 'a3'].includes(who)); assert.ok(R.GOODS[id] && n > 0); } assert.ok(R.openParcel(s, now).ok); assert.equal(R.openParcel(s, now).ok, false);
    const again = copy(s); R.startDay(s, ['a1', 'a2', 'a3'], now); assert.deepEqual(s, again, 'the same day stays the same'); for (let g = 0; g < 3; g++) assert.ok(R.gamePaid(s, 'song', 20, now).coins > 0); assert.equal(R.gamePaid(s, 'song', 20, now).coins, 0); }
  const s = R.fresh(noon); R.startDay(s, [], noon); assert.deepEqual(s.day.orders, []);
});
test('there is something to catch in every season and at every hour', () => { for (const season of R.SEASONS) for (const part of ['dawn', 'day', 'dusk', 'night']) for (const l of [R.FISH, R.INSECTS]) if (l === R.FISH || season !== 'winter') assert.ok(Object.values(l).some((x) => R.fits(x, season, part)), `${season} ${part}`); });
test('two devices: what both did is kept, and one thing is not counted twice', () => {
  const base = R.fresh(noon); base.coins = 100; base.stock = { pot: 3 }; base.decor = [['lamp', 5, 30]]; base.plots = { b00: { c: 'radish', g: 0, t: noon, w: 0 } }; const mine = copy(base); const theirs = copy(base);
  mine.coins += 30; mine.xp += 5; delete mine.plots.b00; mine.bag.radish = 2; mine.book.radish = [2, noon + 5]; R.place(mine, 'pot', 9, 30); R.place(mine, 'pot', 8, 30); R.lift(mine, 5, 30);
  theirs.coins -= 40; theirs.up.beds = 1; theirs.plots.b01 = { c: 'lettuce', g: 0, t: noon, w: 0 }; theirs.bag.plum = 1; theirs.book.radish = [3, noon + 1]; R.place(theirs, 'pot', 9, 30);
  const o = R.merge(base, mine, theirs); assert.equal(o.coins, 90); assert.deepEqual(Object.keys(o.plots), ['b01']); assert.deepEqual(o.bag, { radish: 2, plum: 1 }); assert.deepEqual(o.book.radish, [5, noon + 1]); assert.equal(o.up.beds, 1); assert.equal(o.decor.filter((d) => d[1] === 9).length, 1); assert.ok(o.decor.some((d) => d[1] === 8)); assert.ok(!o.decor.some((d) => d[0] === 'lamp')); assert.equal(o.stock.lamp, 1);
  assert.deepEqual(R.merge(base, base, theirs), theirs); const other = copy(base); other.stock.lamp = 1; const a = copy(other), b = copy(other); R.place(a, 'lamp', 12, 30); R.place(b, 'pot', 12, 30); const m = R.merge(other, a, b); assert.deepEqual([m.decor.length, m.stock.lamp, m.stock.pot], [2, 1, 2], 'a taken spot gives it back');
});
test('an old or broken garden is repaired and a newer one is left alone', () => {
  const s = R.migrate({ v: 1, coins: 7, plots: { b00: { c: 'moonweed' }, b01: { c: 'radish', g: 1, t: 1, w: 0 } }, decor: [['nothing', 1, 1]], bag: null }); assert.equal(s.coins, 7); assert.deepEqual(Object.keys(s.plots), ['b01']); assert.deepEqual(s.decor, []); assert.deepEqual(s.bag, {}); assert.ok(s.me.hat);
  assert.equal(R.migrate(null).coins, R.fresh().coins); assert.throws(() => R.migrate({ v: R.VERSION + 1 }), /newer version/);
});
test('what an agent does shows where it is', () => {
  const day = { part: 'day', h: 13 }, night = { part: 'night', h: 23.5 }; const of = (a, sky = day) => R.lifeOf({ busy: '', unread: 0, ...a }, sky);
  assert.deepEqual([of({ waiting: true, busy: 'code', unread: 2 }).mood, of({ busy: 'code', unread: 2 }).mood, of({ unread: 2 }).mood, of({}).mood, of({}, night).mood], ['asks', 'works', 'news', 'free', 'sleeps']); assert.equal(of({ busy: 'picture' }, night).spot, 'easel'); assert.equal(of({ waiting: true }, night).spot, 'gate'); assert.equal(of({ busy: 'something new' }).spot, 'bench'); assert.ok(of({ busy: 'something new' }).says);
});
test('every place in the garden can be walked to', () => {
  const [x, y] = M.START; assert.ok(!M.walls[y * M.MW + x]); const go = (a, b, what) => assert.ok(M.route(M.walls, x, y, a, b), `${what} at ${a},${b}`);
  for (const t of M.THINGS) assert.ok(t.stand.some(([a, b]) => M.route(M.walls, x, y, a, b)), t.id); for (const [k, l] of Object.entries(M.SPOTS)) for (const [a, b] of l) go(a, b, k);
  for (const [k, [a, b]] of Object.entries(M.plots)) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1], [0, 2], [0, -2], [2, 0], [-2, 0]].some(([c, d]) => M.route(M.walls, x, y, a + c, b + d)), k);
});

// A pretend server with the revision check
const server = (state = null) => { const d = { rev: 0, state, puts: 0, down: false, subs: new Set() }; const clash = () => Object.assign(new Error('The garden was changed on another device.'), { status: 409 });
  const api = { get: async () => copy({ rev: d.rev, state: d.state }), put: async (b) => { d.puts++; await pause(5); if (d.down) throw new Error('offline'); if (b.rev !== d.rev) throw clash(); d.rev++; d.state = copy(b.state); const e = { what: 'garden', rev: d.rev }; setTimeout(() => d.subs.forEach((f) => f(e))); return { rev: d.rev }; }, del: async () => { d.rev++; d.state = null; d.subs.forEach((f) => f({ what: 'garden', rev: d.rev })); return { rev: d.rev }; } };
  return { d, open: async () => { const k = createKeep({ api, wait: 10, listen: (_, f) => { d.subs.add(f); return () => d.subs.delete(f); } }); await k.load(); return k; } }; };
const coins = (n) => (d) => { d.coins += n; return { ok: true }; };
test('saving: many changes are one save, and two open devices end up the same', async () => {
  const { d, open } = server(); const a = await open(), b = await open(); for (let i = 0; i < 5; i++) a.act(coins(1)); await pause(60); assert.equal(d.puts, 1); assert.equal(d.state.coins, 45); assert.equal(b.state.coins, 45, 'the other device follows');
  a.act(coins(10)); b.act(coins(100)); await pause(200); assert.equal(d.state.coins, 155); assert.equal(a.state.coins, 155); assert.equal(b.state.coins, 155); const puts = d.puts; await pause(60); assert.equal(d.puts, puts, 'and then it is quiet');
  assert.equal(a.act(() => ({ ok: false, say: 'No.' })).ok, false); await pause(30); assert.equal(d.puts, puts, 'what did not happen is not saved');
  b.act(coins(1)); await a.reset(); await pause(100); assert.equal(a.state.coins, 40); assert.equal(b.state.coins, 40, 'starting over goes for both'); a.close(); b.close(); assert.equal(d.subs.size, 0);
});
test('saving: leaving the page saves at once, also after the other device', async () => {
  const { d, open } = server(); const a = await open(); a.act(coins(5)); a.flush(); a.close(); await pause(30); assert.equal(d.state.coins, 45);
  const b = await open(); d.subs.clear(); d.rev++; d.state = { ...copy(d.state), coins: 50 }; b.act(coins(3)); b.flush(); b.close(); await pause(50); assert.equal(d.state.coins, 53);
  const c = await open(); d.down = true; c.act(coins(1)); await pause(40); assert.match(c.trouble, /Not saved yet/); c.close();
});

test('the server keeps what belongs in a garden and no text', () => {
  const s = R.fresh(noon); R.startDay(s, ['mine'], noon); s.friends = { mine: { p: 3, hi: '2026-06-20', gift: '', secret: 'x' }, other: { p: 9 } }; for (const k of [...Object.keys(R.GOODS)]) s.bag[k] = 1; for (const k of Object.keys(R.DECOR)) s.stock[k] = 1; for (const k of Object.keys(R.INSECTS)) s.book[k] = [1, noon]; for (const k in R.UPGRADES) s.up[k] = 1; for (const k in M.plots) s.plots[k] = { c: 'radish', g: 1, t: 2, w: 3 };
  const clean = cleanGarden(s, ['mine']); const want = copy(s); want.friends = { mine: { p: 3, hi: '2026-06-20', gift: '' } }; assert.deepEqual(clean, { ...want, day: { ...want.day, games: want.day.games || {} } }, 'everything the game uses survives');
  const bad = cleanGarden({ ...s, note: 'Dear diary', coins: 'many', xp: Infinity, seeds: { radish: -4, 'a b': 2, '<img>': 1, ['x'.repeat(40)]: 1 }, bag: [1], plots: { b00: { c: 'radish', g: 'x', t: 1e99, w: null, text: 'hello' }, zz: { c: 'radish' } }, decor: [['pot', 1, 2, 'said this'], ['Hello there', 1, 2], 7], me: { hat: 'A long sentence' }, day: { d: 'today', orders: [['mine', 'plum', 1, 0]] } }, ['mine']); const text = JSON.stringify(bad);
  for (const x of ['diary', 'hello', 'Hello', 'said', 'sentence', 'img', 'xxxx']) assert.ok(!text.includes(x), x); assert.equal(bad.coins, 0); assert.equal(bad.seeds.radish, undefined); assert.deepEqual(bad.decor, [['pot', 1, 2]]); assert.deepEqual(bad.day, {});
  assert.throws(() => cleanGarden({}, [])); assert.throws(() => cleanGarden(null, [])); assert.throws(() => cleanGarden({ v: 99 }, []), /newer/);
  const full = R.fresh(noon); for (const k in M.plots) full.plots[k] = { c: 'strawberry', g: 9_999_999, t: noon, w: noon }; for (const k in { ...R.GOODS, ...R.INSECTS }) { full.book[k] = [99_999, noon]; full.bag[k] = 999; } for (let i = 0; i < 150; i++) full.decor.push(['stepping', 40, 30]); for (let i = 0; i < 60; i++) full.friends[`agent-${i}-abcdefgh`] = { p: 9999, hi: '2026-06-20', gift: '2026-06-20' }; assert.ok(JSON.stringify(full).length < MOST / 2, 'a full garden fits well');
});
test('a tool name becomes a kind of work', () => assert.deepEqual(['', 'web_search', 'make_image', 'run_command', 'write_file', 'read_file', 'search_mail', 'browser_click', 'mystery'].map(kindOf), ['talk', 'research', 'picture', 'code', 'write', 'read', 'mail', 'browse', 'work']));

const [PORT, LAN] = await Promise.all([0, 0].map(() => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); }))); const B = `http://127.0.0.1:${PORT}`; let model, child, jar = '', log = '';
const wait = async (check, what) => { for (let i = 0; i < 200; i++) { const v = await check(); if (v) return v; await pause(50); } throw new Error(`Timed out: ${what}\n${log}`); };
const api = async (method, path, body, want = 200, as = jar) => { const r = await fetch(`${B}/api/${path}`, { method, headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json', ...(as && { Cookie: as }) }, body: body && JSON.stringify(body) }); if (r.headers.getSetCookie().length && !as) jar = r.headers.getSetCookie()[0].split(';')[0]; const d = await r.json(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(d)}`); return d; };
before(async () => {
  model = await mock(); writeFileSync(join(home, 'config.json'), JSON.stringify({ port: PORT, lanPort: LAN, engine: 'openrouter' }));
  child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: resolve(import.meta.dirname, '..'), env: { ...process.env, QOWDI_NO_LIGHT: '1', QOWDI_HOME: home, OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}` } }); child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  await wait(() => fetch(`${B}/api/hello`).then((r) => r.ok, () => false), 'the server'); await api('POST', 'setup', { email: 'sam@example.com', name: 'Sam', password: 'a long password' });
});
after(async () => { child?.kill(); await new Promise((r) => child.once('exit', r)); model.close(); rmSync(home, { recursive: true, force: true }); rmSync(own, { recursive: true, force: true }); });

test('no sign-in or no plugin is no garden', async () => {
  for (const [m, p] of [['GET', 'garden'], ['GET', 'garden/life'], ['DELETE', 'garden'], ['PUT', 'garden']]) { const r = await fetch(`${B}/api/${p}`, { method: m, headers: { 'X-Qowdi': '1' } }); assert.equal(r.status, 401); await api(m, p, m === 'PUT' ? { rev: 0, state: R.fresh() } : undefined, 404); }
  await api('PATCH', 'plugins/garden', { on: true }); assert.deepEqual(await api('GET', 'garden'), { rev: 0, state: null });
});
test('the server saves with a version and starts over', async () => {
  const s = R.fresh(noon); assert.deepEqual(await api('PUT', 'garden', { rev: 0, state: s }), { rev: 1 }); assert.equal((await api('GET', 'garden')).state.coins, 40); const clash = await api('PUT', 'garden', { rev: 0, state: { ...s, coins: 1 } }, 409); assert.equal(clash.rev, 1); assert.equal(clash.state.coins, 40);
  await api('PUT', 'garden', { rev: 1, state: { hello: 1 } }, 400); await api('PUT', 'garden', { rev: 1, state: { ...s, note: 'x'.repeat(MOST + 10) } }, 413); assert.equal((await api('GET', 'garden')).rev, 1);
  assert.deepEqual(await api('DELETE', 'garden'), { rev: 2 }); assert.deepEqual(await api('GET', 'garden'), { rev: 2, state: null }); await api('PUT', 'garden', { rev: 1, state: s }, 409);
});
test('agents show their state and nothing of what was said', async () => {
  const a = await api('POST', 'agents', { name: 'Robin', look: { shape: 'magnifier', color: 'geekblue', about: 'PRIVATE-ABOUT' } }); const t = await api('POST', 'threads', { agentId: a.id }); const me = async () => { const l = await api('GET', 'garden/life'); assert.doesNotMatch(JSON.stringify(l), /PRIVATE|SLOW|slow/); return l.find((x) => x.id === a.id); };
  const free = await me(); assert.deepEqual([free.name, free.shape, free.color, free.busy, free.waiting], ['Robin', 'magnifier', 'geekblue', '', false]); assert.deepEqual(Object.keys(free).sort(), ['busy', 'color', 'goals', 'id', 'name', 'next', 'open', 'plans', 'shape', 'unread', 'waiting', 'worked']);
  await api('POST', `threads/${t.id}/messages`, { content: 'SLOW PRIVATE-QUESTION' }); await wait(async () => (await me()).busy === 'talk', 'a busy agent'); assert.equal((await me()).open, `/chat/${t.id}`); await wait(async () => !(await me()).busy, 'the end of it'); assert.equal((await me()).worked, 1);
  await api('DELETE', `agents/${a.id}`); assert.ok(!(await me()), 'gone');
});
