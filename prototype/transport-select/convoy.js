// Owns: the road placement — a fixed fleet of trucks following the selected price-gradient lane.
// Edit for: fleet size, truck capacity, speed law and the dispatch gate. Price comes from solvers.js.
'use strict';

const ROAD_FLEET = 3;     // trucks per item: each item runs its own shuttle, never a shared pool
const ROAD_LOAD = 4;      // units a full truck carries; a truck waits rather than creep out half empty
const ROAD_SPEED = 2.5;   // cells/s at c = 1 — the vehicle class a parcel also uses

// The draft's "items delivered by roads graph": stock stays in depot books, the price map names
// the counterparty exactly as the depot placement does, and delivery is what instant contracts
// were hiding — distance costs time, and time costs fleet. Throughput is therefore Little's law
// made visible: fleet x load / round trip, with the empty run home paid by the operator.
const convoy = {
	count: 0,
	item: null,
	leg: null,      // index into this truck's route: 0 = seller's gate, last = buyer's gate
	frac: null,     // progress along the current edge, in cells
	dir: null,      // +1 loaded toward the buyer, -1 empty toward the seller
	load: null,     // units aboard
	age: null,      // seconds since the load was taken, for the mean-latency read-out
	gap: null,      // price gap captured at load; booked as margin on delivery
	slot: null,     // seconds after which this truck may first load: the fleet's timetable
	route: null,    // per item: Int32Array of cells, seller's gate first
	routeReady: null, // first complete trace held until a map or facility edit
	pathScratch: null, // reusable gradient-trace buffers
	pathSeen: null
};

function convoyReset(sim) {
	const n = ITEM_COUNT * ROAD_FLEET;
	convoy.count = n;
	convoy.item = new Uint8Array(n);
	convoy.leg = new Int32Array(n);
	convoy.frac = new Float64Array(n);
	convoy.dir = new Int8Array(n);
	convoy.load = new Float64Array(n);
	convoy.age = new Float64Array(n);
	convoy.gap = new Float64Array(n);
	convoy.slot = new Float64Array(n);
	convoy.route = new Array(ITEM_COUNT);
	convoy.routeReady = new Uint8Array(ITEM_COUNT);
	convoy.pathScratch = new Array(ITEM_COUNT);
	convoy.pathSeen = new Uint8Array(grid.n);
	for (let item = 0; item < ITEM_COUNT; item++) {
		convoy.route[item] = Int32Array.of(sim.cells[outputSite(item)]);
		convoy.pathScratch[item] = new Int32Array(grid.n);
	}
	for (let t = 0; t < n; t++) {
		convoy.item[t] = Math.floor(t / ROAD_FLEET);
		convoy.dir[t] = 1;
	}
	convoyLanes(sim);
	convoySlots();
	return convoy;
}

function convoySlots() {
	for (let item = 0; item < ITEM_COUNT; item++) {
		const step = convoySlot(item);
		for (let k = 0; k < ROAD_FLEET; k++) convoy.slot[item * ROAD_FLEET + k] = k * step;
	}
}

// The timetable: one round trip spread evenly across the fleet. Three trucks that leave the gate
// together deliver together — one flood every round trip, and the buyer starves between them.
// Departing on a schedule costs nothing and turns the same fleet into a steady feed. Measured on
// this fixture: platoon 0.30 items/s with 86 s of stall in 180 s, timetable twice that.
function convoySlot(item) {
	const route = convoy.route[item];
	let oneWay = 0;
	for (let i = 0; i + 1 < route.length; i++) {
		oneWay += 1 / (ROAD_SPEED * gridEdge(grid.speed[route[i]], grid.speed[route[i + 1]]));
	}
	return 2 * oneWay / ROAD_FLEET;
}

function convoyLanes(sim) {
	convoy.routeReady.fill(0);
	for (let item = 0; item < ITEM_COUNT; item++) convoy.route[item] = Int32Array.of(sim.cells[outputSite(item)]);
}

