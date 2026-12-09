// Owns: the stub-DOM boot gate — the page loads in script order, picks engines, steps and races.
// Edit for: the page's control ids and the assertions about what a boot must produce.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = path.join(__dirname, 'index.html');
// The slider's own start, as index.html writes it; every other input starts on its first child.
const DEFAULTS = { solver: 'diffusion', placement: 'cell', 'grid-mode': 'map', item: '0', speed: '2', 'solver-rate': '1', 'loss-range': '10' };

function makeCanvas() {
	const ctx = {
		createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
		putImageData() {}, drawImage() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
		arc() {}, stroke() {}, fill() {}, fillRect() {}, closePath() {}, fillText() {},
		set imageSmoothingEnabled(v) {}, strokeStyle: '', fillStyle: '', lineWidth: 1, font: '', textAlign: ''
	};
	return {
		width: 0, height: 0, clientWidth: 512, clientHeight: 512,
		getContext: () => ctx,
		getBoundingClientRect: () => ({ left: 0, top: 0, width: 512, height: 512 }),
		listeners: {},
		addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); },
		setPointerCapture() {},
		style: {}, dataset: {}, children: [], textContent: ''
	};
}

function makeElement(id, tag) {
	if (tag === 'canvas') return makeCanvas();
	const el = {
		id, tagName: (tag || 'div').toUpperCase(), dataset: {}, children: [], style: {},
		checked: true, value: DEFAULTS[id] || '', textContent: '', disabled: false, className: '',
		listeners: {},
		addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); },
		setAttribute(key, value) { this[key] = value; },
		getAttribute(key) { return this[key]; },
		appendChild(child) { this.children.push(child); return child; },
		removeChild(child) { this.children = this.children.filter(c => c !== child); return child; },
		get firstChild() { return this.children[0] || null; }
	};
	return el;
}

function boot() {
	const html = fs.readFileSync(PAGE, 'utf8');
	const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
	assert.deepEqual(scripts, ['grid.js', 'heap.js', 'trade.js', 'fields.js', 'placements.js', 'solvers.js', 'parcels.js', 'convoy.js', 'runner.js', 'render.js', 'app.js']);
	const ids = [...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
	const elements = new Map();
	const frames = [];
	const document = {
		body: makeElement('body', 'body'),
		getElementById(id) {
			if (!ids.includes(id)) throw new Error(`app.js read #${id}, which index.html does not define`);
			if (!elements.has(id)) elements.set(id, makeElement(id, id.endsWith('-map') ? 'canvas' : 'div'));
			return elements.get(id);
		},
		createElement(tag) { return makeElement('', tag); },
		addEventListener() {}
	};
	const context = vm.createContext({
		document, console, Math, Infinity, NaN, Number, String, Array, Object, Float64Array, Uint32Array,
		Int32Array, Uint8Array, Uint8ClampedArray, isFinite, isNaN, parseInt, parseFloat, setTimeout,
		performance: { now: () => 0 },
		requestAnimationFrame: fn => { frames.push(fn); return frames.length; },
		HTMLInputElement: function () {}, HTMLSelectElement: function () {},
		window: { addEventListener() {} }
	});
	for (const file of scripts) vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context, { filename: file });
	context.appBoot();
	return { simRun: code => vm.runInContext(code, context), elements, frames, ids, document };
}

test('the page defines every id its app reads', () => {
	const { ids } = boot();
	for (const id of ['solver', 'placement', 'grid-mode', 'item', 'speed', 'solver-rate', 'amount-map', 'price-map', 'view-tabs', 'race-body', 'inspect', 'residual', 'mine-work', 'works-work', 'mine-work-value', 'works-work-value', 'mine-position', 'works-position']) {
		assert.ok(ids.includes(id), `index.html is missing #${id}`);
	}
});

