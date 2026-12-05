// Owns: C.4 regressions — O1/O2 owner grouping, F1 bank loop (borrow → entry wages → repay), default, erase estates and LabSettings.
// Edit for: owners.js, banks.js, settings.js and the owner/bank hand-offs in gold.js.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'actors.js', 'towns.js', 'owners.js', 'banks.js', 'gold.js', 'currencies.js', 'workforce.js', 'land.js', 'settlement.js', 'founding.js', 'harvest.js', 'farms.js', 'fields.js', 'diagnostics.js', 'settings.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const ledger = (m) => close(m.money.total(), m.money.seeded + m.money.mined, 1e-9);
const equityIdentity = (b) => close(b.equity(), b.capital + b.interest - b.writtenOff, 1e-9);
const firstOf = (m, kind) => m.actors.indexOf(kind);

function bankModel(share = BANK_SEED_SHARE, gpw = 1) {
	const m = new PriceEconomy();
	m.money.startGoldPerWorker = gpw;
	m.bank.seedShare = share;
	m.reset();
	return m;
}

// Warms prices for a few seconds with lending paused, so loan sizing sees real operating costs.
function warm(m, seconds = 3) {
	m.bank.enabled = false;
	for (let n = 0; n < Math.round(seconds / ECONOMY_DT); n++) m.step();
	m.bank.enabled = true;
}

// Moves a site's till into custody so the test starts from a zero-purse firm without minting or burning gold.
function emptyTill(m, i) {
	m.money.custody += m.money.purse[i];
	m.money.purse[i] = 0;
}

test('O2 pools sites of one kind and region under a single owner while O1 keeps one owner per site', () => {
	for (const [mode, shared] of [[OWNERS_O2, true], [OWNERS_O1, false]]) {
		const m = new PriceEconomy();
		m.owners.setMode(mode);
		m.reset();
		const a = economyIndex(1, 1), b = economyIndex(3, 2), far = economyIndex(40, 20);
		for (const i of [a, b, far]) if (m.actors[i]) m.setActor(i, 0);
		assert.equal(m.setActor(a, ECONOMY_MINE), true);
		assert.equal(m.setActor(b, ECONOMY_MINE), true);
		assert.equal(m.setActor(far, ECONOMY_MINE), true);
		const oa = m.owners.ownerAt(a), ob = m.owners.ownerAt(b), of = m.owners.ownerAt(far);
		assert.ok(oa > 0 && ob > 0 && of > 0);
		assert.equal(oa === ob, shared);
		assert.notEqual(oa, of, 'different regions never share an O2 owner');
		if (shared) {
			assert.ok(m.owners.facilities[oa] >= 2);
			m.owners.cash[oa] = 6;
			close(m.owners.budget(oa), 6 / m.owners.facilities[oa]);
			m.owners.cash[oa] = 0;
		}
		assert.equal(m.owners.ownerAt(firstOf(m, ECONOMY_TOWN)), 0, 'towns keep municipal purses, not owner accounts');
	}
});

test('bank charters scenario town gold without minting and scales linearly with start gold', () => {
	for (const gpw of [0, 1, 10]) {
		const m = bankModel(BANK_SEED_SHARE, gpw);
		close(m.money.seeded, REFERENCE_TOWNS.length * START_POP * gpw);
		close(m.bank.reserve, BANK_SEED_SHARE * m.money.seeded);
		close(m.bank.capital, m.bank.reserve);
		ledger(m);
		const town = firstOf(m, ECONOMY_TOWN);
		if (gpw) close(m.money.purse[town] / m.money.workerPurse[town], INPUT_SHARE * PURSE_SECONDS / WORKER_SECONDS);
	}
	const off = bankModel(0);
	assert.equal(off.bank.reserve, 0, 'the model default charters an empty bank');
});

test('a zero-purse firm borrows F1 working capital, pays entry wages into laborFlow gold and repays with interest from seller coins', () => {
	const m = bankModel();
	warm(m);
	const mine = firstOf(m, ECONOMY_MINE), town = firstOf(m, ECONOMY_TOWN);
	emptyTill(m, mine);
	assert.ok(m.money.costRate(mine, ECONOMY_MINE) > 0);
	const o = m.owners.ownerAt(mine);
	const reserve0 = m.bank.reserve, wallet0 = m.laborFlow.gold[mine], owed0 = m.money.streams[PAY_WAGE].owed[mine];
	m.labor[mine] = Math.max(m.labor[mine], 0.2);
	m.money.payOnEntry(mine, 0.3);
	close(m.laborFlow.gold[mine] - wallet0, 0.3);
	assert.ok(m.bank.principal[o] > 0.3, 'loan covers the wage plus operating cover');
	close(reserve0 - m.bank.reserve, m.bank.principal[o]);
	assert.equal(m.bank.loans, 1);
	close(m.money.streams[PAY_WAGE].owed[mine], owed0, 1e-12);
	ledger(m);
	equityIdentity(m.bank);

	// Seller coins arrive on the PAY_COAL stream (moved from a town vault, so no gold is minted).
	const principal = m.bank.principal[o];
	m.bank.step();
	assert.ok(m.bank.interestDue[o] > 0, 'simple interest accrues on the open loan');
	const revenue = principal * 3;
	m.money.purse[town] -= revenue;
	m.money.streams[PAY_COAL].coin[mine] += revenue;
	for (let n = 0; n < 600 && m.bank.principal[o] > 0; n++) m.money.settle(mine, ECONOMY_MINE);
	assert.equal(m.bank.principal[o], 0, 'principal repaid from seller receipts');
	assert.ok(m.bank.interest > 0, 'interest earned in gold');
	assert.equal(m.bank.cleared, 1);
	close(m.bank.repaid, principal);
	ledger(m);
	equityIdentity(m.bank);
});

