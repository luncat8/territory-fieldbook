// owns: particle money engine gates — gold/note conservation, owner identity stability, strategy lending,
// exact-0g bootstrap, [g] scale invariance, live issuer/credit run-off and SoA redemption queue (M.10 Phase B).
// run: node --test experiments/mape_particle_money.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
for (const [, file] of fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)) {
	vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}

const run = code => vm.runInThisContext(code);
const near = (a, b, eps = 1e-7) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// One shared world: the default boot already runs the particle engine (M.10 Phase B default flip).
run('main.setup(20261206)');

const advance = seconds => run(`for (let t = 0; t < Math.round(${seconds} / SIM_STEP_SEC); t++) main.step(SIM_STEP_SEC);`);

// Manual reseeds stand in for a fresh boot; the shared money counters reset with the engine books.
const reseed = credit => run(`mapeMoneyReset(); mapeGoldReset(); mapeKernelReset(); mapeKernel.creditOn = ${credit}; mapeKernelFinishSetup();`);
const reseedGold = (gold, credit) => run(`mapeMoneyReset(); mapeGoldReset(); mapeKernelReset(); mapeKernel.startGoldPerWorker = ${gold}; mapeKernel.creditOn = ${credit}; mapeKernelFinishSetup();`);

function ledgerSnapshot() {
	return {
		residual: run('mapeMoneyResidual()'),
		total: run('mapeKernelTotal()'),
		noteDrift0: run('mapeKernelNoteDrift(0)'),
		noteDrift1: run('mapeKernelSlotCount() > 1 ? mapeKernelNoteDrift(1) : 0'),
		owners: run('Array.from(mapeKernel.ownerCash).slice(0, mapeKernel.count)'),
		factoryOwners: run('Array.from(mapeKernel.factoryOwner)'),
		mineOwners: run('Array.from(mapeKernel.mineOwner)')
	};
}

test('scenario gold equals one gram per worker across bank, owner, town and wallet buckets', () => {
	const pop = run('mape.totalPop');
	assert.equal(run('mapeKernelHasOwners() && mapeKernelHasNotes()'), true);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	near(run('mapeKernel.seeded'), pop * 1);
	near(run('mapeMoney.initial'), pop * 1);
	near(run('mapeKernelTotal()'), pop * 1, 1e-6);
});

test('no placement mints: the ledger total is stable across ticks with no external flow', () => {
	advance(120);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	const before = run('mapeKernelTotal()');
	advance(120);
	near(run('mapeKernelTotal()'), before, 1e-6);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
});

test('facilities keep stable owners across ticks and closures never drop owner gold', () => {
	advance(60);
	const snap = ledgerSnapshot();
	advance(30);
	const again = ledgerSnapshot();
	assert.deepEqual(again.factoryOwners, snap.factoryOwners);
	assert.deepEqual(again.mineOwners, snap.mineOwners);
	const count = run('mape.factoryCount');
	run(`mape.factoryState[${count - 1}] = MAPE_FACTORY_STATE.GONE; mapeGoldSyncActors();`);
	const owner = run(`mapeKernel.factoryOwner[${count - 1}]`);
	const cashAfterClose = run(`mapeKernel.ownerCash[${owner}]`);
	run(`mape.factoryState[${count - 1}] = MAPE_FACTORY_STATE.ACTIVE; mapeGoldSyncActors();`);
	advance(2);
	assert.equal(run(`mapeKernel.factoryOwner[${count - 1}]`), owner, 'rebuilt facility keeps its owner');
	assert.ok(run(`mapeKernel.ownerCash[${owner}]`) >= cashAfterClose - 1e-9, 'closure does not drain the owner');
	advance(60);
	near(run('mapeMoneyResidual()'), 0, 1e-6);
});

test('player trade settles against the books: selling and buying keep the residual at zero', () => {
	const i = run('mape.settleCells[0]');
	run(`economy.inventory[RES.ORE] = 5; mapeSell(RES.ORE, ${i});`);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	advance(1);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	run(`mapeProduceStock(MAPE_RES.GOODS, ${i}, 2); mapeBuySupplies(${i}, 5);`);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	advance(60);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
});

