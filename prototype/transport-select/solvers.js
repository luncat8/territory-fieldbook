// Owns: the five price solvers — diffusion, gas pressure, telegraph wave, Dijkstra delivered, Bellman soft-min.
// Edit for: one solver's law at a time. Item transport, gates and the ledger belong to other files.
'use strict';

const SOLVER_DIFFUSE = 'diffusion';
const SOLVER_GAS = 'gas';
const SOLVER_TELEGRAPH = 'telegraph';
const SOLVER_DIJKSTRA = 'dijkstra';
const SOLVER_BELLMAN = 'bellman';
const SOLVER_IDS = [SOLVER_DIFFUSE, SOLVER_GAS, SOLVER_TELEGRAPH, SOLVER_DIJKSTRA, SOLVER_BELLMAN];
const SOLVER_LABEL = {
	diffusion: 'Diffusion',
	gas: 'Gas pressure',
	telegraph: 'Telegraph wave',
	dijkstra: 'Dijkstra delivered',
	bellman: 'Bellman soft-min'
};
const SOLVER_NOTE = {
	diffusion: 'One Jacobi pass per tick; the bid fades with distance.',
	gas: 'Conservative density flux: a wave front, then a linear pressure ramp to the buyer.',
	telegraph: 'Damped wave: a fast front that settles into the same steady state as diffusion.',
	dijkstra: 'Multi-source max-heap delivered price, solved on demand and held between solves.',
	bellman: 'Soft-min over neighbour cost; β slides from diffusion toward shortest path.'
};

// Haul is priced per *meadow* step, then scaled by the terrain: cost(c) = SOLVER_COST · meadow / c.
// One double division (as earlier drafts had it) doubles the cost and cuts a 16-cell chain's reach
// to nothing, which reads as a broken solver instead of an honest reach limit.
const SOLVER_COST = 0.03;
const SOLVER_STEP = SOLVER_COST * TERRAIN_SPEED[GRID_TERRAIN.MEADOW];
const solverStepCost = c => SOLVER_STEP / c;
const SOLVER_DIFFUSE_RATE = 9;   // cells^2/s at c = 1
const SOLVER_LEAK = 0.03;        // 1/s — every price field leaks, which is what bounds its reach
const GAS_KAPPA = 26;            // pressure diffusivity (deliberately large: the front must be fast)
const GAS_DONOR = 0.25;          // share of a cell's density one edge may take
const GAS_CAP = 3;               // density clip: above it the field is incompressible
const WAVE_C2 = 48;              // c² for the telegraph operator: c ≈ 6.9 cells/s at c = 1
const GAMMA = 0.9;               // damping: the front dies in roughly 1/γ seconds, not before it arrives
const SOLVER_SOURCE = 4;         // price/s a fully open buyer injects while it stays unmet
const BELLMAN_FLOOR = 1e-12;

const priceEngine = { id: SOLVER_DIFFUSE, beta: 6, wave: WAVE_C2, gamma: GAMMA, gas: GAS_KAPPA, cap: GAS_CAP, stockFeedback: false };

// Per-run solver state, sized to the widest map mode and sliced per item so a switch never allocates.
const priceEngineState = {
	prev: null, wave: null, gas: null, gasNext: null, visit: null, keys: null, keyStamp: null,
	stamp: 0, solvedAt: -1, solves: 0, heldFrames: 0, held: null, hasField: null
};

function solverReset(n = grid.n * 4) {
	heapReset(n * 4);
	priceEngineState.prev = new Float64Array(n * ITEM_COUNT);
	priceEngineState.wave = new Float64Array(n * ITEM_COUNT);
	priceEngineState.gas = new Float64Array(n * ITEM_COUNT);
	priceEngineState.gasNext = new Float64Array(n * ITEM_COUNT);
	priceEngineState.visit = new Int32Array(n);
	priceEngineState.keys = new Float64Array(n);
	priceEngineState.keyStamp = new Int32Array(n);
	priceEngineState.stamp = 0;
	priceEngineState.solves = 0;
	priceEngineState.heldFrames = 0;
	priceEngineState.held = new Uint8Array(ITEM_COUNT);
	priceEngineState.hasField = new Uint8Array(ITEM_COUNT);
}

