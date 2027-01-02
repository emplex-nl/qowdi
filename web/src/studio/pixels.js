// Changing a picture on your own device. Everything is tried on a small copy first; only saving touches the full size.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
export const MOST = IOS ? 16_000_000 : 60_000_000; // more than this and the browser gives an empty canvas
export const sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
export const pen = (c, o) => { const x = c.getContext('2d', o); x.imageSmoothingQuality = 'high'; return x; };
const drop = (c) => { c.width = c.height = 0; }; // Safari keeps the memory of a canvas until you make it small

export async function picture(src) { const i = new Image(); i.src = src; await i.decode().catch(() => { throw new Error('This picture could not be opened.'); }); return i; }

// What was done to a picture: turned in quarters, mirrored, cut, made smaller, and its light and colours.
export const CLEAN = { turn: 0, fx: 1, fy: 1, crop: null, width: 0, light: 0, contrast: 0, colour: 0, warmth: 0 };
export const isClean = (d) => !d.turn && d.fx === 1 && d.fy === 1 && !d.crop && !d.width && !tinted(d);
export const tinted = (d) => !!(d.light || d.contrast || d.colour || d.warmth);
export const turned = (d, right) => { const c = d.crop; return { ...d, turn: (d.turn + (right ? 1 : 3)) % 4, fx: d.fy, fy: d.fx, crop: c && (right ? { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } : { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w }), width: 0 }; };
export const mirrored = (d, up) => { const c = d.crop; return { ...d, ...(up ? { fy: -d.fy } : { fx: -d.fx }), crop: c && (up ? { ...c, y: 1 - c.y - c.h } : { ...c, x: 1 - c.x - c.w }) }; };
// The size it gets: [width, height] of the turned picture, of the part that is kept, and of the result
export function sizes(d, w, h) { const turn = d.turn % 2 ? [h, w] : [w, h]; const c = d.crop || { w: 1, h: 1 }; const part = [Math.max(1, Math.round(turn[0] * c.w)), Math.max(1, Math.round(turn[1] * c.h))]; return { turn, part, out: d.width ? [d.width, Math.max(1, Math.round(d.width * part[1] / part[0]))] : part }; }

