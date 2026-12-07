// Owns: idle-workforce firm siting, construction resource gates, wallet conservation and editor lifecycle regressions.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
for (const file of ['simulation.js', 'actors.js', 'towns.js', 'owners.js', 'banks.js', 'gold.js', 'currencies.js', 'workforce.js', 'land.js', 'farms.js', 'settlement.js', 'harvest.js', 'founding.js', 'fields.js', 'diagnostics.js']) {
	vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });
}
const sum = a => a.reduce((s, v) => s + v, 0);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-11, `${a} != ${b}`);
const center = economyIndex(24, 14);

function empty() {
	setMapWrap(true);
	const m = new PriceEconomy();
	m.actors.fill(0);
	for (const f of [...m.stocks, m.fresh, m.pop, m.rooms]) f.fill(0);
	for (const f of m.flows) clearScratch(f);
	m.land.terrain.fill(TERRAIN_MEADOW);
	m.land.moisture.fill(FARM_MOIST_OPT);
	m.land.refresh();
	m.farms.reset();
	m.settlements.reset();
	m.settlements.forest.fill(0);
	m.workforce.resetResidents();
	m.money.reset();
	m.harvest.reset();
	m.founding.reset();
	return m;
}

function scanIdle(m) {
	for (let n = 0; n < FIRM_IDLE_TICKS + FIRM_SCAN_TICKS; n++) m.founding.step();
}

test('idle fresh workforce splats a 5x5 grid and founds a zero-endowment sawmill on demand', () => {
	const m = empty();
	m.settlements.forest.fill(0.8);
	m.priceWood.fill(2);
	m.labor[center] = FIRM_FOUNDERS + 0.1;
	scanIdle(m);
	const i = m.founding.bestCell;
	assert.equal(m.founding.founded, 1);
	assert.equal(m.actors[i], ECONOMY_SAWMILL);
	assert.equal(m.founding.building[i], 1);
	assert.equal(m.founding.idleGrid.filter(v => v > 0).length, 25);
	close(sum(m.labor), FIRM_FOUNDERS + 0.1);
	close(sum(m.wood), 0);
	close(m.money.total(), 0);
	close(m.money.seeded, 0);
	for (let n = 0; n < FIRM_SCAN_TICKS; n++) m.founding.step();
	assert.equal(m.founding.founded, 1, 'cooldown and nearby-firm spacing prevent duplicate construction');
});

test('an idle cluster autonomously sites, builds and operates through the complete cell tick without minting', () => {
	const m = empty();
	m.settlements.forest.fill(0.8);
	for (let y = 12; y <= 16; y++) {
		for (let x = 22; x <= 26; x++) m.labor[economyIndex(x, y)] = 0.15;
	}
	m.suppliedLabor = sum(m.labor);
	for (let n = 0; n < 20 / ECONOMY_DT; n++) {
		// A fixed export bid isolates real construction/transport from household funding and later bank credit.
		m.priceWood.fill(2);
		m.step();
	}
	assert.ok(m.founding.founded > 0);
	assert.ok(m.founding.completed > 0);
	assert.ok(m.producedWood > 0);
	close(m.money.seeded, 0);
	close(m.money.total(), m.money.seeded + m.money.mined);
	close(sum(m.labor), m.suppliedLabor - m.workedLabor - m.walkedLabor);
	close(sum(m.depleted), m.emittedDepleted - m.restedDepleted);
	close(sum(m.wood), m.harvest.seededWood + m.harvest.harvestedWood - m.harvest.builtWood - m.harvest.usedWood);
});

test('short-lived startup congestion cannot trigger firm construction', () => {
	const m = empty();
	m.labor[center] = 1;
	m.priceWood.fill(2);
	m.settlements.forest.fill(0.8);
	for (let n = 0; n < FIRM_IDLE_TICKS; n++) m.founding.step();
	assert.equal(m.founding.founded, 0);
	m.labor[center] = 0;
	scanIdle(m);
	assert.equal(m.founding.founded, 0);
});

