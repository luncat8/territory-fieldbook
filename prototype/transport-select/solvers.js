// Owns: the five price solvers — diffusion, gas pressure, telegraph wave, Dijkstra delivered, Bellman soft-min.
// Edit for: one solver's law at a time. Item transport, gates and the ledger belong to other files.
'use strict';

const SOLVER_DIFFUSE = 'diffusion';
const SOLVER_GAS = 'gas';
const SOLVER_TELEGRAPH = 'telegraph';
const SOLVER_DIJKSTRA = 'dijkstra';
const SOLVER_BELLMAN = 'bellman';
// Telegraph last: it is the one solver whose field rings, so it belongs at the end of the list a
// reader walks (and of the race table), after the four that settle.
const SOLVER_IDS = [SOLVER_DIFFUSE, SOLVER_GAS, SOLVER_DIJKSTRA, SOLVER_BELLMAN, SOLVER_TELEGRAPH];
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
	dijkstra: 'Multi-source max-heap delivered price, held until its bid or its stock moves.',
	bellman: 'Soft-min over neighbour cost; β slides from diffusion toward shortest path.'
};

// Haul is priced per *meadow* step, scaled by terrain and the independent loss multiplier.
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
const SOLVER_SINK = 40;          // price/s a stopped buyer destroys: the field's far end is a near-zero floor
const SOLVER_SOURCE = 4;         // price/s a fully open buyer injects while it stays unmet
// Stock feedback, two laws for one experiment. A cell holding a full CELL_CAP of an item is a glut:
// a *persistent* field (diffusion, gas, telegraph) pays for it with a decay rate (below), and a
// *path* field (Dijkstra, Bellman) pays for it in its step cost — hauling out of a glutted cell is
// as expensive as crossing SOLVER_STOCK slow cells. Both say "stock lowers the local price"; neither
// is re-applied to a field that was already solved, so no solve can go stale behind it.
const SOLVER_STOCK = 1;          // extra step-cost multiples at a full cell
const SOLVER_BID_EPS = 1e-3;     // a held field is re-solved once its bid has drifted this far
const SOLVER_STOCK_EPS = 2e-3;   // ...or once any cell's stock has drifted this far
const BELLMAN_FLOOR = 1e-12;

const priceEngine = { id: SOLVER_DIFFUSE, beta: 6, wave: WAVE_C2, gamma: GAMMA, gas: GAS_KAPPA, cap: GAS_CAP, stockFeedback: false };

// Per-run solver state, sized to the widest map mode and sliced per item so a switch never allocates.
const priceEngineState = {
	prev: null, wave: null, gas: null, gasNext: null, visit: null, keys: null, keyStamp: null,
	stamp: 0, solvedAt: -1, solves: 0, heldFrames: 0, held: null, hasField: null,
	stockAt: null, solvedStock: null, bid: null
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
	priceEngineState.stockAt = new Float64Array(n);
	priceEngineState.solvedStock = new Float64Array(n * ITEM_COUNT);
	priceEngineState.bid = new Float64Array(ITEM_COUNT).fill(-1);
}

function solverSet(id) {
	priceEngine.id = SOLVER_IDS.includes(id) ? id : SOLVER_DIFFUSE;
	priceEngineState.solvedAt = -1;
	if (priceEngineState.bid) priceEngineState.bid.fill(-1);
	return priceEngine.id;
}

// The bid is a purchase, not the buyer's existence. A buyer at its cap, or one whose work has
// stopped, bids nothing — but its cell stays a sink (`solverSink`), so the field around it is still
// "the place a unit goes to be absorbed" and the far end drops to near zero. Without that floor the
// source keeps pressing and the field relaxes toward flat wherever the goods cannot move: a 10× map
// then reads as a weaker version of a flat one instead of a map with a market at one end.
function solverBid(sim, item) {
	const f = inputSite(item);
	if (scenarioRoom(sim, f, item) <= 0) return 0;
	if (placementStocksInDepot()) return 1;
	return Math.max(0, 1 - amountPlane(item)[sim.cells[f]] / CELL_CAP);
}

