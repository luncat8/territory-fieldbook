// Owns: natural-trade tests for plan T.1-T.4 — cash-backed bids, pile coalescing, hamlet wood, financed founding, bank takeover.
// Edit for: the natural trade rules in goods.js/settlement.js/founding.js and their draft alignment.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'banks.js', 'goods.js', 'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

function run(model, seconds) {
	for (let n = 0; n < Math.round(seconds / ECONOMY_DT); n++) model.step();
}

function goldExact(model, label) {
	assert.ok(Math.abs(model.money.total() - (model.money.initial + model.money.mined)) < 1e-9, label + ': gold conservation');
}

test('a town posts only cash-backed commodity bids — one minimum parcel is always payable', () => {
	const model = new PriceEconomy();
	const town = economyIndex(9, 20);
	model.money.purse[town] = 0.001;
	const bid = model.towns.coalBid(town);
	const minParcel = model.stocks[ITEM_COAL][town] > 0 ? SPAWN_DUST : 1e-9;
	assert.ok(minParcel * bid <= model.money.cashAt(town) + 1e-15, 'posted coal bid is payable for one minimum parcel');
	const brokeBid = model.towns.goodsBid(town);
	const goodsParcel = (model.stocks[ITEM_GOODS][town] > 0 ? SPAWN_DUST : 1e-9) * brokeBid;
	assert.ok(goodsParcel <= model.money.cashAt(town) + 1e-15, 'posted goods bid is payable for one minimum parcel');
});

test('queued parcels at a saturated buyer coalesce into one pile per kind, payee and facility', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	const road = economyIndex(20, 14);
	for (let n = 0; n < 30; n++) assert.equal(model.goodsPool.emit(ITEM_COAL, road, 0.15, 0.01), true);
	model.producedCoal += 4.5;
	model.goodsPool.stepMove();
	model.goodsPool.coalesceCell();
	assert.equal(model.goodsPool.count, 1, '30 queued coal batches merge into one particle slot');
	assert.ok(Math.abs(model.goodsPool.amount[0] - 4.5) < 1e-12);
	assert.ok(Math.abs(model.goodsPool.factoryCost[0] - 0.3) < 1e-12, 'cost basis accumulates');
	// Moving cargo is never merged: a second stream in flight stays separate.
	const moving = economyIndex(24, 14);
	assert.equal(model.goodsPool.emit(ITEM_COAL, moving, 0.15, 0.01), true);
	model.producedCoal += 0.15;
	model.goodsPool.coalesceCell();
	assert.equal(model.goodsPool.count, 2, 'the stationary pile does not absorb cargo elsewhere');
});

test('a restarted pile dispatches carts in one burst so road visuals stay a stream of normal-sized loads', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	// Park the parcels first: with a flat zero price field every emitted batch is stationary, so coalescing
	// merges them into one restarted pile — the scenario a saturated buyer leaves behind (plan T.2).
	const town = economyIndex(24, 14);
	model.setActor(town, ECONOMY_TOWN);
	model.money.fund(town, 50);
	model.goodsPool.cap[ITEM_COAL][town] = 10;
	model.priceCoal.fill(0);
	const road = economyIndex(16, 14);
	for (let n = 0; n < 20; n++) assert.equal(model.goodsPool.emit(ITEM_COAL, road, 0.15, 0.01), true);
	model.producedCoal += 3;
	model.goodsPool.stepMove();
	model.goodsPool.coalesceCell();
	assert.equal(model.goodsPool.count, 1);
	// Then open the buyer's bid as a descending price gradient along the row: the restarted pile advances
	// and sheds unit carts; coalescing re-merges same-cell strays but the one-shot flag forbids re-splitting.
	for (let x = 16; x <= 24; x++) model.priceCoal[economyIndex(x, 14)] = 0.2 + 0.1 * (x - 16);
	let sawSplit = false, maxCount = 0;
	for (let t = 0; t < 30; t++) {
		model.goodsPool.stepMove();
		maxCount = Math.max(maxCount, model.goodsPool.count);
		if (model.goodsPool.count >= 2) sawSplit = true;
		model.goodsPool.coalesceCell();
	}
	assert.ok(sawSplit, 'a moving pile above 2 units dispatches unit carts');
	assert.ok(maxCount === 2, `one-shot split sheds exactly one cart per episode, max count ${maxCount}`);
	let mass = 0;
	for (let p = 0; p < model.goodsPool.count; p++) mass += model.goodsPool.amount[p];
	assert.ok(Math.abs(mass - 3) < 1e-9, 'splitting conserves mass exactly');
});

