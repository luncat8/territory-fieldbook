// owns: particle worker substrate — SoA worker pool, walk-job / shift / walk-home / shelter / room / forage
// lifecycle, food bags, personal comfort, splits, starvation, shelter founding input, population bins
// edit for: travel speed, shift/rest rates, bag and split rules, job admission, stuck handling

const MAPE_WORKERS_MAX = 4096;
const MAPE_WORKER_SPEED = 3.6;
const MAPE_WORKER_STEP_CAP = 0.5;
const MAPE_WORKER_TIRE = 0.02;
const MAPE_WORKER_WALK_TIRE = 0.06;  // fatigue per meadow-equivalent step (effort = ds * ref / c)
const MAPE_WORKER_REST = 0.05;
const MAPE_WORKER_EPS = 1e-6;
const MAPE_WORKER_STUCK_LIMIT = 120;
const MAPE_WORKER_BAG = 4;
const MAPE_WORKER_FILL = 0.06;
const MAPE_WORKER_HUNGRY = 0.5;
const MAPE_WORKER_FED = 3;
const MAPE_WORKER_STARVE_SEC = 120;
const MAPE_WORKER_SPLIT_SEC = 45;
const MAPE_WORKER_SPLIT_FOOD = 3;
const MAPE_WORKER_SPLIT_NEEDS = 0.75;
const MAPE_WORKER_SPLIT_GOLD = 0.5;
const MAPE_WORKER_SPLIT_TIRED = 0.3;
const MAPE_WORKER_SHELTER_REACH = 8;
const MAPE_WORKER_DWELL_TICKS = 100;
const WORKER_WALK_JOB = 0;
const WORKER_SHIFT = 1;
const WORKER_WALK_HOME = 2;
const WORKER_ROOM = 3;
const WORKER_SHELTER = 4;
const WORKER_FORAGE = 5;
const WORKER_STATE_NAME = ['Walk job', 'Shift', 'Walk home', 'Room', 'Shelter', 'Forage'];
const WORKER_DIARY_CAP = 6;
const WORKER_STAT_TOP = 5;
const WORKER_STAT_BUCKETS = 8;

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
	food: new Float64Array(MAPE_WORKERS_MAX),
	needs: new Float64Array(MAPE_WORKERS_MAX),
	hunger: new Float64Array(MAPE_WORKERS_MAX),
	splitAge: new Float64Array(MAPE_WORKERS_MAX),
	stuck: new Int32Array(MAPE_WORKERS_MAX),
	since: new Int32Array(MAPE_WORKERS_MAX),
	columns: null,
	shiftAt: null,
	comfort: null,
	comfortBlend: 0,
	births: 0, deaths: 0, forageEntries: 0,
	watchedId: -1, diary: [],
	statTop: new Float64Array(WORKER_STAT_TOP * 2),
	statBuckets: new Int32Array(WORKER_STAT_BUCKETS),
	statGold: 0, statBag: 0, statMean: 0, statCount: 0
};

function mapeWorkersPrepare() {
	const n = world.n;
	if (mapeWorkers.shiftAt && mapeWorkers.shiftAt.length === n) return;
	mapeWorkers.shiftAt = new Int32Array(n);
	mapeWorkers.comfort = new Float32Array(n);
	mapeWorkers.columns = [mapeWorkers.id, mapeWorkers.state, mapeWorkers.cell, mapeWorkers.home, mapeWorkers.x, mapeWorkers.y,
		mapeWorkers.amount, mapeWorkers.tired, mapeWorkers.gold, mapeWorkers.food, mapeWorkers.needs,
		mapeWorkers.hunger, mapeWorkers.splitAge, mapeWorkers.stuck, mapeWorkers.since];
}

function mapeWorkersReset() {
	const P = mapeWorkers;
	P.count = 0;
	P.nextId = 0;
	P.tick = 0;
	P.shiftAt.fill(0);
	P.births = P.deaths = P.forageEntries = 0;
	P.watchedId = -1;
	P.diary.length = 0;
	P.statTop.fill(0);
	P.statBuckets.fill(0);
	P.statGold = P.statBag = P.statMean = P.statCount = 0;
}

