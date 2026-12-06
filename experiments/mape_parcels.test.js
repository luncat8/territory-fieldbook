// owns: particle item transfer gates — depot launch, gradient climb, doorstep handover, admission
// settlement, conservation, switch-back and delivery parity against diffusion items
// run: node --test experiments/mape_parcels.test.js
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

function near(actual, expected, eps = 1e-9) {
	assert.ok(Math.abs(actual - expected) < eps, actual + ' != ' + expected);
}

function salesHeld() {
	let sum = mapeSales.transportGold;
	for (let k = 0; k < mapeSales.transportNotes.length; k++) sum += mapeSales.transportNotes[k];
	return sum;
}

function parcelBalance() {
	const P = mapeParcels;
	return P.launched - P.admitted - P.spoiled - mapeParcelTotal();
}

function snapshot() {
	return JSON.stringify([clock, random.seed, mape.goods, mape.demand, mape.pop, mape.transit,
		mapeParcels.count, Array.from(mapeParcels.x.subarray(0, mapeParcels.count)), mapeKernelTotal(), mapeSales.sales]);
}

test('a depot ships loads up a static price ramp into a town, paying haul effort', () => {
	main.setup(START_SEED, 'a');
	mapeSetTransfer('itemFlow', 'particles');
	world.terrain.fill(TERRAIN.MEADOW);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.goods.fill(0);
	mapeSyncCells();
	const size = world.size, n = world.n, town = 20 * size + 20, depot = town + 6;
	mape.pop[town] = 20;
	mape.goods[MAPE_RES.COAL * n + depot] = 3;
	mape.initialGoods = mapeGoodsTotal();
	mape.massIn = mape.massOut = 0;
	const work = mape.transportWork;
	for (let k = 0; k < 160; k++) {
		for (let i = 0; i < n; i++) mape.demand[MAPE_RES.COAL * n + i] = 20 - Math.hypot(i % size - 20, ((i / size) | 0) - 20);
		mapeParcelStep(SIM_STEP_SEC);
	}
	assert.ok(mape.goodsView[MAPE_RES.COAL][town] > 0.5, 'coal reached the town');
	assert.equal(mape.goodsView[MAPE_RES.COAL][depot] < 3, true);
	assert.ok(mape.transportWork > work, 'hauling costs effort');
	near(parcelBalance(), 0);
	assert.ok(Math.abs(mapeLedgerResidual()) < 1e-9);
});

test('admission settles on the spot, bills what cash does not cover and keeps money exact', () => {
	main.setup(START_SEED, 'a');
	mapeSetTransfer('itemFlow', 'particles');
	for (let k = 0; k < 40; k++) main.step(SIM_STEP_SEC);
	const n = world.n, town = mape.settleCells[0], slot = MAPE_RES.COAL * n + town;
	const P = mapeParcels;
	mapeParcelSyncBuyers();
	assert.equal((P.buyers[town] >> MAPE_RES.COAL) & 1, 1);
	assert.equal((P.buyers[town] >> MAPE_RES.IRON) & 1, 0, 'towns do not buy iron');
	mape.initialGoods -= mape.goods[slot];
	mape.goods[slot] = 0;
	mapeParcelEmit(MAPE_RES.COAL, town, 1);
	mape.initialGoods += 1;
	const p = P.count - 1;
	P.haul[p] = 0.01;
	const bid = mapeSalesBid(MAPE_RES.COAL, town);
	assert.ok(bid > 0);
	const owed = mapeGold.owed[GOLD_PAY_COAL][town], sales = mapeSales.sales, held = salesHeld();
	mapeParcelAdmit(p, town);
	near(mape.goods[slot], 1);
	near(P.amount[p], 0);
	near(mapeSales.sales - sales + mapeGold.owed[GOLD_PAY_COAL][town] - owed, bid);
	assert.ok(salesHeld() - held <= 0.01 + 1e-12, 'haul share goes to the transport account first');
	mapeParcelMerge();
	mape.transit = mapeParcelTotal();
	// The banked snapshot refreshes once per tick, after the parcel step.
	mapeKernelWriteInterface();
	assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7);
	assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9);
});

