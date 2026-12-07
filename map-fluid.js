// owns: fluid workforce substrate — conserved fresh/depleted pools (shared by diffusion, diff-gas,
// and gas), edge walking fatigue, off-town time tiring, active-crew shift burn, rest, hamlet founding
// edit for: walk/time/shift tire and rest rates, advection, spawn threshold; money rides via map-wallets.js

const MAPE_WF_WALK_TIRE = 0.22;     // fresh -> depleted hazard per meadow step (exp decay on distance)
const MAPE_WF_TIME_TIRE = 0.005;    // gentle off-town time tiring (/s), subordinate to walking cost
const MAPE_WF_DIFFUSE = 0.875;
const MAPE_WF_FLOW = 3.6;
const MAPE_WF_GRAD_REF = 0.03;
const MAPE_WF_SHIFT_TIRE = 0.08;    // on-site shift tiring (/s) per active worker in a filled slot
const MAPE_WF_REST = 0.05;
const MAPE_WF_RETURN = 3.6;
const MAPE_WF_REST_GRAD_REF = 0.005;
const MAPE_WF_REST_SIGNAL = 0.9;
const MAPE_WF_REST_DECAY = 0.02;
const MAPE_WF_SPAWN = 10;
const MAPE_WF_SPAWN_VALUE = 0.35;
const MAPE_WF_EPS = 1e-6;
const MAPE_WF_MIGRATION_TIME = 10;
const MAPE_WF_MIGRATION_SHARE = 0.1;
const MAPE_SETTLE_KEEP = 8;
const MAPE_WF_TOWN_REACH = 8;

const mapeFluid = {
	popPrev: null,
	popReady: false
};

function mapeFluidReset() {
	mapeFluid.popReady = false;
}

function mapeFluidCapacity(i) {
	return MAPE_POP_CAP * world.settleValue[i] * landProductivity(i);
}

function mapeFluidFreeSpace(i) {
	const free = mapeFluidCapacity(i) - mape.pop[i];
	return free > 1e-5 ? free : 0;
}

