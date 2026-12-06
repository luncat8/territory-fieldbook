// owns: particle money engine gates — gold/note conservation, owner identity stability, strategy lending,
// F1/F3 lifecycle and no-minting, ported from the particle lab's conservation and identity suites (M.10 Phase B).
// run: node --test experiments/mape_particle_money.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
const context = vm.createContext({});
for (const [, file] of fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)) {
	vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
}

const run = code => vm.runInContext(code, context);
const near = (a, b, eps = 1e-7) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// One shared world: the default boot already runs the particle engine (M.10 Phase B default flip).
run('main.setup(20261206)');

const advance = seconds => run(`for (let t = 0; t < Math.round(${seconds} / SIM_STEP_SEC); t++) main.step(SIM_STEP_SEC);`);

// Manual reseeds stand in for a fresh boot; the shared money counters reset with the engine books.
const reseed = credit => run(`mapeMoneyReset(); mapeGoldReset(); mapeKernelReset(); mapeKernel.creditOn = ${credit}; mapeKernelFinishSetup();`);

function ledgerSnapshot() {
	return {
		residual: run('mapeMoneyResidual()'),
		total: run('mapeKernelTotal()'),
		noteDrift0: run('mapeKernelNoteDrift(0)'),
		noteDrift1: run('mapeKernel.issuers > 1 ? mapeKernelNoteDrift(1) : 0'),
		owners: run('Array.from(mapeKernel.ownerCash).slice(0, mapeKernel.count)'),
		factoryOwners: run('Array.from(mapeKernel.factoryOwner)'),
		mineOwners: run('Array.from(mapeKernel.mineOwner)')
	};
}

test('scenario gold equals one gram per worker across bank, owner, town and wallet buckets', () => {
	const pop = run('mape.totalPop');
	near(run('mapeKernel.seeded'), pop * 1);
	near(run('mapeMoney.initial'), pop * 1);
	near(run('mapeKernelTotal()'), pop * 1, 1e-6);
});

test('no placement mints: the ledger total is stable across ticks with no external flow', () => {
	advance(120);
	const before = run('mapeKernelTotal()');
	advance(120);
	near(run('mapeKernelTotal()'), before, 1e-6);
	near(run('mapeMoneyResidual()'), 0, 1e-6);
});

test('facilities keep stable owners across ticks and closures never drop owner gold', () => {
	advance(60);
	const snap = ledgerSnapshot();
	advance(30);
	const again = ledgerSnapshot();
	assert.deepEqual(again.factoryOwners, snap.factoryOwners);
	assert.deepEqual(again.mineOwners, snap.mineOwners);
	// Close and reopen one factory: the owner account survives untouched (M.7 O2 gate).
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
	// The display fields (mape.money, pay) refresh on the next write-interface pass, so the
	// residual identity is checked on stepped frames only.
	advance(1);
	near(run('mapeMoneyResidual()'), 0, 1e-6);
	advance(60);
	near(run('mapeMoneyResidual()'), 0, 1e-6);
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
	// A fresh scene, credit off: working capital comes from the bank reserve (plan M.4 sequencing).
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
	run('mapeKernel.creditOn = true');
	advance(2);
	assert.equal(run('mapeKernel.bankA.noteIssued'), 0, 'the switch itself issues nothing');
	near(run('mapeKernelTotal()'), gold0, 1e-6);
	advance(60);
	near(run('mapeMoneyResidual()'), 0, 1e-6);
});
