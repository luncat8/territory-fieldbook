// Owns: conservation, Transport Company accounting, pass-through and consignment tests for Particle Transfer B2.
// Edit for: mass/headcount/gold invariants across reference runs, actor edits and edge particle routing.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'banks.js', 'goods.js', 'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const sum = values => values.reduce((total, value) => total + value, 0);
const closeTo = (actual, expected, eps = 1e-7) => assert.ok(Math.abs(actual - expected) <= eps, `${actual} !== ${expected}`);

function run(model, seconds) {
	for (let n = 0; n < Math.round(seconds / ECONOMY_DT); n++) model.step();
}

function checkLedgers(model) {
	const { goodsPool, workers, money } = model;
	assert.ok(model.coal.every(v => Number.isFinite(v) && v >= 0));
	assert.ok(model.goods.every(v => Number.isFinite(v) && v >= 0));
	assert.ok(money.purse.every(v => Number.isFinite(v) && v >= -1e-12));
	for (let o = 0; o < model.owners.count; o++) {
		assert.ok(Number.isFinite(model.owners.cash[o]) && model.owners.cash[o] >= -1e-12);
		assert.ok(Number.isFinite(model.owners.owed[o]) && model.owners.owed[o] >= -1e-12);
	}
	for (const account of [money.transport, money.custody, model.bank.reserve]) assert.ok(Number.isFinite(account) && account >= -1e-12);
	assert.ok(goodsPool.maxProfitError <= 1e-11, `profit identity error too large: ${goodsPool.maxProfitError}`);
	for (let p = 0; p < goodsPool.count; p++) {
		assert.ok(goodsPool.amount[p] > 0 && Number.isFinite(goodsPool.amount[p]));
		assert.ok(goodsPool.transportCost[p] >= 0 && Number.isFinite(goodsPool.transportCost[p]));
		const pCell = economyIndex(Math.floor(goodsPool.x[p]), Math.floor(goodsPool.y[p]));
		assert.notEqual(model.land.terrain[pCell], TERRAIN_WATER);
	}
	for (let w = 0; w < workers.count; w++) {
		assert.ok(workers.gold[w] >= -1e-12 && Number.isFinite(workers.gold[w]));
		assert.ok(workers.tired[w] >= 0 && workers.tired[w] <= workers.amount[w] + 1e-12);
		assert.ok(workers.food[w] >= 0 && workers.food[w] <= FOOD_BAG + 1e-12);
		assert.notEqual(model.land.terrain[workers.cell[w]], TERRAIN_WATER);
	}
	const coalHeld = sum(model.coal) + goodsPool.spawnBufferTotal(ITEM_COAL) + goodsPool.inTransitTotal(ITEM_COAL) + goodsPool.groundTotal(ITEM_COAL);
	const goodsHeld = sum(model.goods) + goodsPool.spawnBufferTotal(ITEM_GOODS) + goodsPool.inTransitTotal(ITEM_GOODS);
	closeTo(model.producedCoal - model.burnedCoal - goodsPool.spoiled[ITEM_COAL], coalHeld);
	closeTo(model.producedGoods - model.consumedGoods - goodsPool.spoiled[ITEM_GOODS], goodsHeld);
	const foodHeld = sum(model.food) + goodsPool.spawnBufferTotal(ITEM_FOOD) + goodsPool.inTransitTotal(ITEM_FOOD);
	closeTo(model.producedFood - model.consumedFood - goodsPool.spoiled[ITEM_FOOD], foodHeld);
	const woodHeld = sum(model.wood) + goodsPool.spawnBufferTotal(ITEM_WOOD) + goodsPool.inTransitTotal(ITEM_WOOD) + goodsPool.groundTotal(ITEM_WOOD);
	closeTo(model.seededWood + model.producedWood - model.consumedWood - goodsPool.spoiled[ITEM_WOOD], woodHeld);
	closeTo(workers.seededWorkers + workers.births - model.workerLife.deaths, workers.totalAmount(), 1e-9);
	closeTo(workers.seededTired + model.workedLabor - model.restedDepleted - model.workerLife.removedTired, workers.totalTired());
	closeTo(money.initial + money.mined, money.total());
}

// Comparison control at the old seeded money level (~327 g for 24 workers): throughput thresholds were set there,
// and the 1 g/worker default has a slower, money-limited opening (see M.7 scenario test in banks.test.js).
const FUNDED_GOLD_PER_WORKER = 14;

test('reference chain sustains particle throughput and conserves mass, people, tired and gold', () => {
	const model = new PriceEconomy();
	model.scenario.goldPerWorker = FUNDED_GOLD_PER_WORKER;
	model.reset();
	run(model, 45);
	checkLedgers(model);
	assert.ok(model.producedCoal > 8, `expected coal mined > 8, got ${model.producedCoal}`);
	assert.ok(model.producedGoods > 4, `expected goods made > 4, got ${model.producedGoods}`);
	assert.ok(model.consumedGoods > 3, `expected goods eaten > 3, got ${model.consumedGoods}`);
	assert.ok(model.money.wages > 20, `expected wages > 20, got ${model.money.wages}`);
	assert.ok(model.money.transportEarned > 0, 'expected positive Transport Company haul revenue');
});

