// owns: gold-mine timber economics — log valuation, buffer-gated buying, the per-shaft bill rate,
// market ask and the sawmill receipt that carries settled timber coin (plan M.1 G2).

// What a log is worth to a shaft: the gold it unlocks, less the wages that gold also owes. This is
// the mine's standing valuation, so timber is never free — a stocked buffer only stops *buying*.
function mapeGoldMineWoodValue(i) {
	if (!mapeGoldIsGoldMine(i)) return 0;
	const wagePerGram = mapeGold.priceLabor[i] * GOLD_MINE_LABOR;
	return Math.max(0, 1 - wagePerGram) * GOLD_INPUT_SHARE / MAPE_GOLD_WOOD_PER_GOLD;
}

// One gram buys the timber that makes it. A full timber buffer stops the bid (B2 `need` gate).
function mapeGoldMineWoodBid(i) {
	if (!mapeMineWoodActive(i)) return 0;
	const cool = mapeGoldCreditCool(i, GOLD_INPUT_SHARE * GOLD_PURSE_SEC);
	return optimalBid(mapeGoldMineWoodValue(i), mapeGoldWoodStock(i), mapeGoldWoodTarget(i), cool, true);
}

function mapeMineWoodActive(i) {
	const m = mapeMineAt(i % world.size, (i / world.size) | 0);
	return m >= 0 && mape.mineRes[m] === MAPE_MINE_GOLD && mapeMineActive(m);
}

// Diffusion timber stands on the cell and carries no paid share; a parcel rises the mine's own
// paid backlog at admission, so both item modes gate the shaft on the log buffer they can see.
function mapeGoldWoodStock(i) {
	return mape.itemFlow === 'diffusion' ? mape.goods[MAPE_RES.LOGS * world.n + i] : mapeGold.woodPaid[i];
}

// Idle shafts want one shift of timber, a working one keeps a small buffer ahead of the dig.
function mapeGoldWoodTarget(i) {
	const workers = mapeWorkPresent(i);
	return workers >= MAPE_MINE_MIN_WORKERS ? MAPE_GOLD_WOOD_RATE * GOLD_WOOD_BUFFER_SEC : MAPE_GOLD_WOOD_RATE * 2;
}

// Logs/second a staffed gold mine burns. Under diffusion items the shaft bills the timber it
// consumes from the stock standing on its cell; particle items pay at parcel admission instead.
function mapeGoldWoodBurn(m, i) {
	if (!mapeMineActive(m) || mape.mineRes[m] !== MAPE_MINE_GOLD) return 0;
	if (mape.itemFlow !== 'diffusion') return 0;
	const workers = mapeWorkPresent(i);
	if (workers < MAPE_MINE_MIN_WORKERS) return 0;
	const staff = workers >= MAPE_MINE_WORKERS ? 1 : workers / MAPE_MINE_WORKERS;
	const want = MAPE_GOLD_WOOD_RATE * tune.gold * staff;
	return Math.min(want, mape.goods[MAPE_RES.LOGS * world.n + i]);
}

// What a log costs a shaft: the market price, floored by the mine's own valuation, so timber taken
// with no sawmill on the map and no price formed is still billed rather than handed over free.
function mapeGoldWoodAsk(i) {
	const price = mapeGold.priceWood[i], value = mapeGoldMineWoodValue(i);
	return price > value ? price : value;
}

// Timber coin rides the same escrow as coal and goods but pays the sawmill that felled the logs.
// With no surviving mill the payment falls back to the nearest settlement, never to the buyer.
function mapeGoldReceiveWood(i) {
	const pay = mapeGold.coin[GOLD_PAY_WOOD][i];
	if (pay <= 0) return;
	mapeGold.coin[GOLD_PAY_WOOD][i] = 0;
	const seller = mapeGoldWoodPayee(i);
	if (seller > 0) mapeGold.purse[seller] += pay;
}

// Owning cell of the sawmill that supplies a shaft, or the nearest settlement when none is left.
function mapeGoldWoodPayee(i) {
	const mill = mapeNearestSawmill(i % world.size, (i / world.size) | 0);
	return mill >= 0 ? mill : mapeNearestSettlement(i % world.size, (i / world.size) | 0);
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeGoldMineWoodValue, mapeGoldMineWoodBid, mapeMineWoodActive, mapeGoldWoodStock,
		mapeGoldWoodTarget, mapeGoldWoodBurn, mapeGoldWoodAsk, mapeGoldReceiveWood, mapeGoldWoodPayee
	};
}
