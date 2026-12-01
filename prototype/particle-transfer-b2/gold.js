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
		this.debitSlot0 = 0;
		this.debitSlot1 = 0;
		this.startTaxPerPop = START_PRICE / (INPUT_SHARE * (GOODS_COMFORT / TOWN_GOODS_NEED));
		this.dripShare = 1 - Math.exp(-ECONOMY_DT * VAULT_DRIP_RATE);
	}

	bankForSlot(k) {
		return k === 1 && this.model.bankB ? this.model.bankB : this.model.bank;
	}

	bankForOwner(o) {
		const m = this.model;
		return m.issuerCount > 1 && m.bankB && (o & 1) ? m.bankB : m.bank;
	}

	workerNotes(w) {
		return this.model.currencies ? this.model.currencies.workerTotal(w) : this.model.workers.notes[w];
	}

	ownerNotes(o) {
		return this.model.currencies ? this.model.currencies.ownerTotal(o) : this.model.owners.notes[o];
	}

	// Clears every gold balance (owner cash, wage claims, bank book) but keeps owner identities and facility links.
	reset() {
		const { owners, bank, bankB, currencies } = this.model;
		this.purse.fill(0);
		if (currencies) {
			currencies.reset();
			if (this.model.issuerCount > 1) currencies.charter('Bank B');
			this.notePurse = currencies.townNotes[0];
		} else this.notePurse.fill(0);
		this.claimCount = 0;
		if (owners) for (const col of [owners.cash, owners.capital, owners.owed, owners.notes]) col.fill(0);
		if (bank) bank.reset();
		if (bankB) bankB.reset();
		this.transport = this.custody = 0;
		this.noteTransport = this.noteCustody = 0;
		this.debitSlot0 = this.debitSlot1 = 0;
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
		const foldBankToOwners = named > 0 && (m.bankEnabled === false || m.bankCharter === 'owners');
		const ownerPool = total * (foldBankToOwners ? shares.owners + shares.bank : shares.owners);
		const ownerEach = named ? ownerPool / named : 0;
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
		const rem = total - ownerEach * named - townEach * towns - walletEach * workers.count;
		if (m.bankEnabled === false) {
			if (rem > 0 && named > 0) this.fundOwner(1, rem);
			else if (rem > 0) { this.custody += rem; this.initial += rem; }
			return;
		}
		if (m.bankCharter === 'owners' && named > 0) {
			if (rem > 0) this.fundOwner(1, rem);
			const charterShare = ownerPool > 0 ? shares.bank / (shares.owners + shares.bank) : 0;
			if (m.issuerCount > 1 && m.bankB) {
				const half = charterShare * 0.5;
				m.bank.charterFromOwners(half);
				m.bankB.charterFromOwners(1 - half < 1e-12 ? 1 : half / Math.max(1e-12, 1 - half));
			} else m.bank.charterFromOwners(charterShare);
			return;
		}
		this.fundBank(rem);
	}

	fundOwner(o, amount) {
		this.model.owners.cash[o] += amount;
		this.model.owners.capital[o] += amount;
		this.initial += amount;
	}

	fundBank(amount) {
		const m = this.model;
		if (m.issuerCount > 1 && m.bankB) {
			const half = amount * 0.5;
			m.bank.fund(half);
			m.bankB.fund(amount - half);
		} else m.bank.fund(amount);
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
		const m = this.model, count = m.workers.totalAmount();
		if (count <= 0) return 1;
		const supply = this.initial + this.mined;
		if (supply > 0) return supply / count;
		const notes = m.bank ? m.bank.noteLiability + (m.bankB ? m.bankB.noteLiability : 0) : this.noteTotal();
		return notes > 0 ? notes / count : 1;
	}

	eps() {
		const m = this.model, supply = this.initial + this.mined;
		const base = supply > 0 ? supply : (m.bank ? m.bank.noteLiability + (m.bankB ? m.bankB.noteLiability : 0) : 0);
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
		const cur = this.model.currencies;
		if (!cur) return true;
		return cur.townAccepts(0, i) || (cur.count > 1 && cur.townAccepts(1, i));
	}

	townSpendable(i) {
		const cur = this.model.currencies;
		return this.purse[i] + (cur ? cur.townSpendableNotes(i) : this.notePurse[i]);
	}

	// Spendable budget at a cell: a town's accepted purse, or a facility's bounded share of its owner's shared cash.
	cashAt(i) {
		return this.isTown(i) ? this.townSpendable(i) : this.model.owners.budgetAt(i);
	}

	takeOwnerNotes(o, want) {
		const owners = this.model.owners, cur = this.model.currencies;
		let d0 = 0, d1 = 0;
		if (!cur || cur.count <= 1) {
			d0 = Math.min(want, owners.notes[o]);
			owners.notes[o] -= d0;
		} else if (this.bankForOwner(o).slot === 0) {
			d1 = Math.min(want, cur.ownerNotes[1][o]);
			cur.ownerNotes[1][o] -= d1;
			d0 = Math.min(want - d1, owners.notes[o]);
			owners.notes[o] -= d0;
		} else {
			d0 = Math.min(want, owners.notes[o]);
			owners.notes[o] -= d0;
			d1 = Math.min(want - d0, cur.ownerNotes[1][o]);
			cur.ownerNotes[1][o] -= d1;
		}
		this.debitSlot0 = d0;
		this.debitSlot1 = d1;
		return d0 + d1;
	}

	// Draws notes first and gold for the remainder (Gresham); records per-slot note deductions for multi-issuer splits.
	debit(i, amount) {
		const cur = this.model.currencies;
		if (this.isTown(i)) {
			let d0 = 0, d1 = 0;
			if (!cur || cur.count <= 1) {
				d0 = this.townAcceptsNotes(i) ? Math.min(amount, this.notePurse[i]) : 0;
				this.notePurse[i] -= d0;
			} else {
				if (cur.townAccepts(0, i)) { d0 = Math.min(amount, cur.townNotes[0][i]); cur.townNotes[0][i] -= d0; }
				if (amount > d0 && cur.townAccepts(1, i)) { d1 = Math.min(amount - d0, cur.townNotes[1][i]); cur.townNotes[1][i] -= d1; }
			}
			this.debitSlot0 = d0;
			this.debitSlot1 = d1;
			this.purse[i] = Math.max(0, this.purse[i] - (amount - d0 - d1));
			return d0 + d1;
		}
		const owners = this.model.owners, o = owners.ownerAt(i);
		const notePaid = this.takeOwnerNotes(o, amount);
		owners.cash[o] = Math.max(0, owners.cash[o] - (amount - notePaid));
		return notePaid;
	}

	creditOwner(o, amount, noteAmount = 0, slot1Amount = 0) {
		if (amount <= 0 && noteAmount <= 0 && slot1Amount <= 0) return;
		const cur = this.model.currencies;
		if (o) {
			this.model.owners.cash[o] += amount;
			this.model.owners.notes[o] += noteAmount;
			if (slot1Amount > 0 && cur) cur.ownerNotes[1][o] += slot1Amount;
		} else {
			this.custody += amount;
			this.noteCustody += noteAmount;
			if (slot1Amount > 0 && cur) cur.custody[1] += slot1Amount;
		}
		if (cur) cur.syncPrimary();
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
		const notePaid = this.takeOwnerNotes(o, paid);
		const goldPaid = paid - notePaid;
		owners.cash[o] = Math.max(0, owners.cash[o] - goldPaid);
		m.workers.notes[workerIdx] += this.debitSlot0;
		if (this.debitSlot1 > 0 && m.currencies) m.currencies.workerNotes[1][workerIdx] += this.debitSlot1;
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
	payWageClaims(o, goldBudget, noteBudget = 0, slot1Budget = 0) {
		const m = this.model, workers = m.workers, cur = m.currencies, eps = this.eps() * 1e-3;
		let goldLeft = goldBudget, n0Left = noteBudget, n1Left = slot1Budget;
		for (let k = 0; k < this.claimCount && goldLeft + n0Left + n1Left > eps;) {
			if (this.claimOwner[k] !== o) { k++; continue; }
			const pay = Math.min(goldLeft + n0Left + n1Left, this.claimAmount[k]);
			const n0Pay = Math.min(pay, n0Left);
			const n1Pay = Math.min(pay - n0Pay, n1Left);
			const goldPay = pay - n0Pay - n1Pay;
			const ref = this.claimWorkerId[k];
			if (ref >= 0) {
				const w = workers.indexOfId(ref);
				if (w >= 0) {
					workers.notes[w] += n0Pay;
					if (n1Pay > 0 && cur) cur.workerNotes[1][w] += n1Pay;
					workers.gold[w] += goldPay;
					if (goldPay > 0) m.tracker.income(w, goldPay, workers.cell[w]);
				} else {
					this.noteCustody += n0Pay;
					if (n1Pay > 0 && cur) cur.custody[1] += n1Pay;
					this.custody += goldPay;
				}
			} else {
				this.creditOwner(-ref, goldPay, n0Pay, n1Pay);
			}
			this.claimAmount[k] -= pay;
			n0Left -= n0Pay;
			n1Left -= n1Pay;
			goldLeft -= goldPay;
			if (this.claimAmount[k] <= eps) this.dropClaim(k);
			else k++;
		}
		if (goldLeft > 0) this.custody += goldLeft;
		if (n0Left > 0) this.noteCustody += n0Left;
		if (n1Left > 0 && cur) cur.custody[1] += n1Left;
		if (cur) cur.syncPrimary();
	}

	payTransport(amount, noteAmount = 0, slot1Amount = 0) {
		if (amount <= 0 && noteAmount <= 0 && slot1Amount <= 0) return;
		this.transport += amount;
		this.noteTransport += noteAmount;
		if (slot1Amount > 0 && this.model.currencies) this.model.currencies.transport[1] += slot1Amount;
		this.transportEarned += amount + noteAmount + slot1Amount;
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
		if (m.currencies) return m.currencies.allPublicNotes();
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
		return this.townTotal() + m.owners.totalCash() + m.bank.reserve + (m.bankB ? m.bankB.reserve : 0) + this.transport + this.custody + m.workers.totalGold();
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
		const { actors, pop, currencies: cur } = this.model;
		let townWeight = 0, w0 = 0, w1 = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] !== ECONOMY_TOWN) continue;
			const w = Math.max(1, pop[i]);
			townWeight += w;
			if (!cur || cur.townAccepts(0, i)) w0 += w;
			if (cur && cur.count > 1 && cur.townAccepts(1, i)) w1 += w;
		}
		if (townWeight <= 0) return;
		const drip = this.transport * this.dripShare;
		const n0Drip = w0 > 0 ? this.noteTransport * this.dripShare : 0;
		const n1Drip = cur && cur.count > 1 && w1 > 0 ? cur.transport[1] * this.dripShare : 0;
		if (drip <= this.eps() && n0Drip <= this.eps() && n1Drip <= this.eps()) return;
		this.transport -= drip;
		this.noteTransport -= n0Drip;
		if (n1Drip > 0) cur.transport[1] -= n1Drip;
		this.redistributed += drip + n0Drip + n1Drip;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] !== ECONOMY_TOWN) continue;
			const w = Math.max(1, pop[i]);
			this.purse[i] += drip * (w / townWeight);
			if (n0Drip > 0 && (!cur || cur.townAccepts(0, i))) this.notePurse[i] += n0Drip * (w / w0);
			if (n1Drip > 0 && cur.townAccepts(1, i)) cur.townNotes[1][i] += n1Drip * (w / w1);
		}
		if (cur) cur.syncPrimary();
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
		const m = this.model, owners = m.owners, cur = m.currencies, bank = this.bankForOwner(o), eps = this.eps();
		const avail = owners.cash[o] + owners.notesOf(o);
		if (owners.owed[o] > eps && avail > eps) {
			const pay = Math.min(avail, owners.owed[o]);
			const notePay = this.takeOwnerNotes(o, pay);
			const goldPay = pay - notePay;
			owners.cash[o] = Math.max(0, owners.cash[o] - goldPay);
			owners.owed[o] -= pay;
			this.payWageClaims(o, goldPay, this.debitSlot0, this.debitSlot1);
			this.wages += pay;
		}
		const reserve = owners.reserve[o];
		if (!owners.extracts[o] && reserve > eps && owners.cash[o] + owners.notesOf(o) < reserve) bank.request(o, reserve / RESERVE_SECONDS);
		const keep = bank.overdue[o] > 0 ? 0 : reserve;
		if (bank.principal[o] > eps && cur && cur.count > 1) {
			const rSlot = 1 - bank.slot, rBank = this.bankForSlot(rSlot), rHeld = cur.ownerNotes[rSlot][o];
			const ownFunds = owners.cash[o] + bank.ownerSlotNotes()[o] - keep;
			if (rHeld > eps && ownFunds < bank.principal[o] && !rBank.hasQueuedOwner(o)) {
				rBank.redeemOwner(o, Math.min(rHeld, bank.principal[o] - Math.max(0, ownFunds)));
			}
		}
		bank.service(o, owners.cash[o] + bank.ownerSlotNotes()[o] - keep);
		if (bank.principal[o] > eps) return;
		const surplus = owners.cash[o] + owners.notesOf(o) - Math.max(owners.capital[o], reserve * (RESERVE_HORIZON_SECONDS / RESERVE_SECONDS));
		const batch = BONUS_BATCH * this.unitScale();
		if (surplus <= eps || surplus < batch) return;
		const n0 = Math.min(surplus, owners.notes[o]);
		const n1 = cur && cur.count > 1 ? Math.min(surplus - n0, cur.ownerNotes[1][o]) : 0;
		const goldBonus = surplus - n0 - n1;
		const paid = m.workers.payCredited(o, goldBonus, n0, n1);
		this.wages += paid;
		this.bonuses += paid;
	}
}

if (typeof module === 'object') module.exports = { GoldMoney, START_GOLD_PER_WORKER, START_SHARES, WALLET_REFERENCE };
