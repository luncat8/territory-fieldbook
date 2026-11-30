// owns: scratch probe — town demand-side trace (not loaded by the page)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '..', 'prototype', 'particle-transfer-b2');
for (const file of ['simulation.js', 'land.js', 'steering.js', 'forage.js', 'gold.js', 'owners.js', 'currencies.js', 'banks.js', 'goods.js',
	'workforce.js', 'workers.js', 'worker-life.js', 'farms.js', 'actors.js', 'towns.js', 'settlement.js', 'founding.js', 'track.js', 'diagnostics.js', 'settings.js']) {
	vm.runInThisContext(fs.readFileSync(path.join(dir, file), 'utf8'), { filename: file });
}

const TICKS = Number(process.argv[2] || 40000);
const m = new PriceEconomy();
m.reset();

console.log('t\tpop\trooms\tsatCoal\tsatGoods\tcomfort\ttax\tpurse\tcoalSt\tgoodsSt\tcoalBid\tgoodsBid\tcoalRoom\tgoodsRoom\ttownWait\ttownRoom\tstillFresh\tshift\tpool\trestFee');
for (let t = 0; t <= TICKS; t++) {
	if (t > 0) m.step();
	if (t % 4000 === 0) {
		let pop = 0, rooms = 0, satC = 0, satG = 0, purse = 0, coalSt = 0, goodsSt = 0, coalBid = 0, goodsBid = 0, coalRoom = 0, goodsRoom = 0, wait = 0, inRoom = 0, restFee = 0, towns = 0;
		let stillFresh = 0, shift = 0, pool = 0;
		for (let i = 0; i < ECONOMY_SIZE; i++) {
			if (m.actors[i] !== ECONOMY_TOWN) continue;
			towns++;
			pop += m.pop[i]; rooms += m.rooms[i]; satC += m.satCoal[i]; satG += m.satGoods[i];
			purse += m.money.townSpendable(i); coalSt += m.coal[i]; goodsSt += m.goods[i];
			coalBid += m.towns.coalBid(i); goodsBid += m.towns.goodsBid(i);
			coalRoom += Math.max(0, m.goodsPool.cap[ITEM_COAL][i] - m.coal[i]);
			goodsRoom += Math.max(0, m.goodsPool.cap[ITEM_GOODS][i] - m.goods[i]);
			wait += m.waitCount[i]; inRoom += m.roomCount[i];
			restFee += m.towns.restTax(i);
		}
		for (let w = 0; w < m.workers.count; w++) {
			if (m.workers.state[w] === WORKER_STILL && m.workers.tired[w] <= 1e-6) stillFresh++;
			else if (m.workers.state[w] === WORKER_SHIFT) shift++;
			else if (m.workers.state[w] === WORKER_FIRM_POOL) pool++;
		}
		console.log([t, pop.toFixed(1), rooms.toFixed(1), (satC / towns).toFixed(2), (satG / towns).toFixed(2),
			((0.2 * satC + 0.8 * satG) / towns).toFixed(2), (m.towns.taxRate ? 0 : 0), purse.toFixed(1), coalSt.toFixed(2), goodsSt.toFixed(2),
			coalBid.toFixed(2), goodsBid.toFixed(2), coalRoom.toFixed(2), goodsRoom.toFixed(2), wait, inRoom, stillFresh, shift, pool,
			(restFee / towns).toFixed(2)].join('\t'));
	}
}