test('young town builds its first tier from sawmill wood delivered through the market', () => {
	const model = new PriceEconomy();
	const town = economyIndex(9, 20);
	// Reference towns start mature (tier 1, zero wood demand); reset one to young so it must buy construction wood.
	model.settlements.tier[town] = 0;
	run(model, 60);
	checkLedgers(model);
	assert.ok(model.producedWood > 1, `expected wood produced > 1, got ${model.producedWood}`);
	assert.ok(model.consumedWood > 0, `expected delivered wood consumed by builders, got ${model.consumedWood}`);
	assert.ok(model.settlements.tier[town] > 0, `expected young town tier to grow from wood, got ${model.settlements.tier[town]}`);
});

test('placing, erasing and clearing actors mid-run flushes buffers, releases purses and conserves ledgers', () => {
	const model = new PriceEconomy();
	run(model, 12);
	const factoryCell = economyIndex(13, 13);
	const mineCell = economyIndex(7, 8);
	assert.equal(model.setActor(factoryCell, 0), true);
	assert.equal(model.setActor(mineCell, 0), true);
	checkLedgers(model);
	run(model, 5);
	checkLedgers(model);
	assert.equal(model.setActor(factoryCell, ECONOMY_FACTORY), true);
	model.clearTowns();
	checkLedgers(model);
	run(model, 10);
	checkLedgers(model);
});

test('goods particles pass through a saturated buyer toward a hungry downstream buyer', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	const fullTown = economyIndex(21, 12);
	const hungryTown = economyIndex(23, 12);
	const sender = economyIndex(19, 12);
	model.setActor(fullTown, ECONOMY_TOWN);
	model.setActor(hungryTown, ECONOMY_TOWN);
	model.setActor(sender, ECONOMY_FACTORY);
	model.goods[fullTown] = model.townGoodsTarget(fullTown) * 2.5;
	model.producedGoods += model.goods[fullTown];
	model.goodsPool.cap[ITEM_GOODS][fullTown] = model.goods[fullTown];
	model.goods[hungryTown] = 0;
	for (let n = 0; n < 80; n++) model.updatePrices();
	assert.equal(model.goodsPool.emit(ITEM_GOODS, sender, 0.1, 0.2), true);
	model.producedGoods += 0.1;
	run(model, 4);
	checkLedgers(model);
	assert.ok(model.goods[hungryTown] + model.consumedGoods > 0.02, 'downstream hungry town should receive the passed-through goods particle');
});

test('over-hauled goods particle consigns into a hungry town after CONSIGN_WAIT_TICKS without minting gold', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	const town = economyIndex(24, 14);
	const sender = economyIndex(22, 14);
	model.setActor(town, ECONOMY_TOWN);
	model.setActor(sender, ECONOMY_FACTORY);
	model.money.fund(town, 6);
	for (let n = 0; n < 60; n++) model.updatePrices();
	assert.equal(model.goodsPool.emit(ITEM_GOODS, town, 0.08, 0.5), true);
	const p = model.goodsPool.count - 1;
	model.goodsPool.payee[p] = model.owners.ownerAt(sender);
	model.goodsPool.transportCost[p] = 12;
	model.producedGoods += 0.08;
	run(model, 5);
	checkLedgers(model);
	assert.equal(model.goodsPool.count, 0, 'stranded goods particle should consign into hungry town');
	assert.ok(model.goodsPool.underwaterLosses >= 1, 'consignment below haul cost should record an underwater spot sale');
	assert.ok(model.goods[town] > 0 || model.consumedGoods > 0);
});

test('non-perishable cargo stranded on a road with zero buyer gradient parks forever without spoiling or leaking slots', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	const road = economyIndex(20, 14);
	assert.equal(model.goodsPool.emit(ITEM_COAL, road, 0.15, 0.04), true);
	model.producedCoal += 0.15;
	run(model, 22);
	checkLedgers(model);
	// Way past the old 12 s write-down deadline: coal keeps its mass on the cell, and its sunk haul cost
	// relaxes toward zero so a returning buyer can clear it at cost (plan T.2, no timer deletion).
	assert.equal(model.goodsPool.count, 1, 'parked road coal must stay as one stationary pile');
	assert.ok(Math.abs(model.goodsPool.amount[0] - 0.15) < 1e-12);
	assert.equal(model.goodsPool.spoiled[ITEM_COAL], 0, 'non-perishable mass never expires');
	assert.ok(model.goodsPool.transportCost[0] < 1e-9, 'sunk haul cost relaxed toward zero while parked');
});

