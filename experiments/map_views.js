// owns: paired fields, display-only presets, overlay applicability and contour/flow regressions
// run: node experiments/map_views.js

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { elements, makeElement, loadDom, rafQueue, windowStub } = require('./dom_fixture');

let context;
let checks = 0;
function run(code) {
	return vm.runInContext(code, context);
}

function boot(query = '', reducedMotion = false) {
	elements.clear();
	elements.set('ui-canvas', makeElement('ui-canvas', true));
	elements.set('ui-demand-canvas', makeElement('ui-demand-canvas', true));
	rafQueue.length = 0;
	windowStub.listeners = {};
	windowStub.finePointer = false;
	windowStub.reducedMotion = reducedMotion;
	context = loadDom(query);
}

function check(name, ok) {
	assert.ok(ok, name);
	checks++;
	console.log('check_' + name + '=pass');
}

function toggle(id, checked) {
	const control = elements.get(id);
	assert.ok(control && !control.disabled, id + ' must be applicable');
	control.checked = checked;
	control.dispatch('change', { target: control });
}

function simulationSnapshot() {
	return run('JSON.stringify([clock, random.seed, mape.priceFlow, mape.itemFlow, mape.workerFlow, mape.goods, mape.demand, mape.pop, mape.workforce, mape.massIn, mape.massOut, mape.minedTotal, party.x, party.y, mape.surplusFeedback])');
}

function displaySnapshot() {
	return run('JSON.stringify([render.view, render.fieldStyle, ...HUD_DISPLAY_CONTROLS.map(config => render[config[1]])])');
}

boot();
check('survey_single_default', run('render.view === VIEW.AMOUNT && mape.viewItem === MAPE_RES.GOODS && render.fieldStyle === RENDER_STYLE.FIELDBOOK && clock.speed === CLOCK_DEFAULT_SPEED') && elements.get('ui-demand-map').hidden);
check('both_maps_bound', elements.get('ui-demand-canvas').listeners.click.length === 1 && elements.get('ui-canvas').listeners.click.length === 1);
run('const drawViews = []; const drawField = renderEconomyCells; renderEconomyCells = view => { drawViews.push(view); drawField(view); };');
run('hud.viewRadios[VIEW.PAIRED].click()');
check('paired_radio_draws_both', run('renderIsPaired() && drawViews.join(":") === [VIEW.AMOUNT, VIEW.DEMAND].join(":")') && !elements.get('ui-demand-map').hidden && /ui-paired/.test(elements.get('ui-app').className));
run('hud.itemRadios[MAPE_RES.COAL].click(); hud.demandItemRadios[0].click()');
check('paired_item_legends', elements.get('ui-map-layer').textContent === 'Amount · coal' && elements.get('ui-demand-layer').textContent === 'Demand · coal');
check('amount_chips', run('MAPE_VIEW_AMOUNT_IDS.join() === "0,1,2,3,4,5,6,7,9,10,11,12,13,14,15,16" && hud.itemRadios.length === 16'));
check('demand_chips', run('MAPE_VIEW_DEMAND_IDS.join() === "0,1,2,3,4,5,7,9,16,17,18,19,20" && hud.demandItemRadios.length === 13'));
check('money_fields', run('renderItemField(MAPE_VIEW_ITEM.MONEY, false) === mapeMoney.view && renderItemField(MAPE_VIEW_ITEM.MONEY, true) === mapeMoney.pullView && renderItemField(MAPE_VIEW_ITEM.WAGE, true) === mapeMoney.priceView[MAPE_PRICE_LABOUR] && renderHasFlowItem(MAPE_VIEW_ITEM.MONEY)'));
check('price_signed_log', run('renderPriceSigned(MAPE_VIEW_ITEM.PRICE_GOODS, MAPE_PRICE_BASE[MAPE_RES.GOODS] * MAPE_PRICE_MIN) === -1 && renderPriceSigned(MAPE_VIEW_ITEM.PRICE_GOODS, MAPE_PRICE_BASE[MAPE_RES.GOODS]) === 0 && renderPriceSigned(MAPE_VIEW_ITEM.PRICE_GOODS, MAPE_PRICE_BASE[MAPE_RES.GOODS] * MAPE_PRICE_MAX) === 1'));
check('logs_exposed_in_both_maps', run('MAPE_VIEW_AMOUNT_IDS.includes(MAPE_RES.LOGS) && MAPE_VIEW_DEMAND_IDS.includes(MAPE_RES.LOGS)'));
run('hudSetAmountItem(MAPE_RES.LOGS); hudSetDemandItem(MAPE_RES.LOGS)');
check('logs_legends_and_source_key', elements.get('ui-map-layer').textContent === 'Amount · logs' && elements.get('ui-demand-layer').textContent === 'Demand · logs' && /Sawmill/.test(elements.get('ui-map-key').textContent));
run('hudSetAmountItem(MAPE_VIEW_ITEM.TRANSPORT); renderDraw(); hudUpdateInspect()');
check('transport_amount_only', run('!MAPE_VIEW_DEMAND_IDS.includes(MAPE_VIEW_ITEM.TRANSPORT) && renderItemField(MAPE_VIEW_ITEM.TRANSPORT, false) === transport.speed'));
check('transport_legend_and_scale', elements.get('ui-map-range').textContent === '0 → 1 · linear' && elements.get('ui-map-unit').textContent === 'Speed / 0–1' && run('renderItemNorm(MAPE_VIEW_ITEM.TRANSPORT, 0.5, false) === 0.5'));
check('transport_no_flow', elements.get('ui-flow').disabled);
check('transport_inspector', /speed \d+\.\d{2}/.test(elements.get('ui-inspect').textContent));
run('hudSetAmountItem(MAPE_RES.COAL); hudSetDemandItem(MAPE_RES.COAL)');
for (const item of ['WASTE', 'FOREST', 'SOIL']) {
	run('hudSetAmountItem(MAPE_VIEW_ITEM.' + item + ')');
	check('environment_' + item.toLowerCase() + '_legend', elements.get('ui-map-range').textContent === '0 → 100% · linear');
	check('environment_' + item.toLowerCase() + '_no_flow', elements.get('ui-flow').disabled);
}

