// owns: per-subsystem tick profile of the live 64x64 map — exclusive times by nested timing
// run: node experiments/probe_tick_profile.js [warm=200] [ticks=1000]

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = Array.from(html.matchAll(/<script src="([^"]+)"><\/script>/g), m => m[1]);
for (const file of scripts) {
	const code = fs.readFileSync(path.join(root, file), 'utf8');
	vm.runInThisContext(code, { filename: file });
}

// Same load-time knobs as mape_spread.js (the tick_budget gate).
tuneSet('groundMeadow', 2);
mape.scanOn = false;

// Boot exactly the live map the tick_budget gate times (mape_spread.js §5).
vm.runInThisContext(`
(function () {
	const dt = 4 * SIM_STEP_SEC;
	main.setup(START_SEED, '', 0);
	let mine = -1;
	for (let m = 0; m < mape.mineCount; m++) if (mape.mineRes[m] === MAPE_RES.COAL) { mine = m; break; }
	const mx = mape.mineX[mine];
	const my = mape.mineY[mine];
	sites.state[mape.mineSite[mine]] = SITE_STATE.VISIBLE;
	party.x = mx;
	party.y = my;
	investigation.progress[my * world.size + mx] = 1;
	sitesClaim(mape.mineSite[mine], FACTION_PLAYER);
	territoryStep(dt);
	for (let s = 0; s < 300; s++) {
		party.condition = 90;
		party.supplies = 40;
		main.step(dt);
	}
})()
`, { filename: 'boot.js' });

// Nested exclusive-time wrappers on the global bindings the tick calls through.
const T = new Map();
const stack = [];
const orig = new Map();

function wrap(name) {
	if (orig.has(name)) return;
	const fn = globalThis[name];
	if (typeof fn !== 'function') {
		console.log('MISSING ' + name);
		return;
	}
	orig.set(name, fn);
	T.set(name, { self: 0, calls: 0 });
	globalThis[name] = function (...args) {
		const entry = T.get(name);
		entry.calls++;
		const t0 = performance.now();
		const depth = stack.length;
		stack.push(0);
		try {
			return fn.apply(this, args);
		} finally {
			const spent = performance.now() - t0;
			const child = stack.pop();
			entry.self += spent - child;
			if (depth > 0) stack[depth - 1] += spent;
		}
	};
}

const WRAPPED = [
	'mapeStep', 'mapeStepDiffusion', 'mapeDiffusionTick', 'mapeScanStep',
	'mapePopulationBeginStep', 'mapeSyncLocks', 'mapeSyncCells',
	'mapeStepPrices', 'mapeInjectDemand', 'mapeStockAntidemand',
	'mapeDiffuseFields', 'mapeDiffuseSlice',
	'mapeEmitWasteCo2', 'mapePrepareIntake',
	'mapeTransportSlice',
	'mapeDiffuseCo2Stock', 'mapeUseDiffusionStock',
	'mapeStepWorkforce', 'mapeMoneyHire',
	'mapeFluidStep', 'mapeFluidSyncPop', 'mapeFluidAdvect', 'mapeFluidTireOffTown', 'mapeFluidSpendJobs',
	'mapeFluidRestPull', 'mapeFluidAdvectDepleted', 'mapeFluidDiffuse', 'mapeFluidRest',
	'mapeFluidMigrate', 'mapeFluidSpawn', 'mapeWalletSweep', 'mapeWalletDiffuse',
	'mapePopulationStep', 'mapePopulationClamp', 'mapePopulationGrowth', 'mapeRebuildSettlements', 'landDisturbAround',
	'mapeStepMines', 'mapeStepFactories', 'mapeStepWorkshops',
	'economyStep',
	'mapeStepMoney', 'mapeParticleStep', 'mapeKernelSyncSites', 'mapeGoldUpdateFields', 'mapeGoldBill',
	'mapeKernelCaptureRevenue', 'mapeKernelAllocate', 'mapeGoldSettle', 'mapeGoldTransport',
	'mapeKernelSettleNotes', 'mapeKernelRedeemPass', 'mapeKernelFoldBankB', 'mapeGoldWriteInterface',
	'mapeWalletAddView', 'mapeGoldSyncActorBooks', 'mapeKernelWriteInterface',
];