function mapeFluidTrimPool(pool, wallets, deficit) {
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

// Keeps fresh + depleted locked to live resident population without unbounded minting: births add
// fresh workers at their home cell; deaths withdraw locally first, then trim away commuters.
function mapeFluidSyncPop(fresh, depleted) {
	const n = world.n;
	if (!mapeFluid.popPrev || mapeFluid.popPrev.length !== n) {
		mapeFluid.popPrev = new Float64Array(n);
		mapeFluid.popReady = false;
	}
	const prev = mapeFluid.popPrev;
	if (!mapeFluid.popReady) {
		prev.set(mape.pop);
		mapeFluid.popReady = true;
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
	deficit = mapeFluidTrimPool(depleted, mapeWallet.depleted, deficit);
	if (deficit > MAPE_WF_EPS) mapeFluidTrimPool(fresh, mapeWallet.fresh, deficit);
}

// Exponential step depletion yields exact path-cost survival exp(-walkTire * meadowSteps).
// Returns the fraction of `moved` that turned tired so wallets split before touching destination stock.
function mapeFluidTireEdge(dst, moved, c, freshNext, depleted) {
	if (moved <= 0 || c <= 0) return 0;
	const df = freshNext[dst];
	if (df <= 0) return 0;
	const drop = 1 - Math.exp(-MAPE_WF_WALK_TIRE * TRANSPORT_STEP_REF / c);
	const want = moved * drop;
	freshNext[dst] = want < df ? df - want : 0;
	const actual = df - freshNext[dst];
	if (actual <= 0) return 0;
	depleted[dst] += actual;
	mape.fluidTired += actual;
	return actual < moved ? actual / moved : 1;
}

// Fresh pool advects up the workforce pull; when `depleted` is supplied, every accepted edge step
// tires proportionally to terrain-weighted path cost and splits outgoing wallets without mixing.
function mapeFluidAdvect(dt, size, terrain, pull, fresh, freshNext, cond, depleted) {
	const water = TERRAIN.WATER;
	let frac = MAPE_WF_FLOW * tune.walk * dt;
	if (frac > MAPE_STEP_FRAC_MAX) frac = MAPE_STEP_FRAC_MAX;
	freshNext.set(fresh);
	const condR = cond && cond.condR;
	const condD = cond && cond.condD;
	const moved = mapePushMoved;
	for (let y = 0; y < size; y++) {
		const row = y * size;
		for (let x = 0; x < size; x++) {
			const i = row + x;
			const before = freshNext[i];
			if (terrain[i] === water || before <= MAPE_WF_EPS) continue;
			mapePushUpGradient(x, y, i, i, size, pull, freshNext, fresh[i] * frac, MAPE_WF_GRAD_REF, 0, null, mape.wfFlowX[0], mape.wfFlowY[0], true, cond);
			if (depleted && condR && condD) {
				const dL = moved[0] > 0 ? mapeFluidTireEdge(i - 1, moved[0], condR[i - 1], freshNext, depleted) : 0;
				const dR = moved[1] > 0 ? mapeFluidTireEdge(i + 1, moved[1], condR[i], freshNext, depleted) : 0;
				const dU = moved[2] > 0 ? mapeFluidTireEdge(i - size, moved[2], condD[i - size], freshNext, depleted) : 0;
				const dD = moved[3] > 0 ? mapeFluidTireEdge(i + size, moved[3], condD[i], freshNext, depleted) : 0;
				mapeWalletShiftFresh(i, before, size, dL, dR, dU, dD);
			} else {
				mapeWalletShift(mapeWallet.fresh, i, before, size);
			}
		}
	}
	fresh.set(freshNext);
}

// Gentle off-town time tiring keeps lingering commuters cycling home; idle residents waiting in
// settlements stay fresh instead of exhausting themselves at home.
function mapeFluidTireOffTown(dt, fresh, depleted) {
	const drop = 1 - Math.exp(-MAPE_WF_TIME_TIRE * dt);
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

function mapeFluidSpendAt(idx, want, fresh, depleted) {
	const before = fresh[idx];
	if (before <= 0 || want <= 0) return;
	fresh[idx] = want < before ? before - want : 0;
	const actual = before - fresh[idx];
	if (actual <= 0) return;
	depleted[idx] += actual;
	mape.fluidSpent += actual;
	mapeWalletHandOff(idx, actual / before);
}

// Shift depletion runs after mine/factory production and wage billing so arriving crews work before
// tiring, and scales with active crew min(fresh, need) rather than burning empty slots.
function mapeFluidSpendJobs(dt, fresh, depleted) {
	const size = world.size;
	const rate = MAPE_WF_SHIFT_TIRE * dt;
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

// Exhausted workforce spreads like a gas; water blocks it, nothing drains it but settlements.
function mapeDepletedPass(src, dst, size, terrain, mix, cond) {
	const water = TERRAIN.WATER;
	const end = size - 1;
	for (let y = 0; y < size; y++) {
		const row = y * size;
		const innerY = y > 0 && y < end;
		for (let x = 0; x < size; x++) {
			const i = row + x;
			if (terrain[i] === water) {
				dst[i] = 0;
				continue;
			}
			const cur = src[i];
			let delta = 0;
			let cL = 0;
			let cR = 0;
			let cU = 0;
			let cD = 0;
			if (cond) {
				if (x > 0) cL = cond.condR[i - 1];
				if (x < end) cR = cond.condR[i];
				if (y > 0) cU = cond.condD[i - size];
				if (y < end) cD = cond.condD[i];
				if (innerY && x > 0 && x < end) {
					delta = cL * (src[i - 1] - cur) + cR * (src[i + 1] - cur) + cU * (src[i - size] - cur) + cD * (src[i + size] - cur);
				} else {
					if (x > 0) delta += cL * (src[i - 1] - cur);
					if (x < end) delta += cR * (src[i + 1] - cur);
					if (y > 0) delta += cU * (src[i - size] - cur);
					if (y < end) delta += cD * (src[i + size] - cur);
				}
			} else {
				if (innerY && x > 0 && x < end) {
					if (terrain[i - 1] !== water) delta += src[i - 1] - cur;
					if (terrain[i + 1] !== water) delta += src[i + 1] - cur;
					if (terrain[i - size] !== water) delta += src[i - size] - cur;
					if (terrain[i + size] !== water) delta += src[i + size] - cur;
				} else {
					if (x > 0 && terrain[i - 1] !== water) delta += src[i - 1] - cur;
					if (x < end && terrain[i + 1] !== water) delta += src[i + 1] - cur;
					if (y > 0 && terrain[i - size] !== water) delta += src[i - size] - cur;
					if (y < end && terrain[i + size] !== water) delta += src[i + size] - cur;
				}
				cL = x > 0 && terrain[i - 1] !== water ? 1 : 0;
				cR = x < end && terrain[i + 1] !== water ? 1 : 0;
				cU = y > 0 && terrain[i - size] !== water ? 1 : 0;
				cD = y < end && terrain[i + size] !== water ? 1 : 0;
			}
			dst[i] = cur + mix * delta;
			const left = x > 0 ? Math.max(0, cur - src[i - 1]) * mix * cL : 0;
			const right = x < end ? Math.max(0, cur - src[i + 1]) * mix * cR : 0;
			const up = y > 0 ? Math.max(0, cur - src[i - size]) * mix * cU : 0;
			const down = y < end ? Math.max(0, cur - src[i + size]) * mix * cD : 0;
			mapeFluidRecordMove(i, i - 1, left);
			mapeFluidRecordMove(i, i + 1, right);
			mapeFluidRecordMove(i, i - size, up);
			mapeFluidRecordMove(i, i + size, down);
		}
	}
}

// One pass per tick (mix = D · dt ≤ MAPE_MIX_MAX by the units rule, units-and-scales.md), then
// blit back so the caller keeps its buffer identity. Water cells stay 0: the pass writes them.
function mapeFluidDiffuse(dt, size, terrain, depleted, depletedNext, cond) {
	if (dt <= 0) return;
	mapeDepletedPass(depleted, depletedNext, size, terrain, MAPE_WF_DIFFUSE * dt, cond);
	depleted.set(depletedNext);
	mapeWalletDiffuse(size, MAPE_WF_DIFFUSE * dt, cond);
	mapeFluidRecordDiffusionFlow(size, terrain, depleted, cond);
}

// Flow marks read the blended wavefront — where the spread content sits against its neighbours
// is where it travels next tick, so a fresh blob records outward transfer on both flanks.
function mapeFluidRecordDiffusionFlow(size, terrain, src, cond) {
	const water = TERRAIN.WATER;
	const end = size - 1;
	const flowX = mape.wfFlowX[1];
	const flowY = mape.wfFlowY[1];
	for (let y = 0; y < size; y++) {
		const row = y * size;
		for (let x = 0; x < size; x++) {
			const i = row + x;
			const cur = src[i];
			if (cur === 0 || terrain[i] === water) continue;
			const left = x > 0 && terrain[i - 1] !== water ? Math.max(0, cur - src[i - 1]) * (cond ? cond.condR[i - 1] : 1) : 0;
			const right = x < end && terrain[i + 1] !== water ? Math.max(0, cur - src[i + 1]) * (cond ? cond.condR[i] : 1) : 0;
			const up = y > 0 && terrain[i - size] !== water ? Math.max(0, cur - src[i - size]) * (cond ? cond.condD[i - size] : 1) : 0;
			const down = y < end && terrain[i + size] !== water ? Math.max(0, cur - src[i + size]) * (cond ? cond.condD[i] : 1) : 0;
			flowX[i] += right - left;
			flowY[i] += down - up;
		}
	}
}

// Rest pull: settlements with room advertise it; depleted follows this gradient home in
// diffusion and diff-gas modes (pure gas solves a walk-graph rest pull in map-pressure.js).
function mapeFluidRestPull(dt, size, terrain, cond) {
	const pull = mape.wfRestPull;
	const response = 1 - Math.exp(-MAPE_WF_REST_SIGNAL * dt);
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		const target = mapeFluidFreeSpace(i) / MAPE_POP_CAP;
		pull[i] += (target - pull[i]) * response;
	}
	mapeDiffuseSlice(pull, mape.wfRestPullNext, 0, size, terrain, true, MAPE_DIFFUSE, MAPE_WF_REST_DECAY, dt, cond);
}

function mapeFluidAdvectDepleted(dt, size, terrain, depleted, depletedNext, cond) {
	let frac = MAPE_WF_RETURN * tune.walk * dt;
	if (frac > MAPE_STEP_FRAC_MAX) frac = MAPE_STEP_FRAC_MAX;
	depletedNext.set(depleted);
	for (let y = 0; y < size; y++) {
		const row = y * size;
		for (let x = 0; x < size; x++) {
			const i = row + x;
			const before = depletedNext[i];
			if (terrain[i] === TERRAIN.WATER || before <= MAPE_WF_EPS) continue;
			mapePushUpGradient(x, y, i, i, size, mape.wfRestPull, depletedNext, depleted[i] * frac, MAPE_WF_REST_GRAD_REF, 0, null, mape.wfFlowX[1], mape.wfFlowY[1], true, cond);
			mapeWalletShift(mapeWallet.depleted, i, before, size);
		}
	}
	depleted.set(depletedNext);
}

function mapeFluidRest(dt, depleted, fresh) {
	let rested = 0;
	const rate = MAPE_WF_REST * tune.labour * dt;
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		const free = mapeFluidFreeSpace(i);
		if (free <= 0) continue;
		const before = depleted[i];
		const take = Math.min(before, rate * free);
		if (take <= 0) continue;
		mapeWalletBank(i, take / before);
		depleted[i] -= take;
		fresh[i] += take;
		rested += take;
	}
	mape.fluidRested += rested;
}

function mapeFluidRecordMove(src, dst, amount) {
	if (amount <= 0) return;
	if (mapeIsSettlement(src)) mape.wfBalance[src] -= amount;
	if (mapeIsSettlement(dst)) mape.wfBalance[dst] += amount;
}

// Migration is a transfer, never a birth: towns that cannot staff the work they own (vacant
// slots) receive from towns that are staffed up (spare residents), and the map's total population
// does not move. Food decides whether a town grows; only famine and waste shrink it. Raw workforce
// traffic cannot drive this — every town exports fresh effort on its first step and no town
// receives another's export, so outbound traffic is structurally one-sided and would empty a map.
function mapeFluidMigrate(dt) {
	const blend = 1 - Math.exp(-dt / MAPE_WF_MIGRATION_TIME);
	const share = mape.jobSlots > 0 ? MAPE_WF_MIGRATION_SHARE : 0;
	const donors = mape.wfDonor;
	const takers = mape.wfTaker;
	donors.fill(0);
	takers.fill(0);
	let spare = 0;
	let need = 0;
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		const vacant = mape.jobVacant[i];
		const filled = mape.jobFilled[i];
		const room = mapeFluidFreeSpace(i);
		if (vacant > 0) {
			const want = Math.min(vacant, room);
			if (want > 0) { takers[i] = want; need += want; }
		}
		// Residents beyond the work they already staff, and never below the keep floor.
		const excess = mape.pop[i] - filled - MAPE_SETTLE_KEEP;
		if (excess > 0) { donors[i] = excess; spare += excess; }
	}
	if (need <= 0 || spare <= 0 || share <= 0) {
		mape.wfMigration.fill(0);
		return;
	}
	const moved = Math.min(spare, need, spare * share) * dt;
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		const before = mape.pop[i];
		let change = 0;
		if (donors[i] > 0) change -= moved * donors[i] / spare;
		if (takers[i] > 0) change += moved * takers[i] / need;
		if (change === 0) continue;
		let next = before + change;
		// A town never passes its carrying capacity on an influx, and never drops below zero.
		const cap = Math.max(before, mapeFluidCapacity(i));
		if (next > cap) next = cap;
		if (next < 0) next = 0;
		mape.pop[i] = next;
		mape.popDelta += next - before;
	}
	if (mape.jobSlots > 0) {
		for (let k = 0; k < mape.settleCount; k++) {
			const i = mape.settleCells[k];
			const goal = (takers[i] > 0 ? 1 : -1) * moved / Math.max(1e-9, mape.pop[i] + 1);
			const rate = mape.wfMigration[i] + (goal - mape.wfMigration[i]) * blend;
			mape.wfMigration[i] = rate;
		}
	}
	mapeRebuildSettlements();
}

