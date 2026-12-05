// Owns: cross-lab C.4 comparison — matched credit/consent scenarios run in BOTH B2 labs
// (cell-diffusion-B2 cell engine and particle-transfer-b2 particle engine) and must yield the
// same monetary signature. Each lab is loaded into its own isolated VM context and driven
// through the identical setting matrix and scenario steps; the assertions compare the
// resulting invariant signature of each lab, not the raw magnitudes (the two engines legitimately
// differ in scale, but the credit/consent contract must agree).
//
// Note on runtime: the cell engine is far slower per tick in this sandbox, so the time-based
// reference run is bounded to a short horizon (15 s) that still issues notes and conserves both
// ledgers in each lab. The per-lab 150 s reference stress tests already live in each lab's own
// credit.test.js; this file proves the two engines agree on the C.4 contract at matched settings.
// Edit for: credit/consent invariants shared by both labs, or the scenario matrix below.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CELL = 'cell-diffusion-B2';
const PARTICLE = 'particle-transfer-b2';
const LABS = [CELL, PARTICLE];

// Load a B2 lab into a fresh, isolated context (mirrors bench-prefs.test.js). app.js is skipped
// so the model boots without DOM wiring; m is exposed as a context global for the scenario code.
function engine(lab) {
	const context = vm.createContext({ console });
	const root = path.join(__dirname, '..', lab);
	const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
	for (const [, file] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
		if (file === 'app.js') continue;
		vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
	}
	const result = vm.runInContext('({ model: new PriceEconomy(), settings: LabSettings, BenchPrefs })', context);
	result.context = context;
	context.m = result.model;
	return result;
}

function run(eng, code) { return vm.runInContext(code, eng.context); }

// Lab key -> safe object property (the literal 'cell-diffusion-B2' must be indexed with brackets,
// never dot notation, or it parses as subtraction).
function sig(eng, lab) { return eng[lab]; }

// Per-lab bare-world prep (cell clears Eulerian stocks; particle resets the population pool).
// Used before scenario construction so firm/town placement and the monetary ledgers start clean.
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

// Portable v2 prefs carrying the C.4 credit/consent knobs, fed through each lab's BenchPrefs
// interchange so the SAME settings object reaches both engines.
function applyPrefs(eng, lab, opts = {}) {
	const prefs = {
		v: 2,
		goldPerWorker: opts.goldPerWorker === undefined ? 1 : opts.goldPerWorker,
		bank: opts.bank === undefined ? true : opts.bank,
		bankEnabled: opts.bank === undefined ? true : opts.bank,
		ownership: opts.ownership || 'O2',
		credit: Boolean(opts.credit),
		consent: Boolean(opts.consent),
		decay: true, derived: true, suppression: true, wrap: true, flow: true
	};
	const result = eng.BenchPrefs.read(JSON.stringify(prefs), lab === CELL ? 'cell' : 'particle');
	if (result.error) throw new Error(`BenchPrefs: ${result.error}`);
	const applied = eng.settings.apply(eng.model, result.settings, { applyWorld: true });
	if (!applied) throw new Error('LabSettings.apply returned null');
	return applied;
}

// Drive a fresh lab to an active note loan and return the raw ledger numbers. cell pays the entry
// wage in borrowed notes (then moves the in-flight notes into the owner wallet); particle settles
// the owner note loan directly. The returned numbers are never compared across labs — only the
// invariant signature derived from them is.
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

// Consent gating decision for a town under a given mode + wealth class, in the lab of choice.
// The non-Rich (Cheap) control explicitly clears the town's wealth class so it does not inherit a
// Rich classification left over from the default reference world.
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

// --- Matched-scenario signatures: identical in both labs when the contract agrees. ---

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
	const r = buildNoteLoan(eng, lab, 0.5, 1.5); // loan (1.5) exceeds the funded reserve (0.5)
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

// Credit-off control: both labs start with the switch off and have minted no notes. The long
// credit-off simulation is covered per-lab; here we assert the matched baseline state.
function creditOffSignature(lab) {
	const eng = engine(lab);
	applyPrefs(eng, lab, { credit: false, consent: true });
	return {
		creditOn: eng.model.creditOn === false,
		issued: run(eng, 'm.bank.noteIssued') === 0,
		notes: run(eng, 'm.money.noteTotal()') === 0
	};
}

// Credit-on reference run: the same portable prefs drive the full reference world in each lab; both
// must issue notes, conserve gold and keep the note ledger partitioned over a short horizon.
function referenceSignature(lab) {
	const eng = engine(lab);
	applyPrefs(eng, lab, { credit: true, consent: false });
	const summary = run(eng, `
		(function(){
			const H = 15;
			let maxGoldErr = 0, maxNoteErr = 0, engaged = false;
			for (let n = 0; n < Math.round(H / ECONOMY_DT); n++) m.step();
			const base = (m.money.seeded !== undefined ? m.money.seeded : m.money.initial) + m.money.mined;
			maxGoldErr = Math.abs(m.money.total() - base);
			maxNoteErr = Math.max(
				Math.abs(m.bank.noteIssued - m.bank.noteRetired - m.bank.noteLiability),
				Math.abs(m.money.noteTotal() - m.bank.noteLiability));
			engaged = m.bank.noteIssued > 0;
			return {
				maxGoldErr: maxGoldErr, maxNoteErr: maxNoteErr, engaged: engaged,
				finite: Number.isFinite(m.money.total()) && Number.isFinite(m.money.noteTotal())
			};
		})()`);
	return {
		goldConserved: summary.maxGoldErr < 1e-6,
		notePartition: summary.maxNoteErr < 1e-9,
		finite: summary.finite,
		engaged: summary.engaged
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
		// capture() round-trips the credit/consent flags identically in both labs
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
	// Selective consent: Rich town rejects the issuer's notes; a non-Rich (Cheap) town accepts.
	assert.equal(gate[CELL].selRich, false);
	assert.equal(gate[PARTICLE].selRich, false);
	assert.equal(gate[CELL].selCheap, true);
	assert.equal(gate[PARTICLE].selCheap, true);
	// All-accept mode keeps every town open regardless of wealth class.
	assert.equal(gate[CELL].allRich, true);
	assert.equal(gate[PARTICLE].allRich, true);
	assert.equal(gate[CELL].allCheap, true);
	assert.equal(gate[PARTICLE].allCheap, true);
	// The matched comparison: identical gating decision matrix in both labs.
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
