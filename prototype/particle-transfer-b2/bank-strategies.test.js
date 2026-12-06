// Owns: regressions for fixed lender-strategy characters (bold/steady/cautious) and firm bank choice.
// Edit for: STRATEGIES table, GoldBank strategy terms, owner bankSlot assignment and setBankStrategies.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'currencies.js', 'banks.js', 'goods.js', 'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js', 'diagnostics.js', 'settings.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const near = (a, b, eps = 1e-10) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('the three lender characters differ in rate and cover, ordered bold < steady < cautious', () => {
	assert.equal(STRATEGY_IDS.length, 3);
	assert.ok(STRATEGIES.bold.rate < STRATEGIES.steady.rate && STRATEGIES.steady.rate < STRATEGIES.cautious.rate);
	assert.ok(STRATEGIES.bold.cover > STRATEGIES.steady.cover && STRATEGIES.steady.cover > STRATEGIES.cautious.cover);
	const m = new PriceEconomy();
	const bold = new GoldBank(m, 0, 'bold');
	const cautious = new GoldBank(m, 1, 'cautious');
	assert.equal(bold.terms().rate, STRATEGIES.bold.rate);
	assert.equal(cautious.terms().cover, STRATEGIES.cautious.cover);
	// An unknown id falls back to steady rather than silently mis-lending.
	assert.equal(new GoldBank(m, 0, 'nonsense').strategy, 'steady');
});

test('request sizes working capital from the strategy cover and service accrues the strategy rate', () => {
	const m = new PriceEconomy();
	m.issuerCount = 2;
	m.setBankStrategies(['bold', 'cautious']);
	m.creditOn = false;
	m.reset();
	m.bank.fund(1000);
	m.bankB.fund(1000);
	const oBold = ownerOnSlot(m, 0), oCautious = ownerOnSlot(m, 1);
	m.owners.debtLimit[oBold] = m.owners.debtLimit[oCautious] = 1e6;
	const costRate = 1;
	const boldLoan = m.bank.request(oBold, costRate);
	const cautiousLoan = m.bankB.request(oCautious, costRate);
	assert.ok(boldLoan > cautiousLoan, `bold cover should lend more than cautious (${boldLoan} > ${cautiousLoan})`);
	near(boldLoan, costRate * STRATEGIES.bold.cover);
	near(cautiousLoan, costRate * STRATEGIES.cautious.cover);

	// Same principal, one tick of service: the higher-rate character accrues more interest.
	const bold = new GoldBank(m, 0, 'bold'), cautious = new GoldBank(m, 1, 'cautious');
	bold.principal[1] = cautious.principal[1] = 100;
	bold.original[1] = cautious.original[1] = 100;
	bold.service(1, 0);
	cautious.service(1, 0);
	assert.ok(cautious.interestDue[1] > bold.interestDue[1], 'cautious accrues more interest per tick');
});

test('owners choose a bank via a stable bankSlot split across issuers, not a parity mirror', () => {
	const m = new PriceEconomy();
	m.issuerCount = 2;
	m.reset();
	let onA = 0, onB = 0;
	for (let o = 1; o < m.owners.count; o++) {
		const bank = m.money.bankForOwner(o);
		if (bank === m.bank) onA++;
		else if (bank === m.bankB) onB++;
	}
	assert.ok(onA > 0 && onB > 0, `both banks are populated (A=${onA} B=${onB})`);
	// The choice is stable: re-resolving the same owner returns the same bank.
	const o = ownerOnSlot(m, 1);
	assert.equal(m.money.bankForOwner(o), m.bankB);
	assert.equal(m.owners.bankSlot[o], 1);
});

test('setBankStrategies swaps live lender characters and persists through settings round-trip', () => {
	const m = new PriceEconomy();
	m.issuerCount = 2;
	m.reset();
	m.setBankStrategies(['cautious', 'bold']);
	assert.equal(m.bank.strategy, 'cautious');
	assert.equal(m.bankB.strategy, 'bold');
	const json = LabSettings.toJSON(m);
	const m2 = new PriceEconomy();
	m2.issuerCount = 2;
	LabSettings.apply(m2, json, { applyWorld: true });
	assert.equal(m2.bank.strategy, 'cautious');
	assert.equal(m2.bankB.strategy, 'bold');
	assert.deepEqual(m2.bankStrategies, ['cautious', 'bold']);
});

test('two distinct-strategy issuers both issue notes and conserve gold and both ledgers', () => {
	const m = new PriceEconomy();
	m.issuerCount = 2;
	m.setBankStrategies(['bold', 'cautious']);
	m.creditOn = true;
	m.currencies.setConsentMode(CONSENT_SELECTIVE);
	m.reset();
	assert.notEqual(m.bank.strategy, m.bankB.strategy, 'the two issuers do not mirror');
	for (let t = 0; t < 3600; t++) m.step();
	assert.ok(m.bank.noteIssued > 0 && m.bankB.noteIssued > 0, 'both banks issue credit notes');
	near(m.money.total(), m.money.initial + m.money.mined, 1e-9);
	near(m.currencies.drift(0), 0, 1e-9);
	near(m.currencies.drift(1), 0, 1e-9);
	near(m.money.noteTotal(), m.bank.noteLiability + m.bankB.noteLiability, 1e-9);
});

function ownerOnSlot(m, slot) {
	for (let o = 1; o < m.owners.count; o++) if (m.owners.bankSlot[o] === slot) return o;
	let o;
	do { o = m.owners.create(-1); } while (m.owners.bankSlot[o] !== slot);
	return o;
}