// Re-home resident headcount from existing settlements when founding a hamlet so founding moves
// residents instead of minting new people. Draws surplus above MAPE_SETTLE_MIN first.
function mapeFluidDrawSettlers(want) {
	let surplus = 0;
	for (let k = 0; k < mape.settleCount; k++) {
		const ex = mape.pop[mape.settleCells[k]] - MAPE_SETTLE_MIN;
		if (ex > 0) surplus += ex;
	}
	let moved = 0;
	if (surplus > 0) {
		const draw = Math.min(want, surplus);
		for (let k = 0; k < mape.settleCount; k++) {
			const i = mape.settleCells[k];
			const ex = mape.pop[i] - MAPE_SETTLE_MIN;
			if (ex <= 0) continue;
			const take = draw * (ex / surplus);
			mape.pop[i] -= take;
			moved += take;
		}
	}
	if (moved + MAPE_WF_EPS < want) {
		let total = 0;
		for (let k = 0; k < mape.settleCount; k++) total += mape.pop[mape.settleCells[k]];
		const rem = Math.min(want - moved, total);
		if (total > 0 && rem > 0) {
			for (let k = 0; k < mape.settleCount; k++) {
				const i = mape.settleCells[k];
				const take = rem * (mape.pop[i] / total);
				mape.pop[i] -= take;
				moved += take;
			}
		}
	}
	return moved;
}

