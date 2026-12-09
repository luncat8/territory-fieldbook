// Owns: boot, the frame clock, engine pickers, the live readouts and the comparison table.
// Edit for: control set, readout rows and the race. Simulation stays in runner.js and its owners.
'use strict';

const $ = id => document.getElementById(id);

const APP_SPEEDS = [0.5, 1, 2, 4, 16];
// Price-field stride; the selected solver field guides physical placements and depot contracts.
// Every-tick updates keep live edits responsive.
const APP_SOLVER_RATES = [1, 2, 4, 8];
const APP_FRAME_MAX = 0.2;   // a long tab sleep must not fast-forward the simRun
const APP_READOUT = 0.25;    // text refreshes at 4 fps, never per frame (AGENTS.md)
const APP_RACE_SECONDS = 60;

const app = {
	running: true,
	speed: 2,
	solverRate: 1,
	acc: 0,
	last: 0,
	lastReadout: 0,
	item: ITEM_COAL,
	showFlow: true,
	stage: 'live',
	view: 'auto',
	positions: [FIXTURE.x, FIXTURE.y, FIXTURE.x + FIXTURE.longSide, FIXTURE.y],
	workSpeed: [FIXTURE.rate, FIXTURE.rate],
	lossMax: 10,
	amountPlot: null,
	pricePlot: null,
	rows: [],
	hover: -1,
	dragging: -1,
	resumeAfterDrag: false,
	racing: false
};

const APP_WORK_INPUT = ['mine-work', 'works-work'];
const APP_WORK_OUTPUT = ['mine-work-value', 'works-work-value'];
const APP_FACILITY_POSITION = ['mine-position', 'works-position'];
const APP_VIEWS = ['auto', 'amount', 'price', 'loss'];
const APP_VIEW_LABEL = { auto: 'Both', amount: 'Amount only', price: 'Price only', loss: 'Loss only' };

function appBoot() {
	app.amountPlot = new FieldCanvas($('amount-map'), rampLut(RAMP_STOCK), 'amount');
	app.pricePlot = new FieldCanvas($('price-map'), rampLut(RAMP_PRICE), 'price');
	app.lossPlot = new FieldCanvas($('loss-map'), rampLut(RAMP_LOSS), 'loss');
	app.lossPlot.showFlow = false;
	$('loss-ramp').style.background = rampCss(RAMP_LOSS);
	$('amount-ramp').style.background = rampCss(RAMP_STOCK);
	$('price-ramp').style.background = rampCss(RAMP_PRICE);
	appBuildSelectors();
	appBuildTabs();
	appNewRun();
	appBindInput();
	app.last = performance.now();
	requestAnimationFrame(appFrame);
}

function appBuildSelectors() {
	const solverBox = $('solver');
	for (const id of SOLVER_IDS) solverBox.appendChild(appOption(id, SOLVER_LABEL[id]));
	const placeBox = $('placement');
	for (const id of PLACE_IDS) placeBox.appendChild(appOption(id, PLACE_LABEL[id]));
	const itemBox = $('item');
	for (let item = 0; item < ITEM_COUNT; item++) itemBox.appendChild(appOption(String(item), ITEM_WORD[item]));
	const speedBox = $('speed');
	for (const s of APP_SPEEDS) speedBox.appendChild(appOption(String(s), `${s}×`));
	speedBox.value = String(app.speed);
	const rateBox = $('solver-rate');
	for (const n of APP_SOLVER_RATES) rateBox.appendChild(appOption(String(n), n === 1 ? 'every tick' : `every ${n}th tick`));
	rateBox.value = String(app.solverRate);
}

function appOption(value, text) {
	const option = document.createElement('option');
	option.value = value;
	option.textContent = text;
	return option;
}

