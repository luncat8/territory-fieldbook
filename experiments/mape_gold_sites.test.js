// owns: normal-map gold deposit seed gate — deterministic sites, finite reserves, no scenario gold mint
// run: node --test experiments/mape_gold_sites.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
for (const [, file] of fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)) {
	vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}

function goldSites() {
	const found = [];
	for (let i = 0; i < SITE_CAP; i++) {
		if (sites.state[i] === SITE_STATE.GONE || sites.kind[i] !== SITE.GOLD_DEPOSIT) continue;
		found.push({ i, x: sites.x[i], y: sites.y[i], stock: sites.stock[i], state: sites.state[i] });
	}
	return found;
}

test('ordinary survey maps seed deterministic finite gold deposits without seeding gold money', () => {
	main.setup(20261117, '');
	const first = goldSites();
	assert.equal(first.length, 2);
	assert.ok(first.every(site => site.stock === SITE_GOLD_DEPOSIT_STOCK));
	assert.notEqual(first[0].x + first[0].y * world.size, first[1].x + first[1].y * world.size);
	assert.equal(mapeMoney.minted, 0);
	assert.equal(mapeGold.mined, 0);
	assert.equal(sitesName(first[0].i), 'gold deposit');
	main.setup(20261117, '');
	assert.deepEqual(goldSites(), first);
});

test('gold deposits do not enter the player gather loop or alter their reserve', () => {
	main.setup(20261117, '');
	const site = goldSites()[0];
	const before = sites.remainingStock;
	sitesWorkTick(site.i, 1);
	assert.equal(sites.stock[site.i], SITE_GOLD_DEPOSIT_STOCK);
	assert.equal(sites.remainingStock, before);
	assert.equal(mapeMoney.minted, 0);
});
