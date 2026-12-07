// owns: gas (pressure) worker pull fields — hybrid mine pressure overlay (diff-gas) and pure
// walk-graph job/rest pressure pulls (gas); pool movement and conservation live in map-fluid.js
// edit for: pressure slopes, solve strides, bid normalization

const MAPE_PRESSURE_COST = 0.05;      // diff-gas mine overlay slope per meadow step (~16–23 horizon)
const MAPE_PRESSURE_INTERVAL = 0.2;   // seconds between diff-gas overlay solves

const MAPE_GAS_JOB_COST = 0.05;       // delivered-value loss per meadow step (~16–23 Manhattan horizon)
const MAPE_GAS_REST_COST = 0.025;     // homeward rest-pull slope per meadow step (~24–40 horizon)
const MAPE_GAS_JOB_INTERVAL = 0.25;   // 5 ticks between job-pull solves (rebuilt at once on slot/road change)
const MAPE_GAS_REST_INTERVAL = 0.5;   // 10 ticks between rest-pull solves (rebuilt at once on town/road change)
const MAPE_GAS_URGENCY_FLOOR = 0.2;   // minimum urgency while a job still has unmet slots
const MAPE_GAS_HIRE_FLOOR = 0.7;      // lets cash-poor sites recruit locally while rich sites outbid them
const MAPE_GAS_REST_FLOOR = 0.6;      // >= 24 meadow steps, strictly covering max 23-step job reach

const mapePressure = {
	walk: null,
	walkGen: -1,
	field: null,
	restField: null,
	clock: 0,
	jobClock: 0,
	restClock: 0,
	overlaySlots: -1,
	overlayGen: -1,
	lastSlots: -1,
	lastSettles: -1,
	lastJobGen: -1,
	lastRestGen: -1
};

function mapePressureReset() {
	mapePressure.clock = MAPE_PRESSURE_INTERVAL;
	mapePressure.jobClock = MAPE_GAS_JOB_INTERVAL;
	mapePressure.restClock = MAPE_GAS_REST_INTERVAL;
	mapePressure.overlaySlots = -1;
	mapePressure.overlayGen = -1;
	mapePressure.lastSlots = -1;
	mapePressure.lastSettles = -1;
	mapePressure.lastJobGen = -1;
	mapePressure.lastRestGen = -1;
	if (mapePressure.field) mapePressure.field.fill(0);
	if (mapePressure.restField) mapePressure.restField.fill(0);
}

function mapePressureEnsureBuffers() {
	const n = world.n;
	if (!mapePressure.field || mapePressure.field.length !== n) mapePressure.field = new Float32Array(n);
	if (!mapePressure.restField || mapePressure.restField.length !== n) mapePressure.restField = new Float32Array(n);
}

function mapePressureDue(dt) {
	mapePressure.clock += dt;
	if (mapePressure.clock + 1e-9 < MAPE_PRESSURE_INTERVAL) return false;
	mapePressure.clock = 0;
	return true;
}

// Walkable when any axial edge carries conductance; cached against transport.gen for live terrain.
function mapePressureWalkMask(cond) {
	const size = world.size, n = world.n;
	const live = cond === transport;
	if (live && mapePressure.walk && mapePressure.walk.length === n && mapePressure.walkGen === transport.gen) {
		return mapePressure.walk;
	}
	if (!mapePressure.walk || mapePressure.walk.length !== n) mapePressure.walk = new Uint8Array(n);
	const walk = mapePressure.walk;
	const condR = cond.condR, condD = cond.condD;
	const end = size - 1;
	for (let y = 0; y < size; y++) {
		const row = y * size;
		for (let x = 0; x < size; x++) {
			const i = row + x;
			let open = 0;
			if (x > 0 && condR[i - 1] > 0) open = 1;
			else if (x < end && condR[i] > 0) open = 1;
			else if (y > 0 && condD[i - size] > 0) open = 1;
			else if (y < end && condD[i] > 0) open = 1;
			walk[i] = open;
		}
	}
	mapePressure.walkGen = live ? transport.gen : -1;
	return walk;
}

function mapePressureSpread(field, cost, cond) {
	if (cost <= 0) {
		field.fill(0);
		return;
	}
	transportSpreadPrice(field, 0, cost, mapePressureWalkMask(cond));
}

// Normalized per-worker bid (urgency x wage factor) keeps every job inside a bounded commuting
// cone instead of letting large crews turn staffing into a map-wide auction or pileup.
function mapePressureJobBid(i, need) {
	if (need <= 0) return 0;
	const unmet = need - mapeWorkPresent(i);
	if (unmet <= 0) return 0;
	const urgency = MAPE_GAS_URGENCY_FLOOR + (1 - MAPE_GAS_URGENCY_FLOOR) * Math.sqrt(unmet / need);
	return urgency * (MAPE_GAS_HIRE_FLOOR + (1 - MAPE_GAS_HIRE_FLOOR) * mapeMoneyHire(i));
}