function solverSet(id) {
	priceEngine.id = SOLVER_IDS.includes(id) ? id : SOLVER_DIFFUSE;
	priceEngineState.solvedAt = -1;
	return priceEngine.id;
}

// The buyer stops bidding when its input depot is full or stopped; cell stock at its gate
// additionally reduces its bid. Other stock only affects prices when the experiment is enabled.
function solverBid(sim, item) {
	const f = inputSite(item);
	if (scenarioRoom(sim, f, item) <= 0) return 0;
	if (placementStocksInDepot()) return 1;
	return Math.max(0, 1 - amountPlane(item)[sim.cells[f]] / CELL_CAP);
}

// Diffusion — the baseline: one pass and a decay. Slow, and non-monotone at long range.
function solverDiffuse(sim, item, dt) {
	const price = pricePlane(item);
	const cell = sim.cells[inputSite(item)];
	const bid = solverBid(sim, item);
	if (bid > price[cell]) price[cell] = bid;
	diffusePlane(price, SOLVER_DIFFUSE_RATE * dt, Math.exp(-SOLVER_LEAK * dt));
}

// Gas — pressure as a compressible density: conservative edge flux between clipped potentials, a
// buyer that injects demand and a uniform leak. The source-plus-leak pair has a linear steady state,
// so the ramp prices the haul honestly; κ is large enough that the front arrives like a wave.
function solverGas(sim, item, dt) {
	const size = grid.n;
	const plane = priceEngineState.gas.subarray(item * size, (item + 1) * size);
	const next = priceEngineState.gasNext.subarray(item * size, (item + 1) * size);
	const price = pricePlane(item);
	const cond = grid.cond, neighbor = grid.neighbor;
	const cell = sim.cells[inputSite(item)];
	plane[cell] += solverBid(sim, item) * dt;
	const keep = Math.exp(-SOLVER_LEAK * dt);
	next.set(plane);
	for (let i = 0; i < size; i++) {
		const u = plane[i] < priceEngine.cap ? plane[i] : priceEngine.cap;
		const at = i * 4;
		for (let k = 0; k < 4; k++) {
			const j = neighbor[at + k];
			if (j <= i) continue;
			const c = cond[at + k];
			if (c <= 0) continue;
			const uj = plane[j] < priceEngine.cap ? plane[j] : priceEngine.cap;
			const flux = priceEngine.gas * c * (u - uj) * dt;
			if (flux > 0) {
				const send = Math.min(flux, next[i] * GAS_DONOR);
				next[i] -= send;
				next[j] += send;
			} else if (flux < 0) {
				const send = Math.min(-flux, next[j] * GAS_DONOR);
				next[j] -= send;
				next[i] += send;
			}
		}
	}
	for (let i = 0; i < size; i++) price[i] = (next[i] < priceEngine.cap ? next[i] : priceEngine.cap) * keep;
	for (let i = 0; i < size; i++) plane[i] = next[i] * keep;
}

// Telegraph — ∂²u/∂t² + γ·∂u/∂t = c²·∇²u, two buffers, one stencil pass. The front is fast and the
// damped steady state is the same Laplace-with-leak solution diffusion reaches. `wave` is the
// velocity buffer; parcels still follow the spatial price gradient.
function solverTelegraph(sim, item, dt) {
	const size = grid.n;
	const price = pricePlane(item);
	const wave = priceEngineState.wave.subarray(item * size, (item + 1) * size);
	const cond = grid.cond, neighbor = grid.neighbor;
	const cell = sim.cells[inputSite(item)];
	const damp = Math.exp(-priceEngine.gamma * dt);
	const keep = Math.exp(-SOLVER_LEAK * dt);
	for (let i = 0; i < size; i++) {
		const at = i * 4;
		const lap = cond[at] * (price[neighbor[at]] - price[i])
			+ cond[at + 1] * (price[neighbor[at + 1]] - price[i])
			+ cond[at + 2] * (price[neighbor[at + 2]] - price[i])
			+ cond[at + 3] * (price[neighbor[at + 3]] - price[i]);
		wave[i] = (wave[i] * damp + priceEngine.wave * lap * dt) * 0.999;
	}
	for (let i = 0; i < size; i++) {
		const next = (price[i] + wave[i] * dt) * keep;
		price[i] = next > 0 ? next : 0;
	}
	price[cell] += SOLVER_SOURCE * solverBid(sim, item) * dt;
}