function place(x, img, w, h, d, [ow, oh]) {
  const { turn: [tw, th] } = sizes(d, w, h); const c = d.crop || { x: 0, y: 0, w: 1, h: 1 };
  x.save(); x.scale(ow / (c.w * tw), oh / (c.h * th)); x.translate(tw / 2 - c.x * tw, th / 2 - c.y * th); x.scale(d.fx, d.fy); x.rotate(d.turn * Math.PI / 2); x.drawImage(img, -w / 2, -h / 2, w, h); x.restore();
}
// Light, contrast, colour and warmth in one pass
export function tint(p, d) {
  const light = 2 ** (-d.light / 100); const force = d.contrast > 0 ? 1 + d.contrast / 80 : 1 + d.contrast / 130; const warm = d.warmth / 100; const colour = 1 + d.colour / 100; const table = (gain) => { const t = new Float32Array(256); for (let i = 0; i < 256; i++) t[i] = ((255 * (i / 255) ** light * gain) - 127.5) * force + 127.5; return t; };
  const R = table(1 + warm * .16); const G = table(1 + warm * .02); const B = table(1 - warm * .2);
  for (let i = 0; i < p.length; i += 4) { const r = R[p[i]]; const g = G[p[i + 1]]; const b = B[p[i + 2]]; const grey = .299 * r + .587 * g + .114 * b; p[i] = grey + (r - grey) * colour; p[i + 1] = grey + (g - grey) * colour; p[i + 2] = grey + (b - grey) * colour; }
}
// The small copy on the screen. Moving a slider only does the colours again, not the rest.
export function preview(canvas, img, w, h, d, edge) {
  const { out } = sizes(d, w, h); const k = Math.min(1, edge / Math.max(...out)); const W = Math.max(1, Math.round(out[0] * k)); const H = Math.max(1, Math.round(out[1] * k)); const shape = JSON.stringify([d.turn, d.fx, d.fy, d.crop, W, H]); const x = pen(canvas, { willReadFrequently: true });
  if (canvas.shape !== shape) { canvas.width = W; canvas.height = H; canvas.shape = shape; const y = pen(canvas); place(y, img, w, h, d, [W, H]); canvas.plain = null; } else if (canvas.plain) x.putImageData(canvas.plain, 0, 0);
  if (tinted(d)) { canvas.plain ||= x.getImageData(0, 0, W, H); const p = new ImageData(new Uint8ClampedArray(canvas.plain.data), W, H); tint(p.data, d); x.putImageData(p, 0, 0); }
}
const breathe = () => new Promise((r) => setTimeout(r));
// The full size, in strips, so the screen stays alive and the memory low
export async function finish(img, w, h, d) {
  let [W, H] = sizes(d, w, h).out; const k = Math.min(1, Math.sqrt(MOST / (W * H))); W = Math.round(W * k); H = Math.round(H * k); const c = sheet(W, H); const x = pen(c); await breathe(); place(x, img, w, h, d, [W, H]);
  if (tinted(d)) for (let y = 0; y < H; y += 384) { const p = x.getImageData(0, y, W, Math.min(384, H - y)); tint(p.data, d); x.putImageData(p, 0, y); await breathe(); }
  return c;
}
export async function toFile(c, type = 'image/png', quality = .92) { const b = await new Promise((ok) => c.toBlob(ok, type, quality)); drop(c); if (!b) throw new Error('This picture is too large for this device.'); return b; }
// A JPEG has no see-through parts
export const onWhite = (c) => { const x = pen(c); x.globalCompositeOperation = 'destination-over'; x.fillStyle = 'white'; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = 'source-over'; return c; };
export const makesWebp = () => sheet(1, 1).toDataURL('image/webp').startsWith('data:image/webp');

// The brush. A stroke is { erase, size, at: [[x, y], …] }, all as a part of the width and height, so it fits every size.
export function stroke(x, s, w, h, from = 0) {
  const p = s.at; x.lineCap = x.lineJoin = 'round'; x.lineWidth = s.size * w; x.beginPath(); const i = Math.max(0, from - 1); x.moveTo(p[i][0] * w, p[i][1] * h); if (p.length - i === 1) x.lineTo(p[i][0] * w + .01, p[i][1] * h); for (let n = i + 1; n < p.length; n++) x.lineTo(p[n][0] * w, p[n][1] * h); x.stroke();
}
let lines; // Light and dark stripes, so the chosen part shows on every picture
export function stripes(x) { if (!lines) { lines = sheet(12, 12); const y = pen(lines); y.fillStyle = 'white'; y.fillRect(0, 0, 12, 12); y.strokeStyle = 'black'; y.lineWidth = 4.2; y.beginPath(); for (const o of [-12, 0, 12]) { y.moveTo(o, 12); y.lineTo(o + 12, 0); } y.stroke(); } return x.createPattern(lines, 'repeat'); }
export function paintStrokes(x, strokes, w, h, { solid } = {}) { for (const s of strokes) { x.globalCompositeOperation = solid ? (s.erase ? 'source-over' : 'destination-out') : s.erase ? 'destination-out' : 'source-over'; x.strokeStyle = solid ? 'white' : stripes(x); stroke(x, s, w, h); } x.globalCompositeOperation = 'source-over'; }
// What goes to the server: solid stays as it is, see-through may change.
export function maskOf(strokes, w, h) { const k = Math.min(1, 2048 / Math.max(w, h)); const c = sheet(w * k, h * k); const x = pen(c); x.fillStyle = 'white'; x.fillRect(0, 0, c.width, c.height); paintStrokes(x, strokes, c.width, c.height, { solid: true }); return toFile(c); }
// A larger sheet with the picture on it, and the mask that says only the new edge may be filled in. The edge starts as a blurred echo of the picture, which helps a model to go on with its colours.
export async function larger(img, w, h, f) {
  const k = Math.min(1, 4096 / Math.max(w * f.w, h * f.h)); const W = Math.round(w * f.w * k); const H = Math.round(h * f.h * k); const at = [-f.x * w * k, -f.y * h * k, w * k, h * k].map(Math.round); const c = sheet(W, H); const x = pen(c);
  const tiny = sheet(24, 24); pen(tiny).drawImage(img, 0, 0, 24, 24); x.drawImage(tiny, 0, 0, W, H); drop(tiny); x.drawImage(img, ...at);
  const s = Math.min(1, 2048 / Math.max(W, H)); const m = sheet(W * s, H * s); const y = pen(m); const inset = Math.max(2, Math.min(m.width, m.height) * .012); y.fillStyle = 'white'; const edge = [f.x < -.001 ? inset : 0, f.y < -.001 ? inset : 0, f.x + f.w > 1.001 ? inset : 0, f.y + f.h > 1.001 ? inset : 0];
  y.fillRect(at[0] * s + edge[0], at[1] * s + edge[1], at[2] * s - edge[0] - edge[2], at[3] * s - edge[1] - edge[3]); return { sheet: await toFile(c, 'image/jpeg', .94), mask: await toFile(m) };
}

