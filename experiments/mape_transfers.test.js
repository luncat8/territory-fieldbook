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
		assert.deepEqual(MAPE_TRANSFER_MODES[selector], ['diffusion']);
		assert.equal(mapeTransferAvailable(selector, 'diffusion'), true);
	}
});

test('unavailable, repeated and invalid picks are exact no-ops, including inherited keys', () => {
	const before = snapshot();
	for (const selector of ['priceFlow', 'itemFlow', 'workerFlow', 'engine', 'moneyEngine', '__proto__', 'toString']) {
		for (const mode of ['diffusion', 'road', 'particles', 'residents', 'catchment', 'queue', null, undefined, 0, 99]) {
			assert.equal(mapeSetTransfer(selector, mode), false);
			assert.equal(snapshot(), before);
		}
	}
});

test('one tick dispatcher serves both reference layouts and the survey without Sites dispatch', () => {
	const oldSitesStep = mapeStepSites;
	mapeStepSites = () => { throw new Error('retired Sites dispatch'); };
	try {
		for (const scene of ['', 'a', 'b']) {
			main.setup(START_SEED, scene);
			for (let k = 0; k < 200; k++) main.step(SIM_STEP_SEC);
			assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7, 'goods ledger: ' + scene);
			assert.ok(Math.abs(mapePopResidual()) < 1e-3, 'population ledger: ' + scene);
			assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9, 'money ledger: ' + scene);
			assert.ok(mape.demand.every(Number.isFinite));
			assert.ok(mape.goods.every(v => Number.isFinite(v) && v >= 0));
		}
	} finally {
		mapeStepSites = oldSitesStep;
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
