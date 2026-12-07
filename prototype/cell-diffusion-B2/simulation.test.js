// Owns: regression checks for the B2 price-diffusion economy, carried worker wallets, paid rest and gold-tax migration.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

for (const file of ['simulation.js', 'actors.js', 'towns.js', 'owners.js', 'banks.js', 'gold.js', 'currencies.js', 'workforce.js', 'land.js', 'farms.js', 'settlement.js', 'founding.js', 'harvest.js']) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const sum = (values) => values.reduce((total, value) => total + value, 0);
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

function run(model, seconds) {
	for (let n = 0; n < Math.round(seconds / ECONOMY_DT); n++) model.step();
}

// These are pre-funded scenario actors, not interactive placements. C.1 deliberately makes
// setActor mint no gold/stores; opt in explicitly to the same one-time endowment as reset().
function scenarioTown(model, i) {
	const placed = model.setActor(i, ECONOMY_TOWN);
	if (placed) {
		model.money.seed(i);
		model.harvest.placed(i, ECONOMY_TOWN);
	}
	return placed;
}

// Wage-routing scenarios supply bootstrap timber explicitly now that extraction consumes wood.
function scenarioGoldMine(model, i) {
	const placed = model.setActor(i, ECONOMY_GOLD);
	if (placed) {
		const wood = Math.max(0, GOLD_START_WOOD - model.wood[i]);
		model.wood[i] += wood;
		model.harvest.seededWood += wood;
	}
	return placed;
}

function checkLedger(model) {
	assert.ok(model.coal.every((value) => value >= 0 && value <= 1));
	assert.ok(model.goods.every((value) => value >= 0 && value <= 1));
	assert.ok(model.labor.every((value) => value >= 0 && value <= 1));
	assert.ok(model.depleted.every((value) => value >= 0 && value <= 1));
	assert.ok(model.laborFlow.gold.every((value) => value >= 0));
	assert.ok(model.depletedFlow.gold.every((value) => value >= 0));
	assert.ok(model.priceCoal.every((value) => value >= 0));
	assert.ok(model.priceGoods.every((value) => value >= 0));
	assert.ok(model.priceLabor.every((value) => value >= 0));
	assert.ok(model.priceHome.every((value) => value >= 0));
	assert.ok(model.money.purse.every((value) => value >= 0));
	assert.ok(model.money.workerPurse.every((value) => value >= 0));
	for (let i = 0; i < ECONOMY_SIZE; i++) {
		if (model.labor[i] <= 1e-12) assert.equal(model.laborFlow.gold[i], 0);
		if (model.depleted[i] <= 1e-12) assert.equal(model.depletedFlow.gold[i], 0);
	}
	closeTo(sum(model.coal), model.producedCoal - model.burnedCoal);
	closeTo(sum(model.goods), model.producedGoods - model.consumedGoods);
	closeTo(sum(model.labor), model.suppliedLabor - model.workedLabor - model.walkedLabor);
	closeTo(sum(model.depleted), model.emittedDepleted - model.restedDepleted);
	assert.ok(Math.abs(model.money.total() - model.money.seeded - model.money.mined) < 1e-7);
}

// Historical high-funding fixture keeps existing throughput gates independent of the new scenario default.
function referenceModel() {
	const model = new PriceEconomy();
	model.money.startGoldPerWorker = 5.165384615384615;
	model.reset();
	return model;
}

function clearedMap() {
	const model = referenceModel();
	model.actors.fill(0);
	model.pop.fill(0);
	model.scale.fill(0);
	model.taxMult.fill(0);
	model.laborFlow.gold.fill(0);
	model.depletedFlow.gold.fill(0);
	model.money.reset();
	return model;
}

test('the reference chain staffs mines and factories, delivering coal and goods to towns', () => {
	const model = referenceModel();
	run(model, 10);
	assert.ok(model.workedLabor > 0.5);
	assert.ok(model.burnedCoal > 0.5);
	assert.ok(model.producedGoods > 0.5);
	assert.ok(model.consumedGoods > 0.5);
	assert.ok(model.uptakeRate > 0.15);
	checkLedger(model);
});

