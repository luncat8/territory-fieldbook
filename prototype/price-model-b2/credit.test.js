// Owns: C.4 credit-note (F3) tests for the cell lab — default-off safety, note issuance without gold,
// the notes-first wage/rest/tax ring, default isolation, redemption suspension, the credit-stop gate
// and a full-tick reference run with credit on.
// Edit for: banks.js note policy, gold.js note-aware waterfalls or the credit switch semantics.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'actors.js', 'towns.js', 'owners.js', 'banks.js', 'gold.js', 'currencies.js',
	'workforce.js', 'land.js', 'settlement.js', 'founding.js', 'harvest.js', 'farms.js', 'fields.js', 'diagnostics.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const sum = a => a.reduce((s, v) => s + v, 0);
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const conserved = m => Math.abs(m.money.total() - (m.money.seeded + m.money.mined));

function bareModel() {
	const m = new PriceEconomy();
	for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i]) m.setActor(i, 0);
	for (const f of [...m.stocks, m.fresh, m.pop, m.rooms, m.labor, m.depleted]) f.fill(0);
	for (const f of m.flows) clearScratch(f);
	m.land.terrain.fill(TERRAIN_MEADOW);
	m.land.refresh();
	m.money.reset();
	m.harvest.reset();
	m.workforce.resetResidents();
	return m;
}

function run(m, seconds) {
	for (let n = 0; n < Math.round(seconds / ECONOMY_DT); n++) m.step();
}

// The note ledger must always partition: the bank's issued − retired equals the notes held by every
// public wallet (resident purses, town purses, firm tills, in-flight streams and custody).
function noteIdentity(m) {
	assert.ok(Math.abs(m.bank.noteIssued - m.bank.noteRetired - m.bank.noteLiability) < 1e-9, 'issued − retired = liability');
	close(m.money.noteTotal(), m.bank.noteLiability, 1e-9);
	close(m.currencies.outstanding(0), m.bank.noteLiability, 1e-9);
}

test('credit is off by default; flipping the flag alone moves no wallet and an off run mints no notes', () => {
	const m = new PriceEconomy();
	assert.equal(m.creditOn, false, 'plan M.3 default');
	assert.equal(m.creditStop, false);
	const gold = m.money.total();
	const purse = Array.from(m.money.purse);
	const workers = Array.from(m.money.workerPurse);
	const cash = Array.from(m.owners.cash);
	m.creditOn = true;
	assert.equal(m.money.total(), gold, 'enabling creates no gold');
	assert.equal(m.money.noteTotal(), 0, 'enabling creates no notes');
	for (let i = 0; i < purse.length; i++) assert.equal(m.money.purse[i], purse[i], 'town purse untouched');
	for (let i = 0; i < workers.length; i++) assert.equal(m.money.workerPurse[i], workers[i], 'worker purse untouched');
	for (let o = 0; o < cash.length; o++) assert.equal(m.owners.cash[o], cash[o], 'owner cash untouched');
	m.creditOn = false;
	run(m, 30);
	assert.equal(m.bank.noteIssued, 0, 'no issuance while the switch is off');
	assert.equal(m.money.noteTotal(), 0, 'no notes exist while the switch is off');
	assert.equal(m.owners.totalNotes(), 0);
	noteIdentity(m);
});

test('a short firm borrows the bank\u2019s own notes: liability appears, gold and reserve do not move', () => {
	const m = bareModel();
	m.creditOn = true;
	m.money.fundBank(10);
	const firm = economyIndex(10, 10);
	m.setActor(firm, ECONOMY_MINE);
	m.labor[firm] = 1;
	m.priceCoal[firm] = 2;
	const o = m.owners.ownerAt(firm);
	const goldBefore = m.money.total();
	const reserveBefore = m.bank.reserve;
	m.money.payOnEntry(firm, 0.5); // draws the owner, which requests a note loan and pays it out as notes
	const loan = m.bank.principal[o];
	assert.ok(loan >= LOAN_MIN, 'note loan granted');
	assert.equal(m.bank.noteLoan[o], 1, 'loan booked as a note loan');
	assert.equal(m.bank.lent, 0, 'F1 gold books untouched');
	assert.ok(m.laborFlow.notes[firm] > 0, 'the borrowed notes rode the wage into laborFlow');
	close(m.money.total(), goldBefore);
	close(m.bank.reserve, reserveBefore, 1e-12);
	noteIdentity(m);
	const s = new EconomyDiagnostics(m).snapshot();
	assert.ok(Math.abs(s.noteOut - loan) < 1e-9, 'snapshot reports the liability');
	assert.ok(Math.abs(s.noteHeld - loan) < 1e-9, 'snapshot reports every holder');
	assert.equal(s.creditState, 'active');
});

