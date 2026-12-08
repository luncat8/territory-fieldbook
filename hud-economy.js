// owns: transfer selectors and stock feedback controls, both field legends and the inspector
// edit for: transfer descriptions, fixed display scales and cell readouts

const HUD_TRANSFER = [
	['priceFlow', 'price transfer', 'Stock pushes down signed demand at its cell. Diffusion spreads the signal across land; Road graph discounts buyer prices by terrain travel cost (water blocks routes).'],
	['itemFlow', 'items transfer', 'Items climb the price gradient. Diffusion spreads stock cell to cell; Particles carry loads from depots to buyers, who pay on delivery.'],
	['workerFlow', 'workers transfer', 'Fluid modes share a conserved pool with terrain walking fatigue: Diffusion uses faded pulls, Diff+gas overlays bounded mine pressure, Gas uses walk-graph job and rest pulls. Particles track individual walkers. Density fields cannot keep individual identity.']
];
const HUD_TRANSFER_NAMES = { diffusion: 'Diffusion', 'diff-gas': 'Diff+gas', gas: 'Gas', road: 'Road graph', particles: 'Particles' };

const HUD_MONEY_ISSUER_NAMES = ['1 bank', '2 banks'];
const HUD_MONEY_STRATEGY_NAMES = ['Bold', 'Steady', 'Cautious'];

const hudEconomy = {
	transfers: [], issuerRadios: [], bankARadios: [], bankBRadios: [],
	inspectEl: null,
	primary: null, secondary: null, statsEl: null, jobsiteEl: null,
	moneyEl: null, creditEl: null, moneyNoteEl: null, bankBRowEl: null, moneyStopping: false
};

function hudEconomyInit() {
	hudEconomy.inspectEl = $('ui-inspect');
	hudEconomy.statsEl = $('ui-workforce-stats');
	hudEconomy.jobsiteEl = $('ui-jobsite');
	hudEconomy.moneyEl = $('ui-money-ledger');
	hudEconomy.creditEl = $('ui-money-credit');
	hudEconomy.moneyNoteEl = $('ui-money-note');
	hudEconomy.bankBRowEl = $('ui-money-bank-b-row');
	hudBuildMoney();
	hudEconomy.primary = hudLegendRefs('ui-map');
	hudEconomy.secondary = hudLegendRefs('ui-demand');
	hudBuildTransfers();
	const surplus = $('ui-surplus');
	surplus.checked = mape.surplusFeedback;
	surplus.addEventListener('change', () => {
		mape.surplusFeedback = surplus.checked;
		hudUpdateInspect();
	});
}

function hudBuildMoney() {
	const issuers = hudMakeSeg('ui-money-issuers-mode', 'bank issuers', HUD_MONEY_ISSUER_NAMES, mapeKernel.issuers, hudEconomy.issuerRadios, hudSetMoneyIssuers, false, [1, 2]);
	$('ui-money-issuers').appendChild(issuers);
	const stratA = Math.max(0, KERNEL_STRATEGY_IDS.indexOf(mapeKernel.strategies[0]));
	const stratB = Math.max(0, KERNEL_STRATEGY_IDS.indexOf(mapeKernel.strategies[1]));
	$('ui-money-bank-a').appendChild(hudMakeSeg('ui-money-strat-a', 'bank 1 strategy', HUD_MONEY_STRATEGY_NAMES, stratA, hudEconomy.bankARadios, i => hudSetBankStrategy(0, i), false));
	$('ui-money-bank-b').appendChild(hudMakeSeg('ui-money-strat-b', 'bank 2 strategy', HUD_MONEY_STRATEGY_NAMES, stratB, hudEconomy.bankBRadios, i => hudSetBankStrategy(1, i), false));
	hudEconomy.creditEl.addEventListener('change', hudToggleMoneyCredit);
	hudSyncMoneyControls();
}