test('long mixed run: coal and wood never spoil, the pool stays far below cap and gold is conserved', () => {
	const model = new PriceEconomy();
	model.scenario.goldPerWorker = 14;
	model.reset();
	run(model, 200);
	assert.equal(model.goodsPool.spoiled[ITEM_COAL], 0, 'coal never expires into spoiled');
	assert.equal(model.goodsPool.spoiled[ITEM_WOOD], 0, 'wood never expires into spoiled');
	assert.ok(model.goodsPool.count < 800, `coalescing keeps the pool small, got ${model.goodsPool.count}`);
	assert.ok(model.producedCoal > 8, 'reference chain still produces coal');
	assert.ok(model.producedWood > 2, 'forestry chain still runs');
	goldExact(model, 'long run');
});

test('a penniless young hamlet with forest and no sawmill reaches its first wood tier by self-gathering', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	// Put the hamlet on the most forested walkable cell so felling has stock.
	let site = -1, bestForest = 0;
	for (let i = 0; i < ECONOMY_SIZE; i++) {
		if (model.land.terrain[i] === TERRAIN_WATER) continue;
		const cover = model.settlements.sumAround(model.settlements.forest, i, 2);
		if (cover > bestForest) { bestForest = cover; site = i; }
	}
	assert.ok(site >= 0 && bestForest > 1, 'expected a forested hamlet site');
	assert.equal(model.setActor(site, ECONOMY_TOWN), true);
	model.settlements.tier[site] = 0;
	const dx = (site % ECONOMY_WIDTH) + 0.5, dy = Math.floor(site / ECONOMY_WIDTH) + 0.5;
	for (let n = 0; n < 5; n++) {
		model.workers.spawn(dx, dy, WORKER_STILL, 0, 0, 1, true);
		model.money.recordFunding(0);
	}
	model.rebuildCellView();
	run(model, 90);
	assert.ok(model.settlements.felled > 0, 'hamlet occupants felled local forest');
	assert.ok(model.settlements.tier[site] > 0, `young town tier grew from self-gathering, got ${model.settlements.tier[site]}`);
	assert.ok(model.settlements.isYoungTown(site) === false || model.settlements.tier[site] >= 0.5, 'hamlet reached the wood tier cap region');
});

test('mature towns consume upkeep wood and expand rooms only from the wood store above the built peak', () => {
	const model = new PriceEconomy();
	const town = economyIndex(28, 12);
	assert.ok(model.settlements.tier[town] >= 1, 'reference town is mature');
	const target = model.settlements.woodTarget(town);
	assert.ok(target > 0, 'mature towns keep a wood target for upkeep and room growth');
	model.wood[town] = 1;
	const consumedBefore = model.consumedWood;
	run(model, 10);
	assert.ok(model.consumedWood > consumedBefore, 'mature town burned upkeep wood');
	assert.ok(model.wood[town] < 1, 'upkeep drew from the town wood store');
	// Mechanism of plan T.3: expansion above the built peak converts WOOD_PER_ROOM wood per room, so an
	// empty store freezes growth at the peak and funded wood resumes it. Called directly to stay hermetic.
	model.rooms[town] = model.towns.builtPeak[town] = 10;
	model.wood[town] = 0;
	assert.equal(model.towns.woodLimitedDelta(town, 0.5), 0, 'no wood — expansion past the peak is frozen');
	model.wood[town] = 5;
	assert.ok(model.towns.woodLimitedDelta(town, 0.5) > 0.49, 'funded wood allows the full expansion delta');
	assert.ok(model.wood[town] > 4 && model.wood[town] < 5, 'expansion drew WOOD_PER_ROOM wood from the store');
	goldExact(model, 'mature town');
});

