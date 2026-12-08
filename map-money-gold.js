// owns: gold money substrate — conserved gold purses, optimizing buy bids, price diffusion, wages, taxes, the
// four-stream bill waterfall and coin flow; gold-mine timber pricing and receipts live in map-money-timber.js
// edit for: bid calibration, living-tax recirculation, payment speed and per-cell gold books
'use strict';

// Gold is conserved across bills, wages and taxes, and only player trade crosses the map edge.
// Firms and towns bid a margin-preserving share of marginal value, bids diffuse and decay over
// land, and coin payments climb sellers' asks.
const GOLD_PURSE_SEC = 15, GOLD_WORKER_SEC = 10, GOLD_RESERVE_SEC = 4;
const GOLD_INPUT_SHARE = 0.65, GOLD_COAL_COMFORT = 0.2, GOLD_GOODS_COMFORT = 0.8;
const GOLD_TOWN_COAL_NEED = 0.02, GOLD_TOWN_GOODS_NEED = 0.03;
const GOLD_DIFFUSE = 15, GOLD_DECAY = 0.08, GOLD_NEED_RESPONSE = 2;
const GOLD_FLOW_RATE = 7, GOLD_GRADIENT_KNEE = 0.006, GOLD_STEERING = 1 / 60 / (0.18 + 1 / 60);
const GOLD_MINE_LABOR = 0.25, GOLD_FACTORY_LABOR = 0.25, GOLD_FACTORY_YIELD = 1;
const GOLD_BUY_FLOOR = 0.4, GOLD_HIRE_FLOOR = 0.35, GOLD_HIRE_MAX = 1.5;
const GOLD_ASK_LEVEL = 1, GOLD_PAYOUT_RATE = 1;
// Timber is a bought input (B2 G2): a mine pays logs/s × priceWood to the sawmill that felled them,
// so PAY_WOOD is the channel that funds the last of the four commercial chains.
const GOLD_MINE_WOOD = 0.12, GOLD_WOOD_BUFFER_SEC = 12;
const GOLD_PAY_COAL = 0, GOLD_PAY_GOODS = 1, GOLD_PAY_WAGE = 2, GOLD_PAY_WOOD = 3, GOLD_STREAMS = 4, GOLD_DEGREE = 8;
const GOLD_PAY_ORDER = [GOLD_PAY_WAGE, GOLD_PAY_WOOD, GOLD_PAY_COAL, GOLD_PAY_GOODS];
const GOLD_DX = new Int8Array([1, 0, -1, 0, 1, -1, -1, 1]);
const GOLD_DY = new Int8Array([0, 1, 0, -1, 1, 1, -1, -1]);

const mapeGold = {
	actors: null, actorCells: null, actorCount: 0,
	neighbors: null, landCells: null, landCount: 0,
	innerCells: null, innerCount: 0, coastCells: null, coastCount: 0, terrainGen: -1, askTick: 0,
	purse: null, workerPurse: null,
	coin: null, owed: null, ask: null, nextAsk: null, askMax: null,
	priceCoal: null, priceGoods: null, priceLabor: null, priceWood: null,
	nextPriceCoal: null, nextPriceGoods: null, nextPriceLabor: null, nextPriceWood: null,
	scale: null, taxMult: null, scratch: null,
	woodPaid: null, woodSellers: 0,
	seeded: 0, mined: 0, settled: 0, wages: 0, taxes: 0, woodBilled: 0,
	mineRate: 0, wageRate: 0, taxRate: 0
};

function mapeGoldBuildNeighbors(out, landCells) {
	const size = world.size, n = world.n, terrain = world.terrain, water = TERRAIN.WATER;
	const inner = mapeGold.innerCells, coast = mapeGold.coastCells;
	out.fill(-1);
	let count = 0, ic = 0, cc = 0;
	for (let i = 0; i < n; i++) {
		if (terrain[i] === water) continue;
		landCells[count++] = i;
		const x = i % size, y = (i / size) | 0;
		let all = true;
		for (let k = 0; k < GOLD_DEGREE; k++) {
			const nx = x + GOLD_DX[k], ny = y + GOLD_DY[k];
			if (nx < 0 || ny < 0 || nx >= size || ny >= size) { all = false; continue; }
			const ni = ny * size + nx;
			if (terrain[ni] === water) { all = false; continue; }
			out[i * GOLD_DEGREE + k] = ni;
		}
		if (all) inner[ic++] = i;
		else coast[cc++] = i;
	}
	mapeGold.landCount = count;
	mapeGold.innerCount = ic;
	mapeGold.coastCount = cc;
	mapeGold.terrainGen = typeof transport !== 'undefined' ? transport.gen : 0;
}

function mapeGoldEnsureTerrain() {
	if (typeof transport !== 'undefined' && mapeGold.terrainGen !== transport.gen) {
		mapeGoldBuildNeighbors(mapeGold.neighbors, mapeGold.landCells);
	}
}

function makeGoldScratch(buyers) {
	return { buyers, delta: new Float64Array(world.n), headX: new Float32Array(world.n), headY: new Float32Array(world.n) };
}

