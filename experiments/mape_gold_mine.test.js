// owns: staffed wood-gated gold extraction gate — finite dig to owner cash, wood outage halts, conservation holds
// run: node --test experiments/mape_gold_mine.test.js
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

const run = code => vm.runInThisContext(code);
const near = (a, b, eps = 1e-7) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

function goldMine() {
	for (let m = 0; m < mape.mineCount; m++) {
		if (mape.mineRes[m] === MAPE_MINE_GOLD) return m;
	}
	return -1;
}

function unlockGold(m) {
	const slot = mape.mineSite[m];
	sites.state[slot] = SITE_STATE.VISIBLE;
	sites.claim[slot] = FACTION_PLAYER + 1;
	territoryAddSource(FACTION_PLAYER, mape.mineX[m], mape.mineY[m], SITE_SOURCE_STRENGTH, SITE_SOURCE_RADIUS, SITE_SOURCE_DECAY);
	investigation.progress[mape.mineY[m] * world.size + mape.mineX[m]] = 1;
	mapeUnlockMine(m);
}

test('gold deposits seed as locked gold mines with no goods stock and no minted gold', () => {
	main.setup(20261117, '');
	const m = goldMine();
	assert.ok(m >= 0, 'a gold mine is seeded');
	assert.equal(mape.mineUnlocked[m], 0);
	assert.equal(sites.kind[mape.mineSite[m]], SITE.GOLD_DEPOSIT);
	assert.equal(sites.stock[mape.mineSite[m]], SITE_GOLD_DEPOSIT_STOCK);
	assert.equal(mapeMoney.minted, 0);
	assert.equal(mapeGold.mined, 0);
	// No ITEM_GOLD: the goods ledger stays finite and the gold mine holds no coal/iron stock.
	for (let i = 0; i < mape.goods.length; i++) assert.ok(Number.isFinite(mape.goods[i]));
	near(run('mapeMoneyResidual()'), 0, 1e-9);
});

test('staffed wood-gated dig credits owner cash with conservation', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	// Bootstrap timber arrives on unlock so the first shift never deadlocks.
	assert.ok(mape.goods[MAPE_RES.LOGS * world.n + idx] >= MAPE_GOLD_START_WOOD - 1e-9);
	// Staff the mine and keep it fed: pin fresh workforce on the cell each step.
	const stock0 = sites.stock[mape.mineSite[m]];
	const minted0 = mapeMoney.minted;
	const total0 = run('mapeKernelTotal()');
	for (let k = 0; k < 200; k++) {
		mape.wfFresh[idx] = MAPE_MINE_WORKERS;
		main.step(SIM_STEP_SEC);
	}
	const dug = mapeMoney.minted - minted0;
	assert.ok(dug > 0, 'dig produces gold, got ' + dug);
	assert.ok(sites.stock[mape.mineSite[m]] < stock0, 'finite deposit depletes');
	near(run('mapeGold.mined'), dug, 1e-9);
	near(run('mapeKernelTotal()'), total0 + dug, 1e-6);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	// Spending may empty cash between shifts; isolate the issuance to verify its payee.
	const owner = run(`mapeKernel.mineOwner[${m}]`);
	assert.ok(owner > 0, 'gold mine has an owner');
	const cash0 = run(`mapeKernel.ownerCash[${owner}]`);
	run(`mapeGoldDig(${idx}, 0.125)`);
	near(run(`mapeKernel.ownerCash[${owner}]`), cash0 + 0.125, 1e-9);
	run('mapeKernelWriteInterface()');
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	// Wood was consumed for the dig.
	assert.ok(mape.goods[MAPE_RES.LOGS * world.n + idx] < MAPE_GOLD_START_WOOD + 1e-9, 'wood consumed');
});

test('wood outage halts extraction and resupply restarts it', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	mape.goods[MAPE_RES.LOGS * world.n + idx] = 0;
	const minted0 = mapeMoney.minted;
	for (let k = 0; k < 100; k++) {
		mape.wfFresh[idx] = MAPE_MINE_WORKERS;
		main.step(SIM_STEP_SEC);
	}
	near(mapeMoney.minted, minted0, 1e-9);
	mape.goods[MAPE_RES.LOGS * world.n + idx] = 5;
	for (let k = 0; k < 100; k++) {
		mape.wfFresh[idx] = MAPE_MINE_WORKERS;
		main.step(SIM_STEP_SEC);
	}
	assert.ok(mapeMoney.minted > minted0, 'resupply restarts the dig');
	near(run('mapeMoneyResidual()'), 0, 1e-9);
});

test('gold mine posts log demand and intake and a labor bid', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	assert.ok(mapeIntakeRate(MAPE_RES.LOGS, idx) > 0, 'gold mine buys logs');
	assert.equal(mapeIntakeRate(MAPE_RES.COAL, idx), 0);
	mapeInjectDemand(SIM_STEP_SEC);
	assert.ok(mape.demand[MAPE_RES.LOGS * world.n + idx] > 0, 'log demand at gold mine');
	assert.ok(run(`mapeGoldMineLaborBid(${idx})`) > 0, 'gold mine bids for labor');
});

test('finite deposit exhausts and then digs no more', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const slot = mape.mineSite[m];
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	sites.stock[slot] = 0.05;
	mape.goods[MAPE_RES.LOGS * world.n + idx] = 10;
	const minted0 = mapeMoney.minted;
	for (let k = 0; k < 200; k++) {
		mape.wfFresh[idx] = MAPE_MINE_WORKERS;
		main.step(SIM_STEP_SEC);
	}
	assert.ok(mapeMoney.minted > minted0, 'last grams dig');
	assert.ok(sites.stock[slot] <= 1e-9, 'deposit exhausted');
	const minted1 = mapeMoney.minted;
	for (let k = 0; k < 100; k++) {
		mape.wfFresh[idx] = MAPE_MINE_WORKERS;
		main.step(SIM_STEP_SEC);
	}
	near(mapeMoney.minted, minted1, 1e-9);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
});

test('timber alone cannot produce gold without workers', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	mape.wfFresh[idx] = 0;
	const stock = sites.stock[mape.mineSite[m]];
	mapeStepMines(SIM_STEP_SEC);
	assert.equal(sites.stock[mape.mineSite[m]], stock);
	assert.equal(mapeMoney.minted, 0);
	near(mapeLedgerResidual(), 0, 1e-7);
});
