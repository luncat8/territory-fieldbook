// owns: transfer selector availability, no-op safety, shared-tick conservation and facility intake gates
// run: node --test experiments/mape_transfers.test.js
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

function snapshot() {
	return JSON.stringify([clock, random.seed, mape.priceFlow, mape.itemFlow, mape.workerFlow,
		mape.goods, mape.demand, mape.pop, mape.wfFresh, mape.wfDepleted, mape.money,
		mape.massIn, mape.massOut, mape.transit, mape.factoryProgress, mapeKernelTotal()]);
}

test('three independent selectors expose only implemented transfers', () => {
	main.setup(START_SEED);
	assert.equal(Object.hasOwn(mape, 'engine'), false);
	assert.equal(Object.hasOwn(mape, 'workforceMode'), false);
	assert.equal(Object.hasOwn(mape, 'moneyEngine'), false);
	for (const selector of ['priceFlow', 'itemFlow', 'workerFlow']) {
		assert.equal(mape[selector], 'diffusion');
		assert.deepEqual(MAPE_TRANSFER_MODES[selector], { priceFlow: ['diffusion', 'road'], itemFlow: ['diffusion', 'particles'], workerFlow: ['diffusion', 'diff-gas', 'gas', 'particles'] }[selector]);
		assert.equal(mapeTransferAvailable(selector, 'diffusion'), true);
	}
});

test('unavailable, repeated and invalid picks are exact no-ops, including inherited keys', () => {
	const before = snapshot();
	for (const selector of ['priceFlow', 'itemFlow', 'workerFlow', 'engine', 'moneyEngine', '__proto__', 'toString']) {
		for (const mode of ['diffusion', 'diff-gas', 'gas', 'road', 'particles', 'residents', 'catchment', 'queue', null, undefined, 0, 99]) {
			if ((selector === 'priceFlow' && mode === 'road') || (selector === 'itemFlow' && mode === 'particles') || (selector === 'workerFlow' && (mode === 'diff-gas' || mode === 'gas' || mode === 'particles'))) continue;
			assert.equal(mapeSetTransfer(selector, mode), false);
			assert.equal(snapshot(), before);
		}
	}
});

test('both price modes share the tick and conserve goods, population and money', () => {
	assert.equal(typeof mapeStepSites, 'undefined');
	assert.equal(typeof mapeSites, 'undefined');
	for (const scene of ['', 'a', 'b']) {
		for (const price of MAPE_TRANSFER_MODES.priceFlow) {
			main.setup(START_SEED, scene);
			mapeSetTransfer('priceFlow', price);
			for (let k = 0; k < 200; k++) main.step(SIM_STEP_SEC);
			assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7, 'goods ledger: ' + scene + price);
			assert.ok(Math.abs(mapePopResidual()) < 1e-3, 'population ledger: ' + scene + price);
			assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9, 'money ledger: ' + scene + price);
			assert.ok(mape.demand.every(Number.isFinite));
			assert.ok(mape.goods.every(v => Number.isFinite(v) && v >= 0));
		}
	}
});