test('there is no separate demand field: price and wage are the steering fields', () => {
	const model = referenceModel();
	assert.equal(model.demand, undefined);
	assert.ok(model.priceCoal instanceof Float64Array);
	assert.ok(model.priceGoods instanceof Float64Array);
	assert.ok(model.priceLabor instanceof Float64Array);
	run(model, 2);
	assert.ok(model.priceGoods.some((value) => value > 0.5));
	assert.ok(model.priceLabor.some((value) => value > 0.05));
	checkLedger(model);
});

test('price is depleted with distance: decay emulates transport cost', () => {
	const model = clearedMap();
	const town = economyIndex(24, 14);
	scenarioTown(model, town);
	run(model, 6);
	assert.ok(model.priceGoods[town] > model.priceGoods[town + 5]);
	assert.ok(model.priceGoods[town + 5] > model.priceGoods[town + 10]);
	assert.ok(model.priceGoods[town + 10] > 0);

	const noDecay = clearedMap();
	noDecay.decay = false;
	scenarioTown(noDecay, town);
	run(noDecay, 6);
	assert.ok(noDecay.priceGoods[town + 10] > model.priceGoods[town + 10]);
	checkLedger(model);
	checkLedger(noDecay);
});

test('a factory derives coal and wage bids from output price within a profitable combined budget', () => {
	const model = clearedMap();
	const factory = economyIndex(24, 14);
	model.setActor(factory, ECONOMY_FACTORY);
	model.priceGoods[factory] = 3;
	const cheapLabor = model.factoryCoalBid(factory);
	const emptyWage = model.factoryLaborBid(factory);
	assert.ok(cheapLabor + emptyWage * FACTORY_LABOR <= 3 * JOINT_BUDGET_SHARE + 1e-12);
	model.priceLabor[factory] = 4;
	const dearLabor = model.factoryCoalBid(factory);
	assert.ok(cheapLabor > dearLabor);

	model.priceLabor[factory] = 0;
	model.labor[factory] = FACTORY_RATE * FACTORY_LABOR * BUFFER_SECONDS;
	closeTo(model.factoryCoalBid(factory), 3 * INPUT_SHARE);
	model.labor[factory] = 0;
	model.derived = false;
	model.priceGoods[factory] = 0.5;
	closeTo(model.factoryCoalBid(factory), START_PRICE * INPUT_SHARE);
});

test('stock on hand cools bids all the way to zero once finite buffers are full', () => {
	const model = clearedMap();
	const factory = economyIndex(24, 14);
	model.setActor(factory, ECONOMY_FACTORY);
	model.priceGoods[factory] = 3;
	const empty = model.factoryCoalBid(factory);
	model.coal[factory] = FACTORY_RATE * BUFFER_SECONDS * 0.5;
	assert.ok(model.factoryCoalBid(factory) < empty);
	model.coal[factory] = FACTORY_RATE * BUFFER_SECONDS;
	assert.equal(model.factoryCoalBid(factory), 0);
	model.coal[factory] = 0;
	model.goods[factory] = FACTORY_RATE * BUFFER_SECONDS;
	assert.equal(model.factoryCoalBid(factory), 0);
});

test('a town needs only finite coal even when coal is free at price 0', () => {
	const stocked = clearedMap();
	const town = economyIndex(24, 14);
	scenarioTown(stocked, town);
	stocked.coal[town] = 0.95;
	for (let k = 0; k < DEGREE; k++) stocked.coal[NEIGHBORS[town * DEGREE + k]] = 0.8;
	stocked.producedCoal = sum(stocked.coal);
	assert.equal(stocked.priceCoal[town], 0);
	assert.equal(stocked.townCoalBid(town), 0);
	run(stocked, 6);
	assert.equal(stocked.townCoalBid(town), 0);
	assert.equal(stocked.coal[town + 1], 0.8);
	checkLedger(stocked);

	const empty = clearedMap();
	scenarioTown(empty, town);
	for (let k = 0; k < DEGREE; k++) empty.coal[NEIGHBORS[town * DEGREE + k]] = 0.8;
	const freeAround = sum(empty.coal);
	empty.producedCoal = freeAround;
	run(empty, 10);
	assert.ok(empty.burnedCoal < START_POP * TOWN_COAL_NEED * 10 + 1e-6);
	assert.ok(sum(empty.coal) - empty.coal[town] > freeAround - 1.2);
	checkLedger(empty);
});

