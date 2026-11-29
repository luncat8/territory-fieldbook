// Owns: flat SoA multi-issuer paper-note ledgers (CURRENCY_CAP = 2) and explicit per-town currency consent.
// Edit for: second-issuer note columns, selective Rich-town gold preference, M.5 suspension drop and note conservation checks.
'use strict';

const CURRENCY_CAP = 2;
const CONSENT_ALL = 0;
const CONSENT_SELECTIVE = 1;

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
		this.workerNotes = Array.from({ length: CURRENCY_CAP }, () => new Float64Array(MAX_WORKERS));
		this.ownerCap = typeof OWNER_CAP === 'number' ? OWNER_CAP : 64;
		this.ownerNotes = Array.from({ length: CURRENCY_CAP }, () => new Float64Array(this.ownerCap));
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
			this.workerNotes[k].fill(0);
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

	growOwners(nextCap) {
		if (nextCap <= this.ownerCap) return this.ownerNotes[0];
		for (let k = 0; k < CURRENCY_CAP; k++) {
			const next = new Float64Array(nextCap);
			next.set(this.ownerNotes[k]);
			this.ownerNotes[k] = next;
		}
		this.ownerCap = nextCap;
		return this.ownerNotes[0];
	}

	stampTown(cell) {
		for (let k = 0; k < this.count; k++) this.accept[k][cell] = 1;
	}

	unstampTown(cell) {
		for (let k = 0; k < CURRENCY_CAP; k++) this.accept[k][cell] = 0;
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

	// M.5 consent: Rich towns reject notes in selective mode and drop acceptance when the issuing bank suspends redemption.
	townAccepts(k, cell) {
		const m = this.model;
		if (k < 0 || k >= this.count || cell < 0 || cell >= ECONOMY_SIZE || m.actors[cell] !== ECONOMY_TOWN) return false;
		if (!this.accept[k][cell]) return false;
		if (m.wealthClass[cell] === WEALTH_RICH) {
			if (this.consentMode === CONSENT_SELECTIVE) return false;
			if (k === 0 && m.bank && m.bank.isSuspended()) return false;
		}
		return true;
	}

	syncPrimary() {
		const m = this.model;
		if (!m.money || !m.bank) return;
		this.issued[0] = m.bank.noteIssued;
		this.retired[0] = m.bank.noteRetired;
		this.transport[0] = m.money.noteTransport;
		this.custody[0] = m.money.noteCustody;
	}

	issueToOwner(k, o, amount) {
		if (k < 0 || k >= this.count || o <= 0 || amount <= 0) return 0;
		if (k === 0 && this.model.bank) {
			this.ownerNotes[0][o] += amount;
			this.model.bank.noteIssued += amount;
			this.model.bank.noteLiability += amount;
			this.syncPrimary();
			return amount;
		}
		this.ownerNotes[k][o] += amount;
		this.issued[k] += amount;
		return amount;
	}

	retireFromOwner(k, o, amount) {
		if (k < 0 || k >= this.count || o <= 0 || amount <= 0) return 0;
		const take = Math.min(amount, this.ownerNotes[k][o]);
		this.ownerNotes[k][o] -= take;
		if (k === 0 && this.model.bank) {
			this.model.bank.noteRetired += take;
			this.model.bank.noteLiability -= take;
			this.syncPrimary();
			return take;
		}
		this.retired[k] += take;
		return take;
	}

	ownerToWorker(k, o, w, amount) {
		if (k < 0 || k >= this.count || o <= 0 || w < 0 || amount <= 0) return 0;
		const take = Math.min(amount, this.ownerNotes[k][o]);
		this.ownerNotes[k][o] -= take;
		this.workerNotes[k][w] += take;
		return take;
	}

	workerToTown(k, w, cell, amount) {
		if (k < 0 || k >= this.count || w < 0 || amount <= 0 || !this.townAccepts(k, cell)) return 0;
		const take = Math.min(amount, this.workerNotes[k][w]);
		this.workerNotes[k][w] -= take;
		this.townNotes[k][cell] += take;
		return take;
	}

	splitWorker(parent, child) {
		for (let k = 1; k < this.count; k++) {
			const half = this.workerNotes[k][parent] / 2;
			this.workerNotes[k][child] = half;
			this.workerNotes[k][parent] = half;
		}
	}

	removeWorker(w, last) {
		for (let k = 1; k < CURRENCY_CAP; k++) {
			this.custody[k] += this.workerNotes[k][w];
			this.workerNotes[k][w] = this.workerNotes[k][last];
			this.workerNotes[k][last] = 0;
		}
	}

	releaseTown(cell) {
		for (let k = 1; k < CURRENCY_CAP; k++) {
			this.custody[k] += this.townNotes[k][cell];
			this.townNotes[k][cell] = 0;
		}
		this.unstampTown(cell);
	}

	publicNotes(k) {
		if (k < 0 || k >= this.count) return 0;
		if (k === 0) this.syncPrimary();
		const m = this.model;
		let sum = this.transport[k] + this.custody[k];
		const tNotes = this.townNotes[k], oNotes = this.ownerNotes[k], wNotes = this.workerNotes[k];
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += tNotes[i];
		const oCount = m.owners ? m.owners.count : 0;
		for (let o = 1; o < oCount; o++) sum += oNotes[o];
		const wCount = m.workers ? m.workers.count : 0;
		for (let w = 0; w < wCount; w++) sum += wNotes[w];
		return sum;
	}

	outstanding(k) {
		if (k < 0 || k >= this.count) return 0;
		if (k === 0) this.syncPrimary();
		return this.issued[k] - this.retired[k];
	}

	drift(k) {
		if (k < 0 || k >= this.count) return 0;
		return this.outstanding(k) - (this.publicNotes(k) + this.bankHeld[k]);
	}
}

if (typeof module === 'object') module.exports = { Currencies, CURRENCY_CAP, CONSENT_ALL, CONSENT_SELECTIVE };
