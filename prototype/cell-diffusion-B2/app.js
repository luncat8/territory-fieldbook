// Owns: lab controls, linked cell inspection and the fixed-step playback clock.
// Edit for: B2 resource descriptions, sawmill/farm tool hints and UI bindings.
'use strict';

const TOOL_KINDS = { inspect:0, erase:0, mine:ECONOMY_MINE, factory:ECONOMY_FACTORY, town:ECONOMY_TOWN, gold:ECONOMY_GOLD, sawmill:ECONOMY_SAWMILL, farm:ECONOMY_FARM, garden:ECONOMY_GARDEN };
const RESOURCE_TITLES = {
	coal:['Coal stock','Available stock per cell','Coal price','Diffused buyer bid per cell'],
	goods:['Goods stock','Available stock per cell','Goods price','Diffused buyer bid per cell'],
	wood:['Wood stock','Sawmill timber, town forage and stores','Wood price','Diffused town & builder bid per cell'],
	food:['Food stock','Seasonal farm harvest, wild forage and stores','Food price','Diffused town food bid per cell'],
	labor:['Labor force','Self-moving workers commuting to firms','Wage','Diffused firm wage bid per cell'],
	depleted:['Depleted workforce','Tired or migrating workers carrying earned gold','Living value','Diffused comfort per gold tax (fades with distance)'],
	gold:['Gold held','Vaults, resident purses, worker wallets and coin','Payment & home pull','Where owed bills and returning worker pay head'],
	land:['Land rest','Terrain rest pace less facility wasteland and consumption litter','Town site','Rest × build ease (shore best, swamp worst) less other towns\' claim']
};
const TOOL_HINTS = { garden:'Place a Monastery garden on fertile ground. Seasonal food is free to nearby hungry households.', inspect:'Select a cell on either map to inspect its values, farmland plots and carried worker gold.', mine:'Select an empty cell on either map to place a mine.', factory:'Select an empty cell on either map to place a factory.', sawmill:'Select an empty cell near forest to place a sawmill. Hired workers fell patch trees into priced timber.', farm:'Select an empty cell on moist meadow or shore to place a farm. Workers clear and harvest cultivated plots.', town:'Select an empty land cell on either map to place a town. Resident workers step out on wage gradients and pay living tax on rest.', gold:'Select an empty cell on either map to place a gold mine. Workers carry dug wages home in their wallets.', erase:'Select an actor to remove it. Stored stock and worker wallets stay in their cells.' };

