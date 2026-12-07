// owns: gas (pressure) worker modes — hybrid mine pressure overlay (diff-gas) and pure
// walk-graph pressure workforce engine with walking-distance tiring and conserved pools (gas)
// edit for: pressure slopes, solve strides, bid normalization, walking and shift tire rates

const MAPE_PRESSURE_COST = 0.03;      // diff-gas mine overlay slope per meadow step
const MAPE_PRESSURE_INTERVAL = 0.2;   // seconds between diff-gas overlay solves

const MAPE_GAS_JOB_COST = 0.05;       // delivered-value loss per meadow step (~16–23 Manhattan horizon)
const MAPE_GAS_REST_COST = 0.025;     // homeward rest-pull slope per meadow step
const MAPE_GAS_JOB_INTERVAL = 0.25;   // 5 ticks between job-pull solves (rebuilt at once on slot change)
const MAPE_GAS_REST_INTERVAL = 0.5;   // 10 ticks between rest-pull solves (rebuilt at once on town change)
const MAPE_GAS_URGENCY_FLOOR = 0.2;   // minimum urgency while a job still has unmet slots
const MAPE_GAS_HIRE_FLOOR = 0.7;      // lets cash-poor sites recruit locally while rich sites outbid them
const MAPE_GAS_REST_FLOOR = 0.45;     // keeps crowded-but-open towns emitting a return gradient
const MAPE_GAS_WALK_TIRE = 0.22;      // fresh -> depleted hazard per meadow step (exp decay on distance)
const MAPE_GAS_TIME_TIRE = 0.005;     // gentle off-town time tiring (/s), subordinate to walking cost
const MAPE_GAS_SHIFT_TIRE = 0.08;     // on-site shift tiring (/s) per active worker in a filled slot

const mapePressure = {
	walk: null,
	walkGen: -1,
	field: null,
	restField: null,
	popPrev: null,
	popReady: false,
	clock: 0,
	jobClock: 0,
	restClock: 0,
	overlaySlots: -1,
	lastSlots: -1,
	lastSettles: -1
};

function mapePressureReset() {
	mapePressure.clock = MAPE_PRESSURE_INTERVAL;
	mapePressure.jobClock = MAPE_GAS_JOB_INTERVAL;
	mapePressure.restClock = MAPE_GAS_REST_INTERVAL;
	mapePressure.overlaySlots = -1;
	mapePressure.lastSlots = -1;
	mapePressure.lastSettles = -1;
	mapePressure.popReady = false;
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

// Hybrid diff-gas seeds mines with full crew need so remote shafts stay pulled while waves tire;
// the faded baseline keeps local factories and workshops alive.
function mapePressureSeedMines(field) {
	field.fill(0);
	const size = world.size;
	const job = mape.jobNeed;
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const i = mape.mineY[m] * size + mape.mineX[m];
		const need = job[i];
		if (need <= 0) continue;
		field[i] = need * mapeMoneyHire(i);
	}
}

function mapeStepWorkforce(dt) {
	const changed = mape.jobSlots !== mapePressure.overlaySlots;
	if (!changed && !mapePressureDue(dt)) return;
	if (changed) mapePressure.clock = 0;
	mapePressure.overlaySlots = mape.jobSlots;
	mapePressureEnsureBuffers();
	const field = mapePressure.field;
	const work = mape.workforce;
	mapePressureSeedMines(field);
	mapePressureSpread(field, MAPE_PRESSURE_COST, transport);
	for (let i = 0; i < world.n; i++) {
		if (field[i] > work[i]) work[i] = field[i];
	}
}

function mapePressureWarmOverlay() {
	if (!transport.speed || !mape.jobNeed) return;
	mapeStepWorkforce(MAPE_PRESSURE_INTERVAL);
	mapePressure.clock = MAPE_PRESSURE_INTERVAL;
	mapePressure.overlaySlots = -1;
}

