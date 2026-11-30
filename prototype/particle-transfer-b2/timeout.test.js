// Owns: regression tests for the goods-pool timeout loophole (log 11-30).
// Edit for: the consignment deadline, the sub-dust admission gate and blocked-advance behaviour.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPTS = ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'banks.js', 'goods.js', 'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js'];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), { filename: file });

// Coal waits twice as long as perishables before write-down (CONSIGN_WAIT_TICKS * 2).
const CONSIGN_DEADLINE = CONSIGN_WAIT_TICKS * 2 * 2;

function isolatedPool() {
	const m = new PriceEconomy();
	const pool = m.goodsPool;
	for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i]) m.setActor(i, 0);
	pool.reset();
	return { m, pool };
}

test('sub-dust cash rejection no longer loops the wait clock — stranded cargo is written down', () => {
	const { m, pool } = isolatedPool();
	const c = economyIndex(20, 14);
	m.setActor(c, ECONOMY_TOWN);
	m.priceCoal.fill(1);
	pool.cap[ITEM_COAL][c] = 1;
	m.coal[c] = 0.5;
	m.money.purse[c] = 0.001;
	pool.emit(ITEM_COAL, c, 0.15, 0);
	// Phase 1: the loophole was that each rejected admission reset waitTicks to 0, so the shipment
	// survived 5000 updates at waitTicks 0. Here the clock must advance while admission keeps failing.
	for (let t = 0; t < 200; t++) {
		pool.stepMove();
		pool.admitKind(ITEM_COAL);
	}
	assert.equal(pool.count, 1, 'cargo still in flight before the deadline');
	assert.equal(pool.amount[0], 0.15, 'cargo amount unchanged while stranded');
	assert.equal(pool.arrivals, 0, 'buyer could never pay for the sub-dust partial');
	assert.ok(pool.waitTicks[0] > 100, `wait clock must advance on rejected admission, got ${pool.waitTicks[0]}`);
	// Phase 2: once the consignment deadline passes, the slot frees instead of leaking forever.
	for (let t = 0; t < 800; t++) {
		pool.stepMove();
		pool.admitKind(ITEM_COAL);
	}
	assert.equal(pool.count, 0, 'stranded cargo written down and slot recovered');
	assert.ok(pool.spoiled[ITEM_COAL] > 1e-9, 'stranded coal value written off');
});

test('a blocked steering advance does not pin the wait clock — wedged cargo is written down', () => {
	const { m, pool } = isolatedPool();
	const c = economyIndex(20, 14);
	m.priceCoal.fill(0);
	m.priceCoal[economyIndex(21, 14)] = 1;
	pool.emit(ITEM_COAL, c, 0.15, 0);
	// Force the road branch to see a downhill gradient, then block every advance to simulate a wall/seam.
	m.steering.sampleField = function (field, alt, mix, i) {
		if (i === c) { this.grad.bestSlope = 1; this.grad.bestDir = 0; return 1; }
		this.grad.bestSlope = 0; this.grad.bestDir = -1; return 0;
	};
	m.steering.advance = () => false;
	for (let t = 0; t < 120; t++) pool.stepMove();
	assert.equal(pool.count, 1, 'wedge not yet at the deadline');
	assert.ok(pool.waitTicks[0] > 60, `wait clock must advance on blocked move, got ${pool.waitTicks[0]}`);
	for (let t = 0; t < 800; t++) pool.stepMove();
	assert.equal(pool.count, 0, 'wedged cargo written down and slot recovered');
	assert.ok(pool.spoiled[ITEM_COAL] > 1e-9, 'wedged coal value written off');
});

test('legitimate deliveries are not written down by the timeout', () => {
	const { m, pool } = isolatedPool();
	const c = economyIndex(20, 14);
	m.setActor(c, ECONOMY_TOWN);
	m.priceCoal.fill(1);
	pool.cap[ITEM_COAL][c] = 10;
	m.coal[c] = 0;
	m.money.purse[c] = 100;
	pool.emit(ITEM_COAL, c, 0.15, 0);
	for (let t = 0; t < 10; t++) {
		pool.stepMove();
		pool.admitKind(ITEM_COAL);
	}
	assert.equal(pool.count, 0, 'deliverable cargo accepted and removed');
	assert.equal(pool.arrivals, 1, 'cargo accepted, not written down');
	assert.equal(pool.spoiled[ITEM_COAL], 0, 'no value lost to premature write-down');
});
