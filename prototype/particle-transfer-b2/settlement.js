// Owns: settlement tiers, forest stock, worker settle intent, the settler gather grid, young-town founding and market-wood build.
// Edit for: intent pace, founding threshold, wood build demand and tier floors on rest, tax, bids and rooms.
'use strict';

const FOUND_RADIUS = 6;
// Share of the smoothed peak town-field below which a resting worker counts as beyond town service reach.
const FOUND_REACH = 0.4;
const FOUND_CLAIM_MAX = 0.12;
const FOUND_PEAK_SMOOTH_SECONDS = 60;
const FOUND_SETTLERS = 4.5;
const INTENT_SECONDS = 3;
const FOUND_COOLDOWN_TICKS = 480;
const WOOD_TIER_CAP = 0.5;
const WOOD_PER_TIER = 5;
const BUILD_RATE = 0.35;
const TIER_RATE = 0.05;
const FOREST_REGROW = 0.004;
const TIER_REST_FLOOR = 0.35;
const TIER_TAX_FLOOR = 0.4;
const TIER_BID_FLOOR = 0.35;
const TIER_POP_FLOOR = 0.35;
// Hamlet self-gathering (plan T.3): broke or unsupplied young towns fell nearby forest at a pace well below a sawmill.
const HAMLET_FELL_RATE = 0.03;
const HAMLET_RADIUS = 2;
const HAMLET_SAWMILL_RADIUS = 8;

class Settlements {
	constructor(model) {
		this.model = model;
		this.tier = new Float64Array(ECONOMY_SIZE);
		this.forest = new Float64Array(ECONOMY_SIZE);
		this.forestCap = new Float64Array(ECONOMY_SIZE);
		this.gather = new Float64Array(ECONOMY_SIZE);
		this.cellIntent = new Float64Array(ECONOMY_SIZE);
		this.wrote = new Uint8Array(MAX_WORKERS);
		this.intentStep = ECONOMY_DT / INTENT_SECONDS;
		this.peakSmooth = 1 - Math.exp(-ECONOMY_DT / FOUND_PEAK_SMOOTH_SECONDS);
		this.fieldPeak = 0;
		this.regrowShare = 1 - Math.exp(-ECONOMY_DT * FOREST_REGROW);
		this.buildShare = 1 - Math.exp(-ECONOMY_DT * BUILD_RATE);
		this.seedForest();
	}

	seedForest() {
		this.forestCap.set(this.model.land.woodland);
	}

	reset() {
		const { actors } = this.model;
		for (let i = 0; i < ECONOMY_SIZE; i++) this.tier[i] = actors[i] === ECONOMY_TOWN ? 1 : 0;
		this.forest.set(this.forestCap);
		this.gather.fill(0);
		this.cellIntent.fill(0);
		this.wrote.fill(0);
		this.model.land.refresh();
		this.ticks = this.founded = this.felled = 0;
		this.wroteCount = 0;
		this.lastFound = -FOUND_COOLDOWN_TICKS;
		this.bestSite = -1;
		this.bestScore = FOUND_SETTLERS;
		this.pledged = false;
	}

	placed(i, kind) {
		this.tier[i] = kind === ECONOMY_TOWN ? 1 : 0;
		this.model.land.refresh();
	}

	isYoungTown(i) {
		return this.model.actors[i] === ECONOMY_TOWN && this.tier[i] < WOOD_TIER_CAP;
	}

	// Young towns still building their first half-tier demand 1 wood; mature towns keep consuming wood for
	// upkeep and pending room expansion, so the forestry → sawmill → town chain never dies (plan T.3).
	woodTarget(i) {
		const m = this.model;
		if (m.actors[i] !== ECONOMY_TOWN) return 0;
		if (this.tier[i] < WOOD_TIER_CAP) return 1;
		const upkeep = m.towns.demandPop(i) * WOOD_USE * BUFFER_SECONDS;
		const pendingRooms = Math.max(0, m.towns.roomTarget(i) - m.rooms[i]);
		return Math.min(2.5, upkeep + pendingRooms * WOOD_PER_ROOM);
	}

	needWood(i) {
		const target = this.woodTarget(i);
		return target > 0 ? Math.max(0, 1 - this.model.wood[i] / target) : 0;
	}

	// Resting occupants of a young town fell small amounts of forest in radius 2 straight into the town store
	// at 0 gold when it cannot buy wood (broke treasury) or no sawmill is in reach (draft/town-settlement.md).
	// Funded young towns near a sawmill still post woodBid so deliveries speed construction up.
	stepHamletFell(i) {
		const m = this.model;
		if (this.needWood(i) <= 0) return;
		// Broke = cannot pay for one minimum delivery at the local wood price; a zero field price means no
		// reachable seller at all, so the 0 threshold keeps the decision scale-exact.
		const broke = m.money.townSpendable(i) < (m.wood[i] > 0 ? SPAWN_DUST : 1e-9) * m.priceWood[i];
		if (!broke && this.hasSawmillNear(i, HAMLET_SAWMILL_RADIUS)) return;
		const builders = m.roomCount[i] * 0.45 + m.stillFresh[i];
		if (builders <= 1e-6) return;
		const cover = this.sumAround(this.forest, i, HAMLET_RADIUS);
		if (cover <= 1e-9) return;
		const felled = Math.min(cover, HAMLET_FELL_RATE * builders * ECONOMY_DT);
		const made = this.fellAround(i, felled, cover) * WOOD_PER_FOREST;
		m.wood[i] += made;
		m.producedWood += made;
	}