for (const [item, range] of [['HUMIDITY', '0 → 0.4+ · linear'], ['WATER', 'Land: 0 → 1+ · linear']]) {
	run('hudSetAmountItem(MAPE_VIEW_ITEM.' + item + '); renderDraw()');
	check('weather_' + item.toLowerCase(), elements.get('ui-map-range').textContent === range && elements.get('ui-flow').disabled);
}
run('hud.itemRadios[6].click()');
check('amount_population_legend', elements.get('ui-map-layer').textContent === 'Amount · population' && elements.get('ui-map-unit').textContent === 'Persons / cell' && elements.get('ui-map-range').textContent === '0 → ' + run('MAPE_VIEW_POP_MAX') + ' · sqrt');
run('hud.itemRadios[7].click()');
check('amount_fresh_legend', elements.get('ui-map-layer').textContent === 'Amount · workforce · fresh' && elements.get('ui-map-unit').textContent === 'Workforce pool / cell' && elements.get('ui-map-range').textContent === 'log 0 → ' + run('MAPE_VIEW_POOL_MAX'));
run('hud.itemRadios[8].click()');
check('amount_depleted_legend', elements.get('ui-map-layer').textContent === 'Amount · workforce · depleted' && elements.get('ui-map-range').textContent === 'log 0 → ' + run('MAPE_VIEW_POOL_MAX'));
check('depleted_flow_controls_enabled', !elements.get('ui-flow').disabled && !elements.get('ui-flow-motion').disabled);
run('hud.itemRadios[7].click()');
check('fresh_flow_controls_enabled', !elements.get('ui-flow').disabled);
run('hudSetTransfer("workerFlow", "diff-gas")');
check('diff_gas_worker_mode_keeps_flow', !elements.get('ui-flow').disabled && run('mape.workerFlow === "diff-gas"'));
run('hudSetTransfer("workerFlow", "gas")');
check('gas_worker_mode_keeps_flow', !elements.get('ui-flow').disabled && run('mape.workerFlow === "gas"'));
run('hudSetTransfer("workerFlow", "particles")');
check('available_worker_mode_switches_flow', elements.get('ui-flow').disabled && run('mape.workerFlow === "particles"'));
run('hudSetTransfer("workerFlow", "diffusion")');
check('worker_mode_switch_back', run('mape.workerFlow === "diffusion"') && !elements.get('ui-flow').disabled);
check('amount_worker_fields', run('renderItemField(MAPE_VIEW_ITEM.FRESH, false) === mape.wfFresh && renderItemField(MAPE_VIEW_ITEM.DEPLETED, false) === mape.wfDepleted && renderItemField(MAPE_VIEW_ITEM.POPULATION, false) === mape.pop'));
run('hud.itemRadios[0].click()');
run('hud.demandItemRadios[6].click()');
check('demand_fresh_legend', elements.get('ui-demand-layer').textContent === 'Demand · workforce · fresh' && elements.get('ui-demand-unit').textContent === 'Fresh pull / cell' && elements.get('ui-demand-range').textContent === '0 → 1 pull');
run('hud.demandItemRadios[7].click()');
check('demand_depleted_legend', elements.get('ui-demand-layer').textContent === 'Demand · workforce · depleted' && elements.get('ui-demand-unit').textContent === 'Rest pull / cell');
check('demand_worker_fields', run('renderItemField(MAPE_VIEW_ITEM.FRESH, true) === mape.workforce && renderItemField(MAPE_VIEW_ITEM.DEPLETED, true) === mape.wfRestPull && renderItemField(MAPE_VIEW_ITEM.JOBS, true) === mape.workforce'));
run('hud.demandItemRadios[0].click()');
run('hud.viewRadios[VIEW.DEMAND].click()');
check('demand_single_radio', !run('renderIsPaired()') && elements.get('ui-demand-map').hidden && elements.get('ui-map-layer').textContent === 'Demand · coal');
run('inputKey({key:"0"})');
check('paired_key_sync', run('renderIsPaired() && hud.viewRadios[VIEW.PAIRED].checked'));
run('hud.viewRadios[VIEW.TERRAIN].click()');
check('terrain_disables_field_controls', elements.get('ui-demand-map').hidden && elements.get('ui-grid').disabled && elements.get('ui-flow').disabled && elements.get('ui-actor-labels').disabled && run('hud.itemGroup.hidden && hudDisplay.radios.every(radio => radio.disabled)'));
run('inputKey({key:"0", target:{tagName:"INPUT"}})');
check('native_controls_keep_number_keys', run('render.view === VIEW.TERRAIN'));
run('hudSetView(VIEW.PAIRED)');
const beforeLooks = simulationSnapshot();
run('hudDisplay.radios[RENDER_STYLE.A].click()');
check('a_overlay_defaults', run('!render.showFlow && !render.showGrid && !render.showContours && !render.smoothDemand && !render.showLabels && !render.showSurvey && render.showSources && render.showSettlements'));
check('a_fixed_log_legend', elements.get('ui-map-range').textContent === '0 → 10/cell · log' && /look-1/.test(elements.get('ui-demand-scale').className));
run('hudSetDemandItem(MAPE_RES.GOODS)');
assert.match(elements.get('ui-demand-key').textContent, /Workshop/);
run('hudSetDemandItem(MAPE_RES.COAL)');
assert.doesNotMatch(elements.get('ui-demand-key').textContent, /Mine/);
run('hudDisplay.radios[RENDER_STYLE.B].click()');
check('b_overlay_defaults', run('render.showFlow && render.animateFlow && render.flowArrows && render.showContours && render.showGrid && render.smoothDemand && render.showLabels && !render.showSurvey'));
check('looks_preserve_simulation', beforeLooks === simulationSnapshot());
const beforeOverlays = simulationSnapshot();
for (const [id, prop] of run('HUD_DISPLAY_CONTROLS')) {
	const value = run('render.' + prop);
	toggle(id, !value);
	assert.equal(run('render.' + prop), !value);
	toggle(id, value);
}
check('every_overlay_independent', beforeOverlays === simulationSnapshot());
toggle('ui-flow', false);
check('flow_dependents_disabled', elements.get('ui-flow-motion').disabled && elements.get('ui-flow-arrows').disabled && run('render.animateFlow && render.flowArrows'));
toggle('ui-flow', true);
	run('hudSetAmountItem(MAPE_RES.CO2)');
	check('atmosphere_has_co2_flux_arrows', !elements.get('ui-flow').disabled && !elements.get('ui-flow-arrows').disabled && !elements.get('ui-contours').disabled && run('render.showFlow'));
