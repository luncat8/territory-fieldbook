// Owns: the rate lab — what each price solver costs per tick, how far its field lags when it is stepped
// every Nth tick instead of every tick, and how that lag reads on the map (rise time, ringing, recovery).
// Edit for: the strides probed and the tolerances. Simulation law lives in its owner file.
// Usage: node rate.js [seconds] [placement]     (default 60 s, the two price-driven placements)
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['grid.js', 'heap.js', 'trade.js', 'fields.js', 'placements.js', 'solvers.js', 'parcels.js', 'convoy.js', 'runner.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

const SECONDS = Number(process.argv[2] || 60);
const ONLY = process.argv[3] || null;
const WARM = 20;
// The placements whose transport rides the price field. Depot contracts are instant and the road fleet
// runs a timetable, so a price stride cannot move them and they are not part of this comparison.
const PLACES = ONLY ? [ONLY] : [PLACE_CELL, PLACE_PARCELS];
const STRIDES = [1, 2, 4, 8, 16, 30];
const FIELD_SECONDS = 8;      // window a field is given to build from zero
const FLOOR = 30;             // stride at which the solve is 1/30 of the ticks: the "held" floor
const TICKS = Math.round(SECONDS / RUN_DT);

const sgn = (v, w) => String(v).padStart(w);
const DEG = Math.PI / 180;

function planeStats(price) {
	let sum = 0, max = 0;
	for (let i = 0; i < grid.n; i++) { sum += price[i]; if (price[i] > max) max = price[i]; }
	return { sum, max };
}

// ── 1. CPU for the same work ───────────────────────────────────────────────────────────────────
// Every solver reaches the fixture's production limit (coal/s is the same to within 7%), so the
// honest comparison is CPU paid for that output. A tick with the solver held is the same tick minus
// the solve, so the difference gives the solve's own cost without a second harness.
function tickMs(solverId, placeId, every, coarse) {
	runReset(solverId, placeId);
	for (let n = 0; n < Math.round(WARM / RUN_DT); n++) runStep();
	const made = simRun.sim.made[ITEM_COAL];
	const start = process.hrtime.bigint();
	for (let n = 0; n < TICKS; n++) runStep(RUN_DT, every, coarse ? RUN_DT * every : RUN_DT);
	const ms = Number(process.hrtime.bigint() - start) / 1e6 / TICKS;
	return { ms, rate: (simRun.sim.made[ITEM_COAL] - made) / SECONDS };
}

function solveCost(solverId, placeId) {
	const full = tickMs(solverId, placeId, 1, false);
	const floor = tickMs(solverId, placeId, FLOOR, false);
	const perCall = Math.max(0, (full.ms - floor.ms) / (1 - 1 / FLOOR));
	return { full, floor, perCall };
}

// ── 2. The field alone, transport frozen ───────────────────────────────────────────────────────
// Both sides of a comparison see the same state: the solver runs on an unchanging map, so a stride
// difference is the solver's and nothing else. Mode B holds the field between solves; mode A hands
// it dt × N (a coarse step, no hold).
function fieldTrace(solverId, placeId, every, coarse, seconds) {
	runReset(solverId, placeId);
	const sim = simRun.sim;
	const ticks = Math.round(seconds / RUN_DT);
	const trace = [];
	for (let n = 0; n < ticks; n++) {
		if (every <= 1 || n % every === 0) solverStep(sim, coarse ? RUN_DT * every : RUN_DT);
		if ((n + 1) % 30 === 0) trace.push(planeStats(pricePlane(ITEM_COAL)).sum);
	}
	return { trace, field: pricePlane(ITEM_COAL), stats: planeStats(pricePlane(ITEM_COAL)) };
}

const riseAt = (trace, fraction) => {
	const want = fraction * trace[trace.length - 1];
	const at = trace.findIndex(v => v >= want);
	return at < 0 ? null : (at + 1) * 0.5;
};

function fieldError(solverId, placeId, every, coarse, seconds = FIELD_SECONDS) {
	const base = fieldTrace(solverId, placeId, 1, false, seconds);
	// Matched solver time: a held field advances only when it is solved, so the fair reference for
	// stride N is the every-frame field at seconds / N, not at the same wall clock.
	const ref = fieldTrace(solverId, placeId, 1, false, seconds / (coarse ? 1 : every));
	const run = fieldTrace(solverId, placeId, every, coarse, seconds);
	let sq = 0, worst = 0;
	for (let i = 0; i < grid.n; i++) {
		const d = Math.abs(run.field[i] - ref.field[i]);
		sq += d * d;
		if (d > worst) worst = d;
	}
	const scale = base.stats.max || 1;
	return { rms: Math.sqrt(sq / grid.n) / scale, worst: worst / scale, ratio: run.stats.sum / (base.stats.sum || 1) };
}

// ── 3. A dragged buyer ────────────────────────────────────────────────────────────────────────
// Transport frozen again: the bid moves eight cells and the solver has to find it. `reform` is the
// wall time to reach 90% of the field that geography settles at — what a player sees as the maps
// responding (or not) to a move.
function moveBuyer() {
	const sim = simRun.sim, input = inputSite(ITEM_COAL);
	const from = sim.cells[input];
	const to = gridCell((from % grid.w + 8) % grid.w, Math.floor(from / grid.w) + 4);
	return runMoveFacility(input, to);
}

const RESPOND_SECONDS = 4;
function respondFraction(solverId, placeId, every) {
	// What that geography settles at, from an empty field: the denominator.
	runReset(solverId, placeId);
	moveBuyer();
	for (let n = 0; n < Math.round(60 / RUN_DT); n++) runStep(RUN_DT, every);
	const settled = planeStats(pricePlane(ITEM_COAL)).sum || 1;
	// A live map: warm, then drag the buyer and look again a few seconds later.
	runReset(solverId, placeId);
	for (let n = 0; n < Math.round(WARM / RUN_DT); n++) runStep(RUN_DT, every);
	moveBuyer();
	for (let n = 0; n < Math.round(RESPOND_SECONDS / RUN_DT); n++) runStep(RUN_DT, every);
	return planeStats(pricePlane(ITEM_COAL)).sum / settled;
}

// Ringing: a cell midway along the corridor is watched for 12 s after the move. `peak / final` above
// 1 is overshoot; `reversals` counts the up-down turns, which is what a wave looks like on screen.
function ringing(solverId, placeId) {
	runReset(solverId, placeId);
	for (let n = 0; n < Math.round(WARM / RUN_DT); n++) runStep();
	moveBuyer();
	const probe = gridCell(12, 16);
	const path = [];
	for (let n = 0; n < Math.round(12 / RUN_DT); n++) {
		runStep();
		if ((n + 1) % 6 === 0) path.push(pricePlane(ITEM_COAL)[probe]);
	}
	const final = path[path.length - 1];
	let reversals = 0, lastDir = 0;
	for (let i = 1; i < path.length; i++) {
		const d = Math.sign(path[i] - path[i - 1]);
		if (d !== 0 && lastDir !== 0 && d !== lastDir) reversals++;
		if (d !== 0) lastDir = d;
	}
	return { peak: Math.max(...path) / (final || 1), reversals };
}

// ── 4. Stock feedback ─────────────────────────────────────────────────────────────────────────
// The sink is a price the solver has to see: a path solver held across a moving glut prices a map
// that no longer exists, so it re-solves when the stock moves. What that costs per tick:
function feedbackCost(solverId, placeId) {
	const run = feedback => {
		runReset(solverId, placeId);
		priceEngine.stockFeedback = feedback;
		for (let n = 0; n < Math.round(WARM / RUN_DT); n++) runStep();
		const made = simRun.sim.made[ITEM_COAL], solves = priceEngineState.solves;
		const start = process.hrtime.bigint();
		for (let n = 0; n < TICKS; n++) runStep();
		const ms = Number(process.hrtime.bigint() - start) / 1e6 / TICKS;
		const out = { ms, rate: (simRun.sim.made[ITEM_COAL] - made) / SECONDS, solves: priceEngineState.solves - solves };
		priceEngine.stockFeedback = false;
		return out;
	};
	return { off: run(false), on: run(true) };
}

// ── report ───────────────────────────────────────────────────────────────────────────────────
const pairs = [];
for (const placeId of PLACES) for (const solverId of SOLVER_IDS) pairs.push({ solverId, placeId });
const FIELD_PLACE = PLACE_CELL;

console.log(`# rate lab — ${SECONDS} s per live run, ${WARM} s warm, ${FIELD_SECONDS} s field window\n`);

console.log('## CPU for the same work (every solver reaches the production limit)\n');
console.log('| solver | placement | coal/s | tick ms | solve µs/call | tick ms, solver held | solve share of tick |');
console.log('|---|---|---:|---:|---:|---:|---:|');
for (const p of pairs) {
	const c = solveCost(p.solverId, p.placeId);
	console.log(`| ${p.solverId} | ${p.placeId} | ${c.full.rate.toFixed(3)} | ${c.full.ms.toFixed(4)} | ${(1000 * c.perCall).toFixed(1)} | `
		+ `${c.floor.ms.toFixed(4)} | ${(100 * c.perCall / c.full.ms).toFixed(0)}% |`);
}

console.log('\n## the field building from zero, every frame (transport frozen)\n');
console.log('| solver | field total @8 s | rise to 50% | rise to 90% | peak / settled |');
console.log('|---|---:|---:|---:|---:|');
for (const solverId of SOLVER_IDS) {
	const run = fieldTrace(solverId, FIELD_PLACE, 1, false, FIELD_SECONDS);
	const rise50 = riseAt(run.trace, 0.5), rise90 = riseAt(run.trace, 0.9);
	const peak = Math.max(...run.trace) / (run.stats.sum || 1);
	console.log(`| ${solverId} | ${run.stats.sum.toFixed(1)} | ${rise50 === null ? '—' : `${rise50.toFixed(1)} s`} | `
		+ `${rise90 === null ? '—' : `${rise90.toFixed(1)} s`} | ${peak.toFixed(2)} |`);
}

const strides = STRIDES.filter(e => e > 1);
console.log('\n## mode B — the field is held between solves (transport still every tick)\n');
console.log('| solver | ' + strides.map(e => `rms @${e}`).join(' | ') + ' |');
console.log('|---|' + strides.map(() => '---:').join('|') + '|');
for (const solverId of SOLVER_IDS) {
	console.log(`| ${solverId} | ${strides.map(e => `${(100 * fieldError(solverId, FIELD_PLACE, e, false).rms).toFixed(2)}%`).join(' | ')} |`);
}
console.log('\nrms is against the every-frame field at the same *solver* time: a held field is the same');
console.log('field sampled N× less often, so it is exact in shape and N× slower to arrive.\n');

console.log('## mode A — the field is handed dt × N instead (a coarse step, no hold)\n');
console.log('| solver | ' + strides.map(e => `rms @${e}`).join(' | ') + ' |');
console.log('|---|' + strides.map(() => '---:').join('|') + '|');
for (const solverId of SOLVER_IDS) {
	const cells = strides.map(e => {
		const err = fieldError(solverId, FIELD_PLACE, e, true);
		const bad = !Number.isFinite(err.rms) || err.ratio < 0.5 || err.ratio > 2;
		return bad ? '**breaks**' : `${(100 * err.rms).toFixed(1)}%`;
	});
	console.log(`| ${solverId} | ${cells.join(' | ')} |`);
}

console.log(`\n## a dragged buyer: how much of the new map has arrived ${RESPOND_SECONDS} s later\n`);
const moveStrides = [1, 2, 4];
console.log('| solver | placement | ' + moveStrides.map(e => `@${e}`).join(' | ') + ' |');
console.log('|---|---|' + moveStrides.map(() => '---:').join('|') + '|');
for (const p of pairs) {
	const row = moveStrides.map(e => `${(100 * respondFraction(p.solverId, p.placeId, e)).toFixed(0)}%`);
	console.log(`| ${p.solverId} | ${p.placeId} | ${row.join(' | ')} |`);
}

console.log('\n## ringing on the corridor after that move (every frame)\n');
console.log('| solver | peak / final | up-down reversals in 12 s |');
console.log('|---|---:|---:|');
for (const solverId of SOLVER_IDS) {
	const r = ringing(solverId, FIELD_PLACE);
	console.log(`| ${solverId} | ${r.peak.toFixed(2)} | ${r.reversals} |`);
}

console.log('\n## stock feedback: the price sink, and what re-solving it costs\n');
console.log('| solver | placement | coal/s off | coal/s on | tick ms off | tick ms on | solves/run off | solves/run on |');
console.log('|---|---|---:|---:|---:|---:|---:|---:|');
for (const p of pairs) {
	const f = feedbackCost(p.solverId, p.placeId);
	console.log(`| ${p.solverId} | ${p.placeId} | ${f.off.rate.toFixed(3)} | ${f.on.rate.toFixed(3)} | ${f.off.ms.toFixed(4)} | `
		+ `${f.on.ms.toFixed(4)} | ${f.off.solves} | ${f.on.solves} |`);
}

let worst = 0;
for (const p of pairs) {
	runReset(p.solverId, p.placeId);
	for (let n = 0; n < Math.round(10 / RUN_DT); n++) runStep();
	const r = runResidual();
	worst = Math.max(worst, Math.abs(r[0]), Math.abs(r[1]));
}
console.log(`\nworst conservation residual over the sample runs: ${worst.toExponential(1)}`);
