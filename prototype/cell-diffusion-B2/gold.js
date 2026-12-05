// Owns: conserved gold — municipal & resident purses, firm tills, carried wallets, custody, bills, taxes,
// owner/bank hand-offs and the [g] scale — plus the F3 credit-note companions (one per issuer slot) on every wallet touch.
// Edit for: starting gold calibration and bank seed, wage-at-entry handoff, owner cash draws, living/rest tax,
// streams and the [g] reference.
'use strict';

// Fixed-price mode uses this reference; scenario funding does not.
const START_PRICE = 4;
const START_GOLD_PER_WORKER = 1;
const PURSE_SECONDS = 15;
const WORKER_SECONDS = 10;
const RESERVE_SECONDS = 4;
const GOLD_RATE = 0.4;
const GOLD_YIELD = GOLD_RATE / (SOURCE_RATE * GOLD_LABOR);
const START_TAX_PER_POP = START_PRICE / (INPUT_SHARE * (GOODS_COMFORT / TOWN_GOODS_NEED));
const ASK_LEVEL = 1;
const PAYOUT_RATE = 1;
const PAY_COAL = 0;
const PAY_GOODS = 1;
const PAY_WAGE = 2;
const PAY_WOOD = 3;
const PAY_FOOD = 4;
// Circulating gold per population-equivalent of the reference scene, so unitScale() reads 1 at 1 g/worker.
const REF_GOLD_PER_POP = START_TAX_PER_POP * (WORKER_SECONDS + INPUT_SHARE * PURSE_SECONDS);

// A stream advects its payment value (gold + notes) along the seller ask field; gold (`coin`) and each
// issuer's notes ride along as exact companions, so note payments reach the seller like coin does.
function makeStream(receiver) {
	const scratch = makeScratch(1 << receiver, Infinity, FLOW_RATE, -1, 0, 0, true, false, false, true);
	return {
		receiver,
		value: new Float64Array(ECONOMY_SIZE),
		coin: scratch.gold,
		notes: scratch.notes,
		noteSlots: scratch.noteSlots,
		owed: new Float64Array(ECONOMY_SIZE),
		ask: new Float64Array(ECONOMY_SIZE),
		nextAsk: new Float64Array(ECONOMY_SIZE),
		scratch
	};
}

// Gold is conserved across town vaults, resident purses, mobile worker wallets (laborGold/depletedGold)
// and seller payment streams. Firms hand wages directly into workers' carried wallets at the work cell.
// Notes (plan M.4 F3) are each issuer's own paper: one companion column per issuer slot rides every wallet
// field, never counted as gold on the map. Slot-0 names (notePurse, noteResident, noteTill) alias Bank A.
class GoldMoney {
	constructor(model) {
		this.model = model;
		this.startGoldPerWorker = START_GOLD_PER_WORKER;
		this.custody = 0;
		this.unit = START_GOLD_PER_WORKER;
		this.purse = new Float64Array(ECONOMY_SIZE);
		this.workerPurse = new Float64Array(ECONOMY_SIZE);
		this.purseNotes = model.currencies.townNotes;
		this.residentNotes = Array.from({ length: CURRENCY_CAP }, () => new Float64Array(ECONOMY_SIZE));
		this.tillNotes = Array.from({ length: CURRENCY_CAP }, () => new Float64Array(ECONOMY_SIZE));
		this.notePurse = this.purseNotes[0];
		this.noteResident = this.residentNotes[0];
		this.noteTill = this.tillNotes[0];
		this.streams = [makeStream(ECONOMY_MINE), makeStream(ECONOMY_FACTORY), makeStream(ECONOMY_TOWN), makeStream(ECONOMY_SAWMILL), makeStream(ECONOMY_FARM)];
		this.inbound = new Int8Array(ECONOMY_GARDEN + 1).fill(-1);
		this.inbound[ECONOMY_MINE] = PAY_COAL;
		this.inbound[ECONOMY_FACTORY] = PAY_GOODS;
		this.inbound[ECONOMY_TOWN] = PAY_WAGE;
		this.inbound[ECONOMY_SAWMILL] = PAY_WOOD;
		this.inbound[ECONOMY_FARM] = PAY_FOOD;
		this.taxShare = (1 - REST_TAX_SHARE) * (1 - Math.exp(-ECONOMY_DT / WORKER_SECONDS));
		this.payoutShare = 1 - Math.exp(-ECONOMY_DT * PAYOUT_RATE);
	}