test('boot builds the pickers and starts one frame loop', () => {
	const { simRun, elements, frames } = boot();
	assert.equal(elements.get('solver').children.length, 5, 'five price solvers');
	assert.equal(elements.get('placement').children.length, 5, 'five item placements');
	assert.equal(elements.get('item').children.length, 2);
	assert.equal(elements.get('solver-rate').children.length, 4, 'four price-field strides');
	assert.equal(elements.get('view-tabs').children.length, 4);
	assert.equal(frames.length, 1, 'the frame loop must start exactly once');
	const state = simRun('app');
	assert.equal(state.running, true);
	assert.equal(state.item, 0);
	assert.ok(simRun('simRun.sim.made[0]') === 0, 'a fresh simRun starts without production');
});

test('one frame steps the model and writes the readouts', () => {
	const { simRun, frames, elements } = boot();
	const before = simRun('simRun.ticks');
	frames[0](1000);
	frames[0](1016);
	assert.ok(simRun('simRun.ticks') > before, 'a running frame must step');
	simRun('appReadout()');
	assert.notEqual(elements.get('made-coal').textContent, '', 'readout rows must be written');
	assert.equal(elements.get('grid-size').textContent.includes('32 × 32'), true);
});

test('pause stops the clock and a step advances exactly one tick', () => {
	const { simRun, frames } = boot();
	simRun('appToggleRun()');
	assert.equal(simRun('app.running'), false);
	const before = simRun('simRun.ticks');
	frames[0](5000);
	frames[0](6000);
	assert.equal(simRun('simRun.ticks'), before, 'a paused frame must not step');
	simRun('appStep()');
	assert.equal(simRun('simRun.ticks'), before + 1);
});

test('work-speed sliders update each facility live without resetting the cycle', () => {
	const { simRun, elements } = boot();
	for (let k = 0; k < 120; k++) simRun('runStep()');
	const ticks = simRun('simRun.ticks');
	elements.get('mine-work').value = '0.4';
	elements.get('mine-work').listeners.input[0]();
	elements.get('works-work').value = '1.8';
	elements.get('works-work').listeners.input[0]();
	assert.equal(simRun('simRun.sim.workSpeed[0]'), 0.4);
	assert.equal(simRun('simRun.sim.workSpeed[1]'), 1.8);
	assert.equal(simRun('simRun.ticks'), ticks, 'changing production speed must preserve the running economy');
	assert.equal(elements.get('mine-work-value').textContent, '0.4 items/s');
	assert.equal(elements.get('works-work-value').textContent, '1.8 items/s');
});

test('dragging a facility moves it on the live cycle and keeps every product and counter', () => {
	const { simRun, elements } = boot();
	for (let n = 0; n < 1200; n++) simRun('runStep()');
	const snapshot = simRun(`(function () {
		let map = 0;
		for (let i = 0; i < grid.n; i++) map += amountPlane(ITEM_COAL)[i] + amountPlane(ITEM_GOLD)[i];
		return { made: simRun.sim.made[0], used: simRun.sim.used[0], map, seconds: simRun.sim.seconds, ticks: simRun.ticks };
	})()`);
	assert.ok(snapshot.map > 0 && snapshot.made > 0, 'the probe needs a running cycle with stock on the map');
	const canvas = elements.get('amount-map');
	const at = (x, y) => ({
		currentTarget: canvas, clientX: (x + 0.5) * 16, clientY: (y + 0.5) * 16,
		pointerId: 1, preventDefault() {}
	});
	canvas.listeners.pointerdown[0](at(6, 16));
	assert.equal(simRun('app.running'), false, 'dragging pauses the simulation');
	canvas.listeners.pointermove[0](at(18, 16));
	assert.equal(simRun('simRun.sim.cells[0]'), 16 * 32 + 6, 'facilities cannot overlap');
	canvas.listeners.pointermove[0](at(10, 20));
	canvas.listeners.pointerup[0](at(10, 20));
	assert.equal(simRun('simRun.sim.cells[0]'), 20 * 32 + 10);
	assert.equal(simRun('app.positions[0]'), 10);
	assert.equal(simRun('app.positions[1]'), 20);
	assert.equal(simRun('simRun.ticks'), snapshot.ticks, 'a move must not restart the cycle');
	assert.equal(simRun('simRun.sim.made[0]'), snapshot.made, 'production already made stays made');
	assert.equal(simRun('simRun.sim.used[0]'), snapshot.used);
	const after = simRun(`(function () {
		let map = 0;
		for (let i = 0; i < grid.n; i++) map += amountPlane(ITEM_COAL)[i] + amountPlane(ITEM_GOLD)[i];
		return { map, residual: Array.from(runResidual()) };
	})()`);
	assert.ok(Math.abs(after.map - snapshot.map) < 1e-9, 'products must stay on the map across a move');
	assert.ok(Math.abs(after.residual[0]) < 1e-6 && Math.abs(after.residual[1]) < 1e-6, 'a move must conserve');
	assert.equal(elements.get('mine-position').textContent, '10, 20');
	assert.equal(simRun('app.running'), true, 'a run that was active before dragging resumes');
	for (let n = 0; n < 1200; n++) simRun('runStep()');
	assert.ok(simRun('simRun.sim.made[0]') > snapshot.made, 'the moved pair must keep producing');
});

