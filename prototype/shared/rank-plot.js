// Owns: ranked money dot plot — borderless typed glyphs, several series overlaid on one gold axis, mean lines and legend.
// Edit for: glyph shapes, colours and sizes, plot geometry and axis labels. Series rows come from each source.
'use strict';

// Facility glyphs repeat the map marker shapes; workers stay small because hundreds share the width.
const RANK_GLYPHS = {
	worker: { shape: 'circle', size: 2, fill: '#87b7d9', label: 'Worker' },
	owner: { shape: 'star', size: 3.6, fill: '#f0cf52', label: 'Firm owner' },
	town: { shape: 'circle', size: 3.4, fill: '#d3bdf5', label: 'Town' },
	mine: { shape: 'diamond', size: 3.8, fill: '#f5b56c', label: 'Mine' },
	factory: { shape: 'square', size: 3.1, fill: '#9fe0c0', label: 'Factory' },
	gold: { shape: 'hexagon', size: 3.6, fill: '#f7d65a', label: 'Gold mine' },
	sawmill: { shape: 'triangle', size: 4, fill: '#f2ba7a', label: 'Sawmill' },
	farm: { shape: 'pentagon', size: 3.7, fill: '#b6e37b', label: 'Farm' },
	bank: { shape: 'bank', size: 4, fill: '#8fc3ff', label: 'Bank' }
};
const RANK_SERIES_INK = { workers: '#b9cfe2', facilities: '#a9e8c8' };
const RANK_PLOT = { left: 64, right: 650, top: 36, bottom: 232, width: 680, height: 280 };

const rankNumber = value => value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e6)
	? value.toExponential(3) : value.toLocaleString('en-US', { maximumSignificantDigits: 5 });
const rankFixed = value => Math.round(value * 100) / 100;

function rankPolygon(x, y, r, sides, offset) {
	let d = '';
	for (let k = 0; k < sides; k++) {
		const a = offset + k * Math.PI * 2 / sides;
		d += `${k ? 'L' : 'M'}${rankFixed(x + r * Math.cos(a))} ${rankFixed(y + r * Math.sin(a))}`;
	}
	return d + 'Z';
}

function rankStar(x, y, r) {
	let d = '';
	for (let k = 0; k < 10; k++) {
		const a = -Math.PI / 2 + k * Math.PI / 5, rr = k & 1 ? r * 0.45 : r;
		d += `${k ? 'L' : 'M'}${rankFixed(x + rr * Math.cos(a))} ${rankFixed(y + rr * Math.sin(a))}`;
	}
	return d + 'Z';
}

const RANK_SHAPES = {
	circle: (x, y, r) => `M${rankFixed(x - r)} ${rankFixed(y)}a${r} ${r} 0 1 0 ${rankFixed(2 * r)} 0a${r} ${r} 0 1 0 ${rankFixed(-2 * r)} 0Z`,
	diamond: (x, y, r) => rankPolygon(x, y, r, 4, -Math.PI / 2),
	square: (x, y, r) => `M${rankFixed(x - r)} ${rankFixed(y - r)}h${rankFixed(2 * r)}v${rankFixed(2 * r)}h${rankFixed(-2 * r)}Z`,
	hexagon: (x, y, r) => rankPolygon(x, y, r, 6, Math.PI / 6),
	triangle: (x, y, r) => rankPolygon(x, y + r * 0.2, r, 3, -Math.PI / 2),
	pentagon: (x, y, r) => rankPolygon(x, y, r, 5, -Math.PI / 2),
	star: rankStar,
	bank: (x, y, r) => `M${rankFixed(x - r)} ${rankFixed(y - r * 0.2)}L${rankFixed(x)} ${rankFixed(y - r)}L${rankFixed(x + r)} ${rankFixed(y - r * 0.2)}Z` +
		`M${rankFixed(x - r * 0.8)} ${rankFixed(y + r * 0.05)}h${rankFixed(r * 1.6)}v${rankFixed(r * 0.85)}h${rankFixed(-r * 1.6)}Z`
};

function rankGlyphPath(type, x, y, scale = 1) {
	const glyph = RANK_GLYPHS[type];
	return RANK_SHAPES[glyph.shape](x, y, glyph.size * scale);
}

