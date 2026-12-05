// Owns: matched C.4 credit/consent scenarios run in both B2 labs; each lab must yield the same invariant signature.
// Edit for: credit/consent invariants shared by both labs or the scenario matrix (raw magnitudes legitimately differ).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLab } = require('./lab-vm.js');

const CELL = 'cell-diffusion-B2';
const PARTICLE = 'particle-transfer-b2';
const LABS = [CELL, PARTICLE];

function engine(lab) {
	const { context, run } = loadLab(lab);
	const result = run('globalThis.m = new PriceEconomy(); ({ model: m, settings: LabSettings, BenchPrefs })');
	result.context = context;
	result.run = run;
	return result;
}

function run(eng, code) { return eng.run(code); }

function prepSnippet(lab) {
	if (lab === CELL) {
		return `
			for (const f of [...m.stocks, m.fresh, m.pop, m.rooms, m.labor, m.depleted]) f.fill(0);
			for (const f of m.flows) clearScratch(f);
			m.land.terrain.fill(TERRAIN_MEADOW);
			m.land.refresh();
			m.money.reset();
			m.harvest.reset();
			m.workforce.resetResidents();`;
	}
	return `
		m.workers.reset();
		m.workerLife.reset();
		m.money.reset();
		m.goodsPool.reset();
		m.rebuildCellView();`;
}

// The same portable prefs object passes through each lab's BenchPrefs import, as the Copy/Import bench does.
function applyPrefs(eng, lab, opts = {}) {
	const prefs = {
		v: 2,
		goldPerWorker: opts.goldPerWorker === undefined ? 1 : opts.goldPerWorker,
		bank: opts.bank === undefined ? true : opts.bank,
		bankEnabled: opts.bank === undefined ? true : opts.bank,
		ownership: opts.ownership || 'O2',
		credit: Boolean(opts.credit),
		consent: Boolean(opts.consent),
		issuers: opts.issuers || 1,
		decay: true, derived: true, suppression: true, wrap: true, flow: true
	};
	const result = eng.BenchPrefs.read(JSON.stringify(prefs), lab === CELL ? 'cell' : 'particle');
	if (result.error) throw new Error(`BenchPrefs: ${result.error}`);
	const applied = eng.settings.apply(eng.model, result.settings, { applyWorld: true });
	if (!applied) throw new Error('LabSettings.apply returned null');
	return applied;
}

// Cell pays the entry wage in borrowed notes and parks the in-flight notes in the owner wallet;
// particle settles the owner note loan directly. Only signatures derived from the result are compared.
function buildNoteLoan(eng, lab, fund, entry) {
	const code = `
		(function(){
			for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i]) m.setActor(i, 0);
			${prepSnippet(lab)}
			m.creditOn = true;
			m.money.fundBank(${fund});
			const firm = economyIndex(10, 10);
			m.setActor(firm, ECONOMY_MINE);
			${lab === CELL
		? `m.labor[firm] = 1; m.priceCoal[firm] = 2;
			   const o = m.owners.ownerAt(firm);
			   const goldAtFund = m.money.total();
			   m.money.payOnEntry(firm, ${entry});
			   const goldAfter = m.money.total();
			   const wageNotes = m.laborFlow.notes[firm]; m.laborFlow.notes[firm] = 0;
			   m.owners.notes[o] += wageNotes;`
		: `const o = m.owners.ownerAt(firm);
			   const goldAtFund = m.money.total();
			   m.owners.reserve[o] = ${entry};
			   m.money.settleOwner(o);
			   const goldAfter = m.money.total();`}
			return {
				o: o, loan: m.owners.notes[o], goldAtFund: goldAtFund, goldAfter: goldAfter,
				noteIssued: m.bank.noteIssued, noteLoan: m.bank.noteLoan[o], lent: m.bank.lent,
				noteLiability: m.bank.noteLiability, noteRetired: m.bank.noteRetired, noteTotal: m.money.noteTotal()
			};
		})()`;
	return run(eng, code);
}

