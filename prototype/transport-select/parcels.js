// Owns: the parcel placement — a preallocated SoA pool of moving loads and their climb up the field.
// Edit for: launch rule, flight speed law and the admission check. Price comes from solvers.js.
'use strict';

const PARCEL_CAP = 768;        // 0.75 per cell on 32x32; a full pool holds stock in the depot
const PARCEL_FLOW = 2.5;       // cells/s at c = 1 on a maximal rise
const PARCEL_STEP_MAX = 0.45;  // cells per tick; the game's parcel cap
const PARCEL_ARRIVE = 1;       // distance from the buyer's cell at which a load is at the door
const PARCEL_LOAD = 0.4;       // units per launch; a load never ships as a trace
const PARCEL_SLOT = 2.4;       // a load stops growing here; the depot writes a second one
const PARCEL_MERGE = 0.75;     // cells within which two loads from one payee coalesce
const PARCEL_KNEE = 0.5;       // share of the local steepest rise that costs a half-speed knee
const PARCEL_FLOOR = 1e-6;     // a rise below this is a flat field: the load does not move

// Parcels are the only placement whose items have identity; the pool is fixed and reused.
const parcel = {
	count: 0,
	x: null,
	y: null,
	amount: null,
	item: null,
	age: null,
	payee: null,
	dir: null
};

function parcelReset() {
	parcel.x = new Float64Array(PARCEL_CAP);
	parcel.y = new Float64Array(PARCEL_CAP);
	parcel.amount = new Float64Array(PARCEL_CAP);
	parcel.item = new Uint8Array(PARCEL_CAP);
	parcel.age = new Float64Array(PARCEL_CAP);
	parcel.payee = new Uint8Array(PARCEL_CAP);
	parcel.dir = new Uint8Array(PARCEL_CAP);
	parcel.count = 0;
	return parcel;
}

function parcelHeld() {
	const held = new Float64Array(ITEM_COUNT);
	for (let p = 0; p < parcel.count; p++) held[parcel.item[p]] += parcel.amount[p];
	return held;
}

// Launch: the depot releases its output above the safety floor as a load, once the buyer has room
// for it. A load is written only when the price field has a slope at the depot to climb.
function parcelLaunch(sim, f, priceOf, dt) {
	if (parcel.count >= PARCEL_CAP) return 0;
	const item = outputItem(f);
	const offer = scenarioOffer(sim, f);
	if (offer <= 0) return 0;
	if (scenarioRoom(sim, inputSite(item), item) <= 0) return 0;
	const cell = sim.cells[f];
	const rise = steepest(priceOf(item), cell);
	if (rise <= PARCEL_FLOOR) return 0;
	const amount = Math.min(offer, PARCEL_LOAD);
	if (amount <= 0) return 0;
	const x = cell % grid.w, y = Math.floor(cell / grid.w);
	if (!parcelMerge(x, y, item, f, amount)) {
		const p = parcel.count++;
		parcel.x[p] = x;
		parcel.y[p] = y;
		parcel.amount[p] = amount;
		parcel.item[p] = item;
		parcel.age[p] = 0.3;
		parcel.payee[p] = f;
		parcel.dir[p] = parcelHeading(cell, sim.cells[inputSite(item)]);
	}
	sim.stock[itemIndex(item, f)] -= amount;
	return amount;
}

// Direction from a cell to the buyer, as a 4-way step that shortens the torus distance; null when
// the cell is already the buyer's. The heading is fixed at launch: the price near the seller is not
// always uphill, and a load that steers only by its immediate rise can orbit the seller's local dip
// forever. It must stay honest about the buyer's cell, though, because a dragged buyer moves it.
function parcelHeading(from, to) {
	const dx = shortDx((to % grid.w) - (from % grid.w));
	const dy = shortDy(Math.floor(to / grid.w) - Math.floor(from / grid.w));
	if (dx === 0 && dy === 0) return -1;
	if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 1 : 0;
	return dy >= 0 ? 3 : 2;
}

// A load still parked near the depot folds the new stock into itself instead of taking a slot.
// Without this a slow climb fills the fixed pool with trace-sized loads in a few seconds.
function parcelMerge(x, y, item, payee, amount) {
	for (let p = 0; p < parcel.count; p++) {
		if (parcel.item[p] !== item || parcel.payee[p] !== payee) continue;
		if (Math.abs(parcel.x[p] - x) > PARCEL_MERGE || Math.abs(parcel.y[p] - y) > PARCEL_MERGE) continue;
		if (parcel.amount[p] + amount > PARCEL_SLOT) continue;
		parcel.amount[p] += amount;
		parcel.age[p] = 0.3;
		return true;
	}
	return false;
}

// The steepest uphill rise at a cell, and the step index that gets it. The steepest rise is also
// the scale a load uses for its half-speed knee: whatever the field's absolute height (a delivered
// price rises 0.03/cell, a damped gas field 0.001), the best edge moves a load at PARCEL_FLOW/2.
function steepest(price, cell) {
	const base = price[cell];
	let rise = 0;
	for (let k = 0; k < 4; k++) {
		if (grid.cond[cell * 4 + k] <= 0) continue;
		const gain = price[grid.neighbor[cell * 4 + k]] - base;
		if (gain > rise) rise = gain;
	}
	return rise;
}