test('facility queue limits admission without destroying rejected stock', () => {
	main.setup(START_SEED, 'a');
	const town = 20 * world.size + 20;
	const source = town - 1;
	mape.pop.fill(0);
	mapePlaceSettlement(town, 20, false);
	mape.intakeSeconds[town] = 0.25;
	mapeSyncCells();
	mapeRebuildSettlements();
	mapePrepareIntake();
	assert.equal(mapeIntakeCapacity(MAPE_RES.FOOD, town), 20 * MAPE_NEED_FOOD * 0.25);
	assert.equal(mapeIntakeCapacity(MAPE_RES.FOOD, source), Infinity);
	const f = mapeAddFactory(24, 20, MAPE_FACTORY_STATE.ACTIVE);
	const factory = 20 * world.size + 24;
	mapeSyncCells();
	mape.intakeSeconds[factory] = 0.25;
	assert.equal(mapeIntakeCapacity(MAPE_RES.COAL, factory), MAPE_FACTORY_COAL * 0.25);
	assert.equal(mapeIntakeCapacity(MAPE_RES.IRON, factory), MAPE_FACTORY_IRON * 0.25);
	assert.equal(mape.factoryState[f], MAPE_FACTORY_STATE.ACTIVE);
	mapeRemoveFactory(f);
	assert.equal(mape.intakeSeconds[factory], 0, 'intake attributes retire with their facility');
	mape.goods.fill(0);
	mape.demand.fill(0);
	mape.goodsView[MAPE_RES.FOOD][source] = 100;
	mape.demandView[MAPE_RES.FOOD][town] = 1;
	mape.goodsNext.set(mape.goods);
	mapeTransportSlice(MAPE_RES.FOOD, world.size, world.terrain, mape.demand, mape.goods,
		mape.goodsNext, mape.pop, mape.workforce, mape.workforceNext, SIM_STEP_SEC,
		mape.flowX, mape.flowY, transport, mape.intakeLimits);
	const off = MAPE_RES.FOOD * world.n;
	const admitted = mape.goodsNext[off + town];
	assert.ok(Math.abs(admitted - mapeIntakeCapacity(MAPE_RES.FOOD, town)) < 1e-12);
	assert.equal(mape.goodsNext[off + source] + admitted, 100);
	mape.goods.set(mape.goodsNext);
	const held = mape.goodsNext[off + source];
	mapeTransportSlice(MAPE_RES.FOOD, world.size, world.terrain, mape.demand, mape.goods,
		mape.goodsNext, mape.pop, mape.workforce, mape.workforceNext, SIM_STEP_SEC,
		mape.flowX, mape.flowY, transport, mape.intakeLimits);
	assert.equal(mape.goodsNext[off + source], held, 'full gates hold rejected stock at source');
	assert.equal(mape.goodsNext[off + town], admitted);
	mape.goods.set(mape.goodsNext);
	mape.massIn = mape.massOut = mape.transit = 0;
	mape.initialGoods = mapeGoodsTotal();
	mapeUseDiffusionStock(SIM_STEP_SEC);
	assert.ok(mape.goodsView[MAPE_RES.FOOD][town] < admitted);
	assert.ok(Math.abs(mapeLedgerResidual()) < 1e-12);
	main.setup(START_SEED, 'a');
	assert.ok(mape.intakeSeconds.every(v => v === 0), 'replay clears facility intake attributes');
});

function roadFixture() {
	main.setup(START_SEED, 'a');
	world.terrain.fill(TERRAIN.MEADOW);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = 0;
	mape.mineCount = 0;
	mape.workshopCount = 0;
	mape.goods.fill(0);
	mape.demand.fill(0);
	mapeSyncCells();
	mape.surplusFeedback = true;
}

function near(actual, expected) {
	assert.ok(Math.abs(actual - expected) < 1e-4, actual + ' != ' + expected);
}

test('road pulse uses cheapest terrain time, routes around water, and clears removed buyers', () => {
	roadFixture();
	const size = world.size;
	const town = 20 * size + 20;
	const target = town + 4;
	mape.pop[town] = 20;
	world.terrain[town + 1] = TERRAIN.WATER;
	// A direct swamp path costs more than the six-step meadow detour.
	world.terrain[town + 2] = TERRAIN.SWAMP;
	transportRebuild();
	mapeRoadDemand(SIM_STEP_SEC);
	const bid = mapeRoadPrice(MAPE_RES.FOOD, 0, 0);
	const field = mape.demandView[MAPE_RES.FOOD];
	near(field[target], bid - 6 * MAPE_ROAD_COST);
	assert.equal(field[town + 1], 0);
	// A complete wall is not crossed, however high the buyer's bid.
	for (let y = 0; y < size; y++) world.terrain[y * size + 21] = TERRAIN.WATER;
	transportRebuild();
	mapeRoadDemand(SIM_STEP_SEC);
	assert.equal(field[target], 0);
	mape.pop[town] = 0;
	mapeRoadDemand(SIM_STEP_SEC);
	assert.ok(field.every(v => v === 0));
});

test('road envelope selects the best net buyer and reserves speed one for half-cost roads', () => {
	roadFixture();
	const left = 20 * world.size + 20;
	const right = left + 8;
	const field = mape.demandView[MAPE_RES.GOODS];
	field[left] = 2;
	field[right] = 3;
	transportSpreadPrice(field, 0, MAPE_ROAD_COST);
	near(field[left + 1], 3 - 7 * MAPE_ROAD_COST);
	field.fill(0);
	field[left] = 2;
	transport.condR.fill(1);
	transport.condD.fill(1);
	transportSpreadPrice(field, 0, MAPE_ROAD_COST);
	near(field[left + 1], 2 - 0.5 * MAPE_ROAD_COST);
});