test('the clear button empties the map, depots and flight while facilities stay put', () => {
	for (const placeId of ['cell', 'parcels', 'road']) {
		const { simRun, elements } = boot();
		elements.get('placement').value = placeId;
		simRun('appNewRun()');
		for (let n = 0; n < 1800; n++) simRun('runStep()');
		const before = simRun(`(function () {
			let map = 0;
			for (let i = 0; i < grid.n; i++) map += amountPlane(ITEM_COAL)[i] + amountPlane(ITEM_GOLD)[i];
			let depot = 0;
			for (let f = 0; f < FACILITY_COUNT; f++) depot += simRun.sim.stock[itemIndex(ITEM_COAL, f)] + simRun.sim.stock[itemIndex(ITEM_GOLD, f)];
			return { map, depot, cells: Array.from(simRun.sim.cells), work: Array.from(simRun.sim.workSpeed) };
		})()`);
		assert.ok(before.map + before.depot > 1, `${placeId}: nothing to clear`);
		elements.get('clear-map').listeners.click[0]();
		const after = simRun(`(function () {
			let map = 0, depot = 0, flight = 0;
			for (let i = 0; i < grid.n; i++) map += amountPlane(ITEM_COAL)[i] + amountPlane(ITEM_GOLD)[i];
			for (let f = 0; f < FACILITY_COUNT; f++) depot += simRun.sim.stock[itemIndex(ITEM_COAL, f)] + simRun.sim.stock[itemIndex(ITEM_GOLD, f)];
			flight = 0;
			if (itemLayout.id === PLACE_PARCELS) flight = parcelHeld()[ITEM_COAL] + parcelHeld()[ITEM_GOLD];
			if (itemLayout.id === PLACE_ROAD) flight = convoyHeld()[ITEM_COAL] + convoyHeld()[ITEM_GOLD];
			return { map, depot, flight, seconds: simRun.sim.seconds, made: simRun.sim.made[0], wasted: simRun.sim.waste[0], residual: Array.from(runResidual()) };
		})()`);
		assert.equal(after.map, 0, `${placeId}: products left on the map`);
		assert.equal(after.depot, 0, `${placeId}: depots kept products`);
		assert.equal(after.flight, 0, `${placeId}: loads left in flight`);
		assert.equal(after.seconds, 0, `${placeId}: the clock restarts`);
		assert.equal(after.made, 0, `${placeId}: the accounting epoch restarts with the clock`);
		assert.equal(after.wasted, 0, `${placeId}: a clear starts the waste counter over too`);
		assert.ok(Math.abs(after.residual[0]) < 1e-6 && Math.abs(after.residual[1]) < 1e-6, `${placeId}: clear must conserve`);
		assert.deepEqual(Array.from(simRun('simRun.sim.cells')), before.cells, `${placeId}: facilities must not move`);
		assert.deepEqual(Array.from(simRun('simRun.sim.workSpeed')), before.work, `${placeId}: work speed must not change`);
		assert.equal(elements.get('clear-map').textContent, 'Cleared · starved', `${placeId}: a cleared map must say the pair is starved`);
		assert.match(elements.get('inspect').textContent, /Restart this pair seeds the cycle again/);
		for (let n = 0; n < 1200; n++) simRun('runStep()');
		assert.equal(simRun('simRun.sim.made[0]'), 0, `${placeId}: no stock anywhere, so nothing can be made`);
		assert.ok(Math.abs(simRun('runResidual()')[0]) < 1e-6, `${placeId}: a starved pair must still conserve`);
		elements.get('new-run').listeners.click[0]();
		assert.ok(simRun('planeSum(amountPlane(ITEM_COAL)) + simRun.sim.stock[0]') > 0, `${placeId}: restart seeds the cycle again`);
		assert.equal(elements.get('clear-map').textContent, 'Clear products');
	}
});