// A worked deposit with no town in reach needs people, so tired workers camping there settle into
// a hamlet. Banking and moving depleted -> fresh preserves total worker mass without minting.
function mapeFluidSpawn(depleted, terrain) {
	const best = mapeFluidFindSite(depleted, terrain);
	if (best < 0) return;
	const beforeDep = depleted[best];
	mapeWalletBank(best, MAPE_WF_SPAWN / beforeDep);
	depleted[best] = beforeDep - MAPE_WF_SPAWN;
	mape.wfFresh[best] += beforeDep - depleted[best];
	const x = best % world.size;
	const y = (best / world.size) | 0;
	const beforeGoods = mapeGoodsTotal();
	const drawn = mapeFluidDrawSettlers(MAPE_POP_SEED_MIN);
	const settled = drawn >= MAPE_SETTLE_MIN ? drawn : MAPE_POP_SEED_MIN;
	mapePlaceSettlement(best, settled, true);
	mape.massIn += mapeGoodsTotal() - beforeGoods;
	if (settled > drawn) {
		mape.popDelta += settled - drawn;
		mape.wfFresh[best] += settled - drawn;
	}
	mape.fluidSpawned += 1;
	mapeRebuildSettlements();
	eventsAdd('Workers settle a new hamlet at ' + x + ',' + y + '.');
}

