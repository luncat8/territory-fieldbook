// owns: E.6 full gate — population-on-particles, splits, starvation, forage, founding,
// worker-money conservation and the both-modes monetary signature (credit-parity pattern)
// run: node --test experiments/mape_workers.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
for (const [, file] of fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)) {
	vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}

function advance(seconds) {
	for (let k = 0, count = Math.round(seconds / SIM_STEP_SEC); k < count; k++) main.step(SIM_STEP_SEC);
}

function switchWorkers(mode) {
	// An engine already in the asked mode has nothing to move: the transfer reports a
	// no-op, which is fine — the mode itself is still asserted.
	if (mape.workerFlow !== mode) assert.equal(mapeSetTransfer('workerFlow', mode), true);
	assert.equal(mape.workerFlow, mode);
}

// Fixtures start from a settled diffusion world: setup then seeds workers fresh and the
// particles switch-in performs a real transfer instead of a no-op on stale state.
function resetWorkers() {
	if (mape.workerFlow !== 'diffusion') assert.equal(mapeSetTransfer('workerFlow', 'diffusion'), true);
}

function residentsSum() {
	const bins = new Float64Array(world.n);
	for (let w = 0; w < mapeWorkers.count; w++) bins[mapeWorkers.home[w]] += mapeWorkers.amount[w];
	return bins;
}

function binsSum() {
	let total = 0;
	for (let i = 0; i < world.n; i++) total += mape.wfFresh[i] + mape.wfDepleted[i];
	return total;
}

function openMeadowFixture() {
	resetWorkers();
	main.setup(START_SEED);
	world.terrain.fill(TERRAIN.MEADOW);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.goods.fill(0);
	mapeSyncCells();
}

// Parks bag food at the home cell so the mass ledger sees the provisions again.
function drainBags(cellStock) {
	const P = mapeWorkers;
	for (let w = 0; w < P.count; w++) {
		if (P.food[w] <= 0) continue;
		mape.goods[MAPE_RES.FOOD * world.n + (cellStock === undefined ? P.cell[w] : cellStock)] += P.food[w];
		mape.transit -= P.food[w];
		P.food[w] = 0;
	}
}

test('population on particles: bins are the residents and every ledger holds', () => {
	resetWorkers();
	main.setup(START_SEED, 'a');
	switchWorkers('particles');
	const popBase = mapePopResidual();
	const moneyBase = mapeMoneyResidual();
	const goodsBase = mapeLedgerResidual();
	for (let i = 0; i < world.n; i++) assert.equal(mape.pop[i], Math.floor(mape.pop[i]) || 0, 'residents seed whole');
	advance(40);
	const bins = residentsSum();
	for (let i = 0; i < world.n; i++) assert.ok(Math.abs(mape.pop[i] - bins[i]) < 1e-9, 'pop bins match resident homes at ' + i);
	assert.ok(Math.abs(mape.totalPop - mapeWorkersTotal()) < 1e-9);
	assert.ok(Math.abs(binsSum() - mapeWorkersTotal()) < 1e-9, 'walker bins account for every worker');
	assert.ok(Math.abs(mape.transit - mapeWorkersBagTotal()) < 1e-6, 'bag food rides transit exactly');
	assert.ok(Math.abs(mapePopResidual() - popBase) < 1e-9, 'population ledger: ' + (mapePopResidual() - popBase));
	assert.ok(Math.abs(mapeMoneyResidual() - moneyBase) < 1e-9, 'money ledger');
	assert.ok(Math.abs(mapeLedgerResidual() - goodsBase) < 1e-7, 'goods ledger: ' + (mapeLedgerResidual() - goodsBase));
	switchWorkers('diffusion');
});

test('splits birth workers with exact money and population ledgers', () => {
	openMeadowFixture();
	const town = 20 * world.size + 20;
	mapePlaceSettlement(town, 20, false);
	mape.goods[MAPE_RES.FOOD * world.n + town] = 400;
	mape.goods[MAPE_RES.GOODS * world.n + town] = 400;
	mape.goods[MAPE_RES.COAL * world.n + town] = 400;
	mapeSyncCells();
	mapeRebuildSettlements();
	switchWorkers('particles');
	assert.equal(mapeWorkersTotal(), 20);
	// Drive worker life directly so the static fixture holds satisfaction at 1: met needs,
	// filled bags and a funded household purse, with the economy otherwise frozen.
	mape.satGoods[town] = 1;
	mape.satCoal[town] = 1;
	mape.satFood[town] = 1;
	mapeGold.workerPurse[town] += 1000;
	const popBase = mapePopResidual();
	const moneyBase = mapeMoneyResidual();
	const P = mapeWorkers;
	for (let k = 0; k < 1000; k++) mapeWorkersStep(SIM_STEP_SEC);
	mapeRebuildSettlements();
	assert.ok(P.births >= 1, 'households with met needs, food and wealth split: ' + P.births);
	const bins = residentsSum();
	for (let i = 0; i < world.n; i++) assert.ok(Math.abs(mape.pop[i] - bins[i]) < 1e-9);
	assert.ok(Math.abs(mapeWorkersTotal() - 20 - P.births) < 1e-9);
	assert.ok(Math.abs(mapePopResidual() - popBase) < 1e-9, 'births enter totalPop and popDelta alike');
	assert.ok(Math.abs(mapeMoneyResidual() - moneyBase) < 1e-9, 'splitting halves pockets without minting');
	assert.ok(Math.abs(binsSum() - mapeWorkersTotal()) < 1e-9);
	switchWorkers('diffusion');
});

