// Owns: conserved gold — municipal & resident purses, firm tills, carried wallets, custody, bills, taxes, owner/bank hand-offs and [g] scale.
// Edit for: starting gold calibration and bank seed, wage-at-entry handoff, owner cash draws, living/rest tax, streams and the [g] reference.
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
		owed: new Float64Array(ECONOMY_SIZE),
		ask: new Float64Array(ECONOMY_SIZE),
		nextAsk: new Float64Array(ECONOMY_SIZE),
		scratch: makeScratch(1 << receiver, Infinity, FLOW_RATE)
	};
}

// Gold is conserved across town vaults, resident purses, mobile worker wallets (laborGold/depletedGold)
// and seller payment streams. Firms hand wages directly into workers' carried wallets at the work cell.
class GoldMoney {
	constructor(model) {
		this.model = model;
		this.startGoldPerWorker = START_GOLD_PER_WORKER;
		this.custody = 0;
		this.unit = START_GOLD_PER_WORKER;
		this.purse = new Float64Array(ECONOMY_SIZE);
		this.workerPurse = new Float64Array(ECONOMY_SIZE);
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
		this.custody = 0;
		this.model.owners.reset();
		this.model.bank.reset();
		for (const stream of this.streams) {
			stream.coin.fill(0);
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
	// divides by in derived mode, so 0.5, 1 and 10 g/worker scenes run the same real flows.
	unitScale() {
		const people = this.model.totalWorkers() / WORKER_PER_POP;
		if (people <= 0) return 1;
		const supply = this.seeded + this.mined;
		return supply > 0 ? supply / people / REF_GOLD_PER_POP : 1;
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
	fundBank() {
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
	// vanishes and never re-enters circulation as unowned wage coins.
	release(i) {
		this.custody += this.purse[i] + this.workerPurse[i];
		this.purse[i] = 0;
		this.workerPurse[i] = 0;
		for (const stream of this.streams) stream.owed[i] = 0;
		this.model.owners.unbind(i);
	}

	orphan(i, amount) {
		if (amount <= 0) return;
		if (this.model.actors[i] === ECONOMY_TOWN) this.workerPurse[i] += amount;
		else this.streams[PAY_WAGE].coin[i] += amount;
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

	spendable(i) {
		return Math.max(0, this.purse[i] - this.owedAt(i));
	}

	creditCool(i, budget) {
		return 1 + this.owedAt(i) / (budget + 1e-9);
	}

	townCool(i, budget) {
		const spend = this.spendable(i);
		if (spend <= 0) return Infinity;
		return (spend >= budget ? 1 : budget / spend) * this.creditCool(i, budget);
	}

	taxPerPop(i) {
		const m = this.model;
		const mult = m.derived ? (m.taxMult[i] || 1) : 1;
		const workerGold = this.workerPurse[i] + m.workerGoldAt(i);
		return (workerGold / WORKER_SECONDS) * mult / Math.max(1, m.pop[i]);
	}

	payRestTax(i, restTax, netSavings) {
		this.purse[i] += restTax;
		this.taxes += restTax;
		this.workerPurse[i] += netSavings;
	}

	// The wage is fixed when a worker sits into the firm pool: paid at once into the arriving wallet so later
	// overflow cannot cut its pay; an empty purse leaves the remainder owed as back-pay.
	payOnEntry(i, amount) {
		if (this.purse[i] < amount) this.drawOwner(i, amount - this.purse[i]);
		const pay = Math.min(amount, this.purse[i]);
		this.purse[i] -= pay;
		this.model.laborFlow.gold[i] += pay;
		this.wages += pay;
		this.streams[PAY_WAGE].owed[i] += amount - pay;
	}

	// Back-pay splits proportionally across on-site pool and shift-finished workers; orphan back-pay uses coin.
	payWorkers(i, amount) {
		if (amount <= 0) return;
		const m = this.model;
		const onSite = m.labor[i] + m.depleted[i];
		if (onSite > 1e-12) {
			const toDepleted = amount * (m.depleted[i] / onSite);
			m.depletedFlow.gold[i] += toDepleted;
			m.laborFlow.gold[i] += amount - toDepleted;
		} else {
			this.streams[PAY_WAGE].coin[i] += amount;
		}
		this.wages += amount;
	}

	// Settled residents pay ongoing living tax in proportion to supplied comfort and wait-pool crowding;
	// municipal surpluses recycle through surplusCool fee relief (towns.js), never as cash rebates.
	collectTax(i, comfort) {
		const mult = this.model.derived ? this.model.towns.townEffectiveMult(i) : 1;
		const share = Math.min(0.5, this.taxShare * mult);
		const taxPaid = this.workerPurse[i] * share * comfort;
		this.workerPurse[i] -= taxPaid;
		this.purse[i] += taxPaid;
		this.taxes += taxPaid;
		return taxPaid / ECONOMY_DT;
	}

	held(i) {
		let coins = 0;
		for (let k = 0; k < this.streams.length; k++) coins += this.streams[k].coin[i];
		return this.purse[i] + this.workerPurse[i] + this.model.workerGoldAt(i) + coins;
	}

	total() {
		let sum = this.custody + this.model.owners.totalCash() + this.model.bank.reserve;
		for (let i = 0; i < ECONOMY_SIZE; i++) sum += this.held(i);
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
			if (actor === ECONOMY_TOWN) workerPurse[i] += streams[inbound].coin[i];
			else purse[i] += streams[inbound].coin[i];
			streams[inbound].coin[i] = 0;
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
		if (owed <= 0 || purse[i] <= 0) return;
		const share = Math.min(1, purse[i] / owed);
		for (let k = 0; k < streams.length; k++) {
			const pay = streams[k].owed[i] * share;
			purse[i] -= pay;
			streams[k].owed[i] -= pay;
			this.settled += pay;
			if (k === PAY_WAGE) this.payWorkers(i, pay);
			else streams[k].coin[i] += pay;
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

	// A short till draws its 1/facilities share of pooled owner cash, borrowing working capital first when the
	// owner cannot cover it (F1: existing reserve gold only).
	drawOwner(i, want) {
		const m = this.model, owners = m.owners, o = owners.ownerAt(i);
		if (!o || want <= 1e-12) return 0;
		const budget = owners.budget(o);
		const lent = budget < want ? m.bank.request(o, want - budget, this.costRate(i, m.actors[i])) : 0;
		// A fresh loan was sized for this site's shortfall, so it may draw past its pooled share.
		const draw = Math.min(want, lent > 0 ? owners.cash[o] : budget);
		if (draw <= 0) return 0;
		owners.cash[o] -= draw;
		this.purse[i] += draw;
		return draw;
	}

	// Surplus above the till reserve services the owner's loan, refills sister sites that were short last tick,
	// and only then leaves as shift bonuses.
	payFirmSurplus(i, actor) {
		const m = this.model, recipe = m.optimizer.recipes[actor];
		if (!recipe) return;
		const costRate = this.costRate(i, actor);
		let payout = Math.max(0, this.purse[i] - costRate * RESERVE_SECONDS) * this.payoutShare;
		if (payout <= 0) return;
		this.purse[i] -= payout;
		const owners = m.owners, o = owners.ownerAt(i);
		if (o) {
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
