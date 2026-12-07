// Owns: measured session histories, throughput readouts and the live conservation balance sheet.
// Edit for: sparkline metrics, carried worker-gold, resident lifecycle, harvest/farm and waste ledger readouts.
'use strict';

class EconomyTelemetry {
	constructor() {
		this.cards = Array.from(document.querySelectorAll('.metric'), card => {
			const canvas = card.querySelector('canvas');
			return { canvas, ctx:canvas.getContext('2d'), label:card.querySelector('strong'), samples:new Float64Array(64), color:getComputedStyle(card.querySelector('.icon')).color };
		});
		this.values = new Float64Array(this.cards.length);
		this.relief = new FieldRelief($('field-relief'));
		this.clock = $('sim-time');
		this.coalMade = $('coal-made');
		this.coalBurned = $('coal-burned');
		this.coalHeld = $('coal-held');
		this.goodsMade = $('goods-made');
		this.goodsEaten = $('goods-eaten');
		this.goodsHeld = $('goods-held');
		this.laborMade = $('labor-made');
		this.laborUsed = $('labor-used');
		this.laborWalked = $('labor-walked');
		this.laborHeld = $('labor-held');
		this.depletedMade = $('depleted-made');
		this.depletedRested = $('depleted-rested');
		this.depletedHeld = $('depleted-held');
		this.goldSeeded = $('gold-seeded');
		this.goldMined = $('gold-mined');
		this.goldHeld = $('gold-held');
		this.workerCarried = $('worker-carried');
		this.ledger = {};
		for (const id of ['wood-in', 'wood-firm', 'wood-out', 'wood-held', 'food-in', 'food-firm', 'food-out', 'food-held', 'matter-used', 'co2-made', 'litter-made', 'litter-held', 'workers-seeded', 'workers-split', 'workers-starved', 'workers-held']) this.ledger[id] = $(id);
	}

	reset(model) {
		this.count = 0;
		this.stride = 15;
		this.record(model);
	}

