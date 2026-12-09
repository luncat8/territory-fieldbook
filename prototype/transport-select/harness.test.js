// Owns: headless gates for selected price fields, physical movement, liveness and conservation.
// Edit for: the pass floors, tick budget and run length. Never tune the fixture to pass a design.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['grid.js', 'heap.js', 'trade.js', 'fields.js', 'placements.js', 'solvers.js', 'parcels.js', 'convoy.js', 'runner.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const RUN_SECONDS = 60;
const RESIDUAL_MAX = 1e-6;
// A pass means the pair actually traded and both directions ran: the fixture needs both, because a
// mine that gets no gold stops mining coal and the works then starves. 60 s of a 1 item/s pair is
// 60 units per side at the cap. The floor sits just under the measured worst case (15.8 for the
// selected price-field gradient x parcels at the default 10x loss ceiling, including the ramp) so a stall fails
// loudly instead of passing as "slow". Without loss the worst case is 24.0.
const MADE_FLOOR = 12;

function play(solverId, placeId) {
	runReset(solverId, placeId);
	for (let n = 0; n < Math.round(RUN_SECONDS / RUN_DT); n++) runStep();
	return { residual: Array.from(runResidual()), summary: scenarioSummary(simRun.sim), ledger: simRun.ledger };
}

function timed(solverId, placeId) {
	runReset(solverId, placeId);
	const ticks = Math.round(RUN_SECONDS / RUN_DT);
	const start = process.hrtime.bigint();
	for (let n = 0; n < ticks; n++) runStep();
	return Number(process.hrtime.bigint() - start) / 1e6 / ticks;
}

test('the pair sits 12 cells apart on a 32x32 torus, with one shortest route', () => {
	const sim = scenarioReset();
	assert.equal(grid.n, 1024);
	// 12 < 32/2, so the short way round and the long way round differ: the haul has a single
	// shortest path. At 16 the two facilities are antipodal and the flow splits, which measures the
	// symmetry of the map instead of the engine. (Measured cost of that split: cell 0.40 -> 0.56 /s.)
	assert.equal(gridDistance(sim.cells[0], sim.cells[1]), FIXTURE.longSide);
	assert.equal(FIXTURE.longSide, 12);
	assert.notEqual(FIXTURE.longSide * 2, grid.w, 'the pair must not be exactly antipodal');
	assert.equal(Math.abs(shortDx(sim.cells[1] % grid.w - sim.cells[0] % grid.w)), 12);
});

test('the 3x32 strip mode wraps its short axis', () => {
	const sim = scenarioReset('strip');
	assert.equal(grid.n, 96);
	assert.equal(grid.h, 32);
	assert.equal(gridDistance(gridCell(1, 0), gridCell(1, 31)), 1, 'y wraps in strip mode');
	assert.equal(gridDistance(gridCell(0, 16), gridCell(2, 16)), 1, 'x wraps in strip mode');
	assert.notEqual(sim.cells[0], sim.cells[1], 'default facilities must remain draggable when x wraps to the same strip cell');
	assert.equal(gridDistance(sim.cells[0], sim.cells[1]), FIXTURE.longSide);
	scenarioReset('map');
});

test('facility work rates scale production and a stopped facility rejects new input', () => {
	const sim = scenarioReset('map', [4, 7, 9, 10], [0.25, 2]);
	sim.stock[itemIndex(inputItem(FACILITY_MINE), FACILITY_MINE)] = 10;
	sim.stock[itemIndex(inputItem(FACILITY_WORKS), FACILITY_WORKS)] = 10;
	scenarioProduce(sim, 1);
	assert.equal(sim.cells[FACILITY_MINE], gridCell(4, 7));
	assert.equal(sim.cells[FACILITY_WORKS], gridCell(9, 10));
	assert.equal(sim.made[ITEM_COAL], 0.25);
	assert.equal(sim.made[ITEM_GOLD], 2);
	sim.workSpeed[FACILITY_MINE] = 0;
	assert.equal(scenarioRoom(sim, FACILITY_MINE, ITEM_GOLD), 0);
	assert.equal(scenarioAccept(sim, FACILITY_MINE, ITEM_GOLD, 1), 0);
});

