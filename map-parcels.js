// owns: particle item transport — parcel pool, depot launches, gradient climbing, doorstep handover, coalescing and paid admission
// edit for: parcel size, launch flush, haul effort, food spoilage, pile merging and pool size per cell
'use strict';

const MAPE_PARCEL_UNIT = [0.25, 0.25, 0.25, 0.25, 0.5];
// Pool scales with map area at the lab density (2048 parcels on 48×28).
const MAPE_PARCEL_PER_CELL = 1.5;
const MAPE_PARCEL_FLUSH_SEC = 2;
const MAPE_PARCEL_DUST = 0.006;
// Lab food rots at 0.012/s, but game food hauls at a quarter speed; this keeps similar loss per trip.
const MAPE_PARCEL_SPOIL_FOOD = 0.004;
const MAPE_PARCEL_TURN_SEC = 0.18;
const MAPE_PARCEL_STEP_MAX = 0.45;
const MAPE_PARCEL_EPS = 1e-12;
const MAPE_PARCEL_DX = [-1, 1, 0, 0];
const MAPE_PARCEL_DY = [0, 0, -1, 1];

const mapeParcels = {
	cap: 0, count: 0,
	res: null, x: null, y: null, hx: null, hy: null, amount: null, haul: null, payee: null, origin: null, wait: null,
	idle: null, buyers: null, head: null, next: null, grad: new Float64Array(5),
	launched: 0, admitted: 0, spoiled: 0
};

function mapeParcelPrepare() {
	const n = world.n;
	if (mapeParcels.buyers && mapeParcels.buyers.length === n) return;
	const cap = Math.round(n * MAPE_PARCEL_PER_CELL);
	const P = mapeParcels;
	P.cap = cap;
	P.res = new Uint8Array(cap);
	P.x = new Float64Array(cap);
	P.y = new Float64Array(cap);
	P.hx = new Float32Array(cap);
	P.hy = new Float32Array(cap);
	P.amount = new Float64Array(cap);
	P.haul = new Float64Array(cap);
	P.payee = new Int32Array(cap);
	P.origin = new Int32Array(cap);
	P.wait = new Float32Array(cap);
	P.next = new Int32Array(cap);
	P.idle = new Float32Array(MAPE_RES.CO2 * n);
	P.buyers = new Uint8Array(n);
	P.head = new Int32Array(n);
}

function mapeParcelReset() {
	mapeParcelPrepare();
	mapeParcels.count = 0;
	mapeParcels.idle.fill(0);
	mapeParcels.launched = mapeParcels.admitted = mapeParcels.spoiled = 0;
}

function mapeParcelCell(p) {
	return Math.floor(mapeParcels.y[p]) * world.size + Math.floor(mapeParcels.x[p]);
}

function mapeParcelTotal() {
	let sum = 0;
	for (let p = 0; p < mapeParcels.count; p++) sum += mapeParcels.amount[p];
	return sum;
}

// A priced buyer that cannot pay for one minimum parcel calls no cargo across the map.
function mapeParcelSyncBuyers() {
	const buyers = mapeParcels.buyers;
	const size = world.size;
	buyers.fill(0);
	for (let i = 0; i < world.n; i++) {
		if (mape.pop[i] <= 0 || mapeIsIndustry(i)) continue;
		for (let r = 0; r < MAPE_RES.CO2; r++) if (mapeIntakeRate(r, i) > 0) buyers[i] |= 1 << r;
	}
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE) continue;
		const i = mape.factoryY[f] * size + mape.factoryX[f];
		for (let r = 0; r < MAPE_RES.CO2; r++) if (mapeIntakeRate(r, i) > 0) buyers[i] |= 1 << r;
	}
}