test('moving workers and absent demand do not found firms', () => {
	const m = empty();
	m.labor[center] = 1;
	m.priceWood.fill(2);
	m.settlements.forest.fill(0.8);
	m.laborFlow.still[center] = 0;
	scanIdle(m);
	assert.equal(m.founding.anchor, -1);
	m.laborFlow.still[center] = 1;
	m.priceWood.fill(0);
	scanIdle(m);
	assert.equal(m.founding.founded, 0);
});

test('coal deposit, forest, fertile plots and physically reachable coal gate firm siting', () => {
	const m = empty(), f = m.founding;
	f.mapReach(center);
	m.priceCoal.fill(2);
	f.deposit.fill(0);
	f.scan(center);
	assert.equal(f.founded, 0);
	f.deposit[center] = 1;
	f.scan(center);
	assert.equal(m.actors[center], ECONOMY_MINE);
	m.setActor(center, 0);
	m.priceCoal.fill(0);
	m.priceWood.fill(2);
	f.scan(center);
	assert.equal(f.founded, 1, 'no sawmill without a forest');
	m.priceWood.fill(0);
	m.priceFood.fill(2);
	m.land.moisture.fill(0);
	f.scan(center);
	assert.equal(f.founded, 1, 'no farm without fertile legal plots');
	m.land.moisture.fill(FARM_MOIST_OPT);
	f.scan(center);
	assert.equal(m.actors[f.bestCell], ECONOMY_FARM);
	m.setActor(f.bestCell, 0);
	m.priceFood.fill(0);
	m.priceGoods.fill(4);
	f.scan(center);
	assert.equal(f.founded, 2, 'a coal price is not a coal supply');
	m.coal[center + 1] = 0.1;
	f.scan(center);
	assert.equal(m.actors[f.bestCell], ECONOMY_FACTORY);
});

test('water barriers and claimed plots exclude otherwise profitable sites', () => {
	const m = empty(), f = m.founding;
	m.priceCoal[center + 2] = 2;
	f.deposit.fill(0);
	f.deposit[center + 2] = 1;
	for (let y = 0; y < ECONOMY_HEIGHT; y++) m.land.terrain[economyIndex(25, y)] = TERRAIN_WATER;
	setMapWrap(false);
	f.scan(center);
	assert.equal(f.founded, 0);
	m.land.terrain.fill(TERRAIN_MEADOW);
	m.farms.plotOwner[center + 2] = 1;
	f.scan(center);
	assert.equal(f.founded, 0);
	m.farms.plotOwner.fill(0);
	m.land.claim[center + 2] = 1;
	f.scan(center);
	assert.equal(f.founded, 0);
	setMapWrap(true);
});

test('construction blocks production until both delivered timber and local labor are consumed', () => {
	const m = empty(), f = m.founding;
	f.found(center, ECONOMY_MINE);
	m.priceCoal[center] = 2;
	m.labor[center] = 1;
	m.laborFlow.gold[center] = 0.7;
	m.money.seeded = 0.7;
	for (let n = 0; n < 60; n++) m.optimizer.stepActors();
	close(f.buildProgress[center], 0);
	close(m.producedCoal, 0);
	m.wood[center] = FIRM_BUILD_WOOD;
	m.woodFlow.paid[center] = FIRM_BUILD_WOOD;
	m.woodFlow.cost[center] = 0.4;
	for (let n = 0; n < 1200 && f.building[center]; n++) m.optimizer.stepActors();
	assert.equal(f.completed, 1);
	close(f.buildProgress[center], FIRM_BUILD_WORK);
	close(m.harvest.builtWood, FIRM_BUILD_WOOD);
	close(m.wood[center], 0);
	close(m.woodFlow.paid[center], 0);
	close(m.woodFlow.cost[center], 0);
	close(m.producedCoal, 0);
	close(m.workedLabor, FIRM_BUILD_WORK);
	close(sum(m.labor) + sum(m.depleted), 1);
	close(m.depletedFlow.gold[center], 0.7);
	close(m.money.total(), m.money.seeded + m.money.mined);
	m.labor[center] = 0.1;
	m.optimizer.stepActors();
	assert.ok(m.producedCoal > 0);
});