run('hudSetAmountItem(MAPE_RES.IRON)');
run('hudSetDemandItem(MAPE_RES.IRON)');
check('signed_item_legend', /±6/.test(elements.get('ui-demand-unit').textContent) && /signed/.test(elements.get('ui-demand-scale').className));
run('hudSetAmountItem(MAPE_RES.COAL)');
run('hudSetDemandItem(MAPE_RES.COAL)');
toggle('ui-settlement-markers', false);
toggle('ui-source-markers', false);
check('hidden_actors_hide_labels', elements.get('ui-actor-labels').disabled && elements.get('ui-map-key').textContent === '');
toggle('ui-settlement-markers', true);
toggle('ui-source-markers', true);
const customDisplay = displaySnapshot();
const customSimulation = simulationSnapshot();
run('hudSetTransfer("priceFlow", "invalid"); hudSetTransfer("itemFlow", "queue")');
check('unavailable_modes_keep_display_and_simulation', customDisplay === displaySnapshot() && customSimulation === simulationSnapshot());
check('diffusion_uses_signed_legend', /signed/.test(elements.get('ui-demand-scale').className));

run('world.terrain[0] = TERRAIN.MEADOW; mape.viewItem = MAPE_RES.COAL; mape.goodsView[0][0] = 10; renderSetStyle(RENDER_STYLE.A); renderEconomyCells(VIEW.AMOUNT)');
check('a_stock_palette', run('Array.from(render.pixels.slice(0,4)).join()') === '241,245,250,255');
run('mape.demandView[0][0] = RENDER_DEMAND_MAX; renderEconomyCells(VIEW.DEMAND)');
check('a_demand_palette', run('Array.from(render.pixels.slice(0,4)).join()') === '255,230,51,255');
run('mape.goodsView[0][0] = 8; renderSetStyle(RENDER_STYLE.B); renderEconomyCells(VIEW.AMOUNT)');
check('b_stock_palette', run('Array.from(render.pixels.slice(0,4)).join()') === '255,241,198,255');
run('renderEconomyCells(VIEW.DEMAND)');
check('b_demand_palette', run('Array.from(render.pixels.slice(0,4)).join()') === '248,222,255,255');
run('mape.demandView[0][0] = -1; renderEconomyCells(VIEW.DEMAND)');
check('signed_surplus_stays_green', run('render.pixels[1] > render.pixels[0] && render.pixels[1] > render.pixels[2]'));
run('world.terrain[0] = TERRAIN.WATER; renderEconomyCells(VIEW.DEMAND)');
check('water_masks_land_fields', run('Array.from(render.pixels.slice(0,4)).join()') === '21,34,53,255');