function clearGoldScratch(scratch) {
	scratch.delta.fill(0); scratch.headX.fill(0); scratch.headY.fill(0);
}

function mapeGoldPrepare() {
	const n = world.n;
	if (mapeGold.actors && mapeGold.actors.length === n) return;
	mapeGold.actors = new Uint8Array(n); mapeGold.actorCells = new Int32Array(n);
	mapeGold.neighbors = new Int16Array(n * GOLD_DEGREE);
	mapeGold.landCells = new Int32Array(n); mapeGold.innerCells = new Int32Array(n); mapeGold.coastCells = new Int32Array(n);
	mapeGoldBuildNeighbors(mapeGold.neighbors, mapeGold.landCells);
	mapeGold.purse = new Float64Array(n); mapeGold.workerPurse = new Float64Array(n);
	mapeGold.coin = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
	mapeGold.owed = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
	mapeGold.ask = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
	mapeGold.nextAsk = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
	mapeGold.askMax = new Float32Array(GOLD_STREAMS);
	mapeGold.priceCoal = new Float32Array(n); mapeGold.nextPriceCoal = new Float32Array(n);
	mapeGold.priceGoods = new Float32Array(n); mapeGold.nextPriceGoods = new Float32Array(n);
	mapeGold.priceLabor = new Float32Array(n); mapeGold.nextPriceLabor = new Float32Array(n);
	mapeGold.priceWood = new Float32Array(n); mapeGold.nextPriceWood = new Float32Array(n);
	mapeGold.scale = new Float32Array(n); mapeGold.taxMult = new Float32Array(n);
	mapeGold.woodPaid = new Float32Array(n);
	mapeGold.scratch = [makeGoldScratch(1 << 1), makeGoldScratch(1 << 2), makeGoldScratch(1 << 3), makeGoldScratch(1 << 2)];
	mapeWalletPrepare();
}

function mapeGoldReset() {
	mapeGoldBuildNeighbors(mapeGold.neighbors, mapeGold.landCells);
	mapeGold.actors.fill(0); mapeGold.actorCount = 0;
	mapeGold.purse.fill(0); mapeGold.workerPurse.fill(0);
	mapeGold.woodPaid.fill(0);
	mapeGold.woodSellers = 0;
	for (let s = 0; s < GOLD_STREAMS; s++) {
		mapeGold.coin[s].fill(0); mapeGold.owed[s].fill(0); mapeGold.ask[s].fill(0);
		clearGoldScratch(mapeGold.scratch[s]);
	}
	mapeGold.askMax.fill(0); mapeGold.askTick = 0;
	mapeGold.priceCoal.fill(0); mapeGold.priceGoods.fill(0); mapeGold.priceLabor.fill(0); mapeGold.priceWood.fill(0);
	mapeGold.nextPriceCoal.fill(0); mapeGold.nextPriceGoods.fill(0); mapeGold.nextPriceLabor.fill(0); mapeGold.nextPriceWood.fill(0);
	mapeGold.scale.fill(0); mapeGold.taxMult.fill(0);
	mapeGold.seeded = mapeGold.mined = mapeGold.settled = mapeGold.wages = mapeGold.taxes = mapeGold.woodBilled = 0;
	mapeGold.mineRate = mapeGold.wageRate = mapeGold.taxRate = 0;
	mapeWalletReset();
}

function mapeGoldReady() {
	return Boolean(mapeGold.purse);
}

function goldHasNotes() {
	return typeof mapeKernelHasNotes === 'function' && mapeKernelHasNotes();
}

// Per-cell actor map and compact actor index list from the game's settlements and industry sites.
function mapeGoldSyncActors() {
	const actors = mapeGold.actors, list = mapeGold.actorCells, prevCount = mapeGold.actorCount;
	for (let k = 0; k < prevCount; k++) actors[list[k]] = 0;
	let count = 0;
	const size = world.size;
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		if (!actors[i]) list[count++] = i;
		actors[i] = 3;
	}
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const i = mape.mineY[m] * size + mape.mineX[m];
		if (!actors[i]) list[count++] = i;
		actors[i] = 1;
	}
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE) continue;
		const i = mape.factoryY[f] * size + mape.factoryX[f];
		if (!actors[i]) list[count++] = i;
		actors[i] = 2;
	}
	mapeGold.actorCount = count;
}

function optimalBid(value, stock, target, cool, suppress) {
	if (value <= 0 || target <= 0 || !Number.isFinite(cool)) return 0;
	const need = suppress ? Math.max(0, 1 - stock / target) : 1;
	return GOLD_INPUT_SHARE * value * need / cool;
}

function mapeGoldUnitScale() {
	if (typeof mapeMoneyUnitScale === 'function') return mapeMoneyUnitScale();
	let pop = mape.totalPop || 0;
	if (pop <= 0) for (let i = 0; i < world.n; i++) pop += mape.pop[i];
	const gold = mapeGold.seeded + mapeGold.mined;
	return gold > 0 ? gold / Math.max(1, pop) : 1;
}

function mapeGoldEps() {
	const supply = mapeMoney.initial !== undefined ? mapeMoney.initial + (mapeMoney.minted || 0) : mapeGold.seeded + mapeGold.mined;
	const notes = goldHasNotes() ? mapeKernelActiveNotes() : 0;
	return Math.max(1e-30, Math.max(supply, notes) * 1e-12);
}

