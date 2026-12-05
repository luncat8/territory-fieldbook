// Owns: read-only individual-worker money snapshots and stable-id adoption into Watched Workers; the Workers source of RankPanel.
// Edit for: money measures, owner markers, overall mean, richest list, measure control and copy report.
'use strict';

const WEALTH_MEASURES = { wallet: 'Wallet money', business: 'Wallet + business money' };
const WEALTH_CAVEAT = 'Worker money held, not net worth: excludes assets, debt, wage claims, bank equity and communal accounts. Notes count at face value and may not be immediately redeemable.';

class WorkerWealth {
	constructor(model) {
		this.model = model;
		this.rows = [];
		this.top = [];
		this.mean = null;
		this.total = 0;
		this.measure = 'wallet';
		this.key = 'workers';
		this.title = 'Workers';
		this.meanLabel = 'Worker mean';
		this.empty = 'No living workers';
		this.topTitle = 'Top 10 · richest workers';
		this.caveat = WEALTH_CAVEAT;
		this.legend = ['worker', 'owner'];
		this.controls = '<label class="rank-measure">Worker measure <select data-wealth-measure aria-label="Worker money measure"><option value="wallet">Wallet money</option><option value="business">Wallet + business money</option></select></label>';
	}

	get axis() {
		return WEALTH_MEASURES[this.measure];
	}

	bindControls(root, refresh) {
		const select = root.querySelector('[data-wealth-measure]');
		select.value = this.measure;
		select.addEventListener('change', () => { this.measure = select.value; refresh(); });
	}

	refresh(measure = this.measure) {
		const { workers, owners, money: ledger } = this.model;
		const business = new Map();
		for (let o = 1; o < owners.count; o++) {
			const id = owners.workerId[o];
			let account = business.get(id);
			if (!account) { account = { gold: 0, notes: 0, firms: 0 }; business.set(id, account); }
			account.gold += owners.cash[o];
			account.notes += ledger ? ledger.ownerNotes(o) : owners.notes[o];
			account.firms += owners.facilities[o];
		}
		this.measure = measure;
		this.rows.length = 0;
		this.total = 0;
		for (let w = 0; w < workers.count; w++) {
			const id = workers.id[w], account = business.get(id);
			const gold = workers.gold[w], notes = ledger ? ledger.workerNotes(w) : workers.notes[w];
			const businessGold = account ? account.gold : 0, businessNotes = account ? account.notes : 0;
			const firms = account ? account.firms : 0;
			const money = gold + notes + (measure === 'business' ? businessGold + businessNotes : 0);
			const title = `Worker #${id}${firms ? ' · firm owner' : ''} · ${rankNumber(money)} g-equivalent · click to watch`;
			this.rows.push({ id, gold, notes, businessGold, businessNotes, firms, money, value: money, type: firms ? 'owner' : 'worker', title });
			this.total += money;
		}
		this.rows.sort((a, b) => a.money - b.money || a.id - b.id);
		this.top = this.rows.slice().sort((a, b) => b.money - a.money || a.id - b.id).slice(0, 10);
		this.mean = workers.count ? this.total / workers.count : null;
		return this;
	}

	watch(id) {
		const { workers, tracker } = this.model;
		const w = workers.indexOfId(id);
		if (w < 0) return `Worker #${id} is no longer alive. Choose another worker.`;
		if (!tracker.byId.has(id) && !tracker.track(w, null, workers.gold[w])) return `Watched Workers is full (${tracker.list.length} stories). Choose an already watched worker.`;
		workers.watch(id);
		return `Watching worker #${id} in Watched Workers and on the maps.`;
	}

	pick(id) {
		return this.watch(id);
	}

	activeId() {
		return this.model.workers.watchedId;
	}

	summary() {
		return `${this.rows.length} living workers · Mean (all workers): ${this.mean === null ? '—' : rankNumber(this.mean) + ' g-equivalent'} · ${WEALTH_MEASURES[this.measure]}`;
	}

	topLabel(r) {
		return `#${r.id}${r.firms ? ' ★ Owner' : ''}`;
	}

	actionLabel(r) {
		return r.id === this.activeId() ? 'Watched' : 'Watch';
	}

	selectedText() {
		const r = this.rows.find(row => row.id === this.activeId());
		return r ? `Selected #${r.id}${r.firms ? ` · owner of ${r.firms} firm(s)` : ''}: wallet ${rankNumber(r.gold)} gold + ${rankNumber(r.notes)} notes · business ${rankNumber(r.businessGold)} gold + ${rankNumber(r.businessNotes)} notes.` : '';
	}

	text() {
		const lines = ['# Worker money distribution', `Measure: ${WEALTH_MEASURES[this.measure]}`, WEALTH_CAVEAT,
			`Living workers: ${this.rows.length}`, `Mean (all living workers): ${this.mean === null ? '—' : rankNumber(this.mean) + ' g-equivalent'}`, '## Richest workers'];
		for (let rank = 0; rank < this.top.length; rank++) {
			const r = this.top[rank];
			lines.push(`${rank + 1}. #${r.id}${r.firms ? ` · firm owner (${r.firms})` : ''} · ${rankNumber(r.money)} g-equivalent · wallet ${rankNumber(r.gold)} gold + ${rankNumber(r.notes)} notes · business ${rankNumber(r.businessGold)} gold + ${rankNumber(r.businessNotes)} notes`);
		}
		return lines.join('\n');
	}
}

if (typeof module === 'object') module.exports = { WorkerWealth, WEALTH_CAVEAT };
