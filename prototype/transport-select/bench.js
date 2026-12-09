// Owns: the headless benchmark — every solver x placement on one fixture, timed and tabulated.
// Edit for: run length, warm-up and the columns the table reports. Simulation law lives elsewhere.
// Usage: node bench.js [seconds]     (default 180, the steady state plan.md quotes)
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['grid.js', 'heap.js', 'trade.js', 'fields.js', 'placements.js', 'solvers.js', 'parcels.js', 'convoy.js', 'runner.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const SECONDS = Number(process.argv[2] || 180);
const WARM = 60;   // seconds discarded before the rate is read: warm-up is not an engine result

function benchPair(solverId, placeId) {
	runReset(solverId, placeId);
	const warmTicks = Math.round(WARM / RUN_DT);
	const ticks = Math.round((SECONDS - WARM) / RUN_DT);
	for (let n = 0; n < warmTicks; n++) runStep();
	const madeAtWarm = simRun.sim.made[ITEM_COAL];
	const start = process.hrtime.bigint();
	for (let n = 0; n < ticks; n++) runStep();
	const ms = Number(process.hrtime.bigint() - start) / 1e6 / ticks;
	const sim = simRun.sim;
	const residual = runResidual();
	return {
		solverId,
		placeId,
		rate: (sim.made[ITEM_COAL] - madeAtWarm) / (SECONDS - WARM),
		gold: sim.made[ITEM_GOLD],
		moved: simRun.ledger.moved,
		effort: simRun.ledger.effort,
		waste: sim.waste[ITEM_COAL] + sim.waste[ITEM_GOLD],
		margin: simRun.ledger.margin,
		flight: simRun.ledger.flightUnits > 0 ? simRun.ledger.flightTime / simRun.ledger.flightUnits : null,
		ms,
		residual: Math.max(Math.abs(residual[0]), Math.abs(residual[1]))
	};
}

const rows = [];
for (const solverId of SOLVER_IDS) for (const placeId of PLACE_IDS) rows.push(benchPair(solverId, placeId));

const cell = (v, w) => String(v).padStart(w);
console.log(`# benchmark — ${SECONDS} s per pair, rate read over the last ${SECONDS - WARM} s\n`);
console.log(`| ${['solver', 'placement', 'coal/s', 'gold total', 'moved', 'effort', 'waste', 'flight', 'ms/tick', 'residual'].map((h, i) => cell(h, [10, 26, 7, 10, 8, 8, 7, 8, 8, 10][i])).join(' | ')} |`);
console.log(`|${[10, 26, 7, 10, 8, 8, 7, 8, 8, 10].map(w => '-'.repeat(w)).join('|')}|`);
for (const r of rows) {
	console.log(`| ${[
		cell(r.solverId, 10), cell(PLACE_LABEL[r.placeId], 26), cell(r.rate.toFixed(3), 7),
		cell(r.gold.toFixed(1), 10), cell(r.moved.toFixed(0), 8), cell(r.effort.toFixed(0), 8),
		cell(r.waste.toFixed(2), 7), cell(r.flight === null ? '—' : `${r.flight.toFixed(1)} s`, 8),
		cell(r.ms.toFixed(3), 8), cell(r.residual.toExponential(1), 10)
	].join(' | ')} |`);
}

// One line per placement: the mean across solvers and the spread, which is what a choice turns on.
console.log('\n## per placement (mean over the five solvers)\n');
console.log('| placement | coal/s | ms/tick | solver spread |');
console.log('|---|---:|---:|---:|');
for (const placeId of PLACE_IDS) {
	const set = rows.filter(r => r.placeId === placeId);
	const mean = k => set.reduce((s, r) => s + r[k], 0) / set.length;
	const rates = set.map(r => r.rate);
	console.log(`| ${PLACE_LABEL[placeId]} | ${mean('rate').toFixed(3)} | ${mean('ms').toFixed(3)} | ${(Math.max(...rates) - Math.min(...rates)).toFixed(3)} |`);
}
