// owns: shared map-economy tick — demand construction, field updates, haul and worker flow
// edit for: diffusion and decay constants, advection speed, workforce recruitment, scaling kernel

// Diffusion speeds are coefficients in cells²/s; a field fades by its decay rate, and its reach
// sqrt(D / decay) is a result of the two, never a cutoff. Stability comes from units, not from
// passes: one Jacobi pass per canonical tick, mix = D · SIM_STEP_SEC ≤ MAPE_MIX_MAX (0.15, hard
// bound 0.25) — units-and-scales.md; audited by experiments/mape_diffusion_speed.js.
const MAPE_DIFFUSE = 1.8;
const MAPE_MIX_MAX = 0.15;
const MAPE_DECAY = 0.008;
const MAPE_DEMAND_GAIN = 8.0;
const MAPE_STOCK_SIGNAL = 0.25;
const MAPE_CO2_DIFFUSE = 0.9;
const MAPE_FLOW_SPEED = 3.6;
const MAPE_GRAD_REF = 0.02;
const MAPE_TRANSPORT_BASE = 0.5;
const MAPE_TRANSPORT_REF_POP = 1.0;
const MAPE_WORK_SIGNAL = 3.2;
const MAPE_WORK_DECAY = 0.10;
const MAPE_STEP_FRAC_MAX = 0.75;
const MAPE_WARM_SEC = 8;
const MAPE_SWITCH_WARM_SEC = 2;
const MAPE_EPS = 1e-6;
const MAPE_DENORM_FLOOR = 1e-12;

function mapeSyncCells() {
	const size = world.size;
	const job = mape.jobNeed;
	const exp = mape.cellExport;
	job.fill(0);
	exp.fill(0);
	mape.jobSlots = 0;
	mape.jobFilled.fill(0);
	mape.jobVacant.fill(0);
	for (let k = 0; k < mape.workshopCount; k++) exp[mape.workshopCells[k]] |= MAPE_CELL_INDUSTRY;
	for (let m = 0; m < mape.mineCount; m++) {
		const idx = mape.mineY[m] * size + mape.mineX[m];
		exp[idx] |= MAPE_CELL_INDUSTRY;
		if (mapeMineActive(m)) {
			job[idx] += MAPE_MINE_WORKERS;
			mape.jobSlots += MAPE_MINE_WORKERS;
		}
	}
	for (let f = 0; f < mape.factoryCount; f++) {
		const st = mape.factoryState[f];
		if (st === MAPE_FACTORY_STATE.GONE) continue;
		const idx = mape.factoryY[f] * size + mape.factoryX[f];
		exp[idx] |= MAPE_CELL_INDUSTRY;
		const need = mapeFactoryWorkers(f);
		if (need > 0) {
			job[idx] += need;
			mape.jobSlots += need;
		}
	}
	mapeTabulateJobs();
}

// Which towns actually staff the work they own: a town credits the jobs it fills and owes the
// ones it leaves empty. Two-sided by construction, so it can drive migration where raw workforce
// traffic cannot. A site on the town's own cell counts as filled while the crew body is there.
function mapeTabulateJobs() {
	const size = world.size;
	const fresh = mape.wfFresh;
	const filled = mape.jobFilled;
	const vacant = mape.jobVacant;
	const credit = (town, idx, need, workers) => {
		const staffed = idx === town ? Math.min(need, 1 + fresh[idx]) : Math.min(need, fresh[idx]);
		filled[town] += staffed;
		vacant[town] += need - staffed;
	};
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const town = mapeNearestSettlement(mape.mineX[m], mape.mineY[m]);
		if (town < 0) continue;
		credit(town, mape.mineY[m] * size + mape.mineX[m], MAPE_MINE_WORKERS, 0);
	}
	for (let f = 0; f < mape.factoryCount; f++) {
		const need = mapeFactoryWorkers(f);
		if (need <= 0) continue;
		const town = mapeNearestSettlement(mape.factoryX[f], mape.factoryY[f]);
		if (town < 0) continue;
		credit(town, mape.factoryY[f] * size + mape.factoryX[f], need, 0);
	}
}

function mapeResetMarketFields(fill) {
	const n = world.n;
	for (let r = 0; r < MAPE_R; r++) {
		const off = r * n;
		const end = off + n;
		mape.demand.fill(0, off, end);
		mape.demandNext.fill(0, off, end);
		mape.flowX.fill(0, off, end);
		mape.flowY.fill(0, off, end);
		for (let i = 0; i < n; i++) {
			if (world.terrain[i] === TERRAIN.WATER) continue;
			mape.demand[off + i] = mapeIsMarketItem(r) ? fill : 0;
		}
	}
}

