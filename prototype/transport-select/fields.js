// Owns: amount/price planes, the bounded gradient push, vector advection and the flux read-out.
// Edit for: plane layout, transport share law and the per-tick move budget.
'use strict';

const PRICE_REF = 1e-4;   // gradient floor; never divides by zero
const PUSH_RATE = 2.4;    // share of a cell's stock released per second at full gradient
const PUSH_MIX = 0.2;     // hard cap on the share one cell sends in one tick
const CELL_CAP = 12;      // amount one cell holds before its pile blocks further inflow

// amount and price are (item, cell) planes: amount is stock physically in cells, price is the
// potential a solver builds. `next` is the single scratch buffer for a pass; `qx`/`qy` are the
// net flux a cell sends per second, for the flow overlay. Nothing here allocates inside a tick.
const fields = {
	size: 0,
	amount: null,
	price: null,
	next: null,
	qx: null,
	qy: null,
	moved: 0,
	effort: 0,
	lost: 0
};

function fieldReset(n = grid.n) {
	const len = n * ITEM_COUNT;
	fields.size = n;
	fields.amount = new Float64Array(len);
	fields.price = new Float64Array(len);
	fields.next = new Float64Array(n);
	fields.qx = new Float64Array(len);
	fields.qy = new Float64Array(len);
	fields.moved = 0;
	fields.effort = 0;
	fields.lost = 0;
	return fields;
}

const amountPlane = item => fields.amount.subarray(item * fields.size, (item + 1) * fields.size);
const pricePlane = item => fields.price.subarray(item * fields.size, (item + 1) * fields.size);

function planeSum(plane) {
	let sum = 0;
	for (let i = 0; i < plane.length; i++) sum += plane[i];
	return sum;
}

const cellRoom = (item, cell) => CELL_CAP - amountPlane(item)[cell];

// Stock on the map, summed per item: the cell placements' half of the conservation ledger.
function fieldHeld() {
	const held = new Float64Array(ITEM_COUNT);
	for (let item = 0; item < ITEM_COUNT; item++) held[item] = planeSum(amountPlane(item));
	return held;
}

const dirWeight = new Float64Array(4);
const dirSpeed = new Float64Array(4);

// Share law from `map-kernels.js`: weight g·c over the unweighted gradient sum, so slow ground
// keeps its absolute speed budget. Every send is donor-bounded and receiver-room bounded. The
// unified placement adds its own crossing loss; the transport map removes LOSS_RATE × mean endpoint
// multiplier per full edge. Both shares are booked to fields.lost.
function pushAmount(item, potential, rate, dt, loss, downhill, mapLoss = false) {
	const plane = amountPlane(item);
	const next = fields.next;
	const cond = grid.cond;
	const neighbor = grid.neighbor;
	const flowOffset = item * fields.size;
	next.set(plane);
	let moved = 0, effort = 0, lost = 0;
	for (let i = 0; i < grid.n; i++) {
		const held = plane[i];
		if (held <= PRICE_REF) continue;
		const base = potential[i];
		const at = i * 4;
		let sum = 0;
		for (let k = 0; k < 4; k++) {
			const c = cond[at + k];
			const raw = c > 0 ? potential[neighbor[at + k]] - base : 0;
			const g = downhill ? -raw : raw;
			dirWeight[k] = g > 0 ? g * c : 0;
			dirSpeed[k] = c;
			if (g > 0) sum += g;
		}
		const wsum = dirWeight[0] + dirWeight[1] + dirWeight[2] + dirWeight[3];
		if (wsum <= 0) continue;
		const frac = Math.min(PUSH_MIX, rate * dt * wsum / (sum + PRICE_REF));
		const budget = held * frac;
		for (let k = 0; k < 4; k++) {
			if (dirWeight[k] <= 0) continue;
			const to = neighbor[at + k];
			const want = Math.min(budget * (dirWeight[k] / wsum), next[i], CELL_CAP - next[to]);
			if (want <= 0) continue;
			const mapKeep = mapLoss ? 1 - LOSS_RATE * lossEdge(i, to) : 1;
			const share = 1 - (1 - loss) * mapKeep;
			const arrives = want * (1 - share);
			next[i] -= want;
			next[to] += arrives;
			moved += want;
			lost += want - arrives;
			fields.qx[flowOffset + i] += (k === 0 ? -want : k === 1 ? want : 0) / dt;
			fields.qy[flowOffset + i] += (k === 2 ? -want : k === 3 ? want : 0) / dt;
			if (dirSpeed[k] > 0) effort += want / dirSpeed[k];
		}
	}
	plane.set(next);
	fields.moved = moved;
	fields.effort = effort;
	fields.lost = lost;
	return moved;
}