// Only a job site nobody lives near needs a new town; a site inside a town's reach is staffed
// by migration instead.
function mapeFluidFindSite(depleted, terrain) {
	let best = -1;
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const near = mapeFluidNearestTown(mape.mineX[m], mape.mineY[m]);
		if (near < MAPE_WF_TOWN_REACH) continue;
		best = mapeFluidSiteNear(depleted, terrain, best, mape.mineX[m], mape.mineY[m], MAPE_WF_TOWN_REACH);
	}
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] !== MAPE_FACTORY_STATE.ACTIVE) continue;
		if (mapeFluidNearestTown(mape.factoryX[f], mape.factoryY[f]) < MAPE_WF_TOWN_REACH) continue;
		best = mapeFluidSiteNear(depleted, terrain, best, mape.factoryX[f], mape.factoryY[f], MAPE_WF_TOWN_REACH);
	}
	return best;
}

function mapeFluidNearestTown(x, y) {
	const size = world.size;
	let best = Infinity;
	for (let k = 0; k < mape.settleCount; k++) {
		const idx = mape.settleCells[k];
		const dx = (idx % size) - x;
		const dy = ((idx / size) | 0) - y;
		const d = dx * dx + dy * dy;
		if (d < best) best = d;
	}
	return Math.sqrt(best);
}

