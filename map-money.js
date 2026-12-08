// owns: money — the shared money container, price-slot layout, unit scale and read/access helpers
// edit for: mapeMoney fields, price-slot constants, player-trade ledger crossing and residual reads

const MAPE_PAY = { BUY: 0, WAGE: 1 };
const MAPE_PRICE_SLOTS = 7;
// CO2 is never bought, so its slot carries the price of labour (per worker-second);
// slot 6 carries the timber a gold mine pays the sawmill that felled it.
const MAPE_PRICE_LABOUR = 5;
const MAPE_PRICE_WOOD = 6;
const MAPE_PRICE_BASE = [1.0, 1.0, 1.2, 0.5, 1.0, 0.05, 1.0];
const MAPE_PRICE_MIN = 0.2;
const MAPE_PRICE_MAX = 4;
const MAPE_VIEW_MONEY_MAX = 4000;

// `external` holds engine-owned gold outside per-cell books (bank reserves, owner accounts, custody);
// with carried worker wallets mapeMoneyTotal and mapeMoneyResidual cover every gram exactly once.
const mapeMoney = {
	price: null,
	priceView: null,
	pay: null,
	earn: null,
	earnAcc: null,
	buy: null,
	hire: null,
	view: null,
	pullView: null,
	external: 0,
	initial: 0,
	minted: 0,
	worn: 0,
	playerIn: 0,
	playerOut: 0,
	mintRate: 0
};

function mapeMoneyPrepare() {
	const n = world.n;
	if (mapeMoney.price && mapeMoney.view.length === n) return;
	mapeMoney.price = new Float32Array(MAPE_PRICE_SLOTS * n);
	mapeMoney.priceView = new Array(MAPE_PRICE_SLOTS);
	for (let s = 0; s < MAPE_PRICE_SLOTS; s++) mapeMoney.priceView[s] = mapeMoney.price.subarray(s * n, (s + 1) * n);
	mapeMoney.pay = new Float64Array(2 * n);
	mapeMoney.earn = new Float32Array(2 * n);
	mapeMoney.earnAcc = new Float32Array(2 * n);
	mapeMoney.buy = new Float32Array(n);
	mapeMoney.hire = new Float32Array(n);
	mapeMoney.view = new Float32Array(n);
	mapeMoney.pullView = new Float32Array(n);
}

function mapeMoneyReset() {
	for (const field of ['price', 'pay', 'earn', 'earnAcc', 'view', 'pullView']) mapeMoney[field].fill(0);
	mapeMoney.buy.fill(1);
	mapeMoney.hire.fill(1);
	mapeMoney.external = 0;
	mapeMoney.initial = mapeMoney.minted = mapeMoney.worn = mapeMoney.playerIn = mapeMoney.playerOut = mapeMoney.mintRate = 0;
}

// Live [g] per worker: tracks monetized gold when positive and stays >= 1 in a zero-gold note frame
// so the first single-firm credit loan never collapses the continent-wide unit scale.
function mapeMoneyUnitScale() {
	const pop = Math.max(1, mape.totalPop);
	const gold = mapeMoney.initial + mapeMoney.minted + mapeMoney.playerIn - mapeMoney.playerOut - mapeMoney.worn;
	if (gold > 0) return gold / pop;
	if (typeof mapeKernelHasNotes === 'function' && mapeKernelHasNotes()) {
		return Math.max(1, mapeKernelActiveNotes() / pop);
	}
	return 1;
}

function mapeMoneyPriceRef(r) {
	return MAPE_PRICE_BASE[r] * mapeMoneyUnitScale();
}

function mapeMoneyBuy(i) {
	return mapeMoney.buy[i];
}

function mapeMoneyHire(i) {
	return mapeMoney.hire[i];
}

function mapeMoneyPriceSlot(item) {
	if (item === MAPE_VIEW_ITEM.PRICE_COAL) return MAPE_RES.COAL;
	if (item === MAPE_VIEW_ITEM.PRICE_GOODS) return MAPE_RES.GOODS;
	if (item === MAPE_VIEW_ITEM.PRICE_FOOD) return MAPE_RES.FOOD;
	if (item === MAPE_VIEW_ITEM.WAGE) return MAPE_PRICE_LABOUR;
	return -1;
}

function mapeMoneyPriceRatio(r, i) {
	const price = mapeMoney.price[r * world.n + i];
	const base = mapeMoneyPriceRef(r);
	return price > 0 && base > 0 ? price / base : 1;
}

// Output claims accumulated for legacy compatibility; conserved engines bill from consumption instead.
function mapeMoneyEarn(site, r, units) {
	if (units <= 0) return;
	mapeMoney.earnAcc[MAPE_PAY.BUY * world.n + site] += units * mapeMoney.price[r * world.n + site];
}

function mapeMoneyPlayer(idx, delta) {
	const hasOwners = typeof mapeKernelHasOwners === 'function' && mapeKernelHasOwners();
	if (hasOwners || (typeof mapeGoldReady === 'function' && mapeGoldReady())) delta = mapeGoldPlayer(idx, delta);
	else mape.money[idx] += delta;
	if (delta > 0) mapeMoney.playerIn += delta;
	else mapeMoney.playerOut -= delta;
}

function mapeMoneyTotal() {
	const money = mape.money;
	const pay = mapeMoney.pay;
	const n = world.n;
	let sum = mapeMoney.external;
	for (let i = 0; i < n; i++) sum += money[i] + pay[i] + pay[n + i];
	return sum + mapeWalletTotal(0) + mapeWorkersCarried();
}

function mapeMoneyTransit() {
	const pay = mapeMoney.pay;
	let sum = 0;
	for (let p = 0; p < pay.length; p++) sum += pay[p];
	return sum;
}

function mapeMoneyResidual() {
	const m = mapeMoney;
	return mapeMoneyTotal() - (m.initial + m.minted + m.playerIn - m.playerOut - m.worn);
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeMoney, mapeMoneyEarn, mapeMoneyPlayer, mapeMoneyResidual, mapeMoneyTotal, mapeMoneyTransit,
		mapeMoneyUnitScale, mapeMoneyPriceRef, mapeMoneyPriceRatio, mapeMoneyBuy, mapeMoneyHire, MAPE_PAY,
		mapeMoneyPriceSlot, MAPE_PRICE_BASE, MAPE_PRICE_LABOUR, MAPE_PRICE_WOOD, MAPE_PRICE_MIN, MAPE_PRICE_MAX
	};
}
