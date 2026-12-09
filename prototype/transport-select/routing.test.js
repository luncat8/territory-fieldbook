// Owns: loss acceptance — per-edge cargo loss and selected price-field gradients in a controlled corridor.
// Edit for: actual cell, parcel and road movement around one 10x crossing.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['grid.js', 'heap.js', 'trade.js', 'fields.js', 'placements.js', 'solvers.js', 'parcels.js', 'convoy.js', 'runner.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

function corridor(solverId, placeId, warmTicks = solverId === SOLVER_DIJKSTRA ? 1 : 2400) {
	runReset(solverId, placeId);
	priceEngine.beta = BELLMAN_BETA;
	priceEngine.stockFeedback = false;
	grid.loss.fill(1);
	grid.cond.fill(0);
	const source = gridCell(6, 16), expensive = gridCell(7, 16), buyer = gridCell(8, 16);
	const detour = [source, gridCell(6, 15), gridCell(6, 14), gridCell(7, 14), gridCell(8, 14), gridCell(8, 15), buyer];
	const connect = (a, b) => {
		for (const [from, to] of [[a, b], [b, a]]) {
			for (let k = 0; k < 4; k++) if (grid.neighbor[from * 4 + k] === to) grid.cond[from * 4 + k] = 0.5;
		}
	};
	connect(source, expensive);
	connect(expensive, buyer);
	for (let i = 1; i < detour.length; i++) connect(detour[i - 1], detour[i]);
	grid.loss[expensive] = 10;
	simRun.sim.cells[outputSite(ITEM_COAL)] = source;
	simRun.sim.cells[inputSite(ITEM_COAL)] = buyer;
	placementSyncCells(simRun.sim);
	amountPlane(ITEM_COAL).fill(0);
	solverInvalidate();
	for (let tick = 0; tick < warmTicks; tick++) solverStep(simRun.sim, RUN_DT);
	return { sim: simRun.sim, source, expensive, buyer, detour, price: pricePlane(ITEM_COAL) };
}

function bestGradientNeighbor(cell, price) {
	let best = -1, rise = 0;
	for (let k = 0; k < 4; k++) {
		if (grid.cond[cell * 4 + k] <= 0) continue;
		const next = grid.neighbor[cell * 4 + k];
		const gain = price[next] - price[cell];
		if (gain > rise) { rise = gain; best = next; }
	}
	return best;
}

function connectOneEdge(from, to) {
	for (const [a, b] of [[from, to], [to, from]]) {
		for (let k = 0; k < 4; k++) if (grid.neighbor[a * 4 + k] === b) grid.cond[a * 4 + k] = 0.5;
	}
}

function approx(actual, expected, message) {
	assert.ok(Math.abs(actual - expected) < 1e-12, `${message}: ${actual} != ${expected}`);
}

test('a 10x cell has exactly ten times the per-edge loss of a 1x cell', () => {
	const lostAt = multiplier => {
		runReset(SOLVER_DIJKSTRA, PLACE_CELL);
		grid.loss.fill(multiplier);
		grid.cond.fill(0);
		const from = gridCell(6, 16), to = gridCell(7, 16);
		connectOneEdge(from, to);
		amountPlane(ITEM_COAL).fill(0);
		amountPlane(ITEM_COAL)[from] = 1;
		const price = pricePlane(ITEM_COAL);
		price.fill(0);
		price[to] = 1;
		pushAmount(ITEM_COAL, price, 1, RUN_DT, 0, false, true);
		return fields.lost / fields.moved;
	};
	const loss1 = lostAt(1), loss10 = lostAt(10);
	approx(loss1, LOSS_RATE, '1x loss per unit sent');
	approx(loss10, 10 * loss1, '10x loss must be exactly tenfold');
});