function hudToggleMoneyCredit() {
	if (hudEconomy.creditEl.checked) {
		mapeKernelSetCredit(true);
		mapeKernelSavePrefs();
		hudEconomy.moneyStopping = false;
		hudEconomy.moneyNoteEl.textContent = 'Credit notes on: banks lend notes; expansion never mints gold.';
		hudUpdateMoney();
		return;
	}
	if (!mapeKernelSetCredit(false)) {
		hudEconomy.creditEl.checked = true;
		hudEconomy.moneyStopping = true;
		hudEconomy.moneyNoteEl.textContent = 'Stopping: ' + mapeKernelActiveNotes().toFixed(2) + ' notes still circulating; new loans use gold until notes settle.';
		hudUpdateMoney();
		return;
	}
	mapeKernelSavePrefs();
	hudEconomy.moneyStopping = false;
	hudEconomy.moneyNoteEl.textContent = 'Credit notes off: banks lend gold reserves.';
	hudUpdateMoney();
}

function hudSetMoneyIssuers(count) {
	mapeKernelSetIssuers(count);
	mapeKernelSavePrefs();
	hudSyncMoneyControls();
	hudEconomy.moneyNoteEl.textContent = count > 1
		? 'Two banks active: new loans use ' + KERNEL_STRATEGIES[mapeKernel.strategies[0]].name + ' and ' + KERNEL_STRATEGIES[mapeKernel.strategies[1]].name + '.'
		: 'Single bank active: open Bank 2 loans keep their contract terms until settled.';
	hudUpdateMoney();
}

function hudSetBankStrategy(slot, idx) {
	const next = [mapeKernel.strategies[0], mapeKernel.strategies[1]];
	next[slot] = KERNEL_STRATEGY_IDS[idx] || KERNEL_STRATEGY_IDS[1];
	mapeKernelSetStrategies(next);
	mapeKernelSavePrefs();
	hudSyncMoneyControls();
	hudEconomy.moneyNoteEl.textContent = 'Bank ' + (slot + 1) + ' set to ' + KERNEL_STRATEGIES[next[slot]].name + ' for new loans.';
	hudUpdateMoney();
}

function hudSyncMoneyControls() {
	hudEconomy.creditEl.checked = mapeKernel.creditOn;
	for (let k = 0; k < hudEconomy.issuerRadios.length; k++) {
		hudEconomy.issuerRadios[k].checked = mapeKernel.issuers === k + 1;
	}
	const idxA = Math.max(0, KERNEL_STRATEGY_IDS.indexOf(mapeKernel.strategies[0]));
	const idxB = Math.max(0, KERNEL_STRATEGY_IDS.indexOf(mapeKernel.strategies[1]));
	for (let i = 0; i < hudEconomy.bankARadios.length; i++) {
		hudEconomy.bankARadios[i].checked = i === idxA;
	}
	if (hudEconomy.bankBRowEl) hudEconomy.bankBRowEl.hidden = mapeKernelSlotCount() <= 1;
	for (let i = 0; i < hudEconomy.bankBRadios.length; i++) {
		hudEconomy.bankBRadios[i].disabled = mapeKernel.issuers < 2;
		hudEconomy.bankBRadios[i].checked = i === idxB;
	}
}

function hudLegendRefs(prefix) {
	return {
		meta: $(prefix + '-meta'),
		layer: $(prefix + '-layer'),
		unit: $(prefix + '-unit'),
		legend: $(prefix + '-legend'),
		scale: $(prefix + '-scale'),
		range: $(prefix + '-range'),
		key: $(prefix + '-key')
	};
}

function hudBuildTransfers() {
	for (const [selector, label, note] of HUD_TRANSFER) {
		const modes = MAPE_TRANSFER_MODES[selector];
		const radios = [];
		const group = hudMakeSeg('ui-' + selector, label, modes.map(mode => HUD_TRANSFER_NAMES[mode]), modes.indexOf(mape[selector]), radios, index => hudSetTransfer(selector, modes[index]), false);
		$('ui-' + selector + '-picker').appendChild(group);
		$('ui-' + selector + '-note').textContent = note;
		hudEconomy.transfers.push({ selector, modes, radios });
	}
}

