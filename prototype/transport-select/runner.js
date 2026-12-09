// Owns: one run — reset, tick order and the conservation ledger every engine is gated on.
// Edit for: tick order and ledger counters. Solvers, placements and the fixture keep their own files.
'use strict';

const RUN_DT = GRID_DT;

const simRun = {
	sim: null,
	ledger: null,
	seconds: 0,
	ticks: 0,
	effort: 0
};

function runLedger() {
	return {
		moved: 0,           // units the placement reports as transported
		effort: 0,          // Σ moved / c: work the terrain charged for the haul
		margin: 0,          // depot placement's price difference, the transport company's cut
		waste: new Float64Array(ITEM_COUNT),
		flightTime: 0,      // Σ parcel age at admission, for the mean-latency read-out
		flightUnits: 0
	};
}

// A run is one scenario + one solver + one placement, fixed for its lifetime. Switching
// either starts a fresh run: comparing engines on half-warmed state would compare their memory.
function runReset(solverId = priceEngine.id, placeId = itemLayout.id, mode = 'map') {
	const sim = scenarioReset(mode);
	placementSet(placeId);
	itemLayoutReset(sim);
	solverSet(solverId);
	solverReset();
	parcelReset();
	convoyReset(sim);
	simRun.sim = sim;
	simRun.ledger = runLedger();
	simRun.seconds = 0;
	simRun.ticks = 0;
	return simRun;
}

// Tick order, and why it is this order:
//   gate     — depots put their output on their cells and take their input off, so transport never
//              sees stock the depot already reserved and never starves a producer.
//   solve    — the price plane the placement's transport reads this tick.
//   transport— the placement moves items (push, launch, contract or haul).
//   produce  — burn input, make output, on the same dt every engine paid for transport.
// Every step is per-tick and allocation free.
function runStep(dt = RUN_DT) {
	const sim = simRun.sim, ledger = simRun.ledger;
	placementGate(sim);
	if (itemLayout.id === PLACE_PARCELS) {
		solverStep(sim, dt);
		ledger.moved += parcelLaunchAll(sim, dt);
		parcelStep(sim, ledger, dt, pricePlane);
	} else {
		solverStep(sim, dt);
		placementMove(sim, ledger, dt);
		if (itemLayout.id === PLACE_DEPOT) placementContracts(sim, ledger);
		else if (itemLayout.id === PLACE_ROAD) convoyStep(sim, ledger, dt);
	}
	scenarioProduce(sim, dt);
	sim.seconds += dt;
	sim.ticks++;
	simRun.seconds = sim.seconds;
	simRun.ticks = sim.ticks;
	simRun.effort = ledger.effort;
	return sim;
}

function parcelLaunchAll(sim, dt) {
	let launched = 0;
	for (let f = 0; f < FACILITY_COUNT; f++) launched += parcelLaunch(sim, f, pricePlane, dt);
	return launched;
}

// Conservation, per item: seeded + made − used − wasted = held in depots + on cells + in flight.
// One residual for the whole run, so a leaking engine fails loudly instead of drifting quietly.
function runResidual() {
	const sim = simRun.sim;
	const held = fieldHeld();
	let flight = null;
	if (itemLayout.id === PLACE_PARCELS) flight = parcelHeld();
	else if (itemLayout.id === PLACE_ROAD) flight = convoyHeld();
	const out = new Float64Array(ITEM_COUNT);
	for (let item = 0; item < ITEM_COUNT; item++) {
		let inDepot = 0;
		for (let f = 0; f < FACILITY_COUNT; f++) inDepot += sim.stock[itemIndex(item, f)];
		const flying = flight ? flight[item] : 0;
		out[item] = sim.seeded[item] + sim.made[item] - sim.used[item] - sim.waste[item]
			- inDepot - held[item] - flying;
	}
	return out;
}

if (typeof module !== 'undefined') {
	module.exports = { RUN_DT, simRun, runReset, runStep, runResidual, parcelLaunchAll, runLedger };
}
