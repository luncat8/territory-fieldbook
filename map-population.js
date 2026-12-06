// owns: settlement intake, satisfaction, subsistence, population growth, migration and household waste
// edit for: population dynamics and metabolism

// Particle workers batch food through personal bags, so food security reads as pantry cover
// (seconds of per-resident need the settlement holds) instead of an instantaneous flow.
const MAPE_FOOD_COVER_SEC = 6;

function mapePopulationBeginStep() {
	mape.usedGoods.fill(0);
	mape.usedCoal.fill(0);
	mape.usedFood.fill(0);
}

function mapeRecordUse(r, idx, amount) {
	if (amount <= 0) return;
	if (r === MAPE_RES.GOODS) mape.usedGoods[idx] += amount;
	if (r === MAPE_RES.COAL) mape.usedCoal[idx] += amount;
	if (r === MAPE_RES.FOOD) mape.usedFood[idx] += amount;
}

function mapeUseLocalStock(r, idx, amount) {
	const p = r * world.n + idx;
	const before = mape.goods[p];
	const amountUsed = Math.min(before, amount);
	mape.goods[p] = before - amountUsed;
	const used = before - mape.goods[p];
	mape.massOut += used;
	mapeRecordUse(r, idx, used);
}

function mapeUseDiffusionStock(dt) {
	const pop = mape.pop;
	for (let i = 0; i < world.n; i++) {
		const p = pop[i];
		if (p <= 0 || mapeIsIndustry(i)) continue;
		mapeIntakeUse(MAPE_RES.GOODS, i, p * MAPE_NEED_GOODS * dt, dt);
		mapeIntakeUse(MAPE_RES.COAL, i, p * MAPE_NEED_COAL * dt, dt);
		mapeIntakeUse(MAPE_RES.LOGS, i, p * MAPE_NEED_LOGS * dt, dt);
		// Particle workers eat from bags filled at their home cell (map-workers.js).
		if (mape.workerFlow !== 'particles') mapeIntakeUse(MAPE_RES.FOOD, i, p * MAPE_NEED_FOOD * dt, dt);
	}
}

function mapePopulationRate(r) {
	return r === MAPE_RES.GOODS ? MAPE_NEED_GOODS : r === MAPE_RES.FOOD ? MAPE_NEED_FOOD : MAPE_NEED_COAL;
}

// Farm, forage and firewood cover part of a town's need; the rest is the market's job.
// Imports are the profit a player brings, not the difference between life and death.
// The square root keeps worthless ground habitable: swamp edge and desert still feed someone.
function mapeSubsistence(i) {
	const idle = 1 - land.disturbed[i];
	const share = MAPE_SUBSIST_MAX * Math.sqrt(world.settleValue[i]) * idle;
	return share > 1 ? 1 : share;
}

// Industry hosts travelling workforce, not resident households.
function mapePopCapacity(i) {
	if (mapeIsIndustry(i)) return 0;
	return MAPE_POP_CAP * landProductivity(i);
}

// Farm, goods and firewood imports share the lift above own-ground subsistence; the weights
// are the balance subject. With no farms satFood is 0 and the seeded map keeps its deficit.
function mapePopulationImports(i) {
	return 0.45 * mape.satFood[i] + 0.40 * mape.satGoods[i] + 0.15 * mape.satCoal[i];
}

function mapePopulationClamp() {
	const pop = mape.pop;
	let changed = false;
	for (let i = 0; i < world.n; i++) {
		const before = pop[i];
		if (before <= 0) continue;
		const cap = mapePopCapacity(i);
		if (before <= cap) continue;
		pop[i] = cap;
		mape.popDelta += pop[i] - before;
		changed = true;
	}
	return changed;
}

