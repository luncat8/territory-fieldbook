// owns: per-facility queue capacity, diffusion admission limits and metered household service
// edit for: shared intake attributes and room law used by item transports

const MAPE_INTAKE_SERVICE_SEC = 0.1;
// Parcels need a finite depot: an unmetered buyer holds this much of its own use, the rest passes on.
const MAPE_INTAKE_PARCEL_SEC = 8;

function mapeIntakeRate(r, idx) {
	if (!mapeIsIndustry(idx)) return r === MAPE_RES.IRON ? 0 : mape.pop[idx] * (r === MAPE_RES.LOGS ? MAPE_NEED_LOGS : mapePopulationRate(r));
	const m = mapeMineAt(idx % world.size, (idx / world.size) | 0);
	if (m >= 0 && mape.mineRes[m] === MAPE_MINE_GOLD) return r === MAPE_RES.LOGS && mapeMineActive(m) ? MAPE_GOLD_WOOD_RATE * tune.gold : 0;
	const f = mapeFactoryAt(idx % world.size, (idx / world.size) | 0);
	if (f < 0) return 0;
	const state = mape.factoryState[f];
	const kind = mape.factoryKind[f];
	if (state === MAPE_FACTORY_STATE.BUILDING) return r === MAPE_RES.LOGS ? MAPE_BUILD_WOOD_RATE : 0;
	if (kind === MAPE_FACTORY_KIND.GENERAL) return r === MAPE_RES.COAL ? MAPE_FACTORY_COAL : r === MAPE_RES.IRON ? MAPE_FACTORY_IRON : 0;
	return r === MAPE_RES.LOGS && (kind === MAPE_FACTORY_KIND.CHARCOAL || kind === MAPE_FACTORY_KIND.WOOD) ? MAPE_FORESTRY_INPUT : 0;
}

// Unconfigured depots are unmetered; configured facilities share one room law across item modes.
function mapeIntakeCapacity(r, idx) {
	const seconds = mape.intakeSeconds[idx];
	return seconds > 0 && (mapeIsSettlement(idx) || mapeIsIndustry(idx)) ? mapeIntakeRate(r, idx) * seconds : Infinity;
}

function mapeIntakeRoom(r, idx) {
	const seconds = mape.intakeSeconds[idx] > 0 ? mape.intakeSeconds[idx] : MAPE_INTAKE_PARCEL_SEC;
	return mapeIntakeRate(r, idx) * seconds - mape.goods[r * world.n + idx];
}

function mapePrepareIntake() {
	mape.intakeLimits.fill(Infinity);
	let count = 0;
	for (let i = 0; i < world.n; i++) {
		if (mape.intakeSeconds[i] <= 0) continue;
		count++;
		for (let r = 0; r < MAPE_RES.CO2; r++) mape.intakeLimits[r * world.n + i] = mapeIntakeCapacity(r, i);
	}
	return count;
}

function mapeIntakeUse(r, idx, amount, dt) {
	if (mape.intakeSeconds[idx] > 0) {
		const ready = mape.goods[r * world.n + idx] * (1 - Math.exp(-dt / MAPE_INTAKE_SERVICE_SEC));
		amount = Math.min(amount, ready);
	}
	mapeUseLocalStock(r, idx, amount);
}

if (typeof module !== 'undefined') {
	module.exports = { mapeIntakeRate, mapeIntakeCapacity, mapeIntakeRoom, MAPE_INTAKE_PARCEL_SEC, mapePrepareIntake, mapeIntakeUse, MAPE_INTAKE_SERVICE_SEC };
}

