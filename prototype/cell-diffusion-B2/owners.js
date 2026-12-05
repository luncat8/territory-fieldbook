// Owns: cell-firm owner accounts — O2 (reference firms per kind, later sites per kind×region) or O1 per-site owners.
// Edit for: ownership grouping, owner lifecycle on place/erase/reset and the shortfall signal used to pool cash.
'use strict';

const OWNERS_O1 = 1;
const OWNERS_O2 = 2;
const OWNER_REGION = 16;
const OWNER_REGIONS_X = Math.ceil(ECONOMY_WIDTH / OWNER_REGION);
const OWNER_REGIONS = OWNER_REGIONS_X * Math.ceil(ECONOMY_HEIGHT / OWNER_REGION);
const OWNER_CAP = ECONOMY_SIZE + 1;
// Per-owner debt cap in units of the live nominal scale.
const OWNER_DEBT_LIMIT = 6;

// Owner 0 is "none" (towns, empty cells). Cash is conserved gold; site tills stay in money.purse.
// Notes (plan M.4 F3) are each issuer's paper in the owner's per-issuer note wallets; `notes` aliases Bank A.
class CellOwners {
	constructor(model) {
		this.model = model;
		this.mode = OWNERS_O2;
		this.of = new Int32Array(ECONOMY_SIZE);
		this.byKey = new Int32Array(Math.max(ECONOMY_SIZE, (ECONOMY_GARDEN + 1) * (OWNER_REGIONS + 1)));
		this.cash = new Float64Array(OWNER_CAP);
		this.noteSlots = model.currencies.ownerNotes;
		this.notes = this.noteSlots[0];
		this.debtLimit = new Float64Array(OWNER_CAP);
		this.facilities = new Int32Array(OWNER_CAP);
		this.need = new Float64Array(OWNER_CAP);
		this.needPrev = new Float64Array(OWNER_CAP);
		this.reset();
	}

	reset() {
		this.of.fill(0);
		this.byKey.fill(0);
		this.cash.fill(0);
		this.facilities.fill(0);
		this.need.fill(0);
		this.needPrev.fill(0);
		this.count = 1;
	}

	// O2: firms already on the map at reset (the reference chain) form one company per kind.
	bindScene() {
		if (this.mode !== OWNERS_O2) return;
		const { actors } = this.model;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const kind = actors[i];
			if (kind && kind !== ECONOMY_TOWN) this.bindKey(i, kind);
		}
	}

	setMode(mode) {
		this.mode = mode === OWNERS_O1 ? OWNERS_O1 : OWNERS_O2;
	}

	keyFor(i, kind) {
		if (this.mode === OWNERS_O1) return i;
		const region = Math.floor(i / ECONOMY_WIDTH / OWNER_REGION) * OWNER_REGIONS_X + Math.floor((i % ECONOMY_WIDTH) / OWNER_REGION);
		return (ECONOMY_GARDEN + 1) + kind * OWNER_REGIONS + region;
	}

	// Lazily binds firm cells so scenario edits that write actors[] directly still get an owner.
	ownerAt(i) {
		const o = this.of[i];
		if (o) return o;
		const kind = this.model.actors[i];
		return kind && kind !== ECONOMY_TOWN ? this.bind(i, kind) : 0;
	}

	bind(i, kind) {
		return this.bindKey(i, this.keyFor(i, kind));
	}

	bindKey(i, key) {
		let o = this.byKey[key];
		if (!o) {
			o = this.count++;
			this.byKey[key] = o;
			this.debtLimit[o] = OWNER_DEBT_LIMIT;
		}
		this.of[i] = o;
		this.facilities[o]++;
		return o;
	}

	// An erased last site settles debt from cash; any leftover becomes a custody estate, never vanished gold.
	// The owner's notes are stranded with the estate: they move to note custody, still a live bank liability.
	unbind(i) {
		const o = this.of[i];
		if (!o) return;
		this.of[i] = 0;
		if (--this.facilities[o] > 0) return;
		const m = this.model, bank = m.bankFor(o);
		this.cash[o] -= bank.service(o, this.cash[o]);
		bank.writeOff(o);
		m.money.custody += this.cash[o];
		this.cash[o] = 0;
		m.money.orphanNoteShare(this.noteSlots, o, 1);
	}

	// Per-site share of pooled owner funds (1 / facilities budget). Includes held notes so a note-paying
	// owner can still size wages and admission bids; gold-only views use cash directly.
	budget(o) {
		return o && this.facilities[o] > 0 ? (this.cash[o] + this.noteTotal(o)) / this.facilities[o] : 0;
	}

	noteTotal(o) {
		return this.noteSlots[0][o] + this.noteSlots[1][o];
	}

	// Remaining note-loan headroom: the per-owner debt cap in live units minus the open principal. A zero-gold
	// credit scene scales the cap up from 1 so note issuance is never starved by a vanished nominal unit.
	debtHeadroom(o) {
		const m = this.model, money = m.money;
		if (!o) return 0;
		const unit = money ? money.unit : 1;
		const goldSupply = money ? money.seeded + money.mined : 0;
		const capScale = money && goldSupply <= 0 && m.creditOn && !m.creditStop ? Math.max(1, unit) : unit;
		return Math.max(0, this.debtLimit[o] * capScale - m.bankFor(o).principal[o]);
	}

	totalNotes() {
		let sum = 0;
		for (let o = 1; o < this.count; o++) sum += this.noteTotal(o);
		return sum;
	}

	beginTick() {
		const prev = this.needPrev;
		this.needPrev = this.need;
		this.need = prev;
		this.need.fill(0, 0, this.count);
	}

	totalCash() {
		let sum = 0;
		for (let o = 1; o < this.count; o++) sum += this.cash[o];
		return sum;
	}
}

if (typeof module === 'object') module.exports = { CellOwners, OWNERS_O1, OWNERS_O2, OWNER_DEBT_LIMIT };
