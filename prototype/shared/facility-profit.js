// Owns: read-only per-facility lifetime profit snapshot (towns, firms, banks) — ranked rows, top list, map pick and copy report.
// Edit for: facility type mapping, bank profit definition and copy columns. The per-site books live in each lab's PriceEconomy.
'use strict';

const FACILITY_CAVEAT = 'Lifetime profit per site since it opened, founded or was resold: realized sales minus cost of goods sold (wages and inputs in the cost basis); towns count tax and rest revenue minus purchases. Separate from owner cash, so O2 owners that pool several sites still show each site. Banks show equity minus chartered capital (interest less write-offs). Monastery gardens are non-commercial and not plotted.';

// Kind numbers differ between labs; the ECONOMY_* names are shared, so the map is built from them at construction.
function facilityTypes() {
	const types = [];
	types[ECONOMY_TOWN] = 'town';
	types[ECONOMY_MINE] = 'mine';
	types[ECONOMY_FACTORY] = 'factory';
	types[ECONOMY_GOLD] = 'gold';
	types[ECONOMY_SAWMILL] = 'sawmill';
	types[ECONOMY_FARM] = 'farm';
	return types;
}

class FacilityProfit {
	// labels: { names, tags } from the lab renderer so plot labels match map markers; hooks: { active(), select(cell) }.
	constructor(model, labels, hooks) {
		this.model = model;
		this.names = labels.names;
		this.tags = labels.tags;
		this.hooks = hooks;
		this.types = facilityTypes();
		this.counts = new Int32Array(labels.tags.length);
		this.key = 'facilities';
		this.title = 'Facilities';
		this.axis = 'Facility lifetime profit';
		this.meanLabel = 'Facility mean';
		this.empty = 'No commercial facilities';
		this.topTitle = 'Top 10 · most profitable facilities';
		this.caveat = FACILITY_CAVEAT;
		this.legend = ['town', 'mine', 'factory', 'gold', 'sawmill', 'farm', 'bank'];
		this.rows = [];
		this.top = [];
		this.mean = null;
		this.total = 0;
		this.losing = 0;
	}

	refresh() {
		const m = this.model, { actors, owners, founding } = m;
		this.rows.length = 0;
		this.counts.fill(0);
		this.total = 0;
		this.losing = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			const kind = actors[i];
			if (!kind) continue;
			const label = this.tags[kind] + ++this.counts[kind], type = this.types[kind];
			if (!type) continue;
			const owner = kind === ECONOMY_TOWN ? 0 : owners.ownerAt(i);
			this.push({
				id: i, type, label, name: this.names[kind], value: m.facilityProfit[i], rate: m.profit[i],
				age: (m.ticks - m.facilityOpened[i]) * ECONOMY_DT, owner, sites: owner ? owners.facilities[owner] : 0,
				building: founding.building[i] === 1, foreclosed: Boolean(owners.bankOwned && owners.bankOwned[i])
			});
		}
		this.pushBank(m.bank, 'B1', -1);
		if (m.issuerCount > 1 && m.bankB) this.pushBank(m.bankB, 'B2', -2);
		this.rows.sort((a, b) => a.value - b.value || a.id - b.id);
		this.top = this.rows.slice().sort((a, b) => b.value - a.value || a.id - b.id).slice(0, 10);
		this.mean = this.rows.length ? this.total / this.rows.length : null;
		return this;
	}

	pushBank(bank, label, id) {
		const m = this.model;
		if (!bank || m.bankEnabled === false || bank.enabled === false || bank.capital + bank.lent <= 0) return;
		this.push({ id, type: 'bank', label, name: 'Bank', value: bank.equity() - bank.capital, rate: null, age: m.ticks * ECONOMY_DT, owner: 0, sites: 0, building: false, foreclosed: false });
	}

	push(row) {
		row.title = `${row.name} ${row.label}${row.id >= 0 ? ` · cell ${this.cellName(row.id)}` : ''} · lifetime ${rankNumber(row.value)} g${row.rate === null ? '' : ` · now ${rankNumber(row.rate)} g/s`}${row.id >= 0 ? ' · click to pin on the maps' : ''}`;
		this.rows.push(row);
		this.total += row.value;
		if (row.value < 0) this.losing++;
	}

	cellName(i) {
		return `${i % ECONOMY_WIDTH}, ${Math.floor(i / ECONOMY_WIDTH)}`;
	}

	summary() {
		return `${this.rows.length} facilities · ${this.losing} losing money · Mean: ${this.mean === null ? '—' : rankNumber(this.mean) + ' g'} · Lifetime profit`;
	}

	topLabel(r) {
		return `${r.label} ${r.name}${r.building ? ' (building)' : ''}${r.foreclosed ? ' (bank-held)' : ''}`;
	}

	actionLabel(r) {
		if (r.id < 0) return '';
		return r.id === this.activeId() ? 'Pinned' : 'Pin';
	}

	// Bank rows use negative ids, so an unpinned map (-1) must not select Bank B1.
	activeId() {
		const id = this.hooks.active();
		return id >= 0 ? id : null;
	}

	pick(id) {
		if (id < 0) return 'Banks have no map cell; see Bank lines in the inspector.';
		if (!this.model.actors[id]) return `Cell ${this.cellName(id)} no longer has a facility.`;
		this.hooks.select(id);
		return `Pinned ${this.names[this.model.actors[id]]} at ${this.cellName(id)} on both maps.`;
	}

	selectedText() {
		const id = this.activeId(), r = this.rows.find(row => row.id === id);
		if (!r) return '';
		return `Pinned ${r.label} ${r.name}: lifetime ${rankNumber(r.value)} g over ${rankNumber(r.age)} s · now ${rankNumber(r.rate)} g/s${r.owner ? ` · owner #${r.owner}${r.sites > 1 ? ` shares cash across ${r.sites} sites` : ''}` : ''}.`;
	}

	text() {
		const lines = ['# Facility profit', FACILITY_CAVEAT, `Facilities: ${this.rows.length} · losing money: ${this.losing}`,
			`Mean (all facilities): ${this.mean === null ? '—' : rankNumber(this.mean) + ' g'}`, '## Ranked facilities (most profitable first)',
			'label kind cell lifetime_g now_g/s age_s owner sites state'];
		for (let k = this.rows.length - 1; k >= 0; k--) {
			const r = this.rows[k];
			lines.push(`${r.label} ${r.type} ${r.id >= 0 ? this.cellName(r.id).replace(' ', '') : '-'} ${rankNumber(r.value)} ${r.rate === null ? '-' : rankNumber(r.rate)} ${rankNumber(r.age)} ${r.owner || '-'} ${r.sites || '-'} ${r.building ? 'building' : r.foreclosed ? 'bank-held' : 'open'}`);
		}
		return lines.join('\n');
	}
}

if (typeof module === 'object') module.exports = { FacilityProfit, FACILITY_CAVEAT };
