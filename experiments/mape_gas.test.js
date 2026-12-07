// owns: worker gas-pressure engine and hybrid diff-gas selector gates — reach, time invariance,
// terrain walk-cost scaling, walking fresh depletion, no global auction, switch & ledger safety
// run: node --test experiments/mape_gas.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
for (const [, file] of fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)) {
	vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}

function setWorker(mode) {
	if (mape.workerFlow !== mode) assert.equal(mapeSetTransfer('workerFlow', mode), true);
	assert.equal(mape.workerFlow, mode);
}

function poolTotal() {
	let sum = 0;
	for (let i = 0; i < world.n; i++) sum += mape.wfFresh[i] + mape.wfDepleted[i];
	return sum;
}

function flatMineRun(mode, distance, seconds, opts = {}) {
	const pop = opts.pop || 60;
	const terrain = opts.terrain === undefined ? TERRAIN.MEADOW : opts.terrain;
	const hire = opts.hire;
	mape.scanOn = false;
	setWorker('diffusion');
	main.setup(START_SEED);
	world.terrain.fill(terrain);
	world.settleValue.fill(0.8);
	transportRebuild();
	if (opts.road) {
		transport.speed.fill(1);
		transport.condR.fill(1);
		transport.condD.fill(1);
	}
	if (opts.waterCol !== undefined) {
		for (let y = 0; y < world.size; y++) world.terrain[y * world.size + opts.waterCol] = TERRAIN.WATER;
		transportRebuild();
	}
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.goods.fill(0);
	mape.wfFresh.fill(0);
	mape.wfDepleted.fill(0);
	mape.workforce.fill(0);
	mape.wfRestPull.fill(0);
	const townX = 12, townY = 32;
	const town = townY * world.size + townX;
	const mine = town + distance;
	mapePlaceSettlement(town, pop, false);
	mape.wfFresh[town] = pop;
	const site = sitesPlaceDeposit(mine, RES.FUEL, SITE_STATE.VISIBLE);
	sites.stock[site] = 1e6;
	mapeUnlockMine(mapeAddMine(site));
	territory.control[mine] = FACTION_PLAYER;
	territory.fields[mine] = 1;
	mape.fixedResidents = true;
	mapeSyncCells();
	mapeRebuildSettlements();
	setWorker(mode);
	const origSpawn = mapeFluidSpawn;
	mapeFluidSpawn = () => {};
	const steps = Math.round(seconds / SIM_STEP_SEC);
	const tail = Math.min(200, steps);
	let steady = 0, staffed = 0;
	try {
		for (let k = 0; k < steps; k++) {
			if (hire !== undefined) mapeMoney.hire[mine] = hire;
			mapeDiffusionTick(SIM_STEP_SEC);
			const w = mape.wfFresh[mine];
			if (w >= MAPE_MINE_MIN_WORKERS) staffed += SIM_STEP_SEC;
			if (k >= steps - tail) steady += w;
		}
	} finally {
		mapeFluidSpawn = origSpawn;
		mape.scanOn = true;
	}
	return { steady: steady / tail, staffed, mined: mape.minedTotal, pool: poolTotal(), pop: mape.totalPop };
}

test('gas reach is monotone, centers around 10..14 cells, allows a small tail, and stops before the map edge', () => {
	const dists = [4, 8, 10, 12, 14, 16, 22, 28];
	const res = dists.map(d => flatMineRun('gas', d, 80, { hire: 1 }));
	for (let k = 1; k < res.length; k++) {
		assert.ok(res[k].steady <= res[k - 1].steady + 0.1, `monotone at d=${dists[k]}: ${res[k].steady.toFixed(2)} > ${res[k - 1].steady.toFixed(2)}`);
	}
	assert.ok(res[0].steady >= 10 && res[0].steady <= 16, 'near mine sits near crew size without pileup: ' + res[0].steady.toFixed(2));
	assert.ok(res[2].steady >= 6, 'd=10 well staffed: ' + res[2].steady.toFixed(2));
	assert.ok(res[3].steady >= 3.5 && res[3].steady <= 9.5, 'd=12 sits near half crew: ' + res[3].steady.toFixed(2));
	assert.ok(res[4].steady >= 1.5 && res[4].steady < res[2].steady, 'd=14 tapers cleanly: ' + res[4].steady.toFixed(2));
	assert.ok(res[5].steady > 0 && res[5].steady < res[4].steady, 'd=16 allows a small outer tail: ' + res[5].steady.toFixed(2));
	assert.equal(res[6].steady, 0, 'd=22 stays unstaffed (no map-wide commute)');
	assert.equal(res[7].steady, 0, 'd=28 stays unstaffed');
	setWorker('diffusion');
});