run('world.terrain[0] = TERRAIN.MEADOW; mape.pop[0] = 0; hudSetAmountItem(MAPE_VIEW_ITEM.POPULATION)');
check('population_hides_town_icons', !run('renderSettlementIcons(VIEW.AMOUNT)') && !/Settlement/.test(elements.get('ui-map-key').textContent));
run('renderEconomyCells(VIEW.AMOUNT)');
check('population_empty_land_is_visible', run('render.pixels[0] + render.pixels[1] + render.pixels[2] > 60'));
run('mape.pop[0] = 100; renderEconomyCells(VIEW.AMOUNT)');
check('population_town_is_warm', run('render.pixels[0] > 150 && render.pixels[0] > render.pixels[2]'));
run('mape.pop[0] = 0; hudSetAmountItem(MAPE_RES.COAL)');

run('render.ctx.trace = []; world.terrain.fill(TERRAIN.MEADOW); mape.demandView[0].fill(0.25); renderDemandContours(render.ctx)');
check('flat_contours_empty', run('render.ctx.trace.length === 0'));
run('for (let i = 0; i < world.n; i++) mape.demandView[0][i] = (i % world.size) / (world.size - 1); renderDemandContours(render.ctx)');
check('ramp_contours_finite', run('render.ctx.trace.length > 0'));
run('render.ctx.trace.length = 0; world.terrain.fill(TERRAIN.WATER); renderDemandContours(render.ctx)');
check('contours_skip_water', run('render.ctx.trace.length === 0'));
run('mape.viewItemDemand = MAPE_RES.CO2; mape.demandView[MAPE_RES.CO2].set(mape.demandView[0]); renderDemandContours(render.ctx)');
check('atmosphere_contours_cross_water', run('render.ctx.trace.length > 0'));
run('mape.viewItemDemand = MAPE_RES.COAL; world.terrain.fill(TERRAIN.MEADOW); mape.demandView[0].fill(1000000); mape.demandView[0][0] = -1000000; renderDemandContours(render.ctx)');
check('saturated_signed_contours_bounded', run('render.ctx.trace.length < 200000'));