test('road uses Sites stock law, shared antidemand and factory input buyers without moving mass', () => {
	roadFixture();
	const town = 20 * world.size + 20;
	const pile = town + 2;
	mape.pop[town] = 20;
	mape.goodsView[MAPE_RES.FOOD][town] = 4;
	mape.goodsView[MAPE_RES.FOOD][pile] = 10;
	const factory = mapeAddFactory(28, 20, MAPE_FACTORY_STATE.IDLE);
	mapeSyncCells();
	const before = mape.goods.slice();
	mape.surplusFeedback = false;
	mapeRoadDemand(SIM_STEP_SEC);
	const without = mape.demand.slice();
	near(mape.demandView[MAPE_RES.FOOD][town], mapeRoadPrice(MAPE_RES.FOOD, 4, 0));
	near(mape.demandView[MAPE_RES.IRON][town + 8], mapeRoadPrice(MAPE_RES.IRON, 0, 0));
	mape.surplusFeedback = true;
	mapeRoadDemand(SIM_STEP_SEC);
	near(mape.demandView[MAPE_RES.FOOD][pile], without[MAPE_RES.FOOD * world.n + pile] - 10 * MAPE_STOCK_SIGNAL * SIM_STEP_SEC);
	assert.deepEqual(mape.goods, before);
	assert.equal(mape.transit, 0);
	assert.equal(mape.factoryState[factory], MAPE_FACTORY_STATE.IDLE);
	mape.pop[town] = 0;
	mapeRemoveFactory(factory);
	mapeRoadDemand(SIM_STEP_SEC);
	assert.ok(mape.demandView[MAPE_RES.FOOD][pile] < 0, 'stock alone is signed antidemand');
});

test('shared scan margin uses delivered input asks, forward reserves and blocked routes', () => {
	roadFixture();
	const at = 20 * world.size + 20;
	const source = at + 4;
	mape.goodsView[MAPE_RES.LOGS][source] = 20;
	mape.demandView[MAPE_RES.GOODS][at] = 10;
	const expected = 10 - mapeRoadPrice(MAPE_RES.LOGS, 20, 4);
	near(mapeScanMargin(at, MAPE_FACTORY_KIND.WOOD), expected);
	mape.pop[source] = 1000;
	assert.equal(mapeScanMargin(at, MAPE_FACTORY_KIND.WOOD), -Infinity, 'working buffer is not a seller');
	mape.pop[source] = 0;
	for (let y = 0; y < world.size; y++) world.terrain[y * world.size + 21] = TERRAIN.WATER;
	transportRebuild();
	assert.equal(mapeScanMargin(at, MAPE_FACTORY_KIND.WOOD), -Infinity);
});

test('price switches rebuild only signals; road replay is deterministic and runs for 120 seconds', () => {
	for (const scene of ['a', 'b']) {
		let replay;
		for (let run = 0; run < 2; run++) {
			mape.priceFlow = 'diffusion';
			main.setup(START_SEED, scene);
			const stocks = mape.goods.slice();
			const people = mape.pop.slice();
			const money = mapeKernelTotal();
			for (const price of ['road', 'diffusion', 'road']) assert.equal(mapeSetTransfer('priceFlow', price), true);
			assert.deepEqual(mape.goods, stocks);
			assert.deepEqual(mape.pop, people);
			assert.equal(mapeKernelTotal(), money);
			assert.equal(clock.seconds, 0);
			assert.equal(mape.itemFlow, 'diffusion');
			assert.equal(mape.workerFlow, 'diffusion');
			const warmed = snapshot();
			assert.equal(mapeSetTransfer('priceFlow', 'road'), false);
			assert.equal(snapshot(), warmed);
			for (let k = 0; k < 120; k++) main.step(SIM_STEP_SEC);
			if (run === 0) replay = snapshot();
			else assert.equal(snapshot(), replay);
		}
		for (let k = 120; k < 2400; k++) main.step(SIM_STEP_SEC);
		assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7);
		assert.ok(Math.abs(mapePopResidual()) < 1e-3);
		assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9);
		assert.ok(mape.goods.every(v => Number.isFinite(v) && v >= 0));
		assert.ok(mape.demand.every(Number.isFinite));
		assert.equal(mape.transit, 0);
		assert.ok(mape.massOut > 0, 'shared stock metabolism consumes deliveries');
	}
});