test('gas reach does not grow over time and keeps the workforce pool locked to population', () => {
	const at100 = flatMineRun('gas', 12, 100, { hire: 1 });
	const at300 = flatMineRun('gas', 12, 300, { hire: 1 });
	const far300 = flatMineRun('gas', 24, 300, { hire: 1 });
	assert.ok(Math.abs(at300.steady - at100.steady) < 0.25, `steady drift ${at100.steady.toFixed(2)} vs ${at300.steady.toFixed(2)}`);
	assert.equal(far300.steady, 0, 'far mine stays unstaffed even after 300 s');
	assert.ok(Math.abs(at300.pool - at300.pop) < 0.05, `pool conserved: ${at300.pool.toFixed(4)} vs ${at300.pop}`);
	setWorker('diffusion');
});

test('gas respects terrain walk cost (forest shorter, road farther) and water walls', () => {
	const meadow8 = flatMineRun('gas', 8, 80, { hire: 1, terrain: TERRAIN.MEADOW });
	const forest8 = flatMineRun('gas', 8, 80, { hire: 1, terrain: TERRAIN.FOREST });
	const road24 = flatMineRun('gas', 24, 80, { hire: 1, road: true });
	const blocked = flatMineRun('gas', 8, 40, { hire: 1, waterCol: 16 });
	assert.ok(forest8.steady < meadow8.steady * 0.25, `forest tires faster: ${forest8.steady.toFixed(2)} vs ${meadow8.steady.toFixed(2)}`);
	assert.ok(road24.steady > 2, `roads double commuting reach: ${road24.steady.toFixed(2)}`);
	assert.equal(blocked.steady, 0, 'water barrier blocks gas pull and walkers');
	assert.equal(blocked.mined, 0);
	setWorker('diffusion');
});

test('walking depletion tires moving workers proportionally to edge cost and conserves carried gold', () => {
	setWorker('diffusion');
	main.setup(START_SEED, 'a');
	world.terrain.fill(TERRAIN.MEADOW);
	transportRebuild();
	mape.pop.fill(0);
	mape.wfFresh.fill(0);
	mape.wfDepleted.fill(0);
	mape.workforce.fill(0);
	mapeWalletReset();
	const town = 20 * world.size + 20;
	const next = town + 1;
	mape.pop[town] = 20;
	mapeRebuildSettlements();
	mape.wfFresh[town] = 20;
	mapeWallet.fresh[0][town] = 10;
	mapeWallet.live[0] = 1;
	// Idle in town stays fresh under off-town time tiring.
	mapeFluidTireOffTown(1, mape.wfFresh, mape.wfDepleted);
	assert.equal(mape.wfDepleted[town], 0, 'idle residents in town do not tire');
	// Stepping up a gradient across one meadow edge depletes exp(-walkTire) share and preserves gold.
	// Pre-place richer workers at destination to verify arriving wallets never cross-mix on tire.
	mape.wfFresh[next] = 5;
	mapeWallet.fresh[0][next] = 50;
	mape.workforce[next] = 1;
	mapeFluidAdvect(SIM_STEP_SEC, world.size, world.terrain, mape.workforce, mape.wfFresh, mape.wfFreshNext, transport, mape.wfDepleted);
	const arrivedFresh = mape.wfFresh[next] - 5;
	const arrivedTired = mape.wfDepleted[next];
	const expectedDrop = 1 - Math.exp(-MAPE_WF_WALK_TIRE);
	assert.ok(arrivedFresh > 0 && arrivedTired > 0, 'step splits moving workers into fresh and depleted');
	assert.ok(Math.abs(arrivedTired / (arrivedFresh + arrivedTired) - expectedDrop) < 1e-4, 'exact exponential meadow step cost');
	assert.ok(Math.abs(mape.wfFresh[town] + arrivedFresh + arrivedTired - 20) < 1e-5, 'headcount conserved');
	assert.ok(Math.abs(mapeWalletTotal(0) - 60) < 1e-12, 'carried gold conserved across walking tire');
	assert.ok(Math.abs(mapeWallet.depleted[0][next] / arrivedTired - 0.5) < 1e-6, 'walk-tired arrivals keep outgoing wallet ratio without mixing with destination stock');
	// Moving across forest (2.5x meadow cost) depletes a larger share per cell.
	const forestCond = { condR: new Float32Array(world.n).fill(0.2), condD: new Float32Array(world.n).fill(0.2) };
	mape.wfFresh.fill(0);
	mape.wfDepleted.fill(0);
	mape.wfFresh[town] = 20;
	mapeFluidAdvect(SIM_STEP_SEC, world.size, world.terrain, mape.workforce, mape.wfFresh, mape.wfFreshNext, forestCond, mape.wfDepleted);
	const forestShare = mape.wfDepleted[next] / (mape.wfFresh[next] + mape.wfDepleted[next]);
	assert.ok(Math.abs(forestShare - (1 - Math.exp(-MAPE_WF_WALK_TIRE * 2.5))) < 1e-4, 'forest charges 2.5x step depletion');
});