test('uncrowded town with treasury surplus cools rest and ration fees scale-invariantly', () => {
	function measure(scale) {
		const m = new PriceEconomy();
		m.scenario.goldPerWorker = scale;
		m.reset();
		const town = economyIndex(28, 12);
		m.food[town] = 2;
		m.goodsPool.stockCost[ITEM_FOOD][town] = 0.4 * scale;
		m.money.purse[town] = 0.5 * scale;
		const baseRest = m.towns.restTax(town), baseFood = m.towns.foodFee(town);
		m.money.purse[town] = 30 * scale;
		const flushRest = m.towns.restTax(town), flushFood = m.towns.foodFee(town);
		assert.ok(flushRest < baseRest * 0.5, 'flush uncrowded treasury should cool rest tax');
		assert.ok(flushFood < baseFood, 'flush uncrowded treasury should cool ration markup');
		return [baseRest / scale, flushRest / scale, baseFood / scale, flushFood / scale];
	}
	const a = measure(1), b = measure(1000);
	for (let k = 0; k < a.length; k++) assert.ok(Math.abs(a[k] - b[k]) < 1e-12, `expected scale-invariant town fee at index ${k}`);
});

test('outputHeld counts depot stock for every kind plus unsold logs tagged to their origin', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	model.goodsPool.reset();
	const producer = economyIndex(19, 12);
	const road = economyIndex(30, 14);
	// Depot stock booked by produce() for every kind.
	model.goodsPool.produce(ITEM_COAL, producer, 0.4, 0.1);
	model.goodsPool.produce(ITEM_GOODS, producer, 0.3, 0.1);
	model.goodsPool.produce(ITEM_FOOD, producer, 0.2, 0.1);
	model.goodsPool.produce(ITEM_WOOD, producer, 0.4, 0.1);
	closeTo(model.goodsPool.outputHeld(ITEM_COAL, producer), 0.4, 1e-12);
	closeTo(model.goodsPool.outputHeld(ITEM_GOODS, producer), 0.3, 1e-12);
	closeTo(model.goodsPool.outputHeld(ITEM_FOOD, producer), 0.2, 1e-12);
	closeTo(model.goodsPool.outputHeld(ITEM_WOOD, producer), 0.4, 1e-12);
	// Unsold logs lying on the map throttle the mill that cut them (plan: "their unsold total"),
	// but dispatched bulk cargo in flight stays out of the depot count that gates other producers.
	assert.equal(model.goodsPool.emit(ITEM_WOOD, road, 0.6, 0.1, producer), true);
	assert.equal(model.goodsPool.emit(ITEM_COAL, road, 0.6, 0.1, producer), true);
	model.goodsPool.countLooseWood();
	closeTo(model.goodsPool.outputHeld(ITEM_WOOD, producer), 1.0, 1e-12);
	closeTo(model.goodsPool.outputHeld(ITEM_COAL, producer), 0.4, 1e-12);
	// The road cell holds nothing of its own — cargo location never credits a bystander cell.
	closeTo(model.goodsPool.outputHeld(ITEM_WOOD, road), 0, 1e-12);
	// Another producer's logs must not leak into this producer's total.
	assert.equal(model.goodsPool.emit(ITEM_WOOD, road, 0.5, 0.1, economyIndex(26, 14)), true);
	model.goodsPool.countLooseWood();
	closeTo(model.goodsPool.outputHeld(ITEM_WOOD, producer), 1.0, 1e-12);
	closeTo(model.goodsPool.outputHeld(ITEM_WOOD, economyIndex(26, 14)), 0.5, 1e-12);
});

test('stepFirm stops converting inputs while the depot covers the out buffer', () => {
	const model = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (model.actors[i]) model.setActor(i, 0);
	model.workers.reset();
	model.money.reset();
	model.goodsPool.reset();
	// Place the mine on the first cell that accepts a firm (terrain/plot constraints vary by seed).
	let mine = -1;
	for (let i = 0; i < ECONOMY_SIZE && mine < 0; i++) if (model.setActor(i, ECONOMY_MINE)) mine = i;
	assert.ok(mine >= 0, 'expected a placeable cell for the test mine');
	model.scale[mine] = 1;
	model.shiftAvail[mine] = 4; // fresh shift labor waiting at the site
	const recipe = model.optimizer.recipes[ECONOMY_MINE];
	const outCap = Math.max(0.35, recipe.rate * 1 * BUFFER_SECONDS * 1.5);
	// Depot stocked to the brim — conversion must pause.
	model.goodsPool.produce(ITEM_COAL, mine, outCap, 0.1);
	const before = model.producedCoal;
	model.optimizer.stepFirm(mine, recipe);
	assert.equal(model.producedCoal, before, 'a full depot must clamp conversion to zero');
	// Flush the depot — the identical call converts again.
	model.goodsPool.spawnAmount[ITEM_COAL][mine] = 0;
	model.goodsPool.spawnCost[ITEM_COAL][mine] = 0;
	model.optimizer.stepFirm(mine, recipe);
	assert.ok(model.producedCoal > before, 'an empty depot must release the conversion clamp');
});