function mapeFluidSiteNear(depleted, terrain, best, x, y, reach) {
	const size = world.size;
	let pick = best;
	let bestPool = best < 0 ? MAPE_WF_SPAWN : depleted[best];
	for (let dy = -reach; dy <= reach; dy++) {
		for (let dx = -reach; dx <= reach; dx++) {
			if (dx * dx + dy * dy > reach * reach) continue;
			const idx = (y + dy) * size + x + dx;
			if (idx < 0 || idx >= world.n) continue;
			if (mape.pop[idx] > 0 || terrain[idx] === TERRAIN.WATER || mapeIsIndustry(idx)) continue;
			if (world.settleValue[idx] < MAPE_WF_SPAWN_VALUE) continue;
			const pool = depleted[idx];
			if (pool <= bestPool) continue;
			pick = idx;
			bestPool = pool;
		}
	}
	return pick;
}

// Shared conserved-pool step for diffusion, diff-gas (diffuseDepleted = true), and pure gas
// (diffuseDepleted = false, which solves walk-graph rest pulls in map-pressure.js).
// Active-crew shift tiring runs after production and wage billing in mapeDiffusionTick.
function mapeFluidStep(dt, diffuseDepleted = true) {
	const size = world.size;
	const terrain = world.terrain;
	const fresh = mape.wfFresh;
	const depleted = mape.wfDepleted;
	mape.wfBalance.fill(0);
	mapeFluidSyncPop(fresh, depleted);
	mapeFluidAdvect(dt, size, terrain, mape.workforce, fresh, mape.wfFreshNext, transport, depleted);
	mapeFluidTireOffTown(dt, fresh, depleted);
	if (diffuseDepleted) mapeFluidRestPull(dt, size, terrain, transport);
	mapeFluidAdvectDepleted(dt, size, terrain, depleted, mape.wfDepletedNext, transport);
	if (diffuseDepleted) mapeFluidDiffuse(dt, size, terrain, depleted, mape.wfDepletedNext, transport);
	mapeFluidRest(dt, depleted, fresh);
	mapeFluidMigrate(dt);
	mapeFluidSpawn(depleted, terrain);
	if (mapeFluid.popReady) mapeFluid.popPrev.set(mape.pop);
	mapeWalletSweep();
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeFluid, mapeFluidReset, mapeFluidSyncPop, mapeFluidAdvect, mapeFluidTireOffTown, mapeFluidSpendJobs,
		mapeFluidStep, MAPE_WF_WALK_TIRE, MAPE_WF_TIME_TIRE, MAPE_WF_SHIFT_TIRE, MAPE_WF_REST, MAPE_WF_RETURN,
		MAPE_WF_SPAWN, MAPE_WF_SPAWN_VALUE
	};
}