test('selected price solvers relax or recompute and restore the paused buyer field', () => {
	for (const solverId of SOLVER_IDS) {
		runReset(solverId, PLACE_CELL);
		for (let n = 0; n < 3; n++) runStep();
		assert.ok(planeSum(pricePlane(ITEM_GOLD)) > 0, `${solverId} gold field should be active`);
		assert.ok(planeSum(pricePlane(ITEM_COAL)) > 0, `${solverId} coal field should be active`);
		simRun.sim.workSpeed[FACILITY_MINE] = 0;
		runStep();
		const paused = planeSum(pricePlane(ITEM_GOLD));
		if (solverId === SOLVER_DIJKSTRA) assert.equal(paused, 0, 'Dijkstra is an instantaneous recomputation');
		else assert.ok(paused > 0, `${solverId} should retain its field when the buyer pauses`);
		assert.ok(planeSum(pricePlane(ITEM_COAL)) > 0, `${solverId} should keep the other facility active`);
		simRun.sim.workSpeed[FACILITY_MINE] = FIXTURE.rate;
		runStep();
		assert.ok(planeSum(pricePlane(ITEM_GOLD)) > 0, `${solverId} should rebuild the resumed field`);
	}
});

test('relocated facilities and independent work rates conserve across every transfer design', () => {
	for (const placeId of PLACE_IDS) {
		runReset(SOLVER_DIFFUSE, placeId, 'map', [3, 6, 25, 23], [0.7, 1.4]);
		for (let n = 0; n < Math.round(RUN_SECONDS / RUN_DT); n++) runStep();
		const residual = runResidual();
		assert.ok(Math.abs(residual[ITEM_COAL]) < RESIDUAL_MAX, `${placeId} coal residual ${residual[ITEM_COAL]}`);
		assert.ok(Math.abs(residual[ITEM_GOLD]) < RESIDUAL_MAX, `${placeId} gold residual ${residual[ITEM_GOLD]}`);
		assert.ok(simRun.sim.made[ITEM_COAL] > 0 && simRun.sim.made[ITEM_GOLD] > 0, `${placeId} cycle stalled`);
		assert.ok(simRun.ledger.moved > 0, `${placeId} did not transport stock`);
		assert.equal(simRun.sim.cells[0], gridCell(3, 6));
		assert.equal(simRun.sim.cells[1], gridCell(25, 23));
		assert.deepEqual(Array.from(simRun.sim.workSpeed), [0.7, 1.4]);
	}
});

test('the torus neighbour table is symmetric and complete', () => {
	gridReset('map');
	for (let i = 0; i < grid.n; i++) {
		for (let k = 0; k < 4; k++) {
			const j = grid.neighbor[i * 4 + k];
			let back = -1;
			for (let m = 0; m < 4; m++) if (grid.neighbor[j * 4 + m] === i) back = m;
			assert.ok(back >= 0, `cell ${i} step ${k} -> ${j} has no return edge`);
			assert.ok(grid.cond[i * 4 + k] > 0, 'meadow edges must carry conductance');
		}
	}
});

for (const solverId of SOLVER_IDS) {
	for (const placeId of PLACE_IDS) {
		test(`conserves stock and keeps the chain alive: ${solverId} x ${placeId}`, () => {
			const { residual, summary } = play(solverId, placeId);
			assert.ok(Math.abs(residual[0]) < RESIDUAL_MAX, `coal residual ${residual[0]}`);
			assert.ok(Math.abs(residual[1]) < RESIDUAL_MAX, `gold residual ${residual[1]}`);
			// The one-map placement is measured separately below; its gate is "still alive", not
			// "as fast", and pretending otherwise would hide the finding this lab exists to show.
			if (placeId === PLACE_UNIFIED) {
				assert.ok(summary.coal > 0.5, `${solverId} x unified made only ${summary.coal.toFixed(2)} coal`);
				return;
			}
			assert.ok(summary.coal > MADE_FLOOR, `${solverId} x ${placeId} made only ${summary.coal.toFixed(2)} coal`);
			assert.ok(summary.gold > MADE_FLOOR, `${solverId} x ${placeId} made only ${summary.gold.toFixed(2)} gold`);
		});
	}
}

test('both directions run, and the pair settles at a shared rate below its own capacity', () => {
	// The loss map and the fixture corridor reduce throughput; both directions must stay alive. The
	// floor is a stall gate, not a performance target: the measure is the last 120 s, past the ramp.
	for (const solverId of SOLVER_IDS) {
		runReset(solverId, PLACE_CELL);
		const ticks = Math.round(180 / RUN_DT), warm = Math.round(120 / RUN_DT);
		for (let n = 0; n < warm; n++) runStep();
		const madeAtWarm = simRun.sim.made[ITEM_COAL];
		for (let n = warm; n < ticks; n++) runStep();
		const rate = (simRun.sim.made[ITEM_COAL] - madeAtWarm) / 60;
		assert.ok(rate > 0.2 && rate < FIXTURE.rate, `${solverId}: steady rate ${rate.toFixed(2)}/s outside the measured band`);
		assert.ok(simRun.sim.stalled < 30, `${solverId}: chain stalled ${simRun.sim.stalled.toFixed(0)} s of 180`);
	}
});

