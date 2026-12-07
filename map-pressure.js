// owns: gas (pressure) job pull — deliveries over the walk graph for work the faded field cannot
// reach (remote mines), overlaid on the shipped fade
// edit for: walk-cost slope, job-pull stride, which sites seed the pressure field

// Why an overlay and not a replacement (plan-worker-pressure.md P.0–P.3):
// A single pressure field for every job makes the pull a global auction. A 32-crew plant near a
// town then out-bids every mine and workshop on the map, the survey ran on one plant (mine fresh
// 0.00 at 120 s, factory build count 19 of 32) and the money gates lost their fixtures. The
// shipped faded field keeps near work alive because it is local. So the fade stays the baseline
// for every site and the pressure field is laid over it, seeded only where the fade is too weak:
// mines, the one site a player asks to work at a distance. The overlay only ever raises a cell's
// pull, so a nearer job that the fade already serves is untouched.
const MAPE_PRESSURE_COST = 0.03;      // value paid per meadow step, tune.walk-scaled elsewhere
const MAPE_PRESSURE_INTERVAL = 0.2;   // seconds between solves; the field is held in between

const mapePressure = {
	walk: null, field: null, clock: 0
};

// A reset also arms the clock, so the first tick after a setup (or a test fixture) always solves.
function mapePressureReset() {
	mapePressure.clock = MAPE_PRESSURE_INTERVAL;
	if (mapePressure.field) mapePressure.field.fill(0);
}

// The overlay is rebuilt on a short clock and held in between: walkers climb a steady slope
// instead of one rebuilt under their feet every tick (plan P.3 stride).
function mapePressureDue(dt) {
	mapePressure.clock += dt;
	if (mapePressure.clock + 1e-9 < MAPE_PRESSURE_INTERVAL) return false;
	mapePressure.clock = 0;
	return true;
}

// A cell is walkable while any of its four edges carries conductance, so synthetic all-1 fixtures
// and the live terrain table share the same mask rule.
function mapePressureWalkMask(cond) {
	const size = world.size, n = world.n;
	if (!mapePressure.walk || mapePressure.walk.length !== n) mapePressure.walk = new Uint8Array(n);
	const walk = mapePressure.walk;
	const condR = cond.condR, condD = cond.condD;
	const end = size - 1;
	for (let y = 0; y < size; y++) {
		const row = y * size;
		for (let x = 0; x < size; x++) {
			const i = row + x;
			let open = 0;
			if (x > 0 && condR[i - 1] > 0) open = 1;
			else if (x < end && condR[i] > 0) open = 1;
			else if (y > 0 && condD[i - size] > 0) open = 1;
			else if (y < end && condD[i] > 0) open = 1;
			walk[i] = open;
		}
	}
	return walk;
}

// Spread a seeded field in place: each cell keeps the best value still reachable from it. The
// solver is the road price multi-source Dijkstra, one cost unit per settled meadow step.
function mapePressureSpread(field, cost, cond) {
	if (cost <= 0) {
		field.fill(0);
		return;
	}
	transportSpreadPrice(field, 0, cost, mapePressureWalkMask(cond));
}

// A mine is the one site a player may ask to work at a distance, and it must keep asking until
// its crew is actually there: seed it with its full crew need while it has any unfilled slot.
// Counting only the unmet remainder makes the overlay switch itself off the moment the first
// wave tires (measured: d16 staffed 42 s of 120, with the mine's own crew suppressing the pull).
// Once crewed, the seeded bid stays at one crew, so it never outgrows a workshop in the same reach.
// Present effort is the fresh pool, the share the shipped fade counts (mapeWorkPresent);
// mapeFluidSpendAt spends fresh into the tired reserve, so depleted would cut the pull exactly
// when the first wave tires.
function mapePressureSeedMines(field) {
	field.fill(0);
	const size = world.size;
	const job = mape.jobNeed;
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const i = mape.mineY[m] * size + mape.mineX[m];
		const need = job[i];
		if (need <= 0) continue;
		field[i] = need * mapeMoneyHire(i);
	}
}

// The job pull is the shipped faded field plus the mine pressure overlay. The fade is built by
// the caller (mapeStepWorkforceFade); this raises cells the fade cannot reach far enough.
function mapeStepWorkforce(dt) {
	if (!mapePressureDue(dt)) return;
	const n = world.n;
	const work = mape.workforce;
	if (!mapePressure.field || mapePressure.field.length !== n) mapePressure.field = new Float32Array(n);
	const field = mapePressure.field;
	mapePressureSeedMines(field);
	mapePressureSpread(field, MAPE_PRESSURE_COST, transport);
	for (let i = 0; i < n; i++) {
		if (field[i] > work[i]) work[i] = field[i];
	}
}

if (typeof module !== 'undefined') {
	module.exports = { mapePressure, mapePressureReset, mapePressureDue, mapePressureSeedMines, mapeStepWorkforce, mapePressureSpread, MAPE_PRESSURE_COST };
}
