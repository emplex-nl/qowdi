// The rules of the garden, without a screen: time, seasons, weather, growing, trading and how two open devices come together.
// Nothing here knows about a page or a server, so all of it can be tested.
export const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, VERSION = 1;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const P = 'spring', S = 'summer', A = 'autumn', W = 'winter', ALL = SEASONS;

// What grows: minutes until ripe, price of a seed, worth of one, seasons outdoors, garden level it takes
export const CROPS = {
  radish: { name: 'Radish', mins: 8, price: 2, sell: 3, in: [P, S, A], level: 1 },
  lettuce: { name: 'Lettuce', mins: 20, price: 3, sell: 5, in: [P, S, A], level: 1 },
  kale: { name: 'Kale', mins: 30, price: 4, sell: 6, in: [A, W], level: 1 },
  snowdrop: { name: 'Snowdrop', mins: 15, price: 3, sell: 4, in: [W, P], level: 1, flower: true },
  carrot: { name: 'Carrot', mins: 45, price: 5, sell: 8, in: [P, S, A], level: 2 },
  tulip: { name: 'Tulip', mins: 60, price: 6, sell: 10, in: [P], level: 2, flower: true },
  leek: { name: 'Leek', mins: 90, price: 7, sell: 12, in: [A, W], level: 2 },
  strawberry: { name: 'Strawberry', mins: 90, price: 8, sell: 13, in: [P, S], level: 3 },
  potato: { name: 'Potato', mins: 120, price: 9, sell: 15, in: [P, S, A], level: 3 },
  tomato: { name: 'Tomato', mins: 150, price: 11, sell: 18, in: [S], level: 4 },
  beet: { name: 'Beetroot', mins: 180, price: 12, sell: 20, in: [S, A, W], level: 4 },
  lavender: { name: 'Lavender', mins: 200, price: 13, sell: 22, in: [S], level: 5, flower: true },
  sunflower: { name: 'Sunflower', mins: 240, price: 15, sell: 26, in: [S, A], level: 5, flower: true },
  corn: { name: 'Corn', mins: 300, price: 17, sell: 30, in: [S, A], level: 6 },
  pumpkin: { name: 'Pumpkin', mins: 480, price: 24, sell: 46, in: [A], level: 7 },
  rose: { name: 'Winter rose', mins: 360, price: 20, sell: 36, in: [W], level: 6, flower: true },
};
export const FRUIT = { cherry: { name: 'Cherry', sell: 6, in: [P, S] }, apple: { name: 'Apple', sell: 6, in: [S, A] }, pear: { name: 'Pear', sell: 7, in: [S, A] }, plum: { name: 'Plum', sell: 7, in: [S, A] }, lemon: { name: 'Lemon', sell: 9, in: ALL }, honey: { name: 'Honey', sell: 14, in: [P, S, A] } };
// `at`: day, night, dim (the first and last light) or any. `rare` from 1 to 4.
export const FISH = {
  bluegill: { name: 'Bluegill', sell: 6, rare: 1, in: [P, S, A], at: 'day' }, roach: { name: 'Roach', sell: 5, rare: 1, in: ALL, at: 'any' }, perch: { name: 'Perch', sell: 9, rare: 2, in: [S, A, W], at: 'day' },
  carp: { name: 'Carp', sell: 14, rare: 2, in: [P, S, A], at: 'any' }, tench: { name: 'Tench', sell: 16, rare: 3, in: [S], at: 'dim' }, catfish: { name: 'Catfish', sell: 22, rare: 3, in: [S, A], at: 'night' },
  eel: { name: 'Eel', sell: 20, rare: 3, in: [S, A], at: 'night' }, pike: { name: 'Pike', sell: 30, rare: 4, in: [A, W], at: 'day' }, minnow: { name: 'Minnow', sell: 4, rare: 1, in: [P, S], at: 'day' },
  stickle: { name: 'Stickleback', sell: 7, rare: 2, in: [P, W], at: 'any' }, burbot: { name: 'Burbot', sell: 24, rare: 3, in: [W], at: 'night' }, goldfish: { name: 'Goldfish', sell: 18, rare: 3, in: ALL, at: 'day' },
  koi: { name: 'Koi', sell: 45, rare: 4, in: [P, S, A], at: 'dim' }, moonfish: { name: 'Moon carp', sell: 60, rare: 4, in: ALL, at: 'night' },
};
export const INSECTS = {
  ladybird: { name: 'Ladybird', rare: 1, in: [P, S, A], at: 'day' }, white: { name: 'Cabbage white', rare: 1, in: [P, S, A], at: 'day' }, brimstone: { name: 'Brimstone', rare: 2, in: [P], at: 'day' }, peacock: { name: 'Peacock butterfly', rare: 2, in: [S, A], at: 'day' },
  blue: { name: 'Common blue', rare: 2, in: [S], at: 'day' }, bumble: { name: 'Bumblebee', rare: 1, in: [P, S], at: 'day' }, dragon: { name: 'Dragonfly', rare: 3, in: [S], at: 'day' }, hopper: { name: 'Grasshopper', rare: 2, in: [S, A], at: 'day' },
  firefly: { name: 'Firefly', rare: 2, in: [S], at: 'night' }, moth: { name: 'Hawk moth', rare: 3, in: [P, S, A], at: 'night' }, cricket: { name: 'Night cricket', rare: 2, in: [S, A], at: 'night' }, stag: { name: 'Stag beetle', rare: 4, in: [S], at: 'dim' },
  wmoth: { name: 'Winter moth', rare: 2, in: [W], at: 'any' }, snowfly: { name: 'Snow fly', rare: 3, in: [W], at: 'day' },
};
export const FINDS = {
  feather: { name: 'Feather', sell: 4, in: ALL }, clover: { name: 'Lucky clover', sell: 12, in: [P, S] }, stone: { name: 'Smooth stone', sell: 3, in: ALL }, marble: { name: 'Lost marble', sell: 9, in: ALL }, acorn: { name: 'Acorn', sell: 3, in: [A] }, chestnut: { name: 'Chestnut', sell: 4, in: [A] },
  shell: { name: 'Snail shell', sell: 5, in: [P, S, A] }, key: { name: 'Rusty key', sell: 15, in: ALL }, cone: { name: 'Pine cone', sell: 3, in: [A, W] }, ice: { name: 'Clear icicle', sell: 7, in: [W] }, shard: { name: 'Painted shard', sell: 11, in: ALL }, holly: { name: 'Holly sprig', sell: 5, in: [W] },
};
export const BOOK = [['Harvest', { ...CROPS, ...FRUIT }], ['Fish', FISH], ['Insects', INSECTS], ['Finds', FINDS]];
export const GOODS = { ...CROPS, ...FRUIT, ...FISH, ...FINDS }; export const nameOf = (id) => (GOODS[id] || INSECTS[id] || DECOR[id])?.name || '';
// What you can put down. `solid` things are walked around.
export const DECOR = {
  path: { name: 'Stepping stones', price: 4 }, pot: { name: 'Flower pot', price: 12, solid: true }, fence: { name: 'Low fence', price: 6, solid: true }, hedge: { name: 'Box hedge', price: 10, solid: true }, lamp: { name: 'Lantern', price: 35, solid: true, light: true },
  seat: { name: 'Little bench', price: 40, solid: true }, gnome: { name: 'Garden gnome', price: 45, solid: true }, bath: { name: 'Bird bath', price: 60, solid: true }, dial: { name: 'Sundial', price: 70, solid: true }, rug: { name: 'Picnic rug', price: 30, wide: 2 },
  spin: { name: 'Pinwheel', price: 25, solid: true }, scare: { name: 'Scarecrow', price: 55, solid: true }, nest: { name: 'Bird house', price: 38, solid: true }, barrow: { name: 'Flower barrow', price: 65, solid: true }, arch: { name: 'Rose arch', price: 90, wide: 2, tall: true },
  fire: { name: 'Fire bowl', price: 80, solid: true, light: true }, glow: { name: 'Path light', price: 18, light: true }, bush: { name: 'Hydrangea', price: 28, solid: true }, fount: { name: 'Small fountain', price: 160, solid: true, wide: 2 }, snowman: { name: 'Snowman', price: 30, solid: true, in: [W] }, jack: { name: 'Pumpkin lantern', price: 30, solid: true, light: true, in: [A] },
};
// Lasting improvements, step by step
export const UPGRADES = {
  can: { name: 'Watering can', steps: [[60, 'Waters the plants next to it as well'], [220, 'Waters a whole bed at once']] },
  beds: { name: 'More beds', steps: [[80, 'A second vegetable bed'], [200, 'A third vegetable bed'], [420, 'A fourth vegetable bed']] },
  glass: { name: 'Greenhouse tables', steps: [[150, 'Four more places where every season is fine']] },
  drip: { name: 'Sprinkler', steps: [[500, 'Keeps the beds wet while you are away']] },
  boots: { name: 'Garden boots', steps: [[50, 'Walk a little faster']] },
  rod: { name: 'Fishing rod', steps: [[90, 'A wider mark when you reel in'], [260, 'Rare fish bite more often']] },
  net: { name: 'Butterfly net', steps: [[70, 'Insects get away less often']] },
  hive: { name: 'Second beehive', steps: [[180, 'Twice the honey']] },
};

