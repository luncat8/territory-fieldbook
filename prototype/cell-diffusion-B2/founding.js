// Owns: idle fresh-workforce gather grid, coal deposits, profitable firm siting and wood/labor construction.
// Edit for: founding density, scan cooldown, resource reach and construction inputs; transport stays in simulation.js.
'use strict';

const FIRM_SCAN_TICKS = 150;
const FIRM_COOLDOWN_TICKS = 360;
const FIRM_RADIUS = 2;
const FIRM_SEARCH_RADIUS = 6;
const FIRM_FOUNDERS = 0.6;
const FIRM_IDLE_TICKS = 360;
const FIRM_BUILD_WORK = 1;
const FIRM_BUILD_WOOD = 0.3;
const FIRM_BUILD_RATE = 0.12;
const FIRM_CLEAR_RATE = 0.3;

class FirmFounding {
	constructor(model) {
		this.model = model;
		this.deposit = new Uint8Array(ECONOMY_SIZE);
		this.idleGrid = new Float64Array(ECONOMY_SIZE);
		this.idleTicks = new Uint16Array(ECONOMY_SIZE);
		this.building = new Uint8Array(ECONOMY_SIZE);
		this.buildProgress = new Float64Array(ECONOMY_SIZE);
		this.clearCursor = new Uint8Array(ECONOMY_SIZE);
		this.reach = new Int16Array(ECONOMY_SIZE);
		this.queue = new Int16Array(ECONOMY_SIZE);
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const x = i % ECONOMY_WIDTH, y = Math.floor(i / ECONOMY_WIDTH);
			const seam = 0.55 + 0.35 * Math.sin(x * 0.37 + 0.6) * Math.cos(y * 0.41 + 1.1) + 0.15 * Math.cos((x - y) * 0.31);
			this.deposit[i] = seam >= 0.42 ? 1 : 0;
		}
		this.reset();
	}

	reset() {
		this.idleGrid.fill(0);
		this.idleTicks.fill(0);
		this.building.fill(0);
		this.buildProgress.fill(0);
		this.clearCursor.fill(0);
		this.ticks = this.founded = this.completed = 0;
		this.lastFound = -FIRM_COOLDOWN_TICKS;
		this.anchor = -1;
	}

	placed(i) {
		this.building[i] = 0;
		this.buildProgress[i] = this.clearCursor[i] = 0;
	}

	step() {
		const m = this.model;
		// A starting commute is not unemployment: require a sustained local surplus before siting.
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			this.idleTicks[i] = this.idleGrid[i] >= FIRM_FOUNDERS ? Math.min(FIRM_IDLE_TICKS, this.idleTicks[i] + 1) : 0;
		}
		this.idleGrid.fill(0);
		this.anchor = -1;
		this.bestIdle = FIRM_FOUNDERS;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const idle = m.labor[i] * m.laborFlow.still[i];
			if (!m.actors[i] && idle > 1e-12 && m.land.terrain[i] !== TERRAIN_WATER) this.pledge(i, idle);
		}
		this.ticks++;
		if (this.ticks % FIRM_SCAN_TICKS || this.ticks - this.lastFound < FIRM_COOLDOWN_TICKS || this.anchor < 0) return;
		this.scan(this.anchor);
	}

	pledge(i, idle) {
		const m = this.model, x = i % ECONOMY_WIDTH, y = Math.floor(i / ECONOMY_WIDTH);
		for (let dy = -FIRM_RADIUS; dy <= FIRM_RADIUS; dy++) {
			for (let dx = -FIRM_RADIUS; dx <= FIRM_RADIUS; dx++) {
				const c = wrapCell(x + dx, y + dy);
				if (c < 0 || m.land.terrain[c] === TERRAIN_WATER) continue;
				const sum = this.idleGrid[c] += idle;
				if (sum <= this.bestIdle || this.idleTicks[c] < FIRM_IDLE_TICKS) continue;
				this.bestIdle = sum;
				this.anchor = c;
			}
		}
	}

	// One bounded flood per scan excludes disconnected demand and coal across water barriers.
	mapReach(anchor) {
		const m = this.model;
		this.reach.fill(-1);
		this.reach[anchor] = 0;
		this.queue[0] = anchor;
		let count = 1;
		for (let head = 0; head < count; head++) {
			const c = this.queue[head], d = this.reach[c] + 1;
			if (d > FIRM_SEARCH_RADIUS * 2) continue;
			for (let k = 0; k < DEGREE; k++) {
				const n = NEIGHBORS[c * DEGREE + k];
				if (n < 0 || this.reach[n] >= 0 || m.land.terrain[n] === TERRAIN_WATER) continue;
				this.reach[n] = d;
				this.queue[count++] = n;
			}
		}
	}

	scan(anchor) {
		const m = this.model, x = anchor % ECONOMY_WIDTH, y = Math.floor(anchor / ECONOMY_WIDTH);
		this.mapReach(anchor);
		this.bestValue = 0;
		this.bestCell = -1;
		this.bestKind = 0;
		for (let dy = -FIRM_SEARCH_RADIUS; dy <= FIRM_SEARCH_RADIUS; dy++) {
			for (let dx = -FIRM_SEARCH_RADIUS; dx <= FIRM_SEARCH_RADIUS; dx++) {
				const c = wrapCell(x + dx, y + dy);
				if (c < 0 || this.reach[c] < 0 || m.actors[c] || m.farms.plotOwner[c] || m.land.claim[c] > 0.72) continue;
				this.consider(c, ECONOMY_MINE);
				this.consider(c, ECONOMY_SAWMILL);
				this.consider(c, ECONOMY_FARM);
				this.consider(c, ECONOMY_FACTORY);
			}
		}
		if (this.bestCell >= 0) this.found(this.bestCell, this.bestKind);
	}

	hasNear(i, kind) {
		const m = this.model, x = i % ECONOMY_WIDTH, y = Math.floor(i / ECONOMY_WIDTH);
		for (let dy = -FIRM_SEARCH_RADIUS; dy <= FIRM_SEARCH_RADIUS; dy++) {
			for (let dx = -FIRM_SEARCH_RADIUS; dx <= FIRM_SEARCH_RADIUS; dx++) {
				const c = wrapCell(x + dx, y + dy);
				if (c >= 0 && m.actors[c] === kind) return true;
			}
		}
		return false;
	}

	hasCoal(i) {
		const m = this.model, x = i % ECONOMY_WIDTH, y = Math.floor(i / ECONOMY_WIDTH);
		for (let dy = -FIRM_SEARCH_RADIUS; dy <= FIRM_SEARCH_RADIUS; dy++) {
			for (let dx = -FIRM_SEARCH_RADIUS; dx <= FIRM_SEARCH_RADIUS; dx++) {
				const c = wrapCell(x + dx, y + dy);
				if (c < 0 || this.reach[c] < 0) continue;
				if (m.coal[c] > 1e-6 || (m.actors[c] === ECONOMY_MINE && !this.building[c])) return true;
			}
		}
		return false;
	}

	farmYield(i) {
		const m = this.model, x = i % ECONOMY_WIDTH, y = Math.floor(i / ECONOMY_WIDTH);
		let quality = 0, plots = 0;
		for (let dy = -FARM_RADIUS; dy <= FARM_RADIUS; dy++) {
			for (let dx = -FARM_RADIUS; dx <= FARM_RADIUS; dx++) {
				const c = wrapCell(x + dx, y + dy);
				if (c < 0 || !m.farms.legalPlot(c)) continue;
				quality += m.farms.quality(c);
				plots++;
			}
		}
		return plots ? quality / plots * FARM_PLOT_YIELD / FARM_PLOT_WORK : 0;
	}

	consider(i, kind) {
		const m = this.model, recipe = m.optimizer.recipes[kind];
		if (kind === ECONOMY_MINE && !this.deposit[i]) return;
		if (kind === ECONOMY_SAWMILL && m.farms.forestShare(i) <= 0.3) return;
		if (kind === ECONOMY_FACTORY && !this.hasCoal(i)) return;
		const price = m.pricesAt(recipe.outItem)[i], unit = m.derived ? m.money.unit : 1;
		if (price <= recipe.gate * unit) return;
		let cost = 0;
		for (let k = 0; k < recipe.inputs.length; k++) {
			const input = recipe.inputs[k];
			cost += m.pricesAt(input.item)[i] * input.need;
		}
		if (kind === ECONOMY_FARM) {
			const yieldPerWork = this.farmYield(i);
			if (yieldPerWork <= 0) return;
			cost = m.priceLabor[i] / yieldPerWork;
		}
		const margin = price * recipe.outYield - cost * (1 + SELL_MARGIN) - Math.max(recipe.gate, PRICE_GATE) * unit;
		const value = margin * recipe.rate;
		if (value <= this.bestValue || this.hasNear(i, kind)) return;
		this.bestValue = value;
		this.bestCell = i;
		this.bestKind = kind;
	}

	found(i, kind) {
		if (!this.model.setActor(i, kind)) return false;
		this.building[i] = 1;
		this.lastFound = this.ticks;
		this.founded++;
		return true;
	}

	buildValue(i) {
		const m = this.model, r = m.optimizer.recipes[m.actors[i]];
		const value = m.pricesAt(r.outItem)[i] * r.outYield;
		return value * INPUT_SHARE / (1 + this.buildProgress[i]) / m.money.creditCool(i, value * PURSE_SECONDS);
	}

	laborBid(i) {
		const target = FIRM_BUILD_RATE * BUFFER_SECONDS;
		return this.buildValue(i) * Math.max(0, 1 - this.model.labor[i] / target);
	}

	woodBid(i) {
		const m = this.model;
		const remaining = FIRM_BUILD_WOOD * (1 - this.buildProgress[i] / FIRM_BUILD_WORK);
		return m.wood[i] < remaining ? this.buildValue(i) * FIRM_BUILD_WORK / FIRM_BUILD_WOOD : 0;
	}

	// Only wood delivered through the normal field or physically cleared by builders can raise the structure.
	stepBuild(i) {
		const m = this.model, kind = m.actors[i];
		if (kind === ECONOMY_SAWMILL || kind === ECONOMY_FARM) this.clearForest(i);
		const remaining = FIRM_BUILD_WORK - this.buildProgress[i];
		const work = Math.min(FIRM_BUILD_RATE * ECONOMY_DT * m.land.build[i], remaining, m.wood[i] * FIRM_BUILD_WORK / FIRM_BUILD_WOOD);
		const used = m.farms.workShift(i, work);
		if (used > 0) {
			m.harvest.takeWood(i, used * FIRM_BUILD_WOOD / FIRM_BUILD_WORK);
			m.earned[i] -= m.farms.lastShiftCost / ECONOMY_DT;
			this.buildProgress[i] += used;
		}
		m.laborFlow.cap[i] = this.laborBid(i) > 0 ? Math.max(m.labor[i], FIRM_BUILD_RATE * BUFFER_SECONDS) : m.labor[i];
		m.woodFlow.cap[i] = this.woodBid(i) > 0 ? Math.max(m.wood[i], FIRM_BUILD_WOOD * remaining / FIRM_BUILD_WORK) : m.wood[i];
		if (this.buildProgress[i] < FIRM_BUILD_WORK - 1e-12) return;
		this.buildProgress[i] = FIRM_BUILD_WORK;
		this.building[i] = 0;
		this.completed++;
	}

	clearForest(i) {
		const m = this.model;
		if (m.wood[i] >= FIRM_BUILD_WOOD) return;
		const p = this.clearCursor[i]++ % 25;
		const c = wrapCell(i % ECONOMY_WIDTH + p % 5 - 2, Math.floor(i / ECONOMY_WIDTH) + Math.floor(p / 5) - 2);
		if (c < 0 || m.land.terrain[c] === TERRAIN_WATER || m.farms.plotOwner[c] || (m.actors[c] && c !== i)) return;
		const wood = Math.min(m.settlements.forest[c] * WOOD_PER_FOREST, FIRM_CLEAR_RATE * ECONOMY_DT, 1 - m.wood[i]);
		if (wood <= 0) return;
		const used = m.farms.workShift(i, wood * SAWMILL_FELL_WORK);
		if (used <= 0) return;
		const made = used / SAWMILL_FELL_WORK;
		m.settlements.forest[c] = Math.max(0, m.settlements.forest[c] - made / WOOD_PER_FOREST);
		m.wood[i] += made;
		m.harvest.harvestedWood += made;
		m.earned[i] -= m.farms.lastShiftCost / ECONOMY_DT;
		m.land.dispose(c, made * SAWMILL_LITTER, USE_WOOD);
	}
}

if (typeof module === 'object') module.exports = { FirmFounding };
