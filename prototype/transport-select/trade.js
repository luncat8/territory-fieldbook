// Owns: the two-facility fixture — depots, conversion, buyer bids and per-run counters.
// Edit for: facility layout, rates, depot capacity, bid law. Engines and placements never live here.
'use strict';

const ITEM_COAL = 0;
const ITEM_GOLD = 1;
const ITEM_COUNT = 2;
const ITEM_NAME = ['coal', 'gold'];
const ITEM_WORD = ['Coal', 'Gold'];
const ITEM_RGB = ['96, 104, 118', '198, 160, 68'];

const FACILITY_MINE = 0;
const FACILITY_WORKS = 1;
const FACILITY_COUNT = 2;
const FACILITY_NAME = ['Mine', 'Gold works'];
const FACILITY_TAG = ['M', 'G'];

const FIXTURE = {
	rate: 1,          // items/s a facility converts while its input depot has cover
	depotCap: 24,     // depot ceiling; a full depot is a buyer that cannot take more
	safety: 2,        // output a facility keeps back before offering a load
	startStock: 8,    // the pair starts with this much of each item at its producer
	longSide: 12,     // cells between the facilities; 12 on a 32 map is a unique shortest haul
	                  // (16 = exactly antipodal, which gives two equal routes and splits the flow)
	x: 6,
	y: 16
};

// Gold is money and an item at once: the works mints it out of coal, the mine burns it to keep
// running. Coal only moves mine -> works and gold only works -> mine, so an engine that refuses
// one direction starves the pair instead of quietly idling.
const OUTPUT_ITEM = [ITEM_COAL, ITEM_GOLD];
const INPUT_ITEM = [ITEM_GOLD, ITEM_COAL];

const itemIndex = (item, f) => item * FACILITY_COUNT + f;
const outputItem = f => OUTPUT_ITEM[f];
const inputItem = f => INPUT_ITEM[f];
const inputSite = item => (item === ITEM_COAL ? FACILITY_WORKS : FACILITY_MINE);
// The facility that makes this item, so a placement that ships over a route knows both gates.
const outputSite = item => {
	for (let f = 0; f < FACILITY_COUNT; f++) if (outputItem(f) === item) return f;
	return -1;
};

function scenarioReset(mode = 'map') {
	gridReset(mode);
	return {
		mode: grid.mode,
		cells: [gridCell(FIXTURE.x, FIXTURE.y), gridCell(FIXTURE.x + FIXTURE.longSide, FIXTURE.y)],
		stock: new Float64Array(ITEM_COUNT * FACILITY_COUNT),
		made: new Float64Array(ITEM_COUNT),
		used: new Float64Array(ITEM_COUNT),
		seeded: new Float64Array(ITEM_COUNT),
		waste: new Float64Array(ITEM_COUNT),
		seconds: 0,
		ticks: 0,
		idle: 0,
		stalled: 0
	};
}

// Starting stock is a depot fact. Where it then travels is the placement's job.
function scenarioSeed(sim) {
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const item = outputItem(f);
		sim.stock[itemIndex(item, f)] += FIXTURE.startStock;
		sim.seeded[item] += FIXTURE.startStock;
	}
}

// One production slice: burn input, make output 1:1, capped by depot room. Runs after the engine
// step on the same dt, so every engine pays the same downstream work per unit delivered.
function scenarioProduce(sim, dt) {
	let produced = 0;
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const out = itemIndex(outputItem(f), f), inp = itemIndex(inputItem(f), f);
		const amount = Math.min(FIXTURE.rate * dt, sim.stock[inp], FIXTURE.depotCap - sim.stock[out]);
		if (amount <= 0) continue;
		sim.stock[inp] -= amount;
		sim.stock[out] += amount;
		sim.used[inputItem(f)] += amount;
		sim.made[outputItem(f)] += amount;
		produced += amount;
	}
	sim.idle = produced > 0 ? 0 : sim.idle + dt;
	if (sim.idle > 4) sim.stalled += dt;
	return produced;
}

// A facility offers only its own output above the safety floor. Its input is working stock and is
// never offered: an engine must not be able to starve the crew that feeds the chain.
const scenarioOffer = (sim, f) => Math.max(0, sim.stock[itemIndex(outputItem(f), f)] - FIXTURE.safety);
const scenarioRoom = (sim, f, item) => Math.max(0, FIXTURE.depotCap - sim.stock[itemIndex(item, f)]);

// The buyer gate takes its input only, up to the cap. Returns what it took.
function scenarioAccept(sim, f, item, amount) {
	if (item !== inputItem(f)) return 0;
	const idx = itemIndex(item, f);
	const take = Math.min(amount, FIXTURE.depotCap - sim.stock[idx]);
	if (take <= 0) return 0;
	sim.stock[idx] += take;
	return take;
}

const memoOutput = new Float64Array(ITEM_COUNT);
const memoBuyers = new Int32Array(ITEM_COUNT);

function scenarioSummary(sim) {
	for (let f = 0; f < FACILITY_COUNT; f++) memoOutput[outputItem(f)] = sim.stock[itemIndex(outputItem(f), f)];
	for (let f = 0; f < FACILITY_COUNT; f++) memoBuyers[inputItem(f)] = sim.stock[itemIndex(inputItem(f), f)];
	return {
		seconds: sim.seconds,
		coal: sim.made[ITEM_COAL],
		gold: sim.made[ITEM_GOLD],
		stalled: sim.stalled,
		atMine: [memoOutput[ITEM_COAL], memoBuyers[ITEM_GOLD]],
		atWorks: [memoBuyers[ITEM_COAL], memoOutput[ITEM_GOLD]]
	};
}

if (typeof module !== 'undefined') {
	module.exports = {
		ITEM_COAL, ITEM_GOLD, ITEM_COUNT, ITEM_NAME, ITEM_WORD, ITEM_RGB,
		FACILITY_MINE, FACILITY_WORKS, FACILITY_COUNT, FACILITY_NAME, FACILITY_TAG, FIXTURE,
		OUTPUT_ITEM, INPUT_ITEM, scenarioReset, scenarioSeed, scenarioProduce,
		scenarioOffer, scenarioRoom, scenarioAccept, scenarioSummary,
		itemIndex, outputItem, inputItem, inputSite, outputSite
	};
}
