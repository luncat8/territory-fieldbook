// Owns: the loss-range throughput probe across selected price fields and item placements.
// Cell, parcel and road movers follow the selected solver's loss-aware price gradient.
// Edit for: the ranges and seconds probed. Simulation law lives in prototype/transport-select.
// Usage: node transport-loss-range.js [seconds]   (default 120; the rate is read over the last 60 s)
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..', 'prototype/transport-select');
const SCRIPTS = ['grid.js', 'heap.js', 'trade.js', 'fields.js', 'placements.js', 'solvers.js', 'parcels.js', 'convoy.js', 'runner.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });

const SECONDS = Number(process.argv[2] || 120);
const WARM = Math.max(30, SECONDS - 60);
const WARM_TICKS = Math.round(WARM / RUN_DT);
const TICKS = Math.round(SECONDS / RUN_DT);

function run(solver, place, max) {
	runReset(solver, place);
	runSetLoss(max);
	for (let n = 0; n < WARM_TICKS; n++) runStep();
	const madeAtWarm = simRun.sim.made[ITEM_COAL];
	const start = process.hrtime.bigint();
	for (let n = WARM_TICKS; n < TICKS; n++) runStep();
	const ms = Number(process.hrtime.bigint() - start) / 1e6 / (TICKS - WARM_TICKS);
	const sim = simRun.sim;
	const residual = runResidual();
	return {
		rate: (sim.made[ITEM_COAL] - madeAtWarm) / (SECONDS - WARM),
		waste: sim.waste[0] + sim.waste[1],
		ms,
		residual: Math.max(Math.abs(residual[0]), Math.abs(residual[1]))
	};
}

const RANGES = [1, 5, 10, 20];
const PLACES = ['cell', 'depot', 'unified', 'parcels', 'road'];
const rows = new Map();
for (const solverId of SOLVER_IDS) {
	for (const placeId of PLACES) {
		const set = {};
		for (const max of RANGES) set[max] = run(solverId, placeId, max);
		rows.set(`${solverId} ${placeId}`, set);
	}
}

const pad = (v, w) => String(v).padStart(w);
console.log(`# loss range — ${SECONDS} s per pair, rate over the last ${SECONDS - WARM} s\n`);
console.log(`| ${pad('solver', 10)} | ${pad('placement', 26)} | ${RANGES.map(m => pad(`${m}x coal/s`, 10)).join(' | ')} | ${pad('ms/tick', 7)} | ${pad('waste @20x', 10)} |`);
console.log(`|${[10, 26, ...RANGES.map(() => 10), 7, 10].map(w => '-'.repeat(w)).join('|')}|`);
for (const [key, set] of rows) {
	const [solverId, placeId] = key.split(' ');
	const last = set[20];
	console.log(`| ${pad(solverId, 10)} | ${pad(PLACE_LABEL[placeId], 26)} | ${RANGES.map(m => pad(set[m].rate.toFixed(3), 10)).join(' | ')} | ${pad(last.ms.toFixed(3), 7)} | ${pad(last.waste.toFixed(2), 10)} |`);
}

const worst = Math.max(...[...rows.values()].flatMap(set => RANGES.map(m => set[m].residual)));
console.log(`\nworst conservation residual ${worst.toExponential(1)}`);