// Dijkstra — the delivered price: the buyer bid discounted by the cheapest haul back to the buyer,
// solved on a max-heap (negated keys on the min-heap) and held until the bid or terrain changes.
// A held frame costs nothing, so the comparison can report solve cost separately from tick cost.
function solverDijkstra(sim, item, dt, clock) {
	const size = grid.n;
	const price = pricePlane(item);
	const cond = grid.cond, neighbor = grid.neighbor;
	const cell = sim.cells[inputSite(item)];
	const bid = solverBid(sim, item);
	if (bid <= 0) {
		if (clock.hasField[item]) price.fill(0);
		clock.held[item] = 1;
		clock.hasField[item] = 0;
		return;
	}
	if (clock.hasField[item] && !clock.held[item]) return;
	// A solve re-stamps the field. `visit[cell] = 0` matters: `stamp` is never 0, so the source's own
	// pop settles it instead of skipping it as already visited — the bug that drained the heap on the
	// first on-demand solve (a moved buyer) and left an all-zero field behind it.
	price.fill(0);
	const stamp = ++priceEngineState.stamp;
	const keys = priceEngineState.keys, keyStamp = priceEngineState.keyStamp, visit = priceEngineState.visit;
	heap.size = 0;
	keys[cell] = -bid;
	keyStamp[cell] = stamp;
	visit[cell] = 0;
	heapPush(-bid, cell);
	while (heap.size > 0) {
		const key = heap.key[0], i = heap.cell[0];
		heapPop();
		if (visit[i] === stamp) continue;
		visit[i] = stamp;
		const value = -key;
		price[i] = value;
		if (value <= 0) continue;
		for (let k = 0; k < 4; k++) {
			const j = neighbor[i * 4 + k];
			const c = cond[i * 4 + k];
			if (c <= 0) continue;
			const reach = value - solverStepCost(c);
			if (reach <= 0 || visit[j] === stamp) continue;
			if (keyStamp[j] === stamp && keys[j] >= -reach) continue;
			keyStamp[j] = stamp;
			keys[j] = -reach;
			heapPush(-reach, j);
		}
	}
	clock.held[item] = 0;
	clock.hasField[item] = 1;
	clock.solves++;
}

// Bellman soft-min — F ← m − log(Σ w·exp(−β(F_j + c_j − m))) / β. β → 0 gives the ordinary
// Laplacian (diffusion), β → ∞ the hard min (shortest path); every intermediate β keeps a smooth
// gradient. One pass and no CFL condition, which is the draft's argument for this operator.
// F is a *cost*, so the potential items climb is its negative; the sign is normalized here once.
function solverBellman(sim, item, dt) {
	const size = grid.n;
	const price = pricePlane(item);
	const cost = priceEngineState.prev.subarray(item * size, (item + 1) * size);
	const cond = grid.cond, neighbor = grid.neighbor;
	const cell = sim.cells[inputSite(item)];
	const beta = priceEngine.beta;
	const bid = solverBid(sim, item);
	const keep = Math.exp(-SOLVER_LEAK * dt);
	if (bid <= 0) {
		for (let i = 0; i < size; i++) price[i] *= keep;
		return;
	}
	// The buyer is the only zero-cost node and is re-stamped every tick, so the soft-min never
	// forgets where the market is. Every other cell relaxes towards its neighbours' cost.
	cost[cell] = 0;
	for (let i = 0; i < size; i++) {
		if (i === cell) continue;
		const at = i * 4;
		let m = Infinity;
		for (let k = 0; k < 4; k++) {
			const c = cond[at + k];
			if (c <= 0) continue;
			const v = cost[neighbor[at + k]] + solverStepCost(c);
			if (v < m) m = v;
		}
		if (!Number.isFinite(m)) { cost[i] = 0; continue; }
		let sum = 0;
		for (let k = 0; k < 4; k++) {
			const c = cond[at + k];
			if (c <= 0) continue;
			sum += Math.exp(-beta * (cost[neighbor[at + k]] + solverStepCost(c) - m));
		}
		// Σw must be 1 for the soft-min to be a min: Σ ¼·exp(−β·(v − m)) → 1 as β → 0, which is
		// exactly the average that degenerates to the Laplacian.
		cost[i] = m - (sum > BELLMAN_FLOOR ? Math.log(sum / 4) / beta : 0);
	}
	// Exposure: price = 1/(1 + cost), i.e. 1 at the market and fading outward. The push climbs it,
	// so items move toward the buyer exactly as they do under every other solver's price.
	for (let i = 0; i < size; i++) price[i] = bid * keep / (1 + cost[i]);
}

