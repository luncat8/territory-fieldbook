// owns: E.4 companion wallet gates — on-site wage hand-off, mass-weighted advection and gas mixing,
// rest banking, resident-only taxation, dust remittance, note companions and worker-gold conservation
// run: node --test experiments/mape_wallets.test.js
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
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} != ${b}`);
const advance = seconds => run(`for (let t = 0; t < Math.round(${seconds} / SIM_STEP_SEC); t++) main.step(SIM_STEP_SEC);`);

run(`
function walletFrame() {
	const m = mapeMoney;
	return m.initial + m.minted + m.playerIn - m.playerOut - m.worn;
}
function walletBooks() {
	let cells = 0;
	for (let i = 0; i < world.n; i++) {
		cells += mapeGold.purse[i] + mapeGold.workerPurse[i] + mapeGold.coin[0][i] + mapeGold.coin[1][i] + mapeGold.coin[2][i] + mapeGold.coin[3][i];
	}
	return { cells, carried: mapeWalletTotal(0), banked: mapeKernelBanked() };
}
function walletCrewSite() {
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const i = mape.mineY[m] * world.size + mape.mineX[m];
		if (mape.wfFresh[i] > 1 && mape.wfDepleted[i] > 0.1) return i;
	}
	return -1;
}
function walletRichTown() {
	let best = mape.settleCells[0];
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		if (mapeGold.workerPurse[i] > mapeGold.workerPurse[best]) best = i;
	}
	return best;
}
function walletFlatFixture() {
	world.terrain.fill(TERRAIN.MEADOW);
	mape.wfFresh.fill(0);
	mape.wfDepleted.fill(0);
	mape.workforce.fill(0);
	mape.wfRestPull.fill(0);
	mapeWalletReset();
	mapeWallet.live[0] = 1;
	return { condR: new Float32Array(world.n).fill(1), condD: new Float32Array(world.n).fill(1) };
}
`);

test('E.4 gate: wallets + purses + coins + banked gold equal the seeded frame across 120 s', () => {
	run('main.setup(START_SEED)');
	assert.equal(run('mapeWalletOn()'), true, 'diffusion workers carry companion wallets');
	near(run('mapeWalletTotal(0)'), 0, 0, 'day one opens with savings at home, nothing carried');
	let sawCarried = false;
	for (let t = 0; t < 4; t++) {
		advance(30);
		const books = run('walletBooks()');
		sawCarried = sawCarried || books.carried > 0;
		near(books.cells + books.carried + books.banked, run('walletFrame()'), 1e-9, `partition at ${(t + 1) * 30} s`);
		near(run('mapeMoneyResidual()'), 0, 1e-9, `interface residual at ${(t + 1) * 30} s`);
	}
	assert.ok(sawCarried, 'workers carry pay between sites and towns');
	assert.ok(run('mapeWallet.paid') > 0 && run('mapeWallet.banked') > 0, 'wages are paid on site and banked at home');
	assert.ok(run('mapeWallet.banked') <= run('mapeWallet.paid') + run('mapeWalletTotal(0)'), 'nothing banked that was not paid');
	assert.match(run('mapeKernelLedger()'), /wallets resident [\d.]+ carried [\d.]+/);
});

test('wages land in the on-site crew wallets split by fresh and depleted share, not on the wage stream', () => {
	const site = run('walletCrewSite()');
	assert.ok(site >= 0, 'a staffed mine with a finished shift exists');
	const town = run('walletRichTown()');
	const before = run(`({ fresh: mapeWallet.fresh[0][${site}], depleted: mapeWallet.depleted[0][${site}], paid: mapeWallet.paid, residual: mapeMoneyResidual(), coin: mapeGold.coin[GOLD_PAY_WAGE][${site}] })`);
	const wage = 2 + before.coin;
	run(`mapeGold.workerPurse[${town}] -= 2; mapeGold.coin[GOLD_PAY_WAGE][${site}] += 2; mapeGoldPayCrew(${site});`);
	assert.equal(run(`mapeGold.coin[GOLD_PAY_WAGE][${site}]`), 0, 'the wage coin is taken by the crew');
	const after = run(`({ fresh: mapeWallet.fresh[0][${site}], depleted: mapeWallet.depleted[0][${site}], paid: mapeWallet.paid, share: mape.wfDepleted[${site}] / (mape.wfFresh[${site}] + mape.wfDepleted[${site}]) })`);
	near(after.fresh + after.depleted - before.fresh - before.depleted, wage, 1e-12, 'crew wallets gain the whole wage');
	near((after.depleted - before.depleted) / wage, after.share, 1e-12, 'depleted share of the wage');
	near(after.paid - before.paid, wage, 1e-12, 'paid tally');
	run(`mapeMoney.pay[world.n + ${site}] = 0; mape.money[${town}] -= 2;`);
	near(run('mapeMoneyResidual()'), before.residual, 1e-9, 'hand-off conserves gold');
});

test('rested workers bank their carried share with residents; tax reads resident wallets only', () => {
	const town = run('walletRichTown()');
	run(`mape.pop[${town}] = 10; mape.satCoal[${town}] = 1; mape.satGoods[${town}] = 1;`);
	const room = run(`mapeFluidFreeSpace(${town})`);
	assert.ok(room > 0, 'the town has room to rest workers');
	run(`mape.wfDepleted[${town}] = 4; mapeWallet.depleted[0][${town}] = 2; mapeWallet.live[0] = 1;`);
	const purse = run(`mapeGold.workerPurse[${town}]`);
	run(`mapeFluidRest(SIM_STEP_SEC, mape.wfDepleted, mape.wfFresh)`);
	const rested = 4 - run(`mape.wfDepleted[${town}]`);
	assert.ok(rested > 0, 'some depleted workers rest');
	near(run(`mapeGold.workerPurse[${town}]`) - purse, 2 * rested / 4, 1e-6, 'banked share equals the rested share');
	near(run(`mapeWallet.depleted[0][${town}]`), 2 * (1 - rested / 4), 1e-6, 'the rest keep carrying');

	const taxOnce = carried => run(`(() => {
		const keepPurse = mapeGold.purse[${town}], keepWallet = mapeGold.workerPurse[${town}], keepTaxes = mapeGold.taxes;
		mape.wfFresh[${town}] = 5;
		mapeWallet.fresh[0][${town}] = ${carried};
		mapeGoldCollectTax(${town}, SIM_STEP_SEC);
		const out = { tax: mapeGold.taxes - keepTaxes, carried: mapeWallet.fresh[0][${town}] };
		mapeGold.purse[${town}] = keepPurse; mapeGold.workerPurse[${town}] = keepWallet; mapeGold.taxes = keepTaxes;
		mapeWallet.fresh[0][${town}] = 0;
		return out;
	})()`);
	const home = taxOnce(0);
	const crossing = taxOnce(3);
	assert.ok(home.tax > 0, 'resident wallets are taxed');
	assert.equal(crossing.tax, home.tax, 'pay carried across the town mid-shift adds no tax');
	assert.equal(crossing.carried, 3, 'carried pay is untouched by the town');
});

test('advection and gas mixing move carried gold exactly with the workers', () => {
	run('main.setup(START_SEED)');
	const out = run(`(() => {
		const ones = walletFlatFixture();
		const size = world.size, a = 32 * size + 32;
		mape.wfFresh[a] = 10;
		mapeWallet.fresh[0][a] = 6;
		mape.workforce[a + 1] = 1;
		mape.workforce[a + size] = 0.5;
		mapeFluidAdvect(SIM_STEP_SEC, size, world.terrain, mape.workforce, mape.wfFresh, mape.wfFreshNext, ones);
		const freshRatio = [a, a + 1, a + size].map(i => mapeWallet.fresh[0][i] / mape.wfFresh[i]);
		const freshTotal = mapeWalletTotal(0);
		mape.wfFresh.fill(0);
		mapeWallet.fresh[0].fill(0);
		for (let d = -3; d <= 3; d++) {
			mape.wfDepleted[a + d] = 4 + d;
			mapeWallet.depleted[0][a + d] = 0.5 * (4 + d);
		}
		for (let k = 0; k < 200; k++) mapeFluidRestPull(SIM_STEP_SEC, size, world.terrain, ones);
		mape.wfRestPull[a + 8 * size] = 1;
		for (let k = 0; k < 40; k++) {
			mapeFluidAdvectDepleted(SIM_STEP_SEC, size, world.terrain, mape.wfDepleted, mape.wfDepletedNext, ones);
			mapeFluidDiffuse(SIM_STEP_SEC, size, world.terrain, mape.wfDepleted, mape.wfDepletedNext, ones);
		}
		let worst = 0, reached = 0;
		for (let i = 0; i < world.n; i++) {
			if (mape.wfDepleted[i] < 1e-3) continue;
			reached++;
			worst = Math.max(worst, Math.abs(mapeWallet.depleted[0][i] / mape.wfDepleted[i] - 0.5));
		}
		return { freshRatio, freshTotal, depletedTotal: mapeWalletTotal(0), worst, reached };
	})()`);
	for (const r of out.freshRatio) near(r, 0.6, 1e-6, 'fresh gold per worker');
	near(out.freshTotal, 6, 1e-12, 'advected gold conserved');
	near(out.depletedTotal, 14, 1e-12, 'mixed and returning gold conserved');
	assert.ok(out.reached > 7, 'the depleted blob spread');
	assert.ok(out.worst < 1e-5, `gold per depleted worker stays uniform (worst ${out.worst})`);
});

test('money on an emptied pool cell rides the wage stream home', () => {
	run('main.setup(START_SEED)');
	const i = run('(() => { for (let i = 0; i < world.n; i++) if (world.terrain[i] !== TERRAIN.WATER && mape.wfDepleted[i] === 0 && !mapeIsSettlement(i)) return i; return -1; })()');
	assert.ok(i >= 0);
	const town = run('walletRichTown()');
	const residual = run('mapeMoneyResidual()');
	run(`mapeGold.workerPurse[${town}] -= 1.5; mape.money[${town}] -= 1.5; mapeWallet.depleted[0][${i}] = 1.5; mapeWallet.live[0] = 1; mapeWalletSweep();`);
	assert.equal(run(`mapeWallet.depleted[0][${i}]`), 0);
	near(run(`mapeGold.coin[GOLD_PAY_WAGE][${i}]`), 1.5, 1e-12, 'remitted coin');
	near(run('mapeWallet.remitted'), 1.5, 1e-12, 'remit tally');
	near(run('mapeMoneyResidual()'), residual, 1e-9, 'remittance keeps the transit view in step');
});

test('note wages ride note companions and every issued note stays accounted', () => {
	run('main.setup(START_SEED)');
	run('mapeMoneyReset(); mapeGoldReset(); mapeKernelReset(); mapeKernel.startGoldPerWorker = 0; mapeKernel.creditOn = true; mapeKernelFinishSetup();');
	let carriedNotes = 0;
	for (let t = 0; t < 9; t++) {
		advance(10);
		carriedNotes = Math.max(carriedNotes, run('mapeWalletTotal(1)'));
		near(run('mapeKernelNoteDrift(0)'), 0, 1e-9, `note drift at ${(t + 1) * 10} s`);
	}
	assert.ok(run('mapeKernel.noteWages') > 0, 'firms pay note wages');
	assert.ok(carriedNotes > 0, 'workers carry note pay');
	near(run('mapeWalletTotal(0)'), 0, 1e-12, 'a 0 g frame carries no gold');
	near(run('mapeMoneyResidual()'), 0, 1e-9, 'gold residual');
});
