// owns: shelter founding — free workers resting beyond town reach gather and found a hamlet
// edit for: gather radius, settler threshold, scan pace, site filters

const MAPE_FOUND_RADIUS = 6;
const MAPE_FOUND_SETTLERS = 4.5;
const MAPE_FOUND_SCAN_TICKS = 40;
const MAPE_FOUND_COOLDOWN_TICKS = 600;
const MAPE_FOUND_SPACING = 6;
const MAPE_FOUND_DISTURB_MAX = 0.05;

const mapeFounding = {
	gather: null, blocked: null, candidates: null, gen: -1,
	tick: 0, lastFound: 0, founded: 0
};

function mapeFoundingPrepare() {
	const n = world.n;
	if (mapeFounding.gather && mapeFounding.gather.length === n) return;
	mapeFounding.gather = new Float32Array(n);
	mapeFounding.blocked = new Uint8Array(n);
	mapeFounding.candidates = new Int32Array(MAPE_WORKERS_MAX);
}

function mapeFoundingReset() {
	mapeFounding.gather.fill(0);
	mapeFounding.blocked.fill(0);
	mapeFounding.tick = 0;
	mapeFounding.lastFound = -MAPE_FOUND_COOLDOWN_TICKS;
	mapeFounding.founded = 0;
}

function mapeFoundingStamp(field, i, radius, value) {
	const size = world.size, cx = i % size, cy = (i / size) | 0;
	const x0 = Math.max(0, cx - radius), x1 = Math.min(size - 1, cx + radius);
	const y0 = Math.max(0, cy - radius), y1 = Math.min(size - 1, cy + radius);
	for (let y = y0; y <= y1; y++) {
		const row = y * size;
		for (let x = x0; x <= x1; x++) field[row + x] += value;
	}
}

// Shelter density x settle value picks the site; other settlements block their surroundings so
// hamlets appear only beyond town reach (draft/town-settlement.md).
function mapeFoundingStep() {
	mapeFounding.tick++;
	if (mapeFounding.tick % MAPE_FOUND_SCAN_TICKS !== 0) return;
	if (mapeFounding.tick - mapeFounding.lastFound < MAPE_FOUND_COOLDOWN_TICKS) return;
	const P = mapeWorkers, size = world.size;
	const gather = mapeFounding.gather, blocked = mapeFounding.blocked;
	gather.fill(0);
	blocked.fill(0);
	for (let k = 0; k < mape.settleCount; k++) mapeFoundingStamp(blocked, mape.settleCells[k], MAPE_FOUND_SPACING, 1);
	let sheltered = 0;
	for (let w = 0; w < P.count; w++) {
		if (P.state[w] !== WORKER_SHELTER || blocked[P.cell[w]]) continue;
		sheltered += P.amount[w];
		mapeFoundingStamp(gather, P.cell[w], MAPE_FOUND_RADIUS, P.amount[w]);
	}
	if (sheltered < MAPE_FOUND_SETTLERS) return;
	let best = -1, bestScore = MAPE_FOUND_SETTLERS;
	const terrain = world.terrain, settleValue = world.settleValue, disturbed = land.disturbed;
	for (let i = 0; i < size * size; i++) {
		const score = gather[i] * settleValue[i];
		if (score <= bestScore || blocked[i] || terrain[i] === TERRAIN.WATER) continue;
		if (mape.pop[i] > 0 || mapeIsIndustry(i)) continue;
		if (settleValue[i] < MAPE_SETTLE_VALUE_MIN || disturbed[i] > MAPE_FOUND_DISTURB_MAX) continue;
		bestScore = score;
		best = i;
	}
	if (best >= 0) mapeFoundingFound(best);
}

// Founding creates residents, not people: sheltered walkers in reach re-home and become the
// hamlet's population up to its carrying capacity. Money and stock move nowhere. Reach uses
// the stamp's square metric — the site search only ever sees gather stamped this way.
function mapeFoundingFound(site) {
	const P = mapeWorkers, size = world.size;
	const sx = site % size, sy = (site / size) | 0;
	const candidates = mapeFounding.candidates;
	let eligible = 0;
	for (let w = 0; w < P.count; w++) {
		if (P.state[w] !== WORKER_SHELTER) continue;
		const c = P.cell[w];
		const dx = Math.abs((c % size) - sx), dy = Math.abs(((c / size) | 0) - sy);
		if (Math.max(dx, dy) > MAPE_FOUND_RADIUS) continue;
		candidates[eligible++] = w;
	}
	if (eligible < Math.ceil(MAPE_FOUND_SETTLERS)) return;
	const cap = mapeFluidCapacity(site);
	let settlers = 0;
	for (let k = 0; k < eligible && settlers < cap; k++) {
		mapeWorkersRehome(candidates[k], site);
		settlers++;
	}
	mape.intakeSeconds[site] = 0;
	mapeFounding.lastFound = mapeFounding.tick;
	mapeFounding.founded++;
	mapeWorkersDiaryPush('workers found a hamlet at ' + sx + ',' + sy);
	eventsAdd('Workers found a hamlet at ' + sx + ',' + sy + '.');
}

if (typeof module !== 'undefined') {
	module.exports = { mapeFounding, mapeFoundingPrepare, mapeFoundingReset, mapeFoundingStep };
}