// A dragged gate moves the one source every field is built from. Solvers that rebuild from the
// current cell list (diffusion, gas, telegraph, bellman) heal on the next pass; the held Dijkstra
// field does not, so it is dropped here and rebuilt from the new buyer on the next tick.
function solverRelocate(f, from, to) {
	for (let item = 0; item < ITEM_COUNT; item++) {
		if (inputSite(item) !== f) continue;
		priceEngineState.held[item] = 1;
		priceEngineState.hasField[item] = 0;
	}
}

function solverClear(item) {
	const start = item * grid.n, end = start + grid.n;
	fields.price.fill(0, start, end);
	priceEngineState.prev.fill(0, start, end);
	priceEngineState.wave.fill(0, start, end);
	priceEngineState.gas.fill(0, start, end);
	priceEngineState.gasNext.fill(0, start, end);
	priceEngineState.held[item] = 1;
	priceEngineState.hasField[item] = 0;
}

// The one dispatch every placement and the run loop call. Solvers only ever write price.
// Experimental local stock sink: stock depresses the price at its physical cell, not demand
// at the buyer. Depot inventory and in-flight parcels count at their current positions.
function solverStockFeedback(sim, item, dt) {
	const price = pricePlane(item), amount = amountPlane(item);
	const gas = priceEngineState.gas;
	const offset = item * grid.n;
	for (let i = 0; i < grid.n; i++) {
		const factor = Math.exp(-dt * amount[i] / CELL_CAP);
		price[i] *= factor;
		if (priceEngine.id === SOLVER_GAS) gas[offset + i] *= factor;
	}
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const cell = sim.cells[f];
		const factor = Math.exp(-dt * sim.stock[itemIndex(item, f)] / CELL_CAP);
		price[cell] *= factor;
		if (priceEngine.id === SOLVER_GAS) gas[offset + cell] *= factor;
	}
	if (itemLayout.id !== PLACE_PARCELS) return;
	for (let p = 0; p < parcel.count; p++) {
		if (parcel.item[p] !== item) continue;
		const cell = gridCell(Math.round(parcel.x[p]), Math.round(parcel.y[p]));
		const factor = Math.exp(-dt * parcel.amount[p] / CELL_CAP);
		price[cell] *= factor;
		if (priceEngine.id === SOLVER_GAS) gas[offset + cell] *= factor;
	}
}

function solverStep(sim, dt) {
	if (!placementBids(sim)) return;
	for (let item = 0; item < ITEM_COUNT; item++) {
		if (priceEngine.id === SOLVER_DIFFUSE) solverDiffuse(sim, item, dt);
		else if (priceEngine.id === SOLVER_GAS) solverGas(sim, item, dt);
		else if (priceEngine.id === SOLVER_TELEGRAPH) solverTelegraph(sim, item, dt);
		else if (priceEngine.id === SOLVER_DIJKSTRA) solverDijkstra(sim, item, dt, priceEngineState);
		else solverBellman(sim, item, dt);
		if (priceEngine.stockFeedback) solverStockFeedback(sim, item, dt);
	}
}

if (typeof module !== 'undefined') {
	module.exports = {
		SOLVER_DIFFUSE, SOLVER_GAS, SOLVER_TELEGRAPH, SOLVER_DIJKSTRA, SOLVER_BELLMAN,
		SOLVER_IDS, SOLVER_LABEL, SOLVER_NOTE, SOLVER_STEP, SOLVER_LEAK,
		priceEngine, priceEngineState, solverReset, solverSet, solverBid, solverRelocate, solverClear, solverStep
	};
}
