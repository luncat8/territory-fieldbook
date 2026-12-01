// Owns: unit and integration regressions for M.8 comparison switches (O1/O2, D0/D1, F0/F1/F3, owner charter, 2 issuers) and joint-bid halo immunity.
// Edit for: owners.mode, goodsPool.depotMode, bankEnabled, bankCharter, issuerCount and actors.js otherCost labor cap.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'currencies.js', 'banks.js', 'goods.js', 'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js', 'diagnostics.js', 'settings.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const near = (a, b, eps = 1e-10) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('neighbor priceLabor halo never vetoes factory coal bid while unprofitable coal still zeroes labor bid', () => {
	const m = new PriceEconomy();
	const fac = economyIndex(13, 13);
	assert.equal(m.actors[fac], ECONOMY_FACTORY);
	m.coal[fac] = 0;
	m.priceGoods[fac] = 0.025;
	m.priceCoal[fac] = 0.004;
	m.priceLabor[fac] = 0.08;
	m.peakGoods = 0.025;
	m.peakCoal = 0.01;
	m.peakLabor = 0.08;
	m.refLabor = 0.01;
	assert.ok(m.optimizer.entryWage(fac) > 0, 'factory reservation wage is positive');
	assert.ok(m.optimizer.factoryCoalBid(fac) > 0, 'rival labor halo must not veto profitable coal bid');

	m.priceCoal[fac] = 0.03;
	assert.equal(m.optimizer.entryWage(fac), 0, 'unprofitable coal zeroes entryWage');
	assert.equal(m.optimizer.factoryLaborBid(fac), 0, 'unprofitable coal emits no phantom labor bid');
});

test('O1 isolates every scenario and founded facility into its own owner account while O2 shares portfolios', () => {
	const o2 = new PriceEconomy();
	let maxSitesO2 = 0;
	for (let o = 1; o < o2.owners.count; o++) maxSitesO2 = Math.max(maxSitesO2, o2.owners.facilities[o]);
	assert.equal(maxSitesO2, 3, 'O2 pools the 3 reference mines under one owner');

	const o1 = new PriceEconomy();
	o1.owners.mode = 'O1';
	o1.reset();
	assert.equal(o1.owners.count - 1, 7, 'O1 creates 7 isolated owners for the 7 reference firms');
	for (let o = 1; o < o1.owners.count; o++) assert.equal(o1.owners.facilities[o], 1);
	const site = economyIndex(15, 15);
	o1.setActor(site, ECONOMY_MINE);
	const created = o1.owners.ownerAt(site);
	assert.equal(o1.owners.facilities[created], 1, 'newly founded O1 site gets an isolated owner');
	near(o1.money.total(), o1.money.initial + o1.money.mined);
});

test('D0 pushes speculative output onto the road at zero demand while D1 holds output in the internal depot', () => {
	const d1 = new PriceEconomy();
	const mine = economyIndex(7, 8);
	d1.priceCoal.fill(0);
	d1.priceLabor.fill(0.05);
	d1.refLabor = 0.05;
	d1.goodsPool.produce(ITEM_COAL, mine, 0.3, 0.01);
	d1.goodsPool.stepSpawn();
	assert.equal(d1.goodsPool.count, 0, 'D1 holds coal inside internal depot without buyer gradient');
	assert.ok(d1.goodsPool.outputHeld(ITEM_COAL, mine) > 0.29);

	const d0 = new PriceEconomy();
	d0.goodsPool.depotMode = 'D0';
	d0.priceCoal.fill(0);
	d0.priceLabor.fill(0.05);
	d0.refLabor = 0.05;
	d0.goodsPool.produce(ITEM_COAL, mine, 0.3, 0.01);
	d0.goodsPool.stepSpawn();
	assert.ok(d0.goodsPool.count > 0, 'D0 dispatches speculative output immediately');
	assert.equal(d0.goodsPool.outputHeld(ITEM_COAL, mine), 0);
});

test('F0 keeps 100% of firm gold in owner accounts with zero loans and owner-charter funds reserve without minting', () => {
	const f0 = new PriceEconomy();
	f0.bankEnabled = false;
	f0.reset();
	assert.equal(f0.bank.reserve, 0, 'F0 allocates zero bank reserve');
	near(f0.owners.totalCash(), 24 * (START_SHARES.owners + START_SHARES.bank));
	for (let t = 0; t < 1200; t++) f0.step();
	assert.equal(f0.bank.loans, 0, 'F0 originates zero bank loans');
	near(f0.money.total(), f0.money.initial + f0.money.mined);

	const ch = new PriceEconomy();
	ch.bankCharter = 'owners';
	ch.reset();
	near(ch.bank.reserve, 24 * START_SHARES.bank, 1e-9);
	near(ch.owners.totalCash(), 24 * START_SHARES.owners, 1e-9);
	near(ch.money.total(), ch.money.initial + ch.money.mined);
});

test('two competing note issuers split reserves, enforce selective regional/Rich consent and conserve gold and both note ledgers', () => {
	const m = new PriceEconomy();
	m.issuerCount = 2;
	m.creditOn = true;
	m.currencies.setConsentMode(CONSENT_SELECTIVE);
	m.reset();
	assert.equal(m.currencies.count, 2);
	near(m.bank.reserve, m.bankB.reserve);

	const richWest = economyIndex(9, 20), medEast = economyIndex(28, 12);
	assert.equal(m.currencies.townAccepts(0, richWest), false, 'Rich town rejects Bank A notes');
	assert.equal(m.currencies.townAccepts(1, richWest), false, 'Rich town rejects Bank B notes');
	assert.equal(m.currencies.townAccepts(0, medEast), false, 'eastern town rejects western Bank A notes in selective mode');
	assert.equal(m.currencies.townAccepts(1, medEast), true, 'eastern town accepts eastern Bank B notes');

	for (let t = 0; t < 3600; t++) m.step();
	assert.ok(m.bank.noteIssued > 0 && m.bankB.noteIssued > 0, 'both competing banks issue credit notes');
	near(m.money.total(), m.money.initial + m.money.mined, 1e-9);
	near(m.currencies.drift(0), 0, 1e-9);
	near(m.currencies.drift(1), 0, 1e-9);
	near(m.money.noteTotal(), m.bank.noteLiability + m.bankB.noteLiability, 1e-9);

	const json = LabSettings.toJSON(m);
	const m2 = new PriceEconomy();
	LabSettings.apply(m2, json, { applyWorld: true });
	assert.equal(m2.issuerCount, 2);
	assert.equal(m2.currencies.count, 2);
});