test('the note ring: wages in notes, rest tax in notes, notes return to the borrower and settle the loan', () => {
	const m = bareModel();
	m.creditOn = true;
	m.money.fundBank(10);
	const firm = economyIndex(10, 10);
	m.setActor(firm, ECONOMY_MINE);
	m.labor[firm] = 1;
	m.priceCoal[firm] = 2;
	const o = m.owners.ownerAt(firm);
	m.money.payOnEntry(firm, 0.5);
	const loan = m.bank.principal[o];
	assert.ok(loan >= LOAN_MIN);
	const wageNotes = m.laborFlow.notes[firm];
	assert.ok(wageNotes > 0, 'the entry wage was paid in the borrowed notes');
	noteIdentity(m);

	// The notes ride laborFlow to the town's depleted pool; the town rests the workers and collects the
	// rest fee notes-first, so the note leg lands in the town's note purse.
	const town = economyIndex(20, 20);
	m.setActor(town, ECONOMY_TOWN);
	m.currencies.stampTown(town);
	m.rooms[town] = 1;
	m.pop[town] = 0.5;
	m.depleted[town] = 1;
	m.depletedFlow.notes[town] = wageNotes;
	m.laborFlow.notes[firm] = 0;
	m.depletedFlow.gold[town] = 0;
	// Seed resident gold wealth so the town's rest tax is nonzero (a cold town taxes nothing).
	m.money.workerPurse[town] = 1;
	m.money.seeded += 1;
	m.towns.restWorkers(town, 1);
	assert.ok(m.money.notePurse[town] > 0, 'the rest fee was paid in notes');
	assert.ok(m.depletedFlow.notes[town] < wageNotes, 'the fee cost notes');
	noteIdentity(m);

	// Seller receipts return notes to the borrower's till; settlement retires them against the principal.
	const receipt = m.money.notePurse[town];
	m.money.notePurse[town] = 0;
	m.money.streams[PAY_COAL].notes[firm] = receipt;
	m.money.settle(firm, ECONOMY_MINE);
	assert.ok(m.owners.notes[o] > 0 || m.bank.noteRetired > 0, 'the returned notes reached the borrower');
	noteIdentity(m);

	// Dig revenue tops up the purse so the ring can run off; settlement then clears principal in notes-first splits.
	m.money.dig(firm, 10);
	const goldBefore = m.money.total();
	for (let step = 0; step < (LOAN_TERM_SECONDS + 5) / ECONOMY_DT && m.bank.principal[o] > 0; step++) {
		m.money.settle(firm, ECONOMY_MINE);
		assert.ok(conserved(m) < 1e-9, `gold untouched by settlement at step ${step}`);
		noteIdentity(m);
	}
	assert.equal(m.bank.principal[o], 0, 'note loan repaid in full');
	assert.equal(m.bank.cleared, 1);
	assert.ok(m.bank.noteRetired > 0, 'repayment retired the bank\u2019s own notes');
	noteIdentity(m);
	assert.ok(conserved(m) < 1e-9);
});

