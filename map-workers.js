// owns: particle worker substrate — SoA worker pool, walk-job / shift / walk-home / room lifecycle,
// wage delivery into carried gold and rest-time banking to the home settlement
// edit for: travel speed, shift/rest rates, job admission, stuck handling

const MAPE_WORKERS_MAX = 4096;
const MAPE_WORKER_SPEED = 3.6;
const MAPE_WORKER_STEP_CAP = 0.5;
const MAPE_WORKER_TIRE = 0.02;
const MAPE_WORKER_REST = 0.05;
const MAPE_WORKER_EPS = 1e-6;
const MAPE_WORKER_STUCK_LIMIT = 120;
const WORKER_WALK_JOB = 0;
const WORKER_SHIFT = 1;
const WORKER_WALK_HOME = 2;
const WORKER_ROOM = 3;

const mapeWorkers = {
	count: 0, nextId: 0, tick: 0,
	id: new Int32Array(MAPE_WORKERS_MAX),
	state: new Uint8Array(MAPE_WORKERS_MAX),
	cell: new Int32Array(MAPE_WORKERS_MAX),
	home: new Int32Array(MAPE_WORKERS_MAX),
	x: new Float64Array(MAPE_WORKERS_MAX),
	y: new Float64Array(MAPE_WORKERS_MAX),
	amount: new Float64Array(MAPE_WORKERS_MAX),
	tired: new Float64Array(MAPE_WORKERS_MAX),
	gold: new Float64Array(MAPE_WORKERS_MAX),
	stuck: new Int32Array(MAPE_WORKERS_MAX),
	since: new Int32Array(MAPE_WORKERS_MAX),
	shiftAt: null
};

function mapeWorkersPrepare() {
	if (mapeWorkers.shiftAt && mapeWorkers.shiftAt.length === world.n) return;
	mapeWorkers.shiftAt = new Int32Array(world.n);
}

function mapeWorkersReset() {
	mapeWorkers.count = 0;
	mapeWorkers.nextId = 0;
	mapeWorkers.tick = 0;
	mapeWorkers.shiftAt.fill(0);
}

function mapeWorkersTotal() {
	let s = 0;
	for (let w = 0; w < mapeWorkers.count; w++) s += mapeWorkers.amount[w];
	return s;
}

// Workforce residents become walkers: one worker per person, each bound to its home cell.
function mapeWorkersSeed() {
	const P = mapeWorkers;
	P.count = 0;
	P.nextId = 0;
	P.tick = 0;
	const n = world.n;
	for (let i = 0; i < n; i++) {
		const num = Math.floor(mape.pop[i]);
		for (let s = 0; s < num && P.count < MAPE_WORKERS_MAX; s++) mapeWorkersSpawn(i);
	}
	mapeWorkersRebuildPresent();
}

function mapeWorkersSpawn(cell) {
	const P = mapeWorkers;
	if (P.count >= MAPE_WORKERS_MAX) return -1;
	const w = P.count++;
	P.id[w] = ++P.nextId;
	P.state[w] = WORKER_WALK_JOB;
	P.cell[w] = cell;
	P.home[w] = cell;
	P.x[w] = cell % world.size + 0.5;
	P.y[w] = (cell / world.size | 0) + 0.5;
	P.amount[w] = 1;
	P.tired[w] = 0;
	P.gold[w] = 0;
	P.stuck[w] = 0;
	P.since[w] = 0;
	return w;
}

// Present at a cell feeds industry and wage billing; resting-at-home rides the depleted view.
function mapeWorkersRebuildPresent() {
	const P = mapeWorkers;
	const fresh = mape.wfFresh;
	const depleted = mape.wfDepleted;
	const shiftAt = P.shiftAt;
	fresh.fill(0);
	depleted.fill(0);
	shiftAt.fill(0);
	for (let w = 0; w < P.count; w++) {
		const i = P.cell[w];
		const st = P.state[w];
		if (st === WORKER_WALK_JOB || st === WORKER_SHIFT) fresh[i] += P.amount[w];
		else depleted[i] += P.amount[w];
		if (st === WORKER_SHIFT) shiftAt[i]++;
	}
}