function mapeWorkersTotal() {
	let s = 0;
	for (let w = 0; w < mapeWorkers.count; w++) s += mapeWorkers.amount[w];
	return s;
}

function mapeWorkersBagTotal() {
	let s = 0;
	for (let w = 0; w < mapeWorkers.count; w++) s += mapeWorkers.food[w];
	return s;
}

// Workforce residents become walkers: one worker per person, each bound to its home cell.
// `ledger` marks a mid-run switch-in: pop is truncated to whole residents and the population
// ledger absorbs the rounding, while the seeded bags enter as new mass (massIn).
function mapeWorkersSeed(ledger) {
	const P = mapeWorkers;
	const before = ledger ? mape.totalPop : 0;
	mapeWorkersReset();
	const pop = mape.pop;
	let bagSeed = 0;
	for (let i = 0; i < world.n; i++) {
		const num = Math.floor(pop[i]);
		let spawned = 0;
		for (let s = 0; s < num && P.count < MAPE_WORKERS_MAX; s++) {
			if (mapeWorkersSpawn(i) >= 0) spawned++;
		}
		pop[i] = spawned;
		bagSeed += spawned * MAPE_WORKER_BAG;
	}
	mape.massIn += bagSeed;
	mape.transit += bagSeed;
	if (ledger) mape.popDelta += mapeWorkersTotal() - before;
	if (P.count) {
		P.watchedId = P.id[0];
		mapeWorkersDiaryPush('watching worker #' + P.watchedId);
	}
	mapeRebuildSettlements();
	mapeWorkersRebuildPresent();
}

function mapeWorkersSpawn(cell, x, y) {
	const P = mapeWorkers;
	if (P.count >= MAPE_WORKERS_MAX) return -1;
	const w = P.count++;
	P.id[w] = ++P.nextId;
	P.state[w] = WORKER_WALK_JOB;
	P.cell[w] = cell;
	P.home[w] = cell;
	P.x[w] = x === undefined ? cell % world.size + 0.5 : x;
	P.y[w] = y === undefined ? (cell / world.size | 0) + 0.5 : y;
	P.amount[w] = 1;
	P.tired[w] = 0;
	P.gold[w] = 0;
	P.food[w] = MAPE_WORKER_BAG;
	P.needs[w] = 0;
	P.hunger[w] = 0;
	P.splitAge[w] = 0;
	P.stuck[w] = 0;
	P.since[w] = P.tick;
	return w;
}

// Player edits rewrite pop directly; walkers disband and re-form around the edited layout.
function mapeWorkersSyncPopulation() {
	mapeWorkersDisband();
	mapeWorkersSeed(true);
}

// Walkers dissolve back into residents: bag food returns to the home pantry, gold banks, and
// the field pool reopens as the workforce residents already are (no money or mass moves).
// Leaving particle mode: gold banks with residents, but the unspent bag provisions leave with
// the mode — they were minted at switch-in as day-one rations, so pouring them into pantries
// would let toggle cycles inject stock into the world. Mass stays whole either way.
function mapeWorkersDisband() {
	const P = mapeWorkers;
	for (let w = 0; w < P.count; w++) {
		if (P.food[w] > 0) {
			mape.transit -= P.food[w];
			mape.massOut += P.food[w];
			P.food[w] = 0;
		}
	}
	mapeWorkersBankAll();
	mapeWorkersReset();
}

// Present at a cell feeds industry and wage billing; resting, sheltering and homeward walkers
// ride the depleted view; foragers stay fresh until they are fed again.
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
		if (st === WORKER_WALK_HOME || st === WORKER_ROOM || st === WORKER_SHELTER) depleted[i] += P.amount[w];
		else fresh[i] += P.amount[w];
		if (st === WORKER_SHIFT) shiftAt[i]++;
	}
}