run('mape.flowX.fill(0); mape.flowY.fill(0); mape.flowX[0] = 0.1; mape.flowDt = 0.05; render.showFlow = true; render.animateFlow = false; clock.seconds = 1; render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
const staticTrace = run('render.ctx.trace.join()');
run('clock.seconds = 2; render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
check('static_flow_ignores_time', staticTrace.length > 0 && staticTrace === run('render.ctx.trace.join()'));
const arrows = run('render.ctx.trace.length');
run('render.flowArrows = false; render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
check('arrowheads_add_geometry', arrows > run('render.ctx.trace.length'));
run('render.animateFlow = true; render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
const movingTrace = run('render.ctx.trace.join()');
run('clock.seconds += 0.3; render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
check('animated_flow_follows_simulation_time', movingTrace !== run('render.ctx.trace.join()'));
const pausedTrace = run('render.ctx.trace.join()');
run('clock.speed = 0; render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
check('paused_flow_freezes', pausedTrace === run('render.ctx.trace.join()'));
run('mape.flowX.fill(0); render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
check('arrows_require_accepted_transfers', run('render.ctx.trace.length === 0'));

run('mape.viewItem = MAPE_VIEW_ITEM.FRESH; mape.flowX[MAPE_VIEW_ITEM.FRESH * world.n] = 0.1; render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
check('fresh_flow_draws', run('render.ctx.trace.length > 0'));
run('mape.viewItem = MAPE_VIEW_ITEM.DEPLETED; mape.flowX[MAPE_VIEW_ITEM.DEPLETED * world.n] = 0.1; render.ctx.trace.length = 0; renderGoodsFlow(render.ctx)');
check('depleted_flow_draws', run('render.ctx.trace.length > 0'));

for (const scene of ['a', 'b']) {
	boot('?scene=' + scene);
	check('scene_' + scene + '_presentation', run('renderIsPaired() && mape.viewItem === MAPE_RES.COAL && !hud.itemGroup.hidden && !$("ui-views").hidden && render.fieldStyle === ' + (scene === 'a' ? 'RENDER_STYLE.A' : 'RENDER_STYLE.B')));
	check('scene_' + scene + '_field_only_radios', run('hud.viewRadios.every((radio, k) => radio.parent.hidden === !renderIsFieldView(k))'));
	run('hud.viewRadios[VIEW.AMOUNT].click()');
	check('scene_' + scene + '_single_view', elements.get('ui-demand-map').hidden && run('render.view === VIEW.AMOUNT'));
	run('hud.viewRadios[VIEW.PAIRED].click(); actionsSetSpeed(0)');
	toggle('ui-grid', !run('render.showGrid'));
	const custom = displaySnapshot();
	run('actionsReplayScene(0.5)');
	check('scene_' + scene + '_replay_keeps_display', custom === displaySnapshot() && run('clock.speed === 0 && clock.seconds === 0'));
	toggle('ui-settlement-markers', false);
	toggle('ui-source-markers', false);
	run('for (let k = 0; k < 480; k++) mainStep(SIM_STEP_SEC)');
	check('scene_' + scene + '_hidden_actors_still_work', run('mape.minedTotal > 1 && mape.massOut > 0 && mape.settleCount > 0'));
}

boot('?scene=b', true);
check('reduced_motion_static_arrows', run('render.showFlow && render.flowArrows && !render.animateFlow') && !elements.get('ui-flow-motion').checked);
run('hudSetLook(RENDER_STYLE.A); hudSetLook(RENDER_STYLE.B)');
check('reduced_motion_survives_preset_change', run('!render.animateFlow'));
toggle('ui-flow-motion', true);
check('motion_can_be_explicitly_enabled', run('render.animateFlow'));
console.log('map_view_checks=' + checks + ' failures=0');
