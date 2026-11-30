// owns: scratch probe — late-run flow census: who collects gold, what gets abandoned (not loaded by the page)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '..', 'prototype', 'particle-transfer-b2');
for (const file of ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'currencies.js', 'banks.js', 'goods.js',
	'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js', 'diagnostics.js', 'settings.js']) {
	vm.runInThisContext(fs.readFileSync(path.join(dir, file), 'utf8'), { filename: file });
}

const TICKS = Number(process.argv[2] || 60000);
const WINDOW = 4000;
const m = new PriceEconomy();
m.reset();

let prev = null;
function mark() {
	const g = m.goodsPool;
	const spoiled = g.spoiled.slice();
	return {
		t: m.ticks, taxes: m.money.taxes, purse: m.money.townTotal(),
		prodC: m.producedCoal, burnC: m.burnedCoal, prodG: m.producedGoods, eatG: m.consumedGoods,
		prodF: m.producedFood, eatF: m.consumedFood, prodW: m.producedWood, useW: m.consumedWood,
		arr: g.arrivals, uw: g.underwaterLosses, wd: g.totalWrittenDown(),
		spoilC: spoiled[0], spoilG: spoiled[1], spoilF: spoiled[4], spoilW: spoiled[5],
		wages: m.money.wages, bonuses: m.money.bonuses, invested: 0, wallets: m.workers.totalGold()
	};
}
console.log('t\ttaxIn\tpurseD\tpurch\tprodC\tburnC\tabC\tprodG\teatG\tabG\tprodF\teatF\tabF\tprodW\tuseW\tabW\tarr\tuw\twages\tbonuses\twalletD\tfirmsClosed');
for (let t = 0; t <= TICKS; t++) {
	if (t > 0) m.step();
	if (t % WINDOW === 0) {
		const s = mark();
		if (prev) {
			const purseD = s.purse - prev.purse;
			const taxIn = s.taxes - prev.taxes;
			console.log([
				t,
				taxIn.toFixed(1), purseD.toFixed(1), (taxIn - purseD).toFixed(1),
				(s.prodC - prev.prodC).toFixed(1), (s.burnC - prev.burnC).toFixed(1), (s.spoilC - prev.spoilC).toFixed(1),
				(s.prodG - prev.prodG).toFixed(1), (s.eatG - prev.eatG).toFixed(1), (s.spoilG - prev.spoilG).toFixed(1),
				(s.prodF - prev.prodF).toFixed(1), (s.eatF - prev.eatF).toFixed(1), (s.spoilF - prev.spoilF).toFixed(1),
				(s.prodW - prev.prodW).toFixed(1), (s.useW - prev.useW).toFixed(1), (s.spoilW - prev.spoilW).toFixed(1),
				s.arr - prev.arr, s.uw - prev.uw,
				(s.wages - prev.wages).toFixed(1), (s.bonuses - prev.bonuses).toFixed(1),
				(s.wallets - prev.wallets).toFixed(1), m.founding.closed
			].join('\t'));
		}
		prev = s;
	}
}
