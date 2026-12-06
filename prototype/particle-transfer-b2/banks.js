// Owns: capital-funded GoldBank — F0/F1 gold loans, F3 credit notes, owner chartering, simple interest, arrears, default, FIFO redemption and suspension.
// Edit for: lending/redemption policy, lender-strategy characters and issuer-preserving facility-sale receipts; never physical production.
'use strict';

const LOAN_TERM_SECONDS = 90;
const LOAN_GRACE_SECONDS = 30;
const LOAN_MIN = 0.08;
const LOAN_SLACK_SECONDS = 4;
const LOAN_RETRY_SECONDS = 5;
// Redemption queue: a small growable FIFO of uncovered note-redemption demand (one slot grows only when busy).
const REDEEM_QUEUE_CAP = 8;
const REDEEM_OWNER = 0;
const REDEEM_WORKER = 1;
const REDEEM_TOWN = 2;

// Fixed lender characters (plan M.4 "bank strategies"): a declared rate + working-capital cover. Term, grace
// and minimum stay global so a comparison isolates rate and coverage. Two banks in a scene get distinct ids.
const STRATEGIES = {
	bold: { name: 'Bold', rate: 0.0015, cover: 36 },
	steady: { name: 'Steady', rate: 0.002, cover: 24 },
	cautious: { name: 'Cautious', rate: 0.003, cover: 12 }
};
const STRATEGY_IDS = ['bold', 'steady', 'cautious'];

// Lends existing gold (F1) or — with the credit switch on — its own bounded notes matched by a loan asset (F3).
class GoldBank {
	constructor(model, slot = 0, strategy = 'steady') {
		this.model = model;
		this.slot = slot;
		this.strategy = STRATEGY_IDS.includes(strategy) ? strategy : 'steady';
		this.allocate(OWNER_CAP);
		this.qKind = new Uint8Array(REDEEM_QUEUE_CAP);
		this.qRef = new Int32Array(REDEEM_QUEUE_CAP);
		this.qAmt = new Float64Array(REDEEM_QUEUE_CAP);
		this.qCap = REDEEM_QUEUE_CAP;
		this.qCount = 0;
	}

	ownerSlotNotes() {
		const cur = this.model.currencies;
		return this.slot > 0 && cur ? cur.ownerNotes[this.slot] : this.model.owners.notes;
	}

	workerSlotNotes() {
		const cur = this.model.currencies;
		return this.slot > 0 && cur ? cur.workerNotes[this.slot] : this.model.workers.notes;
	}

	townSlotNotes() {
		const cur = this.model.currencies;
		return this.slot > 0 && cur ? cur.townNotes[this.slot] : this.model.money.notePurse;
	}

	allocate(cap) {
		this.principal = growColumn(this.principal, Float64Array, cap);
		this.original = growColumn(this.original, Float64Array, cap);
		this.interestDue = growColumn(this.interestDue, Float64Array, cap);
		this.principalDue = growColumn(this.principalDue, Float64Array, cap);
		this.overdue = growColumn(this.overdue, Float64Array, cap);
		this.defaulted = growColumn(this.defaulted, Uint8Array, cap);
		this.retryAt = growColumn(this.retryAt, Float64Array, cap);
		this.refusalCool = growColumn(this.refusalCool, Float64Array, cap);
		// 1 while the owner's outstanding loan was originated in the bank's own notes (F3).
		this.noteLoan = growColumn(this.noteLoan, Uint8Array, cap);
	}

	reset() {
		for (const col of [this.principal, this.original, this.interestDue, this.principalDue, this.overdue, this.defaulted, this.retryAt, this.refusalCool, this.noteLoan]) col.fill(0);
		this.reserve = this.capital = this.foreignNotes = this.saleIncome = 0;
		this.lent = this.repaid = this.interest = this.goldInterest = this.noteInterest = this.writtenOff = 0;
		this.loans = this.cleared = this.defaults = this.refusals = 0;
		this.noteLiability = this.noteIssued = this.noteRetired = 0;
		this.qCount = 0;
	}

	fund(amount) {
		this.reserve += amount;
		this.capital += amount;
		this.drainQueue();
	}

	// Charters bank reserve by transferring a fraction of existing owners' gold (M.4 Model B: zero gold minted).
	charterFromOwners(share) {
		if (share <= 0) return 0;
		const owners = this.model.owners;
		let moved = 0;
		for (let o = 1; o < owners.count; o++) {
			const take = owners.cash[o] * Math.min(1, share);
			if (take <= 0) continue;
			owners.cash[o] -= take;
			owners.capital[o] = Math.max(0, owners.capital[o] - take);
			moved += take;
		}
		if (moved > 0) this.fund(moved);
		return moved;
	}

