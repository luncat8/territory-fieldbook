// Owns: worker-money measures, live-population ranking and stable-id watched-worker adoption regressions.
// Edit for: wealth snapshot contract, owner account attribution and tracker capacity semantics.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { WorkerWealth, WorkerWealthPanel } = require('./wealth.js');
const { WorkerTracker, TRACK_CAP } = require('./track.js');

function wealthFixture() {
	const workers = {
		count: 3, id: [30, 10, 20], gold: [0, 4, 2], notes: [0, 1, 3], watchedId: -1,
		indexOfId(id) { return this.id.slice(0, this.count).indexOf(id); },
		watch(id) { this.watchedId = id; }
	};
	const owners = {
		count: 5, workerId: [0, 30, 30, 20, 999],
		cash: [0, 7, 2, 10, 1000], notes: [0, 1, 0, 2, 1000], facilities: [0, 3, 1, 0, 5]
	};
	const model = { workers, owners, ticks: 0 };
	model.tracker = new WorkerTracker(model);
	return model;
}

test('wallet mean includes zero-money living workers, notes at par and deterministic ties', () => {
	const model = wealthFixture();
	const before = JSON.stringify([model.workers, model.owners, model.tracker.list, model.workers.watchedId]);
	const data = new WorkerWealth(model).refresh();
	assert.equal(data.total, 10);
	assert.equal(data.mean, 10 / 3);
	assert.deepEqual(data.rows.map(r => r.id), [30, 10, 20]);
	assert.deepEqual(data.top.map(r => r.id), [10, 20, 30]);
	assert.equal(data.rows[0].firms, 4);
	assert.equal(JSON.stringify([model.workers, model.owners, model.tracker.list, model.workers.watchedId]), before, 'snapshot must not mutate model or adopt workers');
});

test('business money sums each owned account once, not per firm, and excludes deceased owners', () => {
	const data = new WorkerWealth(wealthFixture()).refresh('business');
	assert.equal(data.total, 32);
	assert.equal(data.mean, 32 / 3);
	assert.deepEqual(data.top.map(r => [r.id, r.money, r.firms]), [[20, 17, 0], [30, 10, 4], [10, 5, 0]]);
	assert.equal(data.top[1].businessGold, 9);
	assert.equal(data.top[1].businessNotes, 1);
	assert.match(data.text(), /not net worth/);
	assert.match(data.text(), /Mean \(all living workers\): 10\.667/);
	assert.match(data.text(), /#30 · firm owner \(4\)/);
	assert.doesNotMatch(data.text(), /#999/);
});

test('closing the last firm removes owner marking without deleting retained business cash', () => {
	const model = wealthFixture();
	model.owners.facilities.fill(0);
	const data = new WorkerWealth(model).refresh('business');
	assert.equal(data.rows.find(r => r.id === 30).money, 10);
	assert.ok(data.rows.every(r => r.firms === 0));
});

test('empty and all-zero distributions have finite SVG coordinates and no fabricated mean', () => {
	const model = wealthFixture();
	model.workers.gold.fill(0);
	model.workers.notes.fill(0);
	const data = new WorkerWealth(model).refresh();
	const panel = { data };
	assert.equal(data.mean, 0);
	assert.deepEqual(data.top.map(r => r.id), [10, 20, 30]);
	let svg = WorkerWealthPanel.prototype.plotSvg.call(panel, 30);
	assert.doesNotMatch(svg, /NaN|Infinity/);
	assert.equal((svg.match(/data-wealth-id=/g) || []).length, 3);
	assert.match(svg, /wealth-watched/);
	assert.match(svg, /is-owner/);
	model.workers.count = 0;
	data.refresh();
	assert.equal(data.mean, null);
	assert.deepEqual(data.top, []);
	svg = WorkerWealthPanel.prototype.plotSvg.call(panel, -1);
	assert.match(svg, /No living workers/);
	assert.doesNotMatch(svg, /wealth-mean|data-wealth-id|NaN|Infinity/);
	assert.match(data.text(), /Mean \(all living workers\): —/);
});

test('single worker and tiny money values produce finite point and mean coordinates', () => {
	const model = wealthFixture();
	model.workers.count = 1;
	model.workers.gold[0] = 1e-20;
	const data = new WorkerWealth(model).refresh();
	const svg = WorkerWealthPanel.prototype.plotSvg.call({ data }, 30);
	assert.doesNotMatch(svg, /NaN|Infinity/);
	assert.match(svg, /cx="357"|M357/);
	assert.equal(data.mean, 1e-20);
});

test('top ten is bounded with ascending stable ids for ties, including ties at the cutoff', () => {
	const model = wealthFixture();
	model.workers.count = 15;
	model.workers.id = Array.from({ length: 15 }, (_, i) => 15 - i);
	model.workers.gold = Array(15).fill(1);
	model.workers.notes = Array(15).fill(0);
	const data = new WorkerWealth(model).refresh();
	assert.equal(data.rows.length, 15);
	assert.deepEqual(data.top.map(r => r.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('Watch resolves stable id after compaction and adopts the current gold opening balance', () => {
	const model = wealthFixture();
	const data = new WorkerWealth(model).refresh();
	model.workers.id = [20, 10];
	model.workers.gold = [9, 4];
	model.workers.count = 2;
	assert.match(data.watch(20), /Watching worker #20/);
	assert.equal(model.workers.watchedId, 20);
	assert.equal(model.tracker.byId.get(20).funded, 9);
	assert.equal(model.tracker.list.length, 1);
	assert.match(data.watch(20), /Watching/);
	assert.equal(model.tracker.list.length, 1, 'reselect must not duplicate ledger');
	assert.match(data.watch(30), /no longer alive/);
	assert.equal(model.workers.watchedId, 20, 'stale selection leaves current watch intact');
});

test('full tracker rejects new adoption but keeps existing watched stories selectable', () => {
	const model = wealthFixture();
	const data = new WorkerWealth(model);
	data.watch(10);
	while (model.tracker.list.length < TRACK_CAP) model.tracker.list.push({ id: 100 + model.tracker.list.length });
	assert.match(data.watch(20), /full \(12 stories\)/);
	assert.equal(model.workers.watchedId, 10);
	model.workers.watchedId = -1;
	assert.match(data.watch(10), /Watching worker #10/);
	assert.equal(model.workers.watchedId, 10);
	assert.equal(model.tracker.list.length, TRACK_CAP);
});