function hudSetTransfer(selector, mode) {
	actionsSetTransfer(selector, mode);
	for (const picker of hudEconomy.transfers) {
		for (let k = 0; k < picker.radios.length; k++) picker.radios[k].checked = mape[picker.selector] === picker.modes[k];
	}
	hudDisplaySync();
	hudSyncMapLegend();
}

function hudSyncMapLegend() {
	if (!hudEconomy.primary) return;
	const paired = renderIsPaired();
	const show = renderIsFieldView(render.view);
	hudEconomy.primary.meta.hidden = hudEconomy.primary.legend.hidden = !show;
	hudEconomy.secondary.meta.hidden = hudEconomy.secondary.legend.hidden = !paired;
	if (!show) return;
	hudPaintFieldLegend(hudEconomy.primary, render.view === VIEW.DEMAND);
	if (paired) hudPaintFieldLegend(hudEconomy.secondary, true);
}

function hudPaintFieldLegend(refs, demand) {
	const item = demand ? mape.viewItemDemand : mape.viewItem;
	const style = render.fieldStyle;
	const scale = 'ui-scale look-' + style;
	refs.layer.textContent = (demand ? 'Demand · ' : 'Amount · ') + MAPE_VIEW_ITEM_LABEL[item];
	if (item === MAPE_VIEW_ITEM.WATER || item === MAPE_VIEW_ITEM.HUMIDITY) {
		refs.unit.textContent = item === MAPE_VIEW_ITEM.WATER ? 'Water depth / cell' : 'Air moisture / cell';
		refs.scale.className = scale;
		refs.range.textContent = item === MAPE_VIEW_ITEM.WATER ? 'Land: 0 → 1+ · linear' : '0 → 0.4+ · linear';
	} else if (item === MAPE_VIEW_ITEM.TRANSPORT) {
		refs.unit.textContent = 'Speed / 0–1';
		refs.scale.className = scale;
		refs.range.textContent = '0 → 1 · linear';
	} else if (item >= MAPE_VIEW_ITEM.MONEY) hudPaintMoneyLegend(refs, item, demand, scale);
	else if (item >= MAPE_VIEW_ITEM.WASTE) {
		refs.unit.textContent = 'Cell coverage / fraction';
		refs.scale.className = scale;
		refs.range.textContent = '0 → 100% · linear';
	} else if (item > MAPE_RES.CO2) hudPaintWorkerLegend(refs, item, demand, scale);
	else if (demand) hudPaintPullLegend(refs, item, scale);
	else hudPaintStockLegend(refs, item, style, scale);
	hudPaintLegendKey(refs, item, demand, style);
}

// People and pools are quantities, not resource stock: each has its own fixed scale.
function hudPaintWorkerLegend(refs, item, demand, scale) {
	if (!demand) {
		refs.unit.textContent = item === MAPE_VIEW_ITEM.POPULATION ? 'Persons / cell' : 'Workforce pool / cell';
		refs.scale.className = scale;
		refs.range.textContent = item === MAPE_VIEW_ITEM.POPULATION ? '0 → ' + MAPE_VIEW_POP_MAX + ' · sqrt' : 'log 0 → ' + MAPE_VIEW_POOL_MAX;
		return;
	}
	refs.scale.className = scale + ' demand';
	refs.unit.textContent = item === MAPE_VIEW_ITEM.FRESH ? 'Fresh pull / cell' : 'Rest pull / cell';
	refs.range.textContent = '0 → 1 pull';
}

