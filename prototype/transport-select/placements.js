// Owns: where items live — cell planes, depot books, one unified plane, or parcels — and each one's move.
// Edit for: the draft's four item placements, their gate rules, their transport and the two map controls
// (live facility move, clear products). Price solvers never live here.
'use strict';

const PLACE_CELL = 'cell';       // two maps per resource: amount and price
const PLACE_DEPOT = 'depot';     // one price map; stock in depots, items move by contract
const PLACE_UNIFIED = 'unified'; // one map: price and amount are the same plane, transit loss is waste
const PLACE_PARCELS = 'parcels'; // stock leaves the depot as moving parcels, paid on admission
const PLACE_ROAD = 'road';       // one price map; stock in depots, items move by truck on a lane
const PLACE_IDS = [PLACE_CELL, PLACE_DEPOT, PLACE_UNIFIED, PLACE_PARCELS, PLACE_ROAD];
const PLACE_LABEL = {
	cell: 'Amount + price maps',
	depot: 'Price map, depot stock',
	unified: 'Unified price = amount',
	parcels: 'Parcels on the map',
	road: 'Price map, road fleet'
};
const PLACE_NOTE = {
	cell: 'Stock sits in cells; a separate price plane gives it a slope.',
	depot: 'No stock on the map: the price map finds the counterparty, depots swap directly.',
	unified: 'One plane is the stock and the price, so the price solver never runs here: every crossing keeps a share as waste.',
	parcels: 'Stock leaves the depot as moving loads with a cost basis; the buyer admits them on arrival.',
	road: 'Depot stock and a price map like the contract design, but a fixed fleet hauls it down a known lane.'
};

// The unified placement books the in-transit difference to "waste + transport company" as one
// counter per item, so the ledger closes exactly instead of hiding a leak in profit.
const UNIFIED_LOSS = 0.02;
// The depot placement does not write a contract below this size; the stock waits a tick.
const CONTRACT_MIN = 0.5;

const itemLayout = { id: PLACE_CELL };
const simCells = new Int32Array(FACILITY_COUNT);
const placementActive = new Uint8Array(ITEM_COUNT);

function placementSet(id) {
	itemLayout.id = PLACE_IDS.includes(id) ? id : PLACE_CELL;
	return itemLayout.id;
}

// Stock lives in depot books, never on a cell: the contract, parcel and road designs all move
// units out of a depot rather than through a cell, so they share the gate only the two map
// placements run, and their bid is the want a seller can still fill.
const placementStocksInDepot = () =>
	itemLayout.id === PLACE_DEPOT || itemLayout.id === PLACE_PARCELS || itemLayout.id === PLACE_ROAD;

// Reset the planes, then put the pair's starting stock where this placement keeps it. Depot
// stockers keep everything in depot books; the two map placements put it on the seller's cell.
function placementSyncCells(sim) {
	for (let f = 0; f < FACILITY_COUNT; f++) simCells[f] = sim.cells[f];
}

// A dragged facility is a move on the live cycle, not a new cycle: every product keeps its cell,
// its depot or its flight, and only the geography changes. Each stateful owner is told where the
// move is and invalidates what no longer holds — the parcel climb that passed the old gate, the
// truck lane whose ends moved, the held Dijkstra field that still points at the old buyer.
function placementMoveFacility(sim, f, cell) {
	const from = sim.cells[f];
	if (cell === from) return false;
	sim.cells[f] = cell;
	placementSyncCells(sim);
	solverRelocate(f, from, cell);
	convoyRelocate(sim);
	parcelRelocate(f, from, cell);
	return true;
}

// Clear: products leave the map and nothing else restarts. Loads in flight land back at their
// seller's gate, the depots empty, the cells an item may climb through drop to zero, the price
// fields blank and the clock reads zero — so the same controls then build the cycle again from an
// empty map. Returns the units removed, for the button's readout; the ledger starts its own epoch
// and every removed unit is off the books, never lost.
function placementClear(sim) {
	let cleared = 0;
	for (let f = 0; f < FACILITY_COUNT; f++) parcelStrip(sim, f);
	convoyStrip(sim);
	cleared += scenarioStripStock(sim);
	for (let item = 0; item < ITEM_COUNT; item++) {
		cleared += planeSum(amountPlane(item));
		amountPlane(item).fill(0);
		solverClear(item);
	}
	scenarioNewLedger(sim);
	return cleared;
}

function itemLayoutReset(sim) {
	placementSyncCells(sim);
	fieldReset(grid.n);
	sim.stock.fill(0);
	sim.seeded.fill(0);
	sim.waste.fill(0);
	scenarioSeed(sim);
	if (placementStocksInDepot()) return;
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const item = outputItem(f), cell = sim.cells[f];
		amountPlane(item)[cell] += FIXTURE.startStock;
		sim.stock[itemIndex(item, f)] -= FIXTURE.startStock;
	}
}