function mapeGoldOwed(i) {
	return mapeGold.owed[GOLD_PAY_COAL][i] + mapeGold.owed[GOLD_PAY_GOODS][i] + mapeGold.owed[GOLD_PAY_WAGE][i] + mapeGold.owed[GOLD_PAY_WOOD][i];
}

function mapeGoldTownSpend(i) {
	const notes = goldHasNotes() ? mapeKernelTownPurseNotes(i) + mapeKernelTownWalletNotes(i) : 0;
	return Math.max(0, mapeGold.purse[i] + notes - mapeGoldOwed(i));
}

// Unit-relative town tax base: reads resident gold and accepted notes, and during an active credit
// bootstrap emits a cooled discovery frame until the first notes arrive at the settlement.
function mapeGoldTownTax(i) {
	const mult = mapeGold.taxMult[i] || 1;
	const pop = Math.max(1, mape.pop[i]);
	const hasNotes = goldHasNotes();
	const notes = hasNotes ? mapeKernelTownWalletNotes(i) : 0;
	let wallet = mapeGold.workerPurse[i] + notes;
	if (wallet <= 0 && hasNotes && mapeKernelCreditDiscovery(i)) {
		if (mapeGold.purse[i] + mapeKernelTownPurseNotes(i) <= 0) wallet = pop * 0.2 * mapeGoldUnitScale();
	}
	const walletFlow = (wallet / GOLD_WORKER_SEC) / pop;
	const purseFlow = mapeGoldTownSpend(i) / (GOLD_INPUT_SHARE * GOLD_PURSE_SEC * pop);
	return Math.max(walletFlow, purseFlow) * mult;
}

function mapeGoldCreditCool(i, budget) {
	const owed = mapeGoldOwed(i);
	if (owed <= 0) return 1;
	return budget > 0 ? 1 + owed / budget : Infinity;
}

function mapeGoldTownCool(i, budget) {
	const spend = mapeGoldTownSpend(i);
	if (spend <= 0) return goldHasNotes() && mapeKernelCreditDiscovery(i) ? 6 : Infinity;
	if (budget <= 0) return 1;
	return (spend >= budget ? 1 : budget / spend) * mapeGoldCreditCool(i, budget);
}

function mapeGoldTownGoodsBid(i) {
	const tax = mapeGoldTownTax(i);
	const cool = mapeGoldTownCool(i, GOLD_INPUT_SHARE * tax * mape.pop[i] * GOLD_PURSE_SEC);
	return optimalBid((GOLD_GOODS_COMFORT / GOLD_TOWN_GOODS_NEED) * tax, 0, 1, cool, false);
}

function mapeGoldTownCoalBid(i) {
	const tax = mapeGoldTownTax(i);
	const cool = mapeGoldTownCool(i, GOLD_INPUT_SHARE * tax * mape.pop[i] * GOLD_PURSE_SEC);
	return optimalBid((GOLD_COAL_COMFORT / GOLD_TOWN_COAL_NEED) * tax, 0, 1, cool, false);
}

function mapeGoldFactoryCoalBid(i) {
	const out = mapeGold.priceGoods[i];
	const wageCost = mapeGold.priceLabor[i] * GOLD_FACTORY_LABOR * GOLD_FACTORY_YIELD;
	const cool = mapeGoldCreditCool(i, GOLD_INPUT_SHARE * out * 0.34 * GOLD_PURSE_SEC);
	return optimalBid(Math.max(0, out * GOLD_FACTORY_YIELD - wageCost), 0, 1, cool, false);
}

function mapeGoldFactoryLaborBid(i) {
	const out = mapeGold.priceGoods[i];
	const coalCost = mapeGold.priceCoal[i] / GOLD_FACTORY_YIELD;
	const cool = mapeGoldCreditCool(i, GOLD_INPUT_SHARE * out * 0.34 * GOLD_PURSE_SEC);
	return optimalBid(Math.max(0, (out - coalCost) / GOLD_FACTORY_LABOR), 0, 1, cool, false);
}

function mapeGoldIsGoldMine(i) {
	const m = mapeMineAt(i % world.size, (i / world.size) | 0);
	return m >= 0 && mape.mineRes[m] === MAPE_MINE_GOLD;
}

function mapeGoldMineLaborBid(i) {
	// A gram of gold is worth a gram (prototype outPrice 1); coal mines bid from the coal price.
	const out = mapeGoldIsGoldMine(i) ? 1 : mapeGold.priceCoal[i];
	const cool = mapeGoldCreditCool(i, GOLD_INPUT_SHARE * out * 0.34 * GOLD_PURSE_SEC);
	return optimalBid(out / GOLD_MINE_LABOR, 0, 1, cool, false);
}

// The only new-gold source (draft/economy-money-bank.md): finite deposit becomes owned mine gold.
// Credit owners directly, including the final dig when depletion makes the mine inactive.
function mapeGoldDig(idx, amount) {
	if (amount <= 0) return;
	const m = mapeMineAt(idx % world.size, (idx / world.size) | 0);
	const owner = mapeKernelHasOwners() && m >= 0 ? mapeKernel.mineOwner[m] : -1;
	if (owner > 0) mapeKernel.ownerCash[owner] += amount;
	else mapeGold.purse[idx] += amount;
	mapeGold.mined += amount;
	mapeMoney.minted += amount;
}