// The Cheap control clears the wealth class so it cannot inherit Rich from the default reference world.
function consentGate(eng, lab, selective, rich) {
	const code = `
		(function(){
			for (let i = 0; i < ECONOMY_SIZE; i++) if (m.actors[i]) m.setActor(i, 0);
			${prepSnippet(lab)}
			m.creditOn = true;
			m.currencies.setConsentMode(${selective ? 'CONSENT_SELECTIVE' : 'CONSENT_ALL'});
			m.currencies.charter('Bank A');
			const town = economyIndex(20, 20);
			m.setActor(town, ECONOMY_TOWN);
			m.currencies.stampTown(town);
			m.wealthClass[town] = ${rich ? 'WEALTH_RICH' : '0'};
			return m.currencies.townAccepts(0, town);
		})()`;
	return run(eng, code);
}

function noteLoanSignature(lab) {
	const eng = engine(lab);
	const r = buildNoteLoan(eng, lab, 10, 1.5);
	return {
		goldUnchanged: Math.abs(r.goldAfter - r.goldAtFund) < 1e-9,
		noteLoanBooked: r.noteLoan === 1,
		goldBooksUntouched: r.lent === 0,
		partition: Math.abs(r.noteIssued - r.noteRetired - r.noteLiability) < 1e-9
			&& Math.abs(r.noteTotal - r.noteLiability) < 1e-9
	};
}

function redemptionSignature(lab) {
	const eng = engine(lab);
	const r = buildNoteLoan(eng, lab, 0.5, 1.5);
	const o = r.o;
	const red = run(eng, `m.bank.redeemOwner(${o}, 999)`);
	const suspendedAfterRedeem = run(eng, 'm.bank.isSuspended()');
	run(eng, 'm.money.fundBank(10)');
	const suspendedAfterFund = run(eng, 'm.bank.isSuspended()');
	return {
		drainedToPar: Math.abs(red.fill - 0.5) < 1e-9,
		queued: red.queued > 0,
		suspended: suspendedAfterRedeem === true,
		resumed: suspendedAfterFund === false
	};
}

function creditOffSignature(lab) {
	const eng = engine(lab);
	applyPrefs(eng, lab, { credit: false, consent: true });
	return {
		creditOn: eng.model.creditOn === false,
		issued: run(eng, 'm.bank.noteIssued') === 0,
		notes: run(eng, 'm.money.noteTotal()') === 0
	};
}

// 15 s keeps the slower cell engine affordable; each lab's credit.test.js holds the 150 s stress run.
function referenceSignature(lab) {
	const eng = engine(lab);
	applyPrefs(eng, lab, { credit: true, consent: false });
	const summary = run(eng, `
		(function(){
			for (let n = 0; n < Math.round(15 / ECONOMY_DT); n++) m.step();
			const base = (m.money.seeded !== undefined ? m.money.seeded : m.money.initial) + m.money.mined;
			return {
				goldErr: Math.abs(m.money.total() - base),
				noteErr: Math.max(
					Math.abs(m.bank.noteIssued - m.bank.noteRetired - m.bank.noteLiability),
					Math.abs(m.money.noteTotal() - m.bank.noteLiability)),
				engaged: m.bank.noteIssued > 0,
				finite: Number.isFinite(m.money.total()) && Number.isFinite(m.money.noteTotal())
			};
		})()`);
	return {
		goldConserved: summary.goldErr < 1e-6,
		notePartition: summary.noteErr < 1e-9,
		finite: summary.finite,
		engaged: summary.engaged
	};
}

// Two issuers (C.5): even charter split, odd owners on Bank B, and a short credit-on run in which credit engages
// and each issuer's ledger partitions on its own. Which bank lends first is lab timing, so only `engaged` is shared.
function twoIssuerSignature(lab) {
	const eng = engine(lab);
	applyPrefs(eng, lab, { credit: true, issuers: 2 });
	const bankFor = lab === CELL ? 'o => m.bankFor(o)' : 'o => m.money.bankForOwner(o)';
	const summary = run(eng, `
		(function(){
			const bankFor = ${bankFor};
			const start = { split: Math.abs(m.bank.reserve - m.bankB.reserve) < 1e-9 && m.bank.reserve > 0,
				odd: bankFor(3) === m.bankB && bankFor(2) === m.bank, count: m.currencies.count };
			for (let n = 0; n < Math.round(15 / ECONOMY_DT); n++) m.step();
			const base = (m.money.seeded !== undefined ? m.money.seeded : m.money.initial) + m.money.mined;
			const ledger = b => Math.abs(b.noteIssued - b.noteRetired - b.noteLiability);
			return { ...start,
				goldErr: Math.abs(m.money.total() - base),
				noteErr: Math.max(ledger(m.bank), ledger(m.bankB),
					Math.abs(m.money.noteTotal() - m.bank.noteLiability - m.bankB.noteLiability)),
				engaged: m.bank.noteIssued + m.bankB.noteIssued > 0 };
		})()`);
	return {
		count: summary.count, evenSplit: summary.split, oddOwnersOnB: summary.odd,
		goldConserved: summary.goldErr < 1e-6, notePartition: summary.noteErr < 1e-9, engaged: summary.engaged
	};
}

