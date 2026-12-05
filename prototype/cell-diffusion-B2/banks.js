// Owns: F1 gold / F3 credit-note bank for cell-firm owners — reserve funding, working-capital loans, interest,
// service, arrears, default, note issuance, redemption queue and suspension.
// Edit for: loan size, rate, term, grace, refusal rules and bank reserve seeding; never physical production or transport.
'use strict';

const BANK_SEED_SHARE = 0.1;
const LOAN_RATE = 0.002;
const LOAN_TERM_SECONDS = 90;
const LOAN_GRACE_SECONDS = 30;
const LOAN_COVER_SECONDS = 24;
const LOAN_MIN = 0.08;
const LOAN_RETRY_SECONDS = 5;
// Redemption queue: a small growable FIFO of uncovered note-redemption demand (one slot grows only when busy).
const REDEEM_QUEUE_CAP = 8;
const REDEEM_OWNER = 0;
const REDEEM_TOWN = 1;

// Lends existing reserve gold (F1) or — with the credit switch on — its own bounded notes matched by a loan
// asset (F3). Note expansion adds notes and never gold (plan M.4/M.7 P1). `slot` is the issuer's note column.
class CellBank {
	constructor(model, slot = 0) {
		this.model = model;
		this.slot = slot;
		this.enabled = true;
		// Chartered empty by default so the calibrated reference scene is unchanged; the bench preset funds BANK_SEED_SHARE.
		this.seedShare = 0;
		this.principal = new Float64Array(OWNER_CAP);
		this.interestDue = new Float64Array(OWNER_CAP);
		this.age = new Float64Array(OWNER_CAP);
		this.overdue = new Float64Array(OWNER_CAP);
		this.retryAt = new Float64Array(OWNER_CAP);
		this.refusalCool = new Float64Array(OWNER_CAP);
		this.defaulted = new Uint8Array(OWNER_CAP);
		// 1 while the owner's outstanding loan was originated in the bank's own notes (F3).
		this.noteLoan = new Uint8Array(OWNER_CAP);
		this.qKind = new Uint8Array(REDEEM_QUEUE_CAP);
		this.qRef = new Int32Array(REDEEM_QUEUE_CAP);
		this.qAmt = new Float64Array(REDEEM_QUEUE_CAP);
		this.qCap = REDEEM_QUEUE_CAP;
		this.qCount = 0;
		this.reset();
	}

	reset() {
		for (const col of [this.principal, this.interestDue, this.age, this.overdue, this.retryAt, this.refusalCool, this.defaulted, this.noteLoan]) col.fill(0);
		this.reserve = this.capital = 0;
		this.lent = this.repaid = this.interest = this.goldInterest = this.noteInterest = this.writtenOff = 0;
		this.loans = this.cleared = this.defaults = this.refusals = 0;
		this.noteLiability = this.noteIssued = this.noteRetired = 0;
		this.qCount = 0;
	}

	fund(amount) {
		if (amount <= 0) return;
		this.reserve += amount;
		this.capital += amount;
		this.drainQueue();
	}

	eps() {
		const money = this.model.money;
		const base = money ? money.seeded + money.mined : this.capital;
		return Math.max(1e-12, this.capital > 0 ? this.capital * 1e-12 : base * 1e-12);
	}

	debt(o) {
		return this.principal[o] + this.interestDue[o];
	}

	loanAssets() {
		let sum = 0;
		for (let o = 1; o < this.model.owners.count; o++) sum += this.principal[o];
		return sum;
	}

	// Own notes are liabilities until returned; loan origination matches the asset and the liability without
	// changing equity, so equity === capital + interest - writtenOff holds with notes outstanding.
	equity() {
		return this.reserve + this.loanAssets() - this.noteLiability;
	}

	// Working capital for one owner: the shortfall plus LOAN_COVER_SECONDS of site operating cost. F1 lends
	// existing reserve gold only (zero minting); F3 issues the bank's own notes, never reserve-bounded.
	request(o, shortfall, costRate) {
		if (!this.enabled || !o) return 0;
		const now = this.model.ticks * ECONOMY_DT;
		if (this.principal[o] > 1e-12 || now < this.retryAt[o]) return 0;
		if (this.defaulted[o]) {
			this.refusals++;
			this.retryAt[o] = now + LOAN_RETRY_SECONDS;
			return 0;
		}
		const useNotes = this.model.creditOn && !this.model.creditStop;
		if (useNotes && this.isSuspended()) {
			if (now >= this.refusalCool[o]) {
				this.refusals++;
				this.refusalCool[o] = now + LOAN_RETRY_SECONDS;
			}
			return 0;
		}
		const unit = this.model.derived ? this.model.money.unit : 1;
		const size = Math.max(LOAN_MIN * unit, shortfall + costRate * LOAN_COVER_SECONDS);
		if (size <= 1e-12) return 0;
		if (useNotes) {
			const headroom = this.model.owners.debtHeadroom(o);
			if (headroom <= 1e-12) return 0;
			const amount = Math.min(size, headroom);
			this.model.owners.noteSlots[this.slot][o] += amount;
			this.noteLiability += amount;
			this.noteIssued += amount;
			this.principal[o] = amount;
			this.age[o] = this.overdue[o] = 0;
			this.noteLoan[o] = 1;
			this.loans++;
			if (this.model.currencies) this.model.currencies.syncPrimary();
			return amount;
		}
		if (this.reserve <= 1e-12) return 0;
		const amount = Math.min(this.reserve, size);
		this.reserve -= amount;
		this.model.owners.cash[o] += amount;
		this.principal[o] = amount;
		this.age[o] = this.overdue[o] = 0;
		this.noteLoan[o] = 0;
		this.lent += amount;
		this.loans++;
		return amount;
	}