// Writes gx, gy, rise along the steepest edge, its direction and conductance for field slice `off` at cell i.
function mapeParcelSample(field, off, i) {
	const size = world.size, end = size - 1, x = i % size, y = (i / size) | 0;
	const condR = transport.condR, condD = transport.condD, g = mapeParcels.grad;
	const here = field[off + i];
	let gx = 0, gy = 0, best = 0, bestDir = -1, bestC = 0, bestRise = 0;
	for (let d = 0; d < 4; d++) {
		let j = -1, c = 0;
		if (d === 0 && x > 0) { j = i - 1; c = condR[j]; }
		else if (d === 1 && x < end) { j = i + 1; c = condR[i]; }
		else if (d === 2 && y > 0) { j = i - size; c = condD[j]; }
		else if (d === 3 && y < end) { j = i + size; c = condD[i]; }
		if (c <= 0) continue;
		const rise = field[off + j] - here;
		if (rise <= 0) continue;
		const slope = c * rise;
		gx += MAPE_PARCEL_DX[d] * slope;
		gy += MAPE_PARCEL_DY[d] * slope;
		if (slope > best) { best = slope; bestDir = d; bestC = c; bestRise = rise; }
	}
	g[0] = gx; g[1] = gy; g[2] = bestRise; g[3] = bestDir; g[4] = bestC;
	return best;
}

function mapeParcelPayee(i) {
	const a = mapeGold.actors[i];
	return a === 1 || a === 2 ? mapeKernelSiteOwner(i, a) : 0;
}

function mapeParcelEmit(r, i, amount) {
	const P = mapeParcels, p = P.count++;
	const size = world.size;
	P.res[p] = r;
	P.x[p] = (i % size) + 0.5;
	P.y[p] = ((i / size) | 0) + 0.5;
	P.hx[p] = P.hy[p] = 0;
	P.amount[p] = amount;
	P.haul[p] = 0;
	P.payee[p] = mapeParcelPayee(i);
	P.origin[p] = i;
	P.wait[p] = 0;
	P.launched += amount;
}

// Depot stock is any stock at a cell that does not buy that item; it ships a fraction of itself
// per tick (the diffusion haul budget) in parcels of at least one unit, a remainder after the flush.
function mapeParcelLaunch(dt) {
	const P = mapeParcels, n = world.n, goods = mape.goods, demand = mape.demand, buyers = P.buyers, idle = P.idle;
	for (let r = 0; r < MAPE_RES.CO2; r++) {
		const off = r * n, unit = MAPE_PARCEL_UNIT[r];
		const frac = Math.min(MAPE_STEP_FRAC_MAX, MAPE_FLOW_SPEED * mapeFoodFlowMultiplier(r) * tune.haul * dt);
		for (let i = 0; i < n; i++) {
			const stock = goods[off + i];
			if (stock <= MAPE_PARCEL_EPS || (buyers[i] >> r) & 1) continue;
			idle[off + i] += dt;
			if (P.count >= P.cap || mapeParcelSample(demand, off, i) <= 0) continue;
			let batch = stock;
			if (stock >= unit) batch = Math.min(stock, Math.max(unit, stock * frac));
			else if (idle[off + i] < MAPE_PARCEL_FLUSH_SEC) continue;
			goods[off + i] = batch >= stock ? 0 : stock - batch;
			idle[off + i] = 0;
			mapeParcelEmit(r, i, batch);
		}
	}
}

// A buyer admits what its room holds and settles on the spot; the rest waits on its cell.
function mapeParcelAdmit(p, cell) {
	const P = mapeParcels, r = P.res[p], slot = r * world.n + cell, amount = P.amount[p];
	let take = Math.min(amount, mapeIntakeRoom(r, cell));
	if (take <= 0 || (take < amount && take < MAPE_PARCEL_DUST)) return;
	// A mine buys the timber it admits; every other arrival is a depot hand-over.
	if (r === MAPE_RES.LOGS && mapeGold.actors[cell] === 1) mapeSalesReceiveWood(cell, take);
	else mapeSalesSettle(cell, r, take, P.haul[p] * take / amount, P.payee[p], P.origin[p]);
	const left = amount - take;
	if (left <= MAPE_PARCEL_EPS) take = amount;
	mape.goods[slot] += take;
	P.admitted += take;
	P.amount[p] = amount - take;
	P.haul[p] = take >= amount ? 0 : P.haul[p] * (amount - take) / amount;
}