function appBuildTabs() {
	const tabs = $('view-tabs');
	for (const view of APP_VIEWS) {
		const button = document.createElement('button');
		button.type = 'button';
		button.dataset.view = view;
		button.textContent = APP_VIEW_LABEL[view];
		button.addEventListener('click', () => appSetView(view));
		tabs.appendChild(button);
	}
	appMarkTab();
}

function appMarkTab() {
	for (const button of $('view-tabs').children) button.setAttribute('aria-pressed', button.dataset.view === app.view);
}

function appSetView(view) {
	app.view = APP_VIEWS.includes(view) ? view : 'auto';
	document.body.dataset.view = app.view;
	appMarkTab();
	appPaint();
}

function appBindInput() {
	$('run').addEventListener('click', appToggleRun);
	$('step').addEventListener('click', appStep);
	$('new-run').addEventListener('click', appNewRun);
	$('clear-map').addEventListener('click', appClear);
	$('race').addEventListener('click', appRace);
	$('solver').addEventListener('change', appNewRun);
	$('stock-feedback').addEventListener('change', () => {
		priceEngine.stockFeedback = $('stock-feedback').checked;
		if (!simRun.sim) return;
		solverInvalidate();
		if (itemLayout.id === PLACE_ROAD) convoyRelocate(simRun.sim);
	});
	$('placement').addEventListener('change', appNewRun);
	$('speed').addEventListener('change', () => { app.speed = Number($('speed').value); });
	$('solver-rate').addEventListener('change', () => {
		app.solverRate = Math.max(1, Number($('solver-rate').value) || 1);
	});
	$('loss-range').addEventListener('input', () => appSetLossRange($('loss-range').value));
	$('item').addEventListener('change', () => {
		app.item = Number($('item').value);
		appTitle();
		app.hover = -1;
		appUnhover();
		appPaint();
		appReadout();
	});
	$('show-flow').addEventListener('change', () => {
		app.showFlow = $('show-flow').checked;
		app.amountPlot.showFlow = app.showFlow;
		app.pricePlot.showFlow = app.showFlow;
		appPaint();
	});
	$('grid-mode').addEventListener('change', appNewRun);
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const input = $(APP_WORK_INPUT[f]);
		input.max = String(FIXTURE.maxRate);
		input.value = String(app.workSpeed[f]);
		input.addEventListener('input', () => appSetWorkSpeed(f, input.value));
	}
	document.addEventListener('keydown', appKey);
	for (const canvas of [$('amount-map'), $('price-map'), $('loss-map')]) {
		canvas.addEventListener('pointerdown', appDragStart);
		canvas.addEventListener('pointermove', appPointerMove);
		canvas.addEventListener('pointerup', appDragEnd);
		canvas.addEventListener('pointercancel', appDragEnd);
		canvas.addEventListener('mouseleave', appUnhover);
	}
}

// A reset rebuilds the plane at the map's default ceiling, so a fresh run must re-apply the range the
// slider is showing or the readout and the ground disagree (and the pane legend with them).
function appLossSync() {
	app.lossMax = runSetLoss($('loss-range').value);
}

// The range is a live edit of the map, not a new run: `runSetLoss` rebuilds the ground and drops the
// held price fields; production, depots and the clock keep going, so a change can be watched on the
// same cycle it happens to.
function appSetLossRange(value) {
	app.lossMax = runSetLoss(value);
	appPaintLossLegend();
	appPaint();
	appReadout();
}

function appPaintLossLegend() {
	$('loss-range-value').textContent = `1×–${app.lossMax}×`;
	$('loss-max').textContent = `${app.lossMax}×`;
}

function appSetWorkSpeed(f, value) {
	const rate = Math.max(0, Math.min(FIXTURE.maxRate, Number(value)));
	app.workSpeed[f] = rate;
	if (simRun.sim) simRun.sim.workSpeed[f] = rate;
	$(APP_WORK_INPUT[f]).value = String(rate);
	$(APP_WORK_OUTPUT[f]).textContent = `${rate.toFixed(1)} items/s`;
	appReadout();
}