test('capacity blocks splits and pinned scenes never split', () => {
	openMeadowFixture();
	const town = 20 * world.size + 20;
	mapePlaceSettlement(town, 20, false);
	mape.goods[MAPE_RES.FOOD * world.n + town] = 400;
	mape.goods[MAPE_RES.GOODS * world.n + town] = 400;
	mape.goods[MAPE_RES.COAL * world.n + town] = 400;
	mapeSyncCells();
	mapeRebuildSettlements();
	switchWorkers('particles');
	mape.satGoods[town] = 1;
	mape.satCoal[town] = 1;
	mape.satFood[town] = 1;
	mapeGold.workerPurse[town] += 1000;
	mape.fixedResidents = true;
	for (let k = 0; k < 200; k++) mapeWorkersStep(SIM_STEP_SEC);
	assert.equal(mapeWorkers.births, 0, 'pinned households do not split');
	mape.fixedResidents = false;
	const P = mapeWorkers;
	const startBirths = P.births;
	// Disturb the ground until the town has no room for a 21st resident.
	land.disturbed[town] = 0.95;
	for (let k = 0; k < 200; k++) mapeWorkersStep(SIM_STEP_SEC);
	assert.equal(P.births, startBirths, 'no room, no split');
	land.disturbed[town] = 0;
	switchWorkers('diffusion');
});

test('starvation removes empty-bag workers and conserves money and mass', () => {
	resetWorkers();
	main.setup(START_SEED);
	world.terrain.fill(TERRAIN.DESERT);
	// The dumped provisions need to be unreachable: parcels haul any reachable surplus to
	// the hungry town's money-backed demand, so the stock parks on a water cell.
	world.terrain[5 * world.size + 5] = TERRAIN.WATER;
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.goods.fill(0);
	const town = 20 * world.size + 20;
	mape.pop[town] = 10;
	mapeSyncCells();
	mapeRebuildSettlements();
	switchWorkers('particles');
	assert.equal(mapeWorkersTotal(), 10);
	// Park the bag food far from home: the home cell is the pantry, so draining there
	// would just refill the bags and nobody would ever starve. The field arrays still
	// hold the setup world's wild stock, so the desert is cleared of it too.
	drainBags(5 * world.size + 5);
	mapeForage.wildFood.fill(0);
	const popBase = mapePopResidual();
	const moneyBase = mapeMoneyResidual();
	advance(126);
	const P = mapeWorkers;
	assert.equal(P.deaths, 10, 'prolonged empty bags remove the worker');
	assert.equal(mapeWorkersTotal(), 0);
	assert.equal(mape.totalPop, 0);
	assert.ok(Math.abs(mapePopResidual() - popBase) < 1e-9, 'deaths leave totalPop and popDelta alike');
	assert.ok(Math.abs(mapeMoneyResidual() - moneyBase) < 1e-9, 'estates bank with residents, nothing minted');
	assert.ok(Math.abs(mape.transit) < 1e-9, 'no bag mass lingers');
	switchWorkers('diffusion');
});