// One bounded step up the demand gradient (< 0.45 cell): never diagonal through a corner and
// never onto water. Haul effort and its wage cost accrue per distance over edge conductance.
function mapeParcelClimb(p, cell, dt, blend) {
	const P = mapeParcels, g = P.grad, size = world.size;
	const dir = g[3], c = g[4], rise = g[2];
	const len = Math.hypot(g[0], g[1]);
	const tx = len > 0 ? g[0] / len : MAPE_PARCEL_DX[dir], ty = len > 0 ? g[1] / len : MAPE_PARCEL_DY[dir];
	let hx = P.hx[p], hy = P.hy[p];
	if ((hx === 0 && hy === 0) || hx * tx + hy * ty <= 0) {
		hx = MAPE_PARCEL_DX[dir];
		hy = MAPE_PARCEL_DY[dir];
	} else {
		hx += blend * (tx - hx);
		hy += blend * (ty - hy);
	}
	const hl = Math.hypot(hx, hy) || 1;
	hx /= hl; hy /= hl;
	const r = P.res[p];
	const speed = MAPE_FLOW_SPEED * mapeFoodFlowMultiplier(r) * tune.haul;
	const ds = Math.min(MAPE_PARCEL_STEP_MAX, speed * c * rise / (rise + MAPE_GRAD_REF) * dt);
	const edge = size - 1e-6;
	let nx = Math.min(edge, Math.max(0, P.x[p] + hx * ds));
	let ny = Math.min(edge, Math.max(0, P.y[p] + hy * ds));
	const fx = Math.floor(nx), fy = Math.floor(ny), cx = cell % size, cy = (cell / size) | 0;
	if ((fx !== cx && fy !== cy) || transport.speed[fy * size + fx] <= 0) {
		nx = Math.min(edge, Math.max(0, P.x[p] + MAPE_PARCEL_DX[dir] * ds));
		ny = Math.min(edge, Math.max(0, P.y[p] + MAPE_PARCEL_DY[dir] * ds));
	}
	P.x[p] = nx; P.y[p] = ny; P.hx[p] = hx; P.hy[p] = hy; P.wait[p] = 0;
	const effort = P.amount[p] * ds / c * MAPE_WORKFORCE_PER_UNIT;
	mape.transportWork += effort;
	P.haul[p] += effort * mapeMoney.price[MAPE_PRICE_LABOUR * world.n + cell];
}

function mapeParcelRest(p, dt) {
	mapeParcels.hx[p] = mapeParcels.hy[p] = 0;
	mapeParcels.wait[p] += dt;
}

function mapeParcelRemove(p) {
	const P = mapeParcels, last = --P.count;
	if (p === last) return;
	P.res[p] = P.res[last]; P.x[p] = P.x[last]; P.y[p] = P.y[last];
	P.hx[p] = P.hx[last]; P.hy[p] = P.hy[last];
	P.amount[p] = P.amount[last]; P.haul[p] = P.haul[last];
	P.payee[p] = P.payee[last]; P.origin[p] = P.origin[last]; P.wait[p] = P.wait[last];
}

function mapeParcelSpoil(p, foodKeep) {
	const P = mapeParcels;
	if (P.res[p] !== MAPE_RES.FOOD) return;
	const lost = P.amount[p] * (1 - foodKeep);
	P.amount[p] -= lost;
	P.spoiled += lost;
	mape.massOut += lost;
}

// Demand peaks sit beside a buyer, whose own stock digs its cell down; a load beside a buyer that
// has room hands over across the last edge and pays that edge's haul.
function mapeParcelDoorstep(p, cell, r) {
	const P = mapeParcels, buyers = P.buyers, size = world.size, end = size - 1;
	const x = cell % size, y = (cell / size) | 0;
	const condR = transport.condR, condD = transport.condD;
	let best = -1, bestC = 0, bestD = -Infinity;
	for (let d = 0; d < 4; d++) {
		let j = -1, c = 0;
		if (d === 0 && x > 0) { j = cell - 1; c = condR[j]; }
		else if (d === 1 && x < end) { j = cell + 1; c = condR[cell]; }
		else if (d === 2 && y > 0) { j = cell - size; c = condD[j]; }
		else if (d === 3 && y < end) { j = cell + size; c = condD[cell]; }
		if (c <= 0 || !((buyers[j] >> r) & 1) || mapeIntakeRoom(r, j) <= MAPE_PARCEL_DUST) continue;
		const dj = mape.demand[r * world.n + j];
		if (dj > bestD) { bestD = dj; best = j; bestC = c; }
	}
	if (best < 0) return;
	const effort = P.amount[p] / bestC * MAPE_WORKFORCE_PER_UNIT;
	mape.transportWork += effort;
	P.haul[p] += effort * mapeMoney.price[MAPE_PRICE_LABOUR * world.n + cell];
	mapeParcelAdmit(p, best);
}

