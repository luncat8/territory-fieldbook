// owns: reference layout replay, scene editing, warm-demand response and shared ledger gates
// run: node experiments/mape_scenes.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
for (const [, file] of fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)) {
	vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}

function advance(seconds) {
	for (let k = 0; k < Math.round(seconds / SIM_STEP_SEC); k++) main.step(SIM_STEP_SEC);
}

function validateScene() {
	assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7);
	assert.ok(Math.abs(mapePopResidual()) < 1e-3);
	assert.ok(Math.abs(mapeMoneyResidual()) < 1e-9);
	assert.ok(Math.abs(sites.initialStock - sites.remainingStock - mape.minedTotal) < 1e-7);
	assert.ok(mape.goods.every(v => Number.isFinite(v) && v >= 0));
	assert.ok(mape.demand.every(Number.isFinite));
}

function replay(id, fill) {
	main.setup(START_SEED, id, fill);
	assert.equal(mape.priceFlow, 'diffusion');
	assert.equal(mape.itemFlow, 'diffusion');
	assert.equal(mape.workerFlow, 'diffusion');
	assert.equal(clock.speed, CLOCK_DEFAULT_SPEED);
	assert.equal(clock.seconds, 0);
	assert.equal(mapeGoodsTotal(), 0);
	assert.equal(mape.workshopCount, 0);
	assert.ok(mape.flowX.every(v => v === 0) && mape.flowY.every(v => v === 0));
	assert.ok(mape.demandView[MAPE_RES.COAL].every(v => v === fill));
	assert.deepEqual(Array.from({ length: mape.mineCount }, (_, m) => [mape.mineX[m], mape.mineY[m]]), MAPE_SCENE_LAYOUTS[id].mines);
	assert.equal(mape.settleCount, MAPE_SCENE_LAYOUTS[id].towns.length);
	for (const [x, y] of MAPE_SCENE_LAYOUTS[id].towns) assert.ok(mapeIsSettlement(y * world.size + x));
	advance(6);
	assert.ok(mape.minedTotal > 0, 'seeded fresh crews run the mines');
	assert.ok(mape.flowX.some(v => v !== 0) || mape.flowY.some(v => v !== 0), 'signed demand routes stock');
	validateScene();
	return mape.goods.slice();
}

for (const id of ['a', 'b']) {
	replay(id, 0.5);
	const first = replay(id, 0);
	assert.deepEqual(replay(id, 0), first);
	advance(114);
	validateScene();
	console.log(`scene=${id} mined_120s=${mape.minedTotal.toFixed(2)} used_120s=${mape.massOut.toFixed(2)}`);
}

main.setup(START_SEED, 'a');
const town = 32 * world.size + 32;
const before = mape.demandView[MAPE_RES.COAL][town];
mapScene.tool = 2;
mapSceneEdit(32, 32);
mapeWarmDemand();
assert.ok(mape.demandView[MAPE_RES.COAL][town] > before, 'adding a buyer raises signed demand');
const stock = mapeGoodsTotal();
mapScene.tool = 3;
mapSceneEdit(32, 32);
assert.equal(mapeGoodsTotal(), stock, 'erasing a buyer never destroys its inventory');
assert.equal(mape.pop[town], 0);
validateScene();

main.setup(START_SEED);
advance(8);
assert.ok(mape.workshopCount > 0 && mape.massIn > 20, 'workshops run before any coal mine unlocks');
assert.equal(mape.minedTotal, 0);
assert.ok(Math.abs(mapeLedgerResidual()) < 1e-7);
console.log('mape_scene_checks=pass');