// Normalized per-worker bid (urgency x wage factor) prevents large plants from turning staffing
// into a map-wide auction and keeps every job inside a bounded commuting cone.
function mapeGasSeedJobs(field) {
	field.fill(0);
	const n = world.n;
	const job = mape.jobNeed;
	const uSpan = 1 - MAPE_GAS_URGENCY_FLOOR;
	const hSpan = 1 - MAPE_GAS_HIRE_FLOOR;
	for (let i = 0; i < n; i++) {
		const need = job[i];
		if (need <= 0) continue;
		const unmet = need - mapeWorkPresent(i);
		if (unmet <= 0) continue;
		const urgency = MAPE_GAS_URGENCY_FLOOR + uSpan * Math.sqrt(unmet / need);
		field[i] = urgency * (MAPE_GAS_HIRE_FLOOR + hSpan * mapeMoneyHire(i));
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
	mapePressure.jobClock += dt;
	if (mape.jobSlots !== mapePressure.lastSlots || mapePressure.jobClock + 1e-9 >= MAPE_GAS_JOB_INTERVAL) {
		mapePressure.jobClock = 0;
		mapePressure.lastSlots = mape.jobSlots;
		mapeGasSeedJobs(mapePressure.field);
		mapePressureSpread(mapePressure.field, MAPE_GAS_JOB_COST, cond);
		mape.workforce.set(mapePressure.field);
	}
	mapePressure.restClock += dt;
	if (mape.settleCount !== mapePressure.lastSettles || mapePressure.restClock + 1e-9 >= MAPE_GAS_REST_INTERVAL) {
		mapePressure.restClock = 0;
		mapePressure.lastSettles = mape.settleCount;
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
}

// Rescales an inflated diffusion pool back to exact resident headcount on switch-in while
// leaving carried companion wallets in place (zero money movement).
function mapeGasNormalizePool() {
	const n = world.n;
	const fresh = mape.wfFresh;
	const depleted = mape.wfDepleted;
	let total = 0;
	for (let i = 0; i < n; i++) total += fresh[i] + depleted[i];
	if (total <= MAPE_WF_EPS) {
		for (let i = 0; i < n; i++) {
			fresh[i] = mape.pop[i];
			depleted[i] = 0;
		}
		return;
	}
	const scale = mape.totalPop / total;
	for (let i = 0; i < n; i++) {
		fresh[i] *= scale;
		depleted[i] *= scale;
	}
}

function mapeGasTrimPool(pool, wallets, deficit) {
	const n = world.n;
	let sum = 0;
	for (let i = 0; i < n; i++) sum += pool[i];
	if (sum <= 0 || deficit <= MAPE_WF_EPS) return deficit;
	const frac = Math.min(1, deficit / sum);
	for (let i = 0; i < n; i++) {
		const before = pool[i];
		if (before <= 0) continue;
		const next = before * (1 - frac);
		pool[i] = next;
		const taken = before - pool[i];
		if (taken > 0) {
			mapeWalletDrain(wallets, i, taken / before);
			deficit -= taken;
		}
	}
	return deficit;
}

// Keeps fresh + depleted locked to live resident population without unbounded minting.
function mapeGasSyncPop(fresh, depleted) {
	const n = world.n;
	if (!mapePressure.popPrev || mapePressure.popPrev.length !== n) {
		mapePressure.popPrev = new Float64Array(n);
		mapePressure.popReady = false;
	}
	const prev = mapePressure.popPrev;
	if (!mapePressure.popReady) {
		prev.set(mape.pop);
		mapePressure.popReady = true;
		return;
	}
	let deficit = 0;
	for (let i = 0; i < n; i++) {
		const cur = mape.pop[i];
		const dp = cur - prev[i];
		if (dp === 0) continue;
		prev[i] = cur;
		if (dp > 0) {
			fresh[i] += dp;
			mape.fluidGenerated += dp;
			continue;
		}
		let rem = -dp;
		const bf = fresh[i];
		if (bf > 0) {
			const take = Math.min(bf, rem);
			fresh[i] = bf - take;
			const actual = bf - fresh[i];
			if (actual > 0) mapeWalletDrain(mapeWallet.fresh, i, actual / bf);
			rem -= actual;
		}
		const bd = depleted[i];
		if (rem > 0 && bd > 0) {
			const take = Math.min(bd, rem);
			depleted[i] = bd - take;
			const actual = bd - depleted[i];
			if (actual > 0) mapeWalletDrain(mapeWallet.depleted, i, actual / bd);
			rem -= actual;
		}
		if (rem > 0) deficit += rem;
	}
	if (deficit <= MAPE_WF_EPS) return;
	deficit = mapeGasTrimPool(depleted, mapeWallet.depleted, deficit);
	if (deficit > MAPE_WF_EPS) mapeGasTrimPool(fresh, mapeWallet.fresh, deficit);
}

// Exponential step depletion yields exact path-cost survival exp(-walkTire * meadowSteps).
function mapeGasTireEdge(dst, moved, c, freshNext, depleted) {
	if (moved <= 0 || c <= 0) return;
	const df = freshNext[dst];
	if (df <= 0) return;
	const drop = 1 - Math.exp(-MAPE_GAS_WALK_TIRE * TRANSPORT_STEP_REF / c);
	const want = moved * drop;
	freshNext[dst] = want < df ? df - want : 0;
	const actual = df - freshNext[dst];
	if (actual <= 0) return;
	depleted[dst] += actual;
	mape.fluidTired += actual;
	mapeWalletHandOff(dst, actual / df);
}

function mapeGasAdvectFresh(dt, size, terrain, pull, fresh, freshNext, depleted, cond) {
	const water = TERRAIN.WATER;
	let frac = MAPE_WF_FLOW * tune.walk * dt;
	if (frac > MAPE_STEP_FRAC_MAX) frac = MAPE_STEP_FRAC_MAX;
	freshNext.set(fresh);
	const condR = cond.condR, condD = cond.condD;
	const moved = mapePushMoved;
	for (let y = 0; y < size; y++) {
		const row = y * size;
		for (let x = 0; x < size; x++) {
			const i = row + x;
			const before = freshNext[i];
			if (terrain[i] === water || before <= MAPE_WF_EPS) continue;
			mapePushUpGradient(x, y, i, i, size, pull, freshNext, fresh[i] * frac, MAPE_WF_GRAD_REF, 0, null, mape.wfFlowX[0], mape.wfFlowY[0], true, cond);
			mapeWalletShift(mapeWallet.fresh, i, before, size);
			if (moved[0] > 0) mapeGasTireEdge(i - 1, moved[0], condR[i - 1], freshNext, depleted);
			if (moved[1] > 0) mapeGasTireEdge(i + 1, moved[1], condR[i], freshNext, depleted);
			if (moved[2] > 0) mapeGasTireEdge(i - size, moved[2], condD[i - size], freshNext, depleted);
			if (moved[3] > 0) mapeGasTireEdge(i + size, moved[3], condD[i], freshNext, depleted);
		}
	}
	fresh.set(freshNext);
}

function mapeGasTireOffTown(dt, fresh, depleted) {
	const drop = 1 - Math.exp(-MAPE_GAS_TIME_TIRE * dt);
	if (drop <= 0) return;
	for (let i = 0; i < world.n; i++) {
		const f = fresh[i];
		if (f <= 0 || mapeIsSettlement(i)) continue;
		fresh[i] = f - f * drop;
		const actual = f - fresh[i];
		if (actual <= 0) continue;
		depleted[i] += actual;
		mape.fluidTired += actual;
		mapeWalletHandOff(i, actual / f);
	}
}

// Shift depletion scales with active crew min(fresh, need) so partial crews work instead of
// draining to zero before mine/factory steps read mapeWorkPresent.
function mapeGasSpendJobs(dt, fresh, depleted) {
	const size = world.size;
	const rate = MAPE_GAS_SHIFT_TIRE * dt;
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const idx = mape.mineY[m] * size + mape.mineX[m];
		mapeFluidSpendAt(idx, Math.min(fresh[idx], MAPE_MINE_WORKERS) * rate, fresh, depleted);
	}
	for (let f = 0; f < mape.factoryCount; f++) {
		const need = mapeFactoryWorkers(f);
		if (need === 0) continue;
		const idx = mape.factoryY[f] * size + mape.factoryX[f];
		mapeFluidSpendAt(idx, Math.min(fresh[idx], need) * rate, fresh, depleted);
	}
}

function mapeGasStep(dt) {
	const size = world.size;
	const terrain = world.terrain;
	const fresh = mape.wfFresh;
	const depleted = mape.wfDepleted;
	mapeGasUpdatePulls(dt, transport);
	mape.wfBalance.fill(0);
	mapeGasSyncPop(fresh, depleted);
	mapeGasAdvectFresh(dt, size, terrain, mape.workforce, fresh, mape.wfFreshNext, depleted, transport);
	mapeGasTireOffTown(dt, fresh, depleted);
	mapeGasSpendJobs(dt, fresh, depleted);
	mapeFluidAdvectDepleted(dt, size, terrain, depleted, mape.wfDepletedNext, transport);
	mapeFluidRest(dt, depleted, fresh);
	mapeFluidMigrate(dt);
	mapePressure.popPrev.set(mape.pop);
	const spawnedBefore = mape.fluidSpawned;
	mapeFluidSpawn(depleted, terrain);
	if (mape.fluidSpawned > spawnedBefore) {
		const prev = mapePressure.popPrev;
		for (let i = 0; i < world.n; i++) {
			const dp = mape.pop[i] - prev[i];
			if (dp > 0) {
				fresh[i] += MAPE_WF_SPAWN + dp;
				prev[i] = mape.pop[i];
			}
		}
	}
	mapeWalletSweep();
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapePressure, mapePressureReset, mapePressureDue, mapePressureSeedMines, mapePressureWarmOverlay,
		mapeStepWorkforce, mapePressureSpread, mapeGasSeedJobs, mapeGasSeedRest, mapeGasUpdatePulls,
		mapeGasWarmPulls, mapeGasNormalizePool, mapeGasSyncPop, mapeGasAdvectFresh, mapeGasTireOffTown,
		mapeGasSpendJobs, mapeGasStep, MAPE_PRESSURE_COST, MAPE_PRESSURE_INTERVAL, MAPE_GAS_JOB_COST,
		MAPE_GAS_REST_COST, MAPE_GAS_JOB_INTERVAL, MAPE_GAS_REST_INTERVAL, MAPE_GAS_WALK_TIRE,
		MAPE_GAS_TIME_TIRE, MAPE_GAS_SHIFT_TIRE
	};
}
