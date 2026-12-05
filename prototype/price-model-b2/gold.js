// Owns: conserved gold — municipal & resident purses, firm tills, carried wallets, custody, bills, taxes,
// owner/bank hand-offs and the [g] scale — plus the F3 credit-note companions on every wallet touch.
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

function makeStream(receiver) {
	return {
		receiver,
		coin: new Float64Array(ECONOMY_SIZE),
		notes: new Float64Array(ECONOMY_SIZE),
		owed: new Float64Array(ECONOMY_SIZE),
		ask: new Float64Array(ECONOMY_SIZE),
		nextAsk: new Float64Array(ECONOMY_SIZE),
		scratch: makeScratch(1 << receiver, Infinity, FLOW_RATE)
	};
}

// Gold is conserved across town vaults, resident purses, mobile worker wallets (laborGold/depletedGold)
// and seller payment streams. Firms hand wages directly into workers' carried wallets at the work cell.
// Notes (plan M.4 F3) are the bank's own paper: they ride the same wallet fields as exact companions and
// are never counted as gold on the map.
class GoldMoney {
	constructor(model) {
		this.model = model;
		this.startGoldPerWorker = START_GOLD_PER_WORKER;
		this.custody = 0;
		this.unit = START_GOLD_PER_WORKER;
		this.purse = new Float64Array(ECONOMY_SIZE);
		this.workerPurse = new Float64Array(ECONOMY_SIZE);
		this.notePurse = model.currencies ? model.currencies.townNotes[0] : new Float64Array(ECONOMY_SIZE);
		this.noteResident = new Float64Array(ECONOMY_SIZE);
		this.noteTill = new Float64Array(ECONOMY_SIZE);
		this.noteTransport = 0;
		this.noteCustody = 0;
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

	reset() {
		this.purse.fill(0);
		this.workerPurse.fill(0);
		this.noteResident.fill(0);
		this.noteTill.fill(0);
		this.custody = 0;
		this.noteTransport = this.noteCustody = 0;
		if (this.model.currencies) this.model.currencies.reset();
		this.notePurse = this.model.currencies ? this.model.currencies.townNotes[0] : this.notePurse;
		this.model.owners.reset();
		this.model.bank.reset();
		for (const stream of this.streams) {
			stream.coin.fill(0);
			stream.notes.fill(0);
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
		const notes = this.model.creditOn ? this.model.bank.noteLiability : 0;
		return notes > 0 ? notes / people / REF_GOLD_PER_POP : 1;
	}

	eps() {
		const supply = this.seeded + this.mined;
		const notes = this.model.creditOn ? this.model.bank.noteLiability : 0;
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

	// The bank reserve is chartered from the scenario's town gold (never minted), keeping each town's purse split.
	// With an explicit amount this instead funds the reserve directly and books it as seeded gold (test helper,
	// mirrors the particle lab's fundBank(amount)) so the gold identity still holds.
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
		bank.fund(moved);
		this.unit = this.unitScale();
	}

	// An erased town's treasury is an estate: it goes to the non-dripping custody bucket, never
	// vanishes and never re-enters circulation as unowned wage coins. Its notes — resident purse,
	// till and in-flight stream notes — become note custody, still a live bank liability.
	release(i) {
		this.custody += this.purse[i] + this.workerPurse[i];
		this.noteCustody += this.noteResident[i];
		this.noteResident[i] = 0;
		this.purse[i] = 0;
		this.workerPurse[i] = 0;
		for (const stream of this.streams) {
			stream.owed[i] = 0;
			this.noteCustody += stream.notes[i];
			stream.notes[i] = 0;
		}
		this.noteCustody += this.noteTill[i];
		this.noteTill[i] = 0;
		// The town's note purse is stranded with the estate: move it to note custody before the issuer
		// drops the town's acceptance stamp, so the notes stay a live bank liability.
		this.noteCustody += this.notePurse[i];
		if (this.model.currencies) {
			this.model.currencies.releaseTown(i);
			this.model.currencies.syncPrimary();
		} else {
			this.notePurse[i] = 0;
		}
		this.model.owners.unbind(i);
	}

	orphan(i, amount) {
		if (amount <= 0) return;
		if (this.model.actors[i] === ECONOMY_TOWN) this.workerPurse[i] += amount;
		else this.streams[PAY_WAGE].coin[i] += amount;
	}

	// Dead-worker and erased-site note estates: notes leave circulation as custody, never vanish and never mint.
	orphanNotes(i, amount) {
		if (amount <= 0) return;
		this.noteCustody += amount;
		if (this.model.currencies) this.model.currencies.syncPrimary();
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
		const cur = this.model.currencies;
		if (!cur) return true;
		return cur.townAcceptsNotes(i);
	}

	townSpendable(i) {
		return this.purse[i] + (this.model.currencies ? this.model.currencies.townSpendableNotes(i) : this.notePurse[i]);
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
		return this.model.actors[i] === ECONOMY_TOWN && this.townAcceptsNotes(i) ? this.noteResident[i] : 0;
	}

	residentNotesTotal() {
		let sum = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += this.noteResident[i];
		return sum;
	}

	noteTillTotal() {
		let sum = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += this.noteTill[i];
		return sum;
	}

	carriedNotes() {
		const m = this.model;
		return m.laborFlow.notes ? m.laborFlow.notes.reduce((s, v) => s + v, 0) + m.depletedFlow.notes.reduce((s, v) => s + v, 0) : 0;
	}

	residentWealth(i) {
		return this.workerPurse[i] + this.noteResident[i];
	}

	siteWealth(i) {
		return this.residentWealth(i) + this.model.workerGoldAt(i) + this.model.workerNotesAt(i);
	}

	// Records a rest-fee payment: `noteAmount` notes (already removed from the payer's wallet) land in the
	// town's note purse, `restTax` gold moves from the municipal side, and `netSavings` gold returns to the
	// resident purse. Taxes count the full value paid, gold and notes alike.
	payRestTax(i, restTax, netSavings, noteAmount = 0) {
		this.notePurse[i] += noteAmount;
		this.purse[i] += restTax;
		this.taxes += restTax + noteAmount;
		this.workerPurse[i] += netSavings;
	}

	// The wage is fixed when a worker sits into the firm pool: paid at once into the arriving wallet so later
	// overflow cannot cut its pay; an empty purse leaves the remainder owed as back-pay. Notes are paid
	// notes-first from the firm till into the wallet's note companion.
	payOnEntry(i, amount) {
		if (this.purse[i] + this.noteTill[i] < amount) this.drawOwner(i, amount - this.purse[i] - this.noteTill[i]);
		const notes = Math.min(amount, this.noteTill[i]);
		this.noteTill[i] -= notes;
		const pay = Math.min(amount - notes, this.purse[i]);
		this.purse[i] -= pay;
		this.model.laborFlow.gold[i] += pay;
		this.model.laborFlow.notes[i] += notes;
		this.wages += pay + notes;
		this.streams[PAY_WAGE].owed[i] += amount - pay - notes;
	}

	// Back-pay splits proportionally across on-site pool and shift-finished workers, notes first;
	// orphan back-pay uses coin/note companions.
	payWorkers(i, amount) {
		if (amount <= 0) return;
		const notes = Math.min(amount, this.noteTill[i]);
		this.noteTill[i] -= notes;
		this.deliverWorkers(i, amount - notes, notes);
	}

	// Wage credit split across on-site pool and shift-finished workers; both legs' source wallets
	// (noteTill / notePurse, purse) are already decremented by the caller, so the credit is single.
	deliverWorkers(i, gold, notes) {
		const m = this.model;
		if (gold <= 0 && notes <= 0) return;
		const onSite = m.labor[i] + m.depleted[i];
		if (onSite > 1e-12) {
			const share = m.depleted[i] / onSite;
			m.depletedFlow.gold[i] += gold * share;
			m.laborFlow.gold[i] += gold * (1 - share);
			m.depletedFlow.notes[i] += notes * share;
			m.laborFlow.notes[i] += notes * (1 - share);
		} else {
			this.streams[PAY_WAGE].coin[i] += gold;
			this.streams[PAY_WAGE].notes[i] += notes;
		}
		this.wages += gold + notes;
	}

	// Settled residents pay ongoing living tax in proportion to supplied comfort and wait-pool crowding;
	// municipal surpluses recycle through surplusCool fee relief (towns.js), never as cash rebates.
	collectTax(i, comfort) {
		const mult = this.model.derived ? this.model.towns.townEffectiveMult(i) : 1;
		const share = Math.min(0.5, this.taxShare * mult);
		const total = (this.workerPurse[i] + this.acceptedResidentNotes(i)) * share * comfort;
		const notes = Math.min(total, this.noteResident[i]);
		this.noteResident[i] -= notes;
		this.notePurse[i] += notes;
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
		let sum = this.notePurse[i] + this.noteResident[i] + this.noteTill[i];
		const m = this.model;
		if (m.laborFlow.notes) sum += m.laborFlow.notes[i] + m.depletedFlow.notes[i];
		for (const stream of this.streams) sum += stream.notes[i];
		return sum;
	}

	total() {
		let sum = this.custody + this.model.owners.totalCash() + this.model.bank.reserve;
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += this.held(i);
		return sum;
	}

	// Every note held anywhere in the cell — resident purses, firm tills, in-flight streams and the
	// carried labor/depleted flow wallets, transport custody and note custody — always equal to the
	// bank's outstanding note liability.
	noteTotal() {
		let sum = this.noteCustody + this.noteTransport + this.carriedNotes();
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			sum += this.noteResident[i] + this.noteTill[i] + this.notePurse[i];
		}
		for (const stream of this.streams) sum += stream.notes.reduce((s, v) => s + v, 0);
		for (const o of this.model.owners.notes) sum += o;
		return sum;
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
		this.model.bank.step();
		for (const stream of this.streams) this.model.transport(stream.scratch, stream.coin, stream.ask);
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

	settle(i, actor) {
		const { purse, workerPurse, streams } = this;
		const inbound = this.inbound[actor];
		if (inbound >= 0) {
			const stream = streams[inbound];
			if (actor === ECONOMY_TOWN) {
				workerPurse[i] += stream.coin[i];
				this.noteResident[i] += stream.notes[i];
			} else {
				purse[i] += stream.coin[i];
				this.noteTill[i] += stream.notes[i];
			}
			stream.coin[i] = 0;
			stream.notes[i] = 0;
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
		// Firms pay from their till (notes first); towns pay their purchase bills notes-first from the
		// accepted note purse, gold for the remainder.
		const isTown = this.model.actors[i] === ECONOMY_TOWN;
		let noteAvail = isTown ? (this.townAcceptsNotes(i) ? this.notePurse[i] : 0) : this.noteTill[i];
		if (purse[i] <= 0 && noteAvail <= 0) return;
		const share = Math.min(1, (purse[i] + noteAvail) / owed);
		for (let k = 0; k < streams.length; k++) {
			const pay = streams[k].owed[i] * share;
			if (pay <= 0) continue;
			const notes = Math.min(pay, noteAvail);
			noteAvail -= notes;
			if (isTown) this.notePurse[i] -= notes;
			else this.noteTill[i] -= notes;
			const gold = pay - notes;
			purse[i] -= gold;
			streams[k].owed[i] -= pay;
			this.settled += pay;
			if (k === PAY_WAGE) this.deliverWorkers(i, gold, notes);
			else {
				streams[k].coin[i] += gold;
				streams[k].notes[i] += notes;
			}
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
		const lent = budget < want ? m.bank.request(o, want - budget, this.costRate(i, m.actors[i])) : 0;
		// A fresh loan was sized for this site's shortfall, so it may draw past its pooled share.
		const draw = Math.min(want, lent > 0 ? owners.cash[o] + owners.notes[o] : budget);
		if (draw <= 0) return 0;
		const notes = Math.min(draw, owners.notes[o]);
		owners.notes[o] -= notes;
		this.noteTill[i] += notes;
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
		const owners = m.owners, o = owners.ownerAt(i);
		// A note loan retires the bank's own notes: the firm's unspent note till is the owner's
		// paper returning, so credit it to the owner's note wallet before servicing — even when
		// there is no gold surplus to pay out.
		if (o && m.bank.noteLoan[o] && this.noteTill[i] > 1e-12) {
			owners.notes[o] += this.noteTill[i];
			this.noteTill[i] = 0;
		}
		const costRate = this.costRate(i, actor);
		let payout = Math.max(0, this.purse[i] - costRate * RESERVE_SECONDS) * this.payoutShare;
		if (payout <= 0) return;
		this.purse[i] -= payout;
		if (o) {
			// service() returns the gold leg only: a note loan retires owner notes inside the bank.
			if (m.bank.debt(o) > 0) payout -= m.bank.service(o, payout);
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

if (typeof module === 'object') module.exports = { GoldMoney };
