// Owns: flat SoA paper-note ledger for up to two issuers (CURRENCY_CAP = 2) and per-town note consent for the cell lab.
// Edit for: note consent mode, west/east issuer split, town stamping, note conservation totals and M.5 Rich-town gold preference.
'use strict';

const CURRENCY_CAP = 2;
const CONSENT_ALL = 0;
const CONSENT_SELECTIVE = 1;

// Cell workers are aggregated fields, not individuals: the note holders are town purses, firm owners and the
// resident/carried wallet fields owned by money.js (read through model.money for the conservation totals).
class Currencies {
	constructor(model) {
		this.model = model;
		this.count = 0;
		this.consentMode = CONSENT_ALL;
		this.names = new Array(CURRENCY_CAP).fill('');
		this.issued = new Float64Array(CURRENCY_CAP);
		this.retired = new Float64Array(CURRENCY_CAP);
		this.bankHeld = new Float64Array(CURRENCY_CAP);
		this.transport = new Float64Array(CURRENCY_CAP);
		this.custody = new Float64Array(CURRENCY_CAP);
		this.townNotes = Array.from({ length: CURRENCY_CAP }, () => new Float64Array(ECONOMY_SIZE));
		this.ownerNotes = Array.from({ length: CURRENCY_CAP }, () => new Float64Array(OWNER_CAP));
		this.accept = Array.from({ length: CURRENCY_CAP }, () => new Uint8Array(ECONOMY_SIZE));
		this.charter('Bank A');
	}

	reset() {
		this.count = 0;
		this.names.fill('');
		this.issued.fill(0);
		this.retired.fill(0);
		this.bankHeld.fill(0);
		this.transport.fill(0);
		this.custody.fill(0);
		for (let k = 0; k < CURRENCY_CAP; k++) {
			this.townNotes[k].fill(0);
			this.ownerNotes[k].fill(0);
			this.accept[k].fill(0);
		}
		this.charter('Bank A');
		this.stampAllTowns();
	}

	charter(name) {
		if (this.count >= CURRENCY_CAP) return -1;
		const k = this.count++;
		this.names[k] = name || `Bank ${k + 1}`;
		const actors = this.model.actors;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] === ECONOMY_TOWN) this.accept[k][i] = 1;
		}
		return k;
	}

	stampTown(cell) {
		for (let k = 0; k < this.count; k++) this.accept[k][cell] = 1;
	}

	unstampTown(cell) {
		for (let k = 0; k < CURRENCY_CAP; k++) this.accept[k][cell] = 0;
	}

	// An erased town's note purse is stranded: its notes are still a live bank liability and move to
	// note custody, and the town stops accepting paper until it is re-stamped.
	releaseTown(cell) {
		if (cell < 0 || cell >= ECONOMY_SIZE) return;
		for (let k = 0; k < CURRENCY_CAP; k++) {
			this.custody[k] += this.townNotes[k][cell];
			this.townNotes[k][cell] = 0;
		}
		this.unstampTown(cell);
	}

	stampAllTowns() {
		const actors = this.model.actors;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] === ECONOMY_TOWN) this.stampTown(i);
			else this.unstampTown(i);
		}
	}

	setConsentMode(mode) {
		this.consentMode = mode ? CONSENT_SELECTIVE : CONSENT_ALL;
	}

	setTownAccept(k, cell, accepts) {
		if (k < 0 || k >= this.count || cell < 0 || cell >= ECONOMY_SIZE) return;
		this.accept[k][cell] = accepts ? 1 : 0;
	}

	// M.5 consent: Rich towns reject notes in selective mode; with two issuers, selective non-Rich towns split
	// west (Bank A) / east (Bank B); a suspended issuer loses acceptance everywhere (matches the particle lab).
	townAccepts(k, cell) {
		const m = this.model;
		if (k < 0 || k >= this.count || cell < 0 || cell >= ECONOMY_SIZE || m.actors[cell] !== ECONOMY_TOWN) return false;
		if (!this.accept[k][cell]) return false;
		const bank = m.banks[k];
		if (this.consentMode === CONSENT_SELECTIVE) {
			if (m.wealthClass[cell] === WEALTH_RICH) return false;
			if (bank && bank.isSuspended()) return false;
			return this.count < 2 || ((cell % ECONOMY_WIDTH) >= (ECONOMY_WIDTH >> 1)) === (k === 1);
		}
		if (m.wealthClass[cell] === WEALTH_RICH && bank && bank.isSuspended()) return false;
		return true;
	}

	townAcceptsNotes(cell) {
		return this.townAccepts(0, cell) || (this.count > 1 && this.townAccepts(1, cell));
	}

	// Live bank books are the source of truth for issuance; note custody lives in `custody[k]` itself.
	syncPrimary() {
		const banks = this.model.banks;
		if (!banks) return;
		for (let k = 0; k < CURRENCY_CAP; k++) {
			if (!banks[k]) continue;
			this.issued[k] = banks[k].noteIssued;
			this.retired[k] = banks[k].noteRetired;
		}
	}

	townSpendableNotes(cell) {
		let sum = 0;
		for (let k = 0; k < this.count; k++) if (this.townAccepts(k, cell)) sum += this.townNotes[k][cell];
		return sum;
	}

	// Every outstanding note of all issuers: town purses, owner wallets, resident/carried/till/stream fields and custody.
	allPublicNotes() {
		let sum = 0;
		for (let k = 0; k < this.count; k++) sum += this.publicNotes(k);
		return sum;
	}

	publicNotes(k) {
		if (k < 0 || k >= this.count) return 0;
		let sum = this.transport[k] + this.custody[k];
		const tNotes = this.townNotes[k], oNotes = this.ownerNotes[k];
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += tNotes[i];
		const oCount = this.model.owners ? this.model.owners.count : 0;
		for (let o = 1; o < oCount; o++) sum += oNotes[o];
		const money = this.model.money;
		if (money) sum += money.walletNotes(k);
		return sum;
	}

	outstanding(k) {
		if (k < 0 || k >= this.count) return 0;
		this.syncPrimary();
		return this.issued[k] - this.retired[k];
	}

	drift(k) {
		if (k < 0 || k >= this.count) return 0;
		return this.outstanding(k) - (this.publicNotes(k) + this.bankHeld[k]);
	}
}

if (typeof module === 'object') module.exports = { Currencies, CURRENCY_CAP, CONSENT_ALL, CONSENT_SELECTIVE };