test('road leaves the shared CO2 law and settlement market trade intact', () => {
	main.setup(START_SEED, 'a');
	const town = mape.settleCells[0];
	const co2 = mape.demandView[MAPE_RES.CO2].slice();
	mape.priceFlow = 'diffusion';
	mapeStepPrices(SIM_STEP_SEC);
	const diffused = mape.demandView[MAPE_RES.CO2].slice();
	mape.demandView[MAPE_RES.CO2].set(co2);
	mape.priceFlow = 'road';
	mapeStepPrices(SIM_STEP_SEC);
	assert.deepEqual(mape.demandView[MAPE_RES.CO2], diffused);
	near(mapeRoadPrice(MAPE_RES.FOOD, 4, 3), RES_BASE_VALUE[RES.FOOD] * RES_REF_STOCK[RES.FOOD] / 5 + 3 * MAPE_ROAD_COST);
	economy.inventory[RES.ORE] = 5;
	assert.ok(mapeSell(RES.ORE, town) > 0);
	assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7);
	assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9);
	mapeProduceStock(MAPE_RES.GOODS, town, 2);
	assert.ok(mapeBuySupplies(town, 5) > 0);
	assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7);
	assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9);
});

test('both worker modes share the tick and conserve goods, population and money', () => {
	for (const scene of ['', 'a', 'b']) {
		for (const flow of MAPE_TRANSFER_MODES.workerFlow) {
			main.setup(START_SEED, scene);
			mapeSetTransfer('workerFlow', flow);
			for (let k = 0; k < 200; k++) main.step(SIM_STEP_SEC);
			assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7, 'goods ledger: ' + scene + flow);
			assert.ok(Math.abs(mapePopResidual()) < 1e-3, 'population ledger: ' + scene + flow);
			assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9, 'money ledger: ' + scene + flow);
			assert.ok(mape.demand.every(Number.isFinite));
			assert.ok(mape.goods.every(v => Number.isFinite(v) && v >= 0));
			if (flow === 'particles') {
				let binned = 0;
				for (let i = 0; i < world.n; i++) binned += mape.wfFresh[i] + mape.wfDepleted[i];
				assert.ok(mapeWorkersTotal() > 0, 'residents seeded as walkers');
				assert.ok(Math.abs(binned - mapeWorkersTotal()) < 1e-9, 'walker bins account for every worker');
			}
		}
	}
	mapeSetTransfer('workerFlow', 'diffusion');
});

test('particle walkers staff a job, carry the wage home and bank it with residents', () => {
	main.setup(START_SEED, 'a');
	world.terrain.fill(TERRAIN.MEADOW);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.goods.fill(0);
	mape.demand.fill(0);
	const size = world.size, town = 20 * size + 20;
	mape.pop[town] = 20;
	mapeAddFactory(22, 20, MAPE_FACTORY_STATE.ACTIVE);
	mapeSyncCells();
	mapeRebuildSettlements();
	assert.equal(mapeSetTransfer('workerFlow', 'particles'), true);
	assert.equal(mapeWorkersTotal(), 20);
	const job = town + 2;
	mape.jobNeed[job] = 4;
	mape.workforce.fill(0);
	mape.workforce[job] = 1;
	mape.workforce[job - 1] = 0.5;
	for (let k = 0; k < 40; k++) mapeWorkersStep(SIM_STEP_SEC);
	assert.equal(mapeWorkers.shiftAt[job], 4, 'admission stops at the slot count');
	assert.ok(mapeWorkPresent(job) >= 4, 'walkers climb the pull and staff the slot');
	// The bill prices the on-site crew exactly as the fluid pool would.
	const owedBefore = mapeGold.owed[GOLD_PAY_WAGE][job];
	mapeGold.priceLabor[job] = 10;
	mapeGoldBill(SIM_STEP_SEC);
	near(mapeGold.owed[GOLD_PAY_WAGE][job] - owedBefore, mapeWorkPresent(job) * 10 * SIM_STEP_SEC);
	// Back a wage from the town purse and hand it to the crew: nothing may be minted or lost.
	mapeKernelWriteInterface();
	mapeGoldWriteInterface();
	const before = mapeMoneyResidual();
	mapeGold.workerPurse[town] -= 7;
	mape.money[town] -= 7;
	mapeGold.coin[GOLD_PAY_WAGE][job] += 7;
	mapeMoney.pay[world.n + job] += 7;
	mapeGoldPayCrew(job);
	mapeGoldWriteInterface();
	assert.equal(mapeGold.coin[GOLD_PAY_WAGE][job], 0, 'the crew takes the wage coin');
	assert.ok(Math.abs(mapeWorkersCarried() - 7) < 1e-12, 'carried gold holds the wage');
	assert.ok(Math.abs(mapeMoneyResidual() - before) < 1e-9, 'the wage moved, nothing minted');
	mapeWorkersBankAll();
	assert.equal(mapeWorkersCarried(), 0, 'rest banks every coin with the residents');
	assert.ok(Math.abs(mapeMoneyResidual() - before) < 1e-9, 'banking keeps the ledger exact');
	mapeSetTransfer('workerFlow', 'diffusion');
});