function goldDiffuseSlice(field, next) {
	const kDiff = (1 / 60) * (GOLD_DIFFUSE / 6), kKeep = 1 - (1 / 60) * GOLD_DECAY;
	const size = world.size, s1 = size + 1, s2 = size - 1;
	const inner = mapeGold.innerCells, ic = mapeGold.innerCount;
	const coast = mapeGold.coastCells, cc = mapeGold.coastCount, neighbors = mapeGold.neighbors;
	for (let idx = 0; idx < ic; idx++) {
		const i = inner[idx], h = field[i];
		const lap = 4 * (field[i + 1] + field[i - 1] + field[i + size] + field[i - size]) +
			field[i + s1] + field[i - s1] + field[i + s2] + field[i - s2] - 20 * h;
		const raw = h * kKeep + kDiff * lap;
		next[i] = raw > 0 ? raw : 0;
	}
	for (let idx = 0; idx < cc; idx++) {
		const i = coast[idx], h = field[i], b = i << 3;
		const n0 = neighbors[b], n1 = neighbors[b + 1], n2 = neighbors[b + 2], n3 = neighbors[b + 3];
		const n4 = neighbors[b + 4], n5 = neighbors[b + 5], n6 = neighbors[b + 6], n7 = neighbors[b + 7];
		let lap = 0;
		if (n0 >= 0) lap += 4 * (field[n0] - h);
		if (n1 >= 0) lap += 4 * (field[n1] - h);
		if (n2 >= 0) lap += 4 * (field[n2] - h);
		if (n3 >= 0) lap += 4 * (field[n3] - h);
		if (n4 >= 0) lap += field[n4] - h;
		if (n5 >= 0) lap += field[n5] - h;
		if (n6 >= 0) lap += field[n6] - h;
		if (n7 >= 0) lap += field[n7] - h;
		const raw = h * kKeep + kDiff * lap;
		next[i] = raw > 0 ? raw : 0;
	}
}

function goldRelaxBid(field, next, i, bid) {
	const here = field[i], ambient = next[i];
	const relaxed = here + (1 / 60) * GOLD_NEED_RESPONSE * (bid - here);
	const v = ambient > here && ambient > relaxed ? ambient : relaxed;
	next[i] = v;
	return v;
}

function mapeGoldUpdateFields(withAsks) {
	mapeGoldEnsureTerrain();
	const actors = mapeGold.actors, actorList = mapeGold.actorCells, actorCount = mapeGold.actorCount, pop = mape.pop;
	const pc = mapeGold.priceCoal, pg = mapeGold.priceGoods, pl = mapeGold.priceLabor, pw = mapeGold.priceWood;
	const npc = mapeGold.nextPriceCoal, npg = mapeGold.nextPriceGoods, npl = mapeGold.nextPriceLabor, npw = mapeGold.nextPriceWood;
	goldDiffuseSlice(pc, npc);
	goldDiffuseSlice(pg, npg);
	goldDiffuseSlice(pl, npl);
	goldDiffuseSlice(pw, npw);
	let has1 = false, has2 = false, has3 = false;
	for (let k = 0; k < actorCount; k++) {
		const i = actorList[k], a = actors[i];
		if (a === 3) {
			has3 = true;
			goldRelaxBid(pc, npc, i, mapeGoldTownCoalBid(i));
			goldRelaxBid(pg, npg, i, mapeGoldTownGoodsBid(i));
		} else if (a === 2) {
			has2 = true;
			goldRelaxBid(pc, npc, i, mapeGoldFactoryCoalBid(i));
			goldRelaxBid(pl, npl, i, mapeGoldFactoryLaborBid(i));
		} else if (a === 1) {
			has1 = true;
			goldRelaxBid(pl, npl, i, mapeGoldMineLaborBid(i));
			goldRelaxBid(pw, npw, i, mapeGoldMineWoodBid(i));
		}
	}
	mapeGold.priceCoal = npc; mapeGold.nextPriceCoal = pc;
	mapeGold.priceGoods = npg; mapeGold.nextPriceGoods = pg;
	mapeGold.priceLabor = npl; mapeGold.nextPriceLabor = pl;
	mapeGold.priceWood = npw; mapeGold.nextPriceWood = pw;
	if (!withAsks) return;
	mapeGold.askTick ^= 1;
	if (!mapeGold.askTick && mapeGold.askMax[GOLD_PAY_WAGE] > 0) return;
	for (let s = 0; s < GOLD_STREAMS; s++) {
		const has = goldAskSource(s, has1, has2, has3);
		if (!has && mapeGold.askMax[s] <= 0) continue;
		const ask = mapeGold.ask[s], next = mapeGold.nextAsk[s];
		goldDiffuseSlice(ask, next);
		let peak = mapeGold.askMax[s] * 0.98;
		if (has) {
			for (let k = 0; k < actorCount; k++) {
				const i = actorList[k];
				if (!goldAskReceiver(s, actors[i])) continue;
				const level = s === GOLD_PAY_WAGE && actors[i] === 3 ? GOLD_ASK_LEVEL * (pop[i] / 10) : GOLD_ASK_LEVEL;
				const v = goldRelaxBid(ask, next, i, level);
				if (v > peak) peak = v;
			}
		}
		mapeGold.askMax[s] = peak > 1e-12 ? peak : 0;
		mapeGold.ask[s] = next; mapeGold.nextAsk[s] = ask;
	}
	// Timber ask has a seller only while a sawmill stands and has felled logs onto the map.
	let sellers = 0;
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE) continue;
		if (mape.factoryKind[f] === MAPE_FACTORY_KIND.SAWMILL) sellers++;
	}
	mapeGold.woodSellers = sellers;
}