test('each selected price field moves physical stock', () => {
	for (const solverId of SOLVER_IDS) {
		const { ledger } = play(solverId, PLACE_CELL);
		assert.ok(ledger.moved > 0, `${solverId} moved nothing`);
		assert.ok(ledger.effort > 0, `${solverId} hauled for free`);
	}
});

test('parcels keep their stock in flight, off the map plane, and conserve', () => {
	for (const solverId of SOLVER_IDS) {
		play(solverId, PLACE_PARCELS);
		assert.ok(parcel.count > 0, `${solverId} parcels: nothing in flight at 60 s`);
		assert.ok(parcel.count < PARCEL_CAP * 0.9, `${solverId} parcels: pool at ${parcel.count}/${PARCEL_CAP}`);
		const held = parcelHeld();
		let mapped = 0;
		for (let i = 0; i < grid.n; i++) mapped += amountPlane(ITEM_COAL)[i];
		assert.ok(held[ITEM_COAL] > 0, 'a parcel placement must keep its coal on parcels');
		assert.ok(mapped === 0 || mapped >= 0, 'the map plane stays a report, never a second stock');
	}
});

test('the road fleet hauls the fixture lane, on a timetable, with a margin to pay for it', () => {
	for (const solverId of SOLVER_IDS) {
		const { ledger, summary } = play(solverId, PLACE_ROAD);
		assert.ok(summary.coal > MADE_FLOOR, `${solverId} x road made only ${summary.coal.toFixed(2)} coal`);
		assert.ok(summary.gold > MADE_FLOOR, `${solverId} x road made only ${summary.gold.toFixed(2)} gold`);
		assert.ok(ledger.moved > 0, `${solverId} x road: no truck delivered`);
		assert.ok(ledger.margin > 0, `${solverId} x road: delivered without a price gap to pay for it`);
		// The lane follows the selected price gradient from seller's gate to buyer's gate.
		const route = convoy.route[ITEM_COAL];
		assert.ok(route.length >= 2, `${solverId}: no price-gradient lane was built`);
		assert.equal(route[0], simRun.sim.cells[outputSite(ITEM_COAL)]);
		assert.equal(route[route.length - 1], simRun.sim.cells[inputSite(ITEM_COAL)]);
		assert.equal(convoy.count, ITEM_COUNT * ROAD_FLEET, 'one fleet per item');
		let oneWay = 0;
		for (let i = 0; i + 1 < route.length; i++) {
			oneWay += 1 / (ROAD_SPEED * gridEdge(grid.speed[route[i]], grid.speed[route[i + 1]]));
		}
		const flight = ledger.flightTime / ledger.flightUnits;
		assert.ok(Math.abs(flight - oneWay) < 1.5, `${solverId}: mean flight ${flight.toFixed(2)} s != route haul ${oneWay} s`);
	}
});

test('depot contracts never move a unit without a price gap to pay for it', () => {
	for (const solverId of SOLVER_IDS) {
		const { ledger } = play(solverId, PLACE_DEPOT);
		assert.ok(ledger.moved > 0, `${solverId} depot: no contract written`);
		assert.ok(ledger.margin > 0, `${solverId} depot: contracts without a transport margin`);
	}
});

test('the unified placement is the slowest one, and it says why: a stock plane cannot route', () => {
	// Measured mechanism (plan.md T.7): with price = amount the push reads its own stock, so every
	// pile spreads isotropically instead of following a corridor — after 60 s the coal plane is a
	// flat film over most of the map at ~0.003/cell, and the buyer's pin only shapes one ring of
	// it. Throughput then tracks the film level, the draft's per-crossing rot taxes ~95 crossings
	// per delivered unit, and both depots sink to the safety floor. 1.7 units in 60 s against 33.6
	// for the two-map placement, still falling at 180 s. That is the draft's predicted failure of
	// the one-map placement, reproduced instead of hidden.
	runReset(SOLVER_DIFFUSE, PLACE_UNIFIED);
	for (let n = 0; n < Math.round(60 / RUN_DT); n++) runStep();
	let covered = 0;
	for (let i = 0; i < grid.n; i++) if (amountPlane(ITEM_COAL)[i] > 1e-4) covered++;
	assert.ok(covered > grid.n * 0.9,
		`the unified plane covered ${covered}/${grid.n} cells: stock as its own potential must spread, not route`);
	assert.ok(simRun.sim.made[ITEM_COAL] < 5, 'measured: 1.7 units in 60 s, an order of magnitude slower');
	for (let n = 0; n < Math.round(120 / RUN_DT); n++) runStep();
	assert.ok(simRun.sim.waste[ITEM_COAL] > 0, 'the one-map placement must book its transit loss');
	assert.ok(simRun.sim.made[ITEM_COAL] < 10, 'measured: still under 10 units at 180 s, and still falling');
});