function mapeWorkersStep(dt) {
	const P = mapeWorkers;
	const size = world.size;
	const stepDist = Math.min(MAPE_WORKER_STEP_CAP, MAPE_WORKER_SPEED * tune.walk * dt);
	P.tick++;
	for (let w = 0; w < P.count; w++) {
		switch (P.state[w]) {
			case WORKER_WALK_JOB: mapeWorkersWalkJob(w, stepDist); break;
			case WORKER_SHIFT: mapeWorkersShift(w, dt); break;
			case WORKER_WALK_HOME: mapeWorkersWalkHome(w, stepDist, size); break;
			case WORKER_ROOM: mapeWorkersRest(w, dt); break;
		}
	}
	mapeWorkersRebuildPresent();
}

function mapeWorkersWalkJob(w, stepDist) {
	const P = mapeWorkers;
	const i = P.cell[w];
	if (mape.jobNeed[i] > 0 && mape.jobNeed[i] - P.shiftAt[i] > MAPE_WORKER_EPS) {
		P.state[w] = WORKER_SHIFT;
		P.shiftAt[i]++;
		P.since[w] = P.tick;
		return;
	}
	if (mapeWorkersClimb(w, stepDist) < 0) {
		P.state[w] = WORKER_WALK_HOME;
		P.since[w] = P.tick;
	}
}

// Climb the workforce pull one axial 4-neighbour at a time; returns the stepped cell or -1 when
// already at a local peak (so the caller sends the worker home to rest and re-emerge).
function mapeWorkersClimb(w, stepDist) {
	const P = mapeWorkers;
	const size = world.size;
	const terrain = world.terrain;
	const pull = mape.workforce;
	const i = P.cell[w];
	const xi = i % size, yi = (i / size | 0);
	const cur = pull[i];
	let best = -1, bestPull = cur;
	if (xi > 0 && terrain[i - 1] !== TERRAIN.WATER && pull[i - 1] > bestPull) { bestPull = pull[i - 1]; best = i - 1; }
	if (xi < size - 1 && terrain[i + 1] !== TERRAIN.WATER && pull[i + 1] > bestPull) { bestPull = pull[i + 1]; best = i + 1; }
	if (yi > 0 && terrain[i - size] !== TERRAIN.WATER && pull[i - size] > bestPull) { bestPull = pull[i - size]; best = i - size; }
	if (yi < size - 1 && terrain[i + size] !== TERRAIN.WATER && pull[i + size] > bestPull) { bestPull = pull[i + size]; best = i + size; }
	if (best < 0) return -1;
	mapeWorkersStepTo(w, best, stepDist, size, terrain);
	return P.cell[w];
}

function mapeWorkersShift(w, dt) {
	const P = mapeWorkers;
	const i = P.cell[w];
	if (mape.jobNeed[i] <= 0) {
		P.state[w] = WORKER_WALK_JOB;
		P.shiftAt[i]--;
		P.since[w] = P.tick;
		return;
	}
	const amt = P.amount[w];
	const add = Math.min(amt - P.tired[w], MAPE_WORKER_TIRE * amt * dt);
	P.tired[w] += add;
	if (P.tired[w] >= amt - MAPE_WORKER_EPS) {
		P.tired[w] = amt;
		P.state[w] = WORKER_WALK_HOME;
		P.shiftAt[i]--;
		P.since[w] = P.tick;
	}
}

function mapeWorkersWalkHome(w, stepDist, size) {
	const P = mapeWorkers;
	const terrain = world.terrain;
	const home = P.home[w];
	const hx = home % size, hy = (home / size | 0);
	const xi = P.cell[w] % size, yi = (P.cell[w] / size | 0);
	const distBefore = Math.hypot(xi - hx, yi - hy);
	if (distBefore === 0) {
		P.state[w] = WORKER_ROOM;
		P.since[w] = P.tick;
		return;
	}
	let best = -1, bestD = Infinity;
	if (xi > 0 && terrain[P.cell[w] - 1] !== TERRAIN.WATER) { const d = Math.hypot(xi - 1 - hx, yi - hy); if (d < bestD) { bestD = d; best = P.cell[w] - 1; } }
	if (xi < size - 1 && terrain[P.cell[w] + 1] !== TERRAIN.WATER) { const d = Math.hypot(xi + 1 - hx, yi - hy); if (d < bestD) { bestD = d; best = P.cell[w] + 1; } }
	if (yi > 0 && terrain[P.cell[w] - size] !== TERRAIN.WATER) { const d = Math.hypot(xi - hx, yi - 1 - hy); if (d < bestD) { bestD = d; best = P.cell[w] - size; } }
	if (yi < size - 1 && terrain[P.cell[w] + size] !== TERRAIN.WATER) { const d = Math.hypot(xi - hx, yi + 1 - hy); if (d < bestD) { bestD = d; best = P.cell[w] + size; } }
	if (best < 0) {
		// No land step approaches home: let the stuck counter reroute the walker via the job pull.
		if (++P.stuck[w] > MAPE_WORKER_STUCK_LIMIT) {
			P.stuck[w] = 0;
			P.state[w] = WORKER_WALK_JOB;
			P.since[w] = P.tick;
		}
		return;
	}
	mapeWorkersStepTo(w, best, stepDist, size, terrain);
	const nx = P.cell[w] % size, ny = (P.cell[w] / size | 0);
	if (Math.hypot(nx - hx, ny - hy) >= distBefore - MAPE_WORKER_EPS) {
		if (++P.stuck[w] > MAPE_WORKER_STUCK_LIMIT) {
			P.stuck[w] = 0;
			P.state[w] = WORKER_WALK_JOB;
			P.since[w] = P.tick;
		}
	} else {
		P.stuck[w] = 0;
	}
}