// Who sells into each stream: coal from mines, goods from factories, labour from towns, timber
// from sawmills that have felled logs onto the map.
function goldAskSource(s, hasMines, hasFactories, hasTowns) {
	if (s === GOLD_PAY_COAL) return hasMines;
	if (s === GOLD_PAY_GOODS) return hasFactories;
	if (s === GOLD_PAY_WAGE) return hasTowns;
	return mapeGold.woodSellers > 0;
}

function goldAskReceiver(s, actor) {
	if (s === GOLD_PAY_COAL) return actor === 1 || actor === 2;
	if (s === GOLD_PAY_GOODS) return actor === 3;
	if (s === GOLD_PAY_WAGE) return actor === 3;
	return actor === 1;
}

// Particle items pay at admission (map-money-sales.js), so only wages are billed here then.
function mapeGoldBill(dt) {
	const size = world.size;
	const items = mape.itemFlow === 'diffusion';
	const settleCount = items ? mape.settleCount : 0, settleCells = mape.settleCells;
	for (let k = 0; k < settleCount; k++) {
		const i = settleCells[k];
		const coal = mape.usedCoal[i] * mapeGold.priceCoal[i];
		const goods = mape.usedGoods[i] * mapeGold.priceGoods[i];
		if (coal > 0) mapeGold.owed[GOLD_PAY_COAL][i] += coal;
		if (goods > 0) mapeGold.owed[GOLD_PAY_GOODS][i] += goods;
	}
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE) continue;
		const i = mape.factoryY[f] * size + mape.factoryX[f];
		const coal = items ? mape.factoryCoal[f] * dt * mapeGold.priceCoal[i] : 0;
		if (coal > 0) mapeGold.owed[GOLD_PAY_COAL][i] += coal;
		const wage = mapeWorkPresent(i) * mapeGold.priceLabor[i] * dt;
		if (wage > 0) mapeGold.owed[GOLD_PAY_WAGE][i] += wage;
	}
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const i = mape.mineY[m] * size + mape.mineX[m];
		const wage = mapeWorkPresent(i) * mapeGold.priceLabor[i] * dt;
		if (wage > 0) mapeGold.owed[GOLD_PAY_WAGE][i] += wage;
		if (mape.mineRes[m] !== MAPE_MINE_GOLD) continue;
		// Timber is bought, not free: the logs this shaft burns are billed to its owner at the
		// price the mine itself was willing to pay (see mapeGoldMineWoodBid).
		const wood = mapeGoldWoodBurn(m, i) * dt;
		if (wood <= 0) continue;
		const bill = wood * mapeGoldWoodAsk(i);
		mapeGold.owed[GOLD_PAY_WOOD][i] += bill;
		mapeGold.woodBilled += bill;
	}
}

// Supplied settlements recycle resident wages into municipal treasuries proportional to comfort;
// cooling above 2.5x reserve keeps flush vaults from draining resident wallets.
function mapeGoldCollectTax(i, dt) {
	if (!mape.satCoal || !mape.satGoods) return;
	const comfort = Math.min(1, GOLD_COAL_COMFORT * mape.satCoal[i] + GOLD_GOODS_COMFORT * mape.satGoods[i]);
	if (comfort <= 0) return;
	const mult = mapeGold.taxMult[i] || 1;
	const reserve = GOLD_INPUT_SHARE * (mapeGold.workerPurse[i] / GOLD_WORKER_SEC) * mult * GOLD_PURSE_SEC;
	const cool = reserve > 0 && mapeGold.purse[i] > 2.5 * reserve ? 1 / (1 + 0.55 * (mapeGold.purse[i] / reserve - 2.5)) : 1;
	const share = Math.min(0.5, (1 - Math.exp(-dt / GOLD_WORKER_SEC)) * mult * cool) * comfort;
	const tax = mapeGold.workerPurse[i] * share;
	mapeGold.workerPurse[i] -= tax;
	mapeGold.purse[i] += tax;
	mapeGold.taxes += tax;
	if (goldHasNotes()) mapeKernelCollectNoteTax(i, share);
}

