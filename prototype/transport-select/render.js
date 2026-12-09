// Owns: the amount, price and loss canvas maps, facility markers, parcel dots and the flow overlay.
// Edit for: palette, ramp scaling, overlay density. Never reads the tick or writes model state.
'use strict';

const RAMP_STOCK = [[0, '#141a20'], [0.14, '#1d2a30'], [0.3, '#25434a'], [0.5, '#2f6a6a'], [0.72, '#5c9c88'], [1, '#c8f0d0']];
const RAMP_LOSS = [[0, '#153b45'], [0.2, '#387e76'], [0.4, '#7fae72'], [0.6, '#e1bd6a'], [0.8, '#d66e42'], [1, '#8e2939']];
const RAMP_PRICE = [[0, '#151220'], [0.16, '#241c38'], [0.34, '#3a2a58'], [0.56, '#5e3f86'], [0.78, '#9268bd'], [1, '#e2c8ff']];
// Flux is a per-second rate (fields.js divides the tick's move by dt), so the busiest corridor
// cell — about 0.6 items/s on this fixture — draws roughly half a cell of arrow. The overlay used
// to scale by dt instead, which left every cell below the threshold and drew nothing at all.
const FLOW_GAIN = 1.4;     // arrow length per item/s of net flux
const FLOW_MIN = 0.004;    // below this a cell draws no arrow, so an idle map stays clean

// A palette builds a 1080-entry LUT once: the amount and price maps each get one, and the ramp
// handles below are the CSS mirrors of it, so legend and canvas never disagree about a colour.
function rampLut(stops) {
	const lut = new Uint32Array(1081);
	const rgb = stops.map(([t, hex]) => [t, parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5), 16)]);
	for (let i = 0; i <= 1080; i++) {
		const t = i / 1080;
		let hi = 1;
		while (hi < rgb.length - 1 && t > rgb[hi][0]) hi++;
		const a = rgb[hi - 1], b = rgb[hi];
		const k = (t - a[0]) / (b[0] - a[0] || 1);
		const r = Math.round(a[1] + (b[1] - a[1]) * k);
		const g = Math.round(a[2] + (b[2] - a[2]) * k);
		const bl = Math.round(a[3] + (b[3] - a[3]) * k);
		lut[i] = (255 << 24) | (bl << 16) | (g << 8) | r;
	}
	return lut;
}

function rampCss(stops) {
	return `linear-gradient(90deg, ${stops.map(([t, c]) => `${c} ${(t * 100).toFixed(0)}%`).join(', ')})`;
}

class FieldCanvas {
	constructor(canvas, ramp, label) {
		this.canvas = canvas;
		this.ctx = canvas.getContext('2d', { alpha: false });
		this.lut = ramp;
		this.label = label;
		this.layer = label;
		this.min = 0;
		this.max = 0;
		this.scale = 0;
		this.gridW = 0;
		this.gridH = 0;
		this.showFlow = true;   // set by the app; the canvas must not read app state itself
		this.raster = document.createElement('canvas');
		this.rasterCtx = this.raster.getContext('2d');
		this.image = null;
		this.pixels = null;
		this.overlay = document.createElement('canvas');
		this.overlayCtx = this.overlay.getContext('2d');
	}

	fit() {
		const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
		const sizeChanged = this.w !== w || this.h !== h || this.overlay.width !== w;
		const gridChanged = this.gridW !== grid.w || this.gridH !== grid.h;
		if (sizeChanged) {
			this.w = w;
			this.h = h;
			this.canvas.width = w;
			this.canvas.height = h;
			this.overlay.width = w;
			this.overlay.height = h;
		}
		if (gridChanged) {
			this.gridW = grid.w;
			this.gridH = grid.h;
			this.raster.width = grid.w;
			this.raster.height = grid.h;
			this.image = this.rasterCtx.createImageData(grid.w, grid.h);
			this.pixels = new Uint32Array(this.image.data.buffer);
		}
		if (gridChanged || sizeChanged) {
			this.cellW = w / grid.w;
			this.cellH = h / grid.h;
		}
	}

