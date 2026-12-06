// Owns: deterministic multi-seed M.8 controlled experiment matrix across all 7 Particle Transfer B2 policy axes.
// Edit for: seed list, tick horizon, per-axis configurations and summary table metrics.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'prototype', 'particle-transfer-b2');
const SCRIPTS = [
	'simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'currencies.js', 'banks.js',
	'goods.js', 'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js',
	'founding.js', 'track.js', 'diagnostics.js', 'settings.js'
];
for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(DIR, file), 'utf8'), { filename: file });

const SEEDS = [0, 1, 2];
const TICKS = Number(process.env.M8_TICKS) || 7200;

function walletGini(m) {
	const n = m.workers.count;
	if (n <= 1) return 0;
	const vals = new Float64Array(n);
	let sum = 0;
	for (let w = 0; w < n; w++) {
		const v = m.workers.gold[w] + m.money.workerNotes(w);
		vals[w] = v;
		sum += v;
	}
	if (sum <= 1e-12) return 0;
	vals.sort();
	let weighted = 0;
	for (let i = 0; i < n; i++) weighted += (2 * (i + 1) - n - 1) * vals[i];
	return weighted / (n * sum);
}

function runOne(cfg, seed) {
	const m = new PriceEconomy();
	m.scenario.seed = seed;
	m.scenario.goldPerWorker = cfg.gpw;
	if (cfg.shares) m.scenario.shares = cfg.shares;
	m.owners.mode = cfg.own || 'O2';
	m.goodsPool.depotMode = cfg.depot || 'D1';
	m.bankEnabled = cfg.bank !== false;
	m.bankCharter = cfg.charter || 'scenario';
	m.creditOn = Boolean(cfg.credit);
	m.issuerCount = cfg.issuers || 1;
	m.currencies.setConsentMode(cfg.selective ? CONSENT_SELECTIVE : CONSENT_ALL);
	m.reset();
	m.money.transportPreset = cfg.transport || 'T0';
	m.goodsPool.depotMode = cfg.depot || 'D1';
	// Lender characters (plan M.4/M.9): set after reset so both issuers lend at the declared rate/cover.
	if (cfg.strats) m.setBankStrategies(cfg.strats);
	if (cfg.closed) {
		for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i] === ECONOMY_GOLD) m.setActor(i, 0);
	}
	let suspTicks = 0, peakNotes = 0, peakPool = 0;
	for (let t = 0; t < TICKS; t++) {
		m.step();
		const b2 = m.bankB;
		const notesNow = m.bank.noteLiability + (b2 ? b2.noteLiability : 0);
		if (notesNow > peakNotes) peakNotes = notesNow;
		if (m.goodsPool.count > peakPool) peakPool = m.goodsPool.count;
		if (m.bank.isSuspended() || (b2 && b2.isSuspended())) suspTicks++;
	}
	const b2 = m.bankB;
	const banks = [m.bank];
	if (b2) banks.push(b2);
	const goldDrift = Math.abs(m.money.total() - (m.money.initial + m.money.mined));
	const noteDrift = Math.max(Math.abs(m.currencies.drift(0)), m.currencies.count > 1 ? Math.abs(m.currencies.drift(1)) : 0);
	if (goldDrift > 1e-8 || noteDrift > 1e-8) {
		throw new Error(`Conservation drift in ${cfg.id} seed ${seed}: gold=${goldDrift} note=${noteDrift}`);
	}
	let spoiled = 0;
	for (const k of GOODS_ITEMS) spoiled += m.goodsPool.spoiled[k];
	const goldTotal = m.money.total();
	return {
		coal: m.producedCoal,
		goods: m.producedGoods,
		eaten: m.consumedGoods,
		food: m.producedFood,
		foodEaten: m.consumedFood,
		wood: m.producedWood,
		labor: m.workedLabor,
		pop: m.workers.count,
		births: m.workers.births,
		deaths: m.workerLife.deaths,
		founded: m.founding.founded,
		closed: m.founding.closed,
		spoiled,
		writtenDown: m.goodsPool.totalWrittenDown(),
		peakPool,
		loans: m.bank.loans + (b2 ? b2.loans : 0),
		defaults: m.bank.defaults + (b2 ? b2.defaults : 0),
		refusals: m.bank.refusals + (b2 ? b2.refusals : 0),
		issued: m.bank.noteIssued + (b2 ? b2.noteIssued : 0),
		retired: m.bank.noteRetired + (b2 ? b2.noteRetired : 0),
		peakNotes,
		suspShare: suspTicks / TICKS,
		townShare: goldTotal > 1e-9 ? m.money.townTotal() / goldTotal : 0,
		transportRetained: m.money.transport + m.money.noteTransport + (m.currencies.count > 1 ? m.currencies.transport[1] : 0),
		gini: walletGini(m),
		goldDrift,
		noteDrift,
		// Repaid-loan outcomes: fully cleared loans and gold principal retired (F1); circulation: notes
		// held outside the issuing bank (M.8 strategy axis reads these per character).
		cleared: m.bank.cleared + (b2 ? b2.cleared : 0),
		repaid: m.bank.repaid + (b2 ? b2.repaid : 0),
		writtenOff: m.bank.writtenOff + (b2 ? b2.writtenOff : 0),
		circ: Array.from({ length: m.currencies.count }, (_, k) => m.currencies.publicNotes(k)).reduce((a, b) => a + b, 0),
		perBank: banks.map(bank => ({
			strategy: bank.strategy,
			loans: bank.loans,
			cleared: bank.cleared,
			repaid: bank.repaid,
			writtenOff: bank.writtenOff,
			defaults: bank.defaults,
			refusals: bank.refusals,
			issued: bank.noteIssued,
			retired: bank.noteRetired,
			outstanding: bank.noteLiability,
			circ: m.currencies.publicNotes(bank.slot),
			interest: bank.interest,
			reserve: bank.reserve,
			suspShare: bank.isSuspended() ? 1 : 0
		}))
	};
}

