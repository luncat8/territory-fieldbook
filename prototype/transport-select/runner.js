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

// Switching solver, placement or facility position starts a fresh cycle; work speed is live tuning.
function runReset(solverId = priceEngine.id, placeId = itemLayout.id, mode = 'map', positions = null, workSpeed = null) {
	const sim = scenarioReset(mode, positions, workSpeed);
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

// The map controls, on the living run. A moved facility keeps every product where it is and only
// re-routes what is in flight; a clear empties the map and starts the clock from an empty field.
function runMoveFacility(f, cell) {
	return placementMoveFacility(simRun.sim, f, cell);
}

// The loss range is a live map edit, not a new run: stock, depots and the clock stay. The selected
// price field is invalidated and road lanes are rebuilt from it; cargo follows on the next solve.
// Restarting the cycle would hide the response the slider is meant to expose.
function runSetLoss(max) {
	const ceiling = gridLossSet(max);
	solverInvalidate();
	if (itemLayout.id === PLACE_ROAD) convoyRelocate(simRun.sim);
	return ceiling;
}

function runClear() {
	const cleared = placementClear(simRun.sim);
	simRun.sim.seconds = 0;
	simRun.sim.ticks = 0;
	simRun.sim.idle = 0;
	simRun.sim.stalled = 0;
	simRun.ledger = runLedger();
	parcelReset();
	convoyReset(simRun.sim);
	simRun.seconds = 0;
	simRun.ticks = 0;
	simRun.effort = 0;
	return cleared;
}

// Tick order, and why it is this order:
//   gate     — depots put their output on their cells and take their input off, so transport never
//              sees stock the depot already reserved and never starves a producer.
//   solve    — the price plane the placement's transport reads this tick.
//   transport— the placement moves items (push, launch, contract or haul).
//   produce  — burn input, make output, on the same dt every engine paid for transport.
// Every step is per-tick and allocation free.
//
// `solverEvery` and `solverDt` are the multi-rate hook the rate lab uses: transport keeps the frame's
// dt while the price field is refreshed on every Nth tick, held between them. `solverDt` is what the
// solver is handed when it does run — `dt` for a held field (mode B), `dt × N` for a solver stepped at
// the coarse rate (mode A). Leaving both at their defaults is the every-frame run.
function runStep(dt = RUN_DT, solverEvery = 1, solverDt = dt) {
	const sim = simRun.sim, ledger = simRun.ledger;
	placementGate(sim);
	const solve = solverEvery <= 1 || sim.ticks % solverEvery === 0;
	if (itemLayout.id === PLACE_PARCELS) {
		if (solve) solverStep(sim, solverDt);
		ledger.moved += parcelLaunchAll(sim, dt);
		parcelStep(sim, ledger, dt, pricePlane);
	} else {
		if (solve) solverStep(sim, solverDt);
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
// A clear starts a new epoch: it moves every unit off the books and the counters with it, so the
// equation holds again from zero rather than carrying a cleared term that is always zero.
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
	module.exports = {
		RUN_DT, simRun, runReset, runMoveFacility, runSetLoss, runClear, runStep, runResidual, parcelLaunchAll, runLedger
	};
}
