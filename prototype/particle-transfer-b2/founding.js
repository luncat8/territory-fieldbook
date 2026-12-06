// Owns: free-workforce idle grid, deposit mask, construction sites, O2/O1 worker-owner founding with financed zero-stake entry, bank foreclosure and resale.
// Edit for: idle founder threshold, deposit distribution, mine/factory/sawmill siting margin, founding financing, build work, seizure and resale.
'use strict';

const FIRM_SCAN_TICKS = 150;
const FIRM_COOLDOWN_TICKS = 360;
const FIRM_RADIUS = 2;
const FIRM_SEARCH_RADIUS = 6;
const FIRM_FOUNDERS = 3;
const FIRM_BUILD_WORK = 1.0;
const FOUNDER_BUILD_RATE = 0.45;
const SAWMILL_SPACING = 12;
const FARM_SPACING = 11;
const FACTORY_SPACING = 8;
const MINE_SPACING = 6;
const FIRM_FAIL_SECONDS = 45;
// Bank foreclosure resale (plan T.4): seized sites go at a discount of construction labor value after a cooldown.
const BANK_RESALE_SHARE = 0.5;
const BANK_RESALE_COOLDOWN_TICKS = 600;

class FirmFounding {
	constructor(model) {
		this.model = model;
		this.deposit = new Uint8Array(ECONOMY_SIZE);
		this.idle = new Float64Array(ECONOMY_SIZE);
		this.building = new Uint8Array(ECONOMY_SIZE);
		this.buildProgress = new Float64Array(ECONOMY_SIZE);
		this.failTicks = new Uint16Array(ECONOMY_SIZE);
		this.seizedAt = new Float64Array(ECONOMY_SIZE);
		this.reach = new Uint8Array(ECONOMY_SIZE);
		this.closed = 0;
		this.claimWriteOff = 0;
		this.seized = this.resold = 0;
		this.seedDeposits();
	}