test('strategy characters differ in rate and cover and an unknown id falls back to steady', () => {
	const table = run('KERNEL_STRATEGIES');
	assert.ok(table.bold.rate < table.steady.rate && table.steady.rate < table.cautious.rate);
	assert.ok(table.bold.cover > table.steady.cover && table.steady.cover > table.cautious.cover);
	run('mapeKernelSetStrategies(["nonsense", "bold"])');
	assert.equal(run('mapeKernel.bankA.strategy'), 'steady');
	assert.equal(run('mapeKernel.bankB.strategy'), 'bold');
	run('mapeKernelSetStrategies(["steady", "cautious"])');
});

test('owners borrow from their own bank only and two issuers get distinct strategies', () => {
	run('mapeMoneyReset(); mapeGoldReset(); mapeKernelReset(); mapeKernel.issuers = 2; mapeKernelSetStrategies(["bold", "cautious"]); mapeKernelFinishSetup();');
	assert.notEqual(run('mapeKernel.bankA.strategy'), run('mapeKernel.bankB.strategy'));
	const slots = new Set();
	for (let o = 1; o < run('mapeKernel.count'); o++) slots.add(run(`mapeKernel.ownerBank[${o}]`));
	assert.ok(slots.has(0) && slots.has(1), 'owners split across both banks');
	run('mapeKernel.issuers = 1; mapeKernelFinishSetup();');
});

test('F1 gold lending: revenue-backed working capital draws the reserve and services debt', () => {
	reseed(false);
	const reserve0 = run('mapeKernel.bankA.reserve');
	advance(120);
	assert.ok(run('mapeKernel.bankA.interest') > 0, 'service accrues the declared rate');
	assert.ok(run('mapeKernel.bankA.reserve') < reserve0 || run('mapeKernel.bankA.repaid') > 0, 'loans move gold');
	near(run('mapeMoneyResidual()'), 0, 1e-6);
	near(run('mapeKernelNoteDrift(0)'), 0, 1e-9);
});

test('F3 credit notes: issuance adds notes never gold, circulation conserves per issuer', () => {
	reseed(true);
	run('mapeKernelSetStrategies(["bold", "steady"])');
	const gold0 = run('mapeKernelTotal()');
	let sawNotes = false;
	for (let block = 0; block < 4; block++) {
		advance(30);
		sawNotes = sawNotes || run('mapeKernel.bankA.noteIssued') > 1e-6;
		near(run('mapeKernelNoteDrift(0)'), 0, 1e-9);
		near(run('mapeMoneyResidual()'), 0, 1e-6);
	}
	assert.ok(sawNotes, 'revenue-short owners issue credit notes');
	near(run('mapeKernelTotal()'), gold0, 1e-6);
	assert.ok(run('mapeKernel.bankA.noteIssued') >= run('mapeKernel.bankA.noteRetired'), 'notes outstanding never negative');
});

test('credit-off towns never hold notes; enabling credit mid-run mints nothing', () => {
	reseed(false);
	advance(10);
	assert.equal(run('mapeKernel.bankA.noteIssued'), 0);
	const gold0 = run('mapeKernelTotal()');
	run('mapeKernelSetCredit(true)');
	advance(2);
	assert.equal(run('mapeKernel.bankA.noteIssued'), 0, 'the switch itself issues nothing');
	near(run('mapeKernelTotal()'), gold0, 1e-6);
	advance(60);
	near(run('mapeMoneyResidual()'), 0, 1e-6);
});

test('bootstrap stage separates behavior: expansion terms override the assigned character', () => {
	reseedGold(0, false);
	assert.equal(run('mapeKernel.stage'), 'bootstrap', 'an untouched zero-gold scene is bootstrap');
	assert.equal(run('mapeKernelTerms(mapeKernel.bankA)'), run('KERNEL_STRATEGIES.bold'), 'expansion terms regardless of the assigned character');
	run('mapeKernelSetStrategies(["cautious", "steady"])');
	assert.equal(run('mapeKernelTerms(mapeKernel.bankA)'), run('KERNEL_STRATEGIES.bold'), 'the override is stage behavior, not a character');
	assert.ok(run('mapeKernelLedger()').includes('stage bootstrap'), 'the ledger names the stage');
	run('(function () { mapeGold.purse[mape.settleCells[0]] += 100; mapeMoney.initial += 100; })()');
	advance(1);
	near(run('mapeMoneyResidual()'), 0, 1e-6);
	assert.equal(run('mapeKernel.stage'), 'working', 'a working-economy stage follows monetized gold');
	assert.equal(run('mapeKernelTerms(mapeKernel.bankA)'), run('KERNEL_STRATEGIES.cautious'), 'the working economy judges the assigned character');
});