function appWorkSpeedControls() {
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const rate = app.workSpeed[f];
		$(APP_WORK_INPUT[f]).value = String(rate);
		$(APP_WORK_OUTPUT[f]).textContent = `${rate.toFixed(1)} items/s`;
	}
}

function appDragStart(event) {
	const plot = event.currentTarget === $('amount-map') ? app.amountPlot : event.currentTarget === $('loss-map') ? app.lossPlot : app.pricePlot;
	plot.fit();
	const cell = appCellAt(event, plot, false);
	if (cell < 0) return;
	const facility = simRun.sim.cells.indexOf(cell);
	if (facility < 0) return;
	app.dragging = facility;
	app.resumeAfterDrag = app.running;
	event.currentTarget.style.cursor = 'grabbing';
	if (app.running) appToggleRun();
	if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId);
	if (event.preventDefault) event.preventDefault();
}

// A drag is a live move: the marker follows the pointer, every product keeps its cell, and the
// owners re-route what is in flight. Only the drag itself pauses the clock, so a pointer sweep does
// not leave a trail of half-ticked routes; the run resumes on drop where it left off.
function appPointerMove(event) {
	if (app.dragging < 0) return appHover(event);
	const plot = event.currentTarget === $('amount-map') ? app.amountPlot : event.currentTarget === $('loss-map') ? app.lossPlot : app.pricePlot;
	plot.fit();
	const cell = appCellAt(event, plot, true);
	const other = 1 - app.dragging;
	if (cell === simRun.sim.cells[app.dragging] || cell === simRun.sim.cells[other]) return;
	if (!runMoveFacility(app.dragging, cell)) return;
	app.positions[app.dragging * 2] = cell % grid.w;
	app.positions[app.dragging * 2 + 1] = Math.floor(cell / grid.w);
	appPositionReadout();
	appPaint();
}

function appDragEnd(event) {
	if (event.currentTarget) event.currentTarget.style.cursor = 'crosshair';
	if (app.dragging < 0) return;
	const resume = app.resumeAfterDrag;
	app.dragging = -1;
	app.resumeAfterDrag = false;
	if (resume && !app.running) appToggleRun();
	appReadout();
}

// Clear is its own control, never a side effect of a move: it empties the maps and the depots,
// lands everything in flight back where it launched, and restarts the clock. Facilities, their
// positions and their work speeds stay put, so the pair rebuilds from an empty map — and with no
// stock left anywhere it starves until the cycle is seeded again, which the notes say outright.
function appClear() {
	const removed = runClear();
	app.acc = 0;
	app.hover = -1;
	appUnhover();
	appPaint();
	appReadout();
	$('clear-map').textContent = 'Cleared · starved';
	$('inspect').textContent = `Cleared ${removed.toFixed(0)} items · nothing left to convert, so the pair waits for stock. `
		+ 'Restart this pair seeds the cycle again.';
}

function appCellAt(event, plot, clamp) {
	const rect = event.currentTarget.getBoundingClientRect();
	let x = Math.floor((event.clientX - rect.left) / plot.cellW);
	let y = Math.floor((event.clientY - rect.top) / plot.cellH);
	if (!clamp && (x < 0 || y < 0 || x >= grid.w || y >= grid.h)) return -1;
	x = Math.max(0, Math.min(grid.w - 1, x));
	y = Math.max(0, Math.min(grid.h - 1, y));
	return y * grid.w + x;
}

function appKey(event) {
	if (app.dragging >= 0) return;
	if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
	if (event.code === 'Space') { event.preventDefault(); appToggleRun(); }
	if (event.key === 's' || event.key === 'S') appStep();
	if (event.key === '1') appSetView('auto');
	if (event.key === '2') appSetView('amount');
	if (event.key === '3') appSetView('price');
	if (event.key === '4') appSetView('loss');
}

