// Owns: C.2 cell recipe, bootstrap timber, garden exclusion and free-ration regressions.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
for (const file of ['simulation.js', 'actors.js', 'towns.js', 'owners.js', 'banks.js', 'gold.js', 'currencies.js', 'workforce.js', 'land.js', 'farms.js', 'settlement.js', 'founding.js', 'harvest.js', 'fields.js', 'diagnostics.js']) {
	vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });
}
const sum = a => a.reduce((s, v) => s + v, 0);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-11, `${a} != ${b}`);

function empty() {
	const m = new PriceEconomy();
	m.actors.fill(0);
	for (const field of [...m.stocks, m.fresh, m.pop, m.rooms]) field.fill(0);
	for (const flow of m.flows) clearScratch(flow);
	m.land.terrain.fill(TERRAIN_MEADOW);
	m.land.moisture.fill(FARM_MOIST_OPT);
	m.land.refresh();
	m.farms.reset();
	m.workforce.resetResidents();
	m.money.reset();
	m.harvest.reset();
	return m;
}

test('only scenario reset seeds recorded bootstrap timber, never interactive gold placement', () => {
	const m = new PriceEconomy();
	const g = economyIndex(...REFERENCE_GOLD[0]);
	close(m.wood[g], GOLD_START_WOOD);
	close(sum(m.wood), m.harvest.seededWood);
	const seeded = m.harvest.seededWood, gold = m.money.total();
	assert.ok(m.setActor(g, 0));
	m.wood[g] = 0; // remove existing physical stock explicitly, not a placement side effect
	assert.ok(m.setActor(g, ECONOMY_GOLD));
	assert.equal(m.wood[g], 0);
	close(m.harvest.seededWood, seeded);
	close(m.money.total(), gold);
	m.reset();
	close(sum(m.wood), m.harvest.seededWood);
	close(m.wood[g], GOLD_START_WOOD);
});

test('gold mine requires timber, posts a wood bid and restarts on replenishment', () => {
	const m = empty(), g = economyIndex(10, 10);
	m.setActor(g, ECONOMY_GOLD);
	const recipe = m.optimizer.recipes[ECONOMY_GOLD];
	assert.ok(m.woodFlow.buyers & (1 << ECONOMY_GOLD));
	m.labor[g] = 1;
	m.optimizer.stepFirm(g, recipe);
	assert.equal(m.money.mined, 0);
	for (let n = 0; n < 30; n++) m.updatePrices();
	assert.ok(m.priceWood[g] > 0);
	m.optimizer.firmBids(g, recipe);
	close(m.goldLaborBid(g), m.optimizer.bidOut[1]);
	m.wood[g] = 0.012;
	m.woodFlow.paid[g] = 0.006;
	m.woodFlow.cost[g] = 0.003;
	for (let n = 0; n < 60; n++) m.optimizer.stepFirm(g, recipe);
	close(m.wood[g], 0);
	close(m.woodFlow.paid[g], 0);
	close(m.woodFlow.cost[g], 0);
	close(m.harvest.usedWood, 0.012);
	close(m.money.mined, 0.012 / GOLD_WOOD * recipe.outYield);
	const mined = m.money.mined;
	for (let n = 0; n < 60; n++) m.optimizer.stepFirm(g, recipe);
	close(m.money.mined, mined);
	m.wood[g] = 0.012;
	m.optimizer.stepFirm(g, recipe);
	assert.ok(m.money.mined > mined);
	close(m.money.total(), m.money.seeded + m.money.mined);
});

test('commercial timber delivery to a gold mine is billed through the wood stream', () => {
	const m = empty(), g = economyIndex(10, 10), c = g - 1;
	m.setActor(g, ECONOMY_GOLD);
	m.wood[c] = m.woodFlow.paid[c] = 0.5;
	m.priceWood[g] = 2;
	m.transport(m.woodFlow, m.wood, m.priceWood);
	assert.ok(m.wood[g] > 0);
	close(m.money.streams[PAY_WOOD].owed[g], m.woodFlow.paid[g] * 2);
	close(sum(m.wood), 0.5);
	close(sum(m.woodFlow.paid), 0.5);
});

test('gardens reserve legal plots, produce free food and release claims on erase', () => {
	const m = empty(), g = economyIndex(10, 10);
	assert.ok(m.setActor(g, ECONOMY_GARDEN));
	assert.equal(m.farms.plots[g], 8);
	const c = g - 1;
	assert.equal(m.setActor(c, ECONOMY_FARM), false);
	assert.equal(m.farms.legalPlot(c), false);
	close(sum(m.food), 0);
	close(m.money.total(), 0);
	for (let n = 0; n < 6 / ECONOMY_DT + 1; n++) m.farms.stepGarden(g);
	assert.ok(sum(m.food) > 0);
	close(sum(m.food), m.harvest.gardenGrown);
	close(sum(m.foodFlow.paid), 0);
	close(sum(m.foodFlow.cost), 0);
	close(sum(m.foodFlow.sell), 0);
	// Actor metadata and engine dispatch must accept the optional actor.
	assert.match(new EconomyDiagnostics(m).actorRows(), /gard/);
	m.step();
	assert.ok(m.setActor(g, 0));
	assert.equal(m.farms.plotOwner.includes(g + 1), false);
});

test('a broke nearby town gets free garden rations before starvation without taking paid food', () => {
	const m = empty(), g = economyIndex(10, 10), t = economyIndex(13, 10), c = g + 1;
	m.setActor(g, ECONOMY_GARDEN);
	m.setActor(t, ECONOMY_TOWN);
	m.harvest.wild.fill(0);
	m.harvest.satFood[t] = 0;
	m.workforce.hungerTicks[t] = STARVE_SECONDS - 1;
	m.food[c] = 0.8;
	m.foodFlow.paid[c] = 0.1;
	m.foodFlow.cost[c] = 0.2;
	for (let n = 0; n < 2 / ECONOMY_DT; n++) {
		m.harvest.step();
		m.workforce.stepLife();
	}
	assert.ok(m.harvest.gardenFed > 0);
	assert.ok(m.harvest.satFood[t] > HUNGRY_SAT);
	assert.equal(m.starvedWorkers, 0);
	assert.ok(m.workforce.hungerTicks[t] < STARVE_SECONDS - 1);
	close(m.foodFlow.paid[c], 0.1);
	close(m.foodFlow.cost[c], 0.2);
	close(sum(m.food) + m.harvest.eatenFood, 0.8 + m.harvest.harvestedFood);
	close(m.money.total(), 0);
	close(m.money.owedAt(t), 0);
});


test('repeated interactive town and garden edits create no scenario money or stores', () => {
	const m = empty(), t = economyIndex(10, 10), g = economyIndex(15, 10);
	for (let n = 0; n < 5; n++) {
		assert.ok(m.setActor(t, ECONOMY_TOWN));
		assert.ok(m.setActor(g, ECONOMY_GARDEN));
		close(m.money.seeded, 0);
		close(m.harvest.seededFood, 0);
		close(m.harvest.seededWood, 0);
		close(sum(m.food) + sum(m.wood), 0);
		close(m.money.total(), m.money.seeded + m.money.mined);
		assert.ok(m.setActor(t, 0));
		assert.ok(m.setActor(g, 0));
		close(m.money.total(), m.money.seeded + m.money.mined);
	}
});