function mapeIsMarketItem(r) {
	return r === MAPE_RES.COAL || r === MAPE_RES.GOODS || r === MAPE_RES.FOOD;
}

function mapeInjectDemand(dt, buyersOnly) {
	const n = world.n;
	const size = world.size;
	const water = TERRAIN.WATER;
	const terrain = world.terrain;
	const pop = mape.pop;
	const demand = mape.demand;
	const goods = mape.goods;
	const gain = MAPE_DEMAND_GAIN * dt;
	const coalOff = MAPE_RES.COAL * n;
	const ironOff = MAPE_RES.IRON * n;
	const goodsOff = MAPE_RES.GOODS * n;
	const foodOff = MAPE_RES.FOOD * n;
	const co2Off = MAPE_RES.CO2 * n;
	for (let i = 0; i < n; i++) {
		const t = terrain[i];
		if (t === water) continue;
		const p = pop[i];
		if (p > 0) {
			const want = p * mapeMoneyBuy(i) * gain;
			demand[goodsOff + i] += want * MAPE_NEED_GOODS;
			demand[coalOff + i] += want * MAPE_NEED_COAL;
			demand[foodOff + i] += want * MAPE_NEED_FOOD;
		}
		if (p > 0 && !mapeIsIndustry(i)) demand[MAPE_RES.LOGS * n + i] += p * MAPE_NEED_LOGS * gain;
		if (p > 0) demand[co2Off + i] -= p * MAPE_NEED_COAL * gain;
		const uptake = economyForestRate(i, goods[co2Off + i]) * BIO_CARBON_PER_COVER;
		demand[co2Off + i] += uptake * gain;
		demand[co2Off + i] -= land.disturbed[i] * MAPE_WASTE_CO2 * gain;
	}
	for (let f = 0; f < mape.factoryCount; f++) {
		const st = mape.factoryState[f];
		if (st === MAPE_FACTORY_STATE.GONE) continue;
		const idx = mape.factoryY[f] * size + mape.factoryX[f];
		const kind = mape.factoryKind[f];
		if (kind !== MAPE_FACTORY_KIND.GENERAL) {
			if (st === MAPE_FACTORY_STATE.BUILDING) {
				// A sawmill fells its own footprint instead of hauling construction logs.
				if (kind !== MAPE_FACTORY_KIND.SAWMILL) demand[MAPE_RES.LOGS * n + idx] += MAPE_BUILD_WOOD_RATE * gain;
			} else if (kind === MAPE_FACTORY_KIND.CHARCOAL || kind === MAPE_FACTORY_KIND.WOOD) {
				demand[MAPE_RES.LOGS * n + idx] += MAPE_FORESTRY_INPUT * gain;
				if (kind === MAPE_FACTORY_KIND.CHARCOAL) demand[co2Off + idx] -= mape.factoryCo2[f] * gain;
			}
			continue;
		}
		if (st === MAPE_FACTORY_STATE.BUILDING) {
			demand[MAPE_RES.LOGS * n + idx] += MAPE_BUILD_WOOD_RATE * gain;
		} else if (st === MAPE_FACTORY_STATE.ACTIVE || st === MAPE_FACTORY_STATE.IDLE) {
			// An idled plant still wants its inputs; demand is what wakes it.
			demand[coalOff + idx] += MAPE_FACTORY_COAL * gain;
			demand[ironOff + idx] += MAPE_FACTORY_IRON * gain;
			if (st === MAPE_FACTORY_STATE.ACTIVE) demand[co2Off + idx] -= MAPE_FACTORY_CO2 * gain;
		}
	}
	// Timber demand follows the shared log transport; monetary settlement is separate.
	for (let m = 0; m < mape.mineCount; m++) {
		if (mape.mineRes[m] !== MAPE_MINE_GOLD || !mapeMineActive(m)) continue;
		const idx = mape.mineY[m] * size + mape.mineX[m];
		demand[MAPE_RES.LOGS * n + idx] += MAPE_GOLD_WOOD_RATE * tune.gold * gain;
	}
	if (!buyersOnly) mapeStockAntidemand(dt);
}

function mapeStockAntidemand(dt) {
	if (!mape.surplusFeedback) return;
	const n = world.n;
	const goods = mape.goods;
	const demand = mape.demand;
	const terrain = world.terrain;
	const water = TERRAIN.WATER;
	const stockStep = MAPE_STOCK_SIGNAL * dt;
	for (let r = 0; r < MAPE_RES.CO2; r++) {
		const off = r * n;
		for (let i = 0; i < n; i++) {
			const stock = goods[off + i];
			if (stock <= MAPE_EPS || terrain[i] === water) continue;
			demand[off + i] -= stock * stockStep;
		}
	}
	if (mape.itemFlow === 'particles') mapeParcelAntidemand(stockStep);
}