function mapePopulationStep(dt) {
	const pop = mape.pop;
	const satGoods = mape.satGoods;
	const satCoal = mape.satCoal;
	const satFood = mape.satFood;
	const goodsRate = mapePopulationRate(MAPE_RES.GOODS);
	const coalRate = mapePopulationRate(MAPE_RES.COAL);
	const foodRate = mapePopulationRate(MAPE_RES.FOOD);
	const blend = 1 - Math.exp(-dt / MAPE_SAT_SCALE);
	for (let i = 0; i < world.n; i++) {
		const p = pop[i];
		if (p <= 0) {
			satGoods[i] = satCoal[i] = satFood[i] = 0;
			continue;
		}
		const goods = mape.usedGoods[i];
		const coal = mape.usedCoal[i];
		const food = mape.usedFood[i];
		const g = Math.min(1, goods / (p * goodsRate * dt));
		const c = Math.min(1, coal / (p * coalRate * dt));
		const f = mape.workerFlow === 'particles'
			? Math.min(1, mape.goods[MAPE_RES.FOOD * world.n + i] / (p * foodRate * MAPE_FOOD_COVER_SEC))
			: Math.min(1, food / (p * foodRate * dt));
		satGoods[i] += (g - satGoods[i]) * blend;
		satCoal[i] += (c - satCoal[i]) * blend;
		satFood[i] += (f - satFood[i]) * blend;
		if (goods > 0) landDisturbAround(i, goods * MAPE_SETTLE_DISTURB);
		if (coal <= 0) continue;
		const slot = MAPE_RES.CO2 * world.n + i;
		const before = mape.goods[slot];
		mape.goods[slot] += coal;
		mape.massIn += mape.goods[slot] - before;
	}
	// Workers own population in particles mode: splits birth it, starvation removes it and
	// founding re-homes it — the continuous growth and clamp paths would fight the pool.
	if (mape.workerFlow === 'particles') {
		mapeRebuildSettlements();
		return;
	}
	if (mapePopulationClamp()) mapeRebuildSettlements();
	// Reference layouts pin households; the survey lets food decide.
	if (!mape.fixedResidents) mapePopulationGrowth(dt);
	// totalPop is the published figure; growth must not leave it a step behind.
	mapeRebuildSettlements();
}

// Sustenance 0…1: what the land gives plus what imports add on top of it. Between the famine
// line and the neutral point a town neither grows nor shrinks — the seeded map has a deficit
// but keeps its people. Only waste (which lowers land value) can push a town below famine.
// Growth also fades as a town nears its room, so supplied towns settle at a steady size
// instead of piling everyone onto the same few cells.
// Player influence lifts growth by a fixed share of the growth rate: the fieldbook's presence
// makes a town's own ground attract a few more people. Balanced later; the share is the knob.
const MAPE_INFLUENCE_GROWTH = 0.10;

function mapePlayerInfluence(i) {
	const fields = territory.fields;
	const n = world.n;
	const player = fields[i];
	let total = player;
	for (let f = 1; f < FACTION_COUNT; f++) total += fields[f * n + i];
	return total > 0 ? player / total : 0;
}

function mapePopulationGrowth(dt) {
	const pop = mape.pop;
	const terrain = world.terrain;
	const neutral = MAPE_SUBSIST_NEUTRAL;
	const famine = MAPE_SUBSIST_FAMINE;
	for (let i = 0; i < world.n; i++) {
		const before = pop[i];
		if (before <= 0 || terrain[i] === TERRAIN.WATER) continue;
		const settlement = mapeIsSettlement(i);
		const own = mapeSubsistence(i);
		const imports = mapePopulationImports(i);
		const feed = own + (1 - own) * imports;
		const cap = settlement && mape.workerFlow === 'diffusion'
			? Math.max(before, mapeFluidCapacity(i))
			: Math.max(before, mapePopCapacity(i));
		const influence = 1 + MAPE_INFLUENCE_GROWTH * mapePlayerInfluence(i);
		let rate = 0;
		if (feed > neutral) {
			const room = cap > 0 ? Math.max(0, cap - before) / cap : 0;
			rate = MAPE_GROWTH * tune.growth * (feed - neutral) / (1 - neutral) * room * influence;
		} else if (feed < famine) {
			rate = -MAPE_DEATH * tune.famine * (famine - feed) / famine;
		}
		const change = before * rate * dt;
		if (change === 0) continue;
		pop[i] = Math.max(0, Math.min(cap, before + change));
		mape.popDelta += pop[i] - before;
	}
}

if (typeof module !== 'undefined') {
	module.exports = { mapeUseDiffusionStock, mapePopulationStep, mapeRecordUse };
}