test('matched credit/consent prefs map to the same engine state in both B2 labs', () => {
	const matrix = [[false, false], [false, true], [true, false], [true, true]];
	for (const [credit, consent] of matrix) {
		const cell = engine(CELL);
		const particle = engine(PARTICLE);
		applyPrefs(cell, CELL, { credit, consent });
		applyPrefs(particle, PARTICLE, { credit, consent });
		const expectMode = consent ? run(cell, 'CONSENT_SELECTIVE') : run(cell, 'CONSENT_ALL');
		assert.equal(cell.model.creditOn, credit, `cell creditOn for [${credit},${consent}]`);
		assert.equal(particle.model.creditOn, credit, `particle creditOn for [${credit},${consent}]`);
		assert.equal(cell.model.currencies.consentMode, expectMode, `cell consentMode for [${credit},${consent}]`);
		assert.equal(particle.model.currencies.consentMode, expectMode, `particle consentMode for [${credit},${consent}]`);
		assert.equal(cell.settings.capture(cell.model).credit, credit);
		assert.equal(cell.settings.capture(cell.model).consent, consent);
		assert.equal(particle.settings.capture(particle.model).credit, credit);
		assert.equal(particle.settings.capture(particle.model).consent, consent);
	}
});

test('credit-off control: both labs start with the switch off and zero notes', () => {
	const cell = creditOffSignature(CELL);
	const particle = creditOffSignature(PARTICLE);
	assert.deepEqual(cell, particle, 'credit-off baseline must agree across both labs');
});

test('issuance adds notes, never gold: both labs agree on the note-loan invariants', () => {
	const cell = noteLoanSignature(CELL);
	const particle = noteLoanSignature(PARTICLE);
	assert.deepEqual(cell, particle, 'active note-loan signature must agree across both labs');
});

test('selective consent gate: both labs reject Rich towns and accept Cheap towns identically', () => {
	const gate = {};
	for (const lab of LABS) {
		gate[lab] = {
			selRich: consentGate(engine(lab), lab, true, true),
			selCheap: consentGate(engine(lab), lab, true, false),
			allRich: consentGate(engine(lab), lab, false, true),
			allCheap: consentGate(engine(lab), lab, false, false)
		};
	}
	assert.equal(gate[CELL].selRich, false);
	assert.equal(gate[PARTICLE].selRich, false);
	assert.equal(gate[CELL].selCheap, true);
	assert.equal(gate[PARTICLE].selCheap, true);
	assert.equal(gate[CELL].allRich, true);
	assert.equal(gate[PARTICLE].allRich, true);
	assert.equal(gate[CELL].allCheap, true);
	assert.equal(gate[PARTICLE].allCheap, true);
	assert.deepEqual(gate[CELL], gate[PARTICLE], 'consent gating matrix must agree across both labs');
});

test('redemption drains the reserve and suspends, then resumes when gold returns — both labs agree', () => {
	const cell = redemptionSignature(CELL);
	const particle = redemptionSignature(PARTICLE);
	assert.deepEqual(cell, particle, 'redemption/suspension signature must agree across both labs');
});

test('credit-on reference run: both labs conserve gold and partition notes and actually borrow', { timeout: 120000 }, () => {
	const cell = referenceSignature(CELL);
	const particle = referenceSignature(PARTICLE);
	assert.deepEqual(cell, particle, 'credit-on reference signature must agree across both labs');
});

test('two issuers: even charter split, odd owners on Bank B, credit engages and each ledger partitions — both labs agree', { timeout: 180000 }, () => {
	const cell = twoIssuerSignature(CELL);
	const particle = twoIssuerSignature(PARTICLE);
	assert.deepEqual(cell, particle, 'two-issuer signature must agree across both labs');
	assert.deepEqual(cell, { count: 2, evenSplit: true, oddOwnersOnB: true, goldConserved: true, notePartition: true, engaged: true });
});