test('an owner without revenue falls into arrears, defaults past grace and is refused new loans', () => {
	const m = bankModel();
	const mine = firstOf(m, ECONOMY_MINE);
	emptyTill(m, mine);
	const o = m.owners.ownerAt(mine);
	m.labor[mine] = Math.max(m.labor[mine], 0.2);
	m.money.payOnEntry(mine, 0.2);
	// The loan's leftover owner cash is spent elsewhere (moved to custody), leaving nothing to service the debt.
	m.money.custody += m.owners.cash[o];
	m.owners.cash[o] = 0;
	const steps = Math.ceil((LOAN_TERM_SECONDS + LOAN_GRACE_SECONDS + 1) / ECONOMY_DT);
	for (let n = 0; n < steps; n++) {
		m.ticks++;
		m.bank.step();
	}
	assert.equal(m.bank.defaulted[o], 1);
	assert.equal(m.bank.defaults, 1);
	assert.ok(m.bank.writtenOff > 0);
	assert.equal(m.bank.principal[o], 0);
	assert.equal(m.bank.request(o, 1, 0.1), 0, 'a defaulted owner is refused');
	assert.ok(m.bank.refusals >= 1);
	ledger(m);
	equityIdentity(m.bank);
});

test('erasing an owner\'s last site settles its debt from cash and leaves the rest as a custody estate', () => {
	const m = bankModel();
	m.owners.setMode(OWNERS_O1);
	m.reset();
	warm(m);
	const mine = firstOf(m, ECONOMY_MINE);
	emptyTill(m, mine);
	const o = m.owners.ownerAt(mine);
	m.labor[mine] = Math.max(m.labor[mine], 0.2);
	m.money.payOnEntry(mine, 0.2);
	const debt = m.bank.debt(o), cash = m.owners.cash[o], custody = m.money.custody;
	assert.ok(cash > 0 && debt > 0);
	m.setActor(mine, 0);
	assert.equal(m.owners.facilities[o], 0);
	assert.equal(m.owners.cash[o], 0);
	close(m.money.custody - custody, Math.max(0, cash - debt));
	assert.equal(m.bank.principal[o], 0);
	ledger(m);
	equityIdentity(m.bank);
});

test('the reference scene with F1 on lends, conserves gold and keeps bank equity exact through full ticks', () => {
	for (const mode of [OWNERS_O2, OWNERS_O1]) {
		const m = new PriceEconomy();
		m.owners.setMode(mode);
		m.bank.seedShare = BANK_SEED_SHARE;
		m.reset();
		for (let n = 0; n < Math.round(60 / ECONOMY_DT); n++) m.step();
		assert.ok(m.bank.loans > 0, `mode ${mode} borrowed`);
		assert.ok(m.producedGoods > 0 && m.consumedGoods > 0);
		assert.ok(m.owners.cash.every(v => v >= 0));
		assert.ok(m.money.purse.every(v => v >= 0));
		assert.ok(m.bank.reserve >= 0);
		ledger(m);
		equityIdentity(m.bank);
		const s = new EconomyDiagnostics(m).snapshot();
		close(s.townPurse + s.firmPurse + s.ownerCash + s.bankReserve + s.custody + s.workerPurse + s.carried + s.coins, s.goldTotal);
	}
});

test('LabSettings normalizes, round-trips through storage and resets the map only for world-shaping changes', () => {
	const mem = new Map();
	const storage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
	assert.equal(LabSettings.normalize('{bad'), null);
	assert.equal(LabSettings.normalize({ v: 9 }), null);
	const n = LabSettings.normalize({ v: 1, goldPerWorker: -3, ownership: 'X', bank: 0 });
	assert.equal(n.goldPerWorker, 1);
	assert.equal(n.ownership, 'O2');
	assert.equal(n.bank, false);

	const m = new PriceEconomy();
	LabSettings.apply(m, { v: 1, goldPerWorker: 10, bank: true, ownership: 'O1' });
	assert.equal(m.money.startGoldPerWorker, 10);
	assert.equal(m.owners.mode, OWNERS_O1);
	close(m.bank.reserve, BANK_SEED_SHARE * m.money.seeded);
	LabSettings.save(m, { flow: false }, storage);
	const back = LabSettings.load(storage);
	assert.deepEqual(back, LabSettings.capture(m, { flow: false }));
	m.step();
	LabSettings.apply(m, Object.assign({}, back, { decay: false }));
	assert.equal(m.ticks, 1, 'view-only changes keep the running map');
	assert.equal(m.decay, false);
	LabSettings.clear(storage);
	assert.equal(LabSettings.load(storage), null);
	LabSettings.apply(m, LabSettings.defaults());
	assert.equal(m.ticks, 0);
	assert.equal(m.owners.mode, OWNERS_O2);
	assert.equal(m.money.startGoldPerWorker, 1);
});