// Hybrid diff-gas overlays bounded unmet-slot mine pressure onto the faded diffusion baseline,
// reaching outlying shafts without piling surplus workers onto already-staffed mines.
function mapePressureSeedMines(field) {
	field.fill(0);
	const size = world.size;
	const job = mape.jobNeed;
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const i = mape.mineY[m] * size + mape.mineX[m];
		const bid = mapePressureJobBid(i, job[i]);
		if (bid > 0) field[i] = bid;
	}
}

function mapeStepWorkforce(dt) {
	mapePressureEnsureBuffers();
	const field = mapePressure.field;
	const changed = mape.jobSlots !== mapePressure.overlaySlots || transport.gen !== mapePressure.overlayGen;
	if (changed || mapePressureDue(dt)) {
		if (changed) mapePressure.clock = 0;
		mapePressure.overlaySlots = mape.jobSlots;
		mapePressure.overlayGen = transport.gen;
		mapePressureSeedMines(field);
		mapePressureSpread(field, MAPE_PRESSURE_COST, transport);
	}
	const work = mape.workforce;
	for (let i = 0; i < world.n; i++) {
		if (field[i] > work[i]) work[i] = field[i];
	}
}

function mapePressureWarmOverlay() {
	if (!transport.speed || !mape.jobNeed) return;
	mapeStepWorkforce(MAPE_PRESSURE_INTERVAL);
	mapePressure.clock = MAPE_PRESSURE_INTERVAL;
	mapePressure.overlaySlots = -1;
	mapePressure.overlayGen = -1;
}

function mapeGasSeedJobs(field) {
	field.fill(0);
	const n = world.n;
	const job = mape.jobNeed;
	for (let i = 0; i < n; i++) {
		const bid = mapePressureJobBid(i, job[i]);
		if (bid > 0) field[i] = bid;
	}
}

function mapeGasSeedRest(field) {
	field.fill(0);
	const rSpan = 1 - MAPE_GAS_REST_FLOOR;
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		const free = mapeFluidFreeSpace(i);
		if (free <= 0) continue;
		field[i] = MAPE_GAS_REST_FLOOR + rSpan * (free / MAPE_POP_CAP);
	}
}

function mapeGasUpdatePulls(dt, cond) {
	mapePressureEnsureBuffers();
	const live = cond === transport;
	const gen = live ? transport.gen : -1;
	mapePressure.jobClock += dt;
	if (mape.jobSlots !== mapePressure.lastSlots || (live && gen !== mapePressure.lastJobGen) || mapePressure.jobClock + 1e-9 >= MAPE_GAS_JOB_INTERVAL) {
		mapePressure.jobClock = 0;
		mapePressure.lastSlots = mape.jobSlots;
		mapePressure.lastJobGen = gen;
		mapeGasSeedJobs(mapePressure.field);
		mapePressureSpread(mapePressure.field, MAPE_GAS_JOB_COST, cond);
		mape.workforce.set(mapePressure.field);
	}
	mapePressure.restClock += dt;
	if (mape.settleCount !== mapePressure.lastSettles || (live && gen !== mapePressure.lastRestGen) || mapePressure.restClock + 1e-9 >= MAPE_GAS_REST_INTERVAL) {
		mapePressure.restClock = 0;
		mapePressure.lastSettles = mape.settleCount;
		mapePressure.lastRestGen = gen;
		mapeGasSeedRest(mapePressure.restField);
		mapePressureSpread(mapePressure.restField, MAPE_GAS_REST_COST, cond);
		mape.wfRestPull.set(mapePressure.restField);
	}
}

function mapeGasWarmPulls() {
	if (!transport.speed || !mape.jobNeed) return;
	mapeGasUpdatePulls(MAPE_GAS_REST_INTERVAL, transport);
	mapePressure.jobClock = MAPE_GAS_JOB_INTERVAL;
	mapePressure.restClock = MAPE_GAS_REST_INTERVAL;
	mapePressure.lastSlots = -1;
	mapePressure.lastSettles = -1;
	mapePressure.lastJobGen = -1;
	mapePressure.lastRestGen = -1;
}

function mapeGasStep(dt) {
	mapeGasUpdatePulls(dt, transport);
	mapeFluidStep(dt, false);
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapePressure, mapePressureReset, mapePressureDue, mapePressureJobBid, mapePressureSeedMines,
		mapePressureWarmOverlay, mapeStepWorkforce, mapePressureSpread, mapeGasSeedJobs, mapeGasSeedRest,
		mapeGasUpdatePulls, mapeGasWarmPulls, mapeGasStep, MAPE_PRESSURE_COST, MAPE_PRESSURE_INTERVAL,
		MAPE_GAS_JOB_COST, MAPE_GAS_REST_COST, MAPE_GAS_JOB_INTERVAL, MAPE_GAS_REST_INTERVAL
	};
}