test('gas avoids global auction: a near mine stays staffed beside a bigger far factory', () => {
	mape.scanOn = false;
	setWorker('diffusion');
	main.setup(START_SEED);
	world.terrain.fill(TERRAIN.MEADOW);
	world.settleValue.fill(0.8);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.goods.fill(0);
	mape.wfFresh.fill(0);
	mape.wfDepleted.fill(0);
	mape.workforce.fill(0);
	mape.wfRestPull.fill(0);
	const town = 32 * world.size + 32;
	const mine = 32 * world.size + 36;
	const fac = 32 * world.size + 22;
	mapePlaceSettlement(town, 60, false);
	mape.wfFresh[town] = 60;
	const site = sitesPlaceDeposit(mine, RES.FUEL, SITE_STATE.VISIBLE);
	sites.stock[site] = 1e6;
	mapeUnlockMine(mapeAddMine(site));
	territory.control[mine] = FACTION_PLAYER;
	territory.fields[mine] = 1;
	mapeAddFactory(22, 32, MAPE_FACTORY_STATE.ACTIVE);
	mape.goods[MAPE_RES.COAL * world.n + fac] = 500;
	mape.goods[MAPE_RES.IRON * world.n + fac] = 500;
	mape.fixedResidents = true;
	mapeSyncCells();
	mapeRebuildSettlements();
	setWorker('gas');
	const origSpawn = mapeFluidSpawn;
	mapeFluidSpawn = () => {};
	let mineSum = 0, facSum = 0;
	try {
		for (let k = 0; k < 1200; k++) {
			mapeDiffusionTick(SIM_STEP_SEC);
			mineSum += mape.wfFresh[mine];
			facSum += mape.wfFresh[fac];
		}
	} finally {
		mapeFluidSpawn = origSpawn;
		mape.scanOn = true;
	}
	assert.ok(mineSum / 1200 >= 6, 'near mine holds its crew: ' + (mineSum / 1200).toFixed(2));
	assert.ok(facSum / 1200 >= 1, 'far factory still receives spare commuters: ' + (facSum / 1200).toFixed(2));
	setWorker('diffusion');
});

