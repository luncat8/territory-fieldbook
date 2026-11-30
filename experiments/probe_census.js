// owns: scratch probe — census of stuck particles, firm health and founding finance (not loaded by the page)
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

function firmCensus() {
	let hiring = 0, noQuote = 0, noRoom = 0, owedCap = 0, broke = 0, funded = 0, total = 0;
	const why = { depotFull: 0, gate: 0, building: 0, coolInf: 0, cashZero: 0 };
	for (let i = 0; i < ECONOMY_SIZE; i++) {
		const a = m.actors[i];
		if (!a || a === ECONOMY_TOWN || a === ECONOMY_GARDEN || a === ECONOMY_FARM) continue;
		if (m.founding.isBuilding(i)) { why.building++; continue; }
		total++;
		if (m.owners.cash[m.owners.ownerAt(i)] > 1e-9) funded++; else broke++;
		if (m.optimizer.isHiringFirm(i)) hiring++;
		else {
			const recipe = m.optimizer.recipes[a];
			const outItem = recipe.outItem;
			if (outItem >= 0) {
				const outTarget = Math.max(0.25, recipe.rate * (m.scale[i] || 1) * BUFFER_SECONDS);
				if (m.goodsPool.outputHeld(outItem, i) >= outTarget) why.depotFull++;
				else {
					const outPrice = m.pricesAt(outItem)[i];
					const gate = m.optimizer.itemGate(outItem, i);
					if (gate > 0 && outPrice <= gate) why.gate++;
					else why.coolInf++;
				}
			}
		}
		const o = m.owners.ownerAt(i);
		if (m.owners.owed[o] > m.money.unitScale() * START_PRICE * 1.5) owedCap++;
		if (m.owners.cash[o] <= 1e-9) cashZeroOwners++;
	}
	return { total, hiring, funded, broke, owedCap, why };
}
let cashZeroOwners = 0;

function particleCensus() {
	let moving = 0, stoppedBuyer = 0, stoppedBuyerCashless = 0, stoppedWild = 0, waiting = 0;
	for (let p = 0; p < m.goodsPool.count; p++) {
		const cell = economyIndex(Math.floor(m.goodsPool.x[p]), Math.floor(m.goodsPool.y[p]));
		const isB = m.goodsPool.isBuyer(m.goodsPool.kind[p], cell) && !m.founding.isBuilding(cell);
		if (m.goodsPool.hx[p] !== 0 || m.goodsPool.hy[p] !== 0) moving++;
		else if (isB) {
			stoppedBuyer++;
			if (m.money.cashAt(cell) <= m.money.eps()) stoppedBuyerCashless++;
			else waiting++;
		} else stoppedWild++;
	}
	return { moving, stoppedBuyer, stoppedBuyerCashless, waiting, stoppedWild, count: m.goodsPool.count };
}

console.log('t\tfirms\thiring\tfunded\tbroke\towedCap\tdepotFull\tgateBlock\tcoolInf\tbuilding\tpool\tmoving\tstuckBuyer\tcashless\twaitCash\tstuckWild\tclaims\tfounded');
for (let t = 0; t <= TICKS; t++) {
	if (t > 0) m.step();
	if (t % 4000 === 0) {
		cashZeroOwners = 0;
		const f = firmCensus();
		const p = particleCensus();
		console.log([t, f.total, f.hiring, f.funded, f.broke, f.owedCap, f.why.depotFull, f.why.gate, f.why.coolInf, f.why.building,
			p.count, p.moving, p.stoppedBuyer, p.stoppedBuyerCashless, p.waiting, p.stoppedWild,
			m.money.claimCount, m.founding.founded].join('\t'));
	}
}
console.log('owners', m.owners.count, 'cashZeroOwners', cashZeroOwners);
