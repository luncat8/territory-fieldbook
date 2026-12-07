// owns: wild food — shoreline/forest/meadow wild stock, low-res reach gradient, forager picking
// edit for: wild capacities, regrow/pick rates, coarse resolution and stride

const MAPE_FORAGE_SCALE = 2;
const MAPE_FORAGE_STRIDE = 4;
const MAPE_FORAGE_DIFFUSE = 1.2;
const MAPE_FORAGE_DECAY = 0.22;
const MAPE_FORAGE_RESPONSE = 2.4;
const MAPE_FORAGE_WATER_CAP = 0.7;
const MAPE_FORAGE_FOREST_CAP = 0.55;
const MAPE_FORAGE_MEADOW_CAP = 0.05;
const MAPE_FORAGE_REGROW = 0.045;
const MAPE_FORAGE_PICK = 0.16;
const MAPE_FORAGE_SIGNAL = 1.6;

const mapeForage = {
	cw: 0, ch: 0, cn: 0, gen: -1,
	field: null, nextField: null, source: null, neighbors: null,
	wildCap: null, wildFood: null, shore: null,
	picked: 0, gardenGrown: 0, gardenFed: 0, steps: 0
};

function mapeForagePrepare() {
	const n = world.n;
	if (mapeForage.wildFood && mapeForage.wildFood.length === n) return;
	mapeForage.cw = Math.ceil(world.size / MAPE_FORAGE_SCALE);
	mapeForage.ch = mapeForage.cw;
	mapeForage.cn = mapeForage.cw * mapeForage.ch;
	mapeForage.field = new Float64Array(mapeForage.cn);
	mapeForage.nextField = new Float64Array(mapeForage.cn);
	mapeForage.source = new Float64Array(mapeForage.cn);
	mapeForage.neighbors = new Int32Array(mapeForage.cn * 4);
	mapeForage.wildCap = new Float64Array(n);
	mapeForage.wildFood = new Float64Array(n);
	mapeForage.shore = new Uint8Array(n);
	mapeForageBuildCoarse();
}

// Terrain never changes mid-run; the coarse grid and shore marks are built once per prepare.
function mapeForageBuildCoarse() {
	const size = world.size, terrain = world.terrain, shore = mapeForage.shore;
	shore.fill(0);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const i = y * size + x;
			if (terrain[i] === TERRAIN.WATER) continue;
			if ((x > 0 && terrain[i - 1] === TERRAIN.WATER) || (x < size - 1 && terrain[i + 1] === TERRAIN.WATER) ||
				(y > 0 && terrain[i - size] === TERRAIN.WATER) || (y < size - 1 && terrain[i + size] === TERRAIN.WATER)) shore[i] = 1;
		}
	}
	const cw = mapeForage.cw, ch = mapeForage.ch, nb = mapeForage.neighbors;
	for (let ci = 0; ci < mapeForage.cn; ci++) {
		const cx = ci % cw, cy = (ci / cw) | 0;
		const base = ci * 4;
		nb[base] = cx > 0 ? ci - 1 : -1;
		nb[base + 1] = cx < cw - 1 ? ci + 1 : -1;
		nb[base + 2] = cy > 0 ? ci - cw : -1;
		nb[base + 3] = cy < ch - 1 ? ci + cw : -1;
	}
	mapeForage.gen = world.gen;
}

function mapeForageReset() {
	mapeForageBuildCoarse();
	mapeForage.field.fill(0);
	mapeForage.nextField.fill(0);
	mapeForage.picked = 0;
	mapeForage.gardenGrown = 0;
	mapeForage.gardenFed = 0;
	mapeForage.steps = 0;
	mapeForageRefreshCaps();
	mapeForage.wildFood.set(mapeForage.wildCap);
}

// Wild food follows the living map: disturbance clears ground, forest growth refills it.
function mapeForageRefreshCaps() {
	const n = world.n, terrain = world.terrain, cap = mapeForage.wildCap, shore = mapeForage.shore;
	const biomass = economy.biomass, disturbed = land.disturbed;
	for (let i = 0; i < n; i++) {
		const t = terrain[i];
		if (t === TERRAIN.WATER || t === TERRAIN.DESERT || t === TERRAIN.SWAMP) {
			cap[i] = 0;
			continue;
		}
		cap[i] = (MAPE_FORAGE_MEADOW_CAP + (shore[i] ? MAPE_FORAGE_WATER_CAP : 0) + MAPE_FORAGE_FOREST_CAP * biomass[i]) * (1 - disturbed[i]);
	}
}

function mapeForageStep(dt) {
	mapeForageRefreshCaps();
	const n = world.n, wild = mapeForage.wildFood, cap = mapeForage.wildCap;
	const regrow = 1 - Math.exp(-dt * MAPE_FORAGE_REGROW);
	for (let i = 0; i < n; i++) wild[i] += regrow * (cap[i] - wild[i]);
	if (++mapeForage.steps % MAPE_FORAGE_STRIDE === 0) mapeForageStepCoarse(dt * MAPE_FORAGE_STRIDE);
}

