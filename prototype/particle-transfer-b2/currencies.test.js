// Owns: regressions for multi-issuer Currencies, selective town consent, 0 g F3 bootstrap, custody/T1 rules, buyFacility/invest and LabSettings.
// Edit for: currencies.js, settings.js, watched-worker redemption ledger identity and weak-economy credit invariants.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'currencies.js', 'banks.js', 'goods.js', 'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js', 'diagnostics.js', 'settings.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

function bareModel() {
	const m = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i]) m.setActor(i, 0);
	m.workers.reset();
	m.workerLife.reset();
	m.money.reset();
	m.goodsPool.reset();
	m.rebuildCellView();
	return m;
}

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('Currencies supports two independent issuers, split/despawn/erase estates and exact conservation', () => {
	const m = bareModel();
	const firm = economyIndex(10, 10), town = economyIndex(12, 12);
	m.setActor(firm, ECONOMY_MINE);
	m.setActor(town, ECONOMY_TOWN);
	const o = m.owners.ownerAt(firm);
	const w0 = m.workers.spawn(10.5, 10.5, WORKER_STILL, 0, 0, 1, true);
	const w1 = m.workers.spawn(10.5, 10.5, WORKER_STILL, 0, 0, 1, true);
	const k1 = m.currencies.charter('Bank B');
	assert.equal(k1, 1);
	assert.equal(m.currencies.charter('Bank C'), -1, 'capped at CURRENCY_CAP = 2');

	m.currencies.issueToOwner(0, o, 6);
	m.currencies.issueToOwner(1, o, 10);
	assert.equal(m.owners.notes[o], 6, 'slot 0 aliases owners.notes');
	m.currencies.ownerToWorker(0, o, w0, 4);
	m.currencies.ownerToWorker(1, o, w0, 8);
	m.currencies.workerToTown(0, w0, town, 1.5);
	m.currencies.workerToTown(1, w0, town, 2.5);
	near(m.currencies.drift(0), 0, 1e-12);
	near(m.currencies.drift(1), 0, 1e-12);

	assert.equal(m.workerLife.split(w0), true);
	near(m.currencies.drift(0), 0, 1e-12);
	near(m.currencies.drift(1), 0, 1e-12);

	m.workerLife.remove(w0);
	assert.equal(m.workers.indexOfId(w1 + 1), m.workers.indexOfId(2));
	near(m.currencies.drift(0), 0, 1e-12);
	near(m.currencies.drift(1), 0, 1e-12);

	m.setActor(town, 0);
	assert.ok(m.money.noteCustody > 0);
	assert.ok(m.currencies.custody[1] > 0);
	m.currencies.retireFromOwner(0, o, 1);
	m.currencies.retireFromOwner(1, o, 1);
	near(m.currencies.drift(0), 0, 1e-12);
	near(m.currencies.drift(1), 0, 1e-12);
});

test('selective town consent drives endogenous worker redemption, suspends on empty reserve and keeps watched gold ledger exact', () => {
	const m = new PriceEconomy();
	const richTown = economyIndex(9, 20), medTown = economyIndex(28, 12);
	assert.equal(m.wealthClass[richTown], WEALTH_RICH);
	assert.equal(m.wealthClass[medTown], WEALTH_MED);
	m.currencies.setConsentMode(CONSENT_SELECTIVE);
	assert.equal(m.currencies.townAccepts(0, richTown), false, 'Rich town demands gold');
	assert.equal(m.currencies.townAccepts(0, medTown), true, 'Med town accepts notes');

	const rec = m.tracker.watchFirst();
	assert.ok(rec);
	const w = m.workers.indexOfId(rec.id);
	m.workers.cell[w] = richTown;
	m.workers.x[w] = 9.5;
	m.workers.y[w] = 20.5;
	m.workers.tired[w] = 0.8;
	// Drain workers[w] personal gold into his own firm first, then pay him in notes so Rich town check-in must redeem.
	const ownFirm = economyIndex(16, 18);
	m.setActor(ownFirm, ECONOMY_MINE);
	assert.equal(m.owners.buyFacility(ownFirm, w, 0), true);
	m.owners.invest(m.owners.ownerAt(ownFirm), m.workers.gold[w]);
	near(m.workers.gold[w], 0, 1e-12);

	const firm = economyIndex(14, 18);
	m.setActor(firm, ECONOMY_MINE);
	const o = m.owners.ownerAt(firm);
	m.creditOn = true;
	m.owners.reserve[o] = 5;
	m.money.settleOwner(o);
	assert.ok(m.owners.notes[o] > 1);
	m.money.payEntryWage(firm, w, 2);
	assert.ok(m.workers.notes[w] > 0);
	near(m.workers.gold[w], 0, 1e-12);
	const reserveBefore = m.bank.reserve;
	assert.equal(m.workers.checkInRoom(w, richTown), true);
	assert.ok(m.bank.reserve < reserveBefore, 'Rich town check-in triggered par redemption from bank reserve');
	assert.equal(m.money.notePurse[richTown], 0, 'Rich town received zero paper notes');
	const walletNow = m.workers.gold[m.workers.indexOfId(rec.id)];
	near(rec.funded + rec.earned - rec.spent - rec.splitShared - walletNow, 0, 1e-12);

	// Queue redemption on worker swap-remove: stable worker id prevents redeeming a swapped-in survivor's notes.
	const qWorker = m.workers.spawn(9.5, 20.5, WORKER_STILL, 0, 0, 1, true);
	const survivor = m.workers.spawn(9.5, 20.5, WORKER_STILL, 0, 0, 1, true);
	const survivorId = m.workers.id[survivor];
	m.currencies.ownerToWorker(0, o, qWorker, 1);
	m.currencies.ownerToWorker(0, o, survivor, 1);
	const drained = m.bank.reserve;
	m.bank.reserve = 0;
	m.money.custody += drained;
	const res = m.bank.redeemWorker(qWorker, 1);
	assert.equal(res.fill, 0);
	assert.ok(res.queued > 0);
	assert.equal(m.bank.isSuspended(), true);
	m.workerLife.remove(qWorker);
	assert.equal(m.bank.queuedNotes(), 0, 'despawned worker queue entry is voided cleanly');
	assert.equal(m.bank.isSuspended(), false);
	m.money.fundBank(2);
	near(m.workers.notes[m.workers.indexOfId(survivorId)], 1, 1e-12);
	near(m.money.total(), m.money.initial + m.money.mined, 1e-9);
	near(m.currencies.drift(0), 0, 1e-9);
});

