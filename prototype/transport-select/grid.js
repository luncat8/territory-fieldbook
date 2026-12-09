// Owns: torus geometry — size modes, wrapped neighbour tables, edge conductance, the loss map and shortest-image distance.
// Edit for: map sizes, terrain packs and the conductance law shared by every engine.
'use strict';

const GRID_DT = 1 / 60;
const GRID_SIZES = { map: [32, 32], strip: [3, 32] };
const GRID_TERRAIN = { MEADOW: 0, FOREST: 1, HILLS: 2 };
const TERRAIN_SPEED = [0.5, 0.2, 0.1];
const TERRAIN_NAME = ['meadow', 'forest', 'hills'];

// Order is left, right, up, down: an engine pass can walk one row of the neighbour table.
const GRID_STEP_X = [-1, 1, 0, 0];
const GRID_STEP_Y = [0, 0, -1, 1];

const grid = {
	mode: 'map',
	w: GRID_SIZES.map[0],
	h: GRID_SIZES.map[1],
	n: GRID_SIZES.map[0] * GRID_SIZES.map[1],
	terrain: null,
	loss: null,
	lossRaw: null,
	lossMax: 1,
	speed: null,
	cond: null,
	neighbor: null,
	gen: 0
};

const wrapX = x => ((x % grid.w) + grid.w) % grid.w;
const wrapY = y => ((y % grid.h) + grid.h) % grid.h;
const gridCell = (x, y) => wrapY(y) * grid.w + wrapX(x);

// Shortest image: a torus distance never travels the long way round, so a 20-cell offset on a
// 32-wide map is really 12 and the fixture's far side is the short one. The half-open interval is
// [−w/2, w/2), so the exact half-map offset resolves to −w/2 — a direction, not a coin flip.
const shortDx = d => {
	const w = grid.w;
	const m = ((d % w) + w) % w;
	return m > w / 2 ? m - w : m;
};
const shortDy = d => {
	const h = grid.h;
	const m = ((d % h) + h) % h;
	return m > h / 2 ? m - h : m;
};

function gridDistance(a, b) {
	return Math.hypot(shortDx((b % grid.w) - (a % grid.w)), shortDy(Math.floor(b / grid.w) - Math.floor(a / grid.w)));
}

function gridEdge(a, b) {
	if (a <= 0 || b <= 0) return 0;
	return 2 * a * b / (a + b);
}

// Pure build for any size and terrain pack: tests and probes measure a pack without a page.
function gridBuild(w, h, terrain) {
	const n = w * h;
	const speed = new Float32Array(n);
	const cond = new Float32Array(n * 4);
	const neighbor = new Int16Array(n * 4);
	for (let i = 0; i < n; i++) speed[i] = TERRAIN_SPEED[terrain[i]];
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const i = y * w + x;
			for (let k = 0; k < 4; k++) {
				const j = (((y + GRID_STEP_Y[k]) % h + h) % h) * w + ((x + GRID_STEP_X[k]) % w + w) % w;
				neighbor[i * 4 + k] = j;
				cond[i * 4 + k] = gridEdge(speed[i], speed[j]);
			}
		}
	}
	return { w, h, n, speed, cond, neighbor };
}

// Seeded, seamless value noise on the torus. Kept as it was (three smooth octaves from period 4,
// 0..1 after the normalization): every measurement this lab has made of its price fields and its
// routes was made on this shape, and a reshaped map would make those numbers a different map's.
function gridLossNoise(w, h, seed = 7) {
	const values = new Float64Array(w * h);
	const hash = (x, y, octave) => {
		let v = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed + octave * 1013, 2147483647)) | 0;
		v = Math.imul(v ^ (v >>> 13), 1274126177);
		return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
	};
	let min = Infinity, max = -Infinity;
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
		let value = 0;
		for (let o = 0; o < 3; o++) {
			const period = 4 << o, fx = (x + 0.5) * period / w, fy = (y + 0.5) * period / h;
			const ix = Math.floor(fx), iy = Math.floor(fy);
			let tx = fx - ix, ty = fy - iy;
			tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
			const a = hash(ix % period, iy % period, o), b = hash((ix + 1) % period, iy % period, o);
			const c = hash(ix % period, (iy + 1) % period, o), d = hash((ix + 1) % period, (iy + 1) % period, o);
			value += (a + (b - a) * tx + (c + (d - c) * tx - a - (b - a) * tx) * ty) / (1 << o);
		}
		values[y * w + x] = value;
		min = Math.min(min, value); max = Math.max(max, value);
	}
	for (let i = 0; i < values.length; i++) values[i] = Math.max(0, (values[i] - min) / (max - min || 1));
	return values;
}

