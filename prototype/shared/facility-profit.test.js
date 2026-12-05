// Owns: per-site lifetime profit books and the FacilityProfit snapshot regressions for both B2 labs.
// Edit for: book lifecycle (reset, place, erase), shared-owner separation, bank row and snapshot read-only contract.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const LABS = ['cell-diffusion-B2', 'particle-transfer-b2'];

function engine(lab) {
	const context = vm.createContext({ console });
	const root = path.join(__dirname, '..', lab);
	const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
	for (const [, file] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
		if (file === 'app.js') continue;
		vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
	}
	const run = code => vm.runInContext(code, context);
	const model = run('globalThis.model = new PriceEconomy(); model.reset(); model');
	const profit = run('new FacilityProfit(model, { names: ACTOR_NAMES, tags: ACTOR_TAGS }, { active: () => -1, select() {} })');
	return { model, profit, run };
}

test('lifetime books equal the summed per-site earned flow, independent of pooled owner cash', () => {
	for (const lab of LABS) {
		const { model, run } = engine(lab);
		const size = run('ECONOMY_SIZE'), dt = run('ECONOMY_DT');
		const expected = new Float64Array(size);
		for (let n = 0; n < 900; n++) {
			model.step();
			for (let i = 0; i < size; i++) if (model.actors[i]) expected[i] += model.earned[i] * dt;
		}
		let moved = 0;
		for (let i = 0; i < size; i++) {
			if (!model.actors[i] || model.facilityOpened[i] > 0) continue;
			assert.ok(Math.abs(model.facilityProfit[i] - expected[i]) <= 1e-9 * Math.max(1, Math.abs(expected[i])), `${lab} cell ${i}`);
			if (Math.abs(expected[i]) > 1e-6) moved++;
		}
		assert.ok(moved >= 3, `${lab}: several sites booked profit or loss (${moved})`);
	}
});

test('placing, erasing and resetting open fresh books', () => {
	for (const lab of LABS) {
		const { model } = engine(lab);
		for (let n = 0; n < 600; n++) model.step();
		let site = 0;
		for (let i = 0; i < model.actors.length; i++) if (Math.abs(model.facilityProfit[i]) > Math.abs(model.facilityProfit[site])) site = i;
		const kind = model.actors[site];
		assert.ok(kind && Math.abs(model.facilityProfit[site]) > 0, `${lab}: a site booked profit`);
		assert.ok(model.setActor(site, 0));
		assert.equal(model.facilityProfit[site], 0);
		assert.ok(model.setActor(site, kind));
		assert.equal(model.facilityProfit[site], 0);
		assert.equal(model.facilityOpened[site], model.ticks);
		model.reset();
		assert.ok(model.facilityProfit.every(v => v === 0) && model.facilityOpened.every(v => v === 0));
	}
});

test('snapshot lists commercial sites with map labels, shared owners per site and a bank equity row, read-only', () => {
	for (const lab of LABS) {
		const { model, profit, run } = engine(lab);
		for (let n = 0; n < 600; n++) model.step();
		const before = [Array.from(model.facilityProfit), model.owners.count, model.ticks];
		profit.refresh();
		assert.deepEqual([Array.from(model.facilityProfit), model.owners.count, model.ticks], before, `${lab}: refresh must not mutate the model`);
		assert.ok(profit.rows.every(r => r.type !== 'garden' && model.actors[r.id] !== run('ECONOMY_GARDEN')));
		const towns = profit.rows.filter(r => r.type === 'town');
		assert.ok(towns.some(r => r.label === 'T1'));
		for (const r of profit.rows) if (r.id >= 0) assert.equal(r.value, model.facilityProfit[r.id]);
		const pooled = profit.rows.filter(r => r.sites > 1);
		if (pooled.length) assert.ok(pooled.filter(r => r.owner === pooled[0].owner).length > 1, `${lab}: O2 owner lists each of its sites`);
		model.bank.fund(5);
		profit.refresh();
		const bank = profit.rows.find(r => r.type === 'bank');
		assert.ok(bank, `${lab}: chartered bank is plotted`);
		assert.equal(bank.value, model.bank.equity() - model.bank.capital);
		assert.ok(profit.rows.every((r, k) => !k || profit.rows[k - 1].value <= r.value));
		assert.equal(profit.mean, profit.total / profit.rows.length);
		assert.match(profit.text(), /^# Facility profit\n.*## Ranked facilities/s);
		assert.equal(profit.activeId(), null, 'unpinned map never selects the bank row');
	}
});