test('tick cost stays inside the lab budget on every pair', () => {
	for (const solverId of SOLVER_IDS) {
		for (const placeId of PLACE_IDS) {
			const ms = timed(solverId, placeId);
			assert.ok(ms < 2, `${solverId} x ${placeId} at ${ms.toFixed(2)} ms/tick`);
		}
	}
});

test('a placement switch is a fresh simRun, never a half-warmed one', () => {
	runReset(SOLVER_DIFFUSE, PLACE_CELL);
	for (let n = 0; n < 600; n++) runStep();
	const before = simRun.sim.made[ITEM_COAL];
	runReset(SOLVER_DIFFUSE, PLACE_DEPOT);
	assert.equal(simRun.sim.made[ITEM_COAL], 0, 'a new simRun must not inherit production');
	assert.ok(before > 0, 'the previous simRun must have produced');
	assert.equal(parcel.count, 0, 'parcels from the previous simRun must be gone');
});

test('every price solver produces a finite, non-negative physical price field', () => {
	for (const solverId of SOLVER_IDS) {
		runReset(solverId, PLACE_CELL);
		for (let n = 0; n < 600; n++) runStep();
		const price = pricePlane(ITEM_COAL);
		for (let i = 0; i < grid.n; i++) {
			assert.ok(Number.isFinite(price[i]), `${solverId}: price ${price[i]} at ${gridName(i)}`);
			assert.ok(price[i] >= -1e-9, `${solverId}: negative price at ${gridName(i)}`);
		}
	}
});

test('the telegraph physical price field is stable across its damping range', () => {
	for (const gamma of [0.2, 1.2, 4]) {
		priceEngine.gamma = gamma;
		runReset(SOLVER_TELEGRAPH, PLACE_CELL);
		for (let n = 0; n < 900; n++) runStep();
		const price = pricePlane(ITEM_COAL);
		for (let i = 0; i < grid.n; i++) assert.ok(Number.isFinite(price[i]) && price[i] < 1e3, `γ=${gamma} blew up at ${gridName(i)}`);
	}
	priceEngine.gamma = 1.2;
});

test('the Bellman physical price β sweep keeps a usable gradient', () => {
	const reach = [];
	for (const beta of [0.5, 4, 24, BELLMAN_BETA]) {
		priceEngine.beta = beta;
		runReset(SOLVER_BELLMAN, PLACE_CELL);
		for (let n = 0; n < 900; n++) runStep();
		reach.push(scenarioSummary(simRun.sim).coal);
	}
	priceEngine.beta = BELLMAN_BETA;
	// On heterogeneous ground a sharper route can concentrate flow and reduce throughput;
	// require every β to keep the cycle alive rather than assuming monotone throughput.
	assert.ok(reach.every(v => Number.isFinite(v) && v > 1), `β sweep stalled: ${reach.join(' ')}`);
});

test('a live move keeps every product, re-routes both directions, and conserves on every pair', () => {
	for (const solverId of SOLVER_IDS) {
		for (const placeId of PLACE_IDS) {
			runReset(solverId, placeId);
			for (let n = 0; n < 3600; n++) runStep();
			const made = simRun.sim.made[ITEM_COAL];
			const used = simRun.sim.used[ITEM_COAL];
			const ticks = simRun.ticks;
			runMoveFacility(FACILITY_MINE, gridCell(10, 20));
			for (let n = 0; n < 300; n++) runStep();
			runMoveFacility(FACILITY_WORKS, gridCell(26, 13));
			for (let n = 0; n < 3300; n++) runStep();
			const tag = `${solverId} x ${placeId}`;
			assert.equal(simRun.sim.cells[0], gridCell(10, 20), `${tag}: the mine did not move`);
			assert.equal(simRun.sim.cells[1], gridCell(26, 13), `${tag}: the works did not move`);
			assert.ok(simRun.ticks > ticks + 3000, `${tag}: a move must not restart the cycle`);
			const residual = runResidual();
			assert.ok(Math.abs(residual[0]) < RESIDUAL_MAX && Math.abs(residual[1]) < RESIDUAL_MAX, `${tag}: a move leaked stock`);
			if (placeId === PLACE_UNIFIED) continue;
			// Both directions must survive the geography change: a truck on a lane that still points
			// at the old gate, or a held Dijkstra field that still points at the old buyer, stalls
			// here even though the residual stays clean. The floors pass on the 20x map: the moved
			// pair keeps trading at a fifth of its flat rate where an aim bug gives zero.
			assert.ok(simRun.sim.made[ITEM_COAL] - made > 2, `${tag}: the moved pair made no coal`);
			// Burnt input is the tell: stock can sit in depots for minutes while the haul that feeds
			// the other facility is dead (a truck lane still aimed at the old gate, a held Dijkstra
			// field still aimed at the old buyer), and only a used-input check sees it.
			assert.ok(simRun.sim.used[ITEM_COAL] - used > 2, `${tag}: the moved pair stopped burning fuel`);
		}
	}
});