function mapeDiffuseFields(dt, first = 0) {
	const size = world.size;
	const n = world.n;
	const terrain = world.terrain;
	for (let r = first; r < MAPE_R; r++) {
		const landOnly = r !== MAPE_RES.CO2;
		mape.dissipated += mapeDiffuseSlice(mape.demand, mape.demandNext, r * n, size, terrain, landOnly, MAPE_DIFFUSE, MAPE_DECAY, dt, transport);
	}
}

function mapeStepPrices(dt) {
	if (mape.priceFlow === 'road') {
		mapeRoadDemand(dt);
		mapeDiffuseFields(dt, MAPE_RES.CO2);
		return;
	}
	mapeInjectDemand(dt);
	mapeDiffuseFields(dt);
}

// Waste dumps outgassen: disturbed ground releases CO2 in proportion to the waste it holds,
// and the release is real mass (ledger: goods up, massIn up).
function mapeEmitWasteCo2(dt) {
	const n = world.n;
	const disturbed = land.disturbed;
	const goods = mape.goods;
	const off = MAPE_RES.CO2 * n;
	const rate = MAPE_WASTE_CO2 * dt;
	for (let i = 0; i < n; i++) {
		const d = disturbed[i];
		if (d <= 0) continue;
		const emit = d * rate;
		goods[off + i] += emit;
		mape.massIn += emit;
	}
}

function mapeHaulBudget(i, stock, fraction, pop, work) {
	const staff = pop[i] / (pop[i] + work[i] + MAPE_TRANSPORT_REF_POP);
	return stock * fraction * (MAPE_TRANSPORT_BASE + (1 - MAPE_TRANSPORT_BASE) * staff);
}

function mapeTransportSlice(r, size, terrain, demand, goods, next, pop, work, workNext, dt, flowX, flowY, cond, limits) {
	const off = r * size * size;
	const water = TERRAIN.WATER;
	const baseFrac = Math.min(MAPE_STEP_FRAC_MAX, MAPE_FLOW_SPEED * mapeFoodFlowMultiplier(r) * tune.haul * dt);
	const gradRef = MAPE_GRAD_REF;
	let workTotal = 0;
	for (let y = 0; y < size; y++) {
		const row = y * size;
		for (let x = 0; x < size; x++) {
			const i = row + x;
			const p = off + i;
			const stock = goods[p];
			if (stock <= MAPE_EPS || terrain[i] === water) continue;
			const budget = mapeHaulBudget(i, stock, baseFrac, pop, work);
			if (budget <= 0) continue;
			const effort = mapePushUpGradient(x, y, i, p, size, demand, next, budget, gradRef, 0, null, flowX, flowY, false, cond, limits);
			if (effort <= 0) continue;
			workNext[i] += effort;
			workTotal += effort;
		}
	}
	return workTotal;
}

// Faded workforce job pull used by diffusion, diff-gas (as baseline) and particle workers.
function mapeStepWorkforceFade(dt) {
	const n = world.n;
	const job = mape.jobNeed;
	const work = mape.workforce;
	const signal = MAPE_WORK_SIGNAL * dt;
	// Demand is "proportional on what the factory needs and gets" (draft): once a site is
	// staffed with fresh workforce, its pull falls to zero instead of keep calling for more.
	// The wage offer scales the call: a site with cash pulls harder than a broke one (draft 4.4).
	for (let i = 0; i < n; i++) {
		const present = mapeWorkPresent(i);
		const siteNeed = job[i] > 0 ? Math.max(0, job[i] - present) : 0;
		if (siteNeed > 0) work[i] += siteNeed * mapeMoneyHire(i) * signal;
	}
	mapeDiffuseSlice(work, mape.workforceNext, 0, world.size, world.terrain, true, MAPE_DIFFUSE, MAPE_WORK_DECAY, dt, transport);
}