function hudPaintMoneyLegend(refs, item, demand, scale) {
	if (item === MAPE_VIEW_ITEM.MONEY) {
		refs.scale.className = demand ? scale + ' demand' : scale;
		refs.unit.textContent = demand ? 'Owed pull / cell' : 'Cash + payments / cell';
		refs.range.textContent = demand ? '0 → 1 pull' : 'log 0 → ' + MAPE_VIEW_MONEY_MAX;
		return;
	}
	refs.scale.className = scale + ' demand signed';
	refs.unit.textContent = (item === MAPE_VIEW_ITEM.WAGE ? 'Wage' : 'Price') + ' / base';
	refs.range.textContent = (1 / MAPE_PRICE_MAX) + '× cheap → 1× → ' + MAPE_PRICE_MAX + '× dear · log';
}

function hudPaintPullLegend(refs, item, scale) {
	const bounded = renderDemandMax(item) === 1;
	refs.unit.textContent = bounded ? 'Pull / 0–1' : 'Signed pull / ±6';
	refs.scale.className = scale + (bounded ? ' demand' : ' demand signed');
	refs.range.textContent = bounded ? '0 → 1 pull' : '−6 surplus → +6 pull';
}

function hudPaintStockLegend(refs, item, style, scale) {
	const trace = item === MAPE_RES.CO2;
	const stockMax = trace ? RENDER_CO2_MAX : style === RENDER_STYLE.A ? RENDER_A_STOCK_MAX : RENDER_STOCK_MAX;
	refs.unit.textContent = 'Amount per cell';
	refs.scale.className = scale;
	refs.range.textContent = '0 → ' + stockMax + '/cell' + (style === RENDER_STYLE.FIELDBOOK || trace ? '' : ' · log');
}

function hudPaintLegendKey(refs, item, demand, style) {
	const resource = item <= MAPE_RES.CO2;
	const towns = render.showSettlements && item !== MAPE_VIEW_ITEM.POPULATION;
	let key = towns ? '○ Settlement' : '';
	const showSource = render.showSources && resource && (item === MAPE_RES.GOODS || !demand || style !== RENDER_STYLE.A);
	if (showSource && item !== MAPE_RES.CO2) {
		const source = item === MAPE_RES.GOODS ? '◇ Workshop' : item === MAPE_RES.LOGS ? '▣ Sawmill' : item === MAPE_RES.FOOD ? '▤ Farm' : style === RENDER_STYLE.A ? '■ Mine' : style === RENDER_STYLE.B ? '◆ Mine' : '▲ Mine';
		key += (key ? ' · ' : '') + source;
	}
	refs.key.textContent = key;
}

function hudSigned(value) {
	return (value >= 0 ? '+' : '') + value.toFixed(2);
}

function hudFlowRate(slot) {
	return mape.flowDt ? Math.hypot(mape.flowX[slot], mape.flowY[slot]) / mape.flowDt : 0;
}

