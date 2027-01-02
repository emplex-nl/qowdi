// The ground plan: what lies where, where someone can stand and how to walk there. No drawing here.
export const T = 16, MW = 48, MH = 36, WW = MW * T, WH = MH * T;
export const GRASS = 0, PATH = 1, SOIL = 2, WATER = 3, WOOD = 4, TILE = 5, BUSH = 6;
export const ground = new Uint8Array(MW * MH), walls = new Uint8Array(MW * MH), keep = new Uint8Array(MW * MH); const at = (x, y) => y * MW + x;
const fill = (x0, y0, x1, y1, v, m = ground) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) m[at(x, y)] = v; };
export const noise = (() => { const h = (x, y, s) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }; const f = (x, y, s = 0) => { const X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (h(X, Y, s) * (1 - u) + h(X + 1, Y, s) * u) * (1 - v) + (h(X, Y + 1, s) * (1 - u) + h(X + 1, Y + 1, s) * u) * v; }; f.at = h; return f; })();
// Below 1 is water. The edge wobbles a little, so it looks dug by hand.
export const POND = { x: 34.5 * T, y: 26 * T, rx: 104, ry: 62 }; export const pond = (x, y) => Math.hypot((x - POND.x) / POND.rx, (y - POND.y) / POND.ry) + (noise(x / 22, y / 22, 5) - .5) * .3;

// Paths, two tiles wide from the gate to the terrace, one tile to everything else
fill(23, 21, 24, 33, PATH); fill(20, 12, 27, 19, PATH); for (const [x, y] of [[20, 12], [27, 12], [20, 19], [27, 19]]) ground[at(x, y)] = GRASS;
fill(10, 17, 20, 18, PATH); fill(10, 10, 11, 17, PATH); fill(10, 12, 10, 24, PATH); fill(11, 24, 23, 24, PATH); fill(28, 15, 36, 15, PATH); fill(32, 8, 32, 15, PATH); fill(28, 8, 40, 8, PATH); fill(23, 9, 24, 12, PATH); fill(12, 10, 23, 10, PATH); fill(24, 10, 32, 10, PATH); fill(15, 28, 23, 28, PATH); fill(23, 20, 24, 21, PATH); fill(41, 15, 41, 31, PATH); fill(36, 15, 41, 15, PATH); fill(24, 31, 41, 31, PATH); fill(8, 28, 15, 28, PATH);
export const BEDS = [[13, 20], [13, 13], [5, 20], [5, 13]]; export const plots = {}; BEDS.forEach(([x, y], b) => { fill(x, y, x + 3, y + 2, SOIL); fill(x, y, x + 3, y + 2, 1, walls); for (let i = 0; i < 12; i++) plots[`b${b}${i}`] = [x + (i % 4), y + Math.floor(i / 4)]; });
export const GLASS = { x: 4, y: 3, w: 10, h: 7 }; fill(4, 4, 13, 9, TILE); fill(4, 3, 13, 4, 1, walls); fill(4, 3, 4, 9, 1, walls); fill(13, 3, 13, 9, 1, walls); fill(4, 9, 9, 9, 1, walls); fill(12, 9, 13, 9, 1, walls); ground[at(10, 10)] = ground[at(11, 10)] = PATH;
for (let i = 0; i < 8; i++) { const x = 5 + (i % 4), y = i < 4 ? 5 : 7; plots[`g0${i}`] = [x, y]; walls[at(x, y)] = 1; }
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { if (pond(x * T + 8, y * T + 8) < 1.02) { ground[at(x, y)] = WATER; walls[at(x, y)] = 1; } if (x < 2 || x > MW - 3 || y < 2 || (y > MH - 3 && x !== 23 && x !== 24)) { ground[at(x, y)] = BUSH; walls[at(x, y)] = 1; } }
fill(23, 34, 24, 35, PATH); fill(23, 35, 24, 35, 1, walls);
// The jetty goes over the water
fill(26, 25, 30, 26, WOOD); fill(26, 25, 30, 26, 0, walls); fill(25, 25, 25, 26, PATH);

// Everything you can walk up to: id, kind, name, its tile and size, and where you stand
export const THINGS = []; const thing = (id, kind, name, x, y, w, h, stand, solid = 1) => { THINGS.push({ id, kind, name, x, y, w, h, stand }); if (solid) fill(x, y, x + w - 1, y + h - 1, 1, walls); };
thing('tree', 'tree', 'The old tree', 23, 14, 2, 2, [[23, 17], [24, 17]]); fill(22, 14, 25, 16, 1, walls);
thing('shed', 'shed', 'Shed', 30, 3, 6, 4, [[32, 7]]); thing('bench', 'work', 'Workbench', 37, 6, 2, 1, [[37, 7], [38, 7]]); thing('desk', 'work', 'Potting table', 9, 4, 3, 1, [[10, 5], [9, 5]]); thing('scope', 'work', 'Telescope', 42, 29, 1, 1, [[42, 30]]); thing('easel', 'work', 'Easel', 34, 18, 1, 1, [[34, 19], [33, 19]]); thing('books', 'work', 'Reading corner', 17, 6, 3, 1, [[18, 8], [19, 8]]);
thing('board', 'board', 'Notice board', 21, 29, 2, 1, [[21, 30], [22, 30]]); thing('post', 'post', 'Letterbox', 26, 31, 1, 1, [[26, 32]]); thing('stall', 'stall', 'Garden stall', 16, 26, 3, 1, [[17, 28], [16, 28]]); fill(16, 27, 18, 27, 1, walls);
thing('pond', 'pond', 'Pond', 30, 25, 1, 2, [[30, 25], [30, 26]], 0); thing('chest', 'games', 'Game chest', 29, 11, 1, 1, [[29, 12]]); thing('fire', 'fire', 'Fire bowl', 25, 6, 1, 1, [[25, 7]]);
for (const [k, x, y] of [['t0', 38, 11], ['t1', 43, 11], ['t2', 38, 18], ['t3', 44, 18]]) thing(k, 'fruit', '', x, y, 1, 1, [[x, y + 1], [x - 1, y], [x + 1, y]]); thing('g0', 'fruit', 'Lemon tree', 12, 5, 1, 1, [[12, 6], [11, 5]]); thing('h0', 'hive', 'Beehive', 6, 27, 1, 1, [[6, 28]]); thing('h1', 'hive', 'Second beehive', 9, 27, 1, 1, [[9, 28]], 0);
export const LAMPS = [[19, 11], [28, 11], [19, 20], [28, 20], [22, 32], [25, 29], [31, 9], [12, 11], [26, 24], [42, 16]]; for (const [x, y] of LAMPS) walls[at(x, y)] = 1;