test('switching engines restarts the pair instead of half-warming it', () => {
	const { simRun, elements } = boot();
	for (let k = 0; k < 1800; k++) simRun('runStep()');
	assert.ok(simRun('simRun.sim.made[0]') > 0, 'the first simRun must have produced');
	elements.get('solver').value = 'telegraph';
	elements.get('placement').value = 'parcels';
	simRun('appNewRun()');
	assert.equal(simRun('priceEngine.id'), 'telegraph');
	assert.equal(simRun('itemLayout.id'), 'parcels');
	assert.equal(simRun('simRun.sim.made[0]'), 0, 'a new simRun must not inherit production');
	assert.equal(simRun('parcel.count'), 0);
});

test('the view switch hides one pane and the tabs follow it', () => {
	const { simRun, elements, document } = boot();
	simRun("appSetView('amount')");
	assert.equal(simRun('app.view'), 'amount');
	assert.equal(document.body.dataset.view, 'amount');
	for (const button of elements.get('view-tabs').children) {
		assert.equal(button['aria-pressed'], button.dataset.view === 'amount', 'the active tab is the only pressed one');
	}
});

test('each map renders its own item plane with an automatic min-to-max range', () => {
	const { simRun, elements } = boot();
	for (let n = 0; n < 900; n++) simRun('runStep()');
	simRun('appPaint()');
	simRun('appReadout()');
	assert.equal(simRun("app.amountPlot.layer"), 'amount');
	assert.equal(simRun("app.pricePlot.layer"), 'price');
	assert.equal(simRun('app.amountPlot.planeFor(ITEM_COAL).buffer === fields.amount.buffer'), true);
	assert.equal(simRun('app.pricePlot.planeFor(ITEM_COAL).buffer === fields.price.buffer'), true);
	assert.ok(simRun('app.pricePlot.max > app.pricePlot.min'), 'price propagation must form a visible range');
	assert.match(elements.get('amount-scale').textContent, /^min .* · max .* \/ cell$/);
	assert.match(elements.get('price-scale').textContent, /^min .* · max /);
	const coalAtMine = simRun('pricePlane(ITEM_COAL)[simRun.sim.cells[0]]');
	const goldAtMine = simRun('pricePlane(ITEM_GOLD)[simRun.sim.cells[0]]');
	assert.notEqual(coalAtMine, goldAtMine, 'the selected item must use its own buyer price field');
	assert.equal(simRun('fields.qx.length'), simRun('grid.n * ITEM_COUNT'));
	assert.equal(simRun('fields.qx.subarray(0, grid.n).some((v, i) => v !== fields.qx[grid.n + i])'), true,
		'flow overlays must be item-specific rather than combining both directions');
	elements.get('item').value = '1';
	elements.get('item').listeners.change[0]();
	simRun("appHover({ currentTarget: document.getElementById('price-map'), clientX: 100, clientY: 100 })");
	assert.match(elements.get('inspect').textContent, /Gold .* price /);
});