function hudUpdateInspect() {
	if (!hudEconomy.inspectEl) return;
	if (mapScene.id) return hudSceneInspect(hudEconomy.inspectEl);
	const x = input.hoverX >= 0 ? input.hoverX : party.x;
	const y = input.hoverX >= 0 ? input.hoverY : party.y;
	const n = world.n;
	const idx = y * world.size + x;
	const pct = (mape.settleCount / n * 100).toFixed(1);
	let text = 'Settlements ' + mape.settleCount + ' (' + pct + '%) · pop ' + Math.round(mape.totalPop) +
		'\nCell ' + x + ',' + y + ' · ' + TERRAIN_NAME[world.terrain[idx]] + ' · speed ' + (transport.speed ? transport.speed[idx].toFixed(2) : '—') +
		' · pop ' + mape.pop[idx].toFixed(1) + ' · need ' + mape.jobNeed[idx].toFixed(0) +
		' · pull ' + mape.workforce[idx].toFixed(2) + (mapeWorkerIsFluid() ? ' · rest ' + mape.wfRestPull[idx].toFixed(2) : '') +
		' · settle ' + world.settleValue[idx].toFixed(2) + ' · waste ' + Math.round(100 * land.disturbed[idx]) + '%';
	text += hudForestReadout(idx);
	for (let r = 0; r < MAPE_R; r++) {
		const slot = r * n + idx;
		text += (r % 2 === 0 ? '\n' : ' · ') + MAPE_RES_NAME[r] +
			' d ' + hudSigned(mape.demand[slot]) + ' s ' + mape.goods[slot].toFixed(2);
	}
	if (mapeWorkerIsFluid()) {
		text += '\nfresh ' + mape.wfFresh[idx].toFixed(1) + ' · depleted ' + mape.wfDepleted[idx].toFixed(1) + ' · carried ' + mapeWalletAt(idx).toFixed(2);
		if (mapeIsSettlement(idx)) text += '\nSettlement room ' + mapeFluidFreeSpace(idx).toFixed(1) + ' / ' + mapeFluidCapacity(idx).toFixed(1) + ' · migration signal ' + hudSigned(mape.wfMigration[idx] * MAPE_WF_MIGRATION_SHARE) + '/s';
	} else {
		text += '\nwalkers ' + mape.wfFresh[idx].toFixed(0) + ' fresh · ' + mape.wfDepleted[idx].toFixed(0) + ' tired · carried ' + hudWorkersCarriedAt(idx).toFixed(2) + ' g';
	}
	text += hudMoneyReadout(idx);
	const lock = mapeDepositState(x, y);
	if (lock >= 0) text += '\nDeposit ' + hudMineText(lock, idx);
	if (renderHasAmount() && renderHasParcels(mape.viewItem)) text += '\nLoads here ' + hudParcelLoad(mape.viewItem, idx).toFixed(2);
	else if (renderHasAmount() && renderHasFlowItem(mape.viewItem)) {
		text += '\nNet flow ' + hudFlowRate(mape.viewItem * n + idx).toFixed(2) + '/s';
	}
	hudEconomy.inspectEl.textContent = text;
}

function hudParcelLoad(r, idx) {
	let sum = 0;
	for (let p = 0; p < mapeParcels.count; p++) if (mapeParcels.res[p] === r && mapeParcelCell(p) === idx) sum += mapeParcels.amount[p];
	return sum;
}

function hudWorkersCarriedAt(idx) {
	const P = mapeWorkers;
	let sum = 0;
	for (let w = 0; w < P.count; w++) {
		if (P.cell[w] === idx) sum += P.gold[w];
	}
	return sum;
}

function hudMoneyReadout(idx) {
	const n = world.n;
	const price = mapeMoney.price;
	let text = '\nCash ' + mape.money[idx].toFixed(1) + ' · in transit ' + (mapeMoney.pay[idx] + mapeMoney.pay[n + idx]).toFixed(2) +
		' · owed pull ' + mapeMoney.pullView[idx].toFixed(2);
	if (mapeIsSettlement(idx)) text += ' · purse ' + Math.round(100 * mapeMoneyBuy(idx)) + '%';
	if (mape.jobNeed[idx] > 0) text += ' · hire ×' + mapeMoneyHire(idx).toFixed(2);
	return text + '\nPrice coal ' + price[MAPE_RES.COAL * n + idx].toFixed(2) + ' · goods ' + price[MAPE_RES.GOODS * n + idx].toFixed(2) +
		' · logs ' + price[MAPE_PRICE_WOOD * n + idx].toFixed(2) + ' · food ' + price[MAPE_RES.FOOD * n + idx].toFixed(2) +
		' · wage ' + price[MAPE_PRICE_LABOUR * n + idx].toFixed(3);
}

function hudSiteMoneyText(idx) {
	return '\nCash ' + mape.money[idx].toFixed(1) + ' · wage ' + mapeMoney.price[MAPE_PRICE_LABOUR * world.n + idx].toFixed(3) + '/worker·s · hire ×' + mapeMoneyHire(idx).toFixed(2);
}

