// Owns: cross-engine B2 preference interchange, validation and custom gold-preset regressions.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { BenchPrefs } = require('./bench-prefs.js');

function engine(lab) {
	const context = vm.createContext({ console });
	const root = path.join(__dirname, '..', lab);
	const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
	for (const [, file] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
		if (file === 'app.js') continue;
		vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
	}
	const result = vm.runInContext('({ model: new PriceEconomy(), settings: LabSettings })', context);
	result.context = context;
	return result;
}

const portable = (s) => ({
	goldPerWorker: s.goldPerWorker, bank: s.bank === undefined ? s.bankEnabled : s.bank, ownership: s.ownership,
	decay: s.decay, derived: s.derived, suppression: s.suppression, wrap: s.wrap, flow: s.flow
});

test('Copy prefs imports both directions with 0/0.5/1/10 gold, bank off/on, O1/O2 and view settings intact', () => {
	const cell = engine('cell-diffusion-B2'), particle = engine('particle-transfer-b2');
	for (const source of [cell, particle]) {
		const target = source === cell ? particle : cell;
		for (const goldPerWorker of [0, 0.5, 1, 10]) {
			const prefs = source.settings.defaults();
			Object.assign(prefs, { goldPerWorker, bank: goldPerWorker > 0.5, bankEnabled: goldPerWorker > 0.5,
				ownership: goldPerWorker > 0.5 ? 'O2' : 'O1', decay: false, derived: true, suppression: false, wrap: false, flow: false });
			source.settings.apply(source.model, prefs, { applyWorld: true });
			const json = source.settings.toJSON(source.model, { flow: false });
			const result = BenchPrefs.read(json, target === cell ? 'cell' : 'particle');
			assert.equal(result.error, undefined);
			target.settings.apply(target.model, result.settings, { applyWorld: true });
			assert.deepEqual(portable(target.settings.capture(target.model, { flow: false })), portable(JSON.parse(json)));
			const money = target.model.money;
			assert.ok(Math.abs(money.total() - ((money.seeded === undefined ? money.initial : money.seeded) + money.mined)) < 1e-9);
			assert.equal(target.model.ticks, 0);
		}
	}
});

test('interchange rejects malformed values and unsupported cell monetary modes before applying anything', () => {
	const base = { v: 2, goldPerWorker: 1, bankEnabled: true, ownership: 'O2' };
	for (const input of ['not JSON', 'null', '[]', {}, { ...base, v: 99 }, { ...base, bankEnabled: 'false' },
		{ ...base, bank: false }, { ...base, goldPerWorker: -1 }, { ...base, goldPerWorker: Infinity }, { ...base, ownership: 'O3' }]) {
		assert.ok(BenchPrefs.read(input, 'cell').error, JSON.stringify(input));
	}
	for (const extra of [{ issuers: 2 }, { bankCharter: 'owners' }, { transport: 'T1' }, { depot: 'D0' }]) {
		const input = { ...base, ...extra };
		assert.match(BenchPrefs.read(input, 'cell').error, /Cell B2 does not support/);
		assert.equal(BenchPrefs.read(input, 'particle').error, undefined);
	}
	// C.4: credit notes and selective consent are ported to the cell, so both import cleanly.
	for (const extra of [{ credit: true }, { consent: true }, { credit: true, consent: true }]) {
		const result = BenchPrefs.read({ ...base, ...extra }, 'cell');
		assert.equal(result.error, undefined, JSON.stringify(extra));
		assert.equal(result.settings.v, 2);
		assert.equal(Boolean(result.settings.credit), Boolean(extra.credit));
		assert.equal(Boolean(result.settings.consent), Boolean(extra.consent));
	}
});

test('custom starting-gold options survive real select value semantics without duplicate options', () => {
	const options = new Set(['0', '1', '10']);
	let value = '1';
	const select = { get value() { return value; }, set value(v) { value = options.has(v) ? v : ''; }, appendChild(option) { options.add(option.value); } };
	const context = vm.createContext({ document: { createElement: () => ({}) }, select });
	vm.runInContext(fs.readFileSync(path.join(__dirname, 'bench-prefs.js'), 'utf8'), context);
	vm.runInContext('BenchPrefs.goldPreset(select, 0.5); BenchPrefs.goldPreset(select, 0.5);', context);
	assert.equal(value, '0.5');
	assert.equal(options.size, 4);
});


test('both labs remain usable when file-origin storage access itself throws', () => {
	for (const lab of ['cell-diffusion-B2', 'particle-transfer-b2']) {
		const { model, settings, context } = engine(lab);
		vm.runInContext("Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('Storage denied'); } });", context);
		assert.equal(settings.load(), null);
		assert.doesNotThrow(() => settings.clear());
		assert.equal(typeof settings.save(model), 'string');
	}
});


test('both field renderers skip zero-size canvases during layout and resize transitions', () => {
	for (const lab of ['cell-diffusion-B2', 'particle-transfer-b2']) {
		const { context } = engine(lab);
		const draw = vm.runInContext('FieldPlot.prototype.draw', context);
		for (const [w, h] of [[0, 0], [0, 200], [200, 0]]) assert.doesNotThrow(() => draw.call({ w, h }, null, -1, true));
	}
});
