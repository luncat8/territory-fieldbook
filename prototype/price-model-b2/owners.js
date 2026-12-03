// Owns: cell-firm owner accounts — O2 (reference firms per kind, later sites per kind×region) or O1 per-site owners.
// Edit for: ownership grouping, owner lifecycle on place/erase/reset and the shortfall signal used to pool cash.
'use strict';

const OWNERS_O1 = 1;
const OWNERS_O2 = 2;
const OWNER_REGION = 16;
const OWNER_REGIONS_X = Math.ceil(ECONOMY_WIDTH / OWNER_REGION);
const OWNER_REGIONS = OWNER_REGIONS_X * Math.ceil(ECONOMY_HEIGHT / OWNER_REGION);
const OWNER_CAP = ECONOMY_SIZE + 1;

// Owner 0 is "none" (towns, empty cells). Cash is conserved gold; site tills stay in money.purse.
class CellOwners {
	constructor(model) {
		this.model = model;
		this.mode = OWNERS_O2;
		this.of = new Int32Array(ECONOMY_SIZE);
		this.byKey = new Int32Array(Math.max(ECONOMY_SIZE, (ECONOMY_GARDEN + 1) * (OWNER_REGIONS + 1)));
		this.cash = new Float64Array(OWNER_CAP);
		this.facilities = new Int32Array(OWNER_CAP);
		this.need = new Float64Array(OWNER_CAP);
		this.needPrev = new Float64Array(OWNER_CAP);
		this.reset();
	}

	reset() {
		this.of.fill(0);
		this.byKey.fill(0);
		this.cash.fill(0);
		this.facilities.fill(0);
		this.need.fill(0);
		this.needPrev.fill(0);
		this.count = 1;
	}

	// O2: firms already on the map at reset (the reference chain) form one company per kind.
	bindScene() {
		if (this.mode !== OWNERS_O2) return;
		const { actors } = this.model;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const kind = actors[i];
			if (kind && kind !== ECONOMY_TOWN) this.bindKey(i, kind);
		}
	}

	setMode(mode) {
		this.mode = mode === OWNERS_O1 ? OWNERS_O1 : OWNERS_O2;
	}

	keyFor(i, kind) {
		if (this.mode === OWNERS_O1) return i;
		const region = Math.floor(i / ECONOMY_WIDTH / OWNER_REGION) * OWNER_REGIONS_X + Math.floor((i % ECONOMY_WIDTH) / OWNER_REGION);
		return (ECONOMY_GARDEN + 1) + kind * OWNER_REGIONS + region;
	}

	// Lazily binds firm cells so scenario edits that write actors[] directly still get an owner.
	ownerAt(i) {
		const o = this.of[i];
		if (o) return o;
		const kind = this.model.actors[i];
		return kind && kind !== ECONOMY_TOWN ? this.bind(i, kind) : 0;
	}

	bind(i, kind) {
		return this.bindKey(i, this.keyFor(i, kind));
	}

	bindKey(i, key) {
		let o = this.byKey[key];
		if (!o) {
			o = this.count++;
			this.byKey[key] = o;
		}
		this.of[i] = o;
		this.facilities[o]++;
		return o;
	}

	// An erased last site settles debt from cash; any leftover becomes a custody estate, never vanished gold.
	unbind(i) {
		const o = this.of[i];
		if (!o) return;
		this.of[i] = 0;
		if (--this.facilities[o] > 0) return;
		const m = this.model;
		this.cash[o] -= m.bank.service(o, this.cash[o]);
		m.bank.writeOff(o);
		m.money.custody += this.cash[o];
		this.cash[o] = 0;
	}

	// Per-site share of pooled owner cash (1 / facilities budget).
	budget(o) {
		return o && this.facilities[o] > 0 ? this.cash[o] / this.facilities[o] : 0;
	}

	beginTick() {
		const prev = this.needPrev;
		this.needPrev = this.need;
		this.need = prev;
		this.need.fill(0, 0, this.count);
	}

	totalCash() {
		let sum = 0;
		for (let o = 1; o < this.count; o++) sum += this.cash[o];
		return sum;
	}
}

if (typeof module === 'object') module.exports = { CellOwners, OWNERS_O1, OWNERS_O2 };