	paint(item) {
		this.fit();
		const plane = this.planeFor(item);
		let min = Infinity, max = -Infinity;
		for (let i = 0; i < grid.n; i++) {
			const value = plane[i];
			if (value < min) min = value;
			if (value > max) max = value;
		}
		this.min = Number.isFinite(min) ? min : 0;
		this.max = Number.isFinite(max) ? max : 0;
		if (this.layer === 'loss') { this.min = 1; this.max = grid.lossMax; }
		this.scale = this.max - this.min;
		const px = this.pixels;
		const lut = this.lut;
		for (let i = 0; i < grid.n; i++) {
			const t = this.scale > 0 ? (plane[i] - this.min) / this.scale : (this.max > 0 ? 1 : 0);
			px[i] = lut[(Math.min(1, Math.max(0, t)) * 1080) | 0];
		}
		this.rasterCtx.putImageData(this.image, 0, 0);
		const ctx = this.ctx;
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(this.raster, 0, 0, this.w, this.h);
		this.drawGrid(ctx);
		this.drawFlow(ctx, item);
		this.drawParcels(ctx);
		this.drawFacilities(ctx);
		return this.max;
	}

	planeFor(item) {
		if (this.layer === 'loss') return grid.loss;
		if (this.layer === 'amount') {
			if (itemLayout.id === PLACE_PARCELS) return this.parcelStock(item);
			if (itemLayout.id === PLACE_ROAD) return this.convoyStock(item);
			return amountPlane(item);
		}
		return itemLayout.id === PLACE_UNIFIED ? placementPotential(item) : pricePlane(item);
	}

	drawGrid(ctx) {
		ctx.strokeStyle = 'rgba(255,255,255,0.045)';
		ctx.lineWidth = 1;
		ctx.beginPath();
		for (let x = 1; x < grid.w; x++) {
			const px = Math.round(x * this.cellW) + 0.5;
			ctx.moveTo(px, 0);
			ctx.lineTo(px, this.h);
		}
		for (let y = 1; y < grid.h; y++) {
			const py = Math.round(y * this.cellH) + 0.5;
			ctx.moveTo(0, py);
			ctx.lineTo(this.w, py);
		}
		ctx.stroke();
	}

	drawFlow(ctx, item) {
		if (!this.showFlow) return;
		const qx = fields.qx, qy = fields.qy;
		const flowOffset = item * fields.size;
		ctx.strokeStyle = 'rgba(150, 235, 220, 0.5)';
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		for (let i = 0; i < grid.n; i++) {
			const vx = qx[flowOffset + i], vy = qy[flowOffset + i];
			if (Math.abs(vx) + Math.abs(vy) < FLOW_MIN) continue;
			const x = (i % grid.w + 0.5) * this.cellW;
			const y = (Math.floor(i / grid.w) + 0.5) * this.cellH;
			const len = this.cellW * 0.7;
			ctx.moveTo(x, y);
			ctx.lineTo(x + vx * len * FLOW_GAIN, y + vy * len * FLOW_GAIN);
		}
		ctx.stroke();
	}

	// Parcel stock is a display-only projection; never copy it into the simulation's empty map plane.
	parcelStock(item) {
		if (!this.scratch || this.scratch.length !== grid.n) this.scratch = new Float64Array(grid.n);
		const scratch = this.scratch;
		scratch.fill(0);
		for (let p = 0; p < parcel.count; p++) {
			if (parcel.item[p] !== item) continue;
			scratch[gridCell(Math.floor(parcel.x[p]), Math.floor(parcel.y[p]))] += parcel.amount[p];
		}
		return scratch;
	}