function mapeGoldPaySurplus(i, actor) {
	const unitRate = 0.34 * (mapeGold.scale[i] || 1);
	const costRate = actor === 2
		? (mapeGold.priceCoal[i] / GOLD_FACTORY_YIELD + mapeGold.priceLabor[i] * GOLD_FACTORY_LABOR) * unitRate
		: mapeGold.priceLabor[i] * unitRate * GOLD_MINE_LABOR;
	const payout = Math.max(0, mapeGold.purse[i] - costRate * GOLD_RESERVE_SEC) * (1 - Math.exp(-(1 / 60) * GOLD_PAYOUT_RATE));
	if (payout <= 0) return;
	mapeGold.purse[i] -= payout;
	mapeGold.coin[GOLD_PAY_WAGE][i] += payout;
	mapeGold.wages += payout;
}

// Diffusion workers take their pay into carried wallets on site; particle walkers take it into
// carried gold. With no crew present the wage coin streams to the towns instead.
function mapeGoldPayCrew(i) {
	const wage = mapeGold.coin[GOLD_PAY_WAGE][i];
	if (wage <= 0) return;
	if (mapeWalletOn()) {
		if (mapeWalletDeliver(i, 0, wage)) mapeGold.coin[GOLD_PAY_WAGE][i] = 0;
	} else if (mapeWorkersDeliverWage(i, wage)) mapeGold.coin[GOLD_PAY_WAGE][i] = 0;
}

// Wallet crossings happen in the workforce step, outside the money step's view refresh, so the
// cash and transit views move with the gold (same rule as mapeGoldPlayer).
function mapeGoldCreditResidents(i, gold) {
	mapeGold.workerPurse[i] += gold;
	mape.money[i] += gold;
}

function mapeGoldRemitWage(i, gold) {
	mapeGold.coin[GOLD_PAY_WAGE][i] += gold;
	mapeMoney.pay[world.n + i] += gold;
}

// The wood stream's coin is escrow in transit, not the mine's own money: hand it to the seller
// straight after the waterfall so the mine never holds the sawmill's payment.
function mapeGoldSettle(dt) {
	const actors = mapeGold.actors, list = mapeGold.actorCells, count = mapeGold.actorCount;
	for (let k = 0; k < count; k++) {
		const i = list[k];
		const a = actors[i];
		if (!a) continue;
		const recv = a === 3 ? GOLD_PAY_WAGE : a === 2 ? GOLD_PAY_GOODS : GOLD_PAY_COAL;
		if (mapeGold.coin[recv][i] > 0) {
			if (a === 3) mapeGold.workerPurse[i] += mapeGold.coin[recv][i];
			else mapeGold.purse[i] += mapeGold.coin[recv][i];
			mapeGold.coin[recv][i] = 0;
		}
		if (a === 1 && mapeGold.coin[GOLD_PAY_WOOD][i] > 0) {
			mapeGold.purse[i] += mapeGold.coin[GOLD_PAY_WOOD][i];
			mapeGold.coin[GOLD_PAY_WOOD][i] = 0;
			mapeGold.woodPaid[i] = 0;
		}
		if (a === 3) mapeGoldCollectTax(i, dt);
		const owed = mapeGoldOwed(i);
		if (owed > 0 && mapeGold.purse[i] > 0) {
			// Waterfall order (plan M.1): earned wages first, then the timber that keeps the next
			// shift digging, then input bills. Cash is committed in that order rather than shared
			// pro rata, so a short purse pays its crew instead of thinning out across everything.
		for (const s of GOLD_PAY_ORDER) {
			const pay = Math.min(mapeGold.purse[i], mapeGold.owed[s][i]);
			mapeGold.purse[i] = Math.max(0, mapeGold.purse[i] - pay);
			mapeGold.owed[s][i] = Math.max(0, mapeGold.owed[s][i] - pay);
			mapeGold.coin[s][i] += pay;
			mapeGold.settled += pay;
			if (s === GOLD_PAY_WAGE) mapeGold.wages += pay;
		}
		}
		if (a === 3) continue;
		mapeGoldPaySurplus(i, a);
		mapeGoldPayCrew(i);
	}
	for (let k = 0; k < count; k++) mapeGoldReceiveWood(list[k]);
}