function mapeDiffusionTick(dt) {
	mapePopulationBeginStep();
	const size = world.size;
	const n = world.n;
	const terrain = world.terrain;
	const goods = mape.goods;
	const goodsNext = mape.goodsNext;
	const workScratch = mape.workforceNext;
	mapeSyncLocks();
	mapeSyncCells();
	mapeStepPrices(dt);
	mapeEmitWasteCo2(dt);
	goodsNext.set(goods);
	workScratch.fill(0);
	mape.flowX.fill(0);
	mape.flowY.fill(0);
	mape.flowDt = dt;
	const intake = mapePrepareIntake() ? mape.intakeLimits : null;
	if (mape.itemFlow === 'diffusion') {
		for (let r = 0; r < MAPE_RES.CO2; r++) {
			mape.transportWork += mapeTransportSlice(r, size, terrain, mape.demand, goods, goodsNext, mape.pop, mape.workforce, workScratch, dt, mape.flowX, mape.flowY, transport, intake);
		}
	}
	mapeDiffuseCo2Stock(goods, goodsNext, MAPE_RES.CO2 * n, size, dt, mape.flowX, mape.flowY);
	goods.set(goodsNext);
	if (mape.itemFlow === 'particles') mapeParcelStep(dt);
	mapeUseDiffusionStock(dt);
	if (mape.workerFlow === 'diffusion') {
		mapeStepWorkforceFade(dt);
		mapeFluidStep(dt);
	} else if (mape.workerFlow === 'diff-gas') {
		mapeStepWorkforceFade(dt);
		mapeStepWorkforce(dt);
		mapeFluidStep(dt);
	} else if (mape.workerFlow === 'gas') {
		mapeGasStep(dt);
	} else if (mape.workerFlow === 'particles') {
		mapeStepWorkforceFade(dt);
		mapeWorkersStep(dt);
	}
	// Transit is the in-flight ledger shared by both particle engines: recompose it from the
	// live totals after both have run, so parcels never claim bag mass or the reverse.
	if (mape.itemFlow === 'particles' || mape.workerFlow === 'particles') {
		mape.transit = mapeParcelTotal() + mapeWorkersBagTotal();
	}
	mapePopulationStep(dt);
	mapeStepMines(dt);
	mapeStepFactories(dt);
	mapeStepWorkshops(dt);
	economyStep(dt);
	mapeStepMoney(dt);
	if (mapeWorkerIsFluid()) mapeFluidSpendJobs(dt, mape.wfFresh, mape.wfDepleted);
}

// Advance a duration in whole canonical ticks: one tick (SIM_STEP_SEC) is the only step size the
// economy has, and a final partial tick is never longer than the tick — so every mix stays inside
// the units budget no matter how long the caller asks for.
function mapeStepDiffusion(seconds) {
	let left = seconds;
	while (left > 1e-9) {
		const dt = Math.min(SIM_STEP_SEC, left);
		mapeDiffusionTick(dt);
		left -= dt;
	}
}

// Rebuild the visible signals without advancing inventories or the clock.
function mapeWarmDemand(short) {
	mapeSyncCells();
	const dissipated = mape.dissipated;
	const steps = Math.round((short ? MAPE_SWITCH_WARM_SEC : MAPE_WARM_SEC) / SIM_STEP_SEC);
	for (let s = 0; s < steps; s++) {
		mapeStepPrices(SIM_STEP_SEC);
	}
	mape.dissipated = dissipated;
}

// Exercises the exact diffusion + advection kernels at arbitrary R and grid size for Phase 1 scaling gates.
function mapeKernelStep(size, rCount, terrain, demand, demandNext, goods, goodsNext, pop, work, workNext, dt, cond) {
	const n = size * size;
	for (let r = 0; r < rCount; r++) {
		const landOnly = r + 1 < rCount || rCount === 1;
		mapeDiffuseSlice(demand, demandNext, r * n, size, terrain, landOnly, MAPE_DIFFUSE, MAPE_DECAY, dt, cond);
	}
	goodsNext.set(goods);
	workNext.fill(0);
	const matCount = rCount > 1 ? rCount - 1 : 1;
	for (let r = 0; r < matCount; r++) {
		mapeTransportSlice(r, size, terrain, demand, goods, goodsNext, pop, work, workNext, dt, null, null, cond);
	}
	if (rCount > 1) mapeDiffuseCo2Stock(goods, goodsNext, (rCount - 1) * n, size, dt);
	goods.set(goodsNext);
	const invDt = 1 / dt;
	for (let i = 0; i < n; i++) {
		const need = workNext[i] * invDt;
		if (need > pop[i]) work[i] += (need - pop[i]) * 0.25 * dt;
	}
	mapeDiffuseSlice(work, workNext, 0, size, terrain, true, MAPE_DIFFUSE, MAPE_WORK_DECAY, dt, cond);
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeStepDiffusion, mapeWarmDemand, mapeKernelStep,
		MAPE_DIFFUSE, MAPE_MIX_MAX, MAPE_DECAY, MAPE_FLOW_SPEED
	};
}