	drawParcels(ctx) {
		if (itemLayout.id === PLACE_PARCELS) {
			ctx.fillStyle = '#ffd27a';
			for (let p = 0; p < parcel.count; p++) {
				const x = parcel.x[p] * this.cellW, y = parcel.y[p] * this.cellH;
				const r = Math.max(1.5, Math.sqrt(parcel.amount[p]) * 2.2);
				ctx.beginPath();
				ctx.arc(x, y, r, 0, 6.2832);
				ctx.fill();
			}
			return;
		}
		if (itemLayout.id !== PLACE_ROAD) return;
		// A truck is a square: loaded toward the buyer, hollow on the run home.
		for (let t = 0; t < convoy.count; t++) {
			const [x, y] = this.truckPos(t);
			const r = Math.max(2, Math.sqrt(convoy.load[t]) * 2);
			ctx.fillStyle = convoy.load[t] > 0 ? '#ffd27a' : 'rgba(255, 210, 140, 0.35)';
			ctx.fillRect(x - r, y - r, r * 2, r * 2);
		}
	}

	// Truck position in pixels: its cell plus the progress it has made along the current edge.
	truckPos(t) {
		const route = convoy.route[convoy.item[t]];
		const leg = convoy.leg[t], dir = convoy.dir[t];
		const a = route[leg];
		const next = leg + dir;
		const b = next >= 0 && next < route.length ? route[next] : a;
		const ax = a % grid.w, ay = Math.floor(a / grid.w);
		const bx = ax + shortDx(b % grid.w - ax), by = ay + shortDy(Math.floor(b / grid.w) - ay);
		const k = convoy.frac[t];
		return [(ax + (bx - ax) * k + 0.5) * this.cellW, (ay + (by - ay) * k + 0.5) * this.cellH];
	}

	// Cargo aboard the fleet, projected for display only — the simulation keeps it in depot books.
	convoyStock(item) {
		if (!this.scratch || this.scratch.length !== grid.n) this.scratch = new Float64Array(grid.n);
		const scratch = this.scratch;
		scratch.fill(0);
		for (let t = 0; t < convoy.count; t++) {
			if (convoy.item[t] !== item || convoy.load[t] <= 0) continue;
			const route = convoy.route[item];
			const leg = convoy.leg[t], dir = convoy.dir[t];
			const next = leg + dir;
			const cell = next >= 0 && next < route.length && convoy.frac[t] > 0.5 ? route[next] : route[leg];
			scratch[cell] += convoy.load[t];
		}
		return scratch;
	}

	drawFacilities(ctx) {
		const sim = simRun.sim;
		if (!sim) return;
		for (let f = 0; f < FACILITY_COUNT; f++) {
			const i = sim.cells[f];
			const x = (i % grid.w + 0.5) * this.cellW;
			const y = (Math.floor(i / grid.w) + 0.5) * this.cellH;
			const size = Math.min(this.cellW, this.cellH) * 0.62;
			ctx.strokeStyle = f === FACILITY_MINE ? '#ffd9a8' : '#b8f0ff';
			ctx.lineWidth = 2;
			ctx.beginPath();
			if (f === FACILITY_MINE) {
				ctx.moveTo(x, y - size);
				ctx.lineTo(x + size, y);
				ctx.lineTo(x, y + size);
				ctx.lineTo(x - size, y);
			} else {
				ctx.moveTo(x - size * 0.8, y - size * 0.8);
				ctx.lineTo(x + size * 0.8, y - size * 0.8);
				ctx.lineTo(x + size * 0.8, y + size * 0.8);
				ctx.lineTo(x - size * 0.8, y + size * 0.8);
			}
			ctx.closePath();
			ctx.stroke();
			ctx.fillStyle = ctx.strokeStyle;
			ctx.font = `600 ${Math.max(10, this.cellW * 0.5)}px ui-monospace, monospace`;
			ctx.textAlign = 'center';
			ctx.fillText(FACILITY_TAG[f], x, y - size - 4);
		}
	}
}

if (typeof module !== 'undefined') {
	module.exports = { RAMP_STOCK, RAMP_PRICE, rampLut, rampCss, FieldCanvas };
}