function meanOf(runs, key) {
	let s = 0;
	for (let i = 0; i < runs.length; i++) s += runs[i][key];
	return s / runs.length;
}

const THIN_SHARES = { bank: 0.01, owners: 0.14, towns: 0.45, wallets: 0.4 };
const CONFIGS = [
	{ id: 'B_F1', label: '1g open · O2 D1 T0 F1 ALL 1-iss', gpw: 1 },
	{ id: 'O1_open', label: '1g open · O1 isolated owners', gpw: 1, own: 'O1' },
	{ id: 'O2_weak', label: '0.25g closed · O2 portfolio', gpw: 0.25, closed: true },
	{ id: 'O1_weak', label: '0.25g closed · O1 isolated', gpw: 0.25, closed: true, own: 'O1' },
	{ id: 'D0_open', label: '1g open · D0 speculative push', gpw: 1, depot: 'D0' },
	{ id: 'T1_open', label: '1g open · T1 carrier-retained', gpw: 1, transport: 'T1' },
	{ id: 'F0_open', label: '1g open · F0 owner capital only', gpw: 1, bank: false },
	{ id: 'F1_own', label: '1g open · F1 owner-chartered', gpw: 1, charter: 'owners' },
	{ id: 'F3_all', label: '1g open · F3 notes CONSENT_ALL', gpw: 1, credit: true },
	{ id: '0g_F0_cl', label: '0g closed · F0 moneyless forage', gpw: 0, closed: true, bank: false },
	{ id: '0g_F3_cl', label: '0g closed · F3 credit bootstrap', gpw: 0, closed: true, credit: true },
	{ id: '0g_F3_sel', label: '0g closed · F3 CONSENT_SELECTIVE', gpw: 0, closed: true, credit: true, selective: true },
	{ id: '1g_F1_cl', label: '1g closed · F1 gold baseline', gpw: 1, closed: true },
	{ id: 'F3_sel', label: '1g open · F3 CONSENT_SELECTIVE', gpw: 1, credit: true, selective: true },
	{ id: 'thin_1_all', label: '1% res closed · F3 1-iss ALL', gpw: 1, closed: true, credit: true, shares: THIN_SHARES },
	{ id: 'thin_1_sel', label: '1% res closed · F3 1-iss SEL', gpw: 1, closed: true, credit: true, selective: true, shares: THIN_SHARES },
	{ id: 'thin_2_sel', label: '1% res closed · F3 2-iss SEL', gpw: 1, closed: true, credit: true, selective: true, issuers: 2, shares: THIN_SHARES },
	{ id: '2iss_all', label: '1g open · F3 2-iss CONSENT_ALL', gpw: 1, credit: true, issuers: 2 },
	{ id: '2iss_sel', label: '1g open · F3 2-iss CONSENT_SEL', gpw: 1, credit: true, selective: true, issuers: 2 },
	// M.9 lender-character axis: same real economy and funding, one declared character per bank.
	// Single-issuer scenes isolate the character; pair scenes ship the distinct-by-default rule.
	{ id: 'strat_bold', label: '1g open · F3 bold only', gpw: 1, credit: true, strats: ['bold', 'steady'] },
	{ id: 'strat_steady', label: '1g open · F3 steady only', gpw: 1, credit: true, strats: ['steady', 'steady'] },
	{ id: 'strat_cautious', label: '1g open · F3 cautious only', gpw: 1, credit: true, strats: ['cautious', 'cautious'] },
	{ id: 'strat_b_s', label: '1g open · F3 2-iss bold+steady', gpw: 1, credit: true, issuers: 2, strats: ['bold', 'steady'] },
	{ id: 'strat_b_c', label: '1g open · F3 2-iss bold+cautious', gpw: 1, credit: true, issuers: 2, strats: ['bold', 'cautious'] },
	{ id: 'strat_s_c', label: '1g open · F3 2-iss steady+cautious', gpw: 1, credit: true, issuers: 2, strats: ['steady', 'cautious'] },
	{ id: '0g_bold', label: '0g closed · F3 bold bootstrap', gpw: 0, closed: true, credit: true, strats: ['bold', 'steady'] },
	{ id: '0g_steady', label: '0g closed · F3 steady bootstrap', gpw: 0, closed: true, credit: true, strats: ['steady', 'steady'] },
	{ id: '0g_cautious', label: '0g closed · F3 cautious bootstrap', gpw: 0, closed: true, credit: true, strats: ['cautious', 'cautious'] }
];