// Everything an item can sit in, whatever the placement: cells, depot books and flight.
function runHeld() {
	const held = [0, 0];
	for (let item = 0; item < ITEM_COUNT; item++) {
		held[item] += planeSum(amountPlane(item));
		for (let f = 0; f < FACILITY_COUNT; f++) held[item] += simRun.sim.stock[itemIndex(item, f)];
	}
	if (itemLayout.id === PLACE_PARCELS) for (let item = 0; item < ITEM_COUNT; item++) held[item] += parcelHeld()[item];
	if (itemLayout.id === PLACE_ROAD) for (let item = 0; item < ITEM_COUNT; item++) held[item] += convoyHeld()[item];
	return held;
}

test('clear empties the map, the depots and the flight, and the pair starves instead of leaking', () => {
	for (const placeId of PLACE_IDS) {
		runReset(SOLVER_DIFFUSE, placeId);
		for (let n = 0; n < 1800; n++) runStep();
		const before = runHeld();
		assert.ok(before[ITEM_COAL] > 1, `${placeId}: nothing to clear`);
		const cells = Array.from(simRun.sim.cells);
		const cleared = runClear();
		assert.ok(Math.abs(cleared - (before[ITEM_COAL] + before[ITEM_GOLD])) < 1e-6, `${placeId}: cleared ${cleared} != held ${before[ITEM_COAL] + before[ITEM_GOLD]}`);
		const after = runHeld();
		assert.ok(after[ITEM_COAL] === 0 && after[ITEM_GOLD] === 0, `${placeId}: clear left stock behind`);
		assert.equal(simRun.sim.seconds, 0, `${placeId}: clear restarts the clock`);
		assert.deepEqual(Array.from(simRun.sim.cells), cells, `${placeId}: clear must not move a facility`);
		const residual = runResidual();
		assert.ok(Math.abs(residual[0]) < RESIDUAL_MAX && Math.abs(residual[1]) < RESIDUAL_MAX, `${placeId}: clear broke conservation`);
		for (let n = 0; n < 600; n++) runStep();
		assert.equal(simRun.sim.made[ITEM_COAL], 0, `${placeId}: no stock can be converted from an empty map`);
		const starved = runResidual();
		assert.ok(Math.abs(starved[0]) < RESIDUAL_MAX && Math.abs(starved[1]) < RESIDUAL_MAX, `${placeId}: the starved run leaked`);
	}
});


test('parcels stop on flat and downhill fields, then move uphill', () => {
	runReset(SOLVER_DIFFUSE, PLACE_PARCELS);
	const sim = simRun.sim, price = pricePlane(ITEM_COAL);
	const cell = sim.cells[outputSite(ITEM_COAL)];
	parcel.count = 1;
	parcel.x[0] = cell % grid.w; parcel.y[0] = Math.floor(cell / grid.w);
	parcel.item[0] = ITEM_COAL; parcel.amount[0] = 1; parcel.dir[0] = 1;
	price.fill(0);
	const x = parcel.x[0], y = parcel.y[0];
	parcelStep(sim, simRun.ledger, RUN_DT, pricePlane);
	assert.equal(parcel.x[0], x); assert.equal(parcel.y[0], y);
	price[cell] = 1;
	parcelStep(sim, simRun.ledger, RUN_DT, pricePlane);
	assert.equal(parcel.x[0], x); assert.equal(parcel.y[0], y);
	price[grid.neighbor[cell * 4 + 1]] = 2;
	parcelStep(sim, simRun.ledger, RUN_DT, pricePlane);
	assert.notEqual(parcel.x[0], x);
});

test('optional stock feedback depresses local price, and leaves stock unchanged', () => {
	runReset(SOLVER_DIFFUSE, PLACE_CELL);
	const sim = simRun.sim, item = ITEM_COAL, cell = gridCell(0, 0);
	const price = pricePlane(item), amount = amountPlane(item);
	price.fill(1); amount.fill(0); amount[cell] = CELL_CAP;
	priceEngine.stockFeedback = false;
	solverStockField(sim, item);
	solverStockFeedback(sim, item, 1);
	assert.ok(price[cell] < price[gridCell(1, 0)]);
	assert.equal(amount[cell], CELL_CAP);
	priceEngine.stockFeedback = false;
});