test('a note loan that never repays defaults on schedule and leaves circulating notes and liability untouched', () => {
	const m = bareModel();
	m.creditOn = true;
	m.money.fundBank(10);
	const firm = economyIndex(10, 10);
	m.setActor(firm, ECONOMY_MINE);
	m.labor[firm] = 1;
	m.priceCoal[firm] = 2;
	const o = m.owners.ownerAt(firm);
	m.money.payOnEntry(firm, 0.5);
	const asset = m.bank.principal[o];
	assert.ok(asset >= LOAN_MIN);
	// The borrower's notes are in the wage flow; strand them in custody and leave nothing to service the debt.
	const wageNotes = m.laborFlow.notes[firm];
	m.laborFlow.notes[firm] = 0;
	m.money.orphanNotes(firm, wageNotes);
	const held = m.money.noteCustody;
	const liability = m.bank.noteLiability;
	const gold = m.money.total();
	const steps = Math.ceil((LOAN_TERM_SECONDS + LOAN_GRACE_SECONDS + 1) / ECONOMY_DT);
	for (let n = 0; n < steps && !m.bank.defaulted[o]; n++) {
		m.ticks++;
		m.bank.step();
	}
	assert.equal(m.bank.defaulted[o], 1, 'defaulted after the grace period');
	assert.equal(m.bank.defaults, 1);
	close(m.bank.writtenOff, asset);
	close(m.money.noteCustody, held, 1e-9);
	assert.equal(m.bank.noteLiability, liability, 'the bank still owes every outstanding note');
	close(m.money.total(), gold, 1e-12);
	noteIdentity(m);
});

test('redemption drains the reserve, queues the rest, suspends new credit and resumes when gold returns', () => {
	const m = bareModel();
	m.creditOn = true;
	m.money.fundBank(0.5);
	const firm = economyIndex(10, 10);
	m.setActor(firm, ECONOMY_MINE);
	m.labor[firm] = 1;
	m.priceCoal[firm] = 2;
	const o = m.owners.ownerAt(firm);
	m.money.payOnEntry(firm, 1.5);
	// The borrowed notes are paid out as wages; return them to the borrower's wallet so it can redeem.
	const wageNotes = m.laborFlow.notes[firm];
	m.laborFlow.notes[firm] = 0;
	m.owners.notes[o] += wageNotes;
	const loan = m.bank.principal[o];
	assert.ok(loan > 0.5, 'holder covers the first redemption slice');

	const first = m.bank.redeemOwner(o, 999);
	assert.ok(Math.abs(first.fill - 0.5) < 1e-12, 'reserve fully drained at par');
	assert.ok(Math.abs(first.queued - (loan - 0.5)) < 1e-12, 'uncovered demand queues with the holder');
	assert.ok(m.bank.reserve <= m.bank.eps(), 'reserve empty');
	assert.equal(m.bank.isSuspended(), true, 'suspension visible while notes are out');
	noteIdentity(m);

	// A second owner cannot get credit while suspended. Place it in a different owner region
	// (regions are OWNER_REGION cells wide) so it binds a distinct owner.
	const firm2 = economyIndex(24, 8);
	assert.ok(m.setActor(firm2, ECONOMY_MINE), 'second firm placed');
	const o2 = m.owners.ownerAt(firm2);
	assert.notEqual(o2, o);
	assert.equal(m.bank.request(o2, 1, 0), 0, 'issuance refused while suspended');
	assert.ok(m.bank.refusals >= 1);

	// Further redemption with an empty reserve only queues.
	const second = m.bank.redeemOwner(o, 1);
	assert.equal(second.fill, 0);
	assert.ok(second.queued > 0, 'demand queues behind the run');
	assert.ok(m.bank.queuedNotes() > 0);
	noteIdentity(m);

	// Gold returns: the queue drains, suspension lifts and issuance works again.
	m.money.fundBank(10);
	assert.equal(m.bank.isSuspended(), false, 'suspension lifts once the reserve is back');
	assert.ok(m.bank.queuedNotes() <= m.bank.eps(), 'queue drained or voided against spent notes');
	noteIdentity(m);
	const granted = m.bank.request(o2, 1, 0);
	assert.ok(granted > 0, 'issuance resumes after the run clears');
	noteIdentity(m);
	assert.ok(conserved(m) < 1e-9);
});

test('the credit switch only falls once every note is settled', () => {
	const m = bareModel();
	m.creditOn = true;
	m.money.fundBank(10);
	const firm = economyIndex(10, 10);
	m.setActor(firm, ECONOMY_MINE);
	m.labor[firm] = 1;
	m.priceCoal[firm] = 2;
	const o = m.owners.ownerAt(firm);
	m.money.payOnEntry(firm, 0.5);
	assert.equal(m.bank.notesSettled(), false, 'an open note loan blocks the stop');

	// The borrower returns its notes (wage flow → owner wallet) plus a little cash for accrued interest;
	// the bank retires the notes against principal and takes the interest leg in gold.
	const wageNotes = m.laborFlow.notes[firm];
	m.laborFlow.notes[firm] = 0;
	m.owners.notes[o] += wageNotes;
	m.owners.cash[o] += 1;
	m.bank.service(o, m.owners.cash[o]);
	assert.equal(m.bank.principal[o], 0, 'loan cleared');
	assert.equal(m.bank.noteLiability, 0, 'borrower repaid in notes; nothing else holds any');
	assert.equal(m.owners.notes[o], 0);
	assert.equal(m.bank.notesSettled(), true, 'settled: the switch may fall');
	noteIdentity(m);
});