function mapeWorkersRest(w, dt) {
	const P = mapeWorkers;
	const gold = P.gold[w];
	if (gold > MAPE_WORKER_EPS) {
		mapeGoldCreditResidents(P.home[w], gold);
		P.gold[w] = 0;
	}
	const amt = P.amount[w];
	const recover = Math.min(P.tired[w], MAPE_WORKER_REST * amt * dt);
	P.tired[w] -= recover;
	if (P.tired[w] <= MAPE_WORKER_EPS) {
		P.tired[w] = 0;
		P.state[w] = WORKER_WALK_JOB;
		P.since[w] = P.tick;
	}
}

// Axial step toward a 4-neighbour centre; the chosen neighbour is always land so the corridor
// never clips a diagonal water cell.
function mapeWorkersStepTo(w, ni, stepDist, size, terrain) {
	const P = mapeWorkers;
	const bx = ni % size + 0.5, by = (ni / size | 0) + 0.5;
	let x = P.x[w], y = P.y[w];
	const dx = bx - x, dy = by - y;
	const d = Math.hypot(dx, dy);
	let nx, ny;
	if (d <= stepDist) { nx = bx; ny = by; }
	else { nx = x + dx / d * stepDist; ny = y + dy / d * stepDist; }
	const ci = Math.floor(ny) * size + Math.floor(nx);
	if (terrain[ci] === TERRAIN.WATER) return;
	P.x[w] = nx;
	P.y[w] = ny;
	P.cell[w] = ci;
}

// Wage coin at a job cell splits across the workers present there by their share of the pool,
// exactly as the bill summed them, with the remainder on the last share — so no wage is lost
// and none is minted. Off-shift walkers still on the cell just worked there and take a share.
function mapeWorkersDeliverWage(i, wage) {
	const P = mapeWorkers;
	let present = 0;
	let last = -1;
	for (let w = 0; w < P.count; w++) {
		if (P.cell[w] === i && P.state[w] !== WORKER_ROOM) {
			present += P.amount[w];
			last = w;
		}
	}
	if (present <= MAPE_WORKER_EPS) return false;
	const share = wage / present;
	let handed = 0;
	for (let w = 0; w < P.count; w++) {
		if (P.cell[w] !== i || P.state[w] === WORKER_ROOM) continue;
		const gold = w === last ? wage - handed : share * P.amount[w];
		P.gold[w] += gold;
		handed += gold;
	}
	return true;
}

// Wage gold in walkers' pockets: the money and kernel totals count it until rest banks it.
function mapeWorkersCarried() {
	let s = 0;
	for (let w = 0; w < mapeWorkers.count; w++) s += mapeWorkers.gold[w];
	return s;
}

function mapeWorkersBankAll() {
	const P = mapeWorkers;
	for (let w = 0; w < P.count; w++) {
		if (P.gold[w] > MAPE_WORKER_EPS) {
			mapeGoldCreditResidents(P.home[w], P.gold[w]);
			P.gold[w] = 0;
		}
	}
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeWorkers, mapeWorkersPrepare, mapeWorkersReset, mapeWorkersSeed, mapeWorkersStep,
		mapeWorkersDeliverWage, mapeWorkersBankAll, mapeWorkersTotal, mapeWorkersCarried, MAPE_WORKERS_MAX,
		WORKER_WALK_JOB, WORKER_SHIFT, WORKER_WALK_HOME, WORKER_ROOM
	};
}