	get noteCustody() { return this.model.currencies.custody[0]; }
	set noteCustody(v) { this.model.currencies.custody[0] = v; }

	reset() {
		const m = this.model;
		this.purse.fill(0);
		this.workerPurse.fill(0);
		for (let k = 0; k < CURRENCY_CAP; k++) {
			this.residentNotes[k].fill(0);
			this.tillNotes[k].fill(0);
		}
		this.custody = 0;
		m.banks = m.issuerCount > 1 ? m.bankPair : m.bankSolo;
		m.currencies.reset();
		if (m.issuerCount > 1) m.currencies.charter('Bank B');
		m.owners.reset();
		for (const bank of m.bankPair) bank.reset(); // an idle Bank B keeps no stale reserve or loans
		for (const stream of this.streams) {
			stream.value.fill(0);
			stream.owed.fill(0);
			stream.ask.fill(0);
			clearScratch(stream.scratch);
		}
		this.seeded = this.mined = this.settled = this.wages = this.taxes = 0;
		this.mineRate = this.wageRate = this.taxRate = 0;
		const { actors } = this.model;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] === ECONOMY_TOWN) this.seed(i);
		}
		this.model.owners.bindScene();
		this.fundBank();
		if (this.model.ticks === 0) {
			if (this.model.workforce) this.model.workforce.resetResidents();
			if (this.model.farms) this.model.farms.syncActors();
		}
		this.unit = this.unitScale();
	}

	// Live circulating gold per population-equivalent: the [g^1] reference every nominal anchor
	// divides by in derived mode, so 0.5, 1 and 10 g/worker scenes run the same real flows. A zero-gold
	// credit scene falls back to the outstanding note liability so the nominal scale never vanishes.
	unitScale() {
		const people = this.model.totalWorkers() / WORKER_PER_POP;
		if (people <= 0) return 1;
		const supply = this.seeded + this.mined;
		if (supply > 0) return supply / people / REF_GOLD_PER_POP;
		const notes = this.model.creditOn ? this.noteLiability() : 0;
		return notes > 0 ? notes / people / REF_GOLD_PER_POP : 1;
	}

	bankReserve() {
		let sum = 0;
		for (const bank of this.model.banks) sum += bank.reserve;
		return sum;
	}

	noteLiability() {
		let sum = 0;
		for (const bank of this.model.banks) sum += bank.noteLiability;
		return sum;
	}

	eps() {
		const supply = this.seeded + this.mined;
		const notes = this.model.creditOn ? this.noteLiability() : 0;
		const base = supply > 0 ? supply : notes;
		return Math.max(1e-30, base * 1e-12);
	}

	seed(i) {
		const total = START_POP * this.startGoldPerWorker;
		const workerGold = total * WORKER_SECONDS / (WORKER_SECONDS + INPUT_SHARE * PURSE_SECONDS);
		const townGold = total - workerGold;
		this.workerPurse[i] += workerGold;
		this.purse[i] += townGold;
		this.seeded += workerGold + townGold;
		this.unit = this.unitScale();
	}

	// The bank reserve is chartered from the scenario's town gold (never minted), keeping each town's purse split;
	// two issuers split it evenly. With an explicit amount this instead funds Bank A directly and books it as
	// seeded gold (test helper, mirrors the particle lab's fundBank(amount)) so the gold identity still holds.
	fundBank(amount) {
		if (amount > 0) {
			this.seeded += amount;
			this.model.bank.fund(amount);
			this.unit = this.unitScale();
			return;
		}
		const bank = this.model.bank, share = bank.enabled ? Math.min(1, Math.max(0, bank.seedShare)) : 0;
		if (share <= 0) return;
		let moved = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (this.model.actors[i] !== ECONOMY_TOWN) continue;
			const fromTown = this.purse[i] * share, fromResidents = this.workerPurse[i] * share;
			this.purse[i] -= fromTown;
			this.workerPurse[i] -= fromResidents;
			moved += fromTown + fromResidents;
		}
		const banks = this.model.banks;
		for (let k = 0; k < banks.length; k++) banks[k].fund(moved / banks.length);
		this.unit = this.unitScale();
	}

	// An erased town's treasury is an estate: it goes to the non-dripping custody bucket, never
	// vanishes and never re-enters circulation as unowned wage coins. Its notes — resident purse,
	// till, town purse and in-flight stream notes — become note custody, still a live bank liability.
	release(i) {
		this.custody += this.purse[i] + this.workerPurse[i];
		this.purse[i] = 0;
		this.workerPurse[i] = 0;
		for (const stream of this.streams) stream.owed[i] = 0;
		for (let k = 0; k < CURRENCY_CAP; k++) {
			this.orphanNotes(i, this.residentNotes[k][i] + this.tillNotes[k][i], k);
			this.residentNotes[k][i] = this.tillNotes[k][i] = 0;
			for (const stream of this.streams) {
				stream.value[i] -= stream.noteSlots[k][i];
				this.orphanNotes(i, stream.noteSlots[k][i], k);
				stream.noteSlots[k][i] = 0;
			}
		}
		this.model.currencies.releaseTown(i);
		this.model.owners.unbind(i);
	}

	orphan(i, amount) {
		if (amount <= 0) return;
		if (this.model.actors[i] === ECONOMY_TOWN) this.workerPurse[i] += amount;
		else this.streams[PAY_WAGE].coin[i] += amount;
	}

	// Dead-worker and erased-site note estates: notes leave circulation as custody, never vanish and never mint.
	orphanNotes(i, amount, slot = 0) {
		if (amount > 0) this.model.currencies.custody[slot] += amount;
	}

	// Moves `ratio` of every issuer's notes at from[k][i] to to[k][j] (proportional wallet moves); returns the total.
	shiftNotes(from, i, to, j, ratio) {
		let moved = 0;
		for (let k = 0; k < CURRENCY_CAP; k++) {
			const n = from[k][i] * ratio;
			if (n <= 0) continue;
			from[k][i] = Math.max(0, from[k][i] - n);
			to[k][j] += n;
			moved += n;
		}
		return moved;
	}

	// Drops `ratio` of every issuer's notes at slots[k][i] into note custody (deaths).
	orphanNoteShare(slots, i, ratio) {
		for (let k = 0; k < CURRENCY_CAP; k++) {
			const n = slots[k][i] * ratio;
			if (n <= 0) continue;
			slots[k][i] = Math.max(0, slots[k][i] - n);
			this.orphanNotes(i, n, k);
		}
	}

	// Pays up to `want` from wallets[k][i] into sink[k][j], issuer slots in order; at a town only accepted
	// issuers count (M.5). Returns the amount moved.
	moveNotes(wallets, i, sink, j, want, town) {
		let moved = 0;
		for (let k = 0; k < CURRENCY_CAP && moved < want; k++) {
			if (town && !this.townAcceptsSlot(k, i)) continue;
			const n = Math.min(want - moved, wallets[k][i]);
			if (n <= 0) continue;
			wallets[k][i] -= n;
			sink[k][j] += n;
			moved += n;
		}
		return moved;
	}

	sumNotes(slots, i) {
		return slots[0][i] + slots[1][i];
	}

	acceptedNotes(slots, i) {
		let sum = 0;
		for (let k = 0; k < CURRENCY_CAP; k++) if (this.townAcceptsSlot(k, i)) sum += slots[k][i];
		return sum;
	}

	dig(i, amount) {
		this.purse[i] += amount;
		this.mined += amount;
	}

	bill(i, stream, amount) {
		this.streams[stream].owed[i] += amount;
	}

	owedAt(i) {
		let sum = 0;
		for (let k = 0; k < this.streams.length; k++) sum += this.streams[k].owed[i];
		return sum;
	}

	townAcceptsNotes(i) {
		return this.model.currencies.townAcceptsNotes(i);
	}

	townAcceptsSlot(k, i) {
		return this.model.currencies.townAccepts(k, i);
	}

	townSpendable(i) {
		return this.purse[i] + this.model.currencies.townSpendableNotes(i);
	}

	// Spendable funds at a cell: a town's accepted purse less owed bills; a firm's till holds gold only
	// (its notes sit in noteTill and are drawn notes-first when paying).
	spendable(i) {
		if (this.model.actors[i] === ECONOMY_TOWN) return Math.max(0, this.townSpendable(i) - this.owedAt(i));
		return Math.max(0, this.purse[i] - this.owedAt(i));
	}

	creditCool(i, budget) {
		return 1 + this.owedAt(i) / (budget + 1e-9);
	}

	townCool(i, budget) {
		const cash = this.townSpendable(i);
		if (cash <= 0) return this.model.creditOn && !this.model.creditStop && this.townAcceptsNotes(i) ? 6 : Infinity;
		return (cash >= budget ? 1 : budget / cash) * this.creditCool(i, budget);
	}

	taxPerPop(i) {
		const m = this.model;
		const mult = m.derived ? (m.taxMult[i] || 1) : 1;
		const workerGold = this.workerPurse[i] + this.acceptedResidentNotes(i) + m.workerGoldAt(i);
		return (workerGold / WORKER_SECONDS) * mult / Math.max(1, m.pop[i]);
	}

	// Resident notes count as spendable wealth only at towns that accept the issuer's paper (M.5).
	acceptedResidentNotes(i) {
		return this.model.actors[i] === ECONOMY_TOWN ? this.acceptedNotes(this.residentNotes, i) : 0;
	}

	residentNotesTotal() {
		return slotTotal(this.residentNotes[0]) + slotTotal(this.residentNotes[1]);
	}

	noteTillTotal() {
		return slotTotal(this.tillNotes[0]) + slotTotal(this.tillNotes[1]);
	}

	carriedNotes() {
		return this.carriedSlot(0) + this.carriedSlot(1);
	}

	carriedSlot(k) {
		const m = this.model;
		return slotTotal(m.laborFlow.noteSlots[k]) + slotTotal(m.depletedFlow.noteSlots[k]);
	}

	streamSlot(k) {
		let sum = 0;
		for (const stream of this.streams) sum += slotTotal(stream.noteSlots[k]);
		return sum;
	}

	// Issuer k's notes in money-owned wallet fields (resident, till, carried, streams); town purses, owner
	// wallets and custody are summed by Currencies.publicNotes.
	walletNotes(k) {
		return slotTotal(this.residentNotes[k]) + slotTotal(this.tillNotes[k]) + this.carriedSlot(k) + this.streamSlot(k);
	}

	tillTotal(i) {
		return this.tillNotes[0][i] + this.tillNotes[1][i];
	}

	residentWealth(i) {
		return this.workerPurse[i] + this.sumNotes(this.residentNotes, i);
	}

	siteWealth(i) {
		return this.residentWealth(i) + this.model.workerGoldAt(i) + this.model.workerNotesAt(i);
	}

	// Records a rest-fee payment: `restTax` gold moves to the municipal side and `netSavings` gold returns to
	// the resident purse. Taxes count the full value paid, gold and notes alike.
	payRestTax(i, restTax, netSavings, noteAmount = 0) {
		this.purse[i] += restTax;
		this.taxes += restTax + noteAmount;
		this.workerPurse[i] += netSavings;
	}

	// Arriving rested workers bring `share` of the carried notes of every issuer the town accepts: `taxNotes`
	// of that value (slot order) lands in the town's note purse, the rest in the resident purse.
	restNotes(i, share, taxNotes) {
		const carried = this.model.depletedFlow.noteSlots;
		let tax = taxNotes;
		for (let k = 0; k < CURRENCY_CAP; k++) {
			if (!this.townAcceptsSlot(k, i)) continue;
			const leave = carried[k][i] * share;
			if (leave <= 0) continue;
			const toTown = Math.min(tax, leave);
			tax -= toTown;
			carried[k][i] = Math.max(0, carried[k][i] - leave);
			this.purseNotes[k][i] += toTown;
			this.residentNotes[k][i] += leave - toTown;
		}
	}

	// The wage is fixed when a worker sits into the firm pool: paid at once into the arriving wallet so later
	// overflow cannot cut its pay; an empty purse leaves the remainder owed as back-pay. Notes are paid
	// notes-first from the firm till into the wallet's note companion.
	payOnEntry(i, amount) {
		const held = this.purse[i] + this.tillTotal(i);
		if (held < amount) this.drawOwner(i, amount - held);
		const notes = this.moveNotes(this.tillNotes, i, this.model.laborFlow.noteSlots, i, amount, false);
		const pay = Math.min(amount - notes, this.purse[i]);
		this.purse[i] -= pay;
		this.model.laborFlow.gold[i] += pay;
		this.wages += pay + notes;
		this.streams[PAY_WAGE].owed[i] += amount - pay - notes;
	}

	// Back-pay splits proportionally across on-site pool and shift-finished workers, notes first;
	// orphan back-pay uses coin/note companions.
	payWorkers(i, amount) {
		if (amount <= 0) return;
		const notes = Math.min(amount, this.tillTotal(i));
		this.deliverWorkers(i, amount - notes, this.tillNotes, notes, false);
	}

	// Wage credit split across on-site pool and shift-finished workers. The gold leg was already deducted by
	// the caller; `notes` are moved here from wallets[k][i] (accepted issuers only at a town), so the credit is single.
	deliverWorkers(i, gold, wallets, notes, town) {
		const m = this.model;
		if (gold <= 0 && notes <= 0) return;
		const onSite = m.labor[i] + m.depleted[i];
		let paidNotes = 0;
		if (onSite > 1e-12) {
			const share = m.depleted[i] / onSite;
			m.depletedFlow.gold[i] += gold * share;
			m.laborFlow.gold[i] += gold * (1 - share);
			paidNotes = this.moveNotes(wallets, i, m.depletedFlow.noteSlots, i, notes * share, town);
			paidNotes += this.moveNotes(wallets, i, m.laborFlow.noteSlots, i, notes - paidNotes, town);
		} else {
			const wage = this.streams[PAY_WAGE];
			wage.coin[i] += gold;
			paidNotes = this.moveNotes(wallets, i, wage.noteSlots, i, notes, town);
			wage.value[i] += gold + paidNotes;
		}
		this.wages += gold + paidNotes;
	}

	// Settled residents pay ongoing living tax in proportion to supplied comfort and wait-pool crowding;
	// municipal surpluses recycle through surplusCool fee relief (towns.js), never as cash rebates.
	collectTax(i, comfort) {
		const mult = this.model.derived ? this.model.towns.townEffectiveMult(i) : 1;
		const share = Math.min(0.5, this.taxShare * mult);
		const total = (this.workerPurse[i] + this.acceptedResidentNotes(i)) * share * comfort;
		const notes = this.moveNotes(this.residentNotes, i, this.purseNotes, i, total, true);
		const gold = total - notes;
		this.workerPurse[i] -= gold;
		this.purse[i] += gold;
		this.taxes += total;
		return total / ECONOMY_DT;
	}

	held(i) {
		let coins = 0;
		for (let k = 0; k < this.streams.length; k++) coins += this.streams[k].coin[i];
		return this.purse[i] + this.workerPurse[i] + this.model.workerGoldAt(i) + coins;
	}

	heldNotes(i) {
		const m = this.model;
		let sum = this.sumNotes(this.purseNotes, i) + this.sumNotes(this.residentNotes, i) + this.tillTotal(i) + m.workerNotesAt(i);
		for (const stream of this.streams) sum += this.sumNotes(stream.noteSlots, i);
		return sum;
	}

	total() {
		let sum = this.custody + this.model.owners.totalCash() + this.bankReserve();
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += this.held(i);
		return sum;
	}

	// Every note of every issuer held anywhere — always equal to the banks' summed outstanding note liability.
	noteTotal() {
		return this.model.currencies.allPublicNotes();
	}

	step() {
		this.unit = this.unitScale();
		this.model.owners.beginTick();
		this.updateAsks();
		const { actors } = this.model;
		const mined = this.mined, wages = this.wages, taxes = this.taxes;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i]) this.settle(i, actors[i]);
		}
		for (const bank of this.model.banks) bank.step();
		for (const stream of this.streams) this.moveStream(stream);
		this.mineRate = (this.mined - mined) / ECONOMY_DT;
		this.wageRate = (this.wages - wages) / ECONOMY_DT;
		this.taxRate = (this.taxes - taxes) / ECONOMY_DT;
	}

	updateAsks() {
		const { actors, pop, taxMult, derived } = this.model;
		const decay = this.model.decay ? PRICE_DECAY : 0;
		for (const stream of this.streams) {
			const { ask, nextAsk, receiver } = stream;
			for (let i = 0; i < ECONOMY_SIZE; i++) {
				const tax = derived ? (taxMult[i] || 1) : 1;
				const level = actors[i] === receiver ? (receiver === ECONOMY_TOWN ? ASK_LEVEL * (pop[i] / START_POP) / tax : ASK_LEVEL) : -1;
				nextAsk[i] = stepBid(ask, i, ask[i], level, decay);
			}
			stream.ask = nextAsk;
			stream.nextAsk = ask;
		}
	}

	// Payment value is rebuilt from its companions each tick so direct coin/note writes never desync it.
	moveStream(stream) {
		const { value, coin, noteSlots } = stream;
		for (let i = 0; i < ECONOMY_SIZE; i++) value[i] = coin[i] + noteSlots[0][i] + noteSlots[1][i];
		this.model.transport(stream.scratch, value, stream.ask);
	}

	settle(i, actor) {
		const { purse, workerPurse, streams } = this;
		const inbound = this.inbound[actor];
		if (inbound >= 0) {
			const stream = streams[inbound];
			const town = actor === ECONOMY_TOWN;
			if (town) workerPurse[i] += stream.coin[i];
			else purse[i] += stream.coin[i];
			this.shiftNotes(stream.noteSlots, i, town ? this.residentNotes : this.tillNotes, i, 1);
			stream.coin[i] = 0;
			stream.value[i] = 0;
		}
		this.payOwed(i);
		if (actor === ECONOMY_TOWN) return;
		const rest = this.owedAt(i);
		if (rest > 1e-12) {
			this.drawOwner(i, rest);
			this.payOwed(i);
			const left = this.owedAt(i);
			if (left > 1e-12) this.model.owners.need[this.model.owners.ownerAt(i)] += left;
		}
		this.payFirmSurplus(i, actor);
	}

	payOwed(i) {
		const { purse, streams } = this;
		const owed = this.owedAt(i);
		if (owed <= 0) return;
		// Firms pay from their till (notes first, any issuer); towns pay their purchase bills notes-first from
		// the accepted issuers' note purses, gold for the remainder.
		const isTown = this.model.actors[i] === ECONOMY_TOWN;
		const wallets = isTown ? this.purseNotes : this.tillNotes;
		let noteAvail = isTown ? this.acceptedNotes(wallets, i) : this.tillTotal(i);
		if (purse[i] <= 0 && noteAvail <= 0) return;
		const share = Math.min(1, (purse[i] + noteAvail) / owed);
		for (let k = 0; k < streams.length; k++) {
			const pay = streams[k].owed[i] * share;
			if (pay <= 0) continue;
			const want = Math.min(pay, noteAvail);
			let notes = want;
			if (k === PAY_WAGE) {
				purse[i] -= pay - want;
				this.deliverWorkers(i, pay - want, wallets, want, isTown);
			} else {
				notes = this.moveNotes(wallets, i, streams[k].noteSlots, i, want, isTown);
				purse[i] -= pay - notes;
				streams[k].coin[i] += pay - notes;
				streams[k].value[i] += pay;
			}
			noteAvail -= notes;
			streams[k].owed[i] -= pay;
			this.settled += pay;
		}
		if (purse[i] < 1e-14) purse[i] = 0;
	}

	// Gold a site needs per second at current input prices (wages included) — the till reserve and loan size reference.
	costRate(i, actor) {
		const m = this.model, recipe = m.optimizer.recipes[actor];
		if (!recipe) return 0;
		const unitRate = recipe.rate * (m.scale[i] || 1);
		let rate = 0;
		for (let k = 0; k < recipe.inputs.length; k++) {
			const inp = recipe.inputs[k];
			rate += m.pricesAt(inp.item)[i] * inp.need * unitRate;
		}
		return rate;
	}

	// A short till draws its 1/facilities share of pooled owner funds, borrowing working capital first when the
	// owner cannot cover it (F1: existing reserve gold; F3: the bank's own notes). Draws are notes-first.
	drawOwner(i, want) {
		const m = this.model, owners = m.owners, o = owners.ownerAt(i);
		if (!o || want <= 1e-12) return 0;
		const budget = owners.budget(o);
		const lent = budget < want ? m.bankFor(o).request(o, want - budget, this.costRate(i, m.actors[i])) : 0;
		// A fresh loan was sized for this site's shortfall, so it may draw past its pooled share.
		const draw = Math.min(want, lent > 0 ? owners.cash[o] + owners.noteTotal(o) : budget);
		if (draw <= 0) return 0;
		const notes = this.moveNotes(owners.noteSlots, o, this.tillNotes, i, draw, false);
		const gold = draw - notes;
		owners.cash[o] -= gold;
		this.purse[i] += gold;
		return draw;
	}

	// Surplus above the till reserve services the owner's loan, refills sister sites that were short last tick,
	// and only then leaves as shift bonuses.
	payFirmSurplus(i, actor) {
		const m = this.model, recipe = m.optimizer.recipes[actor];
		if (!recipe) return;
		const owners = m.owners, o = owners.ownerAt(i), bank = m.bankFor(o);
		// A note loan retires the bank's own notes: the firm's unspent note till is the owner's
		// paper returning, so credit it to the owner's note wallets before servicing — even when
		// there is no gold surplus to pay out.
		if (o && bank.noteLoan[o] && this.tillTotal(i) > 1e-12) this.shiftNotes(this.tillNotes, i, owners.noteSlots, o, 1);
		const costRate = this.costRate(i, actor);
		let payout = Math.max(0, this.purse[i] - costRate * RESERVE_SECONDS) * this.payoutShare;
		if (payout <= 0) return;
		this.purse[i] -= payout;
		if (o) {
			// service() returns the gold leg only: a note loan retires owner notes inside the bank.
			if (bank.debt(o) > 0) payout -= bank.service(o, payout);
			const refill = Math.min(payout, owners.needPrev[o]);
			if (refill > 0) {
				owners.cash[o] += refill;
				owners.needPrev[o] -= refill;
				payout -= refill;
			}
			if (payout <= 0) return;
		}
		// Shift bonuses go to the crew leaving this tick; a standby pool only gets them when nobody departs.
		if (m.depleted[i] > 1e-12) {
			m.depletedFlow.gold[i] += payout;
			this.wages += payout;
		} else this.payWorkers(i, payout);
	}
}

function slotTotal(col) {
	let sum = 0;
	for (let i = 0; i < col.length; i++) sum += col[i];
	return sum;
}

if (typeof module === 'object') module.exports = { GoldMoney };