test('bootstrap credit lends against the cost horizon and pins contract terms', () => {
	reseedGold(0, true);
	const made = run('(function () { const owner = mapeKernelCreateOwner(); return { owner, amount: mapeKernelBankRequest(mapeKernel.bankA, owner, 0.5, mapeKernel.now) }; })()');
	near(made.amount, 0.5 * run('KERNEL_STRATEGIES.bold.cover'), 1e-9);
	assert.equal(run(`mapeKernel.bankA.rateOrig[${made.owner}]`), run('KERNEL_STRATEGIES.bold.rate'), 'the boot loan pins the expansion rate');
	assert.equal(run(`mapeKernel.bankA.coverOrig[${made.owner}]`), run('KERNEL_STRATEGIES.bold.cover'), 'the boot loan pins the expansion cover');
	assert.equal(run(`mapeKernel.bankA.termOrig[${made.owner}]`), run('KERNEL_LOAN_TERM'), 'the boot loan pins the loan term');
	assert.equal(run(`mapeKernel.bankA.graceOrig[${made.owner}]`), run('KERNEL_LOAN_GRACE'), 'the boot loan pins the grace window');
	assert.equal(run('mapeKernel.bankA.bootLoans'), 1);
	assert.ok(run('mapeKernel.bankA.noteIssued') > 0, 'bootstrap credit is F3 notes, never gold');
	near(run('mapeKernelTotal()'), 0, 1e-9);
	run(`for (let t = 0; t < Math.round(1 / SIM_STEP_SEC); t++) mapeKernelBankService(mapeKernel.bankA, ${made.owner}, SIM_STEP_SEC);`);
	const rate = run('KERNEL_STRATEGIES.bold.rate');
	const interest = run('mapeKernel.bankA.interest');
	assert.ok(interest > 0.95 * 18 * rate && interest <= 18 * rate + 1e-9, 'accrual rides the pinned expansion rate');
	advance(1);
	near(run('mapeKernelNoteDrift(0)'), 0, 1e-9);
	assert.equal(run('mapeKernelIsSuspended(mapeKernel.bankA)'), false, 'the convertibility window never manufactures suspension demand');
});

test('exact-0 g game bootstrap discovers unit-relative prices and circulates F3 notes while 0 g credit-off stays idle', () => {
	reseedGold(0, false);
	advance(30);
	assert.equal(run('mapeKernel.bankA.loans'), 0, '0 g credit-off originates no loans');
	assert.equal(run('mapeKernel.bankA.noteIssued'), 0, '0 g credit-off issues no notes');
	near(run('mapeKernelTotal()'), 0, 1e-9);

	reseedGold(0, true);
	advance(90);
	const settle0 = run('mape.settleCells[0]');
	assert.ok(run(`mapeGold.priceGoods[${settle0}]`) > 0, '0 g credit-on discovers positive goods bids');
	assert.ok(run('mapeKernel.bankA.bootLoans') > 0, '0 g credit-on originates bootstrap F3 loans');
	assert.ok(run('mapeKernel.noteWages') > 0, '0 g credit-on pays workforce wages in notes');
	assert.ok(run('mapeKernel.noteBills') > 0, '0 g credit-on settles town/input bills in notes');
	near(run('mapeKernelTotal()'), 0, 1e-9);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
	near(run('mapeKernelNoteDrift(0)'), 0, 1e-9);
});

test('nominal loan gates and debt caps scale across 0.05 g, 1 g and 10 g scenarios', () => {
	for (const gpw of [0.05, 1, 10]) {
		reseedGold(gpw, true);
		near(run('mapeMoneyUnitScale()'), gpw, 1e-9);
		advance(90);
		assert.ok(run('mapeKernel.bankA.loans') > 0, `${gpw} g/worker originates working capital`);
		assert.ok(run('mapeKernel.noteWages') > 0, `${gpw} g/worker pays note wages`);
		near(run('mapeMoneyResidual()'), 0, 1e-6 * Math.max(1, gpw));
		near(run('mapeKernelNoteDrift(0)'), 0, 1e-8 * Math.max(1, gpw));
	}
});