function appRequested() {
	return {
		solverId: $('solver').value || SOLVER_DIFFUSE,
		placeId: $('placement').value || PLACE_CELL,
		mode: $('grid-mode').value || 'map'
	};
}

function appTitle() {
	$('map-title').textContent = `${ITEM_WORD[app.item]} · amount, price and loss`;
}

function appPositionReadout() {
	for (let f = 0; f < FACILITY_COUNT; f++) {
		$(APP_FACILITY_POSITION[f]).textContent = gridName(simRun.sim.cells[f]);
	}
}

function appNewRun() {
	const want = appRequested();
	runReset(want.solverId, want.placeId, want.mode, app.positions, app.workSpeed);
	app.stage = 'live';
	app.acc = 0;
	app.hover = -1;
	appUnhover();
	$('solver-note').textContent = SOLVER_NOTE[priceEngine.id] || '';
	$('placement-note').textContent = PLACE_NOTE[itemLayout.id] || '';
	$('clear-map').textContent = 'Clear products';
	$('grid-size').textContent = `${grid.w} × ${grid.h} · ${grid.mode === 'strip' ? '3×32 strip' : '32×32 map'} · torus`;
	appLossSync();
	appWorkSpeedControls();
	appPositionReadout();
	appTitle();
	appPaint();
	appReadout();
}

function appToggleRun() {
	app.running = !app.running;
	$('run').textContent = app.running ? 'Pause' : 'Run';
	$('run-state').textContent = app.running ? 'Running' : 'Paused';
	$('run-state').dataset.state = app.running ? 'on' : 'off';
	if (app.running) app.last = performance.now();
}

function appStep() {
	if (app.running) appToggleRun();
	runStep(RUN_DT, app.solverRate);
	appPaint();
	appReadout();
}

// The frame loop: fixed 1/60 s ticks scaled by the playback speed, capped so a stalled tab does not
// replay minutes at once. Nothing here allocates and nothing here touches DOM text every frame.
function appFrame(now) {
	const dt = Math.min(APP_FRAME_MAX, (now - app.last) / 1000);
	app.last = now;
	if (app.running && app.stage === 'live' && app.dragging < 0) {
		app.acc += dt * app.speed;
		let guard = 0;
		while (app.acc >= RUN_DT && guard++ < 240) {
			runStep(RUN_DT, app.solverRate);
			app.acc -= RUN_DT;
		}
	} else {
		app.acc = 0;
	}
	appPaint();
	if (app.running && now - app.lastReadout > APP_READOUT * 1000) {
		app.lastReadout = now;
		appReadout();
	}
	requestAnimationFrame(appFrame);
}

function appScaleNumber(value) {
	if (value === 0) return '0';
	if (Math.abs(value) < 0.001 || Math.abs(value) >= 1000) return value.toExponential(2);
	return Number(value.toPrecision(3)).toString();
}

// Canvas text is not redrawn when paused: a paused frame repaints the raster (cheap) and the
// readout is written only by the handlers that change something.
function appPaint() {
	if (!app.amountPlot) return;
	app.amountPlot.paint(app.item);
	app.pricePlot.paint(app.item);
	app.lossPlot.paint(app.item);
}

