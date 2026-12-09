// Owns: headless probes — run any solver x placement pair and print what the maps actually hold.
// Edit for: the probe's read-outs. Simulation law lives in its owner file; this only observes.
// Usage: node probe.js [seconds] [solver] [placement]
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['grid.js', 'heap.js', 'trade.js', 'fields.js', 'placements.js', 'solvers.js', 'parcels.js', 'convoy.js', 'runner.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const seconds = Number(process.argv[2] || 60);
const solverId = process.argv[3] || 'diffusion';
const placeId = process.argv[4] || 'unified';
const dtOverride = Number(process.argv[5] || 0);

const ticks = Math.round(seconds / RUN_DT);

function profile(item, label) {
	const plane = amountPlane(item);
	const y = FIXTURE.y;
	const row = [];
	for (let x = 0; x < grid.w; x++) row.push(plane[gridCell(x, y)].toFixed(2).padStart(6));
	console.log(`${label} row y=${y}: ${row.join('')}`);
	let held = 0, cells = 0, max = 0, maxCell = -1;
	for (let i = 0; i < grid.n; i++) {
		held += plane[i];
		if (plane[i] > 1e-3) cells++;
		if (plane[i] > max) { max = plane[i]; maxCell = i; }
	}
	console.log(`${label} held ${held.toFixed(3)} on ${cells} cells, peak ${max.toFixed(3)} at ${gridName(maxCell)}`);
}

runReset(solverId, placeId);
const windows = [];
let lastMade = 0;
const dt = dtOverride > 0 ? dtOverride : RUN_DT;
const stepCount = Math.round(seconds / dt);
for (let n = 0; n < stepCount; n++) {
	runStep(dt);
	if ((n + 1) % Math.round(10 / dt) === 0) {
		const made = simRun.sim.made[ITEM_COAL];
		windows.push(((made - lastMade) / 10).toFixed(3));
		lastMade = made;
	}
}
const sim = simRun.sim;
const summary = scenarioSummary(sim);
const residual = runResidual();
console.log(`\n${solverId} x ${placeId} @ ${seconds}s (dt=${dt.toFixed(5)}, ${stepCount} ticks)`);
console.log(`made coal ${summary.coal.toFixed(3)} gold ${summary.gold.toFixed(3)} · rate windows ${windows.join(' ')}`);
console.log(`moved ${simRun.ledger.moved.toFixed(3)} effort ${simRun.ledger.effort.toFixed(1)} waste coal ${sim.waste[0].toFixed(4)} gold ${sim.waste[1].toFixed(4)}`);
console.log(`depots mine[out ${sim.stock[0].toFixed(2)} in ${sim.stock[1].toFixed(2)}] works[out ${sim.stock[3].toFixed(2)} in ${sim.stock[2].toFixed(2)}]`);
console.log(`residual ${residual[0].toExponential(2)} / ${residual[1].toExponential(2)} · stalled ${sim.stalled.toFixed(1)}s`);
profile(ITEM_COAL, 'coal ');
profile(ITEM_GOLD, 'gold');
if (itemLayout.id === PLACE_UNIFIED) {
	const pot = placementPotential(ITEM_COAL);
	const row = [];
	for (let x = 0; x < grid.w; x++) row.push(pot[gridCell(x, FIXTURE.y)].toFixed(1).padStart(6));
	console.log(`coal potential row: ${row.join('')}`);
}