test('a load beside a buyer with room hands over across the last edge', () => {
	main.setup(START_SEED, 'a');
	mapeSetTransfer('itemFlow', 'particles');
	const n = world.n, town = mape.settleCells[0];
	mapeParcelSyncBuyers();
	let side = -1;
	for (const j of [town - 1, town + 1, town - world.size, town + world.size]) {
		if (side < 0 && transport.speed[j] > 0 && !((mapeParcels.buyers[j] >> MAPE_RES.FOOD) & 1)) side = j;
	}
	assert.ok(side >= 0);
	mape.initialGoods -= mape.goods[MAPE_RES.FOOD * n + town];
	mape.goods[MAPE_RES.FOOD * n + town] = 0;
	mapeParcelEmit(MAPE_RES.FOOD, side, 0.5);
	mape.initialGoods += 0.5;
	mapeParcelDoorstep(mapeParcels.count - 1, side, MAPE_RES.FOOD);
	near(mape.goods[MAPE_RES.FOOD * n + town], 0.5);
});

test('particle items conserve goods, population and money in both price modes and replay exactly', () => {
	for (const scene of ['', 'a', 'b']) {
		for (const price of MAPE_TRANSFER_MODES.priceFlow) {
			main.setup(START_SEED, scene);
			mapeSetTransfer('priceFlow', price);
			mapeSetTransfer('itemFlow', 'particles');
			assert.equal(mape.itemFlow, 'particles');
			for (let k = 0; k < 200; k++) main.step(SIM_STEP_SEC);
			const tag = scene + ':' + price;
			assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7, 'goods ledger ' + tag);
			assert.ok(Math.abs(mapePopResidual()) < 1e-3, 'population ledger ' + tag);
			assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9, 'money ledger ' + tag);
			assert.ok(Math.abs(mapeKernelNoteDrift(0)) < 1e-9, 'note drift ' + tag);
			assert.ok(Math.abs(parcelBalance()) < 1e-9, 'parcel ledger ' + tag);
			assert.equal(mape.transit, mapeParcelTotal());
			assert.ok(mapeParcels.count > 0 && mapeParcels.count <= mapeParcels.cap);
			assert.ok(mape.goods.every(v => Number.isFinite(v) && v >= 0));
			assert.ok(mape.demand.every(Number.isFinite));
			// Switching back drops every load into the stock of its cell.
			const total = mapeGoodsTotal() + mape.transit;
			assert.equal(mapeSetTransfer('itemFlow', 'diffusion'), true);
			assert.equal(mapeParcels.count, 0);
			assert.equal(mape.transit, 0);
			near(mapeGoodsTotal(), total, 1e-9);
			assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7);
		}
	}
	let replay;
	for (let run = 0; run < 2; run++) {
		main.setup(START_SEED, 'a');
		mapeSetTransfer('itemFlow', 'particles');
		for (let k = 0; k < 120; k++) main.step(SIM_STEP_SEC);
		if (run === 0) replay = snapshot();
		else assert.equal(snapshot(), replay);
	}
});

test('particle items deliver at least nine tenths of diffusion coal in the scenes', () => {
	for (const scene of ['a', 'b']) {
		const used = {};
		for (const mode of MAPE_TRANSFER_MODES.itemFlow) {
			main.setup(START_SEED, scene);
			mapeSetTransfer('itemFlow', mode);
			let coal = 0;
			for (let k = 0; k < 1200; k++) {
				main.step(SIM_STEP_SEC);
				for (let i = 0; i < world.n; i++) coal += mape.usedCoal[i];
			}
			used[mode] = coal;
		}
		assert.ok(used.particles >= 0.9 * used.diffusion, scene + ' ' + JSON.stringify(used));
		console.log('parcel_parity scene=' + scene + ' coal_diffusion=' + used.diffusion.toFixed(1) + ' coal_particles=' + used.particles.toFixed(1));
	}
});