test('originated contract terms survive live strategy and 1<->2 issuer switches without minting', () => {
	reseedGold(1, true);
	run('mapeKernelSetStrategies(["bold", "cautious"])');
	advance(60);
	const gold0 = run('mapeKernelTotal()');
	const snapLoanA = () => run('(function () { const b = mapeKernel.bankA, out = {}; for (let o = 1; o < mapeKernel.count; o++) if (b.principal[o] > 0) out[o] = [b.rateOrig[o], b.coverOrig[o], b.termOrig[o], b.graceOrig[o]]; return JSON.stringify(out); })()');
	const beforeA = snapLoanA();
	assert.notEqual(beforeA, '{}', 'open loans exist on bankA');
	run('mapeKernelSetStrategies(["cautious", "steady"])');
	assert.equal(snapLoanA(), beforeA, 'strategy swap leaves open contracts untouched');

	run('mapeKernelSetIssuers(2)');
	near(run('mapeKernelTotal()'), gold0, 1e-6);
	assert.equal(snapLoanA(), beforeA, '1->2 issuer split leaves open bankA contracts untouched');
	assert.ok(run('mapeKernel.bankB.reserve') > 0, 'uncommitted reserve splits to bankB');

	const bLoan = run('(function () { const o = mapeKernelCreateOwner(0, 1); mapeKernel.receiptsRate[o] = 10; return { o, amt: mapeKernelBankRequest(mapeKernel.bankB, o, 1, mapeKernel.now), rate: mapeKernel.bankB.rateOrig[o] }; })()');
	assert.ok(bLoan.amt > 0, 'bankB originates a loan under 2-issuer mode');
	run('mapeKernelSetIssuers(1)');
	assert.equal(run('mapeKernelSlotCount()'), 2, 'bankB stays in run-off while its loan/notes remain open');
	assert.equal(run(`mapeKernel.bankB.rateOrig[${bLoan.o}]`), bLoan.rate, '2->1 switch preserves open bankB contract rate');
	near(run('mapeKernelTotal()'), gold0, 1e-6);
	near(run('mapeKernelNoteDrift(0)'), 0, 1e-9);
	near(run('mapeKernelNoteDrift(1)'), 0, 1e-9);
});

test('SoA redemption queue suspends lending on shortfall and clears after partial-fill recovery', () => {
	reseedGold(1, true);
	const gold0 = run('mapeKernelTotal()');
	const setup = run(`(function () {
		const b = mapeKernel.bankA;
		const moved = b.reserve - 4;
		mapeKernel.custodyGold += moved;
		b.reserve = 4;
		const o = mapeKernelCreateOwner(0, 0);
		mapeKernel.ownerNotes[0][o] = 10;
		b.noteIssued += 10;
		b.noteLiability += 10;
		const filled = mapeKernelRedeem(b, 0, o, 10);
		return { o, filled, qCount: b.qCount, qAmt: b.qAmt[0], suspended: mapeKernelIsSuspended(b) };
	})()`);
	near(setup.filled, 4, 1e-9);
	assert.equal(setup.qCount, 1);
	near(setup.qAmt, 6, 1e-9);
	assert.equal(setup.suspended, true, 'uncovered redemption suspends the issuer');

	const blocked = run('(function () { const o2 = mapeKernelCreateOwner(0, 0); mapeKernel.receiptsRate[o2] = 20; return mapeKernelBankRequest(mapeKernel.bankA, o2, 1, mapeKernel.now); })()');
	assert.equal(blocked, 0, 'suspended issuer refuses new loans');

	const partial = run(`(function () {
		const b = mapeKernel.bankA;
		mapeKernel.custodyGold -= 2.5;
		b.reserve += 2.5;
		mapeKernelDrainQueue(b);
		return { qCount: b.qCount, qAmt: b.qAmt[0], suspended: mapeKernelIsSuspended(b) };
	})()`);
	assert.equal(partial.qCount, 1, 'partial refill keeps remaining claim queued');
	near(partial.qAmt, 3.5, 1e-9);
	assert.equal(partial.suspended, true);

	const cleared = run(`(function () {
		const b = mapeKernel.bankA;
		mapeKernel.custodyGold -= 5;
		b.reserve += 5;
		mapeKernelDrainQueue(b);
		return { qCount: b.qCount, suspended: mapeKernelIsSuspended(b), reserve: b.reserve };
	})()`);
	assert.equal(cleared.qCount, 0, 'full refill clears the SoA queue');
	assert.equal(cleared.suspended, false);
	near(cleared.reserve, 1.5, 1e-9);
	near(run('mapeKernelTotal()'), gold0, 1e-6);
	near(run('mapeKernelNoteDrift(0)'), 0, 1e-9);
});

