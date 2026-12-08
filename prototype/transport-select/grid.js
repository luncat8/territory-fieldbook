// Owns: torus geometry — size modes, wrapped neighbour tables, edge conductance, shortest-image distance.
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

// Rebuild for a size mode. Planes are owned by `fields` and reset separately, so a topology
// switch is this one call plus `fieldReset`.
function gridReset(mode = 'map', terrainKind = GRID_TERRAIN.MEADOW) {
	const size = GRID_SIZES[mode] || GRID_SIZES.map;
	grid.mode = GRID_SIZES[mode] ? mode : 'map';
	grid.w = size[0];
	grid.h = size[1];
	grid.n = grid.w * grid.h;
	grid.terrain = new Uint8Array(grid.n).fill(terrainKind);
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
		grid, gridBuild, gridReset, gridCell, gridName, gridDistance, wrapX, wrapY, shortDx, shortDy, gridEdge
	};
}