function mapeParcelMove(dt) {
	const P = mapeParcels, n = world.n, demand = mape.demand, buyers = P.buyers;
	const blend = dt / (MAPE_PARCEL_TURN_SEC + dt), foodKeep = Math.exp(-MAPE_PARCEL_SPOIL_FOOD * dt);
	let p = 0;
	while (p < P.count) {
		mapeParcelSpoil(p, foodKeep);
		const cell = mapeParcelCell(p), r = P.res[p];
		if ((buyers[cell] >> r) & 1) mapeParcelAdmit(p, cell);
		else mapeParcelDoorstep(p, cell, r);
		if (P.amount[p] <= MAPE_PARCEL_EPS) {
			mape.massOut += P.amount[p];
			P.spoiled += P.amount[p];
			mapeParcelRemove(p);
			continue;
		}
		if (mapeParcelSample(demand, r * n, cell) > 0) mapeParcelClimb(p, cell, dt, blend);
		else mapeParcelRest(p, dt);
		p++;
	}
}

// Parcels of one item, payee and origin on one cell coalesce into one slot.
function mapeParcelMerge() {
	const P = mapeParcels, head = P.head, next = P.next;
	head.fill(-1);
	for (let p = 0; p < P.count; p++) {
		const cell = mapeParcelCell(p);
		let a = head[cell];
		while (a >= 0 && (P.res[a] !== P.res[p] || P.payee[a] !== P.payee[p] || P.origin[a] !== P.origin[p])) a = next[a];
		if (a < 0) {
			next[p] = head[cell];
			head[cell] = p;
			continue;
		}
		const total = P.amount[a] + P.amount[p], wa = P.amount[a] / total, wp = 1 - wa;
		P.x[a] = P.x[a] * wa + P.x[p] * wp;
		P.y[a] = P.y[a] * wa + P.y[p] * wp;
		P.hx[a] = P.hx[a] * wa + P.hx[p] * wp;
		P.hy[a] = P.hy[a] * wa + P.hy[p] * wp;
		P.amount[a] = total;
		P.haul[a] += P.haul[p];
		if (P.wait[p] > P.wait[a]) P.wait[a] = P.wait[p];
		P.amount[p] = 0;
	}
	let p = 0;
	while (p < P.count) {
		if (P.amount[p] <= 0) mapeParcelRemove(p);
		else p++;
	}
}

function mapeParcelStep(dt) {
	mapeParcelSyncBuyers();
	mapeParcelMove(dt);
	mapeParcelMerge();
	mapeParcelLaunch(dt);
}

// Unsold output still belongs to its source: parcels of r launched within the square around x, y.
function mapeParcelHeldFrom(r, x, y, radius) {
	const P = mapeParcels, size = world.size;
	let sum = 0;
	for (let p = 0; p < P.count; p++) {
		if (P.res[p] !== r) continue;
		const o = P.origin[p];
		if (Math.abs(o % size - x) <= radius && Math.abs(((o / size) | 0) - y) <= radius) sum += P.amount[p];
	}
	return sum;
}

// Parcels push down signed demand like cell stock does, moving or resting: a crawling load
// digs its own pit and so leaves a flat plateau, as diffused stock would.
function mapeParcelAntidemand(stockStep) {
	const P = mapeParcels, n = world.n, demand = mape.demand;
	for (let p = 0; p < P.count; p++) {
		demand[P.res[p] * n + mapeParcelCell(p)] -= P.amount[p] * stockStep;
	}
}

// Leaving particle mode: every parcel joins the stock of the cell it is on. Transit itself is
// recomposed from the in-flight totals after the shared tick — parcels and worker bags share it.
function mapeParcelDrop() {
	const P = mapeParcels, n = world.n;
	for (let p = 0; p < P.count; p++) mape.goods[P.res[p] * n + mapeParcelCell(p)] += P.amount[p];
	P.count = 0;
	P.idle.fill(0);
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeParcels, mapeParcelPrepare, mapeParcelReset, mapeParcelStep, mapeParcelDrop, mapeParcelTotal,
		mapeParcelAntidemand, mapeParcelHeldFrom, mapeParcelCell, MAPE_PARCEL_UNIT, MAPE_PARCEL_DUST, MAPE_PARCEL_PER_CELL
	};
}
