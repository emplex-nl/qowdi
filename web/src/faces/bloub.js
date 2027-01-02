/*
The character engine of bloub, https://github.com/NorbertBodziony/bloub (src/bot of version 0.10.0, commit 21314808), with the types and comments taken out.
Only the part under the MIT License is here. The plush and glow characters have another licence and are not in Qowdi.

MIT License

Copyright (c) 2026 Jérémy Perret

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
const TAU = Math.PI * 2;
const clamp = (v, lo = 0, hi = 1) => v < lo ? lo : v > hi ? hi : v;
const lerp = (a, b, t) => a + (b - a) * t;
const easings = {
	easeOutCubic: (t) => 1 - (1 - t) ** 3,
	easeInOutCubic: (t) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2,
	easeOutQuint: (t) => 1 - (1 - t) ** 5
};
function loopNoise(t, period, seed = 0) {
	const p = t / period * TAU;
	return .55 * Math.sin(p + seed) + .3 * Math.sin(2 * p + seed * 1.7 + 1.1) + .15 * Math.sin(3 * p + seed * 2.3 + 2.4);
}
function createRng(seed) {
	let a = seed >>> 0;
	return () => {
		a = a + 0x6d2b79f5 >>> 0;
		let t = Math.imul(a ^ a >>> 15, 1 | a);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
const r2 = (v) => Math.round(v * 100) / 100;
function wheel(hue, s = .55, l = .62) {
	const h = (hue % 360 + 360) % 360;
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(h / 60 % 2 - 1));
	const m = l - c / 2;
	const [r, g, b] = h < 60 ? [
		c,
		x,
		0
	] : h < 120 ? [
		x,
		c,
		0
	] : h < 180 ? [
		0,
		c,
		x
	] : h < 240 ? [
		0,
		x,
		c
	] : h < 300 ? [
		x,
		0,
		c
	] : [
		c,
		0,
		x
	];
	const hex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
	return `#${hex(r)}${hex(g)}${hex(b)}`;
}
function arcRender(seed, t, scale, id, opacity = 1) {
	const spin = seed.phase + t * seed.speed * TAU;
	const cu = Math.cos(seed.tilt);
	const su = Math.sin(seed.tilt);
	const kz = Math.sqrt(Math.max(0, 1 - seed.k * seed.k));
	const N = 64;
	const span = seed.sweep * TAU;
	let front = "";
	let back = "";
	let prev = null;
	for (let i = 0; i <= N; i++) {
		const th = spin + i / N * span;
		const ct = Math.cos(th);
		const st = Math.sin(th);
		const x = seed.a * (ct * cu + st * -su * seed.k) + seed.cx;
		const y = seed.a * (ct * su + st * cu * seed.k) + seed.cy;
		const behind = seed.a * st * kz < 0;
		const sx = r2(x * scale);
		const sy = r2(y * scale);
		const cmd = behind !== prev ? "M" : "L";
		if (behind) back += `${cmd}${sx} ${sy}`;
		else front += `${cmd}${sx} ${sy}`;
		prev = behind;
	}
	const gx = Math.cos(seed.tilt) * seed.a * scale;
	const gy = Math.sin(seed.tilt) * seed.a * scale;
	return {
		id,
		front,
		back,
		width: seed.width * scale,
		opacity,
		grad: {
			x1: r2(seed.cx * scale - gx),
			y1: r2(seed.cy * scale - gy),
			x2: r2(seed.cx * scale + gx),
			y2: r2(seed.cy * scale + gy),
			stops: [
				wheel(seed.hue),
				wheel(seed.hue + seed.hueSpan * .5),
				wheel(seed.hue + seed.hueSpan)
			]
		}
	};
}
const RING_RNG = createRng(659918);
const RINGS = Array.from({ length: 6 }, (_, i) => ({
	a: 1.3 + RING_RNG() * .1,
	k: .05 + RING_RNG() * .4,
	tilt: i / 6 * Math.PI + RING_RNG() * .5,
	speed: 3 + RING_RNG() * .7,
	phase: RING_RNG() * TAU,
	sweep: .6 + RING_RNG() * .25,
	hue: i * 360 / 6 + RING_RNG() * 30,
	hueSpan: 60 + RING_RNG() * 60,
	width: .05 + RING_RNG() * .012,
	cx: 0,
	cy: .1
}));
const SWOOSH = Array.from({ length: 4 }, (_, i) => ({
	a: .78 + i * .2,
	k: .05 + i * .02,
	tilt: -.62 + i * .05,
	speed: .3,
	phase: .06 * i,
	sweep: .4,
	hue: 95 + i * 62,
	hueSpan: 100,
	width: .05,
	cx: 0,
	cy: -.12
}));
const DOT_X = [
	-.557,
	-.013,
	.532
];
const DOT_R = .165;
const P_RNG = createRng(48879);
const PARTICLES = Array.from({ length: 5 }, (_, i) => ({
	birth: i * .2,
	angle: P_RNG() * TAU,
	rho: .58 + P_RNG() * .18
}));
function particles(t, scale) {
	const out = [];
	for (const p of PARTICLES) {
		const u = t - p.birth;
		if (u < 0 || u > .62) continue;
		const rho = p.rho * Math.pow(.75, u * 10);
		const a = p.angle + u * 100 * Math.PI / 180;
		out.push({
			x: Math.cos(a) * rho * scale,
			y: Math.sin(a) * rho * scale,
			r: (.04 + .028 * clamp(u / .55)) * scale,
			depth: clamp(1 - rho / .8),
			opacity: clamp(u / .06) * clamp((.62 - u) / .08)
		});
	}
	return out;
}
const COMET_RNG = createRng(49383);
const COMET_RIBBONS = Array.from({ length: 4 }, (_, i) => {
	const d = i - 1.5;
	return {
		a: .85 * (1 + d * .03),
		k: .15 / .85 * (1 + d * .16),
		tilt: 34 * Math.PI / 180 + d * .035,
		speed: 210 / 360,
		phase: -i * .045 + COMET_RNG() * .012,
		sweep: .34,
		hue: i * 85 + COMET_RNG() * 20,
		hueSpan: 80,
		width: .095,
		cx: 0,
		cy: 0
	};
});
const NOTIF_DIST = 1.003;
const NOTIF_R = .15;
const NOTIF_MARGIN = .054;
const EYE_SPLIT = 15.46;
const EYE_W = .186;
const EYE_H = .412;
const REST_GAZE = {
	yaw: 28.49,
	pitch: 28.62,
	roll: -13
};
const deg = (d) => d * Math.PI / 180;
function spin(u, v, angle) {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	return [[
		u[0] * c + v[0] * s,
		u[1] * c + v[1] * s,
		u[2] * c + v[2] * s
	], [
		v[0] * c - u[0] * s,
		v[1] * c - u[1] * s,
		v[2] * c - u[2] * s
	]];
}
function eyePoses(gaze, scale, split = EYE_SPLIT) {
	let f = [
		0,
		0,
		1
	];
	let right = [
		1,
		0,
		0
	];
	let down = [
		0,
		1,
		0
	];
	[f, right] = spin(f, right, deg(gaze.yaw));
	[down, f] = spin(down, f, deg(gaze.pitch));
	[right, down] = spin(right, down, deg(gaze.roll));
	const build = (side) => {
		const [ef, er] = spin(f, right, deg(split * side));
		return {
			x: ef[0] * scale,
			y: ef[1] * scale,
			a: er[0],
			b: er[1],
			c: down[0],
			d: down[1],
			depth: ef[2]
		};
	};
	return [build(-1), build(1)];
}
const BLINK_RNG = createRng(24301);
const BLINKS = (() => {
	const out = [];
	let t = 1.4;
	while (t < 900) {
		out.push(t);
		t += 1.9 + BLINK_RNG() * 2.7;
		if (BLINK_RNG() < .18) {
			out.push(t);
			t += .24;
		}
	}
	return out;
})();
const BLINK_DUR = .18;
function blinkLid(t) {
	for (let i = 0; i < BLINKS.length; i++) {
		const start = BLINKS[i];
		if (t < start) break;
		const k = (t - start) / BLINK_DUR;
		if (k >= 0 && k <= 1) return k < .45 ? 1 - k / .45 : (k - .45) / .55;
	}
	return 1;
}
function liveliness(t, opt = {}) {
	const { wander = 1, blink = true, float = true } = opt;
	return {
		dYaw: (loopNoise(t, 11.3, .4) * 5.5 + loopNoise(t, 3.7, 2.1) * 1.6) * wander,
		dPitch: (loopNoise(t, 9.1, 1.3) * 4.2 + loopNoise(t, 4.3, .7) * 1.3) * wander,
		dRoll: loopNoise(t, 13.7, 3.2) * 2.2 * wander,
		lid: blink ? blinkLid(t) : 1,
		driftX: float ? loopNoise(t, 7.9, 1.9) * .006 : 0,
		driftY: float ? loopNoise(t, 5.3, .3) * .007 : 0,
		breath: float ? 1 + Math.sin(t / 3.4 * Math.PI * 2) * .005 : 1
	};
}
function blinkScale(lid) {
	return .06 + .94 * clamp(lid);
}
const eye = (w, h, tilt = 0, open = 1) => ({
	w,
	h,
	tilt,
	open
});
const pair$1 = (w, h, tilt = 0, open = 1) => [eye(w, h, tilt, open), eye(w, h, -tilt, open)];
const EXPRESSIONS = [
	{
		id: "neutre",
		gaze: { ...REST_GAZE },
		split: EYE_SPLIT,
		eyes: [eye(EYE_W, EYE_H), eye(EYE_W, EYE_H)]
	},
	{
		id: "attentif",
		gaze: {
			yaw: 4,
			pitch: 5,
			roll: -4
		},
		split: 16,
		eyes: pair$1(.21, .44)
	},
	{
		id: "surpris",
		gaze: {
			yaw: 3,
			pitch: -3,
			roll: 0
		},
		split: 19,
		eyes: pair$1(.45, .47)
	},
	{
		id: "excite",
		gaze: {
			yaw: 6,
			pitch: -14,
			roll: 0
		},
		split: 19.5,
		eyes: pair$1(.4, .56, -10)
	},
	{
		id: "heureux",
		gaze: {
			yaw: 5,
			pitch: 9,
			roll: 0
		},
		split: 17,
		eyes: pair$1(.27, .17, 14)
	},
	{
		id: "hilare",
		gaze: {
			yaw: 4,
			pitch: 14,
			roll: 0
		},
		split: 18,
		eyes: pair$1(.34, .13, 20)
	},
	{
		id: "colere",
		gaze: {
			yaw: 3,
			pitch: 7,
			roll: 0
		},
		split: 17,
		eyes: pair$1(.34, .15, 30)
	},
	{
		id: "triste",
		gaze: {
			yaw: 3,
			pitch: -13,
			roll: 0
		},
		split: 16,
		eyes: pair$1(.22, .4, -28)
	},
	{
		id: "effraye",
		gaze: {
			yaw: 2,
			pitch: -20,
			roll: 0
		},
		split: 20.5,
		eyes: pair$1(.4, .6)
	},
	{
		id: "mefiant",
		gaze: {
			yaw: 12,
			pitch: 6,
			roll: -6
		},
		split: 16,
		eyes: [eye(.21, .4), eye(.22, .15)]
	},
	{
		id: "confus",
		gaze: {
			yaw: -14,
			pitch: 3,
			roll: 8
		},
		split: 16.5,
		eyes: [eye(.2, .44, -18), eye(.28, .17, 14)]
	},
	{
		id: "curieux",
		gaze: {
			yaw: 16,
			pitch: -9,
			roll: -15
		},
		split: 16.5,
		eyes: [eye(.24, .46, -8), eye(.2, .38, -8)]
	},
	{
		id: "fier",
		gaze: {
			yaw: 5,
			pitch: 17,
			roll: 0
		},
		split: 17,
		eyes: pair$1(.3, .15, 18)
	},
	{
		id: "timide",
		gaze: {
			yaw: -19,
			pitch: -14,
			roll: -7
		},
		split: 14,
		eyes: pair$1(.17, .3)
	},
	{
		id: "blase",
		gaze: {
			yaw: -22,
			pitch: 2,
			roll: 0
		},
		split: 16,
		eyes: pair$1(.3, .12)
	},
	{
		id: "somnolent",
		gaze: {
			yaw: 6,
			pitch: -9,
			roll: -3
		},
		split: 16,
		eyes: pair$1(.2, .42, 0, .42)
	}
];
const EXPRESSION_BY_ID = new Map(EXPRESSIONS.map((e) => [e.id, e]));
const lerpEyeCfg = (a, b, t) => ({
	w: lerp(a.w, b.w, t),
	h: lerp(a.h, b.h, t),
	tilt: lerp(a.tilt ?? 0, b.tilt ?? 0, t),
	open: lerp(a.open, b.open, t)
});
function blendExpression(a, b, t) {
	return {
		id: b.id,
		gaze: {
			yaw: lerp(a.gaze.yaw, b.gaze.yaw, t),
			pitch: lerp(a.gaze.pitch, b.gaze.pitch, t),
			roll: lerp(a.gaze.roll, b.gaze.roll, t)
		},
		split: lerp(a.split, b.split, t),
		eyes: [lerpEyeCfg(a.eyes[0], b.eyes[0], t), lerpEyeCfg(a.eyes[1], b.eyes[1], t)]
	};
}
const PROFILES = {
	egg: [
		.8369,
		.8424,
		.8497,
		.8585,
		.8674,
		.8775,
		.8878,
		.8983,
		.9089,
		.9185,
		.9288,
		.9374,
		.9445,
		.9504,
		.9543,
		.9559,
		.9555,
		.9519,
		.9466,
		.9389,
		.9302,
		.9193,
		.9085,
		.8969,
		.8852,
		.8734,
		.8625,
		.8513,
		.8411,
		.8325,
		.8243,
		.8179,
		.8137,
		.8112,
		.8102,
		.8128,
		.8178,
		.8262,
		.8374,
		.8518,
		.8702,
		.8922,
		.9169,
		.9446,
		.9741,
		1.0023,
		1.0267,
		1.0433,
		1.0481,
		1.0393,
		1.0216,
		.997,
		.9697,
		.9418,
		.9169,
		.8949,
		.876,
		.8604,
		.849,
		.8394,
		.8337,
		.8314,
		.8305,
		.8326
	],
	hexagon: [
		.921,
		.9282,
		.9441,
		.9706,
		.9984,
		1.0059,
		.9896,
		.9562,
		.929,
		.9124,
		.9047,
		.9058,
		.9157,
		.9349,
		.9642,
		.9873,
		.9882,
		.9665,
		.9336,
		.9105,
		.8968,
		.8918,
		.8955,
		.908,
		.9293,
		.9611,
		.982,
		.9812,
		.959,
		.9282,
		.9089,
		.8978,
		.8964,
		.9026,
		.9189,
		.9439,
		.9778,
		.999,
		.9964,
		.9713,
		.9439,
		.9274,
		.9196,
		.9206,
		.9308,
		.9502,
		.9799,
		1.0121,
		1.0226,
		1.0071,
		.9752,
		.951,
		.9366,
		.9316,
		.9351,
		.9485,
		.9711,
		1.0026,
		1.0213,
		1.0155,
		.9863,
		.9547,
		.9347,
		.9232
	],
	triangle: [
		.7819,
		.8211,
		.8747,
		.944,
		1.0223,
		1.096,
		1.1401,
		1.134,
		1.0808,
		1.0047,
		.9265,
		.8603,
		.8104,
		.773,
		.745,
		.7273,
		.7151,
		.7118,
		.7148,
		.7245,
		.7427,
		.768,
		.8037,
		.8518,
		.9148,
		.9876,
		1.0583,
		1.1073,
		1.1109,
		1.0667,
		.994,
		.9164,
		.8482,
		.7948,
		.7555,
		.7261,
		.7056,
		.6925,
		.6859,
		.6869,
		.6938,
		.7084,
		.7305,
		.7615,
		.804,
		.8595,
		.9311,
		1.0092,
		1.0791,
		1.1171,
		1.1054,
		1.0501,
		.9779,
		.905,
		.845,
		.799,
		.7656,
		.7413,
		.7258,
		.716,
		.7146,
		.7204,
		.733,
		.7528
	]
};
const ANGLES = Array.from({ length: 64 }, (_, i) => i / 64 * TAU);
const COS = ANGLES.map(Math.cos);
const SIN = ANGLES.map(Math.sin);
function silhouette(name, pose = {}) {
	return {
		radii: [...PROFILES[name]],
		rot: 0,
		cx: 0,
		cy: 0,
		sx: 1,
		sy: 1,
		...pose
	};
}
function circle(radius, pose = {}) {
	return {
		radii: new Array(64).fill(radius),
		rot: 0,
		cx: 0,
		cy: 0,
		sx: 1,
		sy: 1,
		...pose
	};
}
function blend(a, b, t, out) {
	const dst = out ?? {
		radii: new Array(64),
		rot: 0,
		cx: 0,
		cy: 0,
		sx: 1,
		sy: 1
	};
	for (let i = 0; i < 64; i++) dst.radii[i] = lerp(a.radii[i] ?? 1, b.radii[i] ?? 1, t);
	let dRot = b.rot - a.rot;
	while (dRot > Math.PI) dRot -= TAU;
	while (dRot < -Math.PI) dRot += TAU;
	dst.rot = a.rot + dRot * t;
	dst.cx = lerp(a.cx, b.cx, t);
	dst.cy = lerp(a.cy, b.cy, t);
	dst.sx = lerp(a.sx, b.sx, t);
	dst.sy = lerp(a.sy, b.sy, t);
	return dst;
}
function toPoints(s, scale, out = []) {
	const cr = Math.cos(s.rot);
	const sr = Math.sin(s.rot);
	for (let i = 0; i < 64; i++) {
		const r = s.radii[i] ?? 1;
		const x = r * (COS[i] ?? 0);
		const y = r * (SIN[i] ?? 0);
		const rx = x * cr - y * sr;
		const ry = x * sr + y * cr;
		const p = out[i] ?? {
			x: 0,
			y: 0
		};
		p.x = (rx * s.sx + s.cx) * scale;
		p.y = (ry * s.sy + s.cy) * scale;
		out[i] = p;
	}
	out.length = 64;
	return out;
}
function closedPath(pts, tension = 1 / 6) {
	const n = pts.length;
	if (n < 3) return "";
	const first = pts[0];
	let d = `M${r2(first.x)} ${r2(first.y)}`;
	for (let i = 0; i < n; i++) {
		const p0 = pts[(i - 1 + n) % n];
		const p1 = pts[i];
		const p2 = pts[(i + 1) % n];
		const p3 = pts[(i + 2) % n];
		const c1x = p1.x + (p2.x - p0.x) * tension;
		const c1y = p1.y + (p2.y - p0.y) * tension;
		const c2x = p2.x - (p3.x - p1.x) * tension;
		const c2y = p2.y - (p3.y - p1.y) * tension;
		d += `C${r2(c1x)} ${r2(c1y)} ${r2(c2x)} ${r2(c2y)} ${r2(p2.x)} ${r2(p2.y)}`;
	}
	return `${d}Z`;
}
function profileFromPolygon(poly, cx, cy) {
	const radii = new Array(64).fill(0);
	const n = poly.length;
	for (let k = 0; k < 64; k++) {
		const dx = COS[k] ?? 0;
		const dy = SIN[k] ?? 0;
		let best = 0;
		for (let i = 0; i < n; i++) {
			const a = poly[i];
			const b = poly[(i + 1) % n];
			const ex = b.x - a.x;
			const ey = b.y - a.y;
			const den = dx * ey - dy * ex;
			if (Math.abs(den) < 1e-9) continue;
			const px = a.x - cx;
			const py = a.y - cy;
			const t = (px * ey - py * ex) / den;
			const u = (px * dy - py * dx) / den;
			if (t > best && u >= 0 && u <= 1) best = t;
		}
		radii[k] = best;
	}
	return radii;
}
function hullOfCircles(x1, y1, r1, x2, y2, r2v, steps = 96) {
	const dx = x2 - x1;
	const dy = y2 - y1;
	const dist = Math.hypot(dx, dy) || 1e-6;
	const base = Math.atan2(dy, dx);
	const spread = Math.acos(Math.max(-1, Math.min(1, (r1 - r2v) / dist)));
	const pts = [];
	for (let i = 0; i <= steps / 2; i++) {
		const a = base + spread + (TAU - 2 * spread) * i / (steps / 2);
		pts.push({
			x: x1 + Math.cos(a) * r1,
			y: y1 + Math.sin(a) * r1
		});
	}
	for (let i = 0; i <= steps / 2; i++) {
		const a = base - spread + 2 * spread * i / (steps / 2);
		pts.push({
			x: x2 + Math.cos(a) * r2v,
			y: y2 + Math.sin(a) * r2v
		});
	}
	return pts;
}
function radiusAtAngle(radii, angle) {
	const n = radii.length;
	const t = (angle / TAU % 1 + 1) % 1 * n;
	const i = Math.floor(t);
	return lerp(radii[i % n] ?? 1, radii[(i + 1) % n] ?? 1, t - i);
}
function superellipseProfile(n, sx = 1, sy = 1) {
	return ANGLES.map((_, i) => {
		return (Math.abs((COS[i] ?? 0) / sx) ** n + Math.abs((SIN[i] ?? 0) / sy) ** n) ** (-1 / n);
	});
}
function unionOfCirclesProfile(circles) {
	const out = new Array(64).fill(0);
	for (let i = 0; i < 64; i++) {
		const dx = COS[i] ?? 0;
		const dy = SIN[i] ?? 0;
		let best = 0;
		for (const c of circles) {
			const b = dx * c.x + dy * c.y;
			const disc = b * b - (c.x * c.x + c.y * c.y - c.r * c.r);
			if (disc < 0) continue;
			const t = b + Math.sqrt(disc);
			if (t > best) best = t;
		}
		out[i] = best;
	}
	return out;
}
function roundedPolygon(verts, rc, arcSteps = 10) {
	const n = verts.length;
	const out = [];
	const normal = (a, b) => {
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const len = Math.hypot(dx, dy) || 1;
		return Math.atan2(-dx / len, dy / len);
	};
	for (let i = 0; i < n; i++) {
		const prev = verts[(i - 1 + n) % n];
		const cur = verts[i];
		const next = verts[(i + 1) % n];
		const a0 = normal(prev, cur);
		let d = normal(cur, next) - a0;
		while (d > Math.PI) d -= TAU;
		while (d < -Math.PI) d += TAU;
		for (let k = 0; k <= arcSteps; k++) {
			const a = a0 + d * k / arcSteps;
			out.push({
				x: cur.x + Math.cos(a) * rc,
				y: cur.y + Math.sin(a) * rc
			});
		}
	}
	return out;
}
function regularPolygonProfile(sides, radius, rc, rotationDeg = 0) {
	const rot = rotationDeg * Math.PI / 180;
	return profileFromPolygon(roundedPolygon(Array.from({ length: sides }, (_, i) => {
		const a = rot + i / sides * TAU;
		return {
			x: Math.cos(a) * (radius - rc),
			y: Math.sin(a) * (radius - rc)
		};
	}), rc), 0, 0);
}
function polyPath(pts, scale = 1) {
	if (pts.length < 3) return "";
	let d = "";
	for (let i = 0; i < pts.length; i++) {
		const p = pts[i];
		d += `${i === 0 ? "M" : "L"}${r2(p.x * scale)} ${r2(p.y * scale)}`;
	}
	return `${d}Z`;
}
function capsulePath(w, h) {
	const hw = Math.max(w, .01) / 2;
	const hh = Math.max(h, .01) / 2;
	const r = Math.min(hw, hh);
	return `M${r2(-hw)} ${r2(-hh + r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(-hw + r)} ${r2(-hh)}L${r2(hw - r)} ${r2(-hh)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(hw)} ${r2(-hh + r)}L${r2(hw)} ${r2(hh - r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(hw - r)} ${r2(hh)}L${r2(-hw + r)} ${r2(hh)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(-hw)} ${r2(hh - r)}Z`;
}
function normalize(radii, max = 1) {
	const peak = Math.max(...radii);
	if (peak <= 0) return radii;
	const k = max / peak;
	return radii.map((r) => r * k);
}
const pebble = normalize(Array.from({ length: 64 }, (_, i) => i / 64 * Math.PI * 2).map((a) => 1 + .075 * Math.cos(2 * a + .5) + .035 * Math.cos(3 * a + 2.1)), 1.02);
const cloud = normalize(unionOfCirclesProfile([
	{
		x: -.44,
		y: .2,
		r: .54
	},
	{
		x: .46,
		y: .2,
		r: .5
	},
	{
		x: .02,
		y: .3,
		r: .6
	},
	{
		x: -.24,
		y: -.3,
		r: .48
	},
	{
		x: .3,
		y: -.24,
		r: .44
	}
]), 1.02);
const droplet = normalize(profileFromPolygon(hullOfCircles(0, .28, .66, 0, -.96, .05), 0, 0), 1.04);
function union(...profiles) {
	return profiles[0].map((_, i) => Math.max(...profiles.map((p) => p[i])));
}
function rectangle(x0, y0, x1, y1) {
	return profileFromPolygon([
		{
			x: x0,
			y: y0
		},
		{
			x: x1,
			y: y0
		},
		{
			x: x1,
			y: y1
		},
		{
			x: x0,
			y: y1
		}
	], 0, 0);
}
function hem(n, demi, y, r, releve = 0) {
	return Array.from({ length: n }, (_, i) => {
		const t = i / (n - 1) * 2 - 1;
		return {
			x: t * demi,
			y: y - releve * t * t,
			r
		};
	});
}
const ghost = normalize(union(unionOfCirclesProfile([{
	x: 0,
	y: -.12,
	r: .8
}]), rectangle(-.8, -.12, .8, .62), unionOfCirclesProfile(hem(3, .54, .66, .27))), 1.1);
const jellyfish = normalize(union(profileFromPolygon(Array.from({ length: 41 }, (_, i) => {
	const a = Math.PI + i / 40 * Math.PI;
	return {
		x: Math.cos(a) * .9,
		y: Math.sin(a) * .86 + .18
	};
}), 0, 0), rectangle(-.9, 0, .9, .3), unionOfCirclesProfile(hem(6, .72, .38, .17, .08))), 1.1);
const octopus = normalize(union(unionOfCirclesProfile([{
	x: 0,
	y: -.18,
	r: .78
}]), rectangle(-.66, -.1, .66, .5), unionOfCirclesProfile(hem(4, .78, .6, .22, .16))), 1.1);
const capsule = profileFromPolygon(hullOfCircles(-.42, 0, .62, .42, 0, .62), 0, 0);
const SHAPES = [
	{
		id: "cercle",
		radii: new Array(64).fill(1)
	},
	{
		id: "galet",
		radii: pebble
	},
	{
		id: "squircle",
		radii: normalize(superellipseProfile(4.2), 1.15)
	},
	{
		id: "capsule",
		radii: capsule
	},
	{
		id: "triangle",
		radii: regularPolygonProfile(3, 1.12, .34, -90)
	},
	{
		id: "hexagone",
		radii: regularPolygonProfile(6, 1.04, .26, 0)
	},
	{
		id: "nuage",
		radii: cloud
	},
	{
		id: "goutte",
		radii: droplet
	},
	{
		id: "carre",
		radii: regularPolygonProfile(4, 1.2, .24, 45)
	},
	{
		id: "losange",
		radii: regularPolygonProfile(4, 1.14, .3, -90)
	},
	{
		id: "pentagone",
		radii: regularPolygonProfile(5, 1.08, .28, -90)
	},
	{
		id: "fantome",
		radii: ghost
	},
	{
		id: "meduse",
		radii: jellyfish
	},
	{
		id: "poulpe",
		radii: octopus
	}
];
const SHAPE_BY_ID = new Map(SHAPES.map((s) => [s.id, s]));
new Map([
	{
		id: "encre",
		hex: "#0a0a0c"
	},
	{
		id: "brun",
		hex: "#8b5e3c"
	},
	{
		id: "rouge",
		hex: "#e8483f"
	},
	{
		id: "orange",
		hex: "#f08a24"
	},
	{
		id: "ambre",
		hex: "#f0b429"
	},
	{
		id: "vert",
		hex: "#3ecf8e"
	},
	{
		id: "turquoise",
		hex: "#2fbfa0"
	},
	{
		id: "bleu",
		hex: "#3b93f0"
	},
	{
		id: "violet",
		hex: "#8b5cf6"
	},
	{
		id: "rose",
		hex: "#e152b0"
	},
	{
		id: "gris",
		hex: "#a3a3a3"
	},
	{
		id: "creme",
		hex: "#f1efe9"
	}
].map((c) => [c.id, c]));
const pair = (w, h) => [{
	w,
	h,
	open: 1
}, {
	w,
	h,
	open: 1
}];
function base(over = {}) {
	return {
		sil: circle(1),
		offX: 0,
		offY: 0,
		gaze: { ...REST_GAZE },
		split: EYE_SPLIT,
		eyes: pair(EYE_W, EYE_H),
		eyeAlpha: 1,
		bodyAlpha: 1,
		dots: [],
		arcs: [],
		notif: null,
		dotsBehind: false,
		...over
	};
}
const BAR_UPRIGHT_CY = -.1875;
const BAR_UPRIGHT = profileFromPolygon(hullOfCircles(0, -.505, .132, 0, .13, .075), 0, BAR_UPRIGHT_CY);
const BAR_ITALIC = profileFromPolygon(hullOfCircles(0, -.2535, .1345, 0, .2535, .1345), 0, 0);
const barUpright = (pose = {}) => ({
	radii: [...BAR_UPRIGHT],
	rot: 0,
	cx: 0,
	cy: BAR_UPRIGHT_CY,
	sx: 1,
	sy: 1,
	...pose
});
const barItalic = (pose = {}) => ({
	radii: [...BAR_ITALIC],
	rot: 0,
	cx: 0,
	cy: 0,
	sx: 1,
	sy: 1,
	...pose
});
const TEAR = polyPath(hullOfCircles(0, 0, .118, 0, .172, .012));
const TRI_ORBIT = .213;
function spinningTriangle(rot) {
	return silhouette("triangle", {
		rot,
		cx: -.213 * Math.sin(rot),
		cy: TRI_ORBIT * Math.cos(rot)
	});
}
function dotPulse(t, index) {
	const p = ((t - index * .5) / 1.5 % 1 + 1) % 1;
	const k = p < .5 ? .5 - .5 * Math.cos(p * TAU) : 0;
	return clamp(k * 2);
}
const STATES = [
	{
		id: "idle",
		duration: 2.4,
		morph: .45,
		blinkIn: false,
		baseFace: true,
		baseBody: true,
		pose: () => base()
	},
	{
		id: "thinking",
		duration: 2.6,
		morph: .4,
		baseFace: false,
		baseBody: false,
		blinkIn: true,
		pose: (t) => {
			const mid = dotPulse(t, 1);
			const emerge = .3 + .7 * easings.easeOutCubic(clamp(t / .3));
			return base({
				sil: circle(DOT_R * (1 + .25 * mid), { cx: DOT_X[1] }),
				eyeAlpha: 0,
				dots: [0, 2].map((i) => {
					const k = dotPulse(t, i);
					return {
						x: DOT_X[i] * emerge,
						y: 0,
						r: DOT_R * (1 + .25 * k),
						opacity: .55 + .45 * k
					};
				})
			});
		}
	},
	{
		id: "wink",
		duration: 1.6,
		morph: .3,
		blinkIn: true,
		baseFace: false,
		baseBody: true,
		pose: () => base({
			gaze: {
				yaw: -5.37,
				pitch: 4.55,
				roll: 6.7
			},
			split: 16.25,
			eyes: [{
				w: .236,
				h: .464,
				open: 1
			}, {
				w: .447,
				h: .089,
				open: 1
			}]
		})
	},
	{
		id: "wide",
		duration: 1.8,
		morph: .55,
		blinkIn: true,
		baseFace: false,
		baseBody: true,
		pose: () => base({
			gaze: {
				yaw: 6.92,
				pitch: -21.96,
				roll: 11.6
			},
			split: 18.43,
			eyes: pair(.356, .875)
		})
	},
	{
		id: "alert",
		duration: 2.4,
		minDuration: 2,
		morph: .45,
		baseFace: false,
		baseBody: false,
		blinkIn: false,
		pose: (t) => {
			const p = clamp(t / 1.5);
			const travel = easings.easeInOutCubic(p) * .82 - .087;
			const back = t > 1.6 ? clamp((t - 1.6) / .4) : 0;
			const x = travel * (1 - back) + .1 * back;
			const buzz = Math.sin(t * 2.5 * TAU) * .005;
			const tilt = 17.7 * Math.PI / 180;
			return base({
				sil: barItalic({
					rot: tilt,
					cx: x,
					cy: -.325 - buzz
				}),
				eyeAlpha: 0,
				dots: [{
					x: x - Math.sin(tilt) * .58,
					y: -.325 + Math.cos(tilt) * .58 + buzz * 2.8,
					r: .118,
					d: TEAR,
					rot: tilt * 180 / Math.PI,
					opacity: 1
				}]
			});
		}
	},
	{
		id: "notify",
		duration: 2.2,
		morph: .5,
		blinkIn: true,
		baseFace: false,
		baseBody: true,
		pose: (t) => {
			const p = clamp(t / .45);
			const pop = 1 + .1399999999999999 * Math.sin(p * Math.PI) * (1 - p * .35);
			const r = NOTIF_R * (p < 1 ? pop : 1);
			const a = -42 * Math.PI / 180;
			return base({
				gaze: {
					yaw: -21.94,
					pitch: -5.82,
					roll: -12.2
				},
				split: 18.89,
				eyes: pair(.505, .498),
				notif: {
					x: Math.cos(a) * NOTIF_DIST,
					y: Math.sin(a) * NOTIF_DIST,
					r,
					notch: r + NOTIF_MARGIN
				}
			});
		}
	},
	{
		id: "exclaim",
		duration: 2,
		morph: .45,
		baseFace: false,
		baseBody: false,
		blinkIn: false,
		pose: () => base({
			sil: barUpright(),
			eyeAlpha: 0,
			dots: [{
				x: -.012,
				y: .526,
				r: .113,
				opacity: 1
			}]
		})
	},
	{
		id: "sleep",
		duration: 2.4,
		morph: .5,
		baseFace: false,
		baseBody: false,
		blinkIn: false,
		pose: (t) => base({
			sil: circle(.1585, { cy: .11 + Math.sin(t * (TAU / .6)) * .19 }),
			eyeAlpha: 0
		})
	},
	{
		id: "egg",
		duration: 1.8,
		morph: .4,
		baseFace: false,
		baseBody: false,
		blinkIn: true,
		pose: () => base({
			sil: silhouette("egg"),
			gaze: {
				yaw: 19.97,
				pitch: 26.01,
				roll: -17.1
			},
			split: 11.07,
			eyes: pair(.164, .385)
		})
	},
	{
		id: "hexagon",
		duration: 1.6,
		morph: .4,
		baseFace: false,
		baseBody: false,
		blinkIn: true,
		pose: () => base({
			sil: silhouette("hexagon"),
			gaze: {
				yaw: 23.11,
				pitch: 24.42,
				roll: -13.3
			},
			split: 13.37,
			eyes: pair(.177, .411)
		})
	},
	{
		id: "play",
		duration: 2,
		morph: .5,
		baseFace: false,
		baseBody: false,
		blinkIn: true,
		pose: (t) => {
			const fade = clamp(t / .35) * clamp((2.2 - t) / .5);
			return base({
				sil: spinningTriangle(0),
				gaze: {
					yaw: 12,
					pitch: -8,
					roll: -6
				},
				split: 15,
				eyes: pair(.18, .34),
				arcs: SWOOSH.map((s, i) => ({
					id: `sw${i}`,
					seed: {
						...s,
						cx: .45 - t * .42
					},
					t,
					opacity: fade
				}))
			});
		}
	},
	{
		id: "orbit",
		duration: 3.4,
		minDuration: 2.5,
		morph: .6,
		baseFace: false,
		baseBody: false,
		blinkIn: false,
		pose: (t) => {
			const ramp = easings.easeInOutCubic(clamp(t / .35));
			const rot = -TAU * 1.25 * t * ramp;
			const back = easings.easeInOutCubic(clamp((t - 1.6) / .9));
			const tri = spinningTriangle(rot);
			const ball = circle(1, { rot });
			const sil = {
				radii: tri.radii.map((r, i) => r + (ball.radii[i] - r) * back),
				rot,
				cx: tri.cx * (1 - back),
				cy: tri.cy * (1 - back),
				sx: 1,
				sy: 1
			};
			const fade = clamp(t / .8) * clamp((3.6 - t) / .9);
			return base({
				sil,
				gaze: {
					yaw: REST_GAZE.yaw + Math.sin(t * 6.5) * 65 * (1 - back),
					pitch: -4 + back * 32,
					roll: -13
				},
				eyes: pair(.18, .34 + back * .07),
				arcs: RINGS.map((s, i) => ({
					id: `rg${i}`,
					seed: s,
					t,
					opacity: fade * clamp((t - i * .13) / .3)
				}))
			});
		}
	},
	{
		id: "swirl",
		duration: 1.3,
		minDuration: 1.3,
		morph: .3,
		baseFace: true,
		baseBody: true,
		blinkIn: true,
		pose: (t) => base({ arcs: RINGS.slice(0, 3).map((s, i) => ({
			id: `sw${i}`,
			seed: s,
			t,
			opacity: clamp((t - i * .06) / .14) * clamp((1.22 - t) / .34)
		})) })
	},
	{
		id: "burst",
		duration: 2.6,
		minDuration: 2.4,
		morph: .4,
		baseFace: false,
		baseBody: false,
		blinkIn: false,
		pose: (t) => {
			const collapse = 1 - .834 * easings.easeOutQuint(clamp(t / .7));
			const regrow = easings.easeOutQuint(clamp((t - 1.7) / .7));
			return base({
				sil: circle(collapse + (1 - collapse) * regrow),
				eyeAlpha: clamp((t - 1.85) / .4),
				dots: particles(t, 1),
				dotsBehind: true
			});
		}
	},
	{
		id: "comet",
		duration: 2.4,
		minDuration: 2.4,
		morph: .45,
		baseFace: false,
		baseBody: false,
		blinkIn: false,
		pose: (t) => {
			const collapse = 1 - .871 * easings.easeOutQuint(clamp(t / .55));
			const regrow = easings.easeOutQuint(clamp((t - 1.85) / .6));
			const fade = clamp((t - .15) / .25) * clamp((1.95 - t) / .3);
			return base({
				sil: circle(collapse + (1 - collapse) * regrow, { cy: Math.sin(clamp(t / 1.7) * Math.PI) * .035 }),
				eyeAlpha: clamp((t - 2) / .35),
				arcs: COMET_RIBBONS.map((s, i) => ({
					id: `cm${i}`,
					seed: s,
					t,
					opacity: fade
				}))
			});
		}
	}
];
const STATE_BY_ID = new Map(STATES.map((s) => [s.id, s]));
const R = 100;
const DERIVE_YAW = 7.1;
const DERIVE_PITCH = 5.5;
function empreintes(visage, sil, radii) {
	const out = [];
	const poses = eyePoses(visage.gaze, R, visage.split);
	for (let i = 0; i < 2; i++) {
		const e = poses[i];
		if (e.depth <= .02) continue;
		const cfg = visage.eyes[i];
		const phi = (cfg.tilt ?? 0) * Math.PI / 180;
		const cp = Math.cos(phi);
		const sp = Math.sin(phi);
		const ax = e.a * cp + e.c * sp;
		const ay = e.b * cp + e.d * sp;
		const cx = -e.a * sp + e.c * cp;
		const cy = -e.b * sp + e.d * cp;
		const hw = Math.max(cfg.w * R, .01) / 2;
		const hh = Math.max(cfg.h * R, .01) / 2;
		const r = Math.min(hw, hh);
		const long = hh > hw;
		const demi = long ? hh - r : hw - r;
		const fit = radiusAtAngle(radii, Math.atan2(e.y, e.x) - sil.rot);
		out.push({
			x: e.x * fit,
			y: e.y * fit,
			ax: (long ? cx : ax) * demi,
			ay: (long ? cy : ay) * demi,
			r,
			m: [
				ax,
				ay,
				cx,
				cy
			]
		});
	}
	return out;
}
function approche(pts, x0, y0, x1, y1) {
	const sx = x1 - x0;
	const sy = y1 - y0;
	const len2 = sx * sx + sy * sy;
	let best = 1e400;
	let vx = 0;
	let vy = 0;
	for (let i = 0; i < pts.length; i++) {
		const p = pts[i];
		let t = len2 > 0 ? ((p.x - x0) * sx + (p.y - y0) * sy) / len2 : 0;
		t = t < 0 ? 0 : t > 1 ? 1 : t;
		const ex = x0 + t * sx - p.x;
		const ey = y0 + t * sy - p.y;
		const d2 = ex * ex + ey * ey;
		if (d2 < best) {
			best = d2;
			vx = ex;
			vy = ey;
		}
	}
	const d = Math.sqrt(best);
	return {
		d,
		ux: d > 1e-9 ? vx / d : 0,
		uy: d > 1e-9 ? vy / d : 0
	};
}
const FLOTTEMENT = Math.hypot(.006, .007) * R;
function pire(pts, emps, tx, ty) {
	let marge = 1e400;
	let ux = 0;
	let uy = 0;
	for (const e of emps) {
		const x = e.x + tx;
		const y = e.y + ty;
		const a = approche(pts, x - e.ax, y - e.ay, x + e.ax, y + e.ay);
		const [m0, m1, m2, m3] = e.m;
		const rayon = e.r * Math.hypot(m0 * a.ux + m1 * a.uy, m2 * a.ux + m3 * a.uy) + FLOTTEMENT;
		if (a.d - rayon < marge) {
			marge = a.d - rayon;
			ux = a.ux;
			uy = a.uy;
		}
	}
	return {
		marge,
		ux,
		uy
	};
}
const DIRECTIONS = 12;
const DICHOTOMIE = 8;
function resous(epreuves) {
	if (!epreuves.length) return {
		x: 0,
		y: 0
	};
	const marge = (tx, ty) => {
		let m = 1e400;
		for (const ep of epreuves) m = Math.min(m, pire(ep.contour, ep.empreintes, tx, ty).marge);
		return m;
	};
	let requis = 1e400;
	for (const ep of epreuves) requis = Math.min(requis, pire(ep.calContour, ep.reference, 0, 0).marge);
	let mx = 0;
	let my = 0;
	const emps = epreuves[0].empreintes;
	for (const e of emps) {
		mx -= e.x / emps.length;
		my -= e.y / emps.length;
	}
	const course = Math.max(.35 * R, Math.hypot(mx, my) * 1.25);
	requis = Math.min(requis, marge(mx, my));
	const depart = marge(0, 0);
	if (depart >= requis && depart >= 0) return {
		x: 0,
		y: 0
	};
	const cible = Math.max(requis, 0);
	let meilleurX = 0;
	let meilleurY = 0;
	let meilleureNorme = 1e400;
	let secoursX = 0;
	let secoursY = 0;
	let secours = depart;
	for (let d = 0; d < DIRECTIONS; d++) {
		const a = d / DIRECTIONS * Math.PI * 2;
		const ux = Math.cos(a);
		const uy = Math.sin(a);
		if (marge(ux * course, uy * course) < cible) {
			for (const k of [
				.3,
				.6,
				1
			]) {
				const m = marge(ux * course * k, uy * course * k);
				if (m > secours) {
					secours = m;
					secoursX = ux * course * k;
					secoursY = uy * course * k;
				}
			}
			continue;
		}
		let bas = 0;
		let haut = course;
		for (let i = 0; i < DICHOTOMIE; i++) {
			const mid = (bas + haut) / 2;
			if (marge(ux * mid, uy * mid) >= cible) haut = mid;
			else bas = mid;
		}
		if (haut < meilleureNorme) {
			meilleureNorme = haut;
			meilleurX = ux * haut;
			meilleurY = uy * haut;
		}
	}
	const x = meilleureNorme === 1e400 ? secoursX : meilleurX;
	const y = meilleureNorme === 1e400 ? secoursY : meilleurY;
	return {
		x: +(x / R).toFixed(6),
		y: +(y / R).toFixed(6)
	};
}
function visageDe(def, pose, expr) {
	if (def.baseFace && expr) return {
		gaze: expr.gaze,
		split: expr.split,
		eyes: expr.eyes
	};
	return {
		gaze: pose.gaze,
		split: pose.split,
		eyes: pose.eyes
	};
}
function dates(def) {
	const signature = (p) => JSON.stringify([
		p.gaze,
		p.split,
		p.eyes,
		p.sil.rot,
		p.sil.cx,
		p.sil.cy,
		p.sil.sx,
		p.sil.sy
	]);
	if (signature(def.pose(0)) === signature(def.pose(def.duration))) return [0];
	return Array.from({ length: 3 }, (_, i) => i / 2 * def.duration);
}
function decalagePour(def, radii, expr) {
	const epreuves = [];
	for (const t of dates(def)) {
		const pose = def.pose(t);
		const contour = toPoints({
			...pose.sil,
			radii
		}, R);
		const calContour = toPoints(pose.sil, R);
		const v = visageDe(def, pose, expr);
		const coins = [];
		for (const dy of [-7.1, DERIVE_YAW]) for (const dp of [-5.5, DERIVE_PITCH]) coins.push({
			...v,
			gaze: {
				yaw: v.gaze.yaw + dy,
				pitch: v.gaze.pitch + dp,
				roll: v.gaze.roll
			}
		});
		for (const c of coins) epreuves.push({
			empreintes: empreintes(c, pose.sil, radii),
			reference: empreintes(c, pose.sil, pose.sil.radii),
			contour,
			calContour
		});
	}
	return resous(epreuves);
}
const NUL = {
	x: 0,
	y: 0
};
const clef = (state, expr) => `${state}|${expr ?? ""}`;
function batir() {
	return new Map(SHAPES.map((forme) => {
		const par = new Map();
		for (const def of STATES) {
			if (!def.baseBody) continue;
			const expressions = def.baseFace ? [null, ...EXPRESSIONS] : [null];
			for (const expr of expressions) {
				let offset;
				par.set(clef(def.id, expr?.id ?? null), () => offset ??= decalagePour(def, forme.radii, expr));
			}
		}
		return [forme.radii, par];
	}));
}
const DECALAGES = batir();
function decalageDesYeux(radii, state, expr) {
	if (!radii) return NUL;
	const par = DECALAGES.get(radii);
	if (!par) return NUL;
	return (par.get(clef(state, expr)) ?? par.get(clef(state, null)))?.() ?? NUL;
}
const FORCED_BLINK = .2;
const NO_LOOK = {
	yaw: 0,
	pitch: 0,
	mix: 0,
	spin: 0,
	wander: 1
};
const lerpLook = (a, b, t) => ({
	yaw: lerp(a.yaw, b.yaw, t),
	pitch: lerp(a.pitch, b.pitch, t),
	mix: lerp(a.mix, b.mix, t),
	spin: lerp(a.spin, b.spin, t),
	wander: lerp(a.wander, b.wander, t),
	...a.blink === void 0 && b.blink === void 0 ? {} : { blink: lerp(a.blink ?? 1, b.blink ?? 1, t) }
});
const lerpEye = (a, b, t) => ({
	w: lerp(a.w, b.w, t),
	h: lerp(a.h, b.h, t),
	open: lerp(a.open, b.open, t),
	tilt: lerp(a.tilt ?? 0, b.tilt ?? 0, t)
});
function blendPose(a, b, t) {
	const out = 1 - t;
	return {
		sil: blend(a.sil, b.sil, t),
		offX: lerp(a.offX, b.offX, t),
		offY: lerp(a.offY, b.offY, t),
		gaze: {
			yaw: lerp(a.gaze.yaw, b.gaze.yaw, t),
			pitch: lerp(a.gaze.pitch, b.gaze.pitch, t),
			roll: lerp(a.gaze.roll, b.gaze.roll, t)
		},
		split: lerp(a.split, b.split, t),
		eyes: [lerpEye(a.eyes[0], b.eyes[0], t), lerpEye(a.eyes[1], b.eyes[1], t)],
		eyeAlpha: lerp(a.eyeAlpha, b.eyeAlpha, t),
		bodyAlpha: lerp(a.bodyAlpha, b.bodyAlpha, t),
		dots: [...a.dots.map((d) => ({
			...d,
			opacity: d.opacity * out
		})), ...b.dots.map((d) => ({
			...d,
			opacity: d.opacity * t
		}))],
		arcs: [...a.arcs.map((r) => ({
			...r,
			id: `a${r.id}`,
			opacity: r.opacity * out
		})), ...b.arcs.map((r) => ({
			...r,
			id: `b${r.id}`,
			opacity: r.opacity * t
		}))],
		notif: t < .5 ? a.notif : b.notif,
		dotsBehind: t < .5 ? a.dotsBehind : b.dotsBehind
	};
}
var BotEngine = class BotEngine {
	scale;
	cur;
	prev = null;
	departFige = null;
	decalageFige = null;
	tCur = 0;
	tPrev = 0;
	posePhase = 0;
	previousPosePhase = 0;
	blinkAt = -10;
	pts = [];
	shape = null;
	shapePrev = null;
	shapeAt = -10;
	expr = null;
	exprPrev = null;
	exprAt = -10;
	exprDepart = null;
	look = NO_LOOK;
	lookPrev = NO_LOOK;
	lookAt = -10;
	lookMorph = .24;
	static SHAPE_MORPH = .45;
	static LOOK_MORPH = .24;
	constructor(scale = 100, initial = "idle", shape = null, expression = null) {
		this.scale = scale;
		this.cur = initial;
		this.shape = shape;
		this.expr = expression;
	}
	setExpression(expression, now = 0) {
		if (expression === this.expr) return;
		const k = (now - this.exprAt) / BotEngine.SHAPE_MORPH;
		if (this.expr && this.exprPrev && k >= 0 && k < 1) {
			const t = easings.easeOutQuint(clamp(k));
			const depart = this.exprDepart ?? [{
				id: this.exprPrev.id,
				poids: 1
			}];
			this.exprDepart = [...depart.map(({ id, poids }) => ({
				id,
				poids: poids * (1 - t)
			})).filter(({ poids }) => poids > 1e-9), {
				id: this.expr.id,
				poids: t
			}];
			this.exprPrev = blendExpression(this.exprPrev, this.expr, t);
		} else {
			this.exprDepart = null;
			this.exprPrev = this.expr;
		}
		this.expr = expression;
		this.exprAt = now;
	}
	exprAtTime(now) {
		const to = this.expr;
		const from = this.exprPrev;
		if (!to || !from) return to;
		const k = (now - this.exprAt) / BotEngine.SHAPE_MORPH;
		if (k >= 1) return to;
		return blendExpression(from, to, easings.easeOutQuint(clamp(k)));
	}
	setShape(radii, now = 0) {
		if (radii === this.shape) return;
		this.shapePrev = this.shape;
		this.shape = radii;
		this.shapeAt = now;
	}
	shapeAtTime(now) {
		const to = this.shape;
		const from = this.shapePrev;
		if (!to || !from) return to;
		const k = (now - this.shapeAt) / BotEngine.SHAPE_MORPH;
		if (k >= 1) return to;
		const t = easings.easeOutQuint(clamp(k));
		return to.map((r, i) => lerp(from[i] ?? r, r, t));
	}
	setLook(look, now, morph = BotEngine.LOOK_MORPH) {
		if (look && !Number.isFinite(look.yaw + look.pitch + look.mix + look.spin + look.wander + (look.blink ?? 1))) return;
		this.lookPrev = this.lookAtTime(now);
		this.look = look ?? NO_LOOK;
		this.lookAt = now;
		this.lookMorph = morph;
	}
	lookAtTime(now) {
		const k = (now - this.lookAt) / this.lookMorph;
		if (k >= 1) return this.look;
		return lerpLook(this.lookPrev, this.look, easings.easeOutQuint(clamp(k)));
	}
	posed(def, t, shape, expr) {
		let pose = def.pose(t);
		if (def.baseBody && shape) pose = {
			...pose,
			sil: {
				...pose.sil,
				radii: shape
			}
		};
		if (def.baseFace && expr) pose = {
			...pose,
			gaze: expr.gaze,
			split: expr.split,
			eyes: expr.eyes
		};
		return pose;
	}
	decalageAtTime(now, state) {
		const surAxe = (debut, duree, a, b) => {
			if (a === b) return b;
			const k = (now - debut) / duree;
			if (k >= 1) return b;
			const t = easings.easeOutQuint(clamp(k));
			return {
				x: lerp(a.x, b.x, t),
				y: lerp(a.y, b.y, t)
			};
		};
		const depart = (radii) => {
			if (!this.exprDepart) return decalageDesYeux(radii, state, this.exprPrev?.id ?? null);
			let x = 0;
			let y = 0;
			for (const { id, poids } of this.exprDepart) {
				const d = decalageDesYeux(radii, state, id);
				x += d.x * poids;
				y += d.y * poids;
			}
			return {
				x,
				y
			};
		};
		const parForme = (radii) => {
			const arrivee = decalageDesYeux(radii, state, this.expr?.id ?? null);
			if (now - this.exprAt >= BotEngine.SHAPE_MORPH) return arrivee;
			return surAxe(this.exprAt, BotEngine.SHAPE_MORPH, depart(radii), arrivee);
		};
		return surAxe(this.shapeAt, BotEngine.SHAPE_MORPH, parForme(this.shapePrev), parForme(this.shape));
	}
	get state() {
		return this.cur;
	}
	quiet(now) {
		const morph = STATE_BY_ID.get(this.cur).morph;
		if (now - this.tCur < morph) return false;
		if (now - this.shapeAt < BotEngine.SHAPE_MORPH || now - this.exprAt < BotEngine.SHAPE_MORPH) return false;
		if (now - this.blinkAt < FORCED_BLINK) return false;
		return this.lookAtTime(now).blink === 0 || liveliness(now).lid >= 1;
	}
	reset(id, now) {
		this.cur = id;
		this.prev = null;
		this.departFige = null;
		this.decalageFige = null;
		this.tCur = now;
		this.tPrev = now;
		this.posePhase = 0;
		this.previousPosePhase = 0;
		this.blinkAt = -10;
	}
	origine(now, shape, expr) {
		if (this.departFige) return this.departFige;
		if (!this.prev) return null;
		const prevDef = STATE_BY_ID.get(this.prev);
		return this.posed(prevDef, Math.max(0, now - this.tPrev + this.previousPosePhase), shape, expr);
	}
	poseComposee(now) {
		const def = STATE_BY_ID.get(this.cur);
		const shape = this.shapeAtTime(now);
		const expr = this.exprAtTime(now);
		const pose = this.posed(def, Math.max(0, now - this.tCur + this.posePhase), shape, expr);
		const since = now - this.tCur;
		if (since >= def.morph) return pose;
		const origine = this.origine(now, shape, expr);
		if (!origine) return pose;
		return blendPose(origine, pose, easings.easeOutQuint(clamp(since / def.morph)));
	}
	decalageCompose(now) {
		const def = STATE_BY_ID.get(this.cur);
		const decalage = this.decalageAtTime(now, this.cur);
		const since = now - this.tCur;
		if (since >= def.morph || !this.prev) return decalage;
		const avant = this.decalageFige ?? this.decalageAtTime(now, this.prev);
		const ratio = easings.easeOutQuint(clamp(since / def.morph));
		return {
			x: lerp(avant.x, decalage.x, ratio),
			y: lerp(avant.y, decalage.y, ratio)
		};
	}
	setState(id, now, posePhase = 0) {
		if (id === this.cur) return;
		const morph = STATE_BY_ID.get(this.cur).morph;
		const enPleinFondu = this.prev !== null && now - this.tCur < morph;
		this.departFige = enPleinFondu ? this.poseComposee(now) : null;
		this.decalageFige = enPleinFondu ? this.decalageCompose(now) : null;
		this.prev = this.cur;
		this.tPrev = this.tCur;
		this.previousPosePhase = this.posePhase;
		this.posePhase = posePhase;
		this.cur = id;
		this.tCur = now;
		if (STATE_BY_ID.get(id)?.blinkIn) this.blinkAt = now;
	}
	sample(now) {
		const R = this.scale;
		const def = STATE_BY_ID.get(this.cur);
		const shape = this.shapeAtTime(now);
		const expr = this.exprAtTime(now);
		let pose = this.posed(def, Math.max(0, now - this.tCur + this.posePhase), shape, expr);
		const decalage = this.decalageCompose(now);
		const since = now - this.tCur;
		const origine = since < def.morph ? this.origine(now, shape, expr) : null;
		if (origine) {
			const ratio = easings.easeOutQuint(clamp(since / def.morph));
			pose = blendPose(origine, pose, ratio);
		}
		const alive = pose.eyeAlpha > .01;
		const look = this.lookAtTime(now);
		const life = liveliness(now, {
			wander: alive ? look.wander : 0,
			blink: alive
		});
		const gaze = {
			yaw: lerp(pose.gaze.yaw, look.yaw, look.mix) + life.dYaw - look.spin,
			pitch: lerp(pose.gaze.pitch, look.pitch, look.mix) + life.dPitch,
			roll: pose.gaze.roll + life.dRoll
		};
		const forced = clamp((now - this.blinkAt) / FORCED_BLINK);
		const forcedLid = forced < 1 ? Math.abs(forced * 2 - 1) : 1;
		const ferme = Math.min(life.lid, forcedLid);
		const lid = look.blink === void 0 || look.blink === 1 ? ferme : 1 - (1 - ferme) * clamp(look.blink);
		const offX = pose.offX + life.driftX;
		const offY = pose.offY + life.driftY;
		const sil = {
			...pose.sil,
			cx: pose.sil.cx + offX,
			cy: pose.sil.cy + offY,
			sy: pose.sil.sy * life.breath
		};
		const silhouette = {
			...sil,
			radii: sil.radii.slice()
		};
		let contour;
		const tracer = () => contour ??= closedPath(toPoints(silhouette, R, this.pts));
		const bodyRadius = (x, y) => radiusAtAngle(pose.sil.radii, Math.atan2(y, x) - pose.sil.rot);
		const eyes = [];
		if (pose.eyeAlpha > .01) {
			const poses = eyePoses(gaze, R, pose.split);
			for (let i = 0; i < 2; i++) {
				const e = poses[i];
				if (e.depth <= .02) continue;
				const cfg = pose.eyes[i];
				const fit = bodyRadius(e.x, e.y);
				const phi = (cfg.tilt ?? 0) * Math.PI / 180;
				const cp = Math.cos(phi);
				const sp = Math.sin(phi);
				const ax = e.a * cp + e.c * sp;
				const ay = e.b * cp + e.d * sp;
				const cx2 = -e.a * sp + e.c * cp;
				const cy2 = -e.b * sp + e.d * cp;
				const k = blinkScale(Math.min(lid, cfg.open));
				eyes.push({
					d: capsulePath(cfg.w * R, cfg.h * R),
					w: cfg.w * R,
					h: cfg.h * R,
					matrix: `matrix(${r2(ax)},${r2(ay * k)},${r2(cx2)},${r2(cy2 * k)},${r2(e.x * fit + (offX + decalage.x) * R)},${r2(e.y * fit + (offY + decalage.y) * R)})`,
					open: k,
					rest: blinkScale(cfg.open),
					alpha: pose.eyeAlpha * clamp(e.depth / .12)
				});
			}
		}
		const dots = pose.dots.filter((p) => p.opacity > .01 && p.r > 5e-4).map((p) => ({
			...p,
			x: (p.x + offX) * R,
			y: (p.y + offY) * R,
			r: p.r * R
		}));
		const nFit = pose.notif ? bodyRadius(pose.notif.x, pose.notif.y) : 1;
		const nx = pose.notif ? (pose.notif.x * nFit + offX) * R : 0;
		const ny = pose.notif ? (pose.notif.y * nFit + offY) * R : 0;
		const notif = pose.notif ? {
			x: nx,
			y: ny,
			r: pose.notif.r * R
		} : null;
		const notch = pose.notif ? {
			x: nx,
			y: ny,
			r: pose.notif.notch * R
		} : null;
		return {
			get bodyPath() {
				return tracer();
			},
			bodyAlpha: pose.bodyAlpha,
			eyes,
			dots,
			dotsBehind: pose.dotsBehind,
			arcs: pose.arcs.filter((a) => a.opacity > .01).map((a) => arcRender(a.seed, a.t, R, a.id, a.opacity)),
			notif,
			notch
		};
	}
};
export { BotEngine, EXPRESSION_BY_ID, SHAPE_BY_ID, STATE_BY_ID };