// Population on particles: residents bin on their home cell; births and starvation move
// mape.popDelta, so the standing population ledger holds in this mode too. The published
// figure follows the bins every tick — populationStep is parked in this mode.
function mapeWorkersRebuildPop() {
	const P = mapeWorkers;
	const pop = mape.pop;
	pop.fill(0);
	let sum = 0;
	for (let w = 0; w < P.count; w++) {
		pop[P.home[w]] += P.amount[w];
		sum += P.amount[w];
	}
	mape.totalPop = sum;
	if (sum > mape.popPeak) mape.popPeak = sum;
}

function mapeWorkersStep(dt) {
	const P = mapeWorkers;
	const size = world.size;
	const stepDist = MAPE_WORKER_SPEED * tune.walk * dt;
	mapeForageStep(dt);
	mapeWorkersComfort(dt);
	P.tick++;
	for (let w = P.count - 1; w >= 0; w--) {
		if (mapeWorkersMetabolize(w, dt)) continue;
		switch (P.state[w]) {
			case WORKER_WALK_JOB: mapeWorkersWalkJob(w, stepDist); break;
			case WORKER_SHIFT: mapeWorkersShift(w, dt); break;
			case WORKER_WALK_HOME: mapeWorkersWalkHome(w, stepDist, size); break;
			case WORKER_ROOM: mapeWorkersRest(w, dt); break;
			case WORKER_SHELTER: mapeWorkersShelterStep(w, dt); break;
			case WORKER_FORAGE: mapeWorkersForageStep(w, dt, stepDist, size); break;
		}
	}
	mapeFoundingStep();
	mapeWorkersRebuildPresent();
	mapeWorkersRebuildPop();
	if (P.tick % 20 === 0) mapeWorkersBuildStats();
}

// Industry hosts travelling workforce, not resident households: their crews keep the diffusion
// convention (no household metabolism, no splits) so depots never starve their own staff.
function mapeWorkersMetabolize(w, dt) {
	const P = mapeWorkers;
	if (mapeIsIndustry(P.home[w])) return false;
	if (P.cell[w] === P.home[w]) mapeWorkersFillBag(w, dt);
	const need = MAPE_NEED_FOOD * P.amount[w] * dt;
	if (P.food[w] >= need) {
		P.food[w] -= need;
		mape.transit -= need;
		mape.massOut += need;
		P.hunger[w] = 0;
	} else {
		mape.transit -= P.food[w];
		mape.massOut += P.food[w];
		P.food[w] = 0;
		P.hunger[w] += dt;
	}
	if (P.hunger[w] >= MAPE_WORKER_STARVE_SEC) {
		mapeWorkersStarve(w);
		return true;
	}
	if (P.food[w] <= MAPE_WORKER_HUNGRY && P.state[w] !== WORKER_FORAGE) mapeWorkersEnterForage(w);
	P.splitAge[w] += dt;
	P.needs[w] += (P.comfort[P.home[w]] - P.needs[w]) * P.comfortBlend;
	mapeWorkersMaybeSplit(w);
	return false;
}

// The home pantry fills the bag; metered facilities share the intake service law.
function mapeWorkersFillBag(w, dt) {
	const P = mapeWorkers;
	const home = P.home[w];
	const off = MAPE_RES.FOOD * world.n + home;
	let want = Math.min(MAPE_WORKER_BAG - P.food[w], MAPE_WORKER_FILL * P.amount[w] * dt);
	if (want <= 1e-12) return;
	if (mape.intakeSeconds[home] > 0) want = Math.min(want, mape.goods[off] * (1 - Math.exp(-dt / MAPE_INTAKE_SERVICE_SEC)));
	const take = Math.min(mape.goods[off], want);
	if (take <= 1e-12) return;
	mape.goods[off] -= take;
	mapeRecordUse(MAPE_RES.FOOD, home, take);
	mape.transit += take;
	P.food[w] += take;
}

