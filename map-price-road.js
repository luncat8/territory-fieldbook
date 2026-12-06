// owns: road-graph delivered-price law and buyer bid construction
// edit for: stock scarcity price and haul cost per meadow-equivalent step

const MAPE_ROAD_COST = 0.08;

function mapeRoadRes(r) {
	if (r === MAPE_RES.COAL) return RES.FUEL;
	if (r === MAPE_RES.IRON) return RES.ORE;
	if (r === MAPE_RES.GOODS) return RES.GOODS;
	if (r === MAPE_RES.FOOD) return RES.FOOD;
	return RES.TIMBER;
}

function mapeRoadPrice(r, stock, distance) {
	const res = mapeRoadRes(r);
	return RES_BASE_VALUE[res] * RES_REF_STOCK[res] / (stock + 1) + distance * MAPE_ROAD_COST;
}

function mapeRoadDemand(dt) {
	const n = world.n;
	mape.demand.fill(0, 0, MAPE_RES.CO2 * n);
	// Reuse the shared buyer eligibility rules, but not diffusion's accumulating signal.
	mapeInjectDemand(dt, true);
	for (let r = 0; r < MAPE_RES.CO2; r++) {
		const off = r * n;
		for (let i = 0; i < n; i++) {
			if (mape.demand[off + i] <= 0) continue;
			mape.demand[off + i] = mapeRoadPrice(r, mape.goods[off + i], 0);
		}
		transportSpreadPrice(mape.demand, off, MAPE_ROAD_COST);
	}
	mapeStockAntidemand(dt);
}

if (typeof module !== 'undefined') {
	module.exports = { mapeRoadPrice, mapeRoadDemand, MAPE_ROAD_COST };
}
