// owns: E.7 gate — all sixteen transfer combinations on one reference scene with smoke invariants,
// engine engagement markers and headless passes of the plan's manual list
// run: node --test experiments/mape_matrix.test.js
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

function pick(selector, mode) {
	if (mape[selector] !== mode) assert.equal(mapeSetTransfer(selector, mode), true);
	assert.equal(mape[selector], mode);
}

// Selectors survive setup, so every run resets all three on the old world before the fresh
// scene boots and then applies its combo as real transfers. The worker selector stays
// diffusion here: scenario fixtures edit population after setup and pick it themselves,
// so walkers seed from the edited layout.
function runCombo(price, items) {
	pick('workerFlow', 'diffusion');
	pick('itemFlow', 'diffusion');
	pick('priceFlow', 'diffusion');
	main.setup(START_SEED, 'a');
	pick('priceFlow', price);
	pick('itemFlow', items);
}

// Scenario fixtures boot the survey instead: scene layouts pin households, so migration,
// famine decay and founding only live on the seeded survey world.
function runSurvey(price, items) {
	pick('workerFlow', 'diffusion');
	pick('itemFlow', 'diffusion');
	pick('priceFlow', 'diffusion');
	main.setup(START_SEED);
	pick('priceFlow', price);
	pick('itemFlow', items);
}

function allFinite(arr) {
	for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false;
	return true;
}

function nonNegFinite(arr) {
	for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i]) || arr[i] < 0) return false;
	return true;
}

function poolSum() {
	let total = 0;
	for (let i = 0; i < world.n; i++) total += mape.wfFresh[i] + mape.wfDepleted[i];
	return total;
}

function bases() {
	return { money: mapeMoneyResidual(), goods: mapeLedgerResidual(), pop: mapePopResidual() };
}

function smokeInvariants(label, base) {
	const ledgers = base || { money: 0, goods: 0, pop: 0 };
	assert.ok(allFinite(mape.demand), 'finite prices: ' + label);
	assert.ok(nonNegFinite(mape.goods), 'goods finite and non-negative: ' + label);
	assert.ok(allFinite(mape.workforce) && allFinite(mape.pop), 'fields finite: ' + label);
	assert.ok(Number.isFinite(mape.transit) && Number.isFinite(mape.massIn) && Number.isFinite(mape.massOut), 'mass ledger finite: ' + label);
	// All three fluid modes conserve fresh + depleted === totalPop; particle bins track exact walkers.
	if (mape.workerFlow === 'particles') {
		assert.ok(Math.abs(poolSum() - mapeWorkersTotal()) < 1e-9, 'walker bins account for every worker: ' + label);
		assert.ok(Math.abs(mape.totalPop - mapeWorkersTotal()) < 1e-9, 'bins are the residents: ' + label);
		assert.ok(nonNegFinite(mapeWorkers.gold.subarray(0, mapeWorkers.count)) && nonNegFinite(mapeWorkers.food.subarray(0, mapeWorkers.count)), 'walker pockets finite: ' + label);
	} else {
		assert.ok(nonNegFinite(mape.wfFresh) && nonNegFinite(mape.wfDepleted), 'fluid pools finite: ' + label);
		assert.ok(Math.abs(poolSum() - mape.totalPop) < 0.05, mape.workerFlow + ' pool matches population: ' + label + ' ' + poolSum().toFixed(4) + ' vs ' + mape.totalPop.toFixed(4));
	}
	if (mape.itemFlow === 'particles') assert.ok(nonNegFinite(mapeParcels.amount.subarray(0, mapeParcels.count)), 'parcel loads finite: ' + label);
	if (mape.itemFlow === 'particles' || mape.workerFlow === 'particles') {
		assert.ok(Math.abs(mape.transit - mapeParcelTotal() - mapeWorkersBagTotal()) < 1e-9, 'transit is parcel plus bag mass: ' + label);
	}
	assert.ok(Math.abs(mapeMoneyResidual() - ledgers.money) < 1e-9, 'money ledger: ' + label);
	assert.ok(Math.abs(mapeLedgerResidual() - ledgers.goods) < 1e-7, 'goods ledger: ' + label);
	assert.ok(Math.abs(mapePopResidual() - ledgers.pop) < 1e-3, 'population ledger: ' + label);
	assert.ok(Math.abs(mapeKernelNoteDrift(0) + mapeKernelNoteDrift(1)) < 1e-9, 'note drift: ' + label);
}

