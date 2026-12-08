// Owns: the two canvas maps (amount and price), facility markers, parcel dots and the flow overlay.
// Edit for: palette, ramp scaling, overlay density. Never reads the tick or writes model state.
'use strict';

const RAMP_STOCK = [[0, '#141a20'], [0.14, '#1d2a30'], [0.3, '#25434a'], [0.5, '#2f6a6a'], [0.72, '#5c9c88'], [1, '#c8f0d0']];
const RAMP_PRICE = [[0, '#151220'], [0.16, '#241c38'], [0.34, '#3a2a58'], [0.56, '#5e3f86'], [0.78, '#9268bd'], [1, '#e2c8ff']];
const RAMP_GAP = 0.0002;   // the floor/ceiling guard: an all-zero plane must not divide by zero
const FLOW_GAIN = 14;      // arrow length per cell/s of net flux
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
		this.plane = 'amount';
		this.scale = 1;
		this.showFlow = true;   // set by the app; the canvas must not read app state itself
		this.raster = document.createElement('canvas');
		this.raster.width = grid.w;
		this.raster.height = grid.h;
		this.rasterCtx = this.raster.getContext('2d');
		this.image = this.rasterCtx.createImageData(grid.w, grid.h);
		this.pixels = new Uint32Array(this.image.data.buffer);
		this.overlay = document.createElement('canvas');
		this.overlayCtx = this.overlay.getContext('2d');
	}

	fit() {
		const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
		if (this.w === w && this.h === h && this.overlay.width === w) return;
		this.w = w;
		this.h = h;
		this.canvas.width = w;
		this.canvas.height = h;
		this.overlay.width = w;
		this.overlay.height = h;
		this.cellW = w / grid.w;
		this.cellH = h / grid.h;
	}

	// One paint per layer per frame: the raster is a 32x32 ImageData scaled up, so the whole map is
	// one putImageData and one drawImage, with markers and parcels on top.
	paint(item, secondary) {
		this.fit();
		// Parcels carry stock between cells, so the amount plane is empty by design and the amount
		// pane would read as a dead map. Paint the loads instead: one unit of stock at the load's
		// cell, so the same colour ramp means the same thing on every placement.
		const source = this.plane === 'amount' ? amountPlane(item) : this.plane === 'price' ? pricePlane(item) : null;
		const plane = source || amountPlane(item);
		if (this.plane === 'amount' && itemLayout.id === PLACE_PARCELS) this.paintParcelStock(plane, item);
		let peak = 0;
		for (let i = 0; i < grid.n; i++) if (plane[i] > peak) peak = plane[i];
		this.scale = peak > RAMP_GAP ? peak : 1;
		this.peak = peak;
		const px = this.pixels;
		const lut = this.lut;
		for (let i = 0; i < grid.n; i++) {
			const t = Math.min(1, Math.max(0, plane[i] / this.scale));
			px[i] = lut[(t * 1080) | 0];
		}
		this.rasterCtx.putImageData(this.image, 0, 0);
		const ctx = this.ctx;
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(this.raster, 0, 0, this.w, this.h);
		this.drawGrid(ctx);
		this.drawFlow(ctx, item);
		this.drawParcels(ctx);
		this.drawFacilities(ctx);
		return peak;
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
		ctx.strokeStyle = 'rgba(150, 235, 220, 0.5)';
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		for (let i = 0; i < grid.n; i++) {
			const vx = qx[i], vy = qy[i];
			if (Math.abs(vx) + Math.abs(vy) < FLOW_MIN) continue;
			const x = (i % grid.w + 0.5) * this.cellW;
			const y = (Math.floor(i / grid.w) + 0.5) * this.cellH;
			const len = this.cellW * 0.7;
			ctx.moveTo(x, y);
			ctx.lineTo(x + vx * len * FLOW_GAIN, y + vy * len * FLOW_GAIN);
		}
		ctx.stroke();
	}

	// Fold the in-flight pool into a scratch plane so peak, ramp and colour all come from one path.
	paintParcelStock(plane, item) {
		const scratch = this.scratch || (this.scratch = new Float64Array(grid.n));
		scratch.fill(0);
		for (let p = 0; p < parcel.count; p++) {
			if (parcel.item[p] !== item) continue;
			scratch[gridCell(Math.floor(parcel.x[p]), Math.floor(parcel.y[p]))] += parcel.amount[p];
		}
		plane.set(scratch);
	}

	drawParcels(ctx) {
		if (itemLayout.id !== PLACE_PARCELS) return;
		ctx.fillStyle = '#ffd27a';
		for (let p = 0; p < parcel.count; p++) {
			const x = parcel.x[p] * this.cellW, y = parcel.y[p] * this.cellH;
			const r = Math.max(1.5, Math.sqrt(parcel.amount[p]) * 2.2);
			ctx.beginPath();
			ctx.arc(x, y, r, 0, 6.2832);
			ctx.fill();
		}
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