// The sink: the buyer's cell is a fixed-price boundary held at its bid — never a stale maximum. A
// satisfied buyer therefore stops pulling on the tick it fills, and a leaky field cannot keep a
// plateau the buyer is no longer paying for, so the far end keeps a real floor.
function solverSink(sim, item, plane) {
	plane[sim.cells[inputSite(item)]] = solverBid(sim, item);
}

// Diffusion — the baseline: one pass and a decay. Slow, and non-monotone at long range.
function solverDiffuse(sim, item, dt) {
	const price = pricePlane(item);
	const cell = sim.cells[inputSite(item)];
	const bid = solverBid(sim, item);
	if (bid > price[cell]) price[cell] = bid;
	diffusePlane(price, SOLVER_DIFFUSE_RATE * dt, Math.exp(-SOLVER_LEAK * dt), SOLVER_LEAK);
	solverSink(sim, item, price);
}

// Gas — pressure as a compressible density: conservative edge flux between clipped potentials, a
// buyer that injects demand and a loss-dependent leak. The source-plus-leak pair has a linear steady state,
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
	for (let i = 0; i < size; i++) price[i] = (next[i] < priceEngine.cap ? next[i] : priceEngine.cap) * Math.pow(keep, grid.loss[i]);
	for (let i = 0; i < size; i++) plane[i] = next[i] * Math.pow(keep, grid.loss[i]);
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
		const next = (price[i] + wave[i] * dt) * Math.pow(keep, grid.loss[i]);
		price[i] = next > 0 ? next : 0;
	}
	price[cell] += SOLVER_SOURCE * solverBid(sim, item) * dt;
}

// Dijkstra — the delivered price: the buyer bid exponentially discounted by the cheapest haul,
// solved on a max-heap (negated keys on the min-heap) and held while its inputs still hold.
//
// Holding it is only safe while nothing it read has moved, and two things move every tick: the bid
// (the buyer's own cell fills and empties) and, under stock feedback, the per-cell glut. A field
// held across a moving input does not decay towards a new answer, it decays *away* from the old one
// — the first version held it under stock feedback too, so the sink multiplied an already-solved
// field every tick and halved the corridor's throughput. Both drifts are now cheap to detect, and
// the solve is skipped until one of them crosses its epsilon.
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
	if (clock.hasField[item] && !clock.held[item] && !solverStale(clock, item, bid)) return;
	// Stock feedback is priced per cell as extra haul cost, not multiplied into the solved field:
	// a glut three cells from the buyer then costs every cell behind it, which is a delivered price.
	const stock = priceEngine.stockFeedback ? clock.stockAt : null;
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
			const reach = value * Math.exp(-solverStepCost(c) * lossEdge(i, j) * (stock ? 1 + SOLVER_STOCK * stock[j] / CELL_CAP : 1));
			if (reach <= 0 || visit[j] === stamp) continue;
			if (keyStamp[j] === stamp && keys[j] >= -reach) continue;
			keyStamp[j] = stamp;
			keys[j] = -reach;
			heapPush(-reach, j);
		}
	}
	clock.held[item] = 0;
	clock.hasField[item] = 1;
	clock.bid[item] = bid;
	if (stock) clock.solvedStock.set(stock, item * size);
	clock.solves++;
}