// A number from 0 to 1 that is always the same for the same words, so a day looks alike on every device
export function dice(...parts) { let h = 2166136261; for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const pad = (n) => String(n).padStart(2, '0');
export const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// The calendar of the device. South of the equator the year is the other way round; that is a choice in the garden, never a lookup.
export const seasonOf = (t, south) => SEASONS[(Math.floor(((new Date(t).getMonth() + 10) % 12) / 3) + (south ? 2 : 0)) % 4];
const mid = (a, b, k) => a + (b - a) * k, soft = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
export function skyOf(t, south) {
  const d = new Date(t); const h = d.getHours() + d.getMinutes() / 60; const k = (Math.cos(((d.getMonth() + d.getDate() / 31 - 5.7) / 12) * Math.PI * 2) * (south ? -1 : 1) + 1) / 2;
  const rise = mid(8.2, 5.6, k), set = mid(16.9, 21.3, k); const night = 1 - soft((h - rise + .7) / 1.4) * (1 - soft((h - set + .5) / 1.6));
  const warm = Math.max(1 - Math.abs(h - set + .2) / 1.3, (1 - Math.abs(h - rise - .3) / 1.1) * .7, 0);
  return { h, rise, set, night, warm, part: night > .75 ? 'night' : h < rise + 1.2 ? 'dawn' : h > set - 1.1 ? 'dusk' : 'day' };
}
export const fits = (x, season, part) => x.in.includes(season) && (!x.at || x.at === 'any' || (x.at === 'day' ? part !== 'night' : x.at === 'night' ? part === 'night' : part === 'dawn' || part === 'dusk'));
// Made-up weather, one kind for every three hours
const SKIES = { spring: [['rain', .22], ['cloud', .5]], summer: [['rain', .1], ['cloud', .28]], autumn: [['rain', .24], ['fog', .36], ['wind', .52], ['cloud', .7]], winter: [['snow', .34], ['fog', .44], ['cloud', .68]] };
export function weatherAt(t, south) { const r = dice('sky', dayOf(t), Math.floor(new Date(t).getHours() / 3)); return SKIES[seasonOf(t, south)].find(([, p]) => r < p)?.[0] || 'sun'; }
export const wets = (w) => w === 'rain' || w === 'snow';

// Growing. A wet plant grows at full speed for four hours, a dry one at six tenths. Nothing ever dies: who comes back after a month finds ripe vegetables.
export const WET = 4 * HOUR, DRY = .6;
export function grown(p, now, { south, glass, drip } = {}) {
  const full = CROPS[p.c].mins * MIN; let g = p.g; let t = p.t; let w = p.w; const end = Math.max(t, now);
  while (t < end && g < full) { // in steps of at most an hour, so rain in between counts
    const next = Math.min(end, (Math.floor(t / HOUR) + 1) * HOUR); if (drip || (!glass && wets(weatherAt(t, south)))) w = Math.max(w, next);
    const wet = Math.max(0, Math.min(next, w) - t); g += wet + (next - t - wet) * DRY; t = next;
  }
  return { ...p, g: Math.min(full, Math.round(g)), t: end, w: Math.round(w) };
}
export const ratio = (p) => Math.min(1, p.g / (CROPS[p.c].mins * MIN)); export const ripe = (p) => ratio(p) >= 1; export const thirsty = (p, now) => !ripe(p) && p.w <= now;
export const stage = (p) => { const r = ratio(p); return r >= 1 ? 4 : r > .66 ? 3 : r > .33 ? 2 : r > .08 ? 1 : 0; };
export const minsLeft = (p, now) => { const left = (CROPS[p.c].mins * MIN - p.g); const wet = Math.max(0, p.w - now); return Math.ceil((left <= wet ? left : wet + (left - wet) / DRY) / MIN); };
export const lasts = (m) => m < 1 ? 'less than a minute' : m < 60 ? `${m} min` : m < 600 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${Math.round(m / 60)} hours`;

export const levelOf = (xp) => 1 + Math.floor(Math.sqrt(xp / 20)); export const xpFor = (level) => 20 * (level - 1) ** 2;
// Friendship: mostly from working together for real, a little from the garden
export const heartsOf = (friend, worked = 0) => Math.min(10, Math.floor(Math.sqrt((friend?.p || 0) * .6 + Math.min(worked, 400) * .5)));
export const BONDS = ['New here', 'Familiar face', 'Familiar face', 'Good company', 'Good company', 'Friend', 'Friend', 'Close friend', 'Close friend', 'Old friend', 'Inseparable'];

const plain = (o) => o && typeof o === 'object' && !Array.isArray(o) ? o : {};
export const fresh = (now = Date.now()) => ({ v: VERSION, made: now, coins: 40, xp: 0, seeds: { radish: 4, lettuce: 2, kale: 2, snowdrop: 2 }, bag: {}, stock: { pot: 1, path: 4 }, plots: {}, trees: {}, decor: [], up: {}, book: {}, friends: {}, day: {}, me: { hat: 'straw', shirt: 'green', skin: 2, hair: 'brown' }, south: false, told: 0, photos: 0 });
// Older gardens get what was added later. A garden from a newer version is not touched.
export function migrate(s, now = Date.now()) { if (!s || typeof s !== 'object' || !s.v) return fresh(now); if (s.v > VERSION) throw new Error('This garden was saved by a newer version. Reload the page.'); const f = fresh(now); const o = { ...f, seeds: {}, stock: {}, ...s, v: VERSION }; for (const k of ['seeds', 'bag', 'stock', 'plots', 'trees', 'up', 'book', 'friends', 'day']) o[k] = plain(o[k]); o.me = { ...f.me, ...plain(s.me) }; o.decor = Array.isArray(o.decor) ? o.decor.filter((d) => DECOR[d?.[0]]) : []; for (const k in o.plots) if (!CROPS[o.plots[k]?.c]) delete o.plots[k]; return o; }

// Two devices open at once: what changed here since the last save is laid on top of what the other one saved. Numbers add up, nothing gets lost twice.
const addUp = (b = {}, m = {}, t = {}) => { const o = {}; for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) { const n = (t[k] || 0) + (m[k] || 0) - (b[k] || 0); if (n > 0) o[k] = n; } return o; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pick = (b = {}, m = {}, t = {}) => { const o = { ...t }; for (const k of new Set([...Object.keys(b), ...Object.keys(m)])) if (!same(b[k], m[k])) { if (m[k] === undefined) { if (same(b[k], t[k])) delete o[k]; } else o[k] = m[k]; } return o; };
export function merge(base, mine, theirs) {
  const o = { ...theirs, coins: Math.max(0, theirs.coins + mine.coins - base.coins), xp: Math.max(0, theirs.xp + mine.xp - base.xp), photos: Math.max(theirs.photos, mine.photos), told: Math.max(theirs.told, mine.told) };
  for (const k of ['seeds', 'bag', 'stock']) o[k] = addUp(base[k], mine[k], theirs[k]);
  for (const k of ['plots', 'trees']) o[k] = pick(base[k], mine[k], theirs[k]);
  o.up = { ...theirs.up }; for (const k in mine.up) o.up[k] = Math.max(o.up[k] || 0, mine.up[k]);
  o.book = {}; for (const k of new Set([...Object.keys(mine.book), ...Object.keys(theirs.book)])) { const [m, t, b] = [mine.book[k], theirs.book[k], base.book[k]]; o.book[k] = [Math.max(1, (t?.[0] || 0) + (m?.[0] || 0) - (b?.[0] || 0)), Math.min(m?.[1] ?? Infinity, t?.[1] ?? Infinity)]; }
  o.friends = { ...theirs.friends }; for (const k in mine.friends) { const [m, t, b] = [mine.friends[k], theirs.friends[k] || { p: 0 }, base.friends[k] || { p: 0 }]; o.friends[k] = { ...t, ...m, p: Math.max(0, t.p + m.p - b.p), hi: [m.hi, t.hi].filter(Boolean).sort().at(-1) || '', gift: [m.gift, t.gift].filter(Boolean).sort().at(-1) || '' }; }
  const key = (d) => d.join(); const was = new Set(base.decor.map(key)); const now = new Set(mine.decor.map(key)); const kept = theirs.decor.filter((d) => !was.has(key(d)) || now.has(key(d))); const at = new Set(kept.map((d) => `${d[1]},${d[2]}`)); const more = mine.decor.filter((d) => !was.has(key(d)) && !kept.some((k) => key(k) === key(d))); o.decor = [...kept, ...more.filter((d) => !at.has(`${d[1]},${d[2]}`))];
  for (const d of more) if (at.has(`${d[1]},${d[2]}`)) o.stock[d[0]] = (o.stock[d[0]] || 0) + 1; // that spot was taken: back to the shed
  if (mine.day.d === theirs.day.d && mine.day.d) o.day = { ...theirs.day, gift: mine.day.gift || theirs.day.gift, orders: (theirs.day.orders || []).map((x) => x[3] ? x : [x[0], x[1], x[2], (mine.day.orders || []).some((y) => y[3] && y[0] === x[0] && y[1] === x[1]) ? 1 : 0]), finds: [...new Set([...(theirs.day.finds || []), ...(mine.day.finds || [])])], games: { ...theirs.day.games, ...mine.day.games } };
  else if ((mine.day.d || '') > (theirs.day.d || '')) o.day = mine.day;
  if (!same(base.me, mine.me)) o.me = mine.me; if (base.south !== mine.south) o.south = mine.south; return o;
}

// Things you do. Each one changes the draft it gets and returns what happened: { ok, say, got: [id, count], coins, xp }.
const put = (o, k, n) => { const v = (o[k] || 0) + n; if (v > 0) o[k] = Math.min(999, v); else delete o[k]; };
const note = (s, id, n, now) => { const was = s.book[id]; s.book[id] = [Math.min(99_999, (was?.[0] || 0) + n), was?.[1] || now]; return !was; };
const no = (say) => ({ ok: false, say }); const earn = (s, coins, xp) => { s.coins = Math.min(9_999_999, s.coins + coins); s.xp += xp; return { ok: true, coins, xp }; };
export const isGlass = (k) => k[0] === 'g'; export const bedOf = (k) => k.slice(0, 2);
export const plotOpen = (s, k) => k[0] === 'g' ? +k.slice(2) < 4 || (s.up.glass || 0) > 0 : +k[1] <= (s.up.beds || 0);
const env = (s, k) => ({ south: s.south, glass: isGlass(k), drip: !isGlass(k) && !!s.up.drip });
export const plotNow = (s, k, now) => s.plots[k] && grown(s.plots[k], now, env(s, k));
export const canSow = (s, c, k, season) => levelOf(s.xp) < CROPS[c].level ? `Needs garden level ${CROPS[c].level}.` : !isGlass(k) && !CROPS[c].in.includes(season) ? `Not outdoors in ${season}. The greenhouse is fine.` : '';
export function sow(s, k, c, now) { if (!CROPS[c] || !plotOpen(s, k)) return no('Nothing can grow here yet.'); if (s.plots[k]) return no('Something is growing here already.'); if (!s.seeds[c]) return no(`You have no ${CROPS[c].name.toLowerCase()} seeds.`); const why = canSow(s, c, k, seasonOf(now, s.south)); if (why) return no(why); put(s.seeds, c, -1); s.plots[k] = { c, g: 0, t: now, w: 0 }; return { ok: true, xp: 0 }; }
// How far one pour reaches depends on the can
export function reach(s, k) { const n = +k.slice(2); const step = s.up.can || 0; const l = Object.keys(s.plots).filter((x) => bedOf(x) === bedOf(k)); return step > 1 ? l : step ? l.filter((x) => { const m = +x.slice(2); return Math.abs((m % 4) - (n % 4)) + Math.abs(Math.floor(m / 4) - Math.floor(n / 4)) <= 1; }) : l.filter((x) => x === k); }
export function water(s, k, now) { const done = reach(s, k).filter((x) => { const p = plotNow(s, x, now); if (!p || ripe(p) || p.w > now + WET - 20 * MIN) return false; s.plots[x] = { ...p, w: now + WET }; return true; }); if (!done.length) return no('This is wet enough.'); s.xp += done.length; return { ok: true, done, xp: done.length }; }
export function pickCrop(s, k, now, r = Math.random) { const p = plotNow(s, k, now); if (!p) return no('Nothing grows here.'); if (!ripe(p)) return no(`Ripe in ${lasts(minsLeft(p, now))}.`); delete s.plots[k]; const gold = r() < .05; const n = gold ? 5 : 2 + (r() < .4 ? 1 : 0); put(s.bag, p.c, n); const first = note(s, p.c, n, now); const xp = 4 + Math.ceil(CROPS[p.c].mins / 30); s.xp += xp; return { ok: true, got: [p.c, n], first, gold, xp }; }
export function clear(s, k) { if (!s.plots[k]) return no('Nothing grows here.'); delete s.plots[k]; return { ok: true }; }

// Trees and hives fill up again by themselves, up to three, and wait for you
export const TREES = { t0: 'cherry', t1: 'apple', t2: 'pear', t3: 'plum', g0: 'lemon', h0: 'honey', h1: 'honey' }; const REFILL = { honey: 5 * HOUR, lemon: 8 * HOUR };
export const treeThere = (s, k) => k !== 'h1' || !!s.up.hive;
export function fruitOn(s, k, now) { const f = TREES[k]; if (!FRUIT[f].in.includes(seasonOf(now, s.south))) return 0; return Math.min(3, Math.floor((now - (s.trees[k] ?? s.made - DAY)) / (REFILL[f] || 4 * HOUR))); }
export function gather(s, k, now) { const n = treeThere(s, k) ? fruitOn(s, k, now) : 0; const f = TREES[k]; if (!n) return no(FRUIT[f].in.includes(seasonOf(now, s.south)) ? f === 'honey' ? 'The bees are still at it.' : 'Nothing ripe yet.' : f === 'honey' ? 'The bees are resting until spring.' : `No ${f === 'cherry' ? 'cherries' : `${f}s`} in ${seasonOf(now, s.south)}.`); s.trees[k] = now; put(s.bag, f, n); const first = note(s, f, n, now); s.xp += n * 2; return { ok: true, got: [f, n], first, xp: n * 2 }; }

const rarity = [0, 1, .45, .18, .06];
function among(list, season, part, r, luck = 1) { const l = Object.entries(list).filter(([, x]) => fits(x, season, part)); const w = l.map(([, x]) => rarity[x.rare || 1] * (x.rare > 2 ? luck : 1)); let n = r * w.reduce((a, b) => a + b, 0); for (let i = 0; i < l.length; i++) if ((n -= w[i]) < 0) return l[i][0]; return l.at(-1)?.[0]; }
export const whichFish = (s, now, r) => among(FISH, seasonOf(now, s.south), skyOf(now, s.south).part, r, s.up.rod > 1 ? 2 : 1);
export const whichInsect = (season, part, r) => among(INSECTS, season, part, r);
export function landFish(s, id, now) { put(s.bag, id, 1); const first = note(s, id, 1, now); const xp = 3 + FISH[id].rare * 3; s.xp += xp; return { ok: true, got: [id, 1], first, xp }; }
// An insect is looked at, written down and let go
export function spotInsect(s, id, now) { const first = note(s, id, 1, now); return { ...earn(s, first ? 10 : 1, 2 + INSECTS[id].rare * 2), got: [id, 1], first }; }
export function pickFind(s, i, now) { const f = findsOf(s, now).find((x) => x.i === i); if (!f) return no('Someone was here before you.'); s.day.finds = [...(s.day.finds || []), i]; put(s.bag, f.id, 1); const first = note(s, f.id, 1, now); s.xp += 3; return { ok: true, got: [f.id, 1], first, xp: 3 }; }
export const findsOf = (s, now) => { const d = dayOf(now); const season = seasonOf(now, s.south); const l = Object.keys(FINDS).filter((k) => FINDS[k].in.includes(season)); return [0, 1, 2, 3].filter((i) => !(s.day.d === d && s.day.finds?.includes(i))).map((i) => ({ i, id: l[Math.floor(dice('find', d, i, s.made) * l.length)], r: dice('spot', d, i, s.made) })); };

export function sell(s, id, n) { const have = s.bag[id] || 0; n = Math.min(n, have); if (!n || !GOODS[id]) return no('There is nothing to sell.'); put(s.bag, id, -n); return earn(s, GOODS[id].sell * n, 0); }
export function buySeed(s, id, n) { const c = CROPS[id]; if (levelOf(s.xp) < c.level) return no(`Needs garden level ${c.level}.`); if (s.coins < c.price * n) return no('Not enough coins.'); s.coins -= c.price * n; put(s.seeds, id, n); return { ok: true }; }
export function buyDecor(s, id) { const d = DECOR[id]; if (s.coins < d.price) return no('Not enough coins.'); s.coins -= d.price; put(s.stock, id, 1); return { ok: true }; }
export function upgrade(s, id) { const step = UPGRADES[id].steps[s.up[id] || 0]; if (!step) return no('This is as good as it gets.'); if (s.coins < step[0]) return no('Not enough coins.'); s.coins -= step[0]; s.up[id] = (s.up[id] || 0) + 1; return { ok: true, say: step[1] }; }
export const MOST_DECOR = 150;
export function place(s, id, x, y) { if (!s.stock[id]) return no('You have none of these left.'); if (s.decor.length >= MOST_DECOR) return no('The garden is full. Put something away first.'); put(s.stock, id, -1); s.decor.push([id, x, y]); s.xp += 1; return { ok: true, xp: 1 }; }
export function lift(s, x, y) { const i = s.decor.findIndex((d) => d[1] === x && d[2] === y); if (i < 0) return no('Nothing stands here.'); const [d] = s.decor.splice(i, 1); put(s.stock, d[0], 1); return { ok: true, id: d[0] }; }

// A new day: three wishes from the agents that can be met now, and a parcel at the gate. What you missed yesterday is simply gone, without a word.
export function startDay(s, agentIds, now) {
  const d = dayOf(now); if (s.day.d === d && (s.day.orders?.length || !agentIds.length)) return false; const keep = s.day.d === d ? s.day : {}; const season = seasonOf(now, s.south); const level = levelOf(s.xp);
  const can = [...Object.entries(CROPS).filter(([, c]) => c.in.includes(season) && c.level <= level && c.mins <= 300), ...Object.entries(FRUIT).filter(([, f]) => f.in.includes(season) && f.name !== 'Lemon'), ...Object.entries(FISH).filter(([, f]) => f.in.includes(season) && f.rare < 3)].map(([k]) => k); const used = new Set(); const orders = [];
  for (let i = 0; i < Math.min(3, Math.max(1, agentIds.length + 1)) && agentIds.length; i++) { let k; for (let j = 0; j < 9; j++) { k = can[Math.floor(dice('wish', d, i, j, s.made) * can.length)]; if (!used.has(k)) break; } used.add(k); orders.push([agentIds[Math.floor(dice('who', d, s.made) * agentIds.length + i) % agentIds.length], k, FISH[k] ? 1 : 1 + Math.floor(dice('many', d, i) * 3), 0]); }
  s.day = { d, gift: 0, finds: [], games: {}, ...keep, orders }; return true;
}
export const payFor = ([, id, n]) => Math.round(GOODS[id].sell * n * 1.8 + 8);
const befriend = (s, a, p) => { const f = s.friends[a] || { p: 0, hi: '', gift: '' }; s.friends[a] = { ...f, p: Math.min(9999, f.p + p) }; };
export function deliver(s, i) { const o = s.day.orders?.[i]; if (!o || o[3]) return no('That wish is already met.'); if ((s.bag[o[1]] || 0) < o[2]) return no(`You need ${o[2]} × ${nameOf(o[1])}.`); put(s.bag, o[1], -o[2]); o[3] = 1; befriend(s, o[0], 8); return earn(s, payFor(o), 12); }
export function greet(s, a, now) { const d = dayOf(now); if (s.friends[a]?.hi === d) return { ok: true, again: true }; befriend(s, a, 2); s.friends[a].hi = d; s.xp += 1; return { ok: true, xp: 1 }; }
export function give(s, a, id, now) { const d = dayOf(now); if (s.friends[a]?.gift === d) return no('One present a day is plenty.'); if (!s.bag[id]) return no('You do not have that.'); put(s.bag, id, -1); const love = favourite(a) === id; befriend(s, a, love ? 12 : 5); s.friends[a].gift = d; s.xp += 3; return { ok: true, love, xp: 3 }; }
export const favourite = (a) => { const l = [...Object.keys(CROPS), ...Object.keys(FRUIT)]; return l[Math.floor(dice('likes', a) * l.length)]; };
export function openParcel(s, now) { if (s.day.d !== dayOf(now) || s.day.gift) return no('The next parcel comes tomorrow.'); s.day.gift = 1; const r = dice('parcel', s.day.d, s.made); const season = seasonOf(now, s.south);
  if (r < .45) { const l = Object.keys(CROPS).filter((c) => CROPS[c].in.includes(season) && CROPS[c].level <= levelOf(s.xp) + 1); const c = l[Math.floor(dice('seed', s.day.d) * l.length)]; put(s.seeds, c, 4); return { ok: true, say: `4 × ${CROPS[c].name} seeds`, icon: c }; }
  if (r < .75) { const l = Object.keys(DECOR).filter((k) => DECOR[k].price <= 70 && (!DECOR[k].in || DECOR[k].in.includes(season))); const k = l[Math.floor(dice('thing', s.day.d) * l.length)]; put(s.stock, k, k === 'path' || k === 'fence' ? 4 : 1); return { ok: true, say: DECOR[k].name, icon: k }; }
  const n = 20 + Math.floor(dice('coins', s.day.d) * 30); s.coins += n; return { ok: true, say: `${n} coins`, icon: 'coin' }; }
// Small games pay the first three times a day; after that they are just for fun
export function gamePaid(s, id, score, now) { if (s.day.d !== dayOf(now)) s.day = { d: dayOf(now), gift: 0, finds: [], orders: [], games: {} }; const g = s.day.games || (s.day.games = {}); const n = g[id] || 0; g[id] = Math.min(99, n + 1); return n < 3 ? earn(s, Math.min(40, Math.max(0, Math.round(score))), 5) : { ok: true, coins: 0, xp: 0 }; }

// From what the server says about an agent to how it lives in the garden. Waiting for you comes first, always.
export const WORK = { research: 'Reading up on something', read: 'Looking through files', write: 'Writing', code: 'At the workbench', picture: 'Painting', mail: 'Sorting the post', browse: 'Out on the web', plan: 'Planning', talk: 'Thinking it over', work: 'Working' };
export function lifeOf(a, sky) {
  const late = sky.part === 'night' && (sky.h >= 22.5 || sky.h < 7); const mood = a.waiting ? 'asks' : a.busy ? 'works' : a.unread ? 'news' : late ? 'sleeps' : 'free';
  return { mood, spot: mood === 'asks' ? 'gate' : mood === 'works' ? { research: 'read', read: 'read', write: 'desk', code: 'bench', picture: 'easel', mail: 'post', browse: 'scope', plan: 'board', talk: 'think' }[a.busy] || 'bench' : mood === 'sleeps' ? 'sleep' : '',
    says: mood === 'asks' ? 'Needs your answer' : mood === 'works' ? WORK[a.busy] || WORK.work : mood === 'news' ? a.unread === 1 ? 'Has something new for you' : `Has ${a.unread} new things for you` : mood === 'sleeps' ? 'Asleep' : 'Free' };
}
