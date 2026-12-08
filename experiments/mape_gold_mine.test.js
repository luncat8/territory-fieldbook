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

test('timber is billed at the mine valuation, never poured free into the shaft', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	// No sawmill exists yet, so no market price has formed: the mine's own valuation still bills.
	assert.equal(run(`mapeGold.priceWood[${idx}]`), 0);
	const value = run(`mapeGoldMineWoodValue(${idx})`);
	assert.ok(value > 0, 'a log is worth something to a shaft');
	const billed0 = run('mapeGold.woodBilled');
	for (let k = 0; k < 100; k++) {
		mape.wfFresh[idx] = MAPE_MINE_WORKERS;
		main.step(SIM_STEP_SEC);
	}
	const billed = run('mapeGold.woodBilled') - billed0;
	assert.ok(billed > 0, 'diffusion timber is billed, got ' + billed);
	// The bill waits in the wood stream; the sawmill is not handed gold that never left the mine.
	assert.ok(run(`mapeGold.owed[GOLD_PAY_WOOD][${idx}]`) > 0, 'wood bill is outstanding');
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	near(run('mapeKernelTotal()'), run('mapeGoldTotal()') + run('mapeKernelBanked()'), 1e-6);
});

test('settled timber coin pays the nearest sawmill and leaves the mine purse', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	const f = mapeAddFactory(mape.mineX[m] + 2, mape.mineY[m], MAPE_FACTORY_STATE.ACTIVE, MAPE_FACTORY_KIND.SAWMILL);
	assert.ok(f >= 0, 'sawmill founded');
	const mill = mape.factoryY[f] * world.size + mape.factoryX[f];
	// One tick registers the mine as an actor cell, which is what settlement walks.
	main.step(SIM_STEP_SEC);
	assert.equal(run(`mapeGold.actors[${idx}]`), 1, 'the mine is a money actor');
	const millPurse0 = mapeGold.purse[mill];
	// The mine owes timber and holds exactly the cash to clear it; no wage claim competes here.
	run(`for (const s of [0, 1, 2, 3]) mapeGold.owed[s][${idx}] = 0; mapeGold.owed[GOLD_PAY_WOOD][${idx}] = 2; mapeGold.purse[${idx}] = 2;`);
	const minted0 = run('mapeMoney.minted');
	run('mapeGoldSettle(SIM_STEP_SEC)');
	near(run(`mapeGold.owed[GOLD_PAY_WOOD][${idx}]`), 0, 1e-9, 'wood bill cleared');
	assert.ok(run(`mapeGold.purse[${idx}]`) < 1e-3, 'the mine keeps none of the timber coin');
	near(run(`mapeGold.purse[${mill}]`) - millPurse0, 2, 1e-3, 'sawmill is paid the timber');
	// A payment is a transfer: no gold was minted to make it.
	near(run('mapeMoney.minted'), minted0, 1e-9, 'settling timber mints nothing');
	// Settling again owes no timber: the bill is gone, and no wood coin is left in transit.
	near(run(`mapeGold.owed[GOLD_PAY_WOOD][${idx}]`), 0, 1e-9);
	near(run(`mapeGold.coin[GOLD_PAY_WOOD][${idx}]`), 0, 1e-9);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
});

test('the waterfall pays the shift before the next load of timber', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	main.step(SIM_STEP_SEC);
	// The purse clears the shift but not one log of the next load; billing is off for this call so
	// no fresh wage claim joins the queue behind it.
	const wages0 = run('mapeGold.wages');
	run(`for (const s of [0, 1, 2, 3]) mapeGold.owed[s][${idx}] = 0; mapeGold.owed[GOLD_PAY_WAGE][${idx}] = 3; mapeGold.owed[GOLD_PAY_WOOD][${idx}] = 2; mapeGold.purse[${idx}] = 3;`);
	run('mapeGoldSettle(SIM_STEP_SEC)');
	near(run('mapeGold.wages') - wages0, 3, 1e-9, 'the whole purse went to the crew');
	// The purse covers the shift and not a log more: the timber bill is still whole.
	assert.ok(run(`mapeGold.owed[GOLD_PAY_WOOD][${idx}]`) > 2 - 1e-3, 'timber waits while the shift is unpaid');
	assert.ok(run(`mapeGold.purse[${idx}]`) < 1e-3, 'nothing is left for the wood');

	// Cash for the timber arrives: the sawmill — or, with no mill on the map, the nearest town —
	// is paid the outstanding bill rather than the mine pocketing it.
	const payee = run(`mapeGoldWoodPayee(${idx})`);
	assert.ok(payee > 0, 'timber has a payee');
	// Settlement also collects the town tax out of resident purses and pays crew wages, so only
	// the timber movement is checked here: the bill leaves the mine and lands on its seller.
	run(`mapeGold.purse[${idx}] = 2.5`);
	const purse1 = mapeGold.purse[payee];
	run('mapeGoldSettle(SIM_STEP_SEC)');
	near(run(`mapeGold.purse[${payee}]`) - purse1, 2, 1e-3, 'the bill is paid to its seller');
	// Settlement runs its own wage bill first, so the purse can fall a few units short of the logs;
	// what matters is that the wood bill was paid down, not hoarded at the shaft.
	assert.ok(run(`mapeGold.owed[GOLD_PAY_WOOD][${idx}]`) < 2.01e-2, 'the timber bill is paid down');
	// The mine never holds the timber coin: settlement hands it to the seller in the same call.
	assert.ok(run(`mapeGold.coin[GOLD_PAY_WOOD][${idx}]`) < 1e-9, 'no timber coin stays at the shaft');
	// No residual gate here: this test hands the purse cash out of nothing to isolate the waterfall.
});

test('a full timber buffer stops the mine bidding, an empty one restores it', () => {
	main.setup(20261117, '');
	const m = goldMine();
	unlockGold(m);
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	mape.wfFresh[idx] = MAPE_MINE_WORKERS;
	mape.goods[MAPE_RES.LOGS * world.n + idx] = 0;
	const bidEmpty = run(`mapeGoldMineWoodBid(${idx})`);
	assert.ok(bidEmpty > 0, 'an empty shaft bids for timber');
	mape.goods[MAPE_RES.LOGS * world.n + idx] = run(`mapeGoldWoodTarget(${idx})`) * 2;
	near(run(`mapeGoldMineWoodBid(${idx})`), 0, 1e-12, 'a stocked shaft stops bidding');
	// The market price a parcel pays is the valuation even with no seller and no buffer need.
	mape.goods[MAPE_RES.LOGS * world.n + idx] = 0;
	const ask = run(`mapeGoldWoodAsk(${idx})`);
	near(ask, run(`mapeGoldMineWoodValue(${idx})`), 1e-12, 'timber ask is the valuation');
	assert.ok(ask > 0);
});