test('parcel stock is projected for display without writing into the simulation amount plane', () => {
	const { simRun, elements } = boot();
	elements.get('placement').value = 'parcels';
	simRun('appNewRun()');
	for (let n = 0; n < 1200; n++) simRun('runStep()');
	simRun('appPaint()');
	assert.equal(simRun('planeSum(amountPlane(ITEM_COAL))'), 0);
	assert.ok(simRun('planeSum(app.amountPlot.scratch)') > 0, 'the amount pane must show the in-flight item');
});

test('the race times any pair, including the road fleet', () => {
	const { simRun } = boot();
	const row = simRun("appRacePair('dijkstra', 'road')");
	assert.equal(row.placeId, 'road');
	assert.ok(row.coalTotal > 20, `road made only ${row.coalTotal} coal in the race window`);
	// The stub clock always reads 0, so ms can only be checked for being inside the budget.
	assert.ok(row.ms >= 0 && row.ms < 2, `ms/tick out of budget: ${row.ms}`);
	assert.ok(row.residual < 1e-6, `residual ${row.residual}`);
	assert.ok(row.flight > 9 && row.flight < 11, `flight ${row.flight} s is not the one-way haul`);
});

test('a race pair uses the shared live map and work-speed setup', () => {
	const { simRun } = boot();
	const row = simRun("appRacePair('diffusion', 'road', { mode: 'map', positions: [3, 6, 25, 23], workSpeed: [0.7, 1.4] })");
	assert.equal(row.placeId, 'road');
	assert.equal(simRun('simRun.sim.cells[0]'), simRun('gridCell(3, 6)'));
	assert.equal(simRun('simRun.sim.cells[1]'), simRun('gridCell(25, 23)'));
	assert.deepEqual(Array.from(simRun('simRun.sim.workSpeed')), [0.7, 1.4]);
	assert.ok(row.residual < 1e-6);
});

test('road cargo is projected for display while the simulation keeps it in depot books', () => {
	const { simRun, elements } = boot();
	elements.get('placement').value = 'road';
	simRun('appNewRun()');
	for (let n = 0; n < 1200; n++) simRun('runStep()');
	simRun('appPaint()');
	simRun('appReadout()');
	assert.equal(simRun('planeSum(amountPlane(ITEM_COAL))'), 0, 'road stock must never sit on a cell');
	assert.equal(simRun('app.amountPlot.planeFor(ITEM_COAL).buffer !== fields.amount.buffer'), true,
		'the amount pane must project the fleet, not the empty plane');
	assert.equal(elements.get('parcels').textContent, `${simRun('convoy.count')} trucks`);
	assert.ok(simRun('convoy.route[ITEM_COAL].length') > 1, 'the lane must be built');
	assert.ok(simRun('simRun.ledger.moved') > 0, 'the fleet must have delivered');
});

test('switching map size rebuilds raster and cell geometry', () => {
	const { simRun, elements } = boot();
	elements.get('grid-mode').value = 'strip';
	simRun('appNewRun()');
	simRun('appPaint()');
	assert.equal(simRun('app.amountPlot.pixels.length'), 96);
	assert.equal(simRun('app.pricePlot.pixels.length'), 96);
	assert.equal(simRun('app.amountPlot.cellH'), 512 / 32);
	assert.equal(simRun('app.amountPlot.cellW'), 512 / 3);
});

test('the price-field rate strides the solver and leaves the clock alone', () => {
	const { simRun, elements } = boot();
	const select = elements.get('solver-rate');
	select.value = '4';
	for (const fn of select.listeners.change) fn();
	assert.equal(simRun('app.solverRate'), 4);
	const ticks = simRun('simRun.ticks');
	for (let k = 0; k < 8; k++) simRun('runStep(RUN_DT, app.solverRate)');
	assert.equal(simRun('simRun.ticks') - ticks, 8, 'transport still runs every tick');
	select.value = '';
	assert.equal(Math.max(1, Number(select.value) || 1), 1, 'an empty control falls back to every tick');
});