test('fractional parcel and road travel apply tenfold map loss at 10x', () => {
	const parcelLossPerDistance = multiplier => {
		runReset(SOLVER_DIFFUSE, PLACE_PARCELS);
		grid.loss.fill(multiplier);
		grid.cond.fill(0);
		const from = gridCell(6, 16), to = gridCell(7, 16);
		connectOneEdge(from, to);
		const price = pricePlane(ITEM_COAL);
		price.fill(0);
		price[from] = 1;
		price[to] = 2;
		parcel.count = 1;
		parcel.x[0] = from % grid.w;
		parcel.y[0] = Math.floor(from / grid.w);
		parcel.amount[0] = 1;
		parcel.item[0] = ITEM_COAL;
		parcel.payee[0] = outputSite(ITEM_COAL);
		parcel.dir[0] = 1;
		const before = parcel.amount[0], startX = parcel.x[0];
		parcelStep(simRun.sim, simRun.ledger, RUN_DT, pricePlane);
		const distance = parcel.x[0] - startX;
		return (before - parcel.amount[0]) / distance;
	};
	const roadLossPerDistance = multiplier => {
		runReset(SOLVER_DIJKSTRA, PLACE_ROAD);
		grid.loss.fill(multiplier);
		grid.cond.fill(0);
		const from = gridCell(6, 16), to = gridCell(7, 16);
		connectOneEdge(from, to);
		convoy.route[ITEM_COAL] = Int32Array.of(from, to);
		const truck = ITEM_COAL * ROAD_FLEET;
		convoy.dir[truck] = 1;
		convoy.leg[truck] = 0;
		convoy.frac[truck] = 0;
		convoy.load[truck] = 1;
		const distance = ROAD_SPEED * gridEdge(grid.speed[from], grid.speed[to]) * 0.1;
		convoyStep(simRun.sim, simRun.ledger, 0.1);
		return (1 - convoy.load[truck]) / distance;
	};
	for (const [name, lossAt] of [['parcel', parcelLossPerDistance], ['road', roadLossPerDistance]]) {
		const loss1 = lossAt(1), loss10 = lossAt(10);
		approx(loss1, LOSS_RATE, `${name}: 1x loss per cell distance`);
		approx(loss10, 10 * loss1, `${name}: 10x loss must be exactly tenfold`);
	}
});

test('every selected price field routes cell and parcel cargo around the 10x crossing', () => {
	for (const solverId of SOLVER_IDS) {
		const cellRun = corridor(solverId, PLACE_CELL);
		assert.ok(cellRun.price[cellRun.detour[1]] > cellRun.price[cellRun.expensive],
			`${solverId}: the first detour cell must outprice the costly crossing`);
		amountPlane(ITEM_COAL).fill(0);
		amountPlane(ITEM_COAL)[cellRun.source] = 1;
		pushAmount(ITEM_COAL, cellRun.price, PUSH_RATE, RUN_DT, 0, false, true);
		assert.ok(amountPlane(ITEM_COAL)[cellRun.detour[1]] > amountPlane(ITEM_COAL)[cellRun.expensive],
			`${solverId}: actual cell flow did not favor the lower-loss route`);

		const parcelRun = corridor(solverId, PLACE_PARCELS);
		parcel.count = 1;
		parcel.x[0] = parcelRun.source % grid.w;
		parcel.y[0] = Math.floor(parcelRun.source / grid.w);
		parcel.amount[0] = 0.4;
		parcel.item[0] = ITEM_COAL;
		parcel.payee[0] = outputSite(ITEM_COAL);
		parcel.dir[0] = parcelHeading(parcelRun.source, parcelRun.buyer);
		let crossed = false;
		for (let tick = 0; tick < 900 && parcel.count; tick++) {
			parcelStep(parcelRun.sim, simRun.ledger, RUN_DT, pricePlane);
			if (gridCell(Math.round(parcel.x[0]), Math.round(parcel.y[0])) === parcelRun.expensive) crossed = true;
		}
		assert.equal(crossed, false, `${solverId}: parcel crossed the 10x cell`);
		assert.ok(simRun.ledger.moved > 0, `${solverId}: parcel cargo did not reach the buyer along the detour`);

		const roadRun = corridor(solverId, PLACE_ROAD);
		convoyUpdateLanes(roadRun.sim);
		assert.deepEqual(Array.from(convoy.route[ITEM_COAL]), roadRun.detour,
			`${solverId}: road lane did not trace its selected field around the costly cell`);
	}
});

test('Dijkstra field exposes the least-loss route price at the source', () => {
	const run = corridor(SOLVER_DIJKSTRA, PLACE_CELL);
	const direct = run.price[run.expensive] * Math.exp(-solverEdgeCost(run.source, run.expensive, 0.5));
	const around = run.price[run.detour[1]] * Math.exp(-solverEdgeCost(run.source, run.detour[1], 0.5));
	const fullDetourQuote = run.price[run.buyer] * Math.exp(-6 * solverStepCost(0.5));
	const fullCrossingQuote = run.price[run.buyer] * Math.exp(-11 * solverStepCost(0.5));
	assert.ok(fullDetourQuote > fullCrossingQuote, 'six normal-loss edges must outbid the 10x crossing');
	assert.ok(Math.abs(run.price[run.source] - fullDetourQuote) < 1e-12, 'source price must equal the best complete route');
	assert.ok(around > direct, `detour price ${around} must beat crossing price ${direct}`);
});