	loanAssets() {
		let sum = 0;
		for (let o = 1; o < this.model.owners.count; o++) sum += this.principal[o];
		return sum;
	}

	// Foreign paper is a face-value asset, not gold liquidity. Own notes remain liabilities
	// until returned; loan origination matches the asset and liability without changing equity.
	equity() {
		return this.reserve + this.foreignNotes + this.loanAssets() - this.noteLiability;
	}

	// Own notes cancel liabilities; another issuer's paper stays a note asset, never gold reserve.
	receiveSale(gold, n0, n1) {
		this.reserve += gold;
		this.saleIncome += gold + n0 + n1;
		const own = this.slot === 0 ? n0 : n1, foreign = this.slot === 0 ? n1 : n0;
		this.noteLiability -= own;
		this.noteRetired += own;
		this.foreignNotes += foreign;
		const cur = this.model.currencies;
		if (cur) {
			cur.bankHeld[1 - this.slot] += foreign;
			cur.syncPrimary();
		}
	}

	eps() {
		const mEps = this.model.money ? this.model.money.eps() : 1e-12;
		return Math.max(mEps, this.capital * 1e-12);
	}

	// The declared lender character: rate and working-capital cover drive request sizing and interest.
	terms() {
		return STRATEGIES[this.strategy] || STRATEGIES.steady;
	}

	// Suspension triggers only on uncovered redemption demand (M.4/M.5), so a 0 g F3 economy can lend until redemption fails.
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

	// Sized to cover the owner's operating cost for the strategy's cover horizon, capped by debt headroom; a
	// gold loan (F1) additionally cannot exceed the actual reserve, while note issuance (F3) is never reserve-bounded.
	request(o, costRate) {
		if (this.model.bankEnabled === false) return 0;
		const now = this.model.ticks * ECONOMY_DT, eps = this.eps();
		if (this.defaulted[o] || this.principal[o] > eps || now < this.retryAt[o]) return 0;
		// Claims outrank loans in the owner waterfall, so a borrower at the claim ceiling pays every cent of a
		// new loan into old claims and defaults anyway — lending it only burns bank equity (log 11-29).
		if (this.model.owners.owed[o] > this.model.money.claimCeiling()) {
			this.retryAt[o] = now + LOAN_RETRY_SECONDS;
			return 0;
		}
		if (this.isSuspended()) {
			if (now >= this.refusalCool[o]) {
				this.refusals++;
				this.refusalCool[o] = now + LOAN_RETRY_SECONDS;
			}
			return 0;
		}
		const owners = this.model.owners;
		const minLoan = LOAN_MIN * (this.model.money ? this.model.money.unitScale() : 1);
		const amount = Math.min(costRate * this.terms().cover, owners.debtHeadroom(o));
		const useNotes = this.model.creditOn && !this.model.creditStop;
		if (amount <= eps || amount < minLoan || (!useNotes && amount > this.reserve)) {
			if (amount >= minLoan && !useNotes) {
				this.refusals++;
				this.retryAt[o] = now + LOAN_RETRY_SECONDS;
			}
			return 0;
		}
		if (useNotes) {
			// F3: the notes are the bank's own liability, so expansion adds notes and never gold (M.4/M.7 P1).
			this.ownerSlotNotes()[o] += amount;
			this.noteLiability += amount;
			this.noteIssued += amount;
			this.principal[o] = this.original[o] = amount;
			this.interestDue[o] = this.principalDue[o] = this.overdue[o] = 0;
			this.noteLoan[o] = 1;
			this.loans++;
			if (this.model.currencies) this.model.currencies.syncPrimary();
			return amount;
		}
		this.reserve -= amount;
		owners.cash[o] += amount;
		this.principal[o] = this.original[o] = amount;
		this.interestDue[o] = this.principalDue[o] = this.overdue[o] = 0;
		this.noteLoan[o] = 0;
		this.lent += amount;
		this.loans++;
		return amount;
	}