// The plane an item's stock climbs. Cell and parcel placements hand back the price plane, which
// rises toward the buyer. The unified placement has one map only, so price and amount are the same
// number and the flow runs the other way — downhill. The buyer's gate is the drain, and the only
// way a symmetric pressure field becomes directional is for the buyer's cell to be the bottom of
// it: it takes everything that arrives, so the field tilts toward it by itself.
// `placementPotential` rewrites the *read* side of that one plane, never the stock.
function placementPotential(item) {
	if (itemLayout.id !== PLACE_UNIFIED) return pricePlane(item);
	const plane = amountPlane(item);
	const potential = unifiedScratch(item);
	const drain = simCells[inputSite(item)];
	for (let i = 0; i < grid.n; i++) {
		// Pressure = stock, except the buyer's own cell is pinned to the bottom: it is the well
		// every load falls into. The pin is a read-side fact and smooths nothing in the stock.
		potential[i] = i === drain ? 0 : plane[i];
	}
	return potential;
}

const unifiedCache = { planes: null };

function unifiedScratch(item) {
	if (!unifiedCache.planes || unifiedCache.planes.length !== grid.n * ITEM_COUNT) {
		unifiedCache.planes = new Float64Array(grid.n * ITEM_COUNT);
	}
	return unifiedCache.planes.subarray(item * grid.n, (item + 1) * grid.n);
}

const placementDownhill = () => itemLayout.id === PLACE_UNIFIED;

// Buyer bid at a facility. Wherever stock can pile up on the map, the bid falls with the pile, so a
// buyer at its cap stops pulling. Depot, parcel and road stock never piles on the buyer's cell, so
// the bid is the want a seller can still fill: room at the buyer times what is on offer.
// The flat 1 it used to report was a bid nothing could fill: a seller still at its safety floor
// still wrote a full price, so the buyer looked supplied while every delivery was refused, and a
// move that emptied or refilled a depot changed nothing visible until stock happened to pile up.
// Sellers are few (one per item), so a direct scan costs nothing per tick.
function placementBid(sim, f, item) {
	if (item !== inputItem(f) || scenarioRoom(sim, f, item) <= 0) return 0;
	if (placementStocksInDepot()) {
		let offered = 0;
		for (let seller = 0; seller < FACILITY_COUNT; seller++) {
			if (outputItem(seller) === item) offered += scenarioOffer(sim, seller);
		}
		if (offered <= 0) return 0;
		return Math.min(1, offered / FIXTURE.depotCap);
	}
	return Math.max(0, 1 - amountPlane(item)[sim.cells[f]] / CELL_CAP);
}

// The unified placement has no separate bid: its buyer is a sink, not a source. The gate removes
// stock from the buyer's cell every tick, and that hole is what the unified potential shows.
const placementBids = sim => itemLayout.id !== PLACE_UNIFIED;

// The facility gates, run before transport. Cell placements put the offered output on the seller's
// cell and take the buyer's input off the buyer's cell; depot, parcel and road stock release
// through their own dispatch path instead, so they skip this. Unified runs its own gate and
// returns: falling through to the cell gate as well took the buyer's input twice a tick, so
// whatever the unified gate had just pulled onto the buyer's cell was gone before transport saw it.
function placementGate(sim) {
	if (placementStocksInDepot()) return;
	if (itemLayout.id === PLACE_UNIFIED) { placementGateUnified(sim); return; }
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const out = outputItem(f), outCell = sim.cells[f];
		const buyerRoom = scenarioRoom(sim, inputSite(out), out);
		const offer = buyerRoom > 0 ? Math.min(scenarioOffer(sim, f), cellRoom(out, outCell)) : 0;
		if (offer > 0) {
			sim.stock[itemIndex(out, f)] -= offer;
			amountPlane(out)[outCell] += offer;
		}
		const inp = inputItem(f);
		const take = scenarioAccept(sim, f, inp, amountPlane(inp)[sim.cells[f]]);
		if (take > 0) amountPlane(inp)[sim.cells[f]] -= take;
	}
}