// The frame you pull for cutting and for making larger. All numbers are a part of the picture; `lock` is width by height in those numbers.
const between = (v, a, b) => Math.min(b, Math.max(a, v)); const LEAST = .04;
export const INSIDE = { x0: 0, y0: 0, x1: 1, y1: 1 }; export const AROUND = { x0: -1, y0: -1, x1: 2, y1: 2, holds: true };
export function pull(r, side, dx, dy, lock, b) {
  let { x, y } = r; let x2 = x + r.w; let y2 = y + r.h; if (side === 'm') { if (b.holds) return { ...r, x: between(x + dx, Math.max(b.x0, 1 - r.w), Math.min(0, b.x1 - r.w)), y: between(y + dy, Math.max(b.y0, 1 - r.h), Math.min(0, b.y1 - r.h)) }; return { ...r, x: between(x + dx, b.x0, b.x1 - r.w), y: between(y + dy, b.y0, b.y1 - r.h) }; }
  const [w, e, n, s] = ['w', 'e', 'n', 's'].map((k) => side.includes(k)); if (w) x = between(x + dx, b.x0, b.holds ? 0 : x2 - LEAST); if (e) x2 = between(x2 + dx, b.holds ? 1 : x + LEAST, b.x1); if (n) y = between(y + dy, b.y0, b.holds ? 0 : y2 - LEAST); if (s) y2 = between(y2 + dy, b.holds ? 1 : y + LEAST, b.y1);
  if (!lock) return { x, y, w: x2 - x, h: y2 - y };
  let W = x2 - x; let H = y2 - y; if (!w && !e) W = H * lock; else H = W / lock; const ax = w ? r.x + r.w : e ? r.x : r.x + r.w / 2; const ay = n ? r.y + r.h : s ? r.y : r.y + r.h / 2; const roomX = w ? ax - b.x0 : e ? b.x1 - ax : 2 * Math.min(ax - b.x0, b.x1 - ax); const roomY = n ? ay - b.y0 : s ? b.y1 - ay : 2 * Math.min(ay - b.y0, b.y1 - ay); const k = Math.min(1, roomX / W, roomY / H); W *= k; H *= k;
  return { x: w ? ax - W : e ? ax : ax - W / 2, y: n ? ay - H : s ? ay : ay - H / 2, w: W, h: H };
}
export const inside = (lock) => { const w = Math.min(1, lock); const h = Math.min(1, 1 / lock); return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }; };
export const around = (lock) => { const w = Math.min(3, Math.max(1, lock)); const h = Math.min(3, Math.max(1, 1 / lock)); return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }; };