test('a flooded town drops its goods bid to zero and recovers when stock is eaten', () => {
	const model = clearedMap();
	const town = economyIndex(24, 14);
	scenarioTown(model, town);
	const empty = model.townGoodsBid(town);
	model.goods[town] = 0.8;
	assert.equal(model.townGoodsBid(town), 0);
	model.goods[town] = 0;
	closeTo(model.townGoodsBid(town), empty);
});

test('the derived factory bids never exceed the margin the output price covers', () => {
	const model = clearedMap();
	const factory = economyIndex(24, 14);
	model.setActor(factory, ECONOMY_FACTORY);
	for (const output of [0.2, 1, 3, 5]) {
		model.priceGoods[factory] = output;
		assert.ok(model.factoryCoalBid(factory) <= output * INPUT_SHARE + 1e-12);
	}
});

test('a mine beyond reach idles until a buyer and workers connect the chain', () => {
	const model = clearedMap();
	model.setActor(economyIndex(2, 2), ECONOMY_MINE);
	run(model, 3);
	assert.equal(model.producedCoal, 0);
	assert.ok(model.priceCoal.every((value) => value <= PRICE_GATE));

	const chain = clearedMap();
	chain.setActor(economyIndex(10, 10), ECONOMY_MINE);
	chain.setActor(economyIndex(12, 10), ECONOMY_FACTORY);
	scenarioTown(chain, economyIndex(14, 10));
	run(chain, 10);
	assert.ok(chain.producedCoal > 0.5);
	assert.ok(chain.consumedGoods > 0.2);
	checkLedger(chain);
});

test('without a town the chain halts: no goods price, no workers, no trade', () => {
	const model = clearedMap();
	model.setActor(economyIndex(10, 10), ECONOMY_MINE);
	model.setActor(economyIndex(12, 10), ECONOMY_FACTORY);
	run(model, 5);
	assert.equal(model.workedLabor, 0);
	assert.equal(model.consumedGoods, 0);
	assert.equal(model.producedGoods, 0);
	checkLedger(model);
});

test('transport climbs the price gradient and ignores flat or lower cells', () => {
	const model = clearedMap();
	const diagonal = economyIndex(1, 1);
	model.coal[0] = 0.8;
	model.priceCoal[0] = 0.2;
	model.priceCoal[1] = 0.15;
	model.priceCoal[diagonal] = 0.20001;
	model.transport(model.coalFlow, model.coal, model.priceCoal);
	assert.ok(model.coal[diagonal] > 0);
	assert.ok(model.coalFlow.flowX[0] > 0);
	closeTo(model.coalFlow.flowX[0], model.coalFlow.flowY[0]);
	closeTo(model.coalFlow.flowRate[0] * ECONOMY_DT, model.coal[diagonal]);
	assert.equal(model.coal[1], 0);
	assert.equal(model.coal[economyIndex(0, 1)], 0);
	closeTo(sum(model.coal), 0.8);
});

test('converging transfers cannot overflow a nearly full destination or drop stock', () => {
	const model = clearedMap();
	const peak = economyIndex(5, 5);
	model.priceCoal[peak] = 3;
	model.coal[peak] = 0.99;
	model.coal[peak - 1] = 0.8;
	model.coal[peak + 1] = 0.8;
	model.transport(model.coalFlow, model.coal, model.priceCoal);
	closeTo(model.coal[peak], 1);
	closeTo(model.coal[peak - 1], 0.795);
	closeTo(model.coal[peak + 1], 0.795);
	closeTo(sum(model.coal), 2.59);
});

test('only the buyer cell uses stock, bounded by its population need', () => {
	const cell = economyIndex(8, 8);
	const nearby = economyIndex(10, 8);
	const model = clearedMap();
	scenarioTown(model, cell);
	model.goods[cell] = 0.5;
	model.goods[nearby] = 0.5;
	model.step();
	assert.ok(model.consumedGoods > 0 && model.consumedGoods <= NEED_RATE * ECONOMY_DT + 1e-12);
	assert.ok(model.goods[cell] < 0.5);
	assert.equal(model.goods[nearby], 0.5);
});