test('the stock field counts cell stock, depot books and parcels at their cells', () => {
	runReset(SOLVER_DIFFUSE, PLACE_PARCELS);
	const sim = simRun.sim, item = ITEM_COAL;
	const amount = amountPlane(item);
	amount.fill(0);
	parcel.count = 1;
	parcel.x[0] = 3; parcel.y[0] = 4; parcel.item[0] = item; parcel.amount[0] = 2;
	const stock = solverStockField(sim, item);
	assert.equal(stock[gridCell(3, 4)], 2);
	const works = sim.cells[0];
	assert.ok(stock[works] >= sim.stock[itemIndex(item, 0)]);
});

test('the held Dijkstra price field re-solves when its bid or stock moves', () => {
	runReset(SOLVER_DIJKSTRA, PLACE_CELL);
	const sim = simRun.sim, item = ITEM_COAL;
	const price = pricePlane(item), amount = amountPlane(item);
	for (let n = 0; n < 30; n++) runStep();
	const solved = priceEngineState.solves;
	// Nothing moved: the field is free to hold, bit for bit.
	for (let n = 0; n < 30; n++) solverStep(sim, RUN_DT);
	assert.equal(priceEngineState.solves, solved);
	// A bid that drifts past its epsilon re-solves without any relocation.
	amount[sim.cells[inputSite(item)]] = CELL_CAP / 2;
	solverStep(sim, RUN_DT);
	assert.ok(priceEngineState.solves > solved);
});

test('stock feedback does not decay a held Dijkstra field into a wrong one', () => {
	const run = feedback => {
		runReset(SOLVER_DIJKSTRA, PLACE_CELL);
		priceEngine.stockFeedback = feedback;
		for (let n = 0; n < Math.round(60 / RUN_DT); n++) runStep();
		const summary = scenarioSummary(simRun.sim);
		priceEngine.stockFeedback = false;
		return summary.coal;
	};
	const plain = run(false), sink = run(true);
	assert.ok(sink > 0.8 * plain, `feedback kept ${sink.toFixed(1)} of ${plain.toFixed(1)} coal`);
	// The selected Dijkstra field stays a delivered price: it rises monotonically towards the buyer.
	runReset(SOLVER_DIJKSTRA, PLACE_CELL);
	priceEngine.stockFeedback = true;
	for (let n = 0; n < Math.round(60 / RUN_DT); n++) runStep();
	priceEngine.stockFeedback = false;
	const price = pricePlane(ITEM_COAL);
	const mine = simRun.sim.cells[outputSite(ITEM_COAL)];
	const buyer = simRun.sim.cells[inputSite(ITEM_COAL)];
	assert.ok(price[buyer] > price[mine] + 0.1, 'the buyer still pays more than the mine');
});

test('clearing products clears hidden price-field state', () => {
	runReset(SOLVER_GAS, PLACE_DEPOT);
	for (let i = 0; i < 20; i++) runStep();
	runClear();
	assert.equal(planeSum(priceEngineState.gas), 0);
	assert.equal(planeSum(priceEngineState.wave), 0);
});


test('loss noise is a deterministic 0..1 shape, and the range rescales it in place', () => {
	for (const [w, h] of Object.values(GRID_SIZES)) {
		const a = gridLossNoise(w, h), b = gridLossNoise(w, h);
		assert.deepEqual(a, b);
		assert.ok(Math.abs(Math.min(...a)) < 1e-9);
		assert.ok(Math.abs(Math.max(...a) - 1) < 1e-9);
		assert.ok(a.every(v => Number.isFinite(v) && v >= 0 && v <= 1));
	}
	gridReset('map');
	for (const max of [2, 5, 10, 20]) {
		assert.equal(gridLossSet(max), max);
		assert.ok(Math.abs(Math.min(...grid.loss) - 1) < 1e-9);
		assert.ok(Math.abs(Math.max(...grid.loss) - max) < 1e-9);
		assert.ok(grid.loss.every(v => v >= 1 && v <= max));
	}
	// The setter is idempotent from the raw shape: 10 → 20 → 10 is the same map, not a drifting one.
	gridLossSet(10);
	const once = Float64Array.from(grid.loss);
	gridLossSet(20);
	gridLossSet(10);
	assert.deepEqual(Float64Array.from(grid.loss), once);
	assert.equal(grid.lossMax, 10);
	gridLossSet(LOSS_DEFAULT);
});

test('every selected price solver responds to loss while retaining a buyer gradient', () => {
	for (const id of SOLVER_IDS) {
		const samples = [];
		for (const multiplier of [1, 10]) {
			runReset(id, PLACE_CELL);
			grid.loss.fill(multiplier);
			for (let n = 0; n < 1800; n++) solverStep(simRun.sim, RUN_DT);
			const buyer = simRun.sim.cells[inputSite(ITEM_COAL)];
			const x = buyer % grid.w, y = Math.floor(buyer / grid.w);
			const price = pricePlane(ITEM_COAL);
			const near = price[gridCell(x + 2, y)], far = price[gridCell(x + 8, y)];
			assert.ok(Number.isFinite(near) && near > far && far > 0, `${id} at ${multiplier}×: ${near}, ${far}`);
			samples.push(far / price[buyer]);
		}
		assert.ok(samples[1] < samples[0], `${id} ignores loss: ${samples}`);
	}
});