// Settlement food security is stock cover here: consumption is batched through bags, so the
// flow-based reading of diffusion mode would swing with every commute.
function mapeWorkersComfort(dt) {
	const P = mapeWorkers;
	P.comfortBlend = 1 - Math.exp(-dt / 5);
	const comfort = P.comfort;
	for (let k = 0; k < mape.settleCount; k++) {
		const i = mape.settleCells[k];
		const own = mapeSubsistence(i);
		comfort[i] = own + (1 - own) * mapePopulationImports(i);
	}
}

function mapeWorkersEnterForage(w) {
	const P = mapeWorkers;
	if (P.state[w] === WORKER_SHIFT) P.shiftAt[P.cell[w]]--;
	P.state[w] = WORKER_FORAGE;
	P.since[w] = P.tick;
	P.forageEntries++;
	mapeWorkersDiary(w, 'bag low, foraging at ' + mapeWorkersPlace(P.cell[w]));
}

function mapeWorkersStarve(w) {
	const P = mapeWorkers;
	const gold = P.gold[w];
	if (gold > 0) {
		mapeGoldCreditResidents(P.home[w], gold);
		if (gold > MAPE_WORKER_EPS) mapeWorkersDiary(w, 'banked +' + gold.toFixed(2) + ' g with home');
	}
	if (P.food[w] > 0) {
		mape.goods[MAPE_RES.FOOD * world.n + P.cell[w]] += P.food[w];
		mape.transit -= P.food[w];
		P.food[w] = 0;
	}
	mape.popDelta -= P.amount[w];
	P.deaths += P.amount[w];
	mapeWorkersDiary(w, 'starved at ' + mapeWorkersPlace(P.cell[w]));
	if (P.watchedId === P.id[w]) P.watchedId = -1;
	mapeWorkersDelete(w);
}

function mapeWorkersDelete(w) {
	const P = mapeWorkers;
	const last = --P.count;
	for (const col of P.columns) col[w] = col[last];
}

// Splits follow the lab life rules: met needs, a filled bag, rest behind it and a cooldown.
// Banking means a walker's wealth lives in the home purse, so eligibility counts the carried
// gold plus the worker's share of it; the split itself only halves the pocket (the lab rule).
function mapeWorkersMaybeSplit(w) {
	const P = mapeWorkers;
	if (mape.fixedResidents || P.splitAge[w] < MAPE_WORKER_SPLIT_SEC) return;
	if (P.needs[w] < MAPE_WORKER_SPLIT_NEEDS || P.food[w] < MAPE_WORKER_SPLIT_FOOD) return;
	if (P.tired[w] > MAPE_WORKER_SPLIT_TIRED * P.amount[w]) return;
	const home = P.home[w];
	const residents = Math.max(1, mape.pop[home]);
	if (P.gold[w] + mapeGold.workerPurse[home] / residents < MAPE_WORKER_SPLIT_GOLD * mapeMoneyUnitScale()) return;
	if (mape.pop[home] + 1 > mapeFluidCapacity(home)) return;
	const child = mapeWorkersSpawn(P.cell[w], P.x[w], P.y[w]);
	if (child < 0) return;
	P.home[child] = home;
	P.gold[child] = P.gold[w] *= 0.5;
	P.food[child] = P.food[w] *= 0.5;
	P.tired[child] = P.tired[w] *= 0.5;
	P.needs[child] = P.needs[w];
	P.splitAge[w] = 0;
	P.births += P.amount[child];
	mape.popDelta += P.amount[child];
	mapeWorkersDiary(w, 'split in two at ' + mapeWorkersPlace(P.cell[w]));
	if (P.watchedId === P.id[w]) {
		P.watchedId = P.id[child];
		mapeWorkersDiaryPush('born of #' + P.id[w] + ' at ' + mapeWorkersPlace(P.cell[child]));
	}
}

