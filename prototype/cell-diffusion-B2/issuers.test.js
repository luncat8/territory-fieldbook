// Owns: C.5 two-issuer tests for the cell lab — owner-to-bank split, per-issuer note columns, west/east consent,
// stream delivery of note payments, the issuers preset and a credit-on reference run with both banks.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'actors.js', 'towns.js', 'owners.js', 'banks.js', 'gold.js', 'currencies.js',
	'workforce.js', 'land.js', 'settlement.js', 'founding.js', 'harvest.js', 'farms.js', 'fields.js', 'diagnostics.js', 'settings.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const conserved = m => Math.abs(m.money.total() - (m.money.seeded + m.money.mined));

function twoIssuerModel() {
	const m = new PriceEconomy();
	m.issuerCount = 2;
	for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i]) m.setActor(i, 0);
	for (const f of [...m.stocks, m.fresh, m.pop, m.rooms, m.labor, m.depleted]) f.fill(0);
	for (const f of m.flows) clearScratch(f);
	m.land.terrain.fill(TERRAIN_MEADOW);
	m.land.refresh();
	m.money.reset();
	m.harvest.reset();
	m.workforce.resetResidents();
	m.creditOn = true;
	return m;
}

function run(m, seconds) {
	for (let n = 0; n < Math.round(seconds / ECONOMY_DT); n++) m.step();
}

function issuerDrift(m) {
	for (let k = 0; k < 2; k++) {
		assert.ok(Math.abs(m.currencies.drift(k)) < 1e-9, `issuer ${k} drift ${m.currencies.drift(k)}`);
		assert.ok(Math.abs(m.currencies.outstanding(k) - m.banks[k].noteLiability) < 1e-9, `issuer ${k} outstanding = liability`);
	}
}

test('odd owners borrow Bank B notes, even owners Bank A notes; wages carry the issuer column, never gold', () => {
	const m = twoIssuerModel();
	assert.equal(m.banks.length, 2);
	assert.equal(m.currencies.count, 2);
	const mine = economyIndex(10, 10), factory = economyIndex(30, 10);
	m.setActor(mine, ECONOMY_MINE);
	m.setActor(factory, ECONOMY_FACTORY);
	const oB = m.owners.ownerAt(mine), oA = m.owners.ownerAt(factory);
	assert.equal(m.bankFor(oB), m.bankB);
	assert.equal(m.bankFor(oA), m.bank);
	const gold = m.money.total();
	for (const firm of [mine, factory]) {
		m.labor[firm] = 1;
		m.money.payOnEntry(firm, 1.5);
	}
	assert.equal(m.money.total(), gold, 'note loans add no gold');
	assert.ok(m.laborFlow.noteSlots[1][mine] > 0 && m.laborFlow.noteSlots[0][mine] === 0, 'mine wages in Bank B notes');
	assert.ok(m.laborFlow.noteSlots[0][factory] > 0 && m.laborFlow.noteSlots[1][factory] === 0, 'factory wages in Bank A notes');
	assert.equal(m.bankB.noteLoan[oB], 1);
	assert.equal(m.bank.noteLoan[oA], 1);
	assert.equal(m.bank.principal[oB] + m.bankB.principal[oA], 0, 'each owner owes only its own bank');
	issuerDrift(m);
});

test('selective consent splits non-Rich towns west/east by issuer; uniform consent accepts both', () => {
	const m = twoIssuerModel();
	const west = economyIndex(5, 10), east = economyIndex(ECONOMY_WIDTH - 6, 10);
	for (const town of [west, east]) {
		m.setActor(town, ECONOMY_TOWN);
		m.currencies.stampTown(town);
		m.wealthClass[town] = 0;
	}
	m.currencies.setConsentMode(CONSENT_SELECTIVE);
	assert.deepEqual([west, east].map(t => [m.currencies.townAccepts(0, t), m.currencies.townAccepts(1, t)]), [[true, false], [false, true]]);
	m.wealthClass[west] = WEALTH_RICH;
	assert.equal(m.currencies.townAcceptsNotes(west), false, 'Rich towns take gold only');
	m.currencies.setConsentMode(CONSENT_ALL);
	assert.deepEqual([east].map(t => [m.currencies.townAccepts(0, t), m.currencies.townAccepts(1, t)]), [[true, true]]);
});