test('gas stays quiet without jobs or room and drops a removed job the same tick', () => {
	mape.scanOn = false;
	setWorker('diffusion');
	main.setup(START_SEED);
	world.terrain.fill(TERRAIN.MEADOW);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	mape.wfFresh.fill(0);
	mape.wfDepleted.fill(0);
	const town = 20 * world.size + 20;
	mapePlaceSettlement(town, 20, false);
	mape.wfFresh[town] = 20;
	mapeSyncCells();
	mapeRebuildSettlements();
	setWorker('gas');
	mapeDiffusionTick(SIM_STEP_SEC);
	assert.ok(mape.workforce.every(v => v === 0), 'no jobs means zero phantom pull');
	assert.ok(mape.wfRestPull[town] > 0, 'open town advertises rest pull');
	const f = mapeAddFactory(25, 20, MAPE_FACTORY_STATE.ACTIVE);
	mapeDiffusionTick(SIM_STEP_SEC);
	assert.ok(mape.workforce[town] > 0, 'added job pulls immediately on slot change');
	mapeRemoveFactory(f);
	// Run exactly one tick (shorter than MAPE_GAS_JOB_INTERVAL) to assert same-tick drop.
	mapeDiffusionTick(SIM_STEP_SEC);
	assert.ok(mape.workforce.every(v => v === 0), 'removed job drops pull the same tick');
	mape.pop[town] = 0;
	mapeRebuildSettlements();
	mapeDiffusionTick(SIM_STEP_SEC);
	assert.ok(mape.wfRestPull.every(v => v === 0), 'no towns means zero rest pull');
	mape.scanOn = true;
	setWorker('diffusion');
});

test('diffusion stays pure fade while diff-gas adds a bounded mine pressure overlay', () => {
	mape.scanOn = false;
	try {
		setWorker('diffusion');
		main.setup(START_SEED, 'a');
		const mine0 = mape.mineY[0] * world.size + mape.mineX[0];
		mape.wfFresh[mine0] = 0;
		mape.workforce.fill(0);
		mapeDiffusionTick(SIM_STEP_SEC);
		// A cell 10 steps from mine 0 (45,34) is untouched after one fade tick in pure diffusion,
		// while diff-gas overlays the bounded per-worker mine pressure cone immediately.
		const probe = 34 * world.size + 35;
		assert.equal(mape.workforce[probe], 0, 'pure diffusion does not overlay mine pressure');
		setWorker('diff-gas');
		mapeDiffusionTick(SIM_STEP_SEC);
		assert.ok(mape.workforce[probe] > 0.3 && mape.workforce[probe] < 1.2, 'diff-gas overlays bounded mine pressure across the walk graph: ' + mape.workforce[probe].toFixed(2));
		// Switching back to pure diffusion clears the stale overlay so it cannot linger.
		setWorker('diffusion');
		assert.equal(mape.workforce[probe], 0, 'switching back to diffusion clears stale pressure pull');
	} finally {
		mape.scanOn = true;
	}
});

test('survey 120 s runs healthy mines and factories under both diff-gas and gas with exact ledgers', () => {
	for (const mode of ['diff-gas', 'gas']) {
		setWorker('diffusion');
		main.setup(START_SEED);
		setWorker(mode);
		for (let k = 0; k < Math.round(120 / SIM_STEP_SEC); k++) main.step(SIM_STEP_SEC);
		let active = 0;
		for (let f = 0; f < mape.factoryCount; f++) {
			if (mape.factoryState[f] === MAPE_FACTORY_STATE.ACTIVE) active++;
		}
		assert.ok(mape.minedTotal > 100, mode + ' mines coal: ' + mape.minedTotal.toFixed(1));
		assert.ok(active >= 8, mode + ' builds active factories: ' + active);
		assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9, mode + ' money ledger');
		assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7, mode + ' goods ledger');
		assert.ok(Math.abs(mapePopResidual()) < 1e-3, mode + ' pop ledger');
		assert.ok(Math.abs(mapeKernelNoteDrift(0) + mapeKernelNoteDrift(1)) < 1e-9, mode + ' note drift');
		if (mode !== 'particles') {
			assert.ok(Math.abs(poolTotal() - mape.totalPop) < 0.05, mode + ' survey pool equals pop');
		}
	}
	// Cycle across all four worker modes mid-run without disturbing money, goods or pop ledgers.
	const moneyBase = mapeMoneyResidual();
	const popBase = mapePopResidual();
	const goodsBase = mapeLedgerResidual();
	for (const mode of ['diffusion', 'diff-gas', 'gas', 'particles', 'gas', 'diff-gas', 'diffusion']) {
		setWorker(mode);
		for (let k = 0; k < 20; k++) main.step(SIM_STEP_SEC);
		assert.ok(Math.abs(mapeMoneyResidual() - moneyBase) < 1e-9, 'money across switch -> ' + mode);
		assert.ok(Math.abs(mapePopResidual() - popBase) < 1e-3, 'pop across switch -> ' + mode);
		assert.ok(Math.abs(mapeLedgerResidual() - goodsBase) < 1e-7, 'goods across switch -> ' + mode);
		if (mode !== 'particles') {
			assert.ok(Math.abs(poolTotal() - mape.totalPop) < 0.05, 'pool conserved after switch -> ' + mode);
		}
	}
});