test('all sixteen combinations hold the smoke invariants and run their engines', () => {
	for (const price of MAPE_TRANSFER_MODES.priceFlow) {
		for (const items of MAPE_TRANSFER_MODES.itemFlow) {
			for (const workers of MAPE_TRANSFER_MODES.workerFlow) {
				const label = price + '/' + items + '/' + workers;
				runCombo(price, items);
				pick('workerFlow', workers);
				if (workers === 'particles') assert.ok(mapeWorkers.count > 0, 'walkers seed: ' + label);
				advance(120);
				smokeInvariants(label);
				// Invariant-only gates would pass with a silently skipped layer: each selection
				// must also show its own engine running.
				if (items === 'particles') assert.ok(mapeParcels.launched > 0, 'parcels launch: ' + label);
				else assert.ok(mape.transportWork > 0, 'diffusion haul runs: ' + label);
				if (workers === 'particles') {
					assert.equal(mapeWorkers.deaths, 0, 'a supplied scene loses nobody: ' + label);
					assert.ok(mapeWorkers.count > 0, 'walkers persist: ' + label);
				} else {
					let depleted = 0;
					for (let i = 0; i < world.n; i++) depleted += mape.wfDepleted[i];
					assert.ok(depleted > 0, 'fluid shift cycle runs: ' + label);
				}
			}
		}
	}
	pick('workerFlow', 'diffusion');
	pick('itemFlow', 'diffusion');
	pick('priceFlow', 'diffusion');
});

test('price selectors route demand construction', () => {
	runCombo('diffusion', 'diffusion');
	advance(20);
	const diffusion = Array.from(mape.demand);
	runCombo('road', 'diffusion');
	advance(20);
	let same = 0;
	for (let i = 0; i < diffusion.length; i++) if (diffusion[i] === mape.demand[i]) same++;
	assert.ok(same < diffusion.length / 2, 'road demand is the road law, not diffusion relabeled: ' + same + ' identical cells');
	smokeInvariants('price routing');
});

// A remote meadow cell: the placed town's own call dominates its demand surroundings, so
// placement and removal read cleanly under both laws (diffusion demand decays slowly, road
// demand rebuilds from scratch each tick and collapses instantly).
function demandProbeCell() {
	const size = world.size;
	let best = -1, bestD = -1;
	for (let i = 0; i < world.n; i++) {
		if (world.terrain[i] !== TERRAIN.MEADOW || mape.pop[i] > 0 || mapeIsIndustry(i)) continue;
		let d = Infinity;
		for (let k = 0; k < mape.settleCount; k++) {
			const dist = Math.abs((mape.settleCells[k] % size) - i % size) + Math.abs(((mape.settleCells[k] / size) | 0) - ((i / size) | 0));
			if (dist < d) d = dist;
		}
		if (d > bestD) { bestD = d; best = i; }
	}
	assert.ok(best >= 0, 'a free meadow cell exists');
	return best;
}

test('placing a town calls for goods and removing it answers, under each price mode', () => {
	const coalOff = MAPE_RES.COAL * world.n;
	for (const price of MAPE_TRANSFER_MODES.priceFlow) {
		runSurvey(price, 'diffusion');
		const cell = demandProbeCell();
		advance(10);
		const before = mape.demand[coalOff + cell];
		assert.equal(mapeIntakeRate(MAPE_RES.COAL, cell), 0, 'an empty cell does not buy');
		mapePlaceSettlement(cell, 20, false);
		mape.popDelta += mape.pop[cell];
		mapeSyncCells();
		mapeRebuildSettlements();
		assert.ok(mapeIntakeRate(MAPE_RES.COAL, cell) > 0, 'the placed town buys coal');
		advance(10);
		assert.ok(mape.demand[coalOff + cell] > before + 1e-3, 'placement calls for coal: ' + price);
		const placed = mape.demand[coalOff + cell];
		mape.popDelta -= mape.pop[cell];
		mape.pop[cell] = 0;
		mapeSyncCells();
		mapeRebuildSettlements();
		advance(1);
		assert.equal(mapeIntakeRate(MAPE_RES.COAL, cell), 0, 'a removed buyer stops answering: ' + price);
		if (price === 'road') {
			// The rebuilt field keeps only the distant spread, never the removed stock-zero bid.
			assert.ok(mape.demand[coalOff + cell] < mapeRoadPrice(MAPE_RES.COAL, 0, 0), 'road demand drops the removed bid: ' + price);
		} else {
			advance(20);
			assert.ok(mape.demand[coalOff + cell] < placed * 0.99, 'diffusion demand decays once the buyer is gone');
		}
		smokeInvariants('town place/remove: ' + price);
	}
});

// Bag rations park on an unreachable water cell: the home cell is the pantry, so draining
// there would refill them, and reachable surplus would be hauled to money-backed demand.
function drainBags(cell) {
	const P = mapeWorkers;
	for (let w = 0; w < P.count; w++) {
		if (P.food[w] <= 0) continue;
		mape.goods[MAPE_RES.FOOD * world.n + cell] += P.food[w];
		mape.transit -= P.food[w];
		P.food[w] = 0;
	}
}

function manhattan(a, b) {
	return Math.abs((a % world.size) - b % world.size) + Math.abs(((a / world.size) | 0) - ((b / world.size) | 0));
}

// Famine needs the survey: scene layouts pin households, so their subsistence law never
// runs. Zeroing settle value is the knob for "the land gives nothing" — it also keeps
// founding quiet. The bag pantry water cell sits far from the town, out of forage reach.
function famineFixture() {
	runSurvey('diffusion', 'diffusion');
	world.terrain.fill(TERRAIN.DESERT);
	world.settleValue.fill(0);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.goods.fill(0);
	mapeForage.wildFood.fill(0);
	const town = 20 * world.size + 20;
	const water = 4 * world.size + 4;
	assert.ok(manhattan(town, water) > 24, 'the pantry water sits beyond forage reach');
	world.terrain[water] = TERRAIN.WATER;
	transportRebuild();
	mape.pop[town] = 10;
	mape.wfFresh.fill(0);
	mape.wfDepleted.fill(0);
	mape.wfFresh[town] = 10;
	mapeFluidReset();
	mapeSyncCells();
	mapeRebuildSettlements();
	return water;
}