function placementGateUnified(sim) {
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const out = outputItem(f), outCell = sim.cells[f];
		const buyerRoom = scenarioRoom(sim, inputSite(out), out);
		const offer = buyerRoom > 0 ? Math.min(scenarioOffer(sim, f), cellRoom(out, outCell)) : 0;
		if (offer > 0) {
			sim.stock[itemIndex(out, f)] -= offer;
			amountPlane(out)[outCell] += offer;
		}
	}
	// The buyer's gate is a real sink, not a skim of whatever happens to be standing on its cell:
	// it pulls a bounded amount *toward* itself and takes it. Without that pull a one-map placement
	// settles into a symmetric equilibrium — stock equalizes everywhere, the drain sees only the
	// trickle that happens to land on its cell, and the chain stalls at product ≈ 0. A buyer with
	// appetite is what makes the field directional, and it is the honest reading of the draft's
	// "buyer buys from the amount map cell" for a map where price and amount are one number.
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const inp = inputItem(f);
		const cell = sim.cells[f];
		const plane = amountPlane(inp);
		const pile = plane[cell];
		if (pile > 0) {
			const take = scenarioAccept(sim, f, inp, pile);
			if (take > 0) plane[cell] -= take;
		}
		const want = scenarioRoom(sim, f, inp) - pile;
		if (want <= 0) continue;
		const pull = Math.min(want, sim.workSpeed[f] * RUN_DT * UNIFIED_SUCTION);
		unifiedSuction(f, inp, plane, pull);
	}
}

// Pulls `want` of an item out of the buyer's neighbourhood, nearest cells first, so the buyer's
// cell refills behind the gate instead of waiting for a pressure wave to diffuse to it.
const UNIFIED_SUCTION = 4;

function unifiedSuction(f, item, plane, want) {
	const home = simCells[f];
	let left = want;
	let reachSum = 0;
	for (let k = 0; k < 4 && left > 0; k++) {
		const cell = grid.neighbor[home * 4 + k];
		const take = Math.min(plane[cell], left * 0.5);
		if (take <= 0) continue;
		plane[cell] -= take;
		plane[home] += take;
		left -= take;
		reachSum += take;
	}
	return reachSum;
}

// Cell and unified placement move: the bounded gradient push. A cell charges each edge it crosses
// with the map's loss there, the unified placement keeps a share of every crossing, and both book it
// to waste, so a long haul visibly costs stock. Both run the same share law on
// purpose: it was tried with a Darcy law instead (budget = rate·dt·Σ g·c, the physically correct
// law for a plane whose potential is its own stock) and unified got *slower*, 3.61 → 2.39 coal in
// 180 s, because the share law's magnitude-blind release is what keeps a thin film moving at all.
// The law is not unified's problem; see plan.md T.7 for what is.
function placementMove(sim, ledger, dt) {
	const loss = itemLayout.id === PLACE_UNIFIED ? UNIFIED_LOSS : 0;
	for (let item = 0; item < ITEM_COUNT; item++) {
		placementActive[item] = scenarioRoom(sim, inputSite(item), item) > 0 ? 1 : 0;
	}
	ledger.moved += pushAll(placementPotential, PUSH_RATE, dt, loss, sim.waste, placementDownhill(), placementActive);
	ledger.effort += fields.effort;
}

// Depot placement move: no stock on the map, so no push. Each buyer looks up the delivered price at
// its own cell, picks the seller whose ask clears it best and writes a contract. Depots swap in one
// step — the draft's "delivered virtually instantly" — and the price difference is the margin the
// transport company would keep, reported as a number instead of stock.
function placementContracts(sim, ledger) {
	for (let item = 0; item < ITEM_COUNT; item++) {
		const buyer = inputSite(item);
		if (scenarioRoom(sim, buyer, item) <= 0) continue;
		const price = pricePlane(item);
		const buyerPrice = price[sim.cells[buyer]];
		let seller = -1, best = 0;
		for (let f = 0; f < FACILITY_COUNT; f++) {
			if (outputItem(f) !== item || scenarioOffer(sim, f) < CONTRACT_MIN) continue;
			const margin = buyerPrice - price[sim.cells[f]];
			if (margin > best) { best = margin; seller = f; }
		}
		if (seller < 0) continue;
		const amount = Math.min(scenarioOffer(sim, seller), scenarioRoom(sim, buyer, item));
		if (amount <= 0) continue;
		sim.stock[itemIndex(item, seller)] -= amount;
		sim.stock[itemIndex(item, buyer)] += amount;
		ledger.moved += amount;
		ledger.margin += best * amount;
	}
}

if (typeof module !== 'undefined') {
	module.exports = {
		PLACE_CELL, PLACE_DEPOT, PLACE_UNIFIED, PLACE_PARCELS, PLACE_IDS, PLACE_LABEL, PLACE_NOTE,
		UNIFIED_LOSS, CONTRACT_MIN, itemLayout, placementSet, itemLayoutReset, placementSyncCells,
		placementPotential, placementMoveFacility, placementClear,
		placementBid, placementGate, placementMove, placementContracts
	};
}
