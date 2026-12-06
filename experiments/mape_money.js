// owns: money gates — shared-kernel ledger conservation across boot, player trade and multi-minute runs,
// payment flows, price spread and purse-backed demand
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
	return { towns, townCash, siteCash, ownerCash, broke, lo, hi, buyPay, wagePay, carried: mapeWalletTotal(0), walletPaid: mapeWallet.paid, total: mapeMoneyTotal(), transit: mapeMoneyTransit(),
		residual: mapeMoneyResidual(), pop: mape.totalPop };
}
`);

function line(t, s) {
	console.log('t=' + t + ' money=' + s.total.toFixed(0) + ' town_cash=' + s.townCash.toFixed(0) +
		' site_cash=' + (s.siteCash + s.ownerCash).toFixed(0) + ' transit=' + s.transit.toFixed(1) + ' short_purse_towns=' + s.broke + '/' + s.towns +
		' goods_price_lo=' + s.lo.toFixed(2) + ' goods_price_hi=' + s.hi.toFixed(2) +
		' buy_pay=' + s.buyPay.toFixed(2) + ' wage_pay=' + s.wagePay.toFixed(2) + ' carried=' + s.carried.toFixed(2) +
		' pop=' + s.pop.toFixed(0) + ' residual=' + s.residual.toExponential(1));
}

run('main.setup(START_SEED);');
const start = run('moneySample()');
line(0, start);
let last = start, sawBuy = false, sawWage = false, worstResidual = Math.abs(start.residual), residual120 = Infinity;
for (let t = 60; t <= 180; t += 60) {
	run('moneyAdvance(60)');
	last = run('moneySample()');
	line(t, last);
	if (t === 120) residual120 = Math.abs(last.residual);
	sawBuy = sawBuy || last.buyPay > 0;
	// Diffusion workers take pay into carried wallets on site; only crewless wages ride the coin stream.
	sawWage = sawWage || last.wagePay > 0 || last.walletPaid > 0;
	worstResidual = Math.max(worstResidual, Math.abs(last.residual));
}
check('boot_ledger_conserved', Math.abs(start.residual) <= 1e-9);
check('run_120s_ledger_conserved', residual120 <= 1e-9);
check('ledger_conserved', worstResidual <= 1e-9);
check('purchases_flow', sawBuy);
check('wages_flow', sawWage);
check('sites_hold_cash', last.siteCash + last.ownerCash > 0);
check('prices_spread', last.hi > 2 * last.lo);

const trade = run(`(function () {
	const i = mape.settleCells[0];
	economy.inventory[RES.ORE] = 5;
	const revenue = mapeSell(RES.ORE, i);
	const afterSell = Math.abs(mapeMoneyResidual());
	mapeProduceStock(MAPE_RES.GOODS, i, 2);
	const cost = mapeBuySupplies(i, 5);
	const afterBuy = Math.abs(mapeMoneyResidual());
	const hired = mapeRecruit(i, 12);
	const afterHire = Math.abs(mapeMoneyResidual());
	moneyAdvance(0.5);
	const afterStep = Math.abs(mapeMoneyResidual());
	return { revenue, cost, hired, worst: Math.max(afterSell, afterBuy, afterHire, afterStep) };
})()`);
console.log('trade_revenue=' + trade.revenue.toFixed(2) + ' trade_cost=' + trade.cost.toFixed(2) + ' trade_residual=' + trade.worst.toExponential(1));
check('player_trade_ledgered', trade.revenue > 0 && trade.cost > 0 && trade.hired && trade.worst <= 1e-9);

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

console.log('money_failures=' + failures);
process.exitCode = failures ? 1 : 0;