test('self-clearing sawmill construction uses real forest and worker wallets, then produces commercial timber', () => {
	const m = empty(), f = m.founding;
	m.settlements.forest.fill(0.8);
	m.priceWood.fill(2);
	m.labor[center] = 1;
	f.found(center, ECONOMY_SAWMILL);
	const forest = sum(m.settlements.forest);
	for (let n = 0; n < 1500 && f.building[center]; n++) {
		const added = 1 - m.labor[center];
		m.labor[center] += added;
		m.suppliedLabor += added;
		m.depleted[center] = 0;
		m.optimizer.stepActors();
	}
	assert.equal(f.completed, 1);
	close((forest - sum(m.settlements.forest)) * WOOD_PER_FOREST, m.harvest.harvestedWood);
	close(m.wood[center] + m.harvest.builtWood, m.harvest.harvestedWood);
	assert.ok(m.harvest.builtWood > 0);
	close(m.money.seeded, 0);
	close(m.money.total(), 0);
	for (let n = 0; n < 180; n++) m.optimizer.stepActors();
	assert.ok(m.producedWood > 0);
	assert.ok(sum(m.woodFlow.paid) > 0);
});

test('construction demand uses ordinary wood transport and PAY_WOOD billing only while building', () => {
	const m = empty(), i = center, from = i - 1;
	m.founding.found(i, ECONOMY_FACTORY);
	m.priceGoods[i] = 4;
	m.updatePrices();
	assert.ok(m.priceWood[i] > 0);
	assert.ok(m.priceLabor[i] > 0);
	m.wood[from] = m.woodFlow.paid[from] = 0.5;
	m.priceWood[i] = 2;
	m.transport(m.woodFlow, m.wood, m.priceWood);
	assert.ok(m.wood[i] > 0);
	close(m.money.streams[PAY_WOOD].owed[i], m.woodFlow.paid[i] * 2);
	assert.equal(m.isBuyer(m.woodFlow, i), true);
	m.founding.building[i] = 0;
	assert.equal(m.isBuyer(m.woodFlow, i), false);
});

test('erase and reset clear project state without erasing physical stock or minting money', () => {
	const m = empty();
	m.founding.found(center, ECONOMY_FACTORY);
	m.founding.buildProgress[center] = 0.4;
	m.wood[center] = 0.2;
	m.setActor(center, 0);
	assert.equal(m.founding.building[center], 0);
	close(m.founding.buildProgress[center], 0);
	close(m.wood[center], 0.2);
	close(m.money.total(), 0);
	m.setActor(center, ECONOMY_MINE);
	assert.equal(m.founding.building[center], 0, 'interactive tools still place ready test actors');
	m.reset();
	assert.equal(sum(m.founding.building), 0);
	assert.equal(m.founding.founded, 0);
});

test('gathering and siting respect torus seams and bounded edges', () => {
	const m = empty();
	m.labor[0] = FIRM_FOUNDERS + 0.1;
	m.founding.step();
	assert.ok(m.founding.idleGrid[economyIndex(47, 27)] > 0);
	assert.equal(m.founding.idleGrid.filter(v => v > 0).length, 25);
	setMapWrap(false);
	m.founding.step();
	assert.equal(m.founding.idleGrid[economyIndex(47, 27)], 0);
	assert.equal(m.founding.idleGrid.filter(v => v > 0).length, 9);
	setMapWrap(true);
});

test('cached garden labels have finite numbering and diagnostics expose construction', () => {
	const m = empty(), plot = { markers: [], cacheLabels() {} };
	m.setActor(center, ECONOMY_GARDEN);
	FieldPlot.prototype.readActors.call(plot, m.actors);
	assert.equal(plot.markers[0].label, 'H1');
	m.founding.found(center + 5, ECONOMY_MINE);
	const d = new EconomyDiagnostics(m);
	assert.equal(d.snapshot().building, 1);
	assert.match(d.text(), /firms: founded=1 building=1 completed=0/);
});
