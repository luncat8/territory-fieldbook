// owns: scratch probe — factory-level census at a fixed tick (not loaded by the page)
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
const m = new PriceEconomy();
m.reset();
for (let t = 0; t < TICKS; t++) m.step();

console.log('kind cell own fac cash(shr) notes(shr) owed(shr) stake coal goods pool shift hire entryW pGoods pCoal pLabor principal profit');
let n = 0;
for (let i = 0; i < ECONOMY_SIZE; i++) {
	const a = m.actors[i];
	if (a !== ECONOMY_FACTORY && a !== ECONOMY_MINE) continue;
	if (m.founding.isBuilding(i)) continue;
	const o = m.owners.ownerAt(i);
	const fac = Math.max(1, m.owners.facilities[o]);
	const hiring = m.optimizer.isHiringFirm(i);
	console.log([
		a === ECONOMY_FACTORY ? 'fact' : 'mine',
		`${i % ECONOMY_WIDTH},${Math.floor(i / ECONOMY_WIDTH)}`,
		o, fac,
		(m.owners.cash[o] / fac).toFixed(2),
		(m.owners.notes[o] / fac).toFixed(2),
		(m.owners.owed[o] / fac).toFixed(2),
		m.owners.capital[o].toFixed(2),
		m.coal[i].toFixed(2), m.goods[i].toFixed(2),
		m.poolCount[i], m.shiftCount[i],
		hiring ? 1 : 0,
		m.optimizer.entryWage(i).toFixed(3),
		m.priceGoods[i].toFixed(2), m.priceCoal[i].toFixed(3), m.priceLabor[i].toFixed(3),
		m.bank.principal[o].toFixed(2),
		m.profit[i].toFixed(3)
	].join('\t'));
	n++;
}
console.log('factories+mines', n, 'owners', m.owners.count, 'bank reserve', m.bank.reserve.toFixed(2), 'capital', m.bank.capital.toFixed(2), 'defaults', m.bank.defaults, 'loans', m.bank.loans);
console.log('bank principal by owner (top):');
for (let o = 1; o < m.owners.count; o++) {
	if (m.bank.principal[o] > 1e-9) console.log(' owner', o, 'facilities', m.owners.facilities[o], 'principal', m.bank.principal[o].toFixed(2), 'cash', m.owners.cash[o].toFixed(2), 'owed', m.owners.owed[o].toFixed(2), 'defaulted', m.bank.defaulted[o]);
}