	// Pays interest before principal. `available` is the gold the caller offers (the owner's pooled cash
	// from step, or a firm surplus from payFirmSurplus) — the caller deducts the returned gold leg itself,
	// so no gold is ever double-removed. A note loan retires the bank's own notes inside the bank first
	// (the borrower's own paper returning); the remainder is the gold leg handed to the reserve.
	service(o, available) {
		if (!o) return 0;
		const eps = this.eps();
		if (this.principal[o] <= eps) return 0;
		const owners = this.model.owners;
		this.interestDue[o] += this.principal[o] * LOAN_RATE * ECONOMY_DT;
		const oNotes = owners.noteSlots[this.slot];
		const noteAvail = this.noteLoan[o] ? Math.max(0, oNotes[o]) : 0;
		if (available <= 0 && noteAvail <= 0) return 0;
		const cashAvail = Math.max(0, available);
		const cap = Math.min(cashAvail + noteAvail, this.principal[o] + this.interestDue[o]);
		const toInterest = Math.min(cap, this.interestDue[o]);
		const toPrincipal = Math.min(cap - toInterest, this.principal[o]);
		const paid = toInterest + toPrincipal;
		if (paid <= 0) return 0;
		const notePaid = Math.min(paid, noteAvail);
		const goldPaid = paid - notePaid;
		if (notePaid > 0) {
			oNotes[o] -= notePaid;
			this.noteLiability -= notePaid;
			this.noteRetired += notePaid;
			this.noteInterest += Math.min(toInterest, notePaid);
			this.goldInterest += toInterest - Math.min(toInterest, notePaid);
		}
		this.reserve += goldPaid;
		this.interestDue[o] -= toInterest;
		this.principal[o] -= toPrincipal;
		this.interest += toInterest;
		if (!this.noteLoan[o]) this.repaid += toPrincipal;
		if (goldPaid > eps) this.drainQueue();
		if (this.principal[o] <= eps) {
			if (!this.noteLoan[o]) this.repaid += this.principal[o];
			this.principal[o] = this.interestDue[o] = 0;
			this.overdue[o] = this.age[o] = 0;
			this.noteLoan[o] = 0;
			this.cleared++;
		}
		if (this.model.currencies) this.model.currencies.syncPrimary();
		return goldPaid;
	}

	// Default writes down the loan asset only; the borrower's cash, its own notes and every other holder's
	// notes stay untouched — a run must not be able to erase circulating money (plan M.4). The default is
	// *counted* by the caller (step) so a direct write-off is not double-counted.
	writeOff(o) {
		if (this.principal[o] <= 0 && this.interestDue[o] <= 0) return;
		this.writtenOff += this.principal[o];
		this.principal[o] = this.interestDue[o] = this.age[o] = this.overdue[o] = 0;
		this.noteLoan[o] = 0;
		this.defaulted[o] = 1;
	}

	// Suspension triggers only on uncovered redemption demand (M.4/M.5), so a 0 g F3 economy can lend until
	// redemption fails.
	isSuspended() {
		return this.queuedNotes() > this.eps();
	}

	// The credit switch may only fall once every note is settled: no liability and no open note loan (M.3).
	notesSettled() {
		const eps = this.eps(), count = this.model.owners ? this.model.owners.count : 0;
		if (this.noteLiability > eps) return false;
		for (let o = 1; o < count; o++) if (this.noteLoan[o] && this.principal[o] > eps) return false;
		return true;
	}

	heldNotes(kind, ref) {
		if (kind === REDEEM_OWNER) return this.model.owners.noteSlots[this.slot][ref];
		return this.model.money.purseNotes[this.slot][ref];
	}

	takeNotes(kind, ref, amount) {
		if (kind === REDEEM_OWNER) this.model.owners.noteSlots[this.slot][ref] -= amount;
		else this.model.money.purseNotes[this.slot][ref] -= amount;
	}

