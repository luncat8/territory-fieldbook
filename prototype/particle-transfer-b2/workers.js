// Owns: the SoA worker particle pool, life-cycle transitions (including FORAGE), entry wages, room fees and watched-worker events.
// Edit for: shift work rate, personal food burn/thresholds, FIFO queue promotion and watched-worker event logging.
'use strict';

const MAX_WORKERS = 512;
const WORKER_UNIT = 1;
const WORKER_WALK_JOB = 0;
const WORKER_FIRM_POOL = 1;
const WORKER_SHIFT = 2;
const WORKER_WALK_HOME = 3;
const WORKER_TOWN_WAIT = 4;
const WORKER_ROOM = 5;
const WORKER_STILL = 6;
const WORKER_FORAGE = 7;
const WORKER_STATE_NAMES = ['Walk job', 'Firm pool', 'Shift', 'Walk home', 'Town wait', 'Room', 'Still', 'Forage'];
const WORK_RATE = 0.22;
const FOOD_BAG = 1;
const FOOD_HUNGRY = 0.06;
const FOOD_FULL = 0.92;
const FOOD_BURN_IDLE = 0.011;
const FOOD_BURN_WALK = 0.018;
const FOOD_BURN_WORK = 0.028;
const FOOD_BURN_FORAGE = 0.003;
const WATCH_LOG_CAP = 8;
const EVT_WAGE = 1;
const EVT_WAIT = 2;
const EVT_TAX = 3;
const EVT_RATION = 4;
const EVT_LEAVE = 5;
const EVT_FORAGE = 6;
const EVT_FED = 7;
const EVT_NAMES = ['', 'Wage', 'Wait', 'Tax', 'Ration', 'Leave', 'Forage', 'Fed'];

class WorkerPool {
	constructor(model) {
		this.model = model;
		this.count = 0;
		this.nextId = 0;
		this.id = new Int32Array(MAX_WORKERS);
		this.state = new Uint8Array(MAX_WORKERS);
		this.cell = new Int32Array(MAX_WORKERS);
		this.x = new Float64Array(MAX_WORKERS);
		this.y = new Float64Array(MAX_WORKERS);
		this.hx = new Float64Array(MAX_WORKERS);
		this.hy = new Float64Array(MAX_WORKERS);
		this.amount = new Float64Array(MAX_WORKERS);
		this.tired = new Float64Array(MAX_WORKERS);
		this.paidRest = new Float64Array(MAX_WORKERS);
		this.gold = new Float64Array(MAX_WORKERS);
		// Note wallet (M.4 F3): kept out of gold so the watched-ledger identity stays exact.
		this.notes = model.currencies ? model.currencies.workerNotes[0] : new Float64Array(MAX_WORKERS);
		this.food = new Float64Array(MAX_WORKERS);
		this.intent = new Float64Array(MAX_WORKERS);
		this.since = new Int32Array(MAX_WORKERS);
		// Unbonused shift labor and the owner it was worked for: bonuses follow credited work, not presence on site.
		this.credit = new Float64Array(MAX_WORKERS);
		this.creditOwner = new Int32Array(MAX_WORKERS);
		this.columns = [this.id, this.state, this.cell, this.x, this.y, this.hx, this.hy, this.amount, this.tired, this.paidRest, this.gold, this.notes, this.food, this.intent, this.since, this.credit, this.creditOwner];
		this.watchedId = -1;
		this.logHead = 0;
		this.logCount = 0;
		this.logTick = new Int32Array(WATCH_LOG_CAP);
		this.logKind = new Uint8Array(WATCH_LOG_CAP);
		this.logVal = new Float64Array(WATCH_LOG_CAP);
		this.logCell = new Int32Array(WATCH_LOG_CAP);
	}

	reset() {
		this.count = this.nextId = this.seededWorkers = this.seededTired = this.births = this.forageEntries = 0;
		this.watchedId = -1;
		this.logHead = this.logCount = 0;
	}