function hudFactorySiteText(f, idx) {
	const st = mape.factoryState[f];
	const need = mapeFactoryWorkers(f);
	const present = mapeWorkPresent(idx);
	const staff = need > 0 ? Math.min(1, present / need) : 0;
	let text = MAPE_FACTORY_KIND_NAME[mape.factoryKind[f]] + ' F' + (f + 1) + ' · ' + MAPE_FACTORY_STATE_NAME[st];
	if (st === MAPE_FACTORY_STATE.BUILDING) text += ' · ' + Math.floor(mape.factoryProgress[f] * 100) + '%';
	text += '\nCell ' + mape.factoryX[f] + ',' + mape.factoryY[f] + ' · productivity ' + Math.round(100 * landProductivity(idx)) + '% · disturbed ' + Math.round(100 * land.disturbed[idx]) + '%';
	text += '\nWorkers ' + present.toFixed(1) + '/' + need + ' · ' + Math.round(100 * staff) + '% staffed';
	text += hudSiteMoneyText(idx);
	const kind = mape.factoryKind[f];
	if (st === MAPE_FACTORY_STATE.BUILDING) {
		const mat = kind === MAPE_FACTORY_KIND.SAWMILL ? 'forest' : 'logs';
		text += '\n' + mat + ' −' + mape.factoryIron[f].toFixed(2) + '/s · starved ' + Math.floor(mape.factoryStarved[f]) + 's';
		text += '\n' + mat + ' stock ' + (kind === MAPE_FACTORY_KIND.SAWMILL
			? economy.biomass[idx]
			: mape.goods[MAPE_RES.LOGS * world.n + idx]).toFixed(2);
		text += '\nfield ' + mapeFarmCells(f) + '/' + (MAPE_FARM_RADIUS * 2 + 1) * (MAPE_FARM_RADIUS * 2 + 1) + ' · clearing debt ' + mape.factoryHarvestWork[f].toFixed(1) + 's';
		return text;
	}
	if (kind === MAPE_FACTORY_KIND.SAWMILL) {
		const yard = mapeSawmillYardLogs(mape.factoryX[f], mape.factoryY[f]);
		text += '\nLogs +' + mape.factoryGoods[f].toFixed(2) + '/s · cuts only along log demand';
		text += '\nYard ' + yard.toFixed(1) + '/' + MAPE_SAWMILL_YARD_LOGS + ' logs' + (yard >= MAPE_SAWMILL_YARD_LOGS ? ' · full, crew waits for haulage' : '');
		return text;
	}
	if (kind === MAPE_FACTORY_KIND.FARM) {
		const field = (MAPE_FARM_RADIUS * 2 + 1) * (MAPE_FARM_RADIUS * 2 + 1);
		text += '\nfield ' + mapeFarmCells(f) + '/' + field + ' · worked ' + Math.min(present, mapeFarmCells(f)).toFixed(1) +
			' · season ' + Math.round(100 * mape.factoryClock[f] / MAPE_FARM_SEASON_SEC) + '%';
		text += '\nFood +' + mape.factoryGoods[f].toFixed(2) + '/s at last harvest';
		return text;
	}
	if (kind === MAPE_FACTORY_KIND.CHARCOAL || kind === MAPE_FACTORY_KIND.WOOD) {
		text += '\nLogs −' + mape.factoryIron[f].toFixed(2) + '/s';
		text += kind === MAPE_FACTORY_KIND.CHARCOAL
			? '\nCoal +' + mape.factoryCoal[f].toFixed(2) + '/s · CO2 +' + mape.factoryCo2[f].toFixed(2) + '/s'
			: '\nGoods +' + mape.factoryGoods[f].toFixed(2) + '/s';
		return text;
	}
	text += '\ncoal −' + mape.factoryCoal[f].toFixed(2) + '/s · iron −' + mape.factoryIron[f].toFixed(2) + '/s';
	text += '\ngoods +' + mape.factoryGoods[f].toFixed(2) + '/s · co2 +' + mape.factoryCo2[f].toFixed(2) + '/s';
	text += '\nstarved ' + Math.floor(mape.factoryStarved[f]) + 's';
	text += '\nstock coal ' + mape.goods[MAPE_RES.COAL * world.n + idx].toFixed(2) + ' · iron ' + mape.goods[MAPE_RES.IRON * world.n + idx].toFixed(2);
	return text;
}