test('a distant mine feeds a town through a factory', () => {
	// bounded calibration: with decay off the torus flattens the goods field from both sides, so this 60s throughput measures a hard-edge transient
	setMapWrap(false);
	const model = clearedMap();
	model.setActor(economyIndex(0, 0), ECONOMY_MINE);
	model.setActor(economyIndex(12, 7), ECONOMY_FACTORY);
	scenarioTown(model, economyIndex(24, 14));
	model.decay = false;
	run(model, 60);
	setMapWrap(true);
	assert.ok(model.consumedGoods > 2);
	checkLedger(model);
});

test('new arrivals survive their arrival tick', () => {
	const model = clearedMap();
	scenarioTown(model, 1);
	model.goods[0] = 0.5;
	model.step();
	assert.ok(model.goods[1] > 0);
	assert.equal(model.consumedGoods, 0);
});

test('gold is conserved across mining, wages, taxes and actor edits', () => {
	const model = referenceModel();
	run(model, 20);
	model.setActor(economyIndex(13, 13), 0);
	model.setActor(economyIndex(40, 20), ECONOMY_TOWN);
	run(model, 10);
	model.clearTowns();
	run(model, 5);
	assert.ok(model.money.mined > 0);
	checkLedger(model);
});

test('a new town bids from taxpayer gold and does not overbid an extra vault without taxpayer income', () => {
	const model = clearedMap();
	const town = economyIndex(24, 14);
	scenarioTown(model, town);
	const bid = INPUT_SHARE * (GOODS_COMFORT / TOWN_GOODS_NEED) * model.money.taxPerPop(town);
	closeTo(model.townGoodsBid(town), bid);

	model.money.purse[town] *= 10;
	closeTo(model.townGoodsBid(town), bid);
});

test('prices have no ceiling: richer workers paying higher taxes scale optimal bids proportionally', () => {
	const model = clearedMap();
	const town = economyIndex(24, 14);
	scenarioTown(model, town);
	const bid = model.townGoodsBid(town);
	model.money.workerPurse[town] *= 10;
	model.money.purse[town] *= 10;
	closeTo(model.townGoodsBid(town), bid * 10);
	run(model, 8);
	assert.ok(model.priceGoods[town] > bid * 3);
});

test('factories pay workers, workers pay taxes in town, and both factories and towns make profit', () => {
	const model = referenceModel();
	model.setActor(economyIndex(3, 13), 0);
	const town = economyIndex(9, 20);
	const factory = economyIndex(13, 13);
	const mine = economyIndex(7, 8);
	run(model, 45);
	assert.equal(model.money.mined, 0);
	assert.ok(model.money.wages > 20);
	assert.ok(model.money.taxes > 20);
	assert.ok(model.profit[factory] > 0.05);
	assert.ok(model.profit[mine] > 0.005);
	assert.ok(model.profit[town] > 0.2);
	assert.ok(model.pop[town] > START_POP + 3);
	checkLedger(model);
});

test('an isolated town with no supplies collects zero taxes and earns zero profit but keeps its built size', () => {
	// Draft revision: cheap/med towns keep their built size and only shed residents when long-vacant or broke
	// (tax is the lever that keeps them full), so an unsupplied town no longer collapses its population by default.
	const model = clearedMap();
	const lonely = economyIndex(24, 14);
	scenarioTown(model, lonely);
	run(model, 30);
	assert.equal(model.money.taxes, 0);
	assert.equal(model.profit[lonely], 0);
	assert.ok(model.pop[lonely] >= START_POP * 0.5);
	checkLedger(model);
});

test('a gold mine hires workers only with a town in reach and pays them wages', () => {
	const lonely = clearedMap();
	scenarioGoldMine(lonely, economyIndex(2, 2));
	run(lonely, 5);
	assert.equal(lonely.money.mined, 0);

	const model = clearedMap();
	const town = economyIndex(10, 10);
	scenarioGoldMine(model, economyIndex(4, 10));
	scenarioTown(model, town);
	run(model, 20);
	assert.ok(model.money.mined > 4);
	assert.ok(model.money.wages > 3);
	assert.ok(model.money.held(town) > model.money.seeded + 0.4 * model.money.mined);
	checkLedger(model);
});

