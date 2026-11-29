// Owns: stable owner and facility identities — shared owner cash, paid-in capital, wage liabilities, facility mapping, budgets and debt limits.
// Edit for: owner capacity, per-facility budget split and the fixed debt-limit policy.
'use strict';

const OWNER_CAP = 64;
const OWNER_NONE = 0;
const OWNER_DEBT_LIMIT = 6;

// Per-owner SoA columns grow by copy; owner ids index every column, so ids stay stable across growth.
function growColumn(old, Type, cap) {
	const next = new Type(cap);
	if (old) next.set(old);
	return next;
}

// One registry serves both presets: isolated owners are simply one facility per owner (plan M.1a).
class OwnerRegistry {
	constructor(model) {
		this.model = model;
		this.facilityOwner = new Int32Array(ECONOMY_SIZE);
		this.facilityId = new Int32Array(ECONOMY_SIZE);
		this.allocate(OWNER_CAP);
	}

	allocate(cap) {
		this.cash = growColumn(this.cash, Float64Array, cap);
		this.capital = growColumn(this.capital, Float64Array, cap);
		this.owed = growColumn(this.owed, Float64Array, cap);
		// Note balances (plan M.4 F3): the bank's own notes held by the owner, separate from gold cash.
		this.notes = this.model.currencies ? this.model.currencies.growOwners(cap) : growColumn(this.notes, Float64Array, cap);
		this.workerId = growColumn(this.workerId, Int32Array, cap);
		this.facilities = growColumn(this.facilities, Int32Array, cap);
		this.debtLimit = growColumn(this.debtLimit, Float64Array, cap);
		this.reserve = growColumn(this.reserve, Float64Array, cap);
		this.extracts = growColumn(this.extracts, Uint8Array, cap);
		this.cap = cap;
		if (this.model.bank) this.model.bank.allocate(cap);
	}

	reset() {
		this.facilityOwner.fill(OWNER_NONE);
		this.facilityId.fill(0);
		for (const col of [this.cash, this.capital, this.owed, this.notes, this.workerId, this.facilities, this.debtLimit, this.reserve, this.extracts]) col.fill(0);
		this.count = 1;
		this.nextFacility = 0;
	}

	// Owner 0 is the "none" sentinel so an Int32Array default never names a real payee.
	create(workerId) {
		if (this.count >= this.cap) this.allocate(this.cap * 2);
		const o = this.count++;
		this.workerId[o] = workerId;
		this.debtLimit[o] = OWNER_DEBT_LIMIT;
		return o;
	}

	ownerOfWorker(workerId) {
		if (workerId < 0) return OWNER_NONE;
		for (let o = 1; o < this.count; o++) if (this.workerId[o] === workerId) return o;
		return OWNER_NONE;
	}

	ensureForWorker(workerId) {
		return this.ownerOfWorker(workerId) || this.create(workerId);
	}

	// Owner injects personal wallet funds (notes-first, then gold) into paid-in firm capital without minting money.
	invest(o, amount) {
		const m = this.model, w = o > 0 && o < this.count ? m.workers.indexOfId(this.workerId[o]) : -1;
		if (w < 0 || amount <= 0) return 0;
		const paid = Math.min(amount, m.workers.gold[w] + m.workers.notes[w]);
		const notePart = Math.min(paid, m.workers.notes[w]);
		const goldPart = paid - notePart;
		m.workers.notes[w] -= notePart;
		m.workers.gold[w] -= goldPart;
		this.notes[o] += notePart;
		this.cash[o] += goldPart;
		this.capital[o] += paid;
		if (goldPart > 0 && m.tracker) m.tracker.expense(w, goldPart, m.workers.cell[w]);
		return paid;
	}

	// Transfers facility ownership to a buyer worker; prior wage claims and bank loans stay on the seller account.
	buyFacility(cell, buyerWorkerIdx, price = 0) {
		const m = this.model, seller = this.facilityOwner[cell];
		if (!seller || buyerWorkerIdx < 0 || buyerWorkerIdx >= m.workers.count || price < 0) return false;
		const buyer = this.ensureForWorker(m.workers.id[buyerWorkerIdx]);
		if (buyer === seller) return true;
		const bCash = this.cash[buyer] + this.notes[buyer];
		const wCash = m.workers.gold[buyerWorkerIdx] + m.workers.notes[buyerWorkerIdx];
		if (bCash + wCash + 1e-9 < price) return false;
		if (price > 0) {
			const fromAccount = Math.min(price, bCash);
			const accNotes = Math.min(fromAccount, this.notes[buyer]);
			const accGold = fromAccount - accNotes;
			const fromWallet = price - fromAccount;
			const walNotes = Math.min(fromWallet, m.workers.notes[buyerWorkerIdx]);
			const walGold = fromWallet - walNotes;
			this.notes[buyer] -= accNotes;
			this.cash[buyer] -= accGold;
			m.workers.notes[buyerWorkerIdx] -= walNotes;
			m.workers.gold[buyerWorkerIdx] -= walGold;
			this.notes[seller] += accNotes + walNotes;
			this.cash[seller] += accGold + walGold;
			this.capital[buyer] += fromWallet;
			if (walGold > 0 && m.tracker) m.tracker.expense(buyerWorkerIdx, walGold, cell);
		}
		this.facilities[seller] = Math.max(0, this.facilities[seller] - 1);
		this.facilityOwner[cell] = buyer;
		this.facilities[buyer]++;
		return true;
	}

	attach(cell, o) {
		this.facilityOwner[cell] = o;
		this.facilityId[cell] = ++this.nextFacility;
		this.facilities[o]++;
	}

	// The owner keeps cash, wage claims and debt; only the facility link ends.
	detach(cell) {
		const o = this.facilityOwner[cell];
		if (o) this.facilities[o]--;
		this.facilityOwner[cell] = OWNER_NONE;
		this.facilityId[cell] = 0;
	}

	ownerAt(cell) {
		return this.facilityOwner[cell];
	}

	// Bounded per-facility share of the shared purse: a portfolio never bids its full cash at every site.
	// Includes held notes (M.4 F3) so a note-paying owner can still size wages and admission bids; gold-only
	// views use goldAt so the stock overlay never counts notes as gold.
	budgetAt(cell) {
		const o = this.facilityOwner[cell];
		return o ? (this.cash[o] + this.notes[o]) / Math.max(1, this.facilities[o]) : 0;
	}

	goldAt(cell) {
		const o = this.facilityOwner[cell];
		return o ? this.cash[o] / Math.max(1, this.facilities[o]) : 0;
	}

	owedAt(cell) {
		const o = this.facilityOwner[cell];
		return o ? this.owed[o] / Math.max(1, this.facilities[o]) : 0;
	}

	debtHeadroom(o) {
		const m = this.model, money = m.money;
		const scale = money ? money.unitScale() : 1;
		const capScale = money && money.initial + money.mined <= 0 && m.creditOn && !m.creditStop ? Math.max(1, scale) : scale;
		return Math.max(0, this.debtLimit[o] * capScale - m.bank.principal[o]);
	}

	totalCash() {
		let sum = 0;
		for (let o = 1; o < this.count; o++) sum += this.cash[o];
		return sum;
	}

	totalNotes() {
		let sum = 0;
		for (let o = 1; o < this.count; o++) sum += this.notes[o];
		return sum;
	}

	totalOwed() {
		let sum = 0;
		for (let o = 1; o < this.count; o++) sum += this.owed[o];
		return sum;
	}
}

if (typeof module === 'object') module.exports = { OwnerRegistry, growColumn, OWNER_NONE, OWNER_DEBT_LIMIT };