// Every physical item layout follows the selected solver's price gradient; unified uses its own
// stock/price plane because it has no separate field.
function pushAll(potentialOf, rate, dt, loss, waste, downhill, active = null) {
	fields.qx.fill(0);
	fields.qy.fill(0);
	let moved = 0, effort = 0;
	for (let item = 0; item < ITEM_COUNT; item++) {
		if (active && !active[item]) {
			fields.moved = fields.effort = fields.lost = 0;
			continue;
		}
		moved += pushAmount(item, potentialOf(item), rate, dt, loss, downhill, true);
		effort += fields.effort;
		if (waste) waste[item] += fields.lost;
	}
	fields.moved = moved;
	fields.effort = effort;
	return moved;
}

// Vector advection, the move the wave engines own: each cell sends along the strongest component
// of its velocity field, donor-bounded like the gradient push. This is how a parcel would ride a
// wave's `v` instead of climbing `∇u`, which is the draft's argument for the telegraph operator.
function advectAmount(item, vx, vy, rate, dt, loss) {
	const plane = amountPlane(item);
	const next = fields.next;
	const cond = grid.cond;
	const neighbor = grid.neighbor;
	const flowOffset = item * fields.size;
	next.set(plane);
	let moved = 0, effort = 0, lost = 0;
	for (let i = 0; i < grid.n; i++) {
		const held = plane[i];
		if (held <= PRICE_REF) continue;
		const ax = vx[i], ay = vy[i];
		const speed = Math.hypot(ax, ay);
		if (speed <= PRICE_REF) continue;
		const k = Math.abs(ax) >= Math.abs(ay) ? (ax > 0 ? 1 : 0) : (ay > 0 ? 3 : 2);
		const c = cond[i * 4 + k];
		if (c <= 0) continue;
		const share = Math.min(PUSH_MIX, rate * dt * speed / (speed + 1));
		const want = Math.min(held * share, CELL_CAP - next[neighbor[i * 4 + k]]);
		if (want <= 0) continue;
		const arrives = loss > 0 ? want * (1 - loss) : want;
		next[i] -= want;
		next[neighbor[i * 4 + k]] += arrives;
		moved += want;
		lost += want - arrives;
		fields.qx[flowOffset + i] += (k === 0 ? -want : k === 1 ? want : 0) / dt;
		fields.qy[flowOffset + i] += (k === 2 ? -want : k === 3 ? want : 0) / dt;
		effort += want / c;
	}
	plane.set(next);
	fields.moved = moved;
	fields.effort = effort;
	fields.lost = lost;
	return moved;
}

// One Jacobi pass plus decay: next = (cur + mix · Σ c·(nbr − cur)) · keep. The price solver's
// second-order spread uses lossPower=2 so attenuation per distance scales with the map multiplier.
function diffusePlane(plane, mix, keep, lossPower = 0) {
	const next = fields.next;
	const cond = grid.cond;
	const neighbor = grid.neighbor;
	const loss = lossPower > 0 ? grid.loss : null;
	const rate = Math.log(keep);
	for (let i = 0; i < grid.n; i++) {
		const at = i * 4;
		const delta = cond[at] * (plane[neighbor[at]] - plane[i])
			+ cond[at + 1] * (plane[neighbor[at + 1]] - plane[i])
			+ cond[at + 2] * (plane[neighbor[at + 2]] - plane[i])
			+ cond[at + 3] * (plane[neighbor[at + 3]] - plane[i]);
		const scale = loss ? Math.pow(loss[i], lossPower) : 1;
		next[i] = (plane[i] + mix * delta) * (loss ? Math.exp(rate * scale) : keep);
	}
	plane.set(next);
}

if (typeof module !== 'undefined') {
	module.exports = {
		PRICE_REF, PUSH_RATE, PUSH_MIX, CELL_CAP,
		fields, fieldReset, amountPlane, pricePlane, planeSum, cellRoom, fieldHeld,
		pushAmount, pushAll, advectAmount, diffusePlane
	};
}