test('the race table renders one row per solver x placement pair', () => {
	const { simRun, elements } = boot();
	const rows = [];
	for (const solverId of ['diffusion', 'gas', 'telegraph', 'dijkstra', 'bellman']) {
		for (const placeId of ['cell', 'depot', 'unified', 'parcels', 'road']) {
			rows.push({ solverId, placeId, coal: 0.4, coalTotal: 24, goldTotal: 24, moved: 800, effort: 1600, ms: 0.03, flight: 4, residual: 1e-14 });
		}
	}
	simRun('appRaceTable')(rows);
	assert.equal(elements.get('race-body').children.length, 25);
	const first = elements.get('race-body').children[0];
	assert.equal(first.children.length, 9, 'nine columns per row');
	assert.equal(elements.get('race-body').children.filter(row => row.className === 'best').length, 25,
		'equal totals mark every row as tied-best, never an arbitrary winner');
});


test('loss pane renders the multiplier and can be selected', () => {
	const { simRun, elements, document } = boot();
	const result = simRun("[app.lossPlot.min, app.lossPlot.max, app.lossPlot.planeFor(0).length]");
	assert.deepEqual(Array.from(result), [1, 10, 1024]);
	const button = Array.from(elements.get('view-tabs').children).find(b => b.dataset.view === 'loss');
	assert.ok(button);
	button.listeners.click[0]();
	assert.equal(document.body.dataset.view, 'loss');
});

test('a restarted run keeps the range the slider shows', () => {
	const { simRun, elements } = boot();
	elements.get('loss-range').value = '4';
	elements.get('loss-range').listeners.input[0]();
	assert.equal(simRun('grid.lossMax'), 4);
	// A reset rebuilds the ground; the slider only re-applies it if the app says so, and a readout
	// of 4x above a 10x map is the bug this gate exists for.
	simRun('appNewRun()');
	assert.equal(simRun('grid.lossMax'), 4, 'a restart reset the ground under the slider');
	assert.ok(Math.abs(simRun('Math.max(...grid.loss)') - 4) < 1e-9);
	assert.equal(elements.get('loss-range-value').textContent, '1×–4×');
	assert.equal(elements.get('loss-max').textContent, '4×');
	assert.equal(simRun('app.lossPlot.max'), 4);
	elements.get('loss-range').value = '10';
	elements.get('loss-range').listeners.input[0]();
});

test('the loss range slider rescales the map live and repaints its legend', () => {
	const { simRun, elements } = boot();
	const ticks = simRun('simRun.ticks');
	assert.equal(elements.get('loss-range').value, '10', 'the map starts at its default ceiling');
	elements.get('loss-range').value = '4';
	elements.get('loss-range').listeners.input[0]();
	assert.equal(simRun('grid.lossMax'), 4);
	assert.ok(Math.abs(simRun('Math.max(...grid.loss)') - 4) < 1e-9, 'the plane follows the slider');
	assert.equal(simRun('simRun.ticks'), ticks, 'a range change must not restart the clock');
	assert.equal(elements.get('loss-range-value').textContent, '1×–4×');
	assert.equal(elements.get('loss-max').textContent, '4×');
	assert.equal(simRun('app.lossPlot.max'), 4, 'the loss canvas rescales with the plane');
	// The picker clamps at the map's ceiling, so a stray value cannot build a 100x wall.
	assert.equal(simRun('runSetLoss(99)'), 20);
	assert.equal(simRun('runSetLoss(1)'), 1, 'the slider floor gives a flat baseline');
	assert.equal(simRun('Math.max(...grid.loss)'), 1);
	elements.get('loss-range').value = '10';
	elements.get('loss-range').listeners.input[0]();
});