test('selective consent: a Rich town rejects the issuer\u2019s notes while a Cheap town accepts', () => {
	const m = bareModel();
	m.creditOn = true;
	m.currencies.setConsentMode(CONSENT_SELECTIVE);
	m.currencies.charter('Bank A');
	const cheap = economyIndex(10, 10), rich = economyIndex(20, 20);
	m.setActor(cheap, ECONOMY_TOWN);
	m.setActor(rich, ECONOMY_TOWN);
	m.currencies.stampTown(cheap);
	m.currencies.stampTown(rich);
	assert.equal(m.currencies.townAccepts(0, cheap), true, 'Cheap town accepts');
	// Fabricate a Rich classification: the town policy uses a per-cell wealth class, so stamp and class
	// independently and confirm the gate reads the class, not the stamp.
	m.wealthClass[rich] = WEALTH_RICH;
	assert.equal(m.currencies.townAccepts(0, rich), false, 'Rich town rejects notes in selective mode');
	// In all-accept mode the Rich town takes paper again (only suspension vetoes it there).
	m.currencies.setConsentMode(CONSENT_ALL);
	assert.equal(m.currencies.townAccepts(0, rich), true, 'all-accept mode keeps the Rich town open');
	noteIdentity(m);
});

test('a town that stopped accepting notes pays its purchase bills in gold only', () => {
	const m = bareModel();
	m.creditOn = true;
	m.money.fundBank(10);
	// Issue real bank notes into the town's purse through a borrower's wage flow so the ledger partitions.
	const firm = economyIndex(5, 5);
	m.setActor(firm, ECONOMY_MINE);
	m.labor[firm] = 1;
	m.priceCoal[firm] = 2;
	const o = m.owners.ownerAt(firm);
	m.money.payOnEntry(firm, 2);
	const issued = m.bank.noteIssued;
	assert.ok(issued > 0, 'the bank issued notes');
	const town = economyIndex(10, 10);
	m.setActor(town, ECONOMY_TOWN);
	m.currencies.stampTown(town);
	assert.equal(m.currencies.townAcceptsNotes(town), true);
	// The town holds the issued notes but refuses paper: payOwed must spend gold, not notes.
	// Move the firm's wage notes into the town's purse (no new issuance) so the ledger still partitions.
	const wageNotes = m.laborFlow.notes[firm];
	m.laborFlow.notes[firm] = 0;
	m.money.notePurse[town] = wageNotes;
	m.currencies.setConsentMode(CONSENT_SELECTIVE);
	m.wealthClass[town] = WEALTH_RICH;
	assert.equal(m.currencies.townAcceptsNotes(town), false);
	m.money.purse[town] = 2;
	m.money.streams[PAY_WOOD].owed[town] = 2;
	m.money.payOwed(town);
	close(m.money.notePurse[town], wageNotes, 1e-12);
	close(m.money.streams[PAY_WOOD].owed[town], 0);
	close(m.money.purse[town], 0);
	noteIdentity(m);
});

test('the reference economy with credit on keeps both ledgers exact for 150 s', () => {
	const m = new PriceEconomy();
	m.creditOn = true;
	let engaged = false;
	for (let t = 0; t < 150; t += 10) {
		run(m, 10);
		assert.ok(conserved(m) < 1e-6, `gold identity at ${t}s`);
		noteIdentity(m);
		assert.ok(Number.isFinite(m.money.total()) && Number.isFinite(m.money.noteTotal()), `finite ledgers at ${t}s`);
		if (m.bank.noteIssued > 0) engaged = true;
	}
	assert.ok(engaged, 'owners actually borrowed notes during the run');
});