function convoyUpdateLanes(sim) {
	let changed = false;
	for (let item = 0; item < ITEM_COUNT; item++) {
		if (convoy.routeReady[item]) continue;
		const from = sim.cells[outputSite(item)], to = sim.cells[inputSite(item)];
		const scratch = convoy.pathScratch[item];
		const length = convoyTrace(from, to, pricePlane(item), scratch, convoy.pathSeen);
		if (!length) continue;
		convoy.route[item] = scratch.slice(0, length);
		convoy.routeReady[item] = 1;
		for (let k = 0; k < ROAD_FLEET; k++) convoyResetTruck(item * ROAD_FLEET + k);
		changed = true;
	}
	if (changed) convoySlots();
}

function convoyResetTruck(t) {
	convoy.leg[t] = 0;
	convoy.frac[t] = 0;
	if (convoy.load[t] > 0) convoy.dir[t] = 1;
}

// A dragged gate changes the gradient target; loaded trucks keep their cargo and rejoin at home.
function convoyRelocate(sim) {
	convoyLanes(sim);
	convoySlots();
	for (let t = 0; t < convoy.count; t++) convoyResetTruck(t);
}

// Clear, the fleet's half: every truck lands its cargo back at the seller's gate and waits there
// for the timetable. Landed cargo is depositable again, so the caller's stock pass settles it.
function convoyStrip(sim) {
	for (let t = 0; t < convoy.count; t++) {
		if (convoy.load[t] <= 0) continue;
		sim.stock[itemIndex(convoy.item[t], outputSite(convoy.item[t]))] += convoy.load[t];
		convoy.load[t] = 0;
		convoy.age[t] = 0;
		convoy.gap[t] = 0;
		convoy.dir[t] = 1;
		convoy.leg[t] = 0;
		convoy.frac[t] = 0;
	}
}

// Stock in transit: the ledger counts a truck's load the moment it leaves the seller's depot, so
// conservation needs it back on the flight side of the equation.
function convoyHeld() {
	const held = new Float64Array(ITEM_COUNT);
	for (let t = 0; t < convoy.count; t++) held[convoy.item[t]] += convoy.load[t];
	return held;
}

// A road lane traces the same uphill price gradient that guides cells and parcels.
function convoyTrace(from, to, price, route, seen) {
	seen.fill(0);
	let cell = from, count = 1;
	route[0] = cell;
	seen[cell] = 1;
	while (cell !== to && count < grid.n) {
		const base = price[cell], at = cell * 4;
		let next = -1, rise = 1e-12, distance = Infinity;
		for (let k = 0; k < 4; k++) {
			if (grid.cond[at + k] <= 0) continue;
			const candidate = grid.neighbor[at + k];
			if (seen[candidate]) continue;
			const gain = price[candidate] - base;
			const steps = gridDistance(candidate, to);
			if (gain > rise + 1e-12 || (Math.abs(gain - rise) <= 1e-12 && steps < distance)) {
				next = candidate;
				rise = gain;
				distance = steps;
			}
		}
		if (next < 0) {
			// The price slope can peak one edge before the buyer; that last open edge is the delivery gate.
			if (count > 1) {
				for (let k = 0; k < 4; k++) {
					if (grid.neighbor[at + k] === to && grid.cond[at + k] > 0) {
						route[count++] = to;
						return count;
					}
				}
			}
			return 0;
		}
		cell = next;
		route[count++] = cell;
		seen[cell] = 1;
	}
	return cell === to ? count : 0;
}

function convoyPath(from, to, price = pricePlane(ITEM_COAL)) {
	const route = new Int32Array(grid.n);
	const length = convoyTrace(from, to, price, route, new Uint8Array(grid.n));
	return length ? route.slice(0, length) : Int32Array.of(from);
}

// Load at the seller's gate: the same market test the depot placement runs — a buyer with room,
// a price gap worth paying, an offer above the contract floor — but the truck takes the goods
// instead of teleporting them, so the buyer's room is checked again at the gate it will reach.
function convoyLoad(sim, t) {
	const item = convoy.item[t];
	const seller = outputSite(item), buyer = inputSite(item);
	if (sim.seconds < convoy.slot[t]) return false;   // the timetable: its slot has not come
	if (scenarioRoom(sim, buyer, item) <= 0) return false;
	const price = pricePlane(item);
	const gap = price[sim.cells[buyer]] - price[sim.cells[seller]];
	if (gap <= 0) return false;
	const offer = scenarioOffer(sim, seller);
	if (offer < CONTRACT_MIN) return false;
	const amount = Math.min(offer, ROAD_LOAD, scenarioRoom(sim, buyer, item));
	if (amount <= 0) return false;
	sim.stock[itemIndex(item, seller)] -= amount;
	convoy.load[t] = amount;
	convoy.age[t] = 0;
	convoy.gap[t] = gap;
	return true;
}