test('a town pays only accepted issuers: rejected notes stay in its purse and the bill falls back to gold', () => {
	const m = twoIssuerModel();
	const town = economyIndex(5, 10);
	m.setActor(town, ECONOMY_TOWN);
	m.currencies.stampTown(town);
	m.wealthClass[town] = 0;
	m.currencies.setConsentMode(CONSENT_SELECTIVE);
	m.bank.noteIssued = m.bank.noteLiability = 0.2;
	m.bankB.noteIssued = m.bankB.noteLiability = 0.3;
	m.money.purseNotes[0][town] = 0.2;
	m.money.purseNotes[1][town] = 0.3;
	m.money.purse[town] = 1;
	m.money.bill(town, PAY_WOOD, 0.5);
	m.money.payOwed(town);
	const wood = m.money.streams[PAY_WOOD];
	assert.ok(Math.abs(wood.noteSlots[0][town] - 0.2) < 1e-12, 'accepted Bank A notes pay first');
	assert.equal(wood.noteSlots[1][town], 0, 'Bank B notes refused in the west');
	assert.ok(Math.abs(m.money.purseNotes[1][town] - 0.3) < 1e-12);
	assert.ok(Math.abs(wood.coin[town] - 0.3) < 1e-12, 'gold covers the rest');
	issuerDrift(m);
});

test('note payments ride the payment stream to the seller instead of staying at the payer cell', () => {
	const m = twoIssuerModel();
	const town = economyIndex(14, 10), mill = economyIndex(16, 10);
	m.setActor(town, ECONOMY_TOWN);
	m.setActor(mill, ECONOMY_SAWMILL);
	m.bankB.noteIssued = m.bankB.noteLiability = 0.5;
	m.money.streams[PAY_WOOD].noteSlots[1][town] = 0.5;
	for (let n = 0; n < Math.round(3 / ECONOMY_DT); n++) m.money.step();
	assert.ok(m.money.tillNotes[1][mill] > 0.45, `delivered ${m.money.tillNotes[1][mill]}`);
	assert.ok(m.money.streams[PAY_WOOD].noteSlots[1][town] < 0.05, 'payer cell drained');
	issuerDrift(m);
});

test('issuers preset: two banks split the charter evenly and switching back resets to one issuer', () => {
	const m = new PriceEconomy();
	const s = LabSettings.apply(m, { ...LabSettings.defaults(), issuers: 2, bank: true });
	assert.equal(s.issuers, 2);
	assert.equal(m.banks.length, 2);
	assert.equal(m.currencies.count, 2);
	assert.ok(m.bank.reserve > 0 && Math.abs(m.bank.reserve - m.bankB.reserve) < 1e-12, 'even charter split');
	assert.equal(LabSettings.capture(m).issuers, 2);
	assert.ok(conserved(m) < 1e-9);
	LabSettings.apply(m, { ...LabSettings.defaults(), issuers: 1, bank: true });
	assert.equal(m.banks.length, 1);
	assert.equal(m.currencies.count, 1);
	assert.equal(m.bankB.reserve, 0);
	assert.equal(LabSettings.normalize({ v: 2, issuers: 3 }).issuers, 1, 'unknown counts fall back to one issuer');
});

test('credit-on reference run with two issuers: both banks lend, gold is conserved and each issuer partitions', { timeout: 240000 }, () => {
	const m = new PriceEconomy();
	LabSettings.apply(m, { ...LabSettings.defaults(), issuers: 2, bank: true, credit: true });
	run(m, 15);
	assert.ok(conserved(m) < 1e-9, `gold drift ${conserved(m)}`);
	assert.ok(m.bank.noteIssued > 0 && m.bankB.noteIssued > 0, 'both issuers originate note loans');
	assert.ok(Math.abs(m.money.noteTotal() - m.money.noteLiability()) < 1e-9);
	issuerDrift(m);
});