test('0 g/worker closed economy with credit notes bootstraps all four commodity chains and births with zero gold', () => {
	const m = new PriceEconomy();
	m.scenario.goldPerWorker = 0;
	m.creditOn = true;
	m.reset();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i] === ECONOMY_GOLD) m.setActor(i, 0);
	// Zero-stake financed founding (plan T.4) boots more, smaller firms than the old staked world, so the
	// note economy reaches prosperity a little later; 120 s is enough for the first splits.
	for (let t = 0; t < 12000; t++) m.step();
	assert.equal(m.money.total(), 0, 'zero gold exists anywhere');
	assert.ok(m.bank.loans >= 2, 'multiple note loans originated without gold reserve');
	assert.ok(m.bank.noteIssued > 0 && m.bank.noteRetired > 0);
	assert.ok(m.producedCoal > 15 && m.producedGoods > 5 && m.producedWood > 2 && m.producedFood > 30);
	assert.ok(m.workers.births > 0, 'prosperous note-holding workers split');
	assert.equal(m.workerLife.deaths, 0);
	near(m.currencies.drift(0), 0, 1e-12);
	near(m.money.noteTotal(), m.bank.noteLiability, 1e-12);
});

test('custody never drips, T1 retains transport fees, wage claims settle in notes and buyFacility isolates seller debt', () => {
	const m = bareModel();
	const town = economyIndex(20, 20), firm = economyIndex(10, 10);
	m.setActor(town, ECONOMY_TOWN);
	m.setActor(firm, ECONOMY_MINE);
	const seller = m.owners.ownerAt(firm);
	const hire = m.workers.spawn(10.5, 10.5, WORKER_SHIFT, 0, 0, 1, true);
	const buyerW = m.workers.spawn(11.5, 10.5, WORKER_STILL, 0, 5, 1, true);
	m.money.recordFunding(5);
	m.money.payEntryWage(firm, hire, 3);
	near(m.owners.owed[seller], 3, 1e-12);

	// Buyer purchases facility for 2 g; seller keeps prior wage liability and uses proceeds + notes to settle it.
	assert.equal(m.owners.buyFacility(firm, buyerW, 2), true);
	const buyer = m.owners.ownerAt(firm);
	assert.notEqual(buyer, seller);
	near(m.owners.owed[seller], 3, 1e-12);
	assert.equal(m.owners.owed[buyer], 0);
	m.currencies.issueToOwner(0, seller, 1);
	m.money.settleOwner(seller);
	near(m.owners.owed[seller], 0, 1e-12);
	near(m.workers.notes[hire], 1, 1e-12);
	near(m.workers.gold[hire], 2, 1e-12);

	// Custody stays untouched under T0, and T1 retains transport earnings.
	m.money.custody = 4;
	m.money.recordFunding(4);
	m.money.payTransport(2, 0);
	m.money.recordFunding(2);
	m.money.transportPreset = 'T1';
	m.money.dripToTowns();
	near(m.money.custody, 4, 1e-12);
	near(m.money.transport, 2, 1e-12);
	m.money.transportPreset = 'T0';
	m.money.dripToTowns();
	near(m.money.custody, 4, 1e-12, 'M.2 residual custody never drips');
	assert.ok(m.money.transport < 2 && m.money.purse[town] > 0);
	near(m.money.total(), m.money.initial + m.money.mined, 1e-12);
});