function installWrappers() {
	for (const name of WRAPPED) wrap(name);
}

const WARM = Number(process.argv[2] || 200);
const TICKS = Number(process.argv[3] || 1000);

// Raw uninstrumented reference FIRST (wrappers on hot loops would falsify it),
// then install wrappers and take the instrumented window.
vm.runInThisContext(`
for (let w = 0; w < ${WARM}; w++) mapeStep(SIM_STEP_SEC);
const t0 = performance.now();
for (let t = 0; t < 400; t++) mapeStep(SIM_STEP_SEC);
globalThis.__rawMs = (performance.now() - t0) / 400;
`, { filename: 'measure.js' });

const rawMs = globalThis.__rawMs;
installWrappers();
vm.runInThisContext(`for (let w = 0; w < ${WARM}; w++) mapeStep(SIM_STEP_SEC);`, { filename: 'warm.js' });
for (const entry of T.values()) { entry.self = 0; entry.calls = 0; }

const win0 = performance.now();
for (let t = 0; t < TICKS; t++) vm.runInThisContext('mapeStep(SIM_STEP_SEC);', { filename: 'tick.js' });
const wrappedMs = (performance.now() - win0) / TICKS;

// Report
const total = T.get('mapeStep').self;
const rows = [...T.entries()].filter(([k, v]) => v.calls > 0 && k !== 'mapeStep')
	.map(([k, v]) => ({ name: k, us: v.self * 1000 / TICKS, calls: v.calls / TICKS }))
	.sort((a, b) => b.us - a.us);
console.log('raw_ms_per_tick=' + rawMs.toFixed(3) + '  instrumented=' + wrappedMs.toFixed(3) + '  overhead=' + ((wrappedMs / rawMs - 1) * 100).toFixed(1) + '%');
console.log('---- exclusive us/tick (share of instrumented tick) ----');
const sum = rows.reduce((a, r) => a + r.us, 0);
for (const r of rows) {
	console.log(r.name.padEnd(24) + r.us.toFixed(1).padStart(7) + ' us  ' + (100 * r.us / sum).toFixed(1).padStart(5) + '%  x' + (r.calls < 10 ? r.calls.toFixed(2) : r.calls.toFixed(0)));
}
console.log('attributed ' + sum.toFixed(1) + ' us of ' + (total * 1000).toFixed(1) + ' us');

// Wallet (E.4) marginal cost: median of 5 windows with the wallet passes stubbed to no-ops.
// Ledger invariants break under the stub — this is a cost measurement, not a playable state.
if (process.argv[4] === 'nowallet') {
	const stubs = new Map();
	for (const name of ['mapeWalletShift', 'mapeWalletHandOff', 'mapeWalletTire', 'mapeWalletDiffuse', 'mapeWalletBank', 'mapeWalletSweep', 'mapeWalletDeliver', 'mapeWalletRemit', 'mapeWalletAddView']) {
		stubs.set(name, globalThis[name]);
		globalThis[name] = function () {};
	}
	vm.runInThisContext(`for (let w = 0; w < ${WARM}; w++) mapeStep(SIM_STEP_SEC);`, { filename: 'warm.js' });
	const off = [];
	for (let k = 0; k < 5; k++) {
		const t = performance.now();
		vm.runInThisContext(`for (let t = 0; t < 400; t++) mapeStep(SIM_STEP_SEC);`, { filename: 'm.js' });
		off.push((performance.now() - t) / 400);
	}
	off.sort((a, b) => a - b);
	for (const [name, fn] of stubs) globalThis[name] = fn;
	console.log('wallets_off_median_ms=' + off[2].toFixed(3) + '  wallet_delta_ms=' + (rawMs - off[2]).toFixed(3));
}