function rankLegendHtml(types) {
	let html = '';
	for (const type of types) {
		const glyph = RANK_GLYPHS[type];
		html += `<span class="rank-key"><svg viewBox="0 0 12 12" aria-hidden="true"><path fill="${glyph.fill}" d="${rankGlyphPath(type, 6, 6, 4.4 / glyph.size)}"/></svg>${glyph.label}</span>`;
	}
	return html;
}

// Each series is ranked across the full width (poorest left) so differently sized populations overlay on one gold axis.
// active maps series key → selected row id (one ring per series).
function rankPlotSvg(series, active) {
	const P = RANK_PLOT;
	let lo = 0, hi = 0, count = 0;
	for (const s of series) {
		for (const r of s.rows) { if (r.value < lo) lo = r.value; if (r.value > hi) hi = r.value; }
		count += s.rows.length;
	}
	if (hi <= lo) hi = lo + 1;
	const pad = (hi - lo) * 0.12;
	hi = hi > 0 ? hi + pad : hi;
	lo = lo < 0 ? lo - pad : lo;
	const y = value => P.bottom - (value - lo) / (hi - lo) * (P.bottom - P.top);
	let svg = `<svg viewBox="0 0 ${P.width} ${P.height}" role="img" aria-label="Ranked money dot plot. Each series runs from lowest to highest; gold on the vertical axis.">` +
		`<path class="rank-axis" d="M${P.left} ${P.top - 6}V${P.bottom}H${P.right}"/><text x="${P.left}" y="18">${series.map(s => s.axis).join(' · ') || 'Nothing selected'} (g)</text>` +
		`<text x="${P.left - 10}" y="${P.top + 4}" text-anchor="end">${rankNumber(hi)}</text><text x="${P.left - 10}" y="${P.bottom + 4}" text-anchor="end">${rankNumber(lo)}</text>` +
		`<text x="${P.left}" y="263">Lowest</text><text x="${P.right}" y="263" text-anchor="end">Highest</text>`;
	if (lo < 0) svg += `<path class="rank-zero" d="M${P.left} ${rankFixed(y(0))}H${P.right}"/><text x="${P.left - 10}" y="${rankFixed(y(0) + 4)}" text-anchor="end">0</text>`;
	if (!count) svg += `<text x="${(P.left + P.right) / 2}" y="136" text-anchor="middle">${series.length ? series.map(s => s.empty).join(' · ') : 'Tick Workers or Facilities to plot'}</text>`;
	// Mean labels stack top-down so two close means never print over each other.
	const means = series.filter(s => s.mean !== null).sort((a, b) => b.mean - a.mean);
	let labelY = P.top - 15;
	for (const s of means) {
		const my = rankFixed(y(s.mean));
		labelY = Math.max(labelY + 13, my - 6);
		svg += `<path class="rank-mean" stroke="${RANK_SERIES_INK[s.key]}" d="M${P.left} ${my}H${P.right}"/><text class="rank-mean-label" fill="${RANK_SERIES_INK[s.key]}" x="${P.right}" y="${rankFixed(labelY)}" text-anchor="end">${s.meanLabel} ${rankNumber(s.mean)}</text>`;
	}
	for (const s of series) {
		const n = s.rows.length;
		for (let rank = 0; rank < n; rank++) {
			const r = s.rows[rank];
			const x = rankFixed(n === 1 ? (P.left + P.right) / 2 : P.left + rank / (n - 1) * (P.right - P.left)), cy = rankFixed(y(r.value));
			svg += `<g class="rank-dot" data-rank-key="${s.key}" data-rank-id="${r.id}"><title>${r.title}</title><circle class="rank-hit" cx="${x}" cy="${cy}" r="5"/>`;
			if (active[s.key] === r.id) svg += `<circle class="rank-active" cx="${x}" cy="${cy}" r="7"/>`;
			svg += `<path fill="${RANK_GLYPHS[r.type].fill}" d="${rankGlyphPath(r.type, x, cy)}"/></g>`;
		}
	}
	return svg + '</svg>';
}

if (typeof module === 'object') module.exports = { RANK_GLYPHS, rankNumber, rankGlyphPath, rankLegendHtml, rankPlotSvg };