	seedDeposits() {
		const s = this.model.scenario ? this.model.scenario.seed | 0 : 0;
		const px = s * 1.41421356237, py = s * 1.73205080757;
		this.lastSeed = s;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const x = i % ECONOMY_WIDTH, y = Math.floor(i / ECONOMY_WIDTH);
			const seam = 0.55 + 0.35 * Math.sin(x * 0.37 + 0.6 + px) * Math.cos(y * 0.41 + 1.1 + py) + 0.15 * Math.cos((x - y) * 0.31 + px);
			this.deposit[i] = seam >= 0.42 ? 1 : 0;
		}
	}

	reset() {
		const s = this.model.scenario ? this.model.scenario.seed | 0 : 0;
		if (s !== this.lastSeed) this.seedDeposits();
		this.idle.fill(0);
		this.building.fill(0);
		this.buildProgress.fill(0);
		this.failTicks.fill(0);
		this.closed = this.claimWriteOff = 0;
		this.seized = this.resold = 0;
		this.ticks = this.founded = this.completed = 0;
		this.lastFound = -FIRM_COOLDOWN_TICKS;
		this.hadIdle = false;
	}

	hasProject(workerId, workerCell = -1) {
		if (workerId < 0) return false;
		const m = this.model;
		const wx = workerCell >= 0 ? workerCell % ECONOMY_WIDTH : 0;
		const wy = workerCell >= 0 ? Math.floor(workerCell / ECONOMY_WIDTH) : 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const fo = m.owners.facilityOwner[i];
			if (!this.building[i] || m.actors[i] === ECONOMY_FARM || !fo || m.owners.workerId[fo] !== workerId) continue;
			if (workerCell < 0) return true;
			if (Math.abs(torusDelta(wx - (i % ECONOMY_WIDTH), ECONOMY_WIDTH)) <= FIRM_SEARCH_RADIUS
				&& Math.abs(torusDelta(wy - Math.floor(i / ECONOMY_WIDTH), ECONOMY_HEIGHT)) <= FIRM_SEARCH_RADIUS) return true;
		}
		return false;
	}

	isFreeNear(w, sx, sy) {
		const { workers } = this.model;
		if (workers.state[w] !== WORKER_STILL || workers.tired[w] > 1e-6 || this.hasProject(workers.id[w])) return false;
		const wc = workers.cell[w];
		return Math.abs(torusDelta(wc % ECONOMY_WIDTH - sx, ECONOMY_WIDTH)) <= FIRM_SEARCH_RADIUS
			&& Math.abs(torusDelta(Math.floor(wc / ECONOMY_WIDTH) - sy, ECONOMY_HEIGHT)) <= FIRM_SEARCH_RADIUS;
	}

	// The wealthiest free (still, rested) worker within reach becomes the founder; with stakes, capital access is
	// the binding constraint. Falls back to the nearest worker so passing traffic can still seed a site.
	pickFounder(cell) {
		const { workers } = this.model;
		const sx = cell % ECONOMY_WIDTH, sy = Math.floor(cell / ECONOMY_WIDTH);
		let best = -1, bestMoney = 0, nearest = -1, nearestD = Infinity;
		for (let w = 0; w < workers.count; w++) {
			const wc = workers.cell[w];
			const dx = Math.abs(torusDelta(wc % ECONOMY_WIDTH - sx, ECONOMY_WIDTH));
			const dy = Math.abs(torusDelta(Math.floor(wc / ECONOMY_WIDTH) - sy, ECONOMY_HEIGHT));
			if (dx <= FIRM_SEARCH_RADIUS && dy <= FIRM_SEARCH_RADIUS && dx + dy < nearestD) {
				nearestD = dx + dy;
				nearest = w;
			}
			if (!this.isFreeNear(w, sx, sy)) continue;
			const money = workers.gold[w] + this.model.money.workerNotes(w);
			if (money > bestMoney) { bestMoney = money; best = w; }
		}
		return best >= 0 ? best : nearest;
	}

	// Worker founding without paid initiation (draft/economy-money-bank.md): a free worker becomes the owner and
	// the firm opens once ONE real financing path can pay the first shift after sweat-equity construction —
	// a self-funding gold mine digs its own wage, the bank lends working capital (F1 gold or F3 notes), or the
	// founder voluntarily invests one shift from his own wallet. No path, no founding: the site waits.
	financedFounder(cell) {
		const m = this.model, workers = m.workers;
		const w = this.pickFounder(cell);
		if (w < 0) return -1;
		const id = workers.id[w];
		const o = m.owners.mode === 'O1' ? m.owners.create(id) : (m.owners.ownerOfWorker(id) || m.owners.create(id));
		const shift = Math.max(m.optimizer.entryWage(cell), 0);
		const financed = m.actors[cell] === ECONOMY_GOLD || shift <= 0
			|| this.bankFinances(o, shift)
			|| m.owners.invest(o, shift) >= shift;
		if (!financed) {
			m.owners.detach(cell);
			return -1;
		}
		m.owners.attach(cell, o);
		return o;
	}

	// The bank lends one shift of working capital now, so entry wages are paid in real money instead of
	// sliding into unpayable claims (log 11-29 gridlock came from zero-financing firms, not zero stakes).
	bankFinances(o, shift) {
		const m = this.model, bank = m.money.bankForOwner(o);
		if (m.bankEnabled === false || bank.defaulted[o] || bank.overdue[o] > bank.eps()) return false;
		if (m.owners.debtHeadroom(o) < shift) return false;
		// Size the founder loan from the bank's own cover so every strategy can finance one shift.
		const costRate = shift / bank.terms().cover;
		if (m.creditOn && !m.creditStop) return !bank.isSuspended() && bank.request(o, costRate) >= shift;
		return bank.reserve >= shift && bank.request(o, costRate) >= shift;
	}

	// Worker-owner founding (plan M.1a): no paid initiation and an empty purse; a founder who already owns
	// a firm adds this facility to his shared cash and debt under O2, or opens an isolated site owner under O1.
	assignOwner(cell) {
		const { workers, owners } = this.model;
		const w = this.pickFounder(cell);
		const id = w >= 0 ? workers.id[w] : -1;
		const o = owners.mode === 'O1' ? owners.create(id) : (owners.ownerOfWorker(id) || owners.create(id));
		owners.attach(cell, o);
		return o;
	}

	// Reference scene: O2 shares one portfolio owner per firm kind; O1 isolates one owner per facility site.
	assignReferenceOwners() {
		const { actors, workers, owners } = this.model;
		const kindOwner = new Int32Array(8);
		let next = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const a = actors[i];
			if (!a || a === ECONOMY_TOWN || a === ECONOMY_GARDEN) continue;
			if (owners.mode === 'O1') {
				owners.attach(i, owners.create(workers.count ? workers.id[next++ % workers.count] : -1));
				continue;
			}
			if (!kindOwner[a]) kindOwner[a] = owners.create(next < workers.count ? workers.id[next++] : -1);
			owners.attach(i, kindOwner[a]);
		}
	}

	clearSite(i) {
		this.building[i] = 0;
		this.buildProgress[i] = 0;
	}

	isBuilding(i) {
		return this.building[i] !== 0;
	}

	step() {
		const m = this.model, { workers } = m;
		this.ticks++;
		this.stepConstruction();
		this.stepFailure();
		if (this.hadIdle) this.idle.fill(0);
		this.hadIdle = false;
		let bestAnchor = -1, bestCount = FIRM_FOUNDERS - 1e-6;
		for (let w = 0; w < workers.count; w++) {
			if (workers.state[w] !== WORKER_STILL || workers.tired[w] > 1e-6) continue;
			const c = workers.cell[w];
			const cx = c % ECONOMY_WIDTH, cy = Math.floor(c / ECONOMY_WIDTH);
			this.hadIdle = true;
			for (let y = cy - FIRM_RADIUS, yEnd = cy + FIRM_RADIUS; y <= yEnd; y++) {
				const wy = MAP_WRAP ? wrapY(y) : y;
				if (wy < 0 || wy >= ECONOMY_HEIGHT) continue;
				for (let x = cx - FIRM_RADIUS, xEnd = cx + FIRM_RADIUS; x <= xEnd; x++) {
					const wx = MAP_WRAP ? wrapX(x) : x;
					if (wx < 0 || wx >= ECONOMY_WIDTH) continue;
					const n = economyIndex(wx, wy);
					this.idle[n] += workers.amount[w];
					if (this.idle[n] > bestCount) {
						bestCount = this.idle[n];
						bestAnchor = n;
					}
				}
			}
		}
		if (this.ticks % FIRM_SCAN_TICKS !== 0) return;
		this.stepResale();
		if (bestAnchor < 0 || this.ticks - this.lastFound < FIRM_COOLDOWN_TICKS) return;
		this.scanAndFound(bestAnchor);
	}

	// Idle founders within reach contribute sweat equity to finish construction with zero minted gold.
	stepConstruction() {
		const m = this.model, { workers } = m;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (!this.building[i] || m.actors[i] === ECONOMY_FARM) continue;
			const sx = i % ECONOMY_WIDTH, sy = Math.floor(i / ECONOMY_WIDTH);
			for (let w = 0; w < workers.count; w++) {
				if (workers.state[w] !== WORKER_STILL || workers.tired[w] >= workers.amount[w] - 1e-6) continue;
				const wc = workers.cell[w];
				const wx = wc % ECONOMY_WIDTH, wy = Math.floor(wc / ECONOMY_WIDTH);
				if (Math.abs(torusDelta(wx - sx, ECONOMY_WIDTH)) > FIRM_SEARCH_RADIUS
					|| Math.abs(torusDelta(wy - sy, ECONOMY_HEIGHT)) > FIRM_SEARCH_RADIUS) continue;
				const work = Math.min(workers.amount[w] - workers.tired[w], FOUNDER_BUILD_RATE * ECONOMY_DT);
				workers.tired[w] += work;
				m.workedLabor += work;
				this.buildProgress[i] += work;
				if (workers.tired[w] >= workers.amount[w] - 1e-7) {
					workers.tired[w] = workers.amount[w];
					workers.setState(w, WORKER_WALK_HOME);
				}
				if (this.buildProgress[i] >= FIRM_BUILD_WORK) break;
			}
			if (this.buildProgress[i] >= FIRM_BUILD_WORK) {
				this.building[i] = 0;
				this.completed++;
			}
		}
	}

	// Insolvency exit (plan T.4): a firm that owes unpaid wages while holding no cash and no remaining credit
	// headroom can neither hire nor produce — it only blocks the cell. After a sustained window the facility
	// transfers to bank custody: the building and every unpaid worker claim survive, the site goes dormant,
	// and the resale scan offers it to funded buyers instead of erasing it.
	stepFailure() {
		const m = this.model, eps = m.money.eps();
		const failTicks = Math.round(FIRM_FAIL_SECONDS / ECONOMY_DT);
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const a = m.actors[i];
			if (!a || a === ECONOMY_TOWN || a === ECONOMY_GARDEN || a === ECONOMY_FARM) continue;
			if (this.building[i] || m.owners.bankOwned[i]) { this.failTicks[i] = 0; continue; }
			const o = m.owners.ownerAt(i);
			const bank = m.money.bankForOwner(o);
			// The bank has had the whole fail window to rescue a dead owner with a loan (settleOwner requests
			// one every tick); a firm still broke here has no financing path left, so it transfers to the bank.
			const dead = o && (m.shiftCount[i] + m.poolCount[i] <= 0 || this.starvedRecipe(m, i, a))
				&& m.owners.cash[o] + m.owners.notesOf(o) <= eps
				&& (m.owners.owed[o] > eps || bank.overdue[o] > eps);
			if (!dead) { this.failTicks[i] = 0; continue; }
			if (++this.failTicks[i] < failTicks) continue;
			this.seizeFirm(i, o);
		}
	}

	// Staff presence only saves a firm that can still produce: cash-input recipes (factory coal, gold-mine
	// timber) with no admissible input parcel and an empty purse convert the picket's labor into unpayable
	// claims and block the cell forever, so they count as dead. Labor-only firms (mine, sawmill) mine and
	// sell to recover. The threshold is the admission parcel granularity, not raw stock, so sub-dust take
	// leftovers never decide a seizure.
	starvedRecipe(m, i, a) {
		const recipe = m.optimizer.recipes[a];
		if (!recipe) return true;
		const inputs = recipe.inputs;
		for (let k = 0; k < inputs.length; k++) {
			const item = inputs[k].item;
			if (item === ITEM_LABOR) continue;
			if (m.stocks[item][i] > SPAWN_DUST) return false;
		}
		return true;
	}

	seizeFirm(i, o) {
		this.failTicks[i] = 0;
		this.closed++;
		this.seized++;
		this.seizedAt[i] = this.ticks;
		this.model.owners.seizeToBank(i);
	}

	// Bank resale (plan T.4): on founding scans a profitable owner or funded worker buys a foreclosed site at
	// BANK_RESALE_SHARE of its construction labor value; proceeds recover unpaid claims first (owners.js).
	stepResale() {
		const m = this.model;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (!m.owners.bankOwned[i]) continue;
			if (this.ticks - this.seizedAt[i] < BANK_RESALE_COOLDOWN_TICKS) continue;
			if (!this.resaleViable(i)) continue;
			const price = Math.max(m.priceLabor[i], 1e-9) * FIRM_BUILD_WORK * BANK_RESALE_SHARE;
			const buyer = this.pickResaleBuyer(i, price);
			if (buyer < 0) continue;
			if (m.owners.sellFromBank(i, buyer, price)) {
				m.scale[i] = 0.7;
				m.workLoad[i] = m.profit[i] = 0;
				m.openBooks(i);
				this.resold++;
			}
		}
	}

	// A dormant site only resells where its business case is alive again: output price clears the item gate.
	resaleViable(i) {
		const m = this.model, a = m.actors[i];
		if (a === ECONOMY_FARM) return m.priceFood[i] > m.optimizer.itemGate(ITEM_FOOD, i);
		const recipe = m.optimizer.recipes[a];
		if (!recipe) return false;
		if (recipe.outItem < 0) return m.priceHome[i] + m.priceRest[i] > 0.02;
		return m.pricesAt(recipe.outItem)[i] > m.optimizer.itemGate(recipe.outItem, i);
	}

	// Prefers a solvent existing owner (reinvestment) over a funded worker; both must clear price + reserve.
	pickResaleBuyer(i, price) {
		const m = this.model, owners = m.owners, seller = owners.ownerAt(i);
		let bestOwner = -1, bestCash = 0;
		for (let o = 1; o < owners.count; o++) {
			if (o === seller) continue;
			const spendable = owners.cash[o] + owners.notesOf(o) - owners.owed[o] - owners.reserve[o];
			if (spendable >= price && spendable > bestCash) { bestCash = spendable; bestOwner = o; }
		}
		if (bestOwner > 0) return bestOwner;
		let bestWorker = -1, bestWallet = 0;
		const reserve = m.towns.refRestFee() * 4;
		for (let w = 0; w < m.workers.count; w++) {
			if (owners.ownerOfWorker(m.workers.id[w]) === seller) continue;
			const wallet = m.workers.gold[w] + m.money.workerNotes(w);
			if (wallet >= price + reserve && wallet > bestWallet) { bestWallet = wallet; bestWorker = w; }
		}
		if (bestWorker < 0) return -1;
		return owners.mode === 'O1' ? owners.create(m.workers.id[bestWorker]) : owners.ensureForWorker(m.workers.id[bestWorker]);
	}

	hasNear(cell, kind, radius) {
		const { actors } = this.model;
		const cx = cell % ECONOMY_WIDTH, cy = Math.floor(cell / ECONOMY_WIDTH);
		for (let dy = -radius; dy <= radius; dy++) {
			for (let dx = -radius; dx <= radius; dx++) {
				const c = wrapCell(cx + dx, cy + dy);
				if (c >= 0 && actors[c] === kind) return true;
			}
		}
		return false;
	}

	scanAndFound(anchor) {
		const m = this.model, { actors, land, forage, workers } = m;
		const ax = anchor % ECONOMY_WIDTH, ay = Math.floor(anchor / ECONOMY_WIDTH);
		// A firm needs a real founder within walking reach: stamp the cells any rested idle worker could start from,
		// so the siting scan never picks a corner candidate that would found with a phantom owner (and never finish).
		const reach = this.reach;
		reach.fill(0);
		for (let w = 0; w < workers.count; w++) {
			if (workers.state[w] !== WORKER_STILL || workers.tired[w] > 1e-6) continue;
			const wc = workers.cell[w], wx = wc % ECONOMY_WIDTH, wy = Math.floor(wc / ECONOMY_WIDTH);
			for (let y = wy - FIRM_SEARCH_RADIUS, yEnd = wy + FIRM_SEARCH_RADIUS; y <= yEnd; y++) {
				const sy = MAP_WRAP ? wrapY(y) : y;
				if (sy < 0 || sy >= ECONOMY_HEIGHT) continue;
				for (let x = wx - FIRM_SEARCH_RADIUS, xEnd = wx + FIRM_SEARCH_RADIUS; x <= xEnd; x++) {
					const sx = MAP_WRAP ? wrapX(x) : x;
					if (sx < 0 || sx >= ECONOMY_WIDTH) continue;
					reach[economyIndex(sx, sy)] = 1;
				}
			}
		}
		let firmWageSum = 0, firmCount = 0, hasTown = false;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const a = actors[i];
			if (a === ECONOMY_TOWN) hasTown = true;
			else if (a && a !== ECONOMY_GARDEN && !this.building[i] && m.priceLabor[i] > 0) {
				firmWageSum += m.priceLabor[i];
				firmCount++;
			}
		}
		const meanWage = firmCount > 0 ? firmWageSum / firmCount : 0;
		const restWage = hasTown ? m.towns.refRestFee() * 0.12 : 0;
		const wageRef = Math.max(m.priceLabor[anchor], meanWage * 0.75, restWage, m.workers.meanMoney() * WORK_RATE * 0.1);
		let bestCell = -1, bestKind = 0, bestValue = wageRef * WORK_RATE * 0.35;
		for (let y = ay - FIRM_SEARCH_RADIUS, yEnd = ay + FIRM_SEARCH_RADIUS; y <= yEnd; y++) {
			const wy = MAP_WRAP ? wrapY(y) : y;
			if (wy < 0 || wy >= ECONOMY_HEIGHT) continue;
			for (let x = ax - FIRM_SEARCH_RADIUS, xEnd = ax + FIRM_SEARCH_RADIUS; x <= xEnd; x++) {
				const wx = MAP_WRAP ? wrapX(x) : x;
				if (wx < 0 || wx >= ECONOMY_WIDTH) continue;
				const i = economyIndex(wx, wy);
				if (actors[i] || land.terrain[i] === TERRAIN_WATER || forage.plotOwner[i] || m.farms.plotOwner[i]) continue;
				if (land.claim[i] > 0.72 || !reach[i]) continue;
				const laborUnit = Math.max(m.priceLabor[i], m.priceLabor[anchor], meanWage * 0.75, restWage);
				const farmYield = FARM_YIELD * Math.min(1, Math.max(0.4, m.farms.quality(i) * 1.6));
				const farmGate = Math.max(laborUnit * WORK_RATE * FARM_SEASON_SECONDS / farmYield, m.optimizer.itemGate(ITEM_FOOD, i) * 1.5, wageRef * 0.15);
				const foodReach = !m.decay || m.peakFood <= 0 || m.priceFood[i] >= 0.12 * m.peakFood;
				if (foodReach && m.priceFood[i] > farmGate && m.farms.canSite(i) && !this.hasNear(i, ECONOMY_FARM, FARM_SPACING)) {
					const value = m.priceFood[i] * farmYield / FARM_SEASON_SECONDS - laborUnit * WORK_RATE * (1 + SELL_MARGIN);
					if (value > bestValue) { bestValue = value; bestCell = i; bestKind = ECONOMY_FARM; }
				}
				const coalGate = m.optimizer.itemGate(ITEM_COAL, i) * 2;
				const coalReach = !m.decay || m.peakCoal <= 0 || m.priceCoal[i] >= 0.2 * m.peakCoal;
				if (this.deposit[i] && coalReach && m.priceCoal[i] > coalGate && !this.hasNear(i, ECONOMY_MINE, MINE_SPACING)) {
					const mineCost = (laborUnit * MINE_LABOR + coalGate) * (1 + SELL_MARGIN);
					const mineVal = (m.priceCoal[i] - mineCost) * SOURCE_RATE;
					if (mineVal > bestValue) { bestValue = mineVal; bestCell = i; bestKind = ECONOMY_MINE; }
				}
				const goodsReach = !m.decay || m.peakGoods <= 0 || m.priceGoods[i] >= 0.18 * m.peakGoods;
				if (m.priceCoal[i] > 0 && goodsReach && !this.hasNear(i, ECONOMY_FACTORY, FACTORY_SPACING)) {
					const facCost = (m.priceCoal[i] * 1.05 + laborUnit * FACTORY_LABOR * FACTORY_YIELD + m.optimizer.itemGate(ITEM_GOODS, i)) * (1 + SELL_MARGIN);
					const facVal = (m.priceGoods[i] * FACTORY_YIELD - facCost) * FACTORY_RATE;
					if (facVal > bestValue) { bestValue = facVal; bestCell = i; bestKind = ECONOMY_FACTORY; }
				}
				const woodGate = m.optimizer.itemGate(ITEM_WOOD, i) * 1.5;
				const woodReach = !m.decay || m.peakWood <= 0 || m.priceWood[i] >= 0.18 * m.peakWood;
				if (woodReach && m.priceWood[i] > woodGate && m.farms.forestShare(i) > 0.3 && !this.hasNear(i, ECONOMY_SAWMILL, SAWMILL_SPACING)) {
					const sawCost = (laborUnit * SAWMILL_LABOR + woodGate) * (1 + SELL_MARGIN);
					const sawVal = (m.priceWood[i] - sawCost) * SAWMILL_RATE;
					if (sawVal > bestValue) { bestValue = sawVal; bestCell = i; bestKind = ECONOMY_SAWMILL; }
				}
			}
		}
		if (bestCell < 0) return;
		actors[bestCell] = bestKind;
		const o = this.financedFounder(bestCell);
		if (o < 0) { actors[bestCell] = 0; return; }
		m.scale[bestCell] = 0.7;
		m.workLoad[bestCell] = m.profit[bestCell] = 0;
		m.openBooks(bestCell);
		this.building[bestCell] = 1;
		this.buildProgress[bestCell] = 0;
		if (bestKind === ECONOMY_FARM) m.farms.init(bestCell);
		this.lastFound = this.ticks;
		this.founded++;
		land.refresh();
	}
}

if (typeof module === 'object') module.exports = { FirmFounding, FIRM_FOUNDERS, FIRM_SCAN_TICKS };