test('M.3 creditStop drains outstanding notes before disabling credit and prefs survive denied storage', () => {
	reseedGold(1, true);
	run('(function () { const o = mapeKernelCreateOwner(0, 0); mapeKernel.receiptsRate[o] = 20; mapeKernelBankRequest(mapeKernel.bankA, o, 1, mapeKernel.now); mapeKernel.ownerCash[o] += 50; mapeKernel.custodyGold -= 50; })()');
	assert.ok(run('mapeKernelActiveNotes()') > 0, 'notes are outstanding');
	assert.equal(run('mapeKernelSetCredit(false)'), false, 'turning credit off enters creditStop run-off');
	assert.equal(run('mapeKernel.creditOn'), true);
	assert.equal(run('mapeKernel.creditStop'), true);

	const noteBefore = run('mapeKernel.bankA.noteIssued');
	advance(300);
	assert.equal(run('mapeKernel.bankA.noteIssued'), noteBefore, 'no new notes are issued during creditStop');
	assert.equal(run('mapeKernel.creditOn'), false, 'creditOn flips false once open note loans settle');
	assert.equal(run('mapeKernel.creditStop'), false);

	const saved = run(`(function () {
		const bag = {};
		globalThis.localStorage = { getItem: k => bag[k] || null, setItem: (k, v) => { bag[k] = v; } };
		mapeKernelSetIssuers(2);
		mapeKernelSetStrategies(['cautious', 'bold']);
		mapeKernelSetCredit(true);
		mapeKernelSavePrefs();
		mapeKernelSetIssuers(1);
		mapeKernelSetCredit(false);
		mapeKernel.prefsLoaded = false;
		mapeKernelLoadPrefs();
		const loaded = { issuers: mapeKernel.issuers, strategies: mapeKernel.strategies.slice(), creditOn: mapeKernel.creditOn };
		globalThis.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
		mapeKernelSavePrefs();
		mapeKernel.prefsLoaded = false;
		mapeKernelLoadPrefs();
		delete globalThis.localStorage;
		return loaded;
	})()`);
	assert.equal(saved.issuers, 2);
	assert.deepEqual(saved.strategies, ['cautious', 'bold']);
	assert.equal(saved.creditOn, true);

	run('mapeMoneyReset(); mapeGoldReset(); mapeKernelReset(); mapeKernelSetIssuers(1); mapeKernelSetCredit(false); mapeKernelFinishSetup();');
	assert.equal(run('mapeKernel.bankA.strategy'), 'steady');
	near(run('mapeKernel.bankA.capital'), run('mapeKernel.seeded * KERNEL_SHARES.bank'), 1e-9);
	near(run('mapeKernel.bankB.capital'), 0, 1e-9);
});

test('substrate, seed and trade consult kernel capabilities without moneyEngine string gates', () => {
	assert.equal(run('Object.hasOwn(mape, "moneyEngine")'), false);
	reseedGold(0, true);
	const cell = run('mape.settleCells[0]');
	const checkFallback = run(`(function () {
		const withNotes = mapeGoldTownCool(${cell}, 10);
		mapeKernel.ready = false;
		const withoutNotes = mapeGoldTownCool(${cell}, 10);
		const unitWithout = mapeMoneyUnitScale();
		const scratchIdx = 0;
		const prevMoney = mape.money[scratchIdx];
		mapePlaceSettlement(scratchIdx, 4, false);
		const seededWithoutOwners = mape.money[scratchIdx] === 4 * MAPE_MONEY_PER_POP;
		mape.pop[scratchIdx] = 0;
		mape.money[scratchIdx] = prevMoney;
		mapeKernel.ready = true;
		return { withNotes, withoutNotes, unitWithout, seededWithoutOwners };
	})()`);
	assert.equal(checkFallback.withNotes, 6, 'notes capability enables zero-gold credit discovery');
	assert.equal(checkFallback.withoutNotes, Infinity, 'disabling notes capability restores pure-gold cool');
	assert.equal(checkFallback.unitWithout, 1);
	assert.equal(checkFallback.seededWithoutOwners, true, 'absent owner capability falls back in placement');
	reseedGold(1, false);
	near(run('mapeMoneyResidual()'), 0, 1e-9);
});