test('LabSettings migrates v1, validates v2 JSON and persists cleanly across storage', () => {
	const store = new Map();
	const mockStorage = {
		getItem: k => (store.has(k) ? store.get(k) : null),
		setItem: (k, v) => store.set(k, String(v)),
		removeItem: k => store.delete(k)
	};
	const v1 = LabSettings.normalize('{"v":1,"credit":true}');
	assert.equal(v1.v, 2);
	assert.equal(v1.credit, true);
	assert.equal(v1.consent, false);
	assert.equal(LabSettings.normalize('not-json'), null);
	assert.equal(LabSettings.normalize({ v: 99 }), null);

	const m = new PriceEconomy();
	m.creditOn = true;
	m.currencies.setConsentMode(CONSENT_SELECTIVE);
	m.money.transportPreset = 'T1';
	m.scenario.goldPerWorker = 0;
	LabSettings.save(m, { shape: 'points', flow: false }, mockStorage);

	const m2 = new PriceEconomy();
	const loaded = LabSettings.load(mockStorage);
	assert.ok(loaded);
	LabSettings.apply(m2, loaded, { applyWorld: true });
	assert.equal(m2.creditOn, true);
	assert.equal(m2.currencies.consentMode, CONSENT_SELECTIVE);
	assert.equal(m2.money.transportPreset, 'T1');
	assert.equal(m2.scenario.goldPerWorker, 0);
	assert.equal(m2.money.total(), 0);
	LabSettings.clear(mockStorage);
	assert.equal(LabSettings.load(mockStorage), null);
});

test('bank resale keeps both note issuers exact, never turns notes into gold and recovers creditors first', () => {
	for (const slot of [0, 1]) {
		const m = bareModel(), cell = economyIndex(10, 10);
		m.issuerCount = 2;
		m.currencies.charter('Bank B');
		m.setActor(cell, ECONOMY_MINE);
		m.owners.detach(cell);
		let seller = m.owners.create(-1);
		while (m.money.bankForOwner(seller).slot !== slot) seller = m.owners.create(-1);
		m.owners.attach(cell, seller);
		const buyer = m.owners.create(-1), bank = m.money.bankForOwner(seller), other = m.money.bankForSlot(1 - slot);
		m.money.initial = m.owners.cash[buyer] = 1;
		m.currencies.issueToOwner(0, buyer, 2);
		m.currencies.issueToOwner(1, buyer, 3);
		m.owners.owed[seller] = 3;
		m.owners.seizeToBank(cell);
		m.owners.cash[seller] = 100;
		assert.equal(m.founding.pickResaleBuyer(cell, 6), buyer, 'former owner cannot block resale by selecting itself');
		m.owners.cash[seller] = 0;
		const equity = bank.equity(), otherEquity = other.equity();
		assert.equal(m.owners.sellFromBank(cell, buyer, 6), true);
		assert.equal(m.owners.ownerAt(cell), buyer);
		assert.equal(m.owners.bankOwned[cell], 0);
		assert.equal(m.owners.facilities[seller], 0);
		assert.equal(m.owners.facilities[buyer], 1);
		near(m.owners.notes[seller], 2);
		near(m.currencies.ownerNotes[1][seller], 1);
		near(bank.reserve, 1, 1e-12);
		near(bank.foreignNotes, slot === 0 ? 2 : 0);
		near(bank.saleIncome, 3);
		near(bank.equity() - equity, 3);
		near(other.equity(), otherEquity);
		near(m.money.total(), 1);
		near(m.currencies.drift(0), 0, 1e-12);
		near(m.currencies.drift(1), 0, 1e-12);
		const s = new EconomyDiagnostics(m).snapshot();
		near(s.noteHeld, s.noteOut, 1e-12);
	}
});

test('bank resale is all-or-nothing, wallet-funded at full price and cannot be bypassed as a private sale', () => {
	const m = bareModel(), cell = economyIndex(10, 10);
	m.setActor(cell, ECONOMY_MINE);
	const seller = m.owners.ownerAt(cell);
	const w = m.workers.spawn(10.5, 10.5, WORKER_STILL, 0, 0, 1, true);
	const buyer = m.owners.create(m.workers.id[w]);
	m.money.initial = m.workers.gold[w] = 2;
	m.owners.seizeToBank(cell);
	m.owners.seizeToBank(cell);
	assert.equal(m.owners.facilities[seller], 0, 'seizure is idempotent');
	assert.equal(m.owners.buyFacility(cell, w, 0), false, 'private transfer cannot bypass bank custody');
	for (const price of [0, -1, NaN, Infinity, 3]) assert.equal(m.owners.sellFromBank(cell, buyer, price), false);
	assert.equal(m.workers.gold[w], 2, 'failed purchases do not invest or debit the wallet');
	assert.equal(m.owners.cash[buyer], 0);
	assert.equal(m.owners.bankOwned[cell], 1);
	assert.equal(m.owners.sellFromBank(cell, buyer, 2), true);
	assert.equal(m.workers.gold[w], 0);
	assert.equal(m.owners.capital[buyer], 2);
	near(m.money.total(), m.money.initial);
	assert.equal(m.owners.sellFromBank(cell, buyer, 2), false, 'a sold site cannot sell twice');
	m.owners.seizeToBank(cell);
	assert.equal(m.owners.facilities[buyer], 0);
	m.owners.detach(cell);
	assert.equal(m.owners.facilities[buyer], 0, 'erasing bank custody does not decrement twice');
});
