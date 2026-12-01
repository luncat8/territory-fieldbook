// Owns: read-only individual-worker money snapshots, ranked dot plot and stable-id adoption into Watched Workers.
// Edit for: money measures, owner markers, overall mean, richest list and copy report.
'use strict';

const WEALTH_MEASURES = { wallet: 'Wallet money', business: 'Wallet + business money' };
const WEALTH_CAVEAT = 'Money held, not net worth: excludes assets, debt, wage claims, bank equity and communal accounts. Notes count at face value and may not be immediately redeemable.';
const wealthNumber = value => value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e6)
	? value.toExponential(3) : value.toLocaleString('en-US', { maximumSignificantDigits: 5 });

class WorkerWealth {
	constructor(model) {
		this.model = model;
		this.rows = [];
		this.top = [];
		this.mean = null;
		this.total = 0;
		this.measure = 'wallet';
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
			const money = gold + notes + (measure === 'business' ? businessGold + businessNotes : 0);
			this.rows.push({ id, gold, notes, businessGold, businessNotes, firms: account ? account.firms : 0, money });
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

	text() {
		const lines = ['# Worker money distribution', `Measure: ${WEALTH_MEASURES[this.measure]}`, WEALTH_CAVEAT,
			`Living workers: ${this.rows.length}`, `Mean (all living workers): ${this.mean === null ? '—' : wealthNumber(this.mean) + ' g-equivalent'}`, '## Richest workers'];
		for (let rank = 0; rank < this.top.length; rank++) {
			const r = this.top[rank];
			lines.push(`${rank + 1}. #${r.id}${r.firms ? ` · firm owner (${r.firms})` : ''} · ${wealthNumber(r.money)} g-equivalent · wallet ${wealthNumber(r.gold)} gold + ${wealthNumber(r.notes)} notes · business ${wealthNumber(r.businessGold)} gold + ${wealthNumber(r.businessNotes)} notes`);
		}
		return lines.join('\n');
	}
}

class WorkerWealthPanel {
	constructor(model, onWatch) {
		this.model = model;
		this.onWatch = onWatch;
		this.data = new WorkerWealth(model);
		this.root = $('worker-wealth');
		this.root.innerHTML =
			'<div class="wealth-heading"><div><div class="eyebrow">Population / money</div><h2>Worker wealth</h2></div>' +
			'<label>Measure <select data-wealth-measure aria-label="Worker money measure"><option value="wallet">Wallet money</option><option value="business">Wallet + business money</option></select></label>' + labCopyHtml('Copy worker money distribution and richest workers') + '</div>' +
			'<p class="wealth-caveat">' + WEALTH_CAVEAT + '</p>' +
			'<p data-wealth-summary class="wealth-summary"></p>' +
			'<div class="wealth-layout"><div><div data-wealth-chart class="wealth-chart"></div>' +
			'<div class="wealth-legend"><span class="wealth-worker-key">● Worker</span><span class="wealth-owner-key">◆ Firm owner</span><span>◯ Watched</span><span>— Overall mean</span></div>' +
			'<p class="wealth-help">Click a dot or use Watch in the top 10. Each dot is one living worker; left to right is poorest to richest.</p></div>' +
			'<div class="wealth-richest"><h3>Top 10 · richest workers</h3><ol data-wealth-top></ol></div></div>' +
			'<p data-wealth-selected class="wealth-selected"></p><p data-wealth-message role="status" class="wealth-message"></p>';
		this.measure = this.root.querySelector('[data-wealth-measure]');
		this.measure.value = 'wallet';
		this.summary = this.root.querySelector('[data-wealth-summary]');
		this.chart = this.root.querySelector('[data-wealth-chart]');
		this.selected = this.root.querySelector('[data-wealth-selected]');
		this.message = this.root.querySelector('[data-wealth-message]');
		this.topRows = [];
		const list = this.root.querySelector('[data-wealth-top]');
		for (let rank = 0; rank < 10; rank++) {
			const row = document.createElement('li');
			row.innerHTML = '<span data-label></span><strong data-money></strong><button type="button" data-watch>Watch</button>';
			list.appendChild(row);
			const button = row.querySelector('[data-watch]');
			button.addEventListener('click', () => {
				const worker = this.data.top[rank];
				if (worker) this.watch(worker.id);
			});
			this.topRows.push({ row, label: row.querySelector('[data-label]'), money: row.querySelector('[data-money]'), button });
		}
		this.measure.addEventListener('change', () => this.refresh());
		this.chart.addEventListener('click', event => {
			const dot = event.target.closest('[data-wealth-id]');
			if (dot) this.watch(Number(dot.dataset.wealthId));
		});
		labBindCopy(this.root.querySelector('[data-copy]'), () => this.data.text());
	}