function mapeGoldTransport(scratch, stock, price, rateScale = 1) {
	const eps = mapeGoldEps(), dust = mapeGoldUnitScale() * 2e-3, invD = Math.SQRT1_2;
	const flowStep = GOLD_FLOW_RATE * (1 / 60) * rateScale;
	const land = mapeGold.landCells, landCount = mapeGold.landCount;
	const neighbors = mapeGold.neighbors, actors = mapeGold.actors;
	const { delta, buyers, headX, headY } = scratch;
	let moved = false;
	for (let idx = 0; idx < landCount; idx++) {
		const i = land[idx], s = stock[i];
		if (s <= eps || (buyers & (1 << actors[i]))) continue;
		const b = i << 3, here = price[i];
		const n0 = neighbors[b], n1 = neighbors[b + 1], n2 = neighbors[b + 2], n3 = neighbors[b + 3];
		const n4 = neighbors[b + 4], n5 = neighbors[b + 5], n6 = neighbors[b + 6], n7 = neighbors[b + 7];
		if (s <= dust) {
			let best = -1, bs = 0;
			if (n0 >= 0 && price[n0] - here > bs) { bs = price[n0] - here; best = n0; }
			if (n1 >= 0 && price[n1] - here > bs) { bs = price[n1] - here; best = n1; }
			if (n2 >= 0 && price[n2] - here > bs) { bs = price[n2] - here; best = n2; }
			if (n3 >= 0 && price[n3] - here > bs) { bs = price[n3] - here; best = n3; }
			if (n4 >= 0 && (price[n4] - here) * invD > bs) { bs = (price[n4] - here) * invD; best = n4; }
			if (n5 >= 0 && (price[n5] - here) * invD > bs) { bs = (price[n5] - here) * invD; best = n5; }
			if (n6 >= 0 && (price[n6] - here) * invD > bs) { bs = (price[n6] - here) * invD; best = n6; }
			if (n7 >= 0 && (price[n7] - here) * invD > bs) best = n7;
			if (best >= 0) { delta[best] += s; delta[i] -= s; moved = true; }
			continue;
		}
		const r0 = n0 >= 0 && price[n0] > here ? price[n0] - here : 0;
		const r1 = n1 >= 0 && price[n1] > here ? price[n1] - here : 0;
		const r2 = n2 >= 0 && price[n2] > here ? price[n2] - here : 0;
		const r3 = n3 >= 0 && price[n3] > here ? price[n3] - here : 0;
		const r4 = n4 >= 0 && price[n4] > here ? (price[n4] - here) * invD : 0;
		const r5 = n5 >= 0 && price[n5] > here ? (price[n5] - here) * invD : 0;
		const r6 = n6 >= 0 && price[n6] > here ? (price[n6] - here) * invD : 0;
		const r7 = n7 >= 0 && price[n7] > here ? (price[n7] - here) * invD : 0;
		const steepest = Math.max(r0, r1, r2, r3, r4, r5, r6, r7);
		const gx = r0 - r2 + (r4 - r5 - r6 + r7) * invD;
		const gy = r1 - r3 + (r4 + r5 - r6 - r7) * invD;
		const hxi = headX[i] + GOLD_STEERING * (gx - headX[i]);
		const hyi = headY[i] + GOLD_STEERING * (gy - headY[i]);
		headX[i] = hxi; headY[i] = hyi;
		if (steepest <= 0) continue;
		const invLen = 1 / (Math.sqrt(hxi * hxi + hyi * hyi) || 1);
		const hx = hxi * invLen, hy = hyi * invLen, hxd = hx * invD, hyd = hy * invD;
		const d4 = hxd + hyd, d5 = -hxd + hyd, d6 = -hxd - hyd, d7 = hxd - hyd;
		const w0 = r0 ? r0 * (0.25 + 0.75 * (hx > 0 ? hx : 0)) : 0;
		const w1 = r1 ? r1 * (0.25 + 0.75 * (hy > 0 ? hy : 0)) : 0;
		const w2 = r2 ? r2 * (0.25 + 0.75 * (-hx > 0 ? -hx : 0)) : 0;
		const w3 = r3 ? r3 * (0.25 + 0.75 * (-hy > 0 ? -hy : 0)) : 0;
		const w4 = r4 ? r4 * (0.25 + 0.75 * (d4 > 0 ? d4 : 0)) : 0;
		const w5 = r5 ? r5 * (0.25 + 0.75 * (d5 > 0 ? d5 : 0)) : 0;
		const w6 = r6 ? r6 * (0.25 + 0.75 * (d6 > 0 ? d6 : 0)) : 0;
		const w7 = r7 ? r7 * (0.25 + 0.75 * (d7 > 0 ? d7 : 0)) : 0;
		const sum = w0 + w1 + w2 + w3 + w4 + w5 + w6 + w7;
		const scale = (s * flowStep * steepest / (steepest + GOLD_GRADIENT_KNEE)) / sum;
		let out = 0;
		if (w0) { const a = w0 * scale; delta[n0] += a; out += a; }
		if (w1) { const a = w1 * scale; delta[n1] += a; out += a; }
		if (w2) { const a = w2 * scale; delta[n2] += a; out += a; }
		if (w3) { const a = w3 * scale; delta[n3] += a; out += a; }
		if (w4) { const a = w4 * scale; delta[n4] += a; out += a; }
		if (w5) { const a = w5 * scale; delta[n5] += a; out += a; }
		if (w6) { const a = w6 * scale; delta[n6] += a; out += a; }
		if (w7) { const a = w7 * scale; delta[n7] += a; out += a; }
		delta[i] -= out;
		moved = true;
	}
	if (!moved) return;
	for (let idx = 0; idx < landCount; idx++) {
		const i = land[idx], d = delta[i];
		if (d !== 0) {
			stock[i] = Math.max(0, stock[i] + d);
			delta[i] = 0;
		}
	}
}

function mapeGoldFill(cash, full) {
	if (full <= 0 || cash >= full) return 1;
	return cash > 0 ? cash / full : 0;
}

