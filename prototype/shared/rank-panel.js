// Owns: the Wealth & profit panel shell — series checkboxes, source controls, summaries, shared plot, top-10 lists and copy.
// Edit for: panel layout and refresh wiring. Sources (WorkerWealth, FacilityProfit) own their data, labels and pick actions.
'use strict';

const RANK_TOP = 10;

class RankPanel {
	// onPick runs after a source handles a click so the lab can repaint its maps and linked panels.
	constructor(root, sources, onPick) {
		this.root = root;
		this.sources = sources;
		this.onPick = onPick;
		this.shown = new Set(sources.map(s => s.key));
		this.legendKey = '';
		const toggles = sources.length > 1 ? sources.map(s => `<label class="rank-toggle"><input type="checkbox" data-rank-show="${s.key}" checked>${s.title}</label>`).join('') : '';
		root.innerHTML =
			`<div class="rank-heading"><div><div class="eyebrow">Money / profit</div><h2>${sources.length > 1 ? 'Wealth &amp; profit' : 'Facility profit'}</h2></div>` +
			`<div class="rank-controls">${toggles}${sources.map(s => s.controls || '').join('')}${labCopyHtml('Copy plotted distributions and top lists')}</div></div>` +
			'<p data-rank-caveat class="rank-caveat"></p><p data-rank-summary class="rank-summary"></p>' +
			'<div class="rank-layout"><div><div data-rank-chart class="rank-chart"></div><div data-rank-legend class="rank-legend"></div>' +
			'<p class="rank-help">Each series is ranked lowest to highest across the full width on one gold axis. Click a mark or a top-10 row to select it.</p></div>' +
			'<div data-rank-lists class="rank-lists"></div></div>' +
			'<p data-rank-selected class="rank-selected"></p><p data-rank-message role="status" class="rank-message"></p>';
		this.caveat = root.querySelector('[data-rank-caveat]');
		this.summary = root.querySelector('[data-rank-summary]');
		this.chart = root.querySelector('[data-rank-chart]');
		this.legend = root.querySelector('[data-rank-legend]');
		this.selected = root.querySelector('[data-rank-selected]');
		this.message = root.querySelector('[data-rank-message]');
		const lists = root.querySelector('[data-rank-lists]');
		this.lists = sources.map(source => this.buildList(lists, source));
		for (const source of sources) {
			if (source.bindControls) source.bindControls(root, () => this.refresh());
			const toggle = sources.length > 1 ? root.querySelector(`[data-rank-show="${source.key}"]`) : null;
			if (toggle) toggle.addEventListener('change', () => {
				if (toggle.checked) this.shown.add(source.key); else this.shown.delete(source.key);
				this.refresh();
			});
		}
		this.chart.addEventListener('click', event => {
			const mark = event.target.closest('[data-rank-id]');
			const source = mark && sources.find(s => s.key === mark.dataset.rankKey);
			if (source) this.pick(source, Number(mark.dataset.rankId));
		});
		labBindCopy(root.querySelector('[data-copy]'), () => this.text());
	}

	buildList(host, source) {
		const box = document.createElement('div');
		box.className = 'rank-top';
		box.innerHTML = `<h3>${source.topTitle}</h3>`;
		const list = document.createElement('ol');
		box.appendChild(list);
		host.appendChild(box);
		const rows = [];
		for (let rank = 0; rank < RANK_TOP; rank++) {
			const row = document.createElement('li');
			row.innerHTML = '<span data-label></span><strong data-money></strong><button type="button" data-action></button>';
			list.appendChild(row);
			const button = row.querySelector('[data-action]');
			button.addEventListener('click', () => {
				const r = source.top[rank];
				if (r) this.pick(source, r.id);
			});
			rows.push({ row, label: row.querySelector('[data-label]'), money: row.querySelector('[data-money]'), button });
		}
		return { box, list, rows };
	}

	reset() {
		this.message.textContent = '';
	}

	visible() {
		return this.sources.filter(s => this.shown.has(s.key));
	}

	pick(source, id) {
		this.message.textContent = source.pick(id);
		this.onPick();
		this.refresh();
	}

	refresh() {
		const shown = this.visible();
		const active = {};
		for (const source of shown) {
			source.refresh();
			active[source.key] = source.activeId();
		}
		this.caveat.textContent = shown.map(s => s.caveat).join(' ');
		this.summary.textContent = shown.map(s => s.summary()).join('\n');
		this.chart.innerHTML = rankPlotSvg(shown, active);
		const legendKey = shown.map(s => s.key).join();
		if (legendKey !== this.legendKey) {
			this.legendKey = legendKey;
			this.legend.innerHTML = rankLegendHtml([].concat(...shown.map(s => s.legend))) + '<span class="rank-key">◯ Selected</span><span class="rank-key">— Series mean</span>';
		}
		for (let k = 0; k < this.sources.length; k++) this.fillList(this.sources[k], this.lists[k]);
		const picked = shown.map(s => s.selectedText()).filter(Boolean);
		this.selected.textContent = picked.length ? picked.join('\n') : 'Nothing selected. Click a mark or a top-10 row.';
	}

	fillList(source, nodes) {
		nodes.box.hidden = !this.shown.has(source.key);
		if (nodes.box.hidden) return;
		for (let rank = 0; rank < RANK_TOP; rank++) {
			const n = nodes.rows[rank], r = source.top[rank];
			n.row.hidden = !r;
			if (!r) continue;
			n.row.className = `is-${r.type}`;
			n.label.textContent = source.topLabel(r);
			n.money.textContent = rankNumber(r.value);
			const action = source.actionLabel(r);
			n.button.hidden = !action;
			n.button.textContent = action;
			n.button.setAttribute('aria-label', `${action} ${source.topLabel(r)}`);
		}
	}

	text() {
		const shown = this.visible();
		return shown.length ? shown.map(s => s.text()).join('\n\n') : 'Nothing plotted: tick Workers or Facilities first.';
	}
}

if (typeof module === 'object') module.exports = { RankPanel };