// The 1.5 power puts more of the map near 1× and the contrast into narrow bad bands, so the map
// reads as mostly passable ground with a few expensive belts. Raise it for quieter ground, lower it
// for more of it.
const LOSS_SHAPE = 1.5;
const gridLossShape = t => Math.pow(t, LOSS_SHAPE);

// Loss per cell crossed is 1 − exp(−LOSS_RATE × multiplier). At 0.001 a 12-cell haul keeps 94 % of
// its load at 1×, 87 % at the default 10× and 76 % at 20×: the top of the slider still trades
// (T.10) while the map stays visible in every solver's field. 1 %/cell starved the pair even at 1×;
// 0.15 % left the top of the slider (60 % kept on a trip) as slow as the bottom used to look.
const LOSS_RATE = 0.001;
const LOSS_MAX = 20;          // the slider's ceiling
const LOSS_DEFAULT = 10;      // the map a fresh run starts on
const lossEdge = (a, b) => (grid.loss[a] + grid.loss[b]) * 0.5;

// Rescale the plane to 1×–max× from the raw shape, never from the scaled plane, so the setter is
// idempotent and the range slider only changes how bad the bad ground is, not where it is.
function gridLossSet(max = LOSS_MAX) {
	const ceiling = Math.min(LOSS_MAX, Math.max(2, Math.round(Number(max) || LOSS_MAX)));
	const raw = grid.lossRaw, loss = grid.loss;
	for (let i = 0; i < loss.length; i++) loss[i] = 1 + (ceiling - 1) * gridLossShape(raw[i]);
	grid.lossMax = ceiling;
	return ceiling;
}

// Rebuild for a size mode. Planes are owned by `fields` and reset separately, so a topology
// switch is this one call plus `fieldReset`.
function gridReset(mode = 'map', terrainKind = GRID_TERRAIN.MEADOW) {
	const size = GRID_SIZES[mode] || GRID_SIZES.map;
	grid.mode = GRID_SIZES[mode] ? mode : 'map';
	grid.w = size[0];
	grid.h = size[1];
	grid.n = grid.w * grid.h;
	grid.terrain = new Uint8Array(grid.n).fill(terrainKind);
	grid.lossRaw = gridLossNoise(grid.w, grid.h);
	grid.loss = new Float64Array(grid.n);
	gridLossSet(LOSS_DEFAULT);
	const built = gridBuild(grid.w, grid.h, grid.terrain);
	grid.speed = built.speed;
	grid.cond = built.cond;
	grid.neighbor = built.neighbor;
	grid.gen++;
	return grid;
}

function gridName(i) {
	return `${(i % grid.w).toString().padStart(2, '0')}, ${Math.floor(i / grid.w).toString().padStart(2, '0')}`;
}

if (typeof module !== 'undefined') {
	module.exports = {
		GRID_DT, GRID_SIZES, GRID_TERRAIN, TERRAIN_SPEED, TERRAIN_NAME, GRID_STEP_X, GRID_STEP_Y,
		grid, gridBuild, gridLossNoise, gridLossShape, gridLossSet, LOSS_RATE, LOSS_MAX, LOSS_DEFAULT, lossEdge,
		gridReset, gridCell, gridName, gridDistance, wrapX, wrapY, shortDx, shortDy, gridEdge
	};
}