test('forage feeds hungry walkers from wild food and balances the mass ledger', () => {
	openMeadowFixture();
	const town = 20 * world.size + 20;
	// Provisions park on water (unreachable by parcels — see the starvation fixture).
	world.terrain[5 * world.size + 5] = TERRAIN.WATER;
	transportRebuild();
	mape.pop[town] = 10;
	mapeSyncCells();
	mapeRebuildSettlements();
	switchWorkers('particles');
	assert.equal(mapeWorkersTotal(), 10);
	// Bags drained away from the pantry, and the meadow pre-grown: the crew must live
	// off wild food, not off their own drained provisions.
	drainBags(5 * world.size + 5);
	mapeForage.wildFood.fill(0.5);
	const bagBefore = mapeWorkersBagTotal();
	
	const massBase = mape.massIn;
	const popBase = mapePopResidual();
	advance(30);
	const P = mapeWorkers;
	assert.ok(P.forageEntries > 0, 'empty bags switch workers to forage');
	assert.ok(mapeWorkersBagTotal() > bagBefore + 0.5, 'foragers refill their bags: ' + mapeWorkersBagTotal().toFixed(2));
	assert.ok(mapeForage.picked > 0, 'wild stock is picked');
	assert.ok(mape.massIn - massBase > 0.5, 'picked food enters the mass ledger');
	assert.equal(P.deaths, 0, 'meadow wild food sustains the crew');
	assert.ok(Math.abs(mape.transit - mapeWorkersBagTotal()) < 1e-6, 'bag mass rides transit exactly');
	assert.ok(Math.abs(mapePopResidual() - popBase) < 1e-9);
	switchWorkers('diffusion');
});

test('founding plants a hamlet where sheltered walkers gather', () => {
	openMeadowFixture();
	const town = 20 * world.size + 20;
	mape.pop[town] = 20;
	const mineCell = 36 * world.size + 20;
	const mineSite = sitesPlaceDeposit(mineCell, RES.FUEL, SITE_STATE.VISIBLE);
	mapeUnlockMine(mapeAddMine(mineSite));
	mapeSyncCells();
	mapeRebuildSettlements();
	switchWorkers('particles');
	assert.equal(mapeWorkersTotal(), 20);
	const settlesBefore = mape.settleCount;
	const popBase = mapePopResidual();
	const moneyBase = mapeMoneyResidual();
	const goodsBase = mapeLedgerResidual();
	advance(120);
	const P = mapeWorkers;
	assert.ok(mapeFounding.founded >= 1, 'sheltered walkers found a hamlet: ' + mapeFounding.founded);
	assert.equal(mape.settleCount, settlesBefore + 1);
	const size = world.size, mx = mineCell % size, my = (mineCell / size) | 0;
	let hamletPop = 0;
	for (let dy = -8; dy <= 8; dy++) {
		for (let dx = -8; dx <= 8; dx++) {
			const i = (my + dy) * size + mx + dx;
			if (mape.pop[i] > 0) hamletPop += mape.pop[i];
		}
	}
	assert.ok(hamletPop >= MAPE_FOUND_SETTLERS, 'settlers re-home to the hamlet: ' + hamletPop);
	assert.ok(Math.abs(mapePopResidual() - popBase) < 1e-9, 'founding moves residents, not people');
	assert.ok(Math.abs(mapeMoneyResidual() - moneyBase) < 1e-9);
	assert.ok(Math.abs(mapeLedgerResidual() - goodsBase) < 1e-7);
	assert.ok(P.deaths === 0, 'nobody starves on the meadow');
	switchWorkers('diffusion');
});

test('both worker modes hold the same monetary signature at their own magnitudes', () => {
	for (const flow of MAPE_TRANSFER_MODES.workerFlow) {
		resetWorkers();
		main.setup(START_SEED, 'a');
		switchWorkers(flow);
		advance(120);
		assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7, 'goods ledger: ' + flow);
		assert.ok(Math.abs(mapePopResidual()) < 1e-3, 'population ledger: ' + flow);
		assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9, 'money ledger: ' + flow);
		assert.ok(Math.abs(mapeKernelNoteDrift(0) + mapeKernelNoteDrift(1)) < 1e-9, 'note drift: ' + flow);
		assert.ok(mape.demand.every(Number.isFinite));
		assert.ok(mape.goods.every(v => Number.isFinite(v) && v >= 0));
		assert.ok(mape.workforce.every(Number.isFinite));
		if (flow === 'particles') {
			assert.ok(Math.abs(binsSum() - mapeWorkersTotal()) < 1e-9, 'walker bins account for every worker');
			assert.ok(Math.abs(mape.totalPop - mapeWorkersTotal()) < 1e-9, 'bins are the residents');
			assert.ok(Math.abs(mape.transit - mapeWorkersBagTotal()) < 1e-6, 'bag mass rides transit');
			assert.equal(mapeWorkers.deaths, 0, 'a supplied scene loses nobody');
		}
	}
	switchWorkers('diffusion');
});

