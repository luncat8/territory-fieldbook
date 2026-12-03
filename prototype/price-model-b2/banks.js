// Owns: F1 gold bank for cell-firm owners — reserve funding, working-capital loans, interest, service, arrears and default.
// Edit for: loan size, rate, term, grace, refusal rules and bank reserve seeding; never physical production or transport.
'use strict';

const BANK_SEED_SHARE = 0.1;
const LOAN_RATE = 0.002;
const LOAN_TERM_SECONDS = 90;
const LOAN_GRACE_SECONDS = 30;
const LOAN_COVER_SECONDS = 24;
const LOAN_MIN = 0.08;
const LOAN_RETRY_SECONDS = 5;

// Lends existing reserve gold only (zero minting): loans move reserve → owner cash, service moves till → reserve.
class CellBank {
	constructor(model) {
		this.model = model;
		this.enabled = true;
		// Chartered empty by default so the calibrated reference scene is unchanged; the bench preset funds BANK_SEED_SHARE.
		this.seedShare = 0;
		this.principal = new Float64Array(OWNER_CAP);
		this.interestDue = new Float64Array(OWNER_CAP);
		this.age = new Float64Array(OWNER_CAP);
		this.overdue = new Float64Array(OWNER_CAP);
		this.retryAt = new Float64Array(OWNER_CAP);
		this.defaulted = new Uint8Array(OWNER_CAP);
		this.reset();
	}

	reset() {
		for (const col of [this.principal, this.interestDue, this.age, this.overdue, this.retryAt, this.defaulted]) col.fill(0);
		this.reserve = this.capital = 0;
		this.lent = this.repaid = this.interest = this.writtenOff = 0;
		this.loans = this.cleared = this.defaults = this.refusals = 0;
	}

	fund(amount) {
		if (amount <= 0) return;
		this.reserve += amount;
		this.capital += amount;
	}

	debt(o) {
		return this.principal[o] + this.interestDue[o];
	}

	loanAssets() {
		let sum = 0;
		for (let o = 1; o < this.model.owners.count; o++) sum += this.principal[o];
		return sum;
	}

	equity() {
		return this.reserve + this.loanAssets();
	}

	// Working capital for one owner: the shortfall plus LOAN_COVER_SECONDS of site operating cost, capped by reserve.
	request(o, shortfall, costRate) {
		if (!this.enabled || !o || this.reserve <= 1e-12) return 0;
		const now = this.model.ticks * ECONOMY_DT;
		if (this.principal[o] > 1e-12 || now < this.retryAt[o]) return 0;
		if (this.defaulted[o]) {
			this.refusals++;
			this.retryAt[o] = now + LOAN_RETRY_SECONDS;
			return 0;
		}
		const unit = this.model.derived ? this.model.money.unit : 1;
		const size = Math.min(this.reserve, Math.max(LOAN_MIN * unit, shortfall + costRate * LOAN_COVER_SECONDS));
		if (size <= 1e-12) return 0;
		this.reserve -= size;
		this.principal[o] = size;
		this.age[o] = this.overdue[o] = 0;
		this.model.owners.cash[o] += size;
		this.lent += size;
		this.loans++;
		return size;
	}

	// Pays interest first, then principal, from `available` gold; returns the amount the caller must hand over.
	service(o, available) {
		if (!o || available <= 0) return 0;
		const toInterest = Math.min(available, this.interestDue[o]);
		const toPrincipal = Math.min(available - toInterest, this.principal[o]);
		const paid = toInterest + toPrincipal;
		if (paid <= 0) return 0;
		this.interestDue[o] -= toInterest;
		this.principal[o] -= toPrincipal;
		this.reserve += paid;
		this.interest += toInterest;
		this.repaid += toPrincipal;
		if (this.principal[o] <= 1e-12 && toPrincipal > 0) {
			this.principal[o] = 0;
			this.overdue[o] = this.age[o] = 0;
			this.cleared++;
		}
		return paid;
	}

	// Remaining principal is booked as a loss and unpaid accrued interest is forgiven; no gold moves (it was spent),
	// so equity === capital + interest - writtenOff holds exactly.
	writeOff(o) {
		if (this.principal[o] <= 0 && this.interestDue[o] <= 0) return;
		this.writtenOff += this.principal[o];
		this.principal[o] = this.interestDue[o] = this.age[o] = this.overdue[o] = 0;
	}

	// Simple interest accrues on open loans; past term an owner's pooled cash services the debt each tick,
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
				this.defaulted[o] = 1;
				this.defaults++;
			}
		}
	}
}

if (typeof module === 'object') module.exports = { CellBank, BANK_SEED_SHARE };