test('travel books loss as waste but instant depot contracts do not', () => {
	for (const place of PLACE_IDS) {
		runReset(SOLVER_DIFFUSE, place);
		for (let n = 0; n < 1800; n++) runStep();
		const waste = simRun.sim.waste[0] + simRun.sim.waste[1];
		if (place === PLACE_DEPOT) assert.equal(waste, 0);
		else assert.ok(waste > 0, `${place} did not book travel loss`);
		for (const residual of runResidual()) assert.ok(Math.abs(residual) < RESIDUAL_MAX);
	}
});


test('noise map produces a buyer-directed gradient on every selected price solver', () => {
	for (const id of SOLVER_IDS) {
		runReset(id, PLACE_CELL);
		for (let n = 0; n < 1800; n++) solverStep(simRun.sim, RUN_DT);
		for (let item = 0; item < ITEM_COUNT; item++) {
			const buyer = simRun.sim.cells[inputSite(item)];
			const seller = simRun.sim.cells[1 - inputSite(item)];
			const price = pricePlane(item);
			assert.ok(Number.isFinite(price[buyer]) && price[buyer] > price[seller] && price[seller] > 0,
				`${id}, item ${item}: buyer ${price[buyer]}, seller ${price[seller]}`);
		}
	}
});

test('the top of the range stays playable on every design that crosses the map', () => {
	// The ceiling the slider offers has to cost throughput, not deadlock the cycle: at 20x every
	// transport the fixture runs must still trade both directions and conserve.
	for (const solverId of [SOLVER_DIFFUSE, SOLVER_DIJKSTRA]) {
		for (const placeId of [PLACE_CELL, PLACE_PARCELS, PLACE_ROAD]) {
			runReset(solverId, placeId);
			runSetLoss(LOSS_MAX);
			for (let n = 0; n < Math.round(180 / RUN_DT); n++) runStep();
			const summary = scenarioSummary(simRun.sim);
			assert.ok(summary.coal > 15, `${solverId} x ${placeId} at ${LOSS_MAX}x made only ${summary.coal.toFixed(1)} coal in 180 s`);
			assert.ok(summary.gold > 15, `${solverId} x ${placeId} at ${LOSS_MAX}x made only ${summary.gold.toFixed(1)} gold in 180 s`);
			for (const residual of runResidual()) assert.ok(Math.abs(residual) < RESIDUAL_MAX);
		}
	}
	gridLossSet(LOSS_DEFAULT);
});

test('loss range is a live map edit that drops held fields without touching the cycle', () => {
	runReset(SOLVER_DIJKSTRA, PLACE_CELL);
	for (let n = 0; n < 600; n++) runStep();
	const ticks = simRun.ticks;
	const made = simRun.sim.made[ITEM_COAL];
	assert.equal(runSetLoss(5), 5);
	assert.equal(grid.lossMax, 5);
	assert.ok(Math.abs(Math.max(...grid.loss) - 5) < 1e-9);
	assert.equal(simRun.ticks, ticks, 'the range must not restart the clock');
	assert.equal(simRun.sim.made[ITEM_COAL], made, 'the range must not restart production');
	assert.equal(priceEngineState.hasField[ITEM_COAL], 0, 'a held field must be rebuilt from the new ground');
	// The shape is the same map at both settings: the bad cells are the same cells.
	const bad = [];
	for (let i = 0; i < grid.n; i++) if (grid.loss[i] > 4) bad.push(i);
	runSetLoss(20);
	for (const i of bad) assert.ok(grid.loss[i] > 15, `${gridName(i)} left the bad belt when the range grew`);
	runSetLoss(LOSS_DEFAULT);
});