// Unload at the buyer's gate. A buyer that filled up while the truck was rolling keeps the load
// aboard and tries again next tick; nothing is dropped and nothing is double booked.
function convoyUnload(sim, ledger, t) {
	const item = convoy.item[t];
	const took = scenarioAccept(sim, inputSite(item), item, convoy.load[t]);
	if (took <= 0) return;
	convoy.load[t] -= took;
	ledger.moved += took;
	ledger.margin += convoy.gap[t] * took;
	ledger.flightTime += convoy.age[t] * took;
	ledger.flightUnits += took;
	if (convoy.load[t] <= 1e-9) {
		convoy.load[t] = 0;
		convoy.dir[t] = -1;
		convoy.age[t] = 0;
	}
}

// One tick for the fleet: settle the gates, then roll. Speed follows the edge conductance the
// map gives the cell pair, so a road through slower ground costs travel time like every engine.
function convoyStep(sim, ledger, dt) {
	convoyUpdateLanes(sim);
	for (let t = 0; t < convoy.count; t++) {
		const route = convoy.route[convoy.item[t]];
		if (route.length < 2) continue;
		const last = route.length - 1;
		if (convoy.dir[t] > 0 && convoy.leg[t] === last) {
			if (convoy.load[t] > 0) convoyUnload(sim, ledger, t);
			// A truck that reaches the buyer with nothing aboard (an empty repositioning run, or a
			// load the buyer refused) must still turn for home, or it parks on the gate forever.
			if (convoy.load[t] === 0) convoy.dir[t] = -1;
		}
		if (convoy.dir[t] > 0 && convoy.leg[t] === 0 && convoy.load[t] === 0) convoyLoad(sim, t);
		if (convoy.dir[t] < 0 && convoy.leg[t] === 0) { convoy.dir[t] = 1; convoy.frac[t] = 0; }
		// An empty truck never leaves the seller's gate on its own — it waits for a load, and
		// before its slot it waits for the timetable. Deadhead runs happen on the lane (the run
		// home), never off the gate: a truck that departs empty just burns a slot.
		if (convoy.load[t] === 0 && convoy.dir[t] > 0 && convoy.leg[t] === 0) continue;
		if (convoy.load[t] > 0) convoy.age[t] += dt;
		// Roll in time, not in cells: the edge's conductance sets the speed, so a truck on slow
		// ground costs the same travel time per cell as a parcel riding the same ground.
		let time = dt;
		while (time > 1e-12) {
			const leg = convoy.leg[t], dir = convoy.dir[t];
			const next = leg + dir;
			if (next < 0 || next > last) break;
			const a = route[leg], b = route[next];
			const c = gridEdge(grid.speed[a], grid.speed[b]);
			if (c <= 0) break;
			const need = (1 - convoy.frac[t]) / (ROAD_SPEED * c);
			const take = Math.min(time, need);
			const step = ROAD_SPEED * c * take;
			convoy.frac[t] += step;
			time -= take;
			if (convoy.load[t] > 0) {
				ledger.effort += convoy.load[t] * step / c;
				const lost = convoy.load[t] * LOSS_RATE * lossEdge(a, b) * step;
				convoy.load[t] -= lost;
				sim.waste[convoy.item[t]] += lost;
			}
			if (convoy.frac[t] >= 1 - 1e-9) { convoy.frac[t] = 0; convoy.leg[t] = next; }
		}
	}
}

if (typeof module !== 'undefined') {
	module.exports = {
		ROAD_FLEET, ROAD_LOAD, ROAD_SPEED, convoy, convoyReset, convoyHeld, convoyPath,
		convoyRelocate, convoyStrip, convoyStep
	};
}