const filter = process.env.M8_ONLY ? new Set(process.env.M8_ONLY.split(',')) : null;
const activeConfigs = filter ? CONFIGS.filter(c => filter.has(c.id)) : CONFIGS;
const results = {};
for (const cfg of activeConfigs) {
	const runs = SEEDS.map(seed => runOne(cfg, seed));
	const agg = {};
	for (const k of Object.keys(runs[0])) if (k !== 'perBank') agg[k] = meanOf(runs, k);
	agg.maxGoldDrift = Math.max(...runs.map(r => r.goldDrift));
	agg.maxNoteDrift = Math.max(...runs.map(r => r.noteDrift));
	// Per-character means across seeds: the strategy axis reads each bank's own ledger, not the scene sum.
	agg.banks = cfg.strats ? cfg.strats.map((strat, slot) => {
		const row = { strategy: strat };
		for (const k of Object.keys(runs[0].perBank[slot])) if (k !== 'strategy') row[k] = meanOf(runs.map(r => ({ v: r.perBank[slot][k] })), 'v');
		return row;
	}) : null;
	results[cfg.id] = { cfg, agg };
}

const f = (v, d = 2) => v.toFixed(d);
console.log(`# M.8 Controlled Experiment Matrix (seeds=${SEEDS.join(',')}, ticks=${TICKS} = ${(TICKS * ECONOMY_DT).toFixed(0)}s)\n`);
console.log('| ID | Scenario | Coal | Goods | Eaten | Food | Wood | Labor | Pop(+B/-D) | Found/Cls | Spoil | WrDown | Loans/Def | Cleared/Repaid | Notes(Iss/Ret/Pk) | Circ | Susp% | Gini | Drift |');
console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const cfg of activeConfigs) {
	const a = results[cfg.id].agg;
	const drift = Math.max(a.maxGoldDrift, a.maxNoteDrift).toExponential(1);
	console.log(`| \`${cfg.id}\` | ${cfg.label} | ${f(a.coal, 1)} | ${f(a.goods, 1)} | ${f(a.eaten, 1)} | ${f(a.food, 1)} | ${f(a.wood, 1)} | ${f(a.labor, 1)} | ${f(a.pop, 1)}(+${f(a.births, 1)}/-${f(a.deaths, 1)}) | ${f(a.founded, 1)}/${f(a.closed, 1)} | ${f(a.spoiled, 2)} | ${f(a.writtenDown, 2)} | ${f(a.loans, 1)}/${f(a.defaults, 1)} | ${f(a.cleared, 1)}/${f(a.repaid, 1)} | ${f(a.issued, 1)}/${f(a.retired, 1)}/${f(a.peakNotes, 1)} | ${f(a.circ, 2)} | ${f(a.suspShare * 100, 1)}% | ${f(a.gini, 2)} | ${drift} |`);
}

// Per-bank rows for the lender-character axis: each strategy's own loan book and note circulation.
const stratConfigs = activeConfigs.filter(c => c.strats);
if (stratConfigs.length) {
	console.log(`\n# M.8 lender characters (per bank, mean of ${SEEDS.length} seeds)\n`);
	console.log('| ID | Slot | Character | Loans | Cleared | Repaid | WrOff | Defaults | Refusals | Notes(Iss/Ret) | Outstanding | Circ | Interest | Reserve | Susp |');
	console.log('|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
	for (const cfg of stratConfigs) {
		const a = results[cfg.id].agg;
		for (let slot = 0; slot < a.banks.length; slot++) {
			const b = a.banks[slot];
			console.log(`| \`${cfg.id}\` | ${slot} | ${b.strategy} | ${f(b.loans, 1)} | ${f(b.cleared, 1)} | ${f(b.repaid, 1)} | ${f(b.writtenOff, 1)} | ${f(b.defaults, 1)} | ${f(b.refusals, 1)} | ${f(b.issued, 1)}/${f(b.retired, 1)} | ${f(b.outstanding, 2)} | ${f(b.circ, 2)} | ${f(b.interest, 2)} | ${f(b.reserve, 2)} | ${f(b.suspShare * 100, 0)}% |`);
		}
	}
}
