// Owns: headless goods-pool saturation census; instrumentation never loads in the browser.
// Edit for: shipment lifetime, slot pressure, cap-loss attribution and controlled capacity comparisons.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repro = process.argv[2] === '--repro';
const ticks = repro ? 0 : Number(process.argv[2] || 100000);
const capacity = Number(process.argv[3] || 2048);
if (!Number.isSafeInteger(ticks) || ticks < 0 || !Number.isSafeInteger(capacity) || capacity < 1) {
	throw new Error('Usage: node experiments/particle_pool.js [ticks>=0] [capacity>=1]');
}
const dir = path.join(__dirname, '..', 'prototype', 'particle-transfer-b2');
for (const file of ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'currencies.js', 'banks.js',
	'goods.js', 'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js']) {
	let source = fs.readFileSync(path.join(dir, file), 'utf8');
	// Capacity is an experiment-only override, not a proposed tuning change.
	if (file === 'goods.js') source = source.replace('const MAX_GOODS_PARTICLES = 2048;', `const MAX_GOODS_PARTICLES = ${capacity};`);
	vm.runInThisContext(source, { filename: file });
}
const m = new PriceEconomy(), pool = m.goodsPool;
const born = new Int32Array(capacity), moved = new Int32Array(capacity);
const emitted = new Uint32Array(6), fullRejected = new Uint32Array(6), fullLost = new Float64Array(6);
const emit = pool.emit, removeAt = pool.removeAt, moveParticle = pool.moveParticle;
pool.emit = function(kind, cell, amount, cost, origin) {
	const index = this.count, full = index >= capacity;
	const ok = emit.call(this, kind, cell, amount, cost, origin);
	if (ok) {
		born[index] = moved[index] = m.ticks;
		emitted[kind]++;
	} else if (full) {
		fullRejected[kind]++;
		fullLost[kind] += amount;
	}
	return ok;
};
pool.removeAt = function(index) {
	born[index] = born[this.count - 1];
	moved[index] = moved[this.count - 1];
	removeAt.call(this, index);
};
pool.moveParticle = function(index) {
	const x = this.x[index], y = this.y[index];
	moveParticle.call(this, index);
	if (this.x[index] !== x || this.y[index] !== y) moved[index] = m.ticks;
};
let firstFull = -1, fullTicks = 0;
function snapshot() {
	console.log(JSON.stringify({ tick: m.ticks, capacity, pool: pool.count, firstFull, fullTicks,
		workers: m.workers.count, births: m.workers.births, deaths: m.workerLife.deaths,
		bankEquity: m.bank.equity(), defaults: m.bank.defaults,
		goldError: m.money.total() - m.money.initial - m.money.mined,
		coalMade: m.producedCoal, goodsEaten: m.consumedGoods, foodMade: m.producedFood, foodEaten: m.consumedFood }));
	for (const k of GOODS_ITEMS) {
		let count = 0, amount = 0, stopped = 0, dust = 0, old = 0, longStopped = 0, maxAge = 0, maxStop = 0;
		let atBuyer = 0, waitZero = 0, oldestWait = 0, tiny = 0;
		for (let p = 0; p < pool.count; p++) {
			if (pool.kind[p] !== k) continue;
			const age = m.ticks - born[p], stop = m.ticks - moved[p];
			const cell = economyIndex(Math.floor(pool.x[p]), Math.floor(pool.y[p]));
			count++;
			amount += pool.amount[p];
			stopped += pool.hx[p] === 0 && pool.hy[p] === 0 ? 1 : 0;
			dust += pool.amount[p] < SPAWN_DUST ? 1 : 0;
			tiny += pool.amount[p] < 0.001 ? 1 : 0;
			old += age > 3600 ? 1 : 0;
			longStopped += stop > 720 ? 1 : 0;
			atBuyer += pool.isBuyer(k, cell) ? 1 : 0;
			waitZero += pool.waitTicks[p] === 0 ? 1 : 0;
			maxAge = Math.max(maxAge, age);
			maxStop = Math.max(maxStop, stop);
			oldestWait = Math.max(oldestWait, pool.waitTicks[p]);
		}
		console.log(JSON.stringify({ tick: m.ticks, kind: ['coal', 'goods', '', '', 'food', 'wood'][k],
			count, amount, stopped, atBuyer, dust, tiny, ageOver60s: old, noMoveOver12s: longStopped,
			maxAgeTicks: maxAge, maxNoMoveTicks: maxStop, maxWaitTicks: oldestWait, waitZero,
			emitted: emitted[k], fullRejected: fullRejected[k], fullLost: fullLost[k],
			spoiled: pool.spoiled[k], depot: pool.spawnBufferTotal(k) }));
	}
}
function checkAdmissionTimeoutFix() {
	const assert = require('node:assert/strict');
	const c = economyIndex(20, 14);
	for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i]) m.setActor(i, 0);
	pool.reset();
	m.setActor(c, ECONOMY_TOWN);
	m.priceCoal.fill(1);
	pool.cap[ITEM_COAL][c] = 1;
	m.coal[c] = 0.5;
	m.money.purse[c] = 0.001;
	pool.emit(ITEM_COAL, c, 0.15, 0);
	let peak = 0;
	for (let t = 0; t < 300; t++) {
		pool.stepMove();
		pool.admitKind(ITEM_COAL);
		if (pool.waitTicks[0] > peak) peak = pool.waitTicks[0];
	}
	assert.equal(pool.count, 1, 'stranded shipment still in flight before the deadline');
	assert.ok(peak > 0, `wait clock must advance on rejected admission, peak ${peak}`);
	assert.equal(pool.arrivals, 0);
	for (let t = 0; t < 800; t++) {
		pool.stepMove();
		pool.admitKind(ITEM_COAL);
	}
	assert.equal(pool.count, 0, 'stranded shipment written down past the deadline');
	assert.ok(pool.spoiled[ITEM_COAL] > 1e-9, 'stranded value written off');
	console.log(JSON.stringify({ repro: 'sub_dust_cash_admission', status: 'loophole_closed',
		peakWaitTicks: peak, spoiled: pool.spoiled[ITEM_COAL] }));
}

if (repro) checkAdmissionTimeoutFix();
else {
	snapshot();
	for (let t = 0; t < ticks; t++) {
		m.step();
		if (pool.count === capacity) {
			if (firstFull < 0) firstFull = m.ticks;
			fullTicks++;
		}
		if (m.ticks % 20000 === 0 || t === ticks - 1) snapshot();
	}
}
