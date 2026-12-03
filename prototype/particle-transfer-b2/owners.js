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
		this.mode = 'O2';
		this.facilityOwner = new Int32Array(ECONOMY_SIZE);
		this.facilityId = new Int32Array(ECONOMY_SIZE);
		// Bank custody flag (plan T.4): a foreclosed site keeps its building and owner link for claim routing
		// but sits dormant — no hiring, no bids, no deliveries — until a funded buyer takes it over.
		this.bankOwned = new Uint8Array(ECONOMY_SIZE);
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
		if (this.model.bankB) this.model.bankB.allocate(cap);
	}

	reset() {
		this.facilityOwner.fill(OWNER_NONE);
		this.facilityId.fill(0);
		this.bankOwned.fill(0);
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

	notesOf(o) {
		return this.model.currencies ? this.model.currencies.ownerTotal(o) : this.notes[o];
	}

	// Owner injects personal wallet funds (notes-first, then gold) into paid-in firm capital without minting money.
	invest(o, amount) {
		const m = this.model, w = o > 0 && o < this.count ? m.workers.indexOfId(this.workerId[o]) : -1;
		if (w < 0 || amount <= 0) return 0;
		const cur = m.currencies;
		const wNotes = cur ? cur.workerTotal(w) : m.workers.notes[w];
		const paid = Math.min(amount, m.workers.gold[w] + wNotes);
		let noteLeft = Math.min(paid, wNotes);
		const goldPart = paid - noteLeft;
		const n0 = Math.min(noteLeft, m.workers.notes[w]);
		m.workers.notes[w] -= n0;
		this.notes[o] += n0;
		noteLeft -= n0;
		if (noteLeft > 0 && cur && cur.count > 1) {
			const n1 = Math.min(noteLeft, cur.workerNotes[1][w]);
			cur.workerNotes[1][w] -= n1;
			cur.ownerNotes[1][o] += n1;
		}
		m.workers.gold[w] -= goldPart;
		this.cash[o] += goldPart;
		this.capital[o] += paid;
		if (goldPart > 0 && m.tracker) m.tracker.expense(w, goldPart, m.workers.cell[w]);
		return paid;
	}

	// Transfers facility ownership to a buyer worker; prior wage claims and bank loans stay on the seller account.
	buyFacility(cell, buyerWorkerIdx, price = 0) {
		const m = this.model, seller = this.facilityOwner[cell];
		if (!seller || buyerWorkerIdx < 0 || buyerWorkerIdx >= m.workers.count || price < 0) return false;
		const buyer = this.mode === 'O1' ? this.create(m.workers.id[buyerWorkerIdx]) : this.ensureForWorker(m.workers.id[buyerWorkerIdx]);
		if (buyer === seller) return true;
		const cur = m.currencies;
		const bNotes = this.notesOf(buyer), wNotes = cur ? cur.workerTotal(buyerWorkerIdx) : m.workers.notes[buyerWorkerIdx];
		const bCash = this.cash[buyer] + bNotes;
		const wCash = m.workers.gold[buyerWorkerIdx] + wNotes;
		if (bCash + wCash + 1e-9 < price) return false;
		if (price > 0) {
			const fromAccount = Math.min(price, bCash);
			const accNotes = Math.min(fromAccount, bNotes);
			const accGold = fromAccount - accNotes;
			const fromWallet = price - fromAccount;
			const walNotes = Math.min(fromWallet, wNotes);
			const walGold = fromWallet - walNotes;
			const a0 = Math.min(accNotes, this.notes[buyer]);
			this.notes[buyer] -= a0;
			this.notes[seller] += a0;
			if (accNotes > a0 && cur && cur.count > 1) {
				cur.ownerNotes[1][buyer] -= accNotes - a0;
				cur.ownerNotes[1][seller] += accNotes - a0;
			}
			const w0 = Math.min(walNotes, m.workers.notes[buyerWorkerIdx]);
			m.workers.notes[buyerWorkerIdx] -= w0;
			this.notes[seller] += w0;
			if (walNotes > w0 && cur && cur.count > 1) {
				cur.workerNotes[1][buyerWorkerIdx] -= walNotes - w0;
				cur.ownerNotes[1][seller] += walNotes - w0;
			}
			this.cash[buyer] -= accGold;
			m.workers.gold[buyerWorkerIdx] -= walGold;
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
		this.bankOwned[cell] = 0;
	}

	// Moves a foreclosed facility into bank custody: the building, its stock and the owner's wage claims all
	// survive; the site only stops hiring, bidding and accepting deliveries until resold (plan T.4).
	seizeToBank(cell) {
		const o = this.facilityOwner[cell];
		if (o) this.facilities[o]--;
		this.bankOwned[cell] = 1;
	}

	// Resale: a funded buyer pays a liquidation price; proceeds first recover the foreclosed owner's unpaid
	// obligations (wage claims + bank loan) and the remainder is bank equity. Never mints or erases gold.
	sellFromBank(cell, buyerOwner, price) {
		const m = this.model, money = m.money, cur = m.currencies;
		const oldOwner = this.facilityOwner[cell];
		// A worker buyer funds the purchase from its account first, then injects wallet savings; a freshly
		// ensured buyer account is empty, so without the wallet top-up the sale can never clear (plan T.4).
		const account = this.cash[buyerOwner] + this.notesOf(buyerOwner);
		if (account < price) this.invest(buyerOwner, price - account);
		const pay = Math.min(price, this.cash[buyerOwner] + this.notesOf(buyerOwner));
		if (pay <= 0) return false;
		const notePaid = money.takeOwnerNotes(buyerOwner, pay);
		const goldPaid = pay - notePaid;
		this.cash[buyerOwner] = Math.max(0, this.cash[buyerOwner] - goldPaid);
		const bank = money.bankForOwner(oldOwner);
		const owedTotal = this.owed[oldOwner] + bank.principal[oldOwner];
		const toOwner = Math.min(pay, owedTotal);
		const toBank = pay - toOwner;
		// Creditor share lands in the old owner's account; the waterfall settles wage claims FIFO next step.
		const ownerNotes = Math.min(toOwner, notePaid);
		this.notes[oldOwner] += ownerNotes;
		if (ownerNotes > 0 && cur && cur.count > 1) cur.ownerNotes[1][oldOwner] += ownerNotes;
		this.cash[oldOwner] += toOwner - ownerNotes;
		bank.reserve += toBank;
		// Notes the creditors could not absorb retire against the bank's liability (same as redemption).
		const retiredNotes = notePaid - ownerNotes;
		if (retiredNotes > 0) {
			bank.noteLiability -= retiredNotes;
			bank.noteRetired += retiredNotes;
		}
		if (cur) cur.syncPrimary();
		this.attach(cell, buyerOwner);
		return true;
	}

	// The owner keeps cash, wage claims and debt; only the facility link ends.
	detach(cell) {
		const o = this.facilityOwner[cell];
		if (o) this.facilities[o]--;
		this.facilityOwner[cell] = OWNER_NONE;
		this.facilityId[cell] = 0;
		this.bankOwned[cell] = 0;
	}

	ownerAt(cell) {
		return this.facilityOwner[cell];
	}

	// Bounded per-facility share of the shared purse: a portfolio never bids its full cash at every site.
	// Includes held notes (M.4 F3) so a note-paying owner can still size wages and admission bids; gold-only
	// views use goldAt so the stock overlay never counts notes as gold.
	budgetAt(cell) {
		if (this.bankOwned[cell]) return 0;
		const o = this.facilityOwner[cell];
		return o ? (this.cash[o] + this.notesOf(o)) / Math.max(1, this.facilities[o]) : 0;
	}

	goldAt(cell) {
		if (this.bankOwned[cell]) return 0;
		const o = this.facilityOwner[cell];
		return o ? this.cash[o] / Math.max(1, this.facilities[o]) : 0;
	}

	owedAt(cell) {
		const o = this.facilityOwner[cell];
		return o ? this.owed[o] / Math.max(1, this.facilities[o]) : 0;
	}

	debtHeadroom(o) {
		const m = this.model, money = m.money;
		const bank = money ? money.bankForOwner(o) : m.bank;
		const scale = money ? money.unitScale() : 1;
		const capScale = money && money.initial + money.mined <= 0 && m.creditOn && !m.creditStop ? Math.max(1, scale) : scale;
		return Math.max(0, this.debtLimit[o] * capScale - bank.principal[o]);
	}

	totalCash() {
		let sum = 0;
		for (let o = 1; o < this.count; o++) sum += this.cash[o];
		return sum;
	}

	totalNotes() {
		if (this.model.currencies) return this.model.currencies.allOwnerNotes();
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
