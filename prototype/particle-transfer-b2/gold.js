// Owns: conserved gold — scenario starting gold, town purses, owner settlement waterfall, wage claims, transport and custody accounts.
// Edit for: starting gold per worker and its allocation, entry-wage prepayment, reserve horizon, earned-work bonuses and T0/T1 drip.
'use strict';

const PURSE_SECONDS = 15;
const RESERVE_SECONDS = 4;
const RESERVE_HORIZON_SECONDS = 16;
const BONUS_BATCH = 0.2;
const START_GOLD_PER_WORKER = 1;
// Scenario allocation of starting gold; shares sum to 1 and every bucket is recorded once as initial gold.
const START_SHARES = { bank: 0.25, owners: 0.35, towns: 0.2, wallets: 0.2 };
const WALLET_REFERENCE = 8;
const VAULT_DRIP_RATE = 0.35;
const WAGE_CLAIM_CAP = 128;

class GoldMoney {
	constructor(model) {
		this.model = model;
		this.purse = new Float64Array(ECONOMY_SIZE);
		// Note ledgers (M.4 F3): town purses, transport account and dead-worker estates hold the bank's notes.
		this.notePurse = model.currencies ? model.currencies.townNotes[0] : new Float64Array(ECONOMY_SIZE);
		this.noteTransport = 0;
		this.noteCustody = 0;
		// SoA FIFO of unpaid claims: wage debt belongs to the owner and the original hire, input debt to the payee
	// owner (negative worker ref), even after either moves on.
		this.claimOwner = new Int32Array(WAGE_CLAIM_CAP);
		this.claimWorkerId = new Int32Array(WAGE_CLAIM_CAP);
		this.claimAmount = new Float64Array(WAGE_CLAIM_CAP);
		this.claimCap = WAGE_CLAIM_CAP;
		this.claimCount = 0;
		this.transportPreset = 'T0';
		this.startTaxPerPop = START_PRICE / (INPUT_SHARE * (GOODS_COMFORT / TOWN_GOODS_NEED));
		this.dripShare = 1 - Math.exp(-ECONOMY_DT * VAULT_DRIP_RATE);
	}

	// Clears every gold balance (owner cash, wage claims, bank book) but keeps owner identities and facility links.
	reset() {
		const { owners, bank, currencies } = this.model;
		this.purse.fill(0);
		if (currencies) {
			currencies.reset();
			this.notePurse = currencies.townNotes[0];
		} else this.notePurse.fill(0);
		this.claimCount = 0;
		if (owners) for (const col of [owners.cash, owners.capital, owners.owed, owners.notes]) col.fill(0);
		if (bank) bank.reset();
		this.transport = this.custody = 0;
		this.noteTransport = this.noteCustody = 0;
		this.initial = this.mined = this.wages = this.bonuses = this.taxes = this.transportEarned = this.redistributed = 0;
		this.mineRate = this.wageRate = this.taxRate = 0;
	}