function bootEconomy() {
	for (const node of document.querySelectorAll('[data-icon]')) node.outerHTML = labIcon(node.dataset.icon);
	const model = new PriceEconomy();
	const plots = [new FieldPlot($('resource-map'),true),new FieldPlot($('price-map'),false)];
	const stats = new EconomyTelemetry();
	const diagnostics = new EconomyDiagnostics(model);
	const panel = new EconomyPanel(diagnostics, PANEL_ROWS);
	const facilityProfit = new FacilityProfit(model, { names:ACTOR_NAMES, tags:ACTOR_TAGS }, { active:() => pinned ? selected : -1, select:pinCell });
	const profitPanel = new RankPanel($('money-plot'), [facilityProfit], () => { dirty = true; paint(); });
	const guide = $('field-guide'), runButton = $('run-button'), runState = $('run-state');
	const speedSelect = $('speed'), decay = $('price-decay'), derived = $('derived-bid'), suppression = $('stock-suppression'), flow = $('show-flow');
	const edgeButtons = document.querySelectorAll('[data-map-edge]');
	const toolButtons = document.querySelectorAll('[data-tool]'), clearButton = $('clear-towns');
	const resourceButtons = document.querySelectorAll('[data-resource]');
	const message = $('edit-message'), stepButton = $('step-button');
	let running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
	let speed = Number(speedSelect.value), tool = 'inspect';
	let selected = -1, owner = null, readingPlot = plots[0], pinned = false, dirty = true;
	let lastFrame = performance.now(), lastPaint = 0, lastStats = 0, accumulator = 0;
	const goldPreset = $('gold-preset'), ownerPreset = $('owner-preset'), issuerPreset = $('issuer-preset'), bankLoans = $('bank-loans');
	const creditBox = $('credit-notes'), consentBox = $('selective-consent'), redeemButton = $('redeem-notes'), creditMessage = $('credit-message');
	const saved = LabSettings.load() || LabSettings.defaults();
	LabSettings.apply(model, saved);
	flow.checked = saved.flow;
	function syncBench() {
		const s = LabSettings.capture(model);
		decay.checked = s.decay; derived.checked = s.derived; suppression.checked = s.suppression;
		BenchPrefs.goldPreset(goldPreset,s.goldPerWorker); ownerPreset.value = s.ownership; issuerPreset.value = String(s.issuers); bankLoans.checked = s.bank;
		creditBox.checked = s.credit; consentBox.checked = s.consent;
		for (const candidate of edgeButtons) candidate.setAttribute('aria-pressed',(candidate.dataset.mapEdge === 'wrap') === s.wrap);
	}
	function savePrefs() { LabSettings.save(model,{ flow:flow.checked }); }
	syncBench();
	function syncEdgeLabel() {
		$('grid-size').textContent = `${ECONOMY_WIDTH} × ${ECONOMY_HEIGHT} · ${MAP_WRAP ? 'wrap' : 'bounded'}`;
	}
	syncEdgeLabel();
	$('source-note').textContent = SOURCE_RATE.toFixed(2);
	$('uptake-note').textContent = NEED_RATE.toFixed(2);
	$('start-price-note').textContent = START_PRICE.toFixed(0);
	$('gold-rate-note').textContent = GOLD_RATE.toFixed(2);

	function syncActors() {
		const counts = new Uint16Array(ECONOMY_GARDEN + 1);
		for (const kind of model.actors) counts[kind]++;
		const [, mines, factories, towns, gold, sawmills, farms, gardens] = counts;
		let young = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) if (model.settlements.isYoungTown(i)) young++;
		$('actor-count').textContent = `${mines} M · ${factories} F · ${sawmills} S · ${farms} A · ${gardens} H · ${towns} T${young ? ` (${young} young)` : ''} · ${gold} G`;
		clearButton.disabled = !towns;
		for (const plot of plots) plot.readActors(model.actors);
		dirty = true;
	}

	function paint() {
		for (const plot of plots) plot.draw(model,selected,flow.checked);
		dirty = false;
	}

	function fit() {
		for (const plot of plots) plot.fit();
		stats.fit(); stats.refresh(model); paint(); readings();
	}

	// Text panels refresh at 4 Hz while running; when paused only the handler that changed something calls this.
	function texts() {
		stats.refresh(model); panel.refresh(); profitPanel.refresh(); readings();
	}

	function readings() {
		for (const plot of plots) plot.showReading(plot === owner ? selected : -1,model,pinned);
	}

	function selectCell(plot, i) {
		owner = plot; selected = i; dirty = true;
		if (plot && i >= 0) readingPlot = plot;
		readings();
	}

	function clearSelection() {
		pinned = false; selectCell(null,-1);
	}

	function pinCell(i) {
		pinned = true; selectCell(plots[0],i);
		message.textContent = `Pinned cell ${cellName(i)}.`;
	}

	function applyTool(plot, i) {
		if (i < 0) return;
		if (tool === 'inspect') {
			pinned = !(pinned && owner === plot && selected === i);
			selectCell(plot,i);
			message.textContent = pinned ? `Pinned cell ${cellName(i)}.` : 'Both maps are linked.';
			profitPanel.refresh();
			return;
		}
		const kind = TOOL_KINDS[tool];
		if (kind === 0 && !model.actors[i]) { message.textContent = 'No actor in this cell.'; return; }
		if (!model.setActor(i,kind)) { message.textContent = 'Cell occupied. Erase its actor first.'; return; }
		message.textContent = `Actor ${kind ? 'placed' : 'removed'} at ${cellName(i)}.`;
		syncActors(); selectCell(plot,i); texts();
	}

	function tick() {
		const founded = model.settlements.founded + model.founding.founded;
		model.step(); stats.record(model); diagnostics.record(); dirty = true;
		if (model.settlements.founded + model.founding.founded !== founded) syncActors();
	}

	function frame(now) {
		const elapsed = Math.min(0.15,Math.max(0,now-lastFrame)/1000);
		lastFrame = now;
		if (running) {
			accumulator += elapsed*speed;
			while (accumulator >= ECONOMY_DT) { tick(); accumulator -= ECONOMY_DT; }
		}
		if (dirty && now-lastPaint >= 1000/30) { paint(); lastPaint = now; }
		if (running && now-lastStats >= 250) { texts(); lastStats = now; }
		requestAnimationFrame(frame);
	}

	function syncPlayback() {
		runButton.firstElementChild.outerHTML = labIcon(running ? 'pause' : 'play');
		runButton.lastElementChild.textContent = running ? 'Pause' : 'Resume';
		runButton.setAttribute('aria-label', running ? 'Pause simulation' : 'Resume simulation');
		runState.classList.toggle('paused',!running);
		runState.lastElementChild.textContent = running ? 'Running' : 'Paused';
		stepButton.hidden = running;
		lastFrame = performance.now();
	}

	function toggleRun() { running = !running; syncPlayback(); texts(); }

	function reset() {
		const s = LabSettings.capture(model,{ flow:flow.checked });
		s.goldPerWorker = Number(goldPreset.value); s.ownership = ownerPreset.value; s.issuers = Number(issuerPreset.value); s.bank = bankLoans.checked;
		LabSettings.apply(model,s,{ reset:false });
		model.reset(); stats.reset(model); diagnostics.reset(); profitPanel.reset(); syncActors(); clearSelection(); savePrefs();
		accumulator = 0; lastFrame = performance.now();
		message.textContent = `New map · ${s.goldPerWorker} g/w · ${s.ownership} owners · ${s.issuers} bank${s.issuers > 1 ? 's' : ''} ${s.bank ? `F1 (${model.money.bankReserve().toFixed(1)} g reserve)` : 'off'}${s.goldPerWorker ? '' : ' · zero starting gold: trade needs gold mined on this map'}.`;
		texts(); paint();
	}

	for (const plot of plots) {
		const { canvas } = plot;
		canvas.addEventListener('pointermove',event => { if (!pinned) selectCell(plot,plot.cellAt(event)); });
		canvas.addEventListener('pointerleave',() => { if (!pinned) clearSelection(); });
		canvas.addEventListener('click',event => applyTool(plot,plot.cellAt(event)));
		canvas.addEventListener('focus',() => { if (!pinned && canvas.matches(':focus-visible')) selectCell(plot,economyIndex(ECONOMY_WIDTH/2,ECONOMY_HEIGHT/2)); });
		canvas.addEventListener('blur',() => { if (!pinned) clearSelection(); });
		canvas.addEventListener('keydown',event => {
			if (event.key === 'Enter') { event.preventDefault(); applyTool(plot,selected); return; }
			if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
			event.preventDefault(); pinned = false;
			const i = Math.max(0,selected);
			const x = i%ECONOMY_WIDTH + (event.key === 'ArrowRight') - (event.key === 'ArrowLeft');
			const y = Math.floor(i/ECONOMY_WIDTH) + (event.key === 'ArrowDown') - (event.key === 'ArrowUp');
			selectCell(plot,economyIndex(Math.max(0,Math.min(ECONOMY_WIDTH-1,x)),Math.max(0,Math.min(ECONOMY_HEIGHT-1,y))));
		});
	}
	for (const button of toolButtons) button.addEventListener('click',() => {
		tool = button.dataset.tool;
		for (const candidate of toolButtons) candidate.setAttribute('aria-pressed',candidate === button);
		$('tool-hint').textContent = TOOL_HINTS[tool]; message.textContent = 'Both maps are linked.';
		for (const plot of plots) plot.canvas.style.cursor = tool === 'inspect' ? 'crosshair' : 'cell';
		clearSelection();
	});
	for (const button of resourceButtons) button.addEventListener('click',() => {
		for (const plot of plots) plot.resource = button.dataset.resource;
		for (const candidate of resourceButtons) candidate.setAttribute('aria-pressed',candidate === button);
		const [stockTitle, stockNote, priceTitle, priceNote] = RESOURCE_TITLES[button.dataset.resource];
		$('stock-title').textContent = stockTitle; $('stock-note').textContent = stockNote;
		$('price-title').textContent = priceTitle; $('price-note').textContent = priceNote;
		dirty = true;
	});
	runButton.addEventListener('click',toggleRun);
	stepButton.addEventListener('click',() => { tick(); texts(); paint(); });
	speedSelect.addEventListener('change',() => { speed = Number(speedSelect.value); });
	bankLoans.addEventListener('change',() => { message.textContent = `Bank loans ${bankLoans.checked ? 'on' : 'off'} from the next Reset.`; });
	labBindCopy($('export-settings'), () => LabSettings.toJSON(model,{ flow:flow.checked }));
	BenchPrefs.bind('cell', raw => {
		const s = LabSettings.apply(model,raw,{ reset:false });
		flow.checked = s.flow;
		syncBench(); syncEdgeLabel(); reset();
	}, text => { $('prefs-message').textContent = text; });
	$('reset-settings').addEventListener('click',() => {
		LabSettings.clear();
		flow.checked = LabSettings.defaults().flow;
		LabSettings.apply(model,LabSettings.defaults(),{ reset:false });
		syncBench(); syncEdgeLabel(); reset();
		message.textContent = 'Saved prefs cleared · defaults restored on a new map.';
	});
	decay.addEventListener('change',() => { model.decay = decay.checked; message.textContent = `Price decay ${model.decay ? 'enabled' : 'disabled'}: ${model.decay ? 'bids and appeal weaken with distance.' : 'signals reach the whole map.'}`; });
	derived.addEventListener('change',() => { model.derived = derived.checked; message.textContent = `Derived bid ${model.derived ? 'enabled' : 'disabled'}.`; });
	suppression.addEventListener('change',() => { model.suppression = suppression.checked; message.textContent = `Stock suppression ${model.suppression ? 'enabled' : 'disabled'}.`; });
	flow.addEventListener('change',() => { dirty = true; });
	for (const control of [decay, derived, suppression, flow]) control.addEventListener('change',savePrefs);
	creditBox.addEventListener('change',() => {
		if (creditBox.checked) {
			model.creditOn = true;
			model.creditStop = false;
			savePrefs();
			creditMessage.textContent = 'Credit notes on: the bank lends its own notes — expansion adds notes, never gold.';
			return;
		}
		// M.3: the switch may only fall once every note is settled; until then stop new issuance and let F1 resume.
		if (!model.banks.every(bank => bank.notesSettled())) {
			const out = model.money.noteLiability();
			creditBox.checked = true;
			model.creditStop = true;
			creditMessage.textContent = `Credit stopping: ${out.toFixed(2)} g of notes still outstanding. New note loans stop and gold lending resumes — redeem and repay, then uncheck again.`;
			return;
		}
		model.creditOn = false;
		model.creditStop = false;
		savePrefs();
		creditMessage.textContent = 'Credit notes off: the bank lends gold again.';
	});
	consentBox.addEventListener('change',() => {
		if (model.currencies) model.currencies.setConsentMode(consentBox.checked ? CONSENT_SELECTIVE : CONSENT_ALL);
		savePrefs();
		texts();
		creditMessage.textContent = consentBox.checked
			? 'Selective town consent on: Rich towns require gold and trigger par redemption.'
			: 'Uniform town consent: all towns accept local bank notes while unsuspended.';
	});
	redeemButton.addEventListener('click',() => {
		if (selected < 0) {
			creditMessage.textContent = 'Select a cell first — the redeem button swaps that cell\'s notes for gold at par.';
			return;
		}
		const i = selected, town = model.actors[i] === ECONOMY_TOWN, o = town ? 0 : model.owners.ownerAt(i);
		const wallets = town ? model.money.purseNotes : model.owners.noteSlots, ref = town ? i : o;
		let held = 0, fill = 0, queued = 0;
		for (let k = 0; k < model.banks.length && (town || o); k++) {
			const amount = wallets[k][ref];
			if (amount <= 0) continue;
			const result = town ? model.banks[k].redeemTown(i, amount) : model.banks[k].redeemOwner(o, amount);
			held += amount; fill += result.fill; queued += result.queued;
		}
		if (held <= 0) {
			creditMessage.textContent = 'The selected cell holds no notes to redeem — pick a town purse or an owner with notes.';
			return;
		}
		texts(); paint();
		const susp = model.banks.some(bank => bank.isSuspended()) ? '; a reserve is empty — that issuer\'s credit is suspended' : '';
		creditMessage.textContent = `Redeemed ${fill.toFixed(2)} g of ${held.toFixed(2)} g notes at each issuer's par window; ${queued.toFixed(2)} g queued${susp}.`;
	});
	for (const button of edgeButtons) button.addEventListener('click',() => {
		const wrap = button.dataset.mapEdge === 'wrap';
		for (const candidate of edgeButtons) candidate.setAttribute('aria-pressed',candidate === button);
		setMapWrap(wrap);
		model.land.refresh();
		syncEdgeLabel(); savePrefs();
		message.textContent = wrap ? 'Map wraps X and Y: goods, workers and prices cross the edges.' : 'Map bounded: edges and corners reflect price peaks.';
		dirty = true;
	});
	labBindCopy($('copy-reading'), () => `# cell reading · ${plots[0].resource} · t=${$('sim-time').textContent}\n${readingPlot.tooltip.textContent || 'Hover or pin a cell on either map first.'}`);
	$('new-map').addEventListener('click',reset);
	clearButton.addEventListener('click',() => { model.clearTowns(); syncActors(); texts(); message.textContent = 'Towns removed. Bids fade and the chain halts.'; });
	$('guide-button').addEventListener('click',() => guide.showModal());
	$('close-guide').addEventListener('click',() => guide.close());
	guide.addEventListener('click',event => {
		if (event.target !== guide) return;
		const r = guide.getBoundingClientRect();
		if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) guide.close();
	});
	document.addEventListener('keydown',event => {
		if (guide.open || event.repeat || event.ctrlKey || event.altKey || event.metaKey
			|| event.target.closest('input,select,textarea,[contenteditable="true"]')) return;
		if (event.key === '?') { guide.showModal(); return; }
		if (event.key === 'Escape') { clearSelection(); message.textContent = 'Both maps are linked.'; return; }
		if (event.code !== 'Space' || event.target.closest('button,select,input')) return;
		event.preventDefault(); toggleRun();
	});
	document.addEventListener('visibilitychange',() => { lastFrame = performance.now(); accumulator = 0; });
	window.addEventListener('resize',fit);
	stats.reset(model);
	for (let n = 0; n < Math.round(16/ECONOMY_DT); n++) tick();
	syncActors(); syncPlayback(); fit();
	panel.refresh();
	profitPanel.refresh();
	document.fonts.ready.then(fit);
	requestAnimationFrame(frame);
}

bootEconomy();
