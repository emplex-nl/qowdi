// A tiny drawing board where every pixel counts: no soft edges, a few helpers for round and leafy things.
import { noise } from './map.js';
const cache = new Map(); export const rgb = (c) => { let v = cache.get(c); if (!v) { const n = parseInt(c.slice(1, 7), 16); cache.set(c, v = [n >> 16, (n >> 8) & 255, n & 255, c.length > 7 ? parseInt(c.slice(7), 16) : 255]); } return v; };
export const mix = (a, b, k) => { const [A, B] = [rgb(a), rgb(b)]; return `#${[0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * k).toString(16).padStart(2, '0')).join('')}`; };
export const ramp = (c) => [mix(c, '#1d1838', .5), mix(c, '#2c2350', .26), c, mix(c, '#fff3c4', .28), mix(c, '#fffbe6', .55)];
export class Pix {
  constructor(w, h) { this.w = Math.ceil(w); this.h = Math.ceil(h); this.d = new Uint8ClampedArray(this.w * this.h * 4); }
  put(x, y, c) { x = Math.round(x); y = Math.round(y); if (!c || x < 0 || y < 0 || x >= this.w || y >= this.h) return this; const v = rgb(c); const i = (y * this.w + x) * 4; const d = this.d; if (v[3] === 255 || !d[i + 3]) { d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = v[3]; } else { const k = v[3] / 255; for (let j = 0; j < 3; j++) d[i + j] += (v[j] - d[i + j]) * k; d[i + 3] = Math.max(d[i + 3], v[3]); } return this; }
  has(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h && this.d[(y * this.w + x) * 4 + 3] > 0; }
  off(x, y) { if (this.has(x, y)) this.d[(y * this.w + x) * 4 + 3] = 0; }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, typeof c === 'function' ? c(i, j) : c); return this; }
  box(x, y, w, h, r) { return this.rect(x, y, w, h, (i, j) => j === 0 ? r[3] : j === h - 1 ? r[1] : i === 0 ? r[3] : i === w - 1 ? r[1] : r[2]); }
  disc(cx, cy, rx, ry, c) { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) { const a = (x - cx) / (rx + .3), b = (y - cy) / (ry + .3); if (a * a + b * b <= 1) this.put(x, y, typeof c === 'function' ? c(a, b, x, y) : c); } return this; }
  ball(cx, cy, rx, ry, r) { return this.disc(cx, cy, rx, ry, (a, b) => { const l = -a * .55 - b * .75; return l > .55 ? r[4] : l > .15 ? r[3] : l > -.42 ? r[2] : r[1]; }); }
  line(x0, y0, x1, y1, c, t = 1) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) this.rect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), t, t, c); return this; }
  // Rows of letters, one letter per pixel
  rows(x, y, rows, key) { rows.forEach((l, j) => [...l].forEach((c, i) => { if (key[c]) this.put(x + i, y + j, key[c]); })); return this; }
  // A dark line around it, a darker shade of what it goes around, never plain black
  outline(k = .62, to = '#1e1635') { const t = rgb(to); const add = []; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!this.has(x, y)) for (const [a, b] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) if (this.has(x + a, y + b)) { const i = ((y + b) * this.w + x + a) * 4; add.push([(y * this.w + x) * 4, ...[0, 1, 2].map((j) => this.d[i + j] + (t[j] - this.d[i + j]) * k)]); break; } for (const [i, r, g, b] of add) { this.d[i] = r; this.d[i + 1] = g; this.d[i + 2] = b; this.d[i + 3] = 255; } return this; }
  // Leaves: many small tufts in and around a few circles, lit from the top left
  leaves(circles, r, seed = 1, size = 5) { const all = []; const top = Math.min(...circles.map((c) => c[1] - c[2])), low = Math.max(...circles.map((c) => c[1] + c[2])); const left = Math.min(...circles.map((c) => c[0] - c[2])), right = Math.max(...circles.map((c) => c[0] + c[2]));
    for (const [cx, cy, R] of circles) this.disc(cx, cy, R - 1, R - 1, r[1]);
    circles.forEach(([cx, cy, R], n) => { const s = size * 1.05; for (let y = cy - R; y <= cy + R; y += s) for (let x = cx - R; x <= cx + R; x += s) { const X = x + (noise.at(Math.round(x), Math.round(y), seed + n) - .5) * s * 1.3, Y = y + (noise.at(Math.round(x), Math.round(y), seed + n + 7) - .5) * s; if (Math.hypot(X - cx, Y - cy) < R - size * .35) all.push([X, Y]); } });
    all.sort((a, b) => a[1] - b[1]); for (const [x, y] of all) { const g = (1 - (y - top) / (low - top)) * .95 + (1 - (x - left) / (right - left)) * .45 + (noise.at(Math.round(x), Math.round(y), seed + 3) - .5) * .5; const i = g > .98 ? 3 : g > .5 ? 2 : 1; const R = size * (.72 + noise.at(Math.round(y), Math.round(x), seed) * .42);
      this.disc(x, y, R, R * .85, (a, b) => { const l = -a * .5 - b * .8; const e = a * a + b * b; return e > .72 && b > .1 ? r[Math.max(0, i - 1)] : l > .5 ? r[Math.min(4, i + 1)] : r[i]; }); } return this; }
  stamp(p, x, y, flip) { for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) { const n = (j * p.w + (flip ? p.w - 1 - i : i)) * 4; const a = p.d[n + 3]; const X = x + i, Y = y + j; if (!a || X < 0 || Y < 0 || X >= this.w || Y >= this.h) continue; const m = (Y * this.w + X) * 4; const k = a / 255; for (let c = 0; c < 3; c++) this.d[m + c] = this.d[m + 3] ? this.d[m + c] + (p.d[n + c] - this.d[m + c]) * k : p.d[n + c]; this.d[m + 3] = Math.max(this.d[m + 3], a); } return this; }
  canvas() { const c = document.createElement('canvas'); c.width = this.w; c.height = this.h; c.getContext('2d').putImageData(new ImageData(this.d, this.w, this.h), 0, 0); return c; }
}