	reset() {
		this.message.textContent = '';
	}

	watch(id) {
		this.message.textContent = this.data.watch(id);
		this.onWatch();
		this.refresh();
	}

	refresh() {
		const data = this.data.refresh(this.measure.value);
		const watched = this.model.workers.watchedId;
		this.summary.textContent = `${data.rows.length} living workers · Mean (all workers): ${data.mean === null ? '—' : wealthNumber(data.mean) + ' g-equivalent'} · ${WEALTH_MEASURES[data.measure]}`;
		this.chart.innerHTML = this.plotSvg(watched);
		for (let rank = 0; rank < this.topRows.length; rank++) {
			const nodes = this.topRows[rank], r = data.top[rank];
			nodes.row.hidden = !r;
			if (!r) continue;
			nodes.label.textContent = `#${r.id}${r.firms ? ' ◆ Owner' : ''}`;
			nodes.row.className = r.firms ? 'is-owner' : '';
			nodes.money.textContent = wealthNumber(r.money);
			nodes.button.textContent = r.id === watched ? 'Watched' : 'Watch';
			nodes.button.setAttribute('aria-label', `Watch worker #${r.id}`);
		}
		const r = data.rows.find(row => row.id === watched);
		this.selected.textContent = r ? `Selected #${r.id}${r.firms ? ` · owner of ${r.firms} firm(s)` : ''}: wallet ${wealthNumber(r.gold)} gold + ${wealthNumber(r.notes)} notes · business ${wealthNumber(r.businessGold)} gold + ${wealthNumber(r.businessNotes)} notes.` : 'No living worker selected.';
	}

	plotSvg(watched) {
		const { rows, mean, measure } = this.data;
		const highest = rows.length ? rows[rows.length - 1].money : 0;
		const scaleMax = highest > 0 ? highest * 1.12 : 1;
		const y = money => 232 - money / scaleMax * 196;
		let svg = '<svg viewBox="0 0 680 280" role="img" aria-label="Worker money dot plot. Rank from poorest to richest; money on the vertical axis.">' +
			'<path class="wealth-axis" d="M64 30V232H650"/><text x="64" y="18">' + WEALTH_MEASURES[measure] + ' (g-equivalent)</text>' +
			'<text x="54" y="236" text-anchor="end">0</text><text x="54" y="40" text-anchor="end">' + wealthNumber(scaleMax) + '</text>' +
			'<text x="64" y="263">Poorest · rank 1</text><text x="650" y="263" text-anchor="end">Richest · rank ' + rows.length + '</text>';
		if (mean !== null) svg += `<path class="wealth-mean" d="M64 ${y(mean)}H650"/><text class="wealth-mean-label" x="650" y="${Math.max(29, y(mean) - 8)}" text-anchor="end">Mean ${wealthNumber(mean)}</text>`;
		if (!rows.length) svg += '<text x="350" y="136" text-anchor="middle">No living workers</text>';
		for (let rank = 0; rank < rows.length; rank++) {
			const r = rows[rank], x = rows.length === 1 ? 357 : 64 + rank / (rows.length - 1) * 586, cy = y(r.money);
			svg += `<g class="wealth-dot${r.firms ? ' is-owner' : ''}" data-wealth-id="${r.id}"><title>Worker #${r.id}${r.firms ? ' · firm owner' : ''} · ${wealthNumber(r.money)} g-equivalent · click to watch</title>`;
			if (r.id === watched) svg += `<circle class="wealth-watched" cx="${x}" cy="${cy}" r="8"/>`;
			svg += r.firms ? `<path d="M${x} ${cy - 5}l5 5 -5 5 -5 -5Z"/>` : `<circle cx="${x}" cy="${cy}" r="3.5"/>`;
			svg += '</g>';
		}
		return svg + '</svg>';
	}
}

if (typeof module === 'object') module.exports = { WorkerWealth, WorkerWealthPanel, WEALTH_CAVEAT };