test('mode switches move no money and keep the population ledger exact', () => {
	resetWorkers();
	main.setup(START_SEED, 'a');
	advance(10);
	const popBase = mapePopResidual();
	const moneyBase = mapeMoneyResidual();
	const goodsBase = mapeLedgerResidual();
	switchWorkers('particles');
	assert.ok(Math.abs(mapeMoneyResidual() - moneyBase) < 1e-9, 'seeding walkers moves no money');
	assert.ok(Math.abs(mapePopResidual() - popBase) < 1e-9, 'resident truncation enters the ledger');
	advance(6);
	switchWorkers('diffusion');
	assert.ok(Math.abs(mapeMoneyResidual() - moneyBase) < 1e-9, 'disbanding walkers moves no money');
	assert.ok(Math.abs(mapePopResidual() - popBase) < 1e-9, 'switch back keeps the population ledger');
	assert.ok(Math.abs(mapeLedgerResidual() - goodsBase) < 1e-7, 'bag food returns to the pantry');
	assert.equal(mapeWorkers.count, 0);
	let fresh = 0;
	for (let i = 0; i < world.n; i++) fresh += mape.wfFresh[i];
	assert.ok(Math.abs(fresh - mape.totalPop) < 1e-9, 'the field pool reopens as the residents are');
});

test('particle walkers follow terrain speed, accrue walking fatigue, keep parent home on split, and bank dust gold', () => {
	openMeadowFixture();
	const s = world.size;
	const a = 20 * s + 20, b = 20 * s + 21;
	mape.pop[a] = 1;
	mapeRebuildSettlements();
	switchWorkers('particles');
	mape.workforce[b] = 1;
	const stepDist = MAPE_WORKER_SPEED * SIM_STEP_SEC;
	// Meadow step (c = 0.5): moves 0.5x stepDist and tires by ds * MAPE_WORKER_WALK_TIRE.
	mapeWorkersClimb(0, stepDist);
	const meadowDx = mapeWorkers.x[0] - (20 + 0.5);
	const meadowTired = mapeWorkers.tired[0];
	assert.ok(Math.abs(meadowDx - stepDist * 0.5) < 1e-9, 'meadow moves at conductance speed');
	assert.ok(Math.abs(meadowTired - meadowDx * MAPE_WORKER_WALK_TIRE) < 1e-9, 'meadow charges 1x walk tire');
	// Swamp step (c = 0.05): 10x slower and 10x fatigue per unit distance.
	world.terrain[a] = TERRAIN.SWAMP;
	world.terrain[b] = TERRAIN.SWAMP;
	transportRebuild();
	mapeWorkers.x[0] = 20.5; mapeWorkers.y[0] = 20.5; mapeWorkers.cell[0] = a; mapeWorkers.tired[0] = 0;
	mapeWorkersClimb(0, stepDist);
	const swampDx = mapeWorkers.x[0] - 20.5;
	assert.ok(Math.abs(swampDx - stepDist * 0.05) < 1e-9, 'swamp slows walker by conductance');
	assert.ok(Math.abs(mapeWorkers.tired[0] - swampDx * 10 * MAPE_WORKER_WALK_TIRE) < 1e-9, 'swamp charges 10x fatigue per cell');
	// Split while standing on a remote industry cell still binds child home to parent home.
	world.terrain[a] = TERRAIN.MEADOW;
	world.terrain[b] = TERRAIN.MEADOW;
	world.settleValue[a] = 0.8;
	transportRebuild();
	const mineCell = 20 * s + 25;
	mapeWorkers.cell[0] = mineCell; mapeWorkers.x[0] = 25.5; mapeWorkers.y[0] = 20.5;
	mapeWorkers.home[0] = a;
	mapeWorkers.tired[0] = 0;
	mapeWorkers.food[0] = MAPE_WORKER_BAG;
	mapeWorkers.needs[0] = 1;
	mapeWorkers.splitAge[0] = MAPE_WORKER_SPLIT_SEC + 1;
	mapeWorkers.gold[0] = MAPE_WORKER_SPLIT_GOLD * mapeMoneyUnitScale() + 1;
	mapeWorkersMaybeSplit(0);
	assert.equal(mapeWorkers.count, 2, 'eligible worker splits');
	assert.equal(mapeWorkers.home[1], a, 'child inherits parent home, not current shift cell');
	// Sub-eps dust gold is banked on rest and starve rather than dropped.
	const dust = 1e-9;
	const purseBefore = mapeGold.workerPurse[a];
	mapeWorkers.gold[0] = dust;
	mapeWorkersRest(0, SIM_STEP_SEC);
	assert.equal(mapeWorkers.gold[0], 0, 'rest drains sub-eps gold');
	assert.ok(Math.abs(mapeGold.workerPurse[a] - (purseBefore + dust)) < 1e-18, 'rest banks sub-eps gold');
	mapeWorkers.gold[1] = dust;
	mapeWorkersStarve(1);
	assert.ok(Math.abs(mapeGold.workerPurse[a] - (purseBefore + 2 * dust)) < 1e-18, 'starve banks sub-eps gold');
	switchWorkers('diffusion');
});