	// Deducts a total felling amount proportionally from forest cells in radius, skipping tilled plots.
	fellAround(i, felled, cover) {
		const m = this.model;
		const cx = i % ECONOMY_WIDTH, cy = Math.floor(i / ECONOMY_WIDTH);
		let taken = 0;
		for (let y = cy - HAMLET_RADIUS, yEnd = cy + HAMLET_RADIUS; y <= yEnd && taken < felled - 1e-12; y++) {
			const wy = MAP_WRAP ? wrapY(y) : y;
			if (wy < 0 || wy >= ECONOMY_HEIGHT) continue;
			for (let x = cx - HAMLET_RADIUS, xEnd = cx + HAMLET_RADIUS; x <= xEnd && taken < felled - 1e-12; x++) {
				const wx = MAP_WRAP ? wrapX(x) : x;
				if (wx < 0 || wx >= ECONOMY_WIDTH) continue;
				const c = economyIndex(wx, wy);
				if (this.forest[c] <= 0 || m.farms.plotOwner[c] || m.forage.plotOwner[c]) continue;
				const take = Math.min(this.forest[c], felled * (this.forest[c] / cover));
				this.forest[c] -= take;
				this.felled += take;
				taken += take;
			}
		}
		return taken;
	}

	hasSawmillNear(i, radius) {
		const { actors } = this.model;
		const cx = i % ECONOMY_WIDTH, cy = Math.floor(i / ECONOMY_WIDTH);
		for (let dy = -radius; dy <= radius; dy++) {
			for (let dx = -radius; dx <= radius; dx++) {
				const c = wrapCell(cx + dx, cy + dy);
				if (c >= 0 && actors[c] === ECONOMY_SAWMILL) return true;
			}
		}
		return false;
	}

	tierLerp(i, floor) { return floor + (1 - floor) * this.tier[i]; }
	restFactor(i) { return this.tierLerp(i, TIER_REST_FLOOR) * this.model.land.rest[i]; }
	taxFactor(i) { return this.tierLerp(i, TIER_TAX_FLOOR); }
	bidFactor(i) { return this.tierLerp(i, TIER_BID_FLOOR); }
	popCap(i) { return POP_MAX * this.tierLerp(i, TIER_POP_FLOOR); }