	// Accrues one tick of interest and installment, pays interest before principal, and defaults after the grace
	// period. A note loan retires the bank's own notes first and tops up in gold above the wage reserve.
	service(o, spendable) {
		const eps = this.eps();
		if (this.principal[o] <= eps) return 0;
		const owners = this.model.owners, oNotes = this.ownerSlotNotes();
		const rate = this.terms().rate;
		const installment = this.original[o] / LOAN_TERM_SECONDS;
		this.interestDue[o] += this.principal[o] * rate * ECONOMY_DT;
		this.principalDue[o] = Math.min(this.principal[o], this.principalDue[o] + installment * ECONOMY_DT);
		const purse = this.noteLoan[o] ? owners.cash[o] + oNotes[o] : owners.cash[o];
		const cap = Math.min(Math.max(0, spendable), purse);
		const interest = Math.min(cap, this.interestDue[o]);
		const principal = Math.min(Math.max(0, cap - interest), this.principalDue[o]);
		const notePaid = this.noteLoan[o] ? Math.min(interest + principal, oNotes[o]) : 0;
		const goldPaid = Math.min(owners.cash[o], Math.max(0, interest + principal - notePaid));
		const paid = notePaid + goldPaid;
		const effInt = Math.min(paid, interest), effPrin = Math.max(0, paid - effInt);
		const nInt = Math.min(effInt, notePaid);
		oNotes[o] -= notePaid;
		owners.cash[o] -= goldPaid;
		this.noteLiability -= notePaid;
		this.noteRetired += notePaid;
		this.reserve += goldPaid;
		this.interestDue[o] -= effInt;
		this.principalDue[o] -= effPrin;
		this.principal[o] -= effPrin;
		this.noteInterest += nInt;
		this.goldInterest += effInt - nInt;
		this.interest += effInt;
		if (!this.noteLoan[o]) this.repaid += effPrin;
		if (this.model.currencies) this.model.currencies.syncPrimary();
		if (goldPaid > eps) this.drainQueue();
		if (this.principal[o] <= eps) {
			if (!this.noteLoan[o]) this.repaid += this.principal[o];
			this.principal[o] = this.principalDue[o] = 0;
			this.interestDue[o] = 0;
			this.overdue[o] = 0;
			this.noteLoan[o] = 0;
			this.cleared++;
			return paid;
		}
		const slack = (installment + this.principal[o] * rate) * LOAN_SLACK_SECONDS;
		this.overdue[o] = this.interestDue[o] + this.principalDue[o] > slack ? this.overdue[o] + ECONOMY_DT : 0;
		if (this.overdue[o] >= LOAN_GRACE_SECONDS) this.writeOff(o);
		return paid;
	}

	// Default writes down the loan asset only; the borrower's cash, wage claims, its own notes and every other
	// holder's notes stay untouched — a run must not be able to erase circulating money (plan M.4).
	writeOff(o) {
		this.writtenOff += this.principal[o];
		this.principal[o] = this.principalDue[o] = this.interestDue[o] = this.overdue[o] = 0;
		this.noteLoan[o] = 0;
		this.defaulted[o] = 1;
		this.defaults++;
	}

	heldNotes(kind, ref) {
		const m = this.model;
		if (kind === REDEEM_OWNER) return this.ownerSlotNotes()[ref];
		if (kind === REDEEM_WORKER) {
			const idx = m.workers.indexOfId(ref);
			return idx >= 0 ? this.workerSlotNotes()[idx] : 0;
		}
		return this.townSlotNotes()[ref];
	}

	takeNotes(kind, ref, amount) {
		const m = this.model;
		if (kind === REDEEM_OWNER) this.ownerSlotNotes()[ref] -= amount;
		else if (kind === REDEEM_WORKER) {
			const idx = m.workers.indexOfId(ref);
			if (idx >= 0) this.workerSlotNotes()[idx] -= amount;
		} else this.townSlotNotes()[ref] -= amount;
	}

	// Redeeming worker notes converts notes into personal gold, so the watched-worker gold ledger books the inflow.
	creditGold(kind, ref, amount) {
		const m = this.model;
		if (kind === REDEEM_OWNER) m.owners.cash[ref] += amount;
		else if (kind === REDEEM_WORKER) {
			const idx = m.workers.indexOfId(ref);
			if (idx >= 0) {
				m.workers.gold[idx] += amount;
				if (m.tracker) m.tracker.income(idx, amount, m.workers.cell[idx]);
			} else m.money.custody += amount;
		} else m.money.purse[ref] += amount;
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
	redeemWorker(w, amt) {
		const pool = this.model.workers;
		return w >= 0 && w < pool.count ? this.redeem(REDEEM_WORKER, pool.id[w], amt) : { fill: 0, queued: 0 };
	}
	redeemTown(i, amt) { return this.redeem(REDEEM_TOWN, i, amt); }

	hasQueuedWorker(workerId) {
		const eps = this.eps();
		for (let k = 0; k < this.qCount; k++) {
			if (this.qKind[k] === REDEEM_WORKER && this.qRef[k] === workerId && this.qAmt[k] > eps) return true;
		}
		return false;
	}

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

	// Fills queued redemption demand from gold that returns to the reserve (debt service or fresh funding).
	// A holder who has since spent the notes voids that slice of the queue — the claim is the notes themselves.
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
}

if (typeof module === 'object') module.exports = { GoldBank, STRATEGIES, STRATEGY_IDS, LOAN_TERM_SECONDS, LOAN_GRACE_SECONDS, LOAN_MIN, REDEEM_OWNER, REDEEM_WORKER, REDEEM_TOWN };