function uphillStep(price, cell, prefer) {
	const base = price[cell];
	let best = -1, bestRise = 0;
	for (let k = 0; k < 4; k++) {
		if (grid.cond[cell * 4 + k] <= 0) continue;
		const gain = price[grid.neighbor[cell * 4 + k]] - base;
		const tied = Math.abs(gain - bestRise) <= 1e-12 && gain > 0;
		if (gain > bestRise + 1e-12 || (tied && k === prefer)) { bestRise = gain; best = k; }
	}
	return best;
}

// One tick of flight. Arrival is checked before steering: the buyer's own cell is a price maximum,
// so a load that arrives would otherwise see every neighbour lower and walk straight back out.
function parcelStep(sim, ledger, dt, priceOf) {
	for (let p = 0; p < parcel.count; p++) {
		const item = parcel.item[p];
		const buyer = inputSite(item);
		const home = sim.cells[buyer];
		parcel.age[p] += dt;
		const here = gridCell(Math.round(parcel.x[p]), Math.round(parcel.y[p]));
		if (gridDistance(here, home) <= PARCEL_ARRIVE) {
			const took = scenarioAccept(sim, buyer, item, parcel.amount[p]);
			if (took > 0) {
				parcel.amount[p] -= took;
				ledger.moved += took;
				ledger.flightTime += parcel.age[p] * took;
				ledger.flightUnits += took;
				if (parcel.amount[p] > 1e-9) continue;
				parcelDrop(p);
				p--;
				continue;
			}
		}
		const price = priceOf(item);
		const heading = parcel.dir[p];
		let k = uphillStep(price, here, heading);
		if (k < 0) {
			// A dip or a plateau: the launch heading is the only thing that walks a load out of the
			// seller's local flat, but it is never used to walk away from the buyer. A bare torus
			// makes that a single comparison: no cell is nearer than the buyer's own.
			if (heading < 0 || grid.cond[here * 4 + heading] <= 0 || grid.neighbor[here * 4 + heading] === home) continue;
			k = heading;
		}
		const c = grid.cond[here * 4 + k];
		const j = grid.neighbor[here * 4 + k];
		const rise = price[j] - price[here];
		const knee = Math.max(steepest(price, here) * PARCEL_KNEE, PARCEL_FLOOR);
		const speed = k === heading && rise <= PARCEL_FLOOR
			? PARCEL_FLOW * c * 0.5
			: PARCEL_FLOW * c * rise / (rise + knee);
		const step = Math.min(PARCEL_STEP_MAX, speed * dt);
		if (step <= 0) continue;
		parcel.x[p] = wrapX(parcel.x[p] + GRID_STEP_X[k] * step);
		parcel.y[p] = wrapY(parcel.y[p] + GRID_STEP_Y[k] * step);
		ledger.effort += parcel.amount[p] * step / c;
	}
}

// A dragged facility leaves the ground its loads were cutting across. Each one gets the heading
// that still points at its buyer from where it actually is; the climb that follows reaches the new
// gate on its own.
function parcelRelocate(f, from, to) {
	for (let p = 0; p < parcel.count; p++) {
		const buyer = inputSite(parcel.item[p]);
		if (buyer !== f) continue;
		const home = gridCell(Math.round(parcel.x[p]), Math.round(parcel.y[p]));
		parcel.dir[p] = parcelHeading(home, to);
	}
}

// Clear: a load in flight lands back where it launched. It is depositable again, so it counts as
// settled — the caller's own stock pass is what moves it from depot to cleared afterwards.
function parcelStrip(sim, f) {
	for (let p = parcel.count - 1; p >= 0; p--) {
		if (parcel.payee[p] !== f) continue;
		sim.stock[itemIndex(parcel.item[p], f)] += parcel.amount[p];
		parcelDrop(p);
	}
}

function parcelDrop(p) {
	const last = --parcel.count;
	parcel.x[p] = parcel.x[last];
	parcel.y[p] = parcel.y[last];
	parcel.amount[p] = parcel.amount[last];
	parcel.item[p] = parcel.item[last];
	parcel.age[p] = parcel.age[last];
	parcel.payee[p] = parcel.payee[last];
	parcel.dir[p] = parcel.dir[last];
}

if (typeof module !== 'undefined') {
	module.exports = {
		PARCEL_CAP, PARCEL_FLOW, PARCEL_STEP_MAX, PARCEL_ARRIVE, PARCEL_LOAD, PARCEL_SLOT,
		PARCEL_MERGE, PARCEL_KNEE, PARCEL_FLOOR,
		parcel, parcelReset, parcelHeld, parcelLaunch, parcelStep, parcelRelocate, parcelStrip,
		parcelHeading, steepest, uphillStep
	};
}