function mapeGoldWriteInterface() {
	const n = world.n;
	const actors = mapeGold.actors, actorList = mapeGold.actorCells, actorCount = mapeGold.actorCount;
	const price = mapeMoney.price, view = mapeMoney.view, pull = mapeMoney.pullView, pay = mapeMoney.pay, money = mape.money;
	const pc = mapeGold.priceCoal, pg = mapeGold.priceGoods, pl = mapeGold.priceLabor, pw = mapeGold.priceWood;
	const purse = mapeGold.purse, workerPurse = mapeGold.workerPurse;
	const c0 = mapeGold.coin[0], c1 = mapeGold.coin[1], c2 = mapeGold.coin[2], c3 = mapeGold.coin[3];
	const o0 = mapeGold.owed[0], o1 = mapeGold.owed[1], o2 = mapeGold.owed[2], o3 = mapeGold.owed[3];
	price.set(pc, 0);
	price.set(pc, MAPE_RES.IRON * n);
	price.set(pg, MAPE_RES.GOODS * n);
	price.set(pg, MAPE_RES.FOOD * n);
	// Logs are not sold on the goods market: they carry the timber price a mine pays a sawmill.
	price.set(pw, MAPE_RES.LOGS * n);
	price.set(pl, MAPE_PRICE_LABOUR * n);
	for (let i = 0; i < n; i++) {
		const local = purse[i] + workerPurse[i], tradeCoin = c0[i] + c1[i] + c3[i], wageCoin = c2[i];
		view[i] = local + tradeCoin + wageCoin;
		pull[i] = o0[i] + o1[i] + o2[i] + o3[i];
		pay[i] = tradeCoin;
		pay[n + i] = wageCoin;
		money[i] = local;
	}
	for (let k = 0; k < actorCount; k++) {
		const i = actorList[k], a = actors[i];
		if (a === 3) {
			const full = mape.pop[i] * (GOLD_TOWN_GOODS_NEED * pg[i] + GOLD_TOWN_COAL_NEED * pc[i]) * GOLD_PURSE_SEC;
			mapeMoney.buy[i] = GOLD_BUY_FLOOR + (1 - GOLD_BUY_FLOOR) * mapeGoldFill(purse[i] + workerPurse[i], full);
		} else if (a === 1 || a === 2) {
			const full = (a === 2 ? 32 : 12) * pl[i] * GOLD_PURSE_SEC;
			mapeMoney.hire[i] = GOLD_HIRE_FLOOR + (GOLD_HIRE_MAX - GOLD_HIRE_FLOOR) * mapeGoldFill(purse[i], full);
		}
	}
}

// Player trade crosses the map edge against the town purse first, then workforce wallets, so the
// traded gold leaves the conserved books and per-cell cash view immediately.
function mapeGoldPlayer(idx, delta) {
	const before = mapeGold.purse[idx] + mapeGold.workerPurse[idx];
	if (delta >= 0) {
		mapeGold.purse[idx] += delta;
	} else {
		const want = -delta, fromTown = Math.min(mapeGold.purse[idx], want);
		mapeGold.purse[idx] -= fromTown;
		mapeGold.workerPurse[idx] -= Math.min(mapeGold.workerPurse[idx], want - fromTown);
	}
	const after = mapeGold.purse[idx] + mapeGold.workerPurse[idx];
	const actual = after - before;
	if (mapeMoney.view) mapeMoney.view[idx] = Math.max(0, mapeMoney.view[idx] + actual);
	mape.money[idx] = after;
	return actual;
}

function mapeGoldSyncActorBooks() {
	const n = world.n, list = mapeGold.actorCells, count = mapeGold.actorCount;
	const purse = mapeGold.purse, workerPurse = mapeGold.workerPurse;
	const c0 = mapeGold.coin[0], c1 = mapeGold.coin[1], c2 = mapeGold.coin[2], c3 = mapeGold.coin[3];
	const o0 = mapeGold.owed[0], o1 = mapeGold.owed[1], o2 = mapeGold.owed[2], o3 = mapeGold.owed[3];
	const view = mapeMoney.view, pull = mapeMoney.pullView, pay = mapeMoney.pay, money = mape.money;
	for (let k = 0; k < count; k++) {
		const i = list[k], local = purse[i] + workerPurse[i], trade = c0[i] + c1[i] + c3[i], wage = c2[i];
		view[i] = local + trade + wage;
		pull[i] = o0[i] + o1[i] + o2[i] + o3[i];
		pay[i] = trade;
		pay[n + i] = wage;
		money[i] = local;
	}
}

function mapeGoldTotal() {
	let sum = 0;
	const n = world.n;
	for (let i = 0; i < n; i++) sum += mapeGold.purse[i] + mapeGold.workerPurse[i] + mapeGold.coin[0][i] + mapeGold.coin[1][i] + mapeGold.coin[2][i] + mapeGold.coin[3][i];
	return sum + mapeWalletTotal(0) + mapeWorkersCarried();
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeGold, mapeGoldReady, mapeGoldPrepare, mapeGoldReset, mapeGoldSyncActors,
		mapeGoldUpdateFields, mapeGoldBill, mapeGoldSettle, mapeGoldTransport,
		mapeGoldWriteInterface, mapeGoldPlayer, mapeGoldSyncActorBooks, mapeGoldTotal,
		mapeGoldCreditResidents, mapeGoldRemitWage, mapeGoldDig, mapeGoldMineLaborBid
	};
}