	// Wallets start empty (scenario funding allocates them once); a full food bag keeps the opening transient
	// a work/financing test rather than a starvation cycle (plan M.1).
	seedReference() {
		const { actors } = this.model;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (actors[i] !== ECONOMY_TOWN) continue;
			this.model.localWealth[i] = WALLET_REFERENCE;
			const cx = (i % ECONOMY_WIDTH) + 0.5, cy = Math.floor(i / ECONOMY_WIDTH) + 0.5;
			for (let n = 0; n < SEED_WORKERS_PER_TOWN; n++) {
				const inRoom = n < 7, tired = inRoom ? 0.15 + 0.75 * (n / 7) : 0;
				const w = this.spawn(cx, cy, inRoom ? WORKER_ROOM : WORKER_STILL, tired, 0, FOOD_BAG, true);
				if (w >= 0 && inRoom) this.paidRest[w] = tired;
			}
		}
		if (this.count > 0) this.watch(this.id[0]);
	}

	spawn(x, y, state, tired, gold, food, isSeed) {
		if (this.count >= MAX_WORKERS) return -1;
		const w = this.count++;
		const c = economyIndex(Math.min(ECONOMY_WIDTH - 1, Math.max(0, Math.floor(x))), Math.min(ECONOMY_HEIGHT - 1, Math.max(0, Math.floor(y))));
		this.id[w] = ++this.nextId;
		this.state[w] = state;
		this.cell[w] = c;
		this.x[w] = x; this.y[w] = y;
		this.hx[w] = this.hy[w] = 0;
		this.amount[w] = WORKER_UNIT;
		this.tired[w] = tired;
		this.paidRest[w] = this.intent[w] = 0;
		this.gold[w] = gold;
		// Swap-remove reuses a stale slot, so every column spawn does not set must be zeroed here.
		this.notes[w] = 0;
		if (this.model.currencies) {
			for (let k = 1; k < this.model.currencies.count; k++) this.model.currencies.workerNotes[k][w] = 0;
		}
		this.food[w] = food;
		this.since[w] = this.model.ticks || 0;
		this.credit[w] = 0;
		this.creditOwner[w] = 0;
		this.model.workerLife.init(w);
		if (isSeed) { this.seededWorkers += WORKER_UNIT; this.seededTired += tired; }
		else this.births += WORKER_UNIT;
		return w;
	}

	watch(workerId) {
		this.watchedId = workerId;
		this.logHead = this.logCount = 0;
	}

	indexOfId(workerId) {
		for (let w = 0; w < this.count; w++) if (this.id[w] === workerId) return w;
		return -1;
	}

	pickNear(gx, gy, maxDist = 1.4) {
		let best = -1, bestD = maxDist;
		for (let w = 0; w < this.count; w++) {
			const d = Math.hypot(torusDelta(this.x[w] - gx, ECONOMY_WIDTH), torusDelta(this.y[w] - gy, ECONOMY_HEIGHT));
			if (d < bestD) { bestD = d; best = this.id[w]; }
		}
		return best;
	}

	logEvent(w, kind, val) {
		if (this.id[w] !== this.watchedId) return;
		const slot = this.logHead;
		this.logTick[slot] = this.model.ticks;
		this.logKind[slot] = kind;
		this.logVal[slot] = val;
		this.logCell[slot] = this.cell[w];
		this.logHead = (slot + 1) % WATCH_LOG_CAP;
		if (this.logCount < WATCH_LOG_CAP) this.logCount++;
	}

	setState(w, next) {
		if (this.state[w] === next) return;
		this.state[w] = next;
		this.since[w] = this.model.ticks;
		if (!this.isWalking(next)) {
			this.hx[w] = 0;
			this.hy[w] = 0;
			this.x[w] = (this.cell[w] % ECONOMY_WIDTH) + 0.5;
			this.y[w] = Math.floor(this.cell[w] / ECONOMY_WIDTH) + 0.5;
		}
	}

	isWalking(st) {
		return st === WORKER_WALK_JOB || st === WORKER_WALK_HOME || st === WORKER_FORAGE;
	}

	totalAmount() { let s = 0; for (let w = 0; w < this.count; w++) s += this.amount[w]; return s; }
	totalTired() { let s = 0; for (let w = 0; w < this.count; w++) s += this.tired[w]; return s; }
	totalGold() { let s = 0; for (let w = 0; w < this.count; w++) s += this.gold[w]; return s; }
	totalNotes() {
		if (this.model.currencies) return this.model.currencies.allWorkerNotes();
		let s = 0;
		for (let w = 0; w < this.count; w++) s += this.notes[w];
		return s;
	}
	meanGold() { const amt = this.totalAmount(); return amt > 0 ? this.totalGold() / amt : 0; }
	meanMoney() { const amt = this.totalAmount(); return amt > 0 ? (this.totalGold() + this.totalNotes()) / amt : 0; }

	hasOnSite(cell) {
		for (let w = 0; w < this.count; w++) if (this.cell[w] === cell && (this.state[w] === WORKER_SHIFT || this.state[w] === WORKER_FIRM_POOL)) return true;
		return false;
	}

	// Splits a bonus by unbonused credited labor for this owner; deducts exact distributed sums from owner cash/notes.
	payCredited(o, goldPay, notePay = 0, slot1Pay = 0) {
		let weight = 0;
		for (let w = 0; w < this.count; w++) if (this.creditOwner[w] === o) weight += this.credit[w];
		if (weight <= 1e-12) return 0;
		const owners = this.model.owners, cur = this.model.currencies;
		let sentGold = 0, sentN0 = 0, sentN1 = 0;
		for (let w = 0; w < this.count; w++) {
			if (this.creditOwner[w] !== o || this.credit[w] <= 0) continue;
			const ratio = this.credit[w] / weight;
			const gShare = goldPay * ratio, n0Share = notePay * ratio, n1Share = slot1Pay * ratio;
			this.gold[w] += gShare;
			this.notes[w] += n0Share;
			if (n1Share > 0 && cur) cur.workerNotes[1][w] += n1Share;
			sentGold += gShare;
			sentN0 += n0Share;
			sentN1 += n1Share;
			this.credit[w] = 0;
			if (gShare > 0) this.model.tracker.income(w, gShare, this.cell[w]);
		}
		owners.cash[o] = Math.max(0, owners.cash[o] - sentGold);
		owners.notes[o] = Math.max(0, owners.notes[o] - sentN0);
		if (sentN1 > 0 && cur) cur.ownerNotes[1][o] = Math.max(0, cur.ownerNotes[1][o] - sentN1);
		return sentGold + sentN0 + sentN1;
	}

	evictCell(cell) {
		for (let w = 0; w < this.count; w++) {
			if (this.cell[w] !== cell) continue;
			const st = this.state[w];
			if (st === WORKER_FIRM_POOL || st === WORKER_SHIFT || st === WORKER_TOWN_WAIT || st === WORKER_ROOM) {
				this.paidRest[w] = 0;
				this.setState(w, WORKER_STILL);
			}
		}
	}

	accumulateView() {
		const m = this.model;
		for (let w = 0; w < this.count; w++) {
			const c = this.cell[w], st = this.state[w];
			const amt = this.amount[w], tr = this.tired[w], fr = Math.max(0, amt - tr);
			m.workerGold[c] += this.gold[w];
			if (m.workerNotes) m.workerNotes[c] += m.money.workerNotes(w);
			if (st === WORKER_FIRM_POOL) {
				m.poolCount[c] += amt;
				m.labor[c] += fr;
			} else if (st === WORKER_SHIFT) {
				m.shiftCount[c] += amt;
				m.labor[c] += fr;
				m.shiftAvail[c] += Math.min(fr, WORK_RATE * amt * ECONOMY_DT);
			} else if (st === WORKER_TOWN_WAIT) {
				m.waitCount[c] += amt;
				m.pop[c] += amt;
				m.depleted[c] += tr;
			} else if (st === WORKER_ROOM) {
				m.roomCount[c] += amt;
				m.pop[c] += amt;
			} else if (st === WORKER_STILL) {
				if (tr > 1e-6) { m.stillDep[c] += tr; m.depleted[c] += tr; }
				else { m.stillFresh[c] += amt; m.labor[c] += amt; }
			} else if (st === WORKER_WALK_JOB) {
				m.labor[c] += fr;
			} else if (st === WORKER_WALK_HOME) {
				m.depleted[c] += tr;
			} else if (st === WORKER_FORAGE) {
				m.forageCount[c] += amt;
			}
		}
	}

	// Distributes exact recipe labor across SHIFT workers at cell and sends finished workers home.
	applyShiftWork(cell, usedLabor) {
		if (usedLabor <= 1e-12) return;
		const avail = this.model.shiftAvail[cell];
		if (avail <= 1e-12) return;
		const ratio = Math.min(1, usedLabor / avail);
		const o = this.model.owners.ownerAt(cell);
		let actual = 0;
		for (let w = 0; w < this.count; w++) {
			if (this.cell[w] !== cell || this.state[w] !== WORKER_SHIFT) continue;
			const cap = Math.min(this.amount[w] - this.tired[w], WORK_RATE * this.amount[w] * ECONOMY_DT);
			const before = this.tired[w];
			this.tired[w] = Math.min(this.amount[w], before + cap * ratio);
			// Credit the real tired delta — including the full-tired snap — so workedLabor stays the exact complement of totalTired.
			if (this.tired[w] >= this.amount[w] - 1e-7) this.tired[w] = this.amount[w];
			actual += this.tired[w] - before;
			if (this.creditOwner[w] !== o) { this.creditOwner[w] = o; this.credit[w] = 0; }
			this.credit[w] += this.tired[w] - before;
			if (this.tired[w] >= this.amount[w] - 1e-7) this.setState(w, WORKER_WALK_HOME);
		}
		this.model.workedLabor += actual;
	}

	tryAdmitFirm(w, c) {
		const m = this.model, opt = m.optimizer;
		if (!opt.isHiringFirm(c)) return false;
		const fr = this.amount[w] - this.tired[w];
		if (fr <= 1e-6) return false;
		const shiftSlots = opt.shiftSlots(c), actor = m.actors[c];
		const totalCap = (actor === ECONOMY_FACTORY && m.coal[c] <= 1e-6) ? 1 : shiftSlots + opt.poolSlots(c);
		if (m.shiftCount[c] + m.poolCount[c] + this.amount[w] > totalCap + 1e-6) return false;
		const quote = opt.entryWage(c);
		if (quote <= 0) return false;
		const bill = (m.priceLabor[c] > 0 ? Math.min(quote, m.priceLabor[c]) : quote) * fr;
		if (m.money.cashAt(c) <= m.money.eps() && m.owners.owedAt(c) > m.money.claimCeiling()) return false;
		m.money.payEntryWage(c, w, bill);
		opt.laborCost[c] += bill;
		if (bill > 0) this.logEvent(w, EVT_WAGE, bill);
		if (m.shiftCount[c] + this.amount[w] <= shiftSlots + 1e-6) {
			m.shiftCount[c] += this.amount[w];
			this.setState(w, WORKER_SHIFT);
		} else {
			m.poolCount[c] += this.amount[w];
			this.setState(w, WORKER_FIRM_POOL);
		}
		return true;
	}

	// Redeems unaccepted notes on demand at their issuing bank; returns spendable wallet at this town.
	spendableAtTown(w, c, needed) {
		const m = this.model, cur = m.currencies, eps = m.money.eps();
		if (!cur || cur.count <= 1) {
			if (m.money.townAcceptsNotes(c)) return this.gold[w] + this.notes[w];
			if (needed > this.gold[w] + eps && this.notes[w] > eps && !m.bank.hasQueuedWorker(this.id[w])) {
				m.bank.redeemWorker(w, Math.min(this.notes[w], needed - this.gold[w]));
			}
			return this.gold[w];
		}
		let accepted = cur.workerAcceptedAtTown(w, c);
		for (let k = 0; k < cur.count && this.gold[w] + accepted + eps < needed; k++) {
			if (cur.townAccepts(k, c)) continue;
			const held = cur.workerNotes[k][w], bank = m.money.bankForSlot(k);
			if (held > eps && !bank.hasQueuedWorker(this.id[w])) {
				bank.redeemWorker(w, Math.min(held, needed - this.gold[w] - accepted));
			}
		}
		return this.gold[w] + cur.workerAcceptedAtTown(w, c);
	}

	checkInRoom(w, c) {
		const m = this.model, cur = m.currencies, towns = m.towns, eps = m.money.eps();
		const tr = this.tired[w];
		const feeRate = towns.restTax(c);
		const fullFee = feeRate * tr;
		const spendable = this.spendableAtTown(w, c, fullFee);
		if (fullFee > eps && spendable <= eps) return false;
		m.towns.observeWallet(c, spendable / this.amount[w]);
		let paid = 0, goldPaid = 0, notePaid = 0;
		if (fullFee <= eps) {
			this.paidRest[w] = tr;
		} else if (!cur || cur.count <= 1) {
			const availNotes = m.money.townAcceptsNotes(c) ? this.notes[w] : 0;
			paid = Math.min(fullFee, this.gold[w] + availNotes);
			notePaid = Math.min(paid, availNotes);
			goldPaid = paid - notePaid;
			this.notes[w] -= notePaid;
			this.gold[w] -= goldPaid;
			this.paidRest[w] = tr * (paid / fullFee);
		} else {
			const availNotes = cur.workerAcceptedAtTown(w, c);
			paid = Math.min(fullFee, this.gold[w] + availNotes);
			notePaid = cur.spendWorkerNotesAtTown(w, c, paid);
			goldPaid = paid - notePaid;
			this.gold[w] -= goldPaid;
			this.paidRest[w] = tr * (paid / fullFee);
		}
		if (paid > 0) {
			if (!cur || cur.count <= 1) m.money.payTown(c, goldPaid, notePaid);
			else {
				m.money.purse[c] += goldPaid;
				m.money.taxes += paid;
				towns.recordRevenue(c, paid);
			}
			this.logEvent(w, EVT_TAX, paid);
			m.tracker.expense(w, goldPaid, c);
		}
		m.tracker.visit(this.id[w], c, paid);
		m.roomCount[c] += this.amount[w];
		this.setState(w, WORKER_ROOM);
		towns.buyRation(c, w);
		return true;
	}

	tryAdmitTown(w, c) {
		const m = this.model, towns = m.towns, eps = m.money.eps();
		if (m.actors[c] !== ECONOMY_TOWN || m.rooms[c] <= 0) return false;
		const feeRate = towns.restTax(c);
		const spendable = this.spendableAtTown(w, c, feeRate * this.tired[w]);
		if (feeRate > eps && spendable <= eps) return false;
		if (m.roomCount[c] + this.amount[w] <= m.rooms[c] + 1e-6) return this.checkInRoom(w, c);
		if (m.waitCount[c] + this.amount[w] <= towns.waitCap(c) + 1e-6) {
			m.waitCount[c] += this.amount[w];
			this.setState(w, WORKER_TOWN_WAIT);
			this.logEvent(w, EVT_WAIT, m.waitCount[c]);
			return true;
		}
		return false;
	}

	step() {
		const m = this.model, { steering, workforce, towns, land } = m;
		const shelterShare = workforce.restShare, refFee = towns.refRestFee(), eps = m.money.eps();
		let tickRested = 0;
		for (let w = 0; w < this.count; w++) {
			let st = this.state[w], c = this.cell[w];
			const burn = st === WORKER_SHIFT ? FOOD_BURN_WORK : (st === WORKER_WALK_JOB || st === WORKER_WALK_HOME) ? FOOD_BURN_WALK : st === WORKER_FORAGE ? FOOD_BURN_FORAGE : FOOD_BURN_IDLE;
			this.food[w] = Math.max(0, this.food[w] - burn * ECONOMY_DT);
			if (st !== WORKER_FORAGE && m.actors[c] === ECONOMY_TOWN && this.food[w] < 0.75 * FOOD_BAG) towns.buyRation(c, w);
			if (st !== WORKER_FORAGE && this.food[w] <= FOOD_HUNGRY) {
				this.paidRest[w] = 0;
				this.setState(w, WORKER_FORAGE);
				this.forageEntries++;
				this.logEvent(w, EVT_FORAGE, this.gold[w]);
				st = WORKER_FORAGE;
			}
			if (st === WORKER_FORAGE) {
				tickRested += this.stepForager(w, shelterShare);
				continue;
			}
			if (st === WORKER_WALK_JOB) {
				this.stepWalkJob(w);
			} else if (st === WORKER_WALK_HOME) {
				this.stepWalkHome(w, refFee);
			} else if (st === WORKER_ROOM) {
				tickRested += this.stepRoom(w);
			} else if (st === WORKER_TOWN_WAIT) {
				const wMix = walletWeight(this.gold[w] + m.money.workerNotes(w), this.amount[w], refFee);
				const canPay = this.gold[w] + (m.currencies ? m.currencies.workerAcceptedAtTown(w, c) : (m.money.townAcceptsNotes(c) ? this.notes[w] : 0));
				if ((towns.restTax(c) > eps && canPay <= eps) || steering.hasBetterNeighbor(m.priceHome, m.priceRest, wMix, c)) {
					this.setState(w, WORKER_WALK_HOME);
				}
			} else if (st === WORKER_STILL) {
				if (this.tired[w] > 1e-9) {
					const rest = Math.min(this.tired[w], this.amount[w] * shelterShare * land.rest[c]);
					this.tired[w] = Math.max(0, this.tired[w] - rest);
					tickRested += rest;
					// Zeroing a residual credits it too: restedDepleted must match every tired decrement exactly.
					if (this.tired[w] <= 1e-8) { tickRested += this.tired[w]; this.tired[w] = 0; }
					this.relaunchTired(w, refFee);
				} else {
					this.relaunchFresh(w);
				}
			}
		}
		m.restedDepleted += tickRested;
		this.promoteQueues();
	}

	// Dedicated FORAGE mode ignores job/home/founding tasks until personal food reaches FOOD_FULL.
	stepForager(w, shelterShare) {
		const m = this.model, { steering, forage, land } = m;
		const c = this.cell[w];
		let rested = 0;
		const picked = forage.pickAt(c, FOOD_BAG - this.food[w]);
		this.food[w] = Math.min(FOOD_BAG, this.food[w] + picked);
		if (this.tired[w] > 1e-9) {
			rested = Math.min(this.tired[w], this.amount[w] * shelterShare * land.rest[c] * 0.55);
			this.tired[w] = Math.max(0, this.tired[w] - rested);
			if (this.tired[w] <= 1e-8) { rested += this.tired[w]; this.tired[w] = 0; }
		}
		if (this.food[w] >= FOOD_FULL) {
			this.logEvent(w, EVT_FED, this.food[w]);
			if (this.tired[w] <= 1e-6) {
				this.setState(w, WORKER_STILL);
				this.relaunchFresh(w);
			} else {
				this.setState(w, WORKER_STILL);
				this.relaunchTired(w, m.towns.refRestFee());
			}
			return rested;
		}
		steering.sampleForage(forage, c);
		if (steering.grad.bestSlope > 0 && steering.advance(this.x[w], this.y[w], this.hx[w], this.hy[w], WORKER_SPEED)) {
			this.x[w] = steering.out.x;
			this.y[w] = steering.out.y;
			this.hx[w] = steering.out.hx;
			this.hy[w] = steering.out.hy;
			this.cell[w] = steering.out.cell;
		} else {
			this.hx[w] = 0;
			this.hy[w] = 0;
		}
		return rested;
	}

	stepWalkJob(w) {
		const m = this.model, { steering } = m, c = this.cell[w];
		if (!steering.hasBetterNeighbor(m.priceLabor, null, 0, c) && this.tryAdmitFirm(w, c)) return;
		steering.sampleField(m.priceLabor, null, 0, c, 0);
		if (steering.grad.bestSlope <= 0 || steering.grad.bestPull < m.fieldDock(m.priceLabor)) {
			this.setState(w, WORKER_STILL);
			return;
		}
		if (!steering.advance(this.x[w], this.y[w], this.hx[w], this.hy[w], WORKER_SPEED)) return;
		this.x[w] = steering.out.x;
		this.y[w] = steering.out.y;
		this.hx[w] = steering.out.hx;
		this.hy[w] = steering.out.hy;
		this.cell[w] = steering.out.cell;
		const nc = this.cell[w];
		if (!steering.hasBetterNeighbor(m.priceLabor, null, 0, nc)) this.tryAdmitFirm(w, nc);
	}

	stepWalkHome(w, refFee = this.model.towns.refRestFee()) {
		const m = this.model, { steering } = m, c = this.cell[w];
		const wMix = walletWeight(this.gold[w] + m.money.workerNotes(w), this.amount[w], refFee);
		if (m.actors[c] === ECONOMY_TOWN && !steering.hasBetterNeighbor(m.priceHome, m.priceRest, wMix, c) && this.tryAdmitTown(w, c)) return;
		steering.sampleField(m.priceHome, m.priceRest, wMix, c, 0);
		if (steering.grad.bestSlope <= 0 || steering.grad.bestPull < DOCK_SLOPE) {
			this.setState(w, WORKER_STILL);
			return;
		}
		if (!steering.advance(this.x[w], this.y[w], this.hx[w], this.hy[w], WORKER_SPEED)) return;
		this.x[w] = steering.out.x;
		this.y[w] = steering.out.y;
		this.hx[w] = steering.out.hx;
		this.hy[w] = steering.out.hy;
		this.cell[w] = steering.out.cell;
		const nc = this.cell[w];
		if (m.actors[nc] === ECONOMY_TOWN && !steering.hasBetterNeighbor(m.priceHome, m.priceRest, wMix, nc)) this.tryAdmitTown(w, nc);
	}

	stepRoom(w) {
		const m = this.model, c = this.cell[w];
		if (m.actors[c] !== ECONOMY_TOWN) {
			this.paidRest[w] = 0;
			this.setState(w, WORKER_STILL);
			return 0;
		}
		const rate = m.towns.roomRestRate(c);
		let recover = Math.min(this.tired[w], this.paidRest[w], rate * this.amount[w] * ECONOMY_DT);
		this.tired[w] = Math.max(0, this.tired[w] - recover);
		this.paidRest[w] = Math.max(0, this.paidRest[w] - recover);
		if (this.tired[w] <= 1e-8) {
			recover += this.tired[w];
			this.tired[w] = 0;
			this.paidRest[w] = 0;
			this.logEvent(w, EVT_LEAVE, this.gold[w]);
			this.setState(w, WORKER_STILL);
			this.relaunchFresh(w);
		} else if (this.paidRest[w] <= 1e-8) {
			this.paidRest[w] = 0;
			this.setState(w, WORKER_STILL);
		}
		return recover;
	}

	relaunchFresh(w) {
		const m = this.model, c = this.cell[w];
		if (!m.steering.hasBetterNeighbor(m.priceLabor, null, 0, c) && this.tryAdmitFirm(w, c)) return;
		if (m.founding.hasProject(this.id[w], c)) return;
		m.steering.sampleField(m.priceLabor, null, 0, c, 0);
		if (m.steering.grad.bestSlope > 0 && m.steering.grad.bestPull >= m.fieldDock(m.priceLabor) * 1.5) this.setState(w, WORKER_WALK_JOB);
	}

	relaunchTired(w, refFee = this.model.towns.refRestFee()) {
		const m = this.model, c = this.cell[w];
		const wMix = walletWeight(this.gold[w] + m.money.workerNotes(w), this.amount[w], refFee);
		if (m.actors[c] === ECONOMY_TOWN && !m.steering.hasBetterNeighbor(m.priceHome, m.priceRest, wMix, c) && this.tryAdmitTown(w, c)) return;
		m.steering.sampleField(m.priceHome, m.priceRest, wMix, c, 0);
		if (m.steering.grad.bestSlope > 0 && m.steering.grad.bestPull >= DOCK_SLOPE) this.setState(w, WORKER_WALK_HOME);
	}

	// FIFO promotion by earliest `since` moves queued pool workers into shifts and town waiters into vacated rooms.
	promoteQueues() {
		const m = this.model;
		for (let pass = 0; pass < 2; pass++) {
			let bestShiftW = -1, bestRoomW = -1;
			for (let w = 0; w < this.count; w++) {
				const c = this.cell[w], st = this.state[w];
				if (st === WORKER_FIRM_POOL && m.shiftCount[c] + this.amount[w] <= m.optimizer.shiftSlots(c) + 1e-6) {
					if (bestShiftW < 0 || this.since[w] < this.since[bestShiftW]) bestShiftW = w;
				} else if (st === WORKER_TOWN_WAIT && m.roomCount[c] + this.amount[w] <= m.rooms[c] + 1e-6) {
					if (bestRoomW < 0 || this.since[w] < this.since[bestRoomW]) bestRoomW = w;
				}
			}
			if (bestShiftW >= 0) {
				const c = this.cell[bestShiftW];
				m.poolCount[c] -= this.amount[bestShiftW];
				m.shiftCount[c] += this.amount[bestShiftW];
				this.setState(bestShiftW, WORKER_SHIFT);
			}
			if (bestRoomW >= 0) {
				const c = this.cell[bestRoomW];
				m.waitCount[c] -= this.amount[bestRoomW];
				if (!this.checkInRoom(bestRoomW, c)) this.setState(bestRoomW, WORKER_STILL);
			}
			if (bestShiftW < 0 && bestRoomW < 0) break;
		}
	}
}

if (typeof module === 'object') module.exports = { WorkerPool, WORKER_UNIT, WORKER_WALK_JOB, WORKER_FIRM_POOL, WORKER_SHIFT, WORKER_WALK_HOME, WORKER_TOWN_WAIT, WORKER_ROOM, WORKER_STILL, WORKER_FORAGE, WORKER_STATE_NAMES, FOOD_BAG, FOOD_HUNGRY, FOOD_FULL, EVT_NAMES };