test('a broke town treasury bids nothing and the chain halts', () => {
	const model = clearedMap();
	const town = economyIndex(14, 10);
	model.setActor(economyIndex(10, 10), ECONOMY_MINE);
	model.setActor(economyIndex(12, 10), ECONOMY_FACTORY);
	model.setActor(town, ECONOMY_TOWN);
	model.money.purse[town] = 0;
	model.money.workerPurse[town] = 0;
	model.money.seeded = 0;
	run(model, 6);
	assert.equal(model.townGoodsBid(town), 0);
	assert.equal(model.townCoalBid(town), 0);
	assert.equal(model.producedCoal, 0);
	assert.equal(model.consumedGoods, 0);
	checkLedger(model);
});

test('unpaid bills cool the factory bid', () => {
	const model = clearedMap();
	const factory = economyIndex(24, 14);
	model.setActor(factory, ECONOMY_FACTORY);
	model.priceGoods[factory] = 3;
	const solvent = model.factoryCoalBid(factory);
	model.money.bill(factory, PAY_COAL, 5);
	assert.ok(model.factoryCoalBid(factory) < solvent);
});

test('a supplied town attracts more population and earns more profit than an unsupplied rival, without blocking factory coal bids', () => {
	const model = clearedMap();
	const mine = economyIndex(10, 14);
	const betweenTown = economyIndex(12, 14);
	const factory = economyIndex(14, 14);
	const idleTown = economyIndex(40, 14);
	model.setActor(mine, ECONOMY_MINE);
	scenarioTown(model, betweenTown);
	model.setActor(factory, ECONOMY_FACTORY);
	scenarioTown(model, idleTown);
	run(model, 40);
	assert.ok(model.producedGoods > 5);
	assert.ok(model.pop[betweenTown] > model.pop[idleTown] + 6);
	assert.ok(model.profit[betweenTown] > model.profit[idleTown] + 0.2);
	checkLedger(model);
});

test('mined gold inflates prices around the gold mine while distant towns stay steadier', () => {
	// Bounded topology isolates the near/far effect of new extraction; average over the final
	// 60 s window so discrete batch deliveries into the rich town do not alias a single tick.
	setMapWrap(false);
	const model = referenceModel();
	const near = economyIndex(9, 20);
	const far = economyIndex(28, 12);
	const control = referenceModel();
	control.setActor(economyIndex(3, 13), 0);
	run(model, 80);
	run(control, 80);
	const windowTicks = Math.round(60 / ECONOMY_DT);
	let nearSum = 0, farSum = 0, ctrlSum = 0;
	for (let n = 0; n < windowTicks; n++) {
		model.step();
		control.step();
		nearSum += model.priceGoods[near];
		farSum += model.priceGoods[far];
		ctrlSum += control.priceGoods[near];
	}
	setMapWrap(true);
	assert.ok(nearSum > ctrlSum);
	checkLedger(control);
	assert.ok(nearSum > farSum * 1.5);
	checkLedger(model);
});

test('factories convert owned stock without pausing, hold product above cost basis and adapt buy prices', () => {
	const model = clearedMap();
	const factory = economyIndex(24, 14);
	const neighbor = economyIndex(25, 14);
	model.setActor(factory, ECONOMY_FACTORY);
	model.coal[factory] = 0.2;
	model.coalFlow.cost[factory] = 0.4;
	model.labor[factory] = 0.05;
	model.laborFlow.cost[factory] = 0.1;
	model.producedCoal = 0.2;
	model.suppliedLabor = 0.05;
	model.priceGoods[factory] = 0.8;
	model.priceGoods[neighbor] = 1.0;
	model.priceCoal[factory] = 3.0;

	model.step();
	assert.ok(model.producedGoods > 0);
	assert.ok(model.sellPrice(factory) >= 2.5);
	assert.equal(model.goods[neighbor], 0);
	assert.ok(model.factoryCoalBid(factory) + model.factoryLaborBid(factory) * FACTORY_LABOR < 0.8);

	model.priceGoods[neighbor] = 3.2;
	model.transport(model.goodsFlow, model.goods, model.priceGoods);
	assert.ok(model.goods[neighbor] > 0);
	assert.ok(model.earned[factory] > 0);
	checkLedger(model);
});