	measure(model) {
		let coal = 0, goods = 0, labor = 0, depleted = 0, coalPrice = 0, goodsPrice = 0, carried = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			coal += model.coal[i];
			goods += model.goods[i];
			labor += model.labor[i];
			depleted += model.depleted[i];
			coalPrice += model.priceCoal[i];
			goodsPrice += model.priceGoods[i];
			carried += model.workerGoldAt(i);
		}
		this.values[0] = coal;
		this.values[1] = goods;
		this.values[2] = coalPrice / ECONOMY_SIZE;
		this.values[3] = goodsPrice / ECONOMY_SIZE;
		this.values[4] = model.money.total();
		this.laborTotal = labor;
		this.depletedTotal = depleted;
		this.carriedTotal = carried;
	}

	record(model) {
		if (model.ticks % this.stride) return;
		if (this.count === this.cards[0].samples.length) {
			this.count /= 2;
			this.stride *= 2;
			for (const card of this.cards) for (let i = 0; i < this.count; i++) card.samples[i] = card.samples[i*2];
		}
		this.measure(model);
		for (let i = 0; i < this.cards.length; i++) this.cards[i].samples[this.count] = this.values[i];
		this.count++;
	}

	fit() {
		this.relief.fit();
		const ratio = Math.min(3, window.devicePixelRatio || 1);
		for (const card of this.cards) {
			const { canvas, ctx } = card;
			card.w = canvas.clientWidth; card.h = canvas.clientHeight;
			canvas.width = Math.round(card.w * ratio); canvas.height = Math.round(card.h * ratio);
			ctx.setTransform(ratio,0,0,ratio,0,0);
			card.fill = ctx.createLinearGradient(0,0,0,card.h);
			card.fill.addColorStop(0,card.color);
			card.fill.addColorStop(1,'transparent');
		}
	}

	refresh(model) {
		this.relief.draw(model.priceGoods);
		this.measure(model);
		for (let i = 0; i < this.cards.length; i++) {
			const card = this.cards[i];
			card.label.textContent = this.values[i].toFixed(2);
			this.sparkline(card);
		}
		this.coalMade.textContent = model.producedCoal.toFixed(3);
		this.coalBurned.textContent = model.burnedCoal.toFixed(3);
		this.coalHeld.textContent = this.values[0].toFixed(3);
		this.goodsMade.textContent = model.producedGoods.toFixed(3);
		this.goodsEaten.textContent = model.consumedGoods.toFixed(3);
		this.goodsHeld.textContent = this.values[1].toFixed(3);
		this.laborMade.textContent = model.suppliedLabor.toFixed(3);
		this.laborUsed.textContent = model.workedLabor.toFixed(3);
		this.laborWalked.textContent = model.walkedLabor.toFixed(3);
		this.laborHeld.textContent = this.laborTotal.toFixed(3);
		this.depletedMade.textContent = model.emittedDepleted.toFixed(3);
		this.depletedRested.textContent = model.restedDepleted.toFixed(3);
		this.depletedHeld.textContent = this.depletedTotal.toFixed(3);
		this.goldSeeded.textContent = model.money.seeded.toFixed(2);
		this.goldMined.textContent = model.money.mined.toFixed(2);
		this.goldHeld.textContent = this.values[4].toFixed(2);
		if (this.workerCarried) this.workerCarried.textContent = this.carriedTotal.toFixed(2);
		this.showMatter(model);
		const seconds = Math.floor(model.ticks * ECONOMY_DT);
		this.clock.textContent = `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
	}

	showMatter(model) {
		const { harvest:h, land } = model, out = this.ledger;
		let wood = 0, food = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) { wood += h.wood[i]; food += h.food[i]; }
		out['wood-in'].textContent = (h.seededWood + h.harvestedWood).toFixed(3);
		if (out['wood-firm']) out['wood-firm'].textContent = model.producedWood.toFixed(3);
		out['wood-out'].textContent = (h.usedWood + h.builtWood).toFixed(3);
		out['wood-held'].textContent = wood.toFixed(3);
		out['food-in'].textContent = (h.seededFood + h.harvestedFood).toFixed(3);
		if (out['food-firm']) out['food-firm'].textContent = model.producedFood.toFixed(3);
		out['food-out'].textContent = h.eatenFood.toFixed(3);
		out['food-held'].textContent = food.toFixed(3);
		out['matter-used'].textContent = land.used.toFixed(3);
		out['co2-made'].textContent = land.co2.toFixed(3);
		out['litter-made'].textContent = land.littered.toFixed(3);
		out['litter-held'].textContent = land.litterHeld().toFixed(3);
		if (out['workers-seeded']) out['workers-seeded'].textContent = model.seededWorkers.toFixed(3);
		if (out['workers-split']) out['workers-split'].textContent = model.splitWorkers.toFixed(3);
		if (out['workers-starved']) out['workers-starved'].textContent = model.starvedWorkers.toFixed(3);
		if (out['workers-held']) out['workers-held'].textContent = model.totalWorkers().toFixed(3);
	}

	sparkline(card) {
		const { ctx:g, samples, w, h, color } = card;
		const n = this.count;
		g.clearRect(0,0,w,h);
		if (n < 2) return;
		let peak = 0.00001;
		for (let i = 0; i < n; i++) peak = Math.max(peak,samples[i]);
		const dx = (w-5)/(n-1), scale = (h-8)/peak;
		g.lineWidth = 1.35; g.strokeStyle = color; g.beginPath();
		for (let i = 0; i < n; i++) {
			const x = 2+i*dx, y = h-3-samples[i]*scale;
			if (!i) g.moveTo(x,y); else g.lineTo(x,y);
		}
		g.stroke(); g.lineTo(w-3,h); g.lineTo(2,h); g.closePath(); g.fillStyle = card.fill; g.globalAlpha = 0.22; g.fill(); g.globalAlpha = 1;
		g.beginPath(); g.arc(w-3,h-3-samples[n-1]*scale,1.8,0,Math.PI*2); g.fillStyle = color; g.fill();
	}
}