	// Scenario starting gold is recorded once (plan M.1): bank equity, named owners, town treasuries and wallets.
	// A bucket with no recipients folds into bank equity, so the total always equals perWorker × workers.
	fundScenario(perWorker, shares) {
		const m = this.model, { owners, workers, actors } = m;
		const total = perWorker * workers.count;
		let towns = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) if (actors[i] === ECONOMY_TOWN) towns++;
		const named = owners.count - 1;
		const ownerEach = named ? total * shares.owners / named : 0;
		const townEach = towns ? total * shares.towns / towns : 0;
		const walletEach = workers.count ? total * shares.wallets / workers.count : 0;
		const walletSeed = walletEach > 0 ? walletEach : perWorker * 0.2;
		for (let o = 1; o < owners.count; o++) this.fundOwner(o, ownerEach);
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] !== ECONOMY_TOWN) continue;
			this.fund(i, townEach);
			m.localWealth[i] = walletSeed;
		}
		for (let w = 0; w < workers.count; w++) this.fundWorker(w, walletEach);
		this.fundBank(total - ownerEach * named - townEach * towns - walletEach * workers.count);
	}

	fundOwner(o, amount) {
		this.model.owners.cash[o] += amount;
		this.model.owners.capital[o] += amount;
		this.initial += amount;
	}

	fundBank(amount) {
		this.model.bank.fund(amount);
		this.initial += amount;
	}

	fundWorker(w, amount) {
		this.model.workers.gold[w] += amount;
		this.initial += amount;
	}

	// Books gold a caller already placed in a wallet (debug grants, test spawns) as initial funding.
	recordFunding(amount) {
		this.initial += amount;
	}

	unitScale() {
		const count = this.model.workers.count;
		if (count <= 0) return 1;
		const supply = this.initial + this.mined;
		if (supply > 0) return supply / count;
		const notes = this.model.bank ? this.model.bank.noteLiability : this.noteTotal();
		return notes > 0 ? notes / count : 1;
	}

	eps() {
		const supply = this.initial + this.mined;
		const base = supply > 0 ? supply : (this.model.bank ? this.model.bank.noteLiability : 0);
		return Math.max(1e-30, base * 1e-12);
	}

	// Explicit scenario capital for the account behind a cell; recorded as initial gold, never a placement side effect.
	fund(cell, amount) {
		if (this.model.actors[cell] === ECONOMY_TOWN) this.purse[cell] += amount;
		else {
			const owners = this.model.owners, o = owners.ownerAt(cell);
			if (!o) { this.fundBank(amount); return; }
			owners.cash[o] += amount;
			owners.capital[o] += amount;
		}
		this.initial += amount;
	}

	// An erased town's treasury is an estate: it goes to custody, never vanishes and never mints.
	releaseTown(i) {
		this.custody += this.purse[i];
		this.noteCustody += this.notePurse[i];
		this.purse[i] = 0;
		this.notePurse[i] = 0;
		if (this.model.currencies) {
			this.model.currencies.releaseTown(i);
			this.model.currencies.syncPrimary();
		}
	}

	isTown(i) {
		return this.model.actors[i] === ECONOMY_TOWN;
	}

	townAcceptsNotes(i) {
		return !this.model.currencies || this.model.currencies.townAccepts(0, i);
	}

	townSpendable(i) {
		return this.purse[i] + (this.townAcceptsNotes(i) ? this.notePurse[i] : 0);
	}

	// Spendable budget at a cell: a town's accepted purse, or a facility's bounded share of its owner's shared cash.
	cashAt(i) {
		return this.isTown(i) ? this.townSpendable(i) : this.model.owners.budgetAt(i);
	}

	// Draws notes first and gold for the remainder (Gresham); returns the note portion so callers can split
	// the payment across transport and payee accounts exactly.
	debit(i, amount) {
		let notePart = 0;
		if (this.isTown(i)) {
			notePart = this.townAcceptsNotes(i) ? Math.min(amount, this.notePurse[i]) : 0;
			this.notePurse[i] -= notePart;
			this.purse[i] = Math.max(0, this.purse[i] - (amount - notePart));
			return notePart;
		}
		const owners = this.model.owners, o = owners.ownerAt(i);
		notePart = Math.min(amount, owners.notes[o]);
		owners.notes[o] -= notePart;
		owners.cash[o] = Math.max(0, owners.cash[o] - (amount - notePart));
		return notePart;
	}

	creditOwner(o, amount, noteAmount = 0) {
		if (amount <= 0 && noteAmount <= 0) return;
		if (o) {
			this.model.owners.cash[o] += amount;
			this.model.owners.notes[o] += noteAmount;
		} else {
			this.custody += amount;
			this.noteCustody += noteAmount;
		}
		if (this.model.currencies) this.model.currencies.syncPrimary();
	}

	growClaims() {
		const cap = Math.max(16, this.claimCap * 2);
		const owner = new Int32Array(cap), worker = new Int32Array(cap), amount = new Float64Array(cap);
		owner.set(this.claimOwner);
		worker.set(this.claimWorkerId);
		amount.set(this.claimAmount);
		this.claimOwner = owner;
		this.claimWorkerId = worker;
		this.claimAmount = amount;
		this.claimCap = cap;
	}

	// Removes the claim at k, shifting later entries down so settlement keeps FIFO order.
	dropClaim(k) {
		const last = --this.claimCount;
		for (let j = k; j < last; j++) {
			this.claimOwner[j] = this.claimOwner[j + 1];
			this.claimWorkerId[j] = this.claimWorkerId[j + 1];
			this.claimAmount[j] = this.claimAmount[j + 1];
		}
	}

	dig(i, amount) {
		this.creditOwner(this.model.owners.ownerAt(i), amount);
		this.mined += amount;
	}

	creditCool(i, budget) {
		const owed = this.model.owners.owedAt(i);
		if (owed <= 0) return 1;
		return budget > 0 ? 1 + owed / budget : Infinity;
	}

	// Consenting towns in an active credit regime emit a cooled demand signal before their first note arrives.
	townCool(i, budget) {
		const m = this.model, cash = this.townSpendable(i);
		if (cash <= 0) return m.creditOn && !m.creditStop && this.townAcceptsNotes(i) ? 6 : Infinity;
		if (budget <= 0) return 1;
		return (cash >= budget ? 1 : budget / cash) * this.creditCool(i, budget);
	}

	// Prepays the shift at pool entry from the facility budget; any shortfall books an SoA wage claim on the owner
	// in favour of the original worker, settled FIFO from later owner cash. The budget is drawn notes-first
	// (Gresham), and only the gold portion feeds the watched-worker ledger so its identity stays gold-exact.
	payEntryWage(firmCell, workerIdx, bill) {
		if (bill <= 0) return 0;
		const m = this.model, owners = m.owners, o = owners.ownerAt(firmCell), eps = this.eps();
		const paid = Math.min(bill, owners.budgetAt(firmCell));
		const notePaid = Math.min(paid, owners.notes[o]);
		const goldPaid = paid - notePaid;
		owners.notes[o] -= notePaid;
		owners.cash[o] = Math.max(0, owners.cash[o] - goldPaid);
		m.workers.notes[workerIdx] += notePaid;
		m.workers.gold[workerIdx] += goldPaid;
		if (goldPaid > 0) m.tracker.income(workerIdx, goldPaid, m.workers.cell[workerIdx]);
		this.wages += paid;
		const owed = bill - paid;
		if (owed > eps) {
			owners.owed[o] += owed;
			this.addClaim(o, m.workers.id[workerIdx], owed);
		}
		return paid;
	}

	// Total unpaid claims a single facility may carry (wages and input debt share one seniority waterfall).
	claimCeiling() {
		return this.unitScale() * START_PRICE * 1.5;
	}

	// Input trade credit room: how much more a facility buyer may admit beyond its cash. Towns stay cash-only.
	inputClaimRoom(cell) {
		if (this.isTown(cell)) return 0;
		const o = this.model.owners.ownerAt(cell);
		if (!o) return 0;
		return Math.max(0, this.claimCeiling() - this.model.owners.owedAt(cell));
	}

	// A facility buyer that took deliveries beyond its cash books the shortfall as a claim in favour of the
	// payee owner; the owner waterfall settles it FIFO from revenue like wage claims.
	bookInputDebt(cell, payeeOwner, amount) {
		const o = this.model.owners.ownerAt(cell);
		if (!o || amount <= 0 || payeeOwner === o) return 0;
		this.model.owners.owed[o] += amount;
		this.addClaim(o, -payeeOwner, amount);
		return amount;
	}

	addClaim(o, creditorRef, amount) {
		for (let k = 0; k < this.claimCount; k++) {
			if (this.claimOwner[k] !== o || this.claimWorkerId[k] !== creditorRef) continue;
			this.claimAmount[k] += amount;
			return;
		}
		if (this.claimCount >= this.claimCap) this.growClaims();
		const k = this.claimCount++;
		this.claimOwner[k] = o;
		this.claimWorkerId[k] = creditorRef;
		this.claimAmount[k] = amount;
	}

	unpaidWages(workerId) {
		let total = 0;
		for (let k = 0; k < this.claimCount; k++) if (this.claimWorkerId[k] === workerId) total += this.claimAmount[k];
		return total;
	}

	// Pays an owner's claims FIFO (notes-first, then gold): wage claims credit the original hires, input-debt
	// claims reimburse the payee owner; dead workers' shares and erased payees go to custody.
	payWageClaims(o, goldBudget, noteBudget = 0) {
		const workers = this.model.workers, eps = this.eps() * 1e-3;
		let goldLeft = goldBudget, noteLeft = noteBudget;
		for (let k = 0; k < this.claimCount && goldLeft + noteLeft > eps;) {
			if (this.claimOwner[k] !== o) { k++; continue; }
			const pay = Math.min(goldLeft + noteLeft, this.claimAmount[k]);
			const notePay = Math.min(pay, noteLeft);
			const goldPay = pay - notePay;
			const ref = this.claimWorkerId[k];
			if (ref >= 0) {
				const w = workers.indexOfId(ref);
				if (w >= 0) {
					workers.notes[w] += notePay;
					workers.gold[w] += goldPay;
					if (goldPay > 0) this.model.tracker.income(w, goldPay, workers.cell[w]);
				} else {
					this.noteCustody += notePay;
					this.custody += goldPay;
				}
			} else {
				this.creditOwner(-ref, goldPay, notePay);
			}
			this.claimAmount[k] -= pay;
			noteLeft -= notePay;
			goldLeft -= goldPay;
			if (this.claimAmount[k] <= eps) this.dropClaim(k);
			else k++;
		}
		if (goldLeft > 0) this.custody += goldLeft;
		if (noteLeft > 0) this.noteCustody += noteLeft;
		if (this.model.currencies) this.model.currencies.syncPrimary();
	}

	payTransport(amount, noteAmount = 0) {
		if (amount <= 0 && noteAmount <= 0) return;
		this.transport += amount;
		this.noteTransport += noteAmount;
		this.transportEarned += amount + noteAmount;
		if (this.model.currencies) this.model.currencies.syncPrimary();
	}

	payTown(townCell, amount, noteAmount = 0) {
		if (amount <= 0 && noteAmount <= 0) return;
		this.purse[townCell] += amount;
		this.notePurse[townCell] += noteAmount;
		// Taxes and town revenue count the total g value paid, gold and notes alike.
		this.taxes += amount + noteAmount;
		this.model.towns.recordRevenue(townCell, amount + noteAmount);
	}

	// Overlay holdings: a facility shows its gold budget share, so owner cash is never counted once per site
	// and notes never masquerade as gold on the map.
	held(i) {
		return (this.isTown(i) ? this.purse[i] : this.model.owners.goldAt(i)) + this.model.workerGold[i];
	}

	// Every note balance the bank owes: town purses, owner and worker wallets, transport and custody.
	noteTotal() {
		const m = this.model;
		let sum = this.noteTransport + this.noteCustody;
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += this.notePurse[i];
		if (m.owners) sum += m.owners.totalNotes();
		if (m.workers) sum += m.workers.totalNotes();
		return sum;
	}

	townTotal() {
		let sum = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += this.purse[i];
		return sum;
	}

	total() {
		const m = this.model;
		return this.townTotal() + m.owners.totalCash() + m.bank.reserve + this.transport + this.custody + m.workers.totalGold();
	}

	step() {
		const { actors, owners } = this.model;
		const mined = this.mined, wages = this.wages, taxes = this.taxes;
		owners.reserve.fill(0);
		owners.extracts.fill(0);
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const a = actors[i], o = owners.ownerAt(i);
			if (!o || a === ECONOMY_TOWN || a === ECONOMY_GARDEN) continue;
			if (a === ECONOMY_GOLD) owners.extracts[o] = 1;
			if (a !== ECONOMY_FARM && this.model.founding.isBuilding(i)) continue;
			owners.reserve[o] += this.costRate(i, a) * RESERVE_SECONDS;
		}
		for (let o = 1; o < owners.count; o++) this.settleOwner(o);
		this.dripToTowns();
		this.mineRate = (this.mined - mined) / ECONOMY_DT;
		this.wageRate = (this.wages - wages) / ECONOMY_DT;
		this.taxRate = (this.taxes - taxes) / ECONOMY_DT;
	}

	// T0 redistributes transport fees to towns by population; T1 retains them. Residual custody never drips (plan M.2).
	dripToTowns() {
		if (this.transportPreset !== 'T0') return;
		const { actors, pop } = this.model;
		let townWeight = 0, noteWeight = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] !== ECONOMY_TOWN) continue;
			const w = Math.max(1, pop[i]);
			townWeight += w;
			if (this.townAcceptsNotes(i)) noteWeight += w;
		}
		if (townWeight <= 0) return;
		const drip = this.transport * this.dripShare;
		const noteDrip = noteWeight > 0 ? this.noteTransport * this.dripShare : 0;
		if (drip <= this.eps() && noteDrip <= this.eps()) return;
		this.transport -= drip;
		this.noteTransport -= noteDrip;
		this.redistributed += drip + noteDrip;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] !== ECONOMY_TOWN) continue;
			const w = Math.max(1, pop[i]);
			this.purse[i] += drip * (w / townWeight);
			if (noteDrip > 0 && this.townAcceptsNotes(i)) this.notePurse[i] += noteDrip * (w / noteWeight);
		}
		if (this.model.currencies) this.model.currencies.syncPrimary();
	}

	costRate(i, actor) {
		const m = this.model, { priceCoal, priceLabor, priceWood, scale, optimizer } = m;
		const quote = optimizer.entryWage(i);
		const wage = priceLabor[i] > 0 ? Math.min(quote, priceLabor[i]) : quote;
		if (actor === ECONOMY_FARM) return wage * m.farms.crewTarget(i) * WORK_RATE;
		if (actor === ECONOMY_SAWMILL) return wage * SAWMILL_RATE * SAWMILL_LABOR * (scale[i] || 1);
		if (actor === ECONOMY_FACTORY) return (priceCoal[i] / FACTORY_YIELD + wage * FACTORY_LABOR) * FACTORY_RATE * (scale[i] || 1);
		if (actor === ECONOMY_GOLD) return (priceWood[i] * GOLD_WOOD + wage * GOLD_LABOR) * SOURCE_RATE * (scale[i] || 1);
		return wage * SOURCE_RATE * MINE_LABOR * (scale[i] || 1);
	}

	// Waterfall (plan M.1): due wage claims, a loan when short of the next-shift reserve (extracting owners self-fund),
	// debt service from spendable funds above the reserve (or full funds when overdue), then batched bonuses when debt-free.
	settleOwner(o) {
		const m = this.model, owners = m.owners, eps = this.eps();
		const avail = owners.cash[o] + owners.notes[o];
		if (owners.owed[o] > eps && avail > eps) {
			const pay = Math.min(avail, owners.owed[o]);
			const notePay = Math.min(pay, owners.notes[o]);
			const goldPay = pay - notePay;
			owners.notes[o] -= notePay;
			owners.cash[o] = Math.max(0, owners.cash[o] - goldPay);
			owners.owed[o] -= pay;
			this.payWageClaims(o, goldPay, notePay);
			this.wages += pay;
		}
		const reserve = owners.reserve[o];
		if (!owners.extracts[o] && reserve > eps && owners.cash[o] + owners.notes[o] < reserve) m.bank.request(o, reserve / RESERVE_SECONDS);
		const keep = m.bank.overdue[o] > 0 ? 0 : reserve;
		m.bank.service(o, owners.cash[o] + owners.notes[o] - keep);
		if (m.bank.principal[o] > eps) return;
		const surplus = owners.cash[o] + owners.notes[o] - Math.max(owners.capital[o], reserve * (RESERVE_HORIZON_SECONDS / RESERVE_SECONDS));
		const batch = BONUS_BATCH * this.unitScale();
		if (surplus <= eps || surplus < batch) return;
		const noteBonus = Math.min(surplus, owners.notes[o]);
		const goldBonus = surplus - noteBonus;
		const paid = m.workers.payCredited(o, goldBonus, noteBonus);
		this.wages += paid;
		this.bonuses += paid;
	}
}

if (typeof module === 'object') module.exports = { GoldMoney, START_GOLD_PER_WORKER, START_SHARES, WALLET_REFERENCE };