	creditGold(kind, ref, amount) {
		if (kind === REDEEM_OWNER) this.model.owners.cash[ref] += amount;
		else this.model.money.purse[ref] += amount;
	}

	// Redemption window (M.4): holders swap notes for gold at par from the reserve. Uncovered demand queues
	// FIFO; once the reserve is empty the queue keeps the outstanding claim visible and new credit is suspended.
	redeem(kind, ref, amt) {
		const eps = this.eps();
		const held = this.heldNotes(kind, ref);
		const want = Math.min(amt, held);
		if (want <= eps) return { fill: 0, queued: 0 };
		const fill = Math.min(want, this.reserve);
		if (fill > eps) {
			this.takeNotes(kind, ref, fill);
			this.creditGold(kind, ref, fill);
			this.reserve -= fill;
			this.noteLiability -= fill;
			this.noteRetired += fill;
			if (this.model.currencies) this.model.currencies.syncPrimary();
		}
		const queued = want - fill;
		if (queued > eps) this.pushQueue(kind, ref, queued);
		return { fill, queued };
	}

	redeemOwner(o, amt) { return this.redeem(REDEEM_OWNER, o, amt); }
	redeemTown(i, amt) { return this.redeem(REDEEM_TOWN, i, amt); }

	hasQueuedOwner(o) {
		const eps = this.eps();
		for (let k = 0; k < this.qCount; k++) {
			if (this.qKind[k] === REDEEM_OWNER && this.qRef[k] === o && this.qAmt[k] > eps) return true;
		}
		return false;
	}

	pushQueue(kind, ref, amount) {
		if (this.qCount === this.qCap) this.growQueue();
		const k = this.qCount++;
		this.qKind[k] = kind;
		this.qRef[k] = ref;
		this.qAmt[k] = amount;
	}

	growQueue() {
		const cap = this.qCap * 2;
		const kind = new Uint8Array(cap), ref = new Int32Array(cap), amt = new Float64Array(cap);
		kind.set(this.qKind);
		ref.set(this.qRef);
		amt.set(this.qAmt);
		this.qKind = kind;
		this.qRef = ref;
		this.qAmt = amt;
		this.qCap = cap;
	}

	dropQueueAt(idx) {
		this.qCount--;
		for (let k = idx; k < this.qCount; k++) {
			this.qKind[k] = this.qKind[k + 1];
			this.qRef[k] = this.qRef[k + 1];
			this.qAmt[k] = this.qAmt[k + 1];
		}
	}

	popQueue() {
		this.dropQueueAt(0);
	}

	queuedNotes() {
		const eps = this.eps();
		let sum = 0, k = 0;
		while (k < this.qCount) {
			if (this.heldNotes(this.qKind[k], this.qRef[k]) <= eps || this.qAmt[k] <= eps) {
				this.dropQueueAt(k);
				continue;
			}
			sum += this.qAmt[k];
			k++;
		}
		return sum;
	}

	// Fills queued redemption demand from gold that returns to the reserve (fresh funding or gold debt
	// service). A holder who has since spent the notes voids that slice of the queue — the claim is the notes.
	drainQueue() {
		const eps = this.eps();
		while (this.qCount > 0 && this.reserve > eps) {
			const kind = this.qKind[0], ref = this.qRef[0];
			const held = this.heldNotes(kind, ref);
			if (held <= eps) {
				this.popQueue();
				continue;
			}
			const take = Math.min(this.qAmt[0], held, this.reserve);
			this.takeNotes(kind, ref, take);
			this.creditGold(kind, ref, take);
			this.reserve -= take;
			this.noteLiability -= take;
			this.noteRetired += take;
			this.qAmt[0] -= take;
			if (this.qAmt[0] <= eps) this.popQueue();
		}
		if (this.model.currencies) this.model.currencies.syncPrimary();
	}

	// Simple interest accrues on open loans; past term an owner's pooled funds service the debt each tick,
	// and arrears past the grace period default the owner (loss booked, no further loans).
	step() {
		const owners = this.model.owners, dt = ECONOMY_DT;
		for (let o = 1; o < owners.count; o++) {
			if (this.principal[o] <= 0) continue;
			this.interestDue[o] += this.principal[o] * LOAN_RATE * dt;
			this.age[o] += dt;
			if (this.age[o] <= LOAN_TERM_SECONDS) continue;
			owners.cash[o] -= this.service(o, owners.cash[o]);
			if (this.principal[o] <= 0) continue;
			this.overdue[o] += dt;
			if (this.overdue[o] > LOAN_GRACE_SECONDS) {
				this.writeOff(o);
				this.defaults++;
			}
		}
	}
}

if (typeof module === 'object') module.exports = { CellBank, BANK_SEED_SHARE, REDEEM_OWNER, REDEEM_TOWN };