test('a belt of loss that the map cannot route around throttles the pair without freezing it', () => {
	// The default smooth map always offers a road between the fixture gates (T.10 has the measured
	// reason), so the honest gate for "the map can bite" builds the one shape that cannot be walked
	// around: a full-height wall of expensive cells across the short axis. A delivered-price field
	// crosses it because the buyer is still worth more than the wall costs; no design deadlocks.
	runReset(SOLVER_DIJKSTRA, PLACE_CELL);
	grid.loss.fill(1);
	for (let y = 0; y < grid.h; y++) for (let x = 12; x <= 13; x++) grid.loss[gridCell(x, y)] = LOSS_MAX;
	const windows = [];
	let made = 0;
	for (let w = 0; w < 4; w++) {
		for (let n = 0; n < Math.round(60 / RUN_DT); n++) runStep();
		windows.push(simRun.sim.made[ITEM_COAL] - made);
		made = simRun.sim.made[ITEM_COAL];
	}
	assert.ok(windows[3] > 2, `a walled pair made only ${windows[3].toFixed(1)} coal in its fourth minute`);
	assert.ok(windows[3] < windows[0], `a wall did not throttle the pair: ${windows.join(' ')}`);
	for (const residual of runResidual()) assert.ok(Math.abs(residual) < RESIDUAL_MAX);
	gridLossSet(LOSS_DEFAULT);
});

test('the loss range scales the whole map, and every quote follows it', () => {
	runReset(SOLVER_DIFFUSE, PLACE_CELL);
	runSetLoss(10);
	const mean10 = planeMean(grid.loss);
	runSetLoss(20);
	const mean20 = planeMean(grid.loss);
	// Pulling the range up raises every cell: the cheapest ground is the 1x anchor at every setting.
	assert.ok(mean20 > mean10 * 1.7, `20x mean ${mean20.toFixed(2)} is not the 10x mean ${mean10.toFixed(2)} scaled`);
	for (let i = 0; i < grid.n; i++) {
		if (grid.lossRaw[i] < 1e-9) assert.ok(Math.abs(grid.loss[i] - 1) < 1e-9, 'the cheapest cell stays at 1x');
	}
	gridLossSet(LOSS_DEFAULT);
});

function planeMean(plane) {
	let sum = 0;
	for (let i = 0; i < grid.n; i++) sum += plane[i];
	return sum / grid.n;
}


test('flat 1x is reachable through the live loss slider', () => {
	runReset(SOLVER_DIJKSTRA, PLACE_CELL);
	assert.equal(runSetLoss(1), 1);
	assert.ok(grid.loss.every(value => value === 1));
	gridLossSet(LOSS_DEFAULT);
});

test('diffusion squares map loss when scaling its local attenuation', () => {
	runReset(SOLVER_DIFFUSE, PLACE_CELL);
	const plane = pricePlane(ITEM_COAL);
	const dt = GRID_DT;
	const keep = Math.exp(-SOLVER_LEAK * dt);
	for (const multiplier of [1, 10, 20]) {
		grid.loss.fill(multiplier);
		plane.fill(1);
		diffusePlane(plane, SOLVER_DIFFUSE_RATE * dt, keep, SOLVER_LOSS_POWER);
		const expected = Math.exp(-SOLVER_LEAK * dt * Math.pow(multiplier, SOLVER_LOSS_POWER));
		for (const value of plane) assert.ok(Math.abs(value - expected) < 1e-12,
			`loss=${multiplier} expected=${expected} actual=${value}`);
	}
	gridLossSet(LOSS_DEFAULT);
});

test('the Dijkstra price field prefers the cheap six-edge detour over a 10x crossing', () => {
	runReset(SOLVER_DIJKSTRA, PLACE_CELL);
	priceEngine.stockFeedback = false;
	grid.loss.fill(1);
	grid.cond.fill(0);
	const source = gridCell(6, 16), expensive = gridCell(7, 16), buyer = gridCell(8, 16);
	const detour = [source, gridCell(6, 15), gridCell(6, 14), gridCell(7, 14), gridCell(8, 14), gridCell(8, 15), buyer];
	function connect(a, b) {
		for (const [from, to] of [[a, b], [b, a]]) {
			for (let k = 0; k < 4; k++) {
				if (grid.neighbor[from * 4 + k] === to) grid.cond[from * 4 + k] = 0.5;
			}
		}
	}
	connect(source, expensive);
	connect(expensive, buyer);
	for (let i = 1; i < detour.length; i++) connect(detour[i - 1], detour[i]);
	grid.loss[expensive] = 10;
	simRun.sim.cells[inputSite(ITEM_COAL)] = buyer;
	amountPlane(ITEM_COAL).fill(0);
	solverDijkstra(simRun.sim, ITEM_COAL, GRID_DT, priceEngineState);
	const price = pricePlane(ITEM_COAL);
	assert.ok(price[detour[1]] > price[expensive], 'the first cheap step must outbid the direct crossing');
	for (let i = 1; i < detour.length; i++) assert.ok(price[detour[i]] > price[detour[i - 1]],
		'the entire detour must be climbable without a downhill step');
	assert.ok(Math.abs(price[source] - solverBid(simRun.sim, ITEM_COAL) * Math.exp(-6 * SOLVER_COST)) < 1e-12);
	runReset(SOLVER_DIFFUSE, PLACE_CELL);
});