test('starving a settlement under each worker mode keeps the ledgers and founding quiet', () => {
	for (const workers of MAPE_TRANSFER_MODES.workerFlow) {
		const water = famineFixture();
		pick('workerFlow', workers);
		if (workers === 'particles') drainBags(water);
		const ledgers = bases();
		const startPop = mape.totalPop;
		advance(126);
		assert.ok(mape.totalPop < startPop, 'famine removes residents: ' + workers);
		if (workers === 'particles') {
			assert.equal(mape.totalPop, 0);
			assert.equal(mapeWorkers.deaths, 10, 'empty bags remove the workers');
			assert.equal(mapeFounding.founded, 0, 'nothing founds on dead ground');
		} else {
			assert.ok(mape.totalPop < startPop * 0.8, 'famine decays the town: ' + workers + ' ' + mape.totalPop.toFixed(2));
		}
		smokeInvariants('starvation: ' + workers, ledgers);
	}
	pick('workerFlow', 'diffusion');
});

// The mine scenario needs migration: scene layouts pin residents, so only the survey lets
// the workforce travel. The fresh-pool shuttle tires beyond a few cells, so the town sits
// four cells from its mine; the factory is the near buyer, the town the far one.
function mineFixture(items) {
	runSurvey('diffusion', 'diffusion');
	pick('itemFlow', items);
	world.terrain.fill(TERRAIN.MEADOW);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.goods.fill(0);
	mapeResetMarketFields(0);
	const n = world.n;
	const town = 20 * world.size + 36;
	mapePlaceSettlement(town, 100, false);
	mape.wfFresh.fill(0);
	mape.wfDepleted.fill(0);
	mape.wfFresh[town] = 100;
	mapeFluidReset();
	mape.goods[MAPE_RES.FOOD * n + town] = 800;
	const mineCell = 20 * world.size + 40;
	mapeUnlockMine(mapeAddMine(sitesPlaceDeposit(mineCell, RES.FUEL, SITE_STATE.VISIBLE)));
	const factoryCell = 20 * world.size + 42;
	const factory = mapeAddFactory(42, 20, MAPE_FACTORY_STATE.ACTIVE);
	mapeSyncCells();
	mapeRebuildSettlements();
	return { factoryCell, mineCell, factory, town };
}

test('cutting a mine buyer closes intake and the flow answers, per item mode', () => {
	const coalOff = MAPE_RES.COAL * world.n;
	for (const items of MAPE_TRANSFER_MODES.itemFlow) {
		const { factoryCell, factory } = mineFixture(items);
		const ledgers = bases();
		advance(40);
		// flow: the mine's coal ships while the factory is the near buyer
		let flowAtFactory = 0;
		for (let k = 0; k < 10; k++) {
			advance(2);
			flowAtFactory += mape.goods[coalOff + factoryCell];
		}
		flowAtFactory /= 10;
		if (items === 'particles') {
			assert.ok(mapeParcels.launched > 0, 'the mine ships coal: ' + items);
			assert.ok(mapeParcels.admitted > 0, 'the shipments deliver: ' + items);
		} else {
			assert.ok(flowAtFactory > 0, 'coal reaches the buyer: ' + items);
		}
		mapeRemoveFactory(factory);
		mapeSyncCells();
		mapeRebuildSettlements();
		assert.equal(mapeIntakeRate(MAPE_RES.COAL, factoryCell), 0, 'the shared intake law closes with the buyer');
		if (items === 'particles') {
			// Parcels land only on live buyers: the mask refreshes on the next parcel step and
			// the cut cell freezes at once.
			advance(1);
			assert.equal(mapeParcels.buyers[factoryCell] & (1 << MAPE_RES.COAL), 0, 'the buyer mask drops the cut cell');
			const held = mape.goods[coalOff + factoryCell];
			advance(10);
			assert.ok(mape.goods[coalOff + factoryCell] <= held, 'no parcel lands on a cut buyer');
		} else {
			// Diffusion demand decays where injection stopped — the watched bright spot dims.
			const after = mape.demand[coalOff + factoryCell];
			advance(10);
			assert.ok(mape.demand[coalOff + factoryCell] < after * 0.95, 'the cut cell demand dims');
		}
		// The town is the last buyer: the mine's output keeps flowing somewhere lawful, and
		// under particles the shipments visibly redirect to it.
		if (items === 'particles') {
			const shipped = mapeParcels.launched;
			advance(20);
			assert.ok(mapeParcels.launched > shipped, 'the mine still ships to the remaining buyer');
		} else {
			advance(20);
		}
		smokeInvariants('mine buyer cut: ' + items, ledgers);
	}
	pick('itemFlow', 'diffusion');
});