function hudMineSiteText(m) {
	const site = mape.mineSite[m];
	const idx = mape.mineY[m] * world.size + mape.mineX[m];
	const present = mapeWorkPresent(idx);
	const staff = Math.min(1, present / MAPE_MINE_WORKERS);
	const active = mapeMineActive(m);
	const isGold = mape.mineRes[m] === MAPE_MINE_GOLD;
	const fuel = sites.res[site] === RES.FUEL;
	const state = !mape.mineUnlocked[m] ? 'locked' : active ? 'active' : 'inactive';
	let text = 'Mine S' + (m + 1) + ' · ' + (isGold ? 'gold' : fuel ? 'coal' : 'iron') + ' · ' + state;
	text += '\nCell ' + mape.mineX[m] + ',' + mape.mineY[m] + ' · productivity ' + Math.round(100 * landProductivity(idx)) + '% · disturbed ' + Math.round(100 * land.disturbed[idx]) + '%';
	text += '\nWorkers ' + present.toFixed(1) + '/' + MAPE_MINE_WORKERS + ' · ' + Math.round(100 * staff) + '% staffed';
	text += hudSiteMoneyText(idx);
	if (isGold) {
		text += '\nRate ' + (active ? (mapeMineRate(m) * staff).toFixed(2) : '0.00') + ' g/s · wood −' + (active ? (MAPE_GOLD_WOOD_RATE * tune.gold * staff).toFixed(3) : '0.000') + '/s · deposit left ' + sites.stock[site].toFixed(1) + ' g';
		text += '\nTimber ' + (mapeGoldWoodStock(idx)).toFixed(2) + ' logs bought · bill ' + mapeGold.owed[GOLD_PAY_WOOD][idx].toFixed(3) + ' at ' + mapeGold.priceWood[idx].toFixed(2) + '/log';
		return text;
	}
	text += '\nRate ' + (active ? (mapeMineRate(m) * staff).toFixed(2) : '0.00') + '/s · deposit left ' + sites.stock[site].toFixed(1);
	return text;
}

function hudUpdateJobSite() {
	const el = hudEconomy.jobsiteEl;
	const panel = $('ui-site-panel');
	if (!el || !panel) return;
	// Keep the panel's flex slot reserved (visibility, not display:none) so toggling it never
	// shifts the canvas on the page; only the content is hidden when no site is selected.
	const show = (hidden) => {
		el.hidden = hidden;
		panel.classList.toggle('ui-collapsed', hidden);
	};
	const x = input.selX;
	const y = input.selY;
	if (x < 0) {
		show(true);
		return;
	}
	const f = mapeFactoryAt(x, y);
	const m = f >= 0 ? -1 : mapeMineAt(x, y);
	if (f < 0 && m < 0) {
		show(true);
		inputClearSiteSelection();
		return;
	}
	el.textContent = f >= 0 ? hudFactorySiteText(f, y * world.size + x) : hudMineSiteText(m);
	show(false);
}

