// owns: scratch probe — long-run health trajectory of the particle lab (not loaded by the page)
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
const CREDIT = process.argv.includes('--credit');
const m = new PriceEconomy();
if (CREDIT) m.creditOn = true;
m.reset();
const diag = new EconomyDiagnostics(m);

console.log('t\tworkers\tbirths\tdeaths\tmine\tfact\tsaw\tfarm\tidleF\ttown\tcoal\tcoalFly\tcoalAsk\tcoalBuy\twageFld\tstill\twalk\tforage\twallet%\tmeanW\ttownG\tfirmG\towed\tclaims\tloans\tdeflt\tbankEq\tpool\tfoodSpoil\trefusals');
for (let t = 0; t <= TICKS; t++) {
	if (t > 0) m.step();
	if (t % 2000 === 0) {
		const s = diag.snapshot();
		console.log([
			t, s.workers, s.births, s.starved, s.mines, s.factories, s.sawmills, s.farms, s.idleFarms, s.towns,
			s.coalTotal.toFixed(1), s.coalFlight.toFixed(1), s.coalAsk.toFixed(2), s.coalBestBuyer.toFixed(2),
			s.wageAtFirms.toFixed(2), s.still, s.walking, s.forage,
			(s.walletShare * 100).toFixed(0), s.walletMean.toFixed(2),
			s.townPurse.toFixed(1), s.firmPurse.toFixed(1), s.firmOwed.toFixed(1), s.unpaidWages.toFixed(1),
			s.loans, s.defaults, s.bankEquity.toFixed(2), s.poolParticles, (s.foodSpoiled || 0).toFixed(0), s.refusals
		].join('\t'));
	}
}
console.log('gold total', m.money.total().toFixed(3), 'initial', m.money.initial, 'mined', m.money.mined.toFixed(3), 'err', (m.money.total() - m.money.initial - m.money.mined).toExponential(2));