	step() {
		const m = this.model, { workers, forage } = m;
		const open = ++this.ticks - this.lastFound >= FOUND_COOLDOWN_TICKS;
		this.cellIntent.fill(0);
		this.bestSite = -1;
		this.bestScore = FOUND_SETTLERS;
		this.pledged = false;
		if (workers.count !== this.wroteCount) {
			this.wroteCount = workers.count;
			this.wrote.fill(0);
		}
		// Smooth peak town coverage over FOUND_PEAK_SMOOTH_SECONDS so crowd/tax swings do not flicker the intent ramp.
		let fieldPeak = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (!forage.plotOwner[i] && !m.farms.plotOwner[i]) this.forest[i] += this.regrowShare * (this.forestCap[i] - this.forest[i]);
			if (m.actors[i] === ECONOMY_TOWN) {
				if (this.tier[i] < 1) this.growTier(i);
				this.stepHamletFell(i);
				const reach = m.priceHome[i] + m.priceRest[i];
				if (reach > fieldPeak) fieldPeak = reach;
			}
		}
		this.fieldPeak = fieldPeak > this.fieldPeak
			? fieldPeak
			: this.fieldPeak + (fieldPeak - this.fieldPeak) * this.peakSmooth;
		const reachLimit = this.fieldPeak > 1e-6 ? FOUND_REACH * this.fieldPeak : FOUND_REACH;
		for (let w = 0; w < workers.count; w++) {
			const c = workers.cell[w];
			const eligible = workers.state[w] === WORKER_STILL && workers.tired[w] > 1e-4;
			const overflow = m.actors[c] === ECONOMY_TOWN && m.waitCount[c] >= m.towns.waitCap(c) - 1e-6;
			const reach = m.priceHome[c] + m.priceRest[c];
			const goal = eligible && (overflow || reach < reachLimit) ? 1 : 0;
			workers.intent[w] = Math.min(1, Math.max(0, workers.intent[w] + this.intentStep * (2 * goal - 1)));
			// One gather write per rest episode accumulates distinct frontier settlers until the placement cooldown opens.
			if (workers.intent[w] < 1) this.wrote[w] = 0;
			else if (eligible && !this.wrote[w]) {
				this.wrote[w] = 1;
				this.pledge(c, workers.amount[w]);
			}
		}
		if (open && this.bestSite >= 0) this.foundTown(this.bestSite);
	}

	pledge(i, amount) {
		const { actors, land } = this.model;
		const cx = i % ECONOMY_WIDTH, cy = Math.floor(i / ECONOMY_WIDTH);
		this.pledged = true;
		for (let y = cy - FOUND_RADIUS, yEnd = cy + FOUND_RADIUS; y <= yEnd; y++) {
			const wy = MAP_WRAP ? wrapY(y) : y;
			if (wy < 0 || wy >= ECONOMY_HEIGHT) continue;
			for (let x = cx - FOUND_RADIUS, xEnd = cx + FOUND_RADIUS; x <= xEnd; x++) {
				const wx = MAP_WRAP ? wrapX(x) : x;
				if (wx < 0 || wx >= ECONOMY_WIDTH) continue;
				const n = economyIndex(wx, wy);
				this.gather[n] += amount;
				const score = this.gather[n] * land.site[n];
				if (actors[n] || land.claim[n] > FOUND_CLAIM_MAX || this.model.farms.plotOwner[n] || this.model.forage.plotOwner[n] || score <= this.bestScore) continue;
				this.bestScore = score;
				this.bestSite = n;
			}
		}
	}

	growTier(i) {
		if (this.tier[i] < WOOD_TIER_CAP) {
			this.buildFromForest(i);
			return;
		}
		const goal = WOOD_TIER_CAP + (1 - WOOD_TIER_CAP) * this.model.workforce.comfortAt(i);
		if (goal > this.tier[i]) this.tier[i] = Math.min(1, this.tier[i] + ECONOMY_DT * TIER_RATE * (goal - this.tier[i]));
	}

	// Resting occupants and idle town workers convert delivered wood into the young town's first half-tier; sawmills fell, the market carries it.
	buildFromForest(i) {
		const m = this.model;
		const builders = m.roomCount[i] * 0.45 + m.stillFresh[i];
		if (builders <= 1e-6) return;
		const wood = Math.min(builders * this.buildShare, m.wood[i], (WOOD_TIER_CAP - this.tier[i]) * WOOD_PER_TIER);
		if (wood <= 1e-12) return;
		const old = m.wood[i];
		const costBuf = m.goodsPool.stockCost[ITEM_WOOD];
		m.wood[i] = Math.max(0, old - wood);
		costBuf[i] = m.wood[i] > 1e-12 ? Math.max(0, costBuf[i] * (m.wood[i] / old)) : 0;
		m.consumedWood += wood;
		this.tier[i] = Math.min(WOOD_TIER_CAP, this.tier[i] + wood / WOOD_PER_TIER);
	}

	// Sum a field over the square window of the given radius (sawmill work radius 2 → 5×5 cells).
	sumAround(field, i, radius) {
		const cx = i % ECONOMY_WIDTH, cy = Math.floor(i / ECONOMY_WIDTH);
		let total = 0;
		for (let y = cy - radius, yEnd = cy + radius; y <= yEnd; y++) {
			const wy = MAP_WRAP ? wrapY(y) : y;
			if (wy < 0 || wy >= ECONOMY_HEIGHT) continue;
			for (let x = cx - radius, xEnd = cx + radius; x <= xEnd; x++) {
				const wx = MAP_WRAP ? wrapX(x) : x;
				if (wx < 0 || wx >= ECONOMY_WIDTH) continue;
				total += field[economyIndex(wx, wy)];
			}
		}
		return total;
	}

	// Founding creates rooms, not occupants: nearby workers must walk in and buy rest normally.
	foundTown(c) {
		const m = this.model, { workers } = m;
		const cx = c % ECONOMY_WIDTH, cy = Math.floor(c / ECONOMY_WIDTH);
		let settlers = 0, wealthSum = 0;
		for (let w = 0; w < workers.count; w++) {
			if (workers.state[w] !== WORKER_STILL) continue;
			const wc = workers.cell[w];
			if (m.actors[wc]) continue;
			const wx = wc % ECONOMY_WIDTH, wy = Math.floor(wc / ECONOMY_WIDTH);
			const dx = Math.abs(torusDelta(wx - cx, ECONOMY_WIDTH)), dy = Math.abs(torusDelta(wy - cy, ECONOMY_HEIGHT));
			if (dx <= FOUND_RADIUS && dy <= FOUND_RADIUS) {
				settlers += workers.amount[w];
				wealthSum += workers.gold[w];
			}
		}
		m.actors[c] = ECONOMY_TOWN;
		this.tier[c] = 0;
		m.scale[c] = m.taxMult[c] = 1;
		m.wealthClass[c] = wealthClassFor(c);
		m.vacantTicks[c] = 0;
		m.satCoal[c] = m.satGoods[c] = m.workLoad[c] = m.profit[c] = 0;
		m.openBooks(c);
		m.towns.initTown(c);
		if (settlers > 0) m.localWealth[c] = wealthSum / settlers;
		m.rooms[c] = Math.min(this.popCap(c), Math.max(POP_BASE, settlers + 2));
		this.lastFound = this.ticks;
		this.gather.fill(0);
		this.wrote.fill(0);
		this.wroteCount = workers.count;
		m.land.refresh();
		this.founded++;
	}
}

if (typeof module === 'object') module.exports = { Settlements, WOOD_TIER_CAP, FOUND_RADIUS };