function hudUpdateWorkforce() {
	const el = hudEconomy.statsEl;
	if (!el) return;
	const t = mapeJobSummary();
	let text = 'Workforce ' + t.staffed.toFixed(1) + '/' + Math.round(t.slots) + ' staffed · open ' + t.open.toFixed(1);
	if (mapeWorkerIsFluid()) {
		text += '\nfresh ' + t.fresh.toFixed(1) + ' · depleted ' + t.depleted.toFixed(1);
		text += '\nrested ' + mape.fluidRested.toFixed(1) + ' · spawned ' + mape.fluidSpawned;
	} else {
		text += hudWorkerPanel();
	}
	text += '\nMoney ' + Math.round(mapeMoneyTotal()) + ' · in transit ' + mapeMoneyTransit().toFixed(1) + ' · minting ' + mapeMoney.mintRate.toFixed(2) + '/s';
	el.textContent = text;
}

// Identity panels: walkers carry their own lives here — one dot per wallet bucket, the watched
// worker's diary underneath. Density fields (diffusion mode) cannot keep individual identity.
function hudWorkerPanel() {
	const P = mapeWorkers;
	let text = '\nwalkers ' + Math.round(mapeWorkersTotal()) + ' · births ' + P.births + ' · deaths ' + P.deaths +
		' · hamlets ' + mapeFounding.founded + ' · bag ' + P.statBag.toFixed(1) + ' items';
	let wealth = '';
	for (let b = 0; b < WORKER_STAT_BUCKETS; b++) {
		if (!P.statBuckets[b]) continue;
		wealth += (wealth ? ' · ' : '') + (b * 0.25).toFixed(2) + 'u ' + '•'.repeat(Math.min(P.statBuckets[b], 24));
	}
	if (wealth) text += '\nwealth ' + wealth;
	if (P.statCount) text += '\nmean wallet ' + P.statMean.toFixed(2) + ' g · richest ' + hudWorkerTop();
	return text + hudWorkerWatch();
}

function hudWorkerTop() {
	const P = mapeWorkers;
	let text = '';
	for (let k = 0; k < WORKER_STAT_TOP; k++) {
		if (P.statTop[k * 2] <= 0) continue;
		text += (text ? ', ' : '') + '#' + P.statTop[k * 2 + 1] + ' ' + P.statTop[k * 2].toFixed(1) + 'g';
	}
	return text || '—';
}

function hudWorkerWatch() {
	const P = mapeWorkers;
	let text = '';
	if (P.watchedId >= 0) {
		const w = mapeWorkersIndexOfId(P.watchedId);
		text = w >= 0
			? '\nwatching #' + P.id[w] + ' · ' + WORKER_STATE_NAME[P.state[w]] + ' · gold ' + P.gold[w].toFixed(2) +
				' · bag ' + P.food[w].toFixed(1) + '/' + MAPE_WORKER_BAG + ' · needs ' + P.needs[w].toFixed(2) +
				' · hunger ' + Math.round(P.hunger[w]) + 's · home ' + mapeWorkersPlace(P.home[w])
			: '\nwatched worker is gone';
	}
	for (const line of P.diary) text += '\n  ' + line;
	return text;
}

// Money panel shows the shared kernel's stage-aware ledger (⧉ copies it for chat).
function hudUpdateMoney() {
	const el = hudEconomy.moneyEl;
	if (!el) return;
	if (hudEconomy.moneyStopping && !mapeKernel.creditStop && !mapeKernel.creditOn) {
		hudEconomy.moneyStopping = false;
		hudEconomy.moneyNoteEl.textContent = 'Credit notes settled and off.';
	}
	hudSyncMoneyControls();
	el.textContent = mapeKernelLedger();
}

function hudForestReadout(idx) {
	const model = hydrology.model;
	return '\nWater ' + model.water[idx].toFixed(2) + ' · air ' + model.humidity[idx].toFixed(3) +
		'\nSoil moisture ' + Math.round(hydrology.soil[idx] * 100) + '% · forest ' +
		(economy.biomass[idx] * 100).toFixed(1) + '% · growth ' +
		hudSigned(economyForestRate(idx, mape.goodsView[MAPE_RES.CO2][idx]) * 100) + '%/s';
}
