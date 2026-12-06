// owns: money gates — ledger conservation across engines, purchase and wage payment flow, price spread,
// purse-backed demand and player-trade settlement
// run: node experiments/mape_money.js

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const [, file] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
	vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}
const run = code => vm.runInThisContext(code);

let failures = 0;
function check(name, ok) {
	console.log('check_' + name + '=' + (ok ? 'pass' : 'FAIL'));
	if (!ok) failures++;
}

run(`
function moneyAdvance(seconds) {
	for (let k = 0, count = Math.round(seconds / SIM_STEP_SEC); k < count; k++) main.step(SIM_STEP_SEC);
}
function moneySample() {
	const n = world.n;
	let towns = 0, townCash = 0, siteCash = 0, broke = 0;
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		towns++;
		townCash += mape.money[i];
		if (mapeMoneyBuy(i) < 0.99) broke++;
	}
	for (let i = 0; i < n; i++) {
		if (!mapeIsIndustry(i)) continue;
		siteCash += mape.money[i];
	}
	let lo = Infinity, hi = 0;
	const price = mapeMoney.priceView[MAPE_RES.GOODS];
	for (let i = 0; i < n; i++) {
		if (world.terrain[i] === TERRAIN.WATER) continue;
		const r = price[i] / MAPE_PRICE_BASE[MAPE_RES.GOODS];
		if (r < lo) lo = r;
		if (r > hi) hi = r;
	}
	let buyPay = 0, wagePay = 0;
	for (let p = 0; p < n; p++) {
		buyPay += mapeMoney.pay[p];
		wagePay += mapeMoney.pay[n + p];
	}
	// The particle kernel sweeps site purses into owner accounts, so site wealth sits with the owners.
	let ownerCash = 0;
	for (let o = 1; o < mapeKernel.count; o++) ownerCash += mapeKernel.ownerCash[o];
	return { towns, townCash, siteCash, ownerCash, broke, lo, hi, buyPay, wagePay, total: mapeMoneyTotal(), transit: mapeMoneyTransit(),
		residual: mapeMoneyResidual(), pop: mape.totalPop };
}
`);

function line(engine, t, s) {
	console.log('engine=' + engine + ' t=' + t + ' money=' + s.total.toFixed(0) + ' town_cash=' + s.townCash.toFixed(0) +
		' site_cash=' + (s.siteCash + s.ownerCash).toFixed(0) + ' transit=' + s.transit.toFixed(1) + ' short_purse_towns=' + s.broke + '/' + s.towns +
		' goods_price_lo=' + s.lo.toFixed(2) + ' goods_price_hi=' + s.hi.toFixed(2) +
		' buy_pay=' + s.buyPay.toFixed(2) + ' wage_pay=' + s.wagePay.toFixed(2) +
		' pop=' + s.pop.toFixed(0) + ' residual=' + s.residual.toExponential(1));
}

// Both live money engines ride the same per-cell books: the gold substrate and the particle kernel
// (M.10 Phase B default) must each conserve the ledger, move payments and spread prices.
for (const [name, code] of [['particle', ''], ['gold', `mape.moneyEngine = 'gold'; main.setup(START_SEED);`]]) {
	run(code || `main.setup(START_SEED);`);
	const start = run('moneySample()');
	line(name, 0, start);
	let last = start, sawBuy = false, sawWage = false, worstResidual = 0;
	for (let t = 60; t <= 180; t += 60) {
		run('moneyAdvance(60)');
		last = run('moneySample()');
		line(name, t, last);
		sawBuy = sawBuy || last.buyPay > 0;
		sawWage = sawWage || last.wagePay > 0;
		worstResidual = Math.max(worstResidual, Math.abs(last.residual) / Math.max(1, last.total));
	}
	check(name + '_ledger_conserved', worstResidual < 1e-9);
	check(name + '_purchases_flow', sawBuy);
	check(name + '_wages_flow', sawWage);
	check(name + '_sites_hold_cash', last.siteCash + last.ownerCash > 0);
	check(name + '_prices_spread', last.hi > 2 * last.lo);
}

// Demand is backed by spendable cash: an empty purse throttles the buy pull, a rich one saturates it.
const purse = run(`(function () {
	const i = mape.settleCells[0];
	mapeGold.purse[i] = 0; mapeGold.workerPurse[i] = 0;
	moneyAdvance(0.5);
	const poor = mapeMoneyBuy(i);
	mapeGold.purse[i] = 1e6;
	moneyAdvance(0.5);
	return { poor, rich: mapeMoneyBuy(i) };
})()`);
console.log('purse_poor=' + purse.poor.toFixed(2) + ' purse_rich=' + purse.rich.toFixed(2));
check('purse_backs_demand', purse.poor < 0.5 && purse.rich === 1);

const trade = run(`(function () {
	const i = mape.settleCells[0];
	economy.inventory[RES.ORE] = 5;
	moneyAdvance(0.5);
	const before = mapeMoneyResidual();
	const revenue = mapeSell(RES.ORE, i);
	moneyAdvance(0.5);
	return { revenue, drift: Math.abs(mapeMoneyResidual() - before) };
})()`);
console.log('trade_revenue=' + trade.revenue.toFixed(2) + ' trade_drift=' + trade.drift.toExponential(1));
check('player_trade_ledgered', trade.revenue > 0 && trade.drift < 1e-6);

console.log('money_failures=' + failures);
process.exitCode = failures ? 1 : 0;