test('penniless free workers found a mine on bank working capital and never pay a stake', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	const townCell = economyIndex(12, 9);
	const factoryCell = economyIndex(9, 8);
	model.setActor(townCell, ECONOMY_TOWN);
	model.setActor(factoryCell, ECONOMY_FACTORY);
	model.money.fund(factoryCell, 12);
	model.money.fund(townCell, 12);
	// Capitalize the bank through the canonical zero-mint charter so the ladder can reach its bank rung.
	model.money.fundOwner(1, 2);
	assert.ok(model.bank.charterFromOwners(1) >= 0.1, 'charter converted owner gold into bank reserve');
	let depositCell = -1;
	for (let y = 5; y <= 11 && depositCell < 0; y++) {
		for (let x = 5; x <= 11 && depositCell < 0; x++) {
			const c = economyIndex(x, y);
			if (model.founding.deposit[c] && model.land.terrain[c] !== TERRAIN_WATER && !model.actors[c]) depositCell = c;
		}
	}
	assert.ok(depositCell >= 0, 'expected a walkable coal deposit near the factory');
	const dx = (depositCell % ECONOMY_WIDTH) + 0.5, dy = Math.floor(depositCell / ECONOMY_WIDTH) + 0.5;
	for (let n = 0; n < 8; n++) {
		model.workers.spawn(dx, dy, WORKER_STILL, 0, 0, 0.95, true);
		model.money.recordFunding(0);
	}
	const walletSum = (() => { let s = 0; for (let w = 0; w < model.workers.count; w++) s += model.workers.gold[w] + model.money.workerNotes(w); return s; })();
	assert.ok(model.bank.reserve > 0.1, 'scenario bank has lendable gold');
	run(model, 40);
	assert.ok(model.founding.founded >= 1, `penniless idle workers should found via the bank, got ${model.founding.founded}`);
	assert.ok(model.founding.completed >= 1, 'sweat-equity construction completes');
	assert.ok(model.bank.loans >= 1, 'the bank lent working capital (no stake was available)');
	goldExact(model, 'bank-financed founding');
});

test('an insolvent firm transfers to bank custody intact and resells to a funded buyer', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	const townCell = economyIndex(24, 14);
	const factoryCell = economyIndex(20, 14);
	model.setActor(townCell, ECONOMY_TOWN);
	model.setActor(factoryCell, ECONOMY_FACTORY);
	model.money.fund(townCell, 30);
	// The hire rests one cell away: a worker inside the firm's own pool counts as staff and blocks the death test.
	const hire = model.workers.spawn(21.5, 14.5, WORKER_STILL, 0, 0, 1, true);
	model.money.recordFunding(0);
	// Manufacture insolvency: the owner holds no cash but owes one unpaid wage claim.
	const owner = model.owners.ownerAt(factoryCell);
	model.owners.cash[owner] = 0;
	model.owners.owed[owner] = 0.5;
	model.money.addClaim(owner, model.workers.id[hire], 0.5);
	run(model, 55);
	assert.equal(model.owners.bankOwned[factoryCell], 1, 'dead firm seized into bank custody');
	assert.equal(model.actors[factoryCell], ECONOMY_FACTORY, 'the building is never erased');
	const unpaidBefore = model.money.unpaidWages(model.workers.id[hire]);
	assert.ok(unpaidBefore >= 0.5 - 1e-9, 'worker wage claims survive the seizure');
	// A funded buyer appears and the bank resells the site once demand clears the gate again. Derived prices
	// keep the liquidation price cent-scale, so one sale repays only part of a large claim — but every cent
	// of proceeds must repay the wage claims before the bank keeps anything (plan T.4 waterfall).
	const buyer = model.workers.spawn(24.5, 14.5, WORKER_STILL, 0, 20, 1, true);
	model.money.recordFunding(20);
	model.priceLabor[factoryCell] = 3;
	model.priceGoods[factoryCell] = Math.max(model.optimizer.itemGate(ITEM_GOODS, factoryCell) * 2, 0.5);
	run(model, 30);
	assert.equal(model.owners.bankOwned[factoryCell] === 0 && model.founding.resold >= 1, true, 'bank resold the dormant site');
	assert.equal(model.actors[factoryCell], ECONOMY_FACTORY, 'resold site is the same building');
	assert.ok(model.money.unpaidWages(model.workers.id[hire]) < unpaidBefore - 1e-12, 'liquidation proceeds repaid the unpaid wage claims first');
	assert.ok(model.bank.reserve <= 1e-12, 'with claims outstanding the bank kept no sale remainder');
	goldExact(model, 'seizure and resale');
});