// Places for the agents, with the way they look there
export const SPOTS = { gate: [[22, 20, 'down'], [25, 20, 'down'], [21, 20, 'down'], [26, 20, 'down'], [22, 22, 'right'], [25, 22, 'left']], read: [[18, 7, 'down'], [19, 7, 'down'], [17, 7, 'down']], desk: [[10, 5, 'up'], [9, 5, 'up'], [11, 5, 'up']], bench: [[37, 7, 'up'], [38, 7, 'up'], [36, 7, 'right']], easel: [[34, 19, 'up'], [33, 19, 'right'], [35, 19, 'left']], post: [[26, 32, 'up'], [27, 31, 'left'], [25, 31, 'right']], scope: [[42, 30, 'up'], [43, 29, 'left']], board: [[21, 30, 'up'], [22, 30, 'up']], think: [[23, 17, 'down'], [24, 17, 'down'], [21, 15, 'left'], [26, 15, 'right']],
  sleep: [[23, 7, 'down'], [27, 7, 'down'], [24, 5, 'down'], [26, 5, 'down'], [22, 5, 'down'], [28, 5, 'down'], [21, 7, 'down'], [29, 6, 'down'], [20, 5, 'down'], [25, 4, 'down']], sit: [[22, 17, 'down'], [25, 17, 'down'], [21, 14, 'left'], [26, 14, 'right'], [21, 16, 'left'], [26, 16, 'right']], fish: [[28, 25, 'up'], [29, 26, 'down'], [27, 26, 'down'], [29, 25, 'up']],
  smell: [[7, 30, 'down'], [11, 30, 'up'], [13, 26, 'left'], [20, 22, 'down'], [44, 14, 'right'], [40, 20, 'left'], [37, 20, 'down'], [16, 31, 'down'], [30, 18, 'down'], [5, 31, 'right']], warm: [[24, 7, 'right'], [26, 7, 'left'], [25, 8, 'up']] };
for (const l of Object.values(SPOTS)) for (const [x, y] of l) keep[at(x, y)] = 1; for (const t of THINGS) for (const [x, y] of t.stand) keep[at(x, y)] = 1; fill(22, 29, 25, 34, 1, keep); fill(9, 9, 12, 11, 1, keep); for (const [x, y] of Object.values(plots)) keep[at(x, y)] = 1;
for (const l of Object.values(SPOTS)) for (const [x, y] of l) walls[at(x, y)] = 0;
// Where a decoration may stand: on grass or a path, not where someone has to stand
export const roomFor = (x, y) => x > 1 && y > 1 && x < MW - 2 && y < MH - 2 && !walls[at(x, y)] && !keep[at(x, y)] && (ground[at(x, y)] === GRASS || ground[at(x, y)] === PATH);
// Clumps of flowers that are always there
export const CLUMPS = [[20, 12], [27, 12], [20, 19], [27, 19], [29, 7], [3, 11], [14, 9], [8, 11], [35, 9], [14, 26], [19, 29], [40, 24], [30, 30], [43, 21]]; for (const [x, y] of CLUMPS) walls[at(x, y)] = 1;
export const START = [24, 23];

// The shortest way over the tiles, also diagonally, without cutting corners. Is there none, then `null`.
const from = new Int16Array(MW * MH), line = new Int16Array(MW * MH); const STEPS = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export function route(blocked, x0, y0, x1, y1) {
  const goal = at(x1, y1), start = at(x0, y0); if (goal === start) return []; if (blocked[goal]) return null; from.fill(-1); from[start] = start; let head = 0, tail = 0; line[tail++] = start;
  while (head < tail) { const c = line[head++]; if (c === goal) break; const x = c % MW, y = (c - x) / MW; for (const [a, b] of STEPS) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= MW || Y >= MH) continue; const n = at(X, Y); if (from[n] !== -1 || blocked[n] || (a && b && (blocked[at(X, y)] || blocked[at(x, Y)]))) continue; from[n] = c; line[tail++] = n; } }
  if (from[goal] === -1) return null; const out = []; for (let c = goal; c !== start; c = from[c]) out.push([c % MW, Math.floor(c / MW)]); return out.reverse();
}
// The nearest tile someone can stand on
export function near(blocked, x, y) { let best = null, far = Infinity; for (let Y = Math.max(0, y - 6); Y <= Math.min(MH - 1, y + 6); Y++) for (let X = Math.max(0, x - 6); X <= Math.min(MW - 1, x + 6); X++) if (!blocked[at(X, Y)]) { const d = (X - x) ** 2 + (Y - y) ** 2; if (d < far) { far = d; best = [X, Y]; } } return best; }