// Has anything the held field was solved from moved? The bid moves when the buyer's depot fills, the
// stock when goods do. Cheap enough to run per tick, so the solve runs only when it would change.
function solverStale(clock, item, bid) {
	if (Math.abs(bid - clock.bid[item]) > SOLVER_BID_EPS) return true;
	if (!priceEngine.stockFeedback) return false;
	const stock = clock.stockAt, snap = clock.solvedStock, at = item * grid.n;
	for (let i = 0; i < grid.n; i++) if (Math.abs(stock[i] - snap[at + i]) > SOLVER_STOCK_EPS) return true;
	return false;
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
	const stock = priceEngine.stockFeedback ? priceEngineState.stockAt : null;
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
		// Hauling out of a glutted cell costs more, so its cost-to-market — and with it its price —
		// sits lower than its neighbours'. The same rule Dijkstra charges on the edge it relaxes.
		const own = grid.loss[i] * (stock ? 1 + SOLVER_STOCK * stock[i] / CELL_CAP : 1);
		let m = Infinity;
		for (let k = 0; k < 4; k++) {
			const c = cond[at + k];
			if (c <= 0) continue;
			const v = cost[neighbor[at + k]] + solverStepCost(c) * own;
			if (v < m) m = v;
		}
		if (!Number.isFinite(m)) { cost[i] = 0; continue; }
		let sum = 0;
		for (let k = 0; k < 4; k++) {
			const c = cond[at + k];
			if (c <= 0) continue;
			sum += Math.exp(-beta * (cost[neighbor[at + k]] + solverStepCost(c) * own - m));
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

// The map changed under a held field: every field is rebuilt from the new ground on its next pass.
function solverInvalidate() {
	for (let item = 0; item < ITEM_COUNT; item++) {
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

// Experimental local stock sink: stock depresses the price at its physical cell, not demand at the
// buyer. Depot inventory and in-flight parcels count at their current positions, so the one field
// below is what both stock laws read.
function solverStockField(sim, item) {
	const stock = priceEngineState.stockAt;
	stock.set(amountPlane(item));
	for (let f = 0; f < FACILITY_COUNT; f++) stock[sim.cells[f]] += sim.stock[itemIndex(item, f)];
	if (itemLayout.id === PLACE_PARCELS) {
		for (let p = 0; p < parcel.count; p++) {
			if (parcel.item[p] !== item) continue;
			stock[gridCell(Math.round(parcel.x[p]), Math.round(parcel.y[p]))] += parcel.amount[p];
		}
	}
	return stock;
}

// Path fields (Dijkstra, Bellman) charge the glut in their step cost instead — see SOLVER_STOCK —
// so this decay is for the fields that persist between ticks and relax towards their answer.
const solverPricesStockInPath = () => priceEngine.id === SOLVER_DIJKSTRA || priceEngine.id === SOLVER_BELLMAN;

function solverStockFeedback(sim, item, dt) {
	const price = pricePlane(item);
	const stock = priceEngineState.stockAt;
	const gas = priceEngine.id === SOLVER_GAS ? priceEngineState.gas : null;
	const offset = item * grid.n;
	for (let i = 0; i < grid.n; i++) {
		const held = stock[i];
		if (held <= 0) continue;
		const factor = Math.exp(-dt * held / CELL_CAP);
		price[i] *= factor;
		if (gas) gas[offset + i] *= factor;
	}
}

function solverStep(sim, dt) {
	if (!placementBids(sim)) return;
	for (let item = 0; item < ITEM_COUNT; item++) {
		if (priceEngine.stockFeedback) solverStockField(sim, item);
		if (priceEngine.id === SOLVER_DIFFUSE) solverDiffuse(sim, item, dt);
		else if (priceEngine.id === SOLVER_GAS) solverGas(sim, item, dt);
		else if (priceEngine.id === SOLVER_TELEGRAPH) solverTelegraph(sim, item, dt);
		else if (priceEngine.id === SOLVER_DIJKSTRA) solverDijkstra(sim, item, dt, priceEngineState);
		else solverBellman(sim, item, dt);
		if (priceEngine.stockFeedback && !solverPricesStockInPath()) solverStockFeedback(sim, item, dt);
	}
}

if (typeof module !== 'undefined') {
	module.exports = {
		SOLVER_DIFFUSE, SOLVER_GAS, SOLVER_TELEGRAPH, SOLVER_DIJKSTRA, SOLVER_BELLMAN,
		SOLVER_IDS, SOLVER_LABEL, SOLVER_NOTE, SOLVER_STEP, SOLVER_LEAK,
		priceEngine, priceEngineState, solverReset, solverSet, solverBid, solverRelocate, solverInvalidate, solverClear, solverStep,
		solverStockField, SOLVER_STOCK
	};
}