test('diff-gas overlay respects unmet slots and avoids raw-headcount pileup', () => {
	const r = flatMineRun('diff-gas', 4, 90, { hire: 1 });
	assert.ok(Math.abs(r.pool - r.pop) < 0.05, 'diff-gas pool stays locked to pop');
	assert.ok(r.staffed > 80, 'near mine stays staffed in diff-gas');
	assert.ok(r.steady < MAPE_MINE_WORKERS * 2.2, 'no raw-headcount pileup onto a 12-slot mine (got ' + r.steady.toFixed(1) + ')');
	const mineIdx = 32 * world.size + 16;
	mape.wfFresh[mineIdx] = MAPE_MINE_WORKERS;
	mapePressureSeedMines(mapePressure.field);
	assert.equal(mapePressure.field[mineIdx], 0, 'fully staffed mine drops its overlay bid to zero');
});

test('fluid hamlet founding moves residents without minting population or worker pool mass', () => {
	mape.scanOn = false;
	setWorker('gas');
	main.setup(START_SEED);
	world.terrain.fill(TERRAIN.MEADOW);
	world.settleValue.fill(0.8);
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	const town = 10 * world.size + 10;
	const site = 30 * world.size + 30;
	mape.pop[town] = 60;
	mape.mineX[0] = 32; mape.mineY[0] = 30; mape.mineRes[0] = MAPE_RES.COAL; mape.mineUnlocked[0] = 1; mape.mineCount = 1;
	mapeFinishSetup(0, true);
	// Move 15 fresh workers into depleted at the remote site (preserving total pool === 60).
	mape.wfFresh[town] -= 15;
	mape.wfDepleted[site] = 15;
	const popBefore = mape.totalPop;
	const poolBefore = poolTotal();
	mapeFluidSpawn(mape.wfDepleted, world.terrain);
	assert.equal(mape.fluidSpawned, 1, 'remote tired pool founds a hamlet');
	assert.ok(mapeIsSettlement(site), 'site becomes a settlement');
	assert.ok(Math.abs(mape.totalPop - popBefore) < 1e-6, 'founding re-homes residents without minting');
	assert.ok(Math.abs(poolTotal() - poolBefore) < 1e-5, 'founding preserves fresh + depleted === pop');
	assert.ok(Math.abs(mapePopResidual()) < 1e-6, 'population ledger stays exact');
});

test('gas invalidates pull fields immediately on transport.gen change', () => {
	mape.scanOn = false;
	setWorker('gas');
	main.setup(START_SEED);
	world.terrain.fill(TERRAIN.MEADOW);
	world.settleValue.fill(0.8);
	const size = world.size;
	for (let y = 0; y < size; y++) world.terrain[y * size + 25] = TERRAIN.WATER;
	transportRebuild();
	mape.pop.fill(0);
	mape.factoryCount = mape.mineCount = mape.workshopCount = 0;
	const town = 20 * size + 20;
	mape.pop[town] = 40;
	mape.mineX[0] = 30; mape.mineY[0] = 20; mape.mineRes[0] = MAPE_RES.COAL; mape.mineUnlocked[0] = 1; mape.mineCount = 1;
	mapeFinishSetup(0, true);
	assert.equal(mape.workforce[town], 0, 'water barrier blocks mine pull at setup (and setup warms gas pull)');
	// Open a bridge cell and advance one short tick (< MAPE_GAS_JOB_INTERVAL).
	world.terrain[20 * size + 25] = TERRAIN.MEADOW;
	transportRebuild();
	mapeGasUpdatePulls(SIM_STEP_SEC, transport);
	assert.ok(mape.workforce[town] > 0, 'opening a bridge rebuilds job pull on the next tick');
});
