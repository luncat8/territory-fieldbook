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
	rate: 1,          // default items/s while the facility has input
	maxRate: 2,       // adjustable work speed in the live prototype
	depotCap: 24,     // depot ceiling; a full depot is a buyer that cannot take more
	safety: 2,        // output a facility keeps back before offering a load
	startStock: 8,    // the pair starts with this much of each item at its producer
	longSide: 12,     // cells between the facilities; 12 on a 32 map is a unique shortest haul
	                  // (16 = exactly antipodal, which gives two equal routes and splits the flow)
	x: 6,
	y: 16
};

// Gold is a commodity here: the works makes it from coal, the mine consumes it, and the reverse
// coal flow feeds the works. Both directions are required to keep the pair running.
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

function scenarioReset(mode = 'map', positions = null, workSpeed = null) {
	gridReset(mode);
	const cells = new Array(FACILITY_COUNT);
	const rates = new Float64Array(FACILITY_COUNT);
	rates.fill(FIXTURE.rate);
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const x = positions ? positions[f * 2] : FIXTURE.x + (f === FACILITY_WORKS ? FIXTURE.longSide : 0);
		const y = positions ? positions[f * 2 + 1] : FIXTURE.y;
		cells[f] = gridCell(x, y);
		if (workSpeed) rates[f] = Math.max(0, Math.min(FIXTURE.maxRate, Number(workSpeed[f])));
	}
	if (cells[FACILITY_MINE] === cells[FACILITY_WORKS]) {
		const cell = cells[FACILITY_WORKS];
		cells[FACILITY_WORKS] = gridCell(cell % grid.w, Math.floor(cell / grid.w) + FIXTURE.longSide);
	}
	return {
		mode: grid.mode,
		cells,
		workSpeed: rates,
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

// Clear starts a new accounting epoch, so the lifetime counters restart with the clock. Everything
// they could describe is gone by now — stock, map, flight and waste are all zero — which is exactly
// why zeroing them together still lets the conservation ledger close.
function scenarioNewLedger(sim) {
	sim.seeded.fill(0);
	sim.made.fill(0);
	sim.used.fill(0);
	sim.waste.fill(0);
}

// Clear: the depots empty, inputs as well as outputs. Returns the units removed. With no stock
// anywhere the pair starves — the works has no coal to convert and the mine none of the gold its
// fuel needs — so a cleared map stays empty until the cycle is seeded again. Nothing leaks: the
// trade is simply waiting for stock, and the control says so.
function scenarioStripStock(sim) {
	let cleared = 0;
	for (let item = 0; item < ITEM_COUNT; item++) {
		for (let f = 0; f < FACILITY_COUNT; f++) {
			const idx = itemIndex(item, f);
			cleared += sim.stock[idx];
			sim.stock[idx] = 0;
		}
	}
	return cleared;
}

// One production slice: burn input, make output 1:1, capped by depot room. Runs after the engine
// step on the same dt, so every engine pays the same downstream work per unit delivered.
function scenarioProduce(sim, dt) {
	let produced = 0;
	for (let f = 0; f < FACILITY_COUNT; f++) {
		const out = itemIndex(outputItem(f), f), inp = itemIndex(inputItem(f), f);
		const amount = Math.min(sim.workSpeed[f] * dt, sim.stock[inp], FIXTURE.depotCap - sim.stock[out]);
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

// A facility offers only its own output above the safety floor. Its input is reserved for
// production, so transport cannot ship away the stock the chain needs to keep running.
const scenarioOffer = (sim, f) => Math.max(0, sim.stock[itemIndex(outputItem(f), f)] - FIXTURE.safety);
const scenarioRoom = (sim, f, item) => sim.workSpeed[f] > 0
	? Math.max(0, FIXTURE.depotCap - sim.stock[itemIndex(item, f)]) : 0;

// The buyer gate takes its input only, up to the cap. Returns what it took.
function scenarioAccept(sim, f, item, amount) {
	if (item !== inputItem(f) || sim.workSpeed[f] <= 0) return 0;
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
		OUTPUT_ITEM, INPUT_ITEM, scenarioReset, scenarioSeed, scenarioNewLedger, scenarioStripStock, scenarioProduce,
		scenarioOffer, scenarioRoom, scenarioAccept, scenarioSummary,
		itemIndex, outputItem, inputItem, inputSite, outputSite
	};
}