function mapeWorkersWalkJob(w, stepDist) {
	const P = mapeWorkers;
	const i = P.cell[w];
	const amt = P.amount[w];
	if (P.tired[w] >= amt - MAPE_WORKER_EPS) {
		mapeWorkersGoHome(w);
		return;
	}
	if (mape.jobNeed[i] > 0 && mape.jobNeed[i] - P.shiftAt[i] > MAPE_WORKER_EPS) {
		P.state[w] = WORKER_SHIFT;
		P.shiftAt[i]++;
		P.since[w] = P.tick;
		mapeWorkersDiary(w, 'took a shift at ' + mapeWorkersPlace(i));
		return;
	}
	if (mapeWorkersClimb(w, stepDist) < 0) {
		// No work at the pull peak: head home to rest, or shelter when home is beyond reach.
		mapeWorkersGoHome(w);
		return;
	}
	if (P.tired[w] >= amt - MAPE_WORKER_EPS) mapeWorkersGoHome(w);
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
	if (xi > 0 && terrain[i - 1] !== TERRAIN.WATER && pull[i - 1] > bestPull && mapeWorkersEdgeCond(i, i - 1, size) > 0) { bestPull = pull[i - 1]; best = i - 1; }
	if (xi < size - 1 && terrain[i + 1] !== TERRAIN.WATER && pull[i + 1] > bestPull && mapeWorkersEdgeCond(i, i + 1, size) > 0) { bestPull = pull[i + 1]; best = i + 1; }
	if (yi > 0 && terrain[i - size] !== TERRAIN.WATER && pull[i - size] > bestPull && mapeWorkersEdgeCond(i, i - size, size) > 0) { bestPull = pull[i - size]; best = i - size; }
	if (yi < size - 1 && terrain[i + size] !== TERRAIN.WATER && pull[i + size] > bestPull && mapeWorkersEdgeCond(i, i + size, size) > 0) { bestPull = pull[i + size]; best = i + size; }
	if (best < 0) return -1;
	const c = mapeWorkersEdgeCond(i, best, size);
	const ds = mapeWorkersStepTo(w, best, stepDist, size, terrain, c);
	if (ds > 0 && c > 0) {
		const amt = P.amount[w];
		const next = P.tired[w] + (ds * TRANSPORT_STEP_REF / c) * MAPE_WORKER_WALK_TIRE * amt;
		P.tired[w] = next >= amt - MAPE_WORKER_EPS ? amt : next;
	}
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
		mapeWorkersGoHome(w, i);
	}
}

function mapeWorkersGoHome(w, fromCell) {
	const P = mapeWorkers;
	if (mapeWorkersFarFromHome(w)) {
		mapeWorkersEnterShelter(w);
		return;
	}
	if (fromCell !== undefined) P.shiftAt[fromCell]--;
	P.state[w] = WORKER_WALK_HOME;
	P.since[w] = P.tick;
	mapeWorkersDiary(w, 'heads home');
}

// A founding hamlet adopts its settlers: the home cell moves, the person does not.
function mapeWorkersRehome(w, site) {
	const P = mapeWorkers;
	P.home[w] = site;
	if (P.state[w] === WORKER_SHELTER) {
		P.state[w] = WORKER_WALK_HOME;
		P.since[w] = P.tick;
	}
	mapeWorkersDiary(w, 'joined the new hamlet at ' + mapeWorkersPlace(site));
}

function mapeWorkersFarFromHome(w) {
	const P = mapeWorkers, size = world.size, home = P.home[w];
	const dx = (P.cell[w] % size) - (home % size);
	const dy = ((P.cell[w] / size) | 0) - ((home / size) | 0);
	return Math.hypot(dx, dy) > MAPE_WORKER_SHELTER_REACH;
}