function appReadout() {
	const sim = simRun.sim;
	if (!sim) return;
	const summary = scenarioSummary(sim);
	$('amount-scale').textContent = `min ${appScaleNumber(app.amountPlot.min)} · max ${appScaleNumber(app.amountPlot.max)} / cell`;
	$('price-scale').textContent = `min ${appScaleNumber(app.pricePlot.min)} · max ${appScaleNumber(app.pricePlot.max)}`;
	$('sim-time').textContent = `t ${summary.seconds.toFixed(1)} s`;
	$('rate-coal').textContent = (summary.coal / Math.max(summary.seconds, 1)).toFixed(3);
	$('rate-gold').textContent = (summary.gold / Math.max(summary.seconds, 1)).toFixed(3);
	$('made-coal').textContent = summary.coal.toFixed(1);
	$('made-gold').textContent = summary.gold.toFixed(1);
	$('moved').textContent = simRun.ledger.moved.toFixed(1);
	$('effort').textContent = simRun.ledger.effort.toFixed(0);
	$('waste').textContent = (sim.waste[ITEM_COAL] + sim.waste[ITEM_GOLD]).toFixed(2);
	$('margin').textContent = simRun.ledger.margin.toFixed(1);
	$('stalled').textContent = summary.stalled.toFixed(1);
	$('parcels').textContent = itemLayout.id === PLACE_PARCELS ? `${parcel.count} loads`
		: itemLayout.id === PLACE_ROAD ? `${convoy.count} trucks` : '—';
	const residual = runResidual();
	$('residual').textContent = `${Math.abs(residual[ITEM_COAL]).toExponential(1)} / ${Math.abs(residual[ITEM_GOLD]).toExponential(1)}`;
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const mine = f === FACILITY_MINE;
		const out = mine ? summary.atMine[0] : summary.atWorks[1];
		const inp = mine ? summary.atMine[1] : summary.atWorks[0];
		$(mine ? 'mine-out' : 'works-out').textContent = out.toFixed(1);
		$(mine ? 'mine-in' : 'works-in').textContent = inp.toFixed(1);
		$(mine ? 'mine-bar-out' : 'works-bar-out').style.width = `${Math.min(100, out / FIXTURE.depotCap * 100)}%`;
		$(mine ? 'mine-bar-in' : 'works-bar-in').style.width = `${Math.min(100, inp / FIXTURE.depotCap * 100)}%`;
	}
	for (let item = 0; item < ITEM_COUNT; item++) {
		const plane = amountPlane(item);
		let held = 0, cells = 0;
		for (let i = 0; i < grid.n; i++) {
			held += plane[i];
			if (plane[i] > 1e-3) cells++;
		}
		$(item === ITEM_COAL ? 'coal-onmap' : 'gold-onmap').textContent = held.toFixed(2);
		$(item === ITEM_COAL ? 'coal-cells' : 'gold-cells').textContent = String(cells);
		$(item === ITEM_COAL ? 'coal-depot' : 'gold-depot').textContent =
			(sim.stock[itemIndex(item, FACILITY_MINE)] + sim.stock[itemIndex(item, FACILITY_WORKS)]).toFixed(2);
	}
}

// The race snapshots the current map, facility positions and work speeds so every solver x
// placement pair sees the same fresh fixture. It reports throughput, work, cost and the ledger residual
// per pair, in chunks so the page paints between them instead of waiting for the whole batch.
const APP_RACE_CHUNK = 4;

function appRace() {
	if (app.racing) return;
	app.racing = true;
	if (app.running) appToggleRun();
	$('race').disabled = true;
	$('race-state').textContent = 'running…';
	const rows = [];
	const pairs = [];
	const setup = {
		mode: $('grid-mode').value || 'map',
		positions: app.positions.slice(),
		workSpeed: app.workSpeed.slice()
	};
	for (const solverId of SOLVER_IDS) for (const placeId of PLACE_IDS) pairs.push([solverId, placeId]);
	let index = 0;
	const next = () => {
		const limit = Math.min(pairs.length, index + APP_RACE_CHUNK);
		for (; index < limit; index++) rows.push(appRacePair(pairs[index][0], pairs[index][1], setup));
		$('race-state').textContent = `running… ${index}/${pairs.length}`;
		if (index < pairs.length) return setTimeout(next, 0);
		app.rows = rows;
		appRaceTable(rows);
		app.racing = false;
		$('race').disabled = false;
		$('race-state').textContent = `${rows.length} pairs · ${APP_RACE_SECONDS} s each`;
		appNewRun();
	};
	setTimeout(next, 0);
}