test('profitable companies raise workforce demand and expand scale; losing ones cut worker pay and scale back', () => {
	const model = clearedMap();
	const thriving = economyIndex(12, 14);
	const losing = economyIndex(36, 14);
	model.setActor(thriving, ECONOMY_FACTORY);
	model.setActor(losing, ECONOMY_FACTORY);
	model.priceGoods[thriving] = model.priceGoods[losing] = 3;
	model.labor[thriving] = model.labor[losing] = FACTORY_RATE * FACTORY_LABOR * BUFFER_SECONDS * 0.95;
	model.suppliedLabor = model.labor[thriving] + model.labor[losing];
	model.profit[thriving] = 0.6;
	model.profit[losing] = -0.4;

	assert.ok(model.factoryLaborBid(thriving) > model.factoryLaborBid(losing) * 4);
	model.earned[thriving] = 0.6;
	model.earned[losing] = -0.4;
	model.optimizer.adaptActors();
	assert.ok(model.scale[thriving] > 1);
	assert.ok(model.scale[losing] < 1);
	checkLedger(model);
});

test('wrap edges give corner cells all 8 neighbours while bounded edges keep 3', () => {
	const corner = economyIndex(0, ECONOMY_HEIGHT - 1);
	const around = new Set();
	for (let k = 0; k < DEGREE; k++) around.add(NEIGHBORS[corner * DEGREE + k]);
	assert.equal(around.size, 8);
	assert.ok(around.has(economyIndex(ECONOMY_WIDTH - 1, ECONOMY_HEIGHT - 1)));
	assert.ok(around.has(economyIndex(0, 0)));
	assert.ok(around.has(economyIndex(ECONOMY_WIDTH - 1, 0)));

	setMapWrap(false);
	const bounded = new Set();
	for (let k = 0; k < DEGREE; k++) bounded.add(NEIGHBORS[corner * DEGREE + k]);
	setMapWrap(true);
	assert.equal(bounded.size, 4);
	assert.ok(bounded.has(-1));
});

test('wrap edges let no corner price trap form: a corner peak decays exactly like an interior peak', () => {
	const model = clearedMap();
	const corner = economyIndex(0, ECONOMY_HEIGHT - 1);
	const interior = economyIndex(20, 14);
	model.priceCoal[corner] = 10;
	model.priceCoal[interior] = 10;
	run(model, 3);
	assert.ok(Math.abs(model.priceCoal[corner] - model.priceCoal[interior]) < 1e-6);

	setMapWrap(false);
	const bounded = clearedMap();
	bounded.priceCoal[corner] = 10;
	bounded.priceCoal[interior] = 10;
	for (let n = 0; n < Math.round(3 / ECONOMY_DT); n++) bounded.step();
	setMapWrap(true);
	assert.ok(bounded.priceCoal[corner] > bounded.priceCoal[interior] * 3);
});

test('wrap edges carry price and stock across the seams to a rim town', () => {
	const model = clearedMap();
	const town = economyIndex(0, 14);
	const seam = economyIndex(ECONOMY_WIDTH - 1, 14);
	scenarioTown(model, town);
	run(model, 4);
	assert.ok(model.priceGoods[seam] > model.priceGoods[economyIndex(18, 14)]);
	assert.ok(model.priceGoods[seam] > model.priceGoods[town] * 0.5);

	model.goods[seam] = 0.8;
	run(model, 1);
	assert.ok(model.goods[seam] < 0.1);
	assert.ok(model.goods[town] > 0.3);
	assert.ok(model.consumedGoods > 0.1);
	closeTo(sum(model.goods) + model.consumedGoods, 0.8);
});

test('map edges swap live mid-run while stock and gold stay conserved', () => {
	const model = referenceModel();
	run(model, 10);
	setMapWrap(false);
	run(model, 10);
	setMapWrap(true);
	run(model, 10);
	checkLedger(model);
});