function mapeWorkersEnterShelter(w) {
	const P = mapeWorkers;
	if (P.state[w] === WORKER_SHIFT) P.shiftAt[P.cell[w]]--;
	P.state[w] = WORKER_SHELTER;
	P.since[w] = P.tick;
	mapeWorkersDiary(w, 'shelters at ' + mapeWorkersPlace(P.cell[w]));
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
	const distPosBefore = Math.hypot(P.x[w] - (hx + 0.5), P.y[w] - (hy + 0.5));
	mapeWorkersStepTo(w, best, stepDist, size, terrain);
	if (Math.hypot(P.x[w] - (hx + 0.5), P.y[w] - (hy + 0.5)) >= distPosBefore - MAPE_WORKER_EPS) {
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
	if (gold > 0) {
		mapeGoldCreditResidents(P.home[w], gold);
		P.gold[w] = 0;
		if (gold > MAPE_WORKER_EPS) mapeWorkersDiary(w, 'banked +' + gold.toFixed(2) + ' g with home');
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

// Shelter rest is the draft's open-ground rest: slow, free, and where hamlets grow from.
function mapeWorkersShelterStep(w, dt) {
	const P = mapeWorkers;
	if (P.tired[w] > MAPE_WORKER_EPS) P.tired[w] = Math.max(0, P.tired[w] - MAPE_WORKER_REST * 0.5 * P.amount[w] * dt);
	if (P.tired[w] <= MAPE_WORKER_EPS && P.tick - P.since[w] >= MAPE_WORKER_DWELL_TICKS) {
		P.state[w] = WORKER_WALK_JOB;
		P.since[w] = P.tick;
	}
}

// Dedicated forage mode ignores jobs and home until the bag is filled again.
function mapeWorkersForageStep(w, dt, stepDist, size) {
	const P = mapeWorkers;
	const picked = mapeForagePick(P.cell[w], MAPE_WORKER_BAG - P.food[w], dt);
	if (picked > 0) {
		P.food[w] += picked;
		mape.transit += picked;
	}
	if (P.tired[w] > MAPE_WORKER_EPS) P.tired[w] = Math.max(0, P.tired[w] - MAPE_WORKER_REST * 0.25 * P.amount[w] * dt);
	if (P.food[w] >= MAPE_WORKER_FED) {
		P.state[w] = P.tired[w] > MAPE_WORKER_EPS ? WORKER_WALK_HOME : WORKER_WALK_JOB;
		P.since[w] = P.tick;
		mapeWorkersDiary(w, 'bag refilled, back to work');
		return;
	}
	mapeWorkersClimbForage(w, stepDist, size);
}

function mapeWorkersClimbForage(w, stepDist, size) {
	const P = mapeWorkers;
	const terrain = world.terrain;
	const i = P.cell[w];
	const xi = i % size, yi = (i / size | 0);
	const cur = mapeForageScore(i);
	let best = -1, bestScore = cur;
	if (xi > 0 && terrain[i - 1] !== TERRAIN.WATER && mapeForageScore(i - 1) > bestScore) { bestScore = mapeForageScore(i - 1); best = i - 1; }
	if (xi < size - 1 && terrain[i + 1] !== TERRAIN.WATER && mapeForageScore(i + 1) > bestScore) { bestScore = mapeForageScore(i + 1); best = i + 1; }
	if (yi > 0 && terrain[i - size] !== TERRAIN.WATER && mapeForageScore(i - size) > bestScore) { bestScore = mapeForageScore(i - size); best = i - size; }
	if (yi < size - 1 && terrain[i + size] !== TERRAIN.WATER && mapeForageScore(i + size) > bestScore) { bestScore = mapeForageScore(i + size); best = i + size; }
	if (best < 0) return;
	mapeWorkersStepTo(w, best, stepDist, size, terrain);
}

function mapeWorkersEdgeCond(ci, ni, size) {
	if (!transport.condR) return TRANSPORT_STEP_REF;
	const d = ni - ci;
	if (d === 1) return transport.condR[ci];
	if (d === -1) return transport.condR[ni];
	if (d === size) return transport.condD[ci];
	if (d === -size) return transport.condD[ni];
	return transport.speed ? transport.speed[ni] : TRANSPORT_STEP_REF;
}

// Axial step toward a 4-neighbour centre scaled by edge conductance (same terrain law as fluid and
// parcels); returns the Euclidean distance covered so callers can charge walking fatigue.
function mapeWorkersStepTo(w, ni, stepDist, size, terrain, cond) {
	const P = mapeWorkers;
	const c = cond === undefined ? mapeWorkersEdgeCond(P.cell[w], ni, size) : cond;
	if (c <= 0) return 0;
	const move = Math.min(MAPE_WORKER_STEP_CAP, stepDist * c);
	const bx = ni % size + 0.5, by = (ni / size | 0) + 0.5;
	const x = P.x[w], y = P.y[w];
	const dx = bx - x, dy = by - y;
	const d = Math.hypot(dx, dy);
	if (d <= 0) return 0;
	let nx, ny, ds;
	if (d <= move) { nx = bx; ny = by; ds = d; }
	else { nx = x + dx / d * move; ny = y + dy / d * move; ds = move; }
	const ci = Math.floor(ny) * size + Math.floor(nx);
	if (terrain[ci] === TERRAIN.WATER) return 0;
	P.x[w] = nx;
	P.y[w] = ny;
	P.cell[w] = ci;
	return ds;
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
		if (P.gold[w] > 0) {
			mapeGoldCreditResidents(P.home[w], P.gold[w]);
			P.gold[w] = 0;
		}
	}
}

function mapeWorkersPlace(i) {
	return (i % world.size) + ',' + ((i / world.size) | 0);
}

function mapeWorkersIndexOfId(id) {
	const P = mapeWorkers;
	for (let w = 0; w < P.count; w++) if (P.id[w] === id) return w;
	return -1;
}

// Diary lines exist only for the watched worker; the id check comes first so the hot loop
// never builds strings for the other 4095 walkers.
function mapeWorkersDiary(w, text) {
	const P = mapeWorkers;
	if (P.watchedId < 0 || P.id[w] !== P.watchedId) return;
	mapeWorkersDiaryPush('t' + P.tick + ' #' + P.id[w] + ' ' + text);
}

function mapeWorkersDiaryPush(text) {
	const P = mapeWorkers;
	P.diary.unshift(text);
	if (P.diary.length > WORKER_DIARY_CAP) P.diary.pop();
}

// HUD cache: wealth distribution, richest walkers and bag totals at 1 s granularity.
function mapeWorkersBuildStats() {
	const P = mapeWorkers;
	const top = P.statTop, buckets = P.statBuckets;
	top.fill(0);
	buckets.fill(0);
	const width = Math.max(1e-6, 0.25 * mapeMoneyUnitScale());
	let gold = 0, bag = 0;
	for (let w = 0; w < P.count; w++) {
		const g = P.gold[w];
		gold += g;
		bag += P.food[w];
		buckets[Math.min(WORKER_STAT_BUCKETS - 1, g / width | 0)]++;
		for (let k = 0; k < WORKER_STAT_TOP; k++) {
			if (g <= top[k * 2]) continue;
			for (let m = WORKER_STAT_TOP - 1; m > k; m--) {
				top[m * 2] = top[(m - 1) * 2];
				top[m * 2 + 1] = top[(m - 1) * 2 + 1];
			}
			top[k * 2] = g;
			top[k * 2 + 1] = P.id[w];
			break;
		}
	}
	P.statGold = gold;
	P.statBag = bag;
	P.statCount = P.count;
	P.statMean = P.count ? gold / P.count : 0;
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeWorkers, mapeWorkersPrepare, mapeWorkersReset, mapeWorkersSeed, mapeWorkersStep,
		mapeWorkersDeliverWage, mapeWorkersBankAll, mapeWorkersTotal, mapeWorkersCarried, mapeWorkersBagTotal,
		mapeWorkersSyncPopulation, mapeWorkersDisband, mapeWorkersBuildStats, mapeWorkersIndexOfId,
		MAPE_WORKERS_MAX, MAPE_WORKER_BAG, WORKER_STATE_NAME,
		WORKER_WALK_JOB, WORKER_SHIFT, WORKER_WALK_HOME, WORKER_ROOM, WORKER_SHELTER, WORKER_FORAGE
	};
}