function appRacePair(solverId, placeId, setup = null) {
	if (setup) runReset(solverId, placeId, setup.mode, setup.positions, setup.workSpeed);
	else runReset(solverId, placeId);
	const ticks = Math.round(APP_RACE_SECONDS / RUN_DT);
	const start = performance.now();
	for (let n = 0; n < ticks; n++) runStep();
	const ms = (performance.now() - start) / ticks;
	const summary = scenarioSummary(simRun.sim);
	const residual = runResidual();
	return {
		solverId,
		placeId,
		coal: summary.coal / APP_RACE_SECONDS,
		coalTotal: summary.coal,
		goldTotal: summary.gold,
		moved: simRun.ledger.moved,
		effort: simRun.ledger.effort,
		ms,
		flight: simRun.ledger.flightUnits > 0 ? simRun.ledger.flightTime / simRun.ledger.flightUnits : null,
		residual: Math.max(Math.abs(residual[0]), Math.abs(residual[1]))
	};
}

function appRaceTable(rows) {
	const body = $('race-body');
	while (body.firstChild) body.removeChild(body.firstChild);
	const best = Math.max(...rows.map(r => r.coalTotal));
	for (const row of rows) {
		const tr = document.createElement('tr');
		tr.dataset.solver = row.solverId;
		tr.dataset.placement = row.placeId;
		appCell(tr, SOLVER_LABEL[row.solverId]);
		appCell(tr, PLACE_LABEL[row.placeId]);
		appCell(tr, row.coal.toFixed(3));
		appCell(tr, `${row.coalTotal.toFixed(1)} / ${row.goldTotal.toFixed(1)}`);
		appCell(tr, row.moved.toFixed(1));
		appCell(tr, row.effort.toFixed(0));
		appCell(tr, row.flight === null ? '—' : `${row.flight.toFixed(1)} s`);
		appCell(tr, row.ms.toFixed(3));
		appCell(tr, row.residual.toExponential(1));
		if (row.coalTotal === best) tr.className = 'best';
		body.appendChild(tr);
	}
}

function appCell(tr, text) {
	const td = document.createElement('td');
	td.textContent = text;
	tr.appendChild(td);
}

function appHover(event) {
	const plot = event.currentTarget === $('amount-map') ? app.amountPlot : event.currentTarget === $('loss-map') ? app.lossPlot : app.pricePlot;
	plot.fit();
	const rect = event.currentTarget.getBoundingClientRect();
	const x = Math.floor((event.clientX - rect.left) / plot.cellW);
	const y = Math.floor((event.clientY - rect.top) / plot.cellH);
	if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) return appUnhover();
	const cell = y * grid.w + x;
	const owner = simRun.sim.cells.indexOf(cell);
	event.currentTarget.style.cursor = owner >= 0 ? 'grab' : 'crosshair';
	if (cell === app.hover) return;
	app.hover = cell;
	const amount = app.amountPlot.planeFor(app.item), price = app.pricePlot.planeFor(app.item);
	$('inspect').textContent = `${gridName(cell)} · ${ITEM_WORD[app.item]} ${appScaleNumber(amount[cell])} on map · price ${appScaleNumber(price[cell])} · loss ${grid.loss[cell].toFixed(2)}× (${(LOSS_RATE * grid.loss[cell] * 100).toFixed(2)}%/cell)`
		+ (owner >= 0 ? ` · ${FACILITY_NAME[owner]} (out ${FACILITY_TAG[owner]})` : '');
}

function appUnhover() {
	app.hover = -1;
	$('inspect').textContent = 'Hover to inspect · drag M/G to move; the cycle keeps its products and re-routes what is in flight.';
}

if (typeof module !== 'undefined') {
	module.exports = { app, appBoot, appClear, appRaceTable, APP_SPEEDS };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
	window.addEventListener('DOMContentLoaded', appBoot);
}