// One coarse response-diffusion step per stride keeps wild-food reach cheap (lab forage.js).
function mapeForageStepCoarse(dt) {
	const src = mapeForage.source, field = mapeForage.field, next = mapeForage.nextField;
	const nb = mapeForage.neighbors, cw = mapeForage.cw, wild = mapeForage.wildFood;
	const size = world.size, cn = mapeForage.cn;
	src.fill(0);
	const area = MAPE_FORAGE_SCALE * MAPE_FORAGE_SCALE;
	for (let i = 0; i < size * size; i++) {
		if (wild[i] <= 1e-9) continue;
		const ci = ((i / size | 0) / MAPE_FORAGE_SCALE | 0) * cw + ((i % size) / MAPE_FORAGE_SCALE | 0);
		src[ci] += wild[i] * MAPE_FORAGE_SIGNAL / area;
	}
	if (typeof mape !== 'undefined' && mape.factoryCount) {
		for (let f = 0; f < mape.factoryCount; f++) {
			if (mape.factoryState[f] !== MAPE_FACTORY_STATE.ACTIVE || mape.factoryKind[f] !== MAPE_FACTORY_KIND.GARDEN) continue;
			const pool = mape.factoryPool[f];
			if (pool <= 1e-9) continue;
			const ci = (mape.factoryY[f] / MAPE_FORAGE_SCALE | 0) * cw + (mape.factoryX[f] / MAPE_FORAGE_SCALE | 0);
			src[ci] += Math.min(pool, 4) * MAPE_FORAGE_SIGNAL * 2 / area;
		}
	}
	const keep = Math.exp(-MAPE_FORAGE_DECAY * dt);
	for (let ci = 0; ci < cn; ci++) {
		const here = field[ci], base = ci * 4;
		let lap = 0;
		for (let k = 0; k < 4; k++) {
			const to = nb[base + k];
			if (to >= 0) lap += field[to] - here;
		}
		const spread = here + dt * (MAPE_FORAGE_DIFFUSE / 4) * lap;
		const ambient = Math.max(0, spread * keep);
		const target = src[ci];
		next[ci] = target <= ambient ? ambient : Math.max(ambient, here + dt * MAPE_FORAGE_RESPONSE * (target - here));
	}
	mapeForage.field = next;
	mapeForage.nextField = field;
}

// Bilinear coarse sample plus local richness lands foragers on the exact shore or wood cell.
function mapeForageScore(i) {
	if (world.terrain[i] === TERRAIN.WATER) return 0;
	const cw = mapeForage.cw, ch = mapeForage.ch, f = mapeForage.field;
	const fx = (i % world.size + 0.5) / MAPE_FORAGE_SCALE - 0.5;
	const fy = ((i / world.size | 0) + 0.5) / MAPE_FORAGE_SCALE - 0.5;
	let x0 = Math.floor(fx), y0 = Math.floor(fy);
	x0 = x0 < 0 ? 0 : x0 >= cw ? cw - 1 : x0;
	y0 = y0 < 0 ? 0 : y0 >= ch ? ch - 1 : y0;
	const x1 = x0 < cw - 1 ? x0 + 1 : x0, y1 = y0 < ch - 1 ? y0 + 1 : y0;
	const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
	const top = f[y0 * cw + x0] * (1 - tx) + f[y0 * cw + x1] * tx;
	const bot = f[y1 * cw + x0] * (1 - tx) + f[y1 * cw + x1] * tx;
	return top * (1 - ty) + bot * ty + 0.35 * mapeForage.wildFood[i] * MAPE_FORAGE_SIGNAL;
}

// Picking takes live wild stock or free Monastery garden rations; the caller moves it into the worker bag and the mass ledger.
function mapeForagePick(i, want, dt) {
	if (want <= 0) return 0;
	if (typeof mape !== 'undefined' && mape.factoryCount) {
		const size = world.size, x = i % size, y = (i / size) | 0;
		for (let f = 0; f < mape.factoryCount; f++) {
			if (mape.factoryState[f] !== MAPE_FACTORY_STATE.ACTIVE || mape.factoryKind[f] !== MAPE_FACTORY_KIND.GARDEN) continue;
			const pool = mape.factoryPool[f];
			if (pool <= 1e-4) continue;
			if (Math.abs(mape.factoryX[f] - x) <= 1 && Math.abs(mape.factoryY[f] - y) <= 1) {
				const take = Math.min(want, pool, MAPE_FORAGE_PICK * dt * 4);
				mape.factoryPool[f] = pool - take;
				mapeForage.gardenFed += take;
				mape.massIn += take;
				return take;
			}
		}
	}
	const avail = mapeForage.wildFood[i];
	if (avail <= 1e-4) return 0;
	const rate = MAPE_FORAGE_PICK * (avail / (avail + 0.12));
	const picked = Math.min(want, avail, rate * dt);
	mapeForage.wildFood[i] = avail - picked;
	mapeForage.picked += picked;
	mape.massIn += picked;
	return picked;
}

if (typeof module !== 'undefined') {
	module.exports = { mapeForage, mapeForagePrepare, mapeForageReset, mapeForageStep, mapeForageScore, mapeForagePick };
}
