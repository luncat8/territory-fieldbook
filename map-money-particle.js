// owns: shared money kernel — owners, site lifecycle, budget waterfall, credit prefs and conservation ledgers
// edit for: capability checks, owner capital seeding, facility budget waterfall, earned bonus payouts, saved money prefs and HUD ledger
'use strict';

const KERNEL_PREFS_KEY = 'territory-fieldbook.money';
const KERNEL_START_GOLD_PER_WORKER = 1;
const KERNEL_SHARES = { bank: 0.25, owners: 0.35, towns: 0.2, wallets: 0.2 };
const KERNEL_BUDGET_SEC = 5;
const KERNEL_RESERVE_HORIZON = 16;
const KERNEL_RECEIPT_TAU = 120;

const mapeKernel = {
	ready: false, prefsLoaded: false,
	creditOn: false, creditStop: false, consent: KERNEL_CONSENT_ALL,
	ownership: 'O2', strategies: ['steady', 'cautious'], issuers: 1,
	startGoldPerWorker: KERNEL_START_GOLD_PER_WORKER,
	stage: 'bootstrap', now: 0, redeemAcc: 0, count: 1, nextBank: 0, maxTownPop: 0, fieldTick: 0,
	ownerCash: null, ownerCapital: null, ownerDebt: null, ownerBank: null, ownerSites: null,
	receipts: null, receiptsInflow: null, receiptsRate: null, budgetCost: null,
	ownerNotes: null, cellOwner: null, townNotes: null, workerNotes: null,
	custodyNotes: null, noteCoin: null, noteTransit: null, kScratch: null,
	facTarget: null, mineTarget: null, factoryOwner: null, mineOwner: null,
	bankA: null, bankB: null,
	seeded: 0, custodyGold: 0, sweeps: 0, budgets: 0, payouts: 0,
	noteBills: 0, noteWages: 0, redeemed: 0
};

function mapeKernelLoadPrefs() {
	if (mapeKernel.prefsLoaded) return;
	mapeKernel.prefsLoaded = true;
	try {
		const store = typeof localStorage === 'undefined' ? null : localStorage;
		const raw = store ? store.getItem(KERNEL_PREFS_KEY) : null;
		if (!raw) return;
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object') return;
		if (parsed.issuers === 1 || parsed.issuers === 2) mapeKernelSetIssuers(parsed.issuers);
		if (Array.isArray(parsed.strategies)) mapeKernelSetStrategies(parsed.strategies);
		if (typeof parsed.credit === 'boolean') {
			mapeKernel.creditOn = parsed.credit;
			mapeKernel.creditStop = false;
		}
	} catch {}
}

function mapeKernelSavePrefs() {
	try {
		const store = typeof localStorage === 'undefined' ? null : localStorage;
		if (!store) return;
		store.setItem(KERNEL_PREFS_KEY, JSON.stringify({
			v: 1,
			credit: Boolean(mapeKernel.creditOn && !mapeKernel.creditStop),
			issuers: mapeKernel.issuers,
			strategies: [mapeKernel.strategies[0], mapeKernel.strategies[1]]
		}));
	} catch {}
}

// M.3 credit toggle: turning credit off while notes remain outstanding enters creditStop run-off
// so existing notes keep settling and redeeming while new lending reverts to gold reserves.
function mapeKernelSetCredit(on) {
	if (on) {
		mapeKernel.creditOn = true;
		mapeKernel.creditStop = false;
		return true;
	}
	if (!mapeKernelNotesSettled()) {
		mapeKernel.creditOn = true;
		mapeKernel.creditStop = true;
		return false;
	}
	mapeKernel.creditOn = false;
	mapeKernel.creditStop = false;
	return true;
}

function mapeKernelPrepare() {
	const n = world.n;
	if (mapeKernel.ready && mapeKernel.cellOwner.length === n) return;
	mapeGoldPrepare();
	mapeKernel.ownerCash = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerCapital = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerDebt = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerBank = new Uint8Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerSites = new Uint16Array(KERNEL_OWNER_CAP);
	mapeKernel.receipts = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.receiptsInflow = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.receiptsRate = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.budgetCost = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerNotes = [new Float64Array(KERNEL_OWNER_CAP), new Float64Array(KERNEL_OWNER_CAP)];
	mapeKernel.cellOwner = new Int32Array(n);
	mapeKernel.townNotes = [new Float64Array(n), new Float64Array(n)];
	mapeKernel.workerNotes = [new Float64Array(n), new Float64Array(n)];
	mapeKernel.custodyNotes = new Float64Array(KERNEL_ISSUERS);
	mapeKernel.noteCoin = [];
	mapeKernel.kScratch = [];
	for (let k = 0; k < KERNEL_ISSUERS; k++) {
		mapeKernel.noteCoin.push([new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)]);
		mapeKernel.kScratch.push([makeGoldScratch(1 << 1), makeGoldScratch(1 << 2), makeGoldScratch(1 << 3), makeGoldScratch(1 << 2)]);
	}
	mapeKernel.noteTransit = new Float64Array(KERNEL_ISSUERS * GOLD_STREAMS);
	mapeKernel.facTarget = new Float64Array(MAPE_FACTORY_CAP);
	mapeKernel.mineTarget = new Float64Array(MAPE_MINE_CAP);
	mapeKernel.factoryOwner = new Int16Array(MAPE_FACTORY_CAP).fill(-1);
	mapeKernel.mineOwner = new Int16Array(MAPE_MINE_CAP).fill(-1);
	mapeKernel.bankA = mapeKernelMakeBank(0);
	mapeKernel.bankB = mapeKernelMakeBank(1);
	mapeKernel.ready = true;
	mapeKernelLoadPrefs();
}

function mapeKernelReset() {
	mapeGoldReset();
	for (const key of ['ownerCash', 'ownerCapital', 'ownerDebt', 'ownerBank', 'ownerSites', 'receipts', 'receiptsInflow', 'receiptsRate', 'budgetCost']) {
		mapeKernel[key].fill(0);
	}
	mapeKernel.cellOwner.fill(0);
	mapeKernel.custodyNotes.fill(0);
	mapeKernel.noteTransit.fill(0);
	mapeKernel.facTarget.fill(0);
	mapeKernel.mineTarget.fill(0);
	mapeKernel.factoryOwner.fill(-1);
	mapeKernel.mineOwner.fill(-1);
	for (let k = 0; k < KERNEL_ISSUERS; k++) {
		mapeKernel.ownerNotes[k].fill(0);
		mapeKernel.townNotes[k].fill(0);
		mapeKernel.workerNotes[k].fill(0);
		for (let s = 0; s < GOLD_STREAMS; s++) {
			mapeKernel.noteCoin[k][s].fill(0);
			clearGoldScratch(mapeKernel.kScratch[k][s]);
		}
	}
	mapeKernelResetBank(mapeKernel.bankA);
	mapeKernelResetBank(mapeKernel.bankB);
	mapeKernel.bankA.strategy = mapeKernel.strategies[0];
	mapeKernel.bankB.strategy = mapeKernel.strategies[1];
	mapeKernel.now = mapeKernel.redeemAcc = 0;
	mapeKernel.stage = 'bootstrap';
	mapeKernel.creditStop = false;
	mapeKernel.startGoldPerWorker = KERNEL_START_GOLD_PER_WORKER;
	mapeKernel.count = 1;
	mapeKernel.nextBank = 0;
	mapeKernel.maxTownPop = 0;
	mapeKernel.fieldTick = 0;
	mapeKernel.seeded = mapeKernel.custodyGold = 0;
	mapeKernel.sweeps = mapeKernel.budgets = mapeKernel.payouts = 0;
	mapeKernel.noteBills = mapeKernel.noteWages = mapeKernel.redeemed = 0;
	mapeSalesReset();
}

function mapeKernelHasOwners() {
	return Boolean(mapeKernel.ready && mapeKernel.ownerCash);
}

function mapeKernelHasNotes() {
	return Boolean(mapeKernel.ready && mapeKernel.townNotes && mapeKernel.workerNotes);
}

function mapeKernelCreateOwner(cash = 0, bankSlot) {
	if (mapeKernel.count >= KERNEL_OWNER_CAP) return 1;
	const o = mapeKernel.count++;
	mapeKernel.ownerCash[o] = cash;
	mapeKernel.ownerCapital[o] = cash;
	mapeKernel.ownerDebt[o] = KERNEL_DEBT_LIMIT;
	mapeKernel.ownerBank[o] = bankSlot !== undefined ? bankSlot : (mapeKernel.nextBank++ % mapeKernel.issuers);
	return o;
}

function mapeKernelHasGold() {
	const frame = mapeMoney.initial + mapeMoney.minted + mapeMoney.playerIn - mapeMoney.playerOut - mapeMoney.worn;
	return frame > 1e-12;
}

function mapeKernelUnitScale() {
	if (typeof mapeMoneyUnitScale === 'function') return mapeMoneyUnitScale();
	const pop = Math.max(1, mape.totalPop);
	const frame = mapeMoney.initial + mapeMoney.minted + mapeMoney.playerIn - mapeMoney.playerOut - mapeMoney.worn;
	return frame > 0 ? frame / pop : Math.max(1, mapeKernelActiveNotes() / pop);
}

function mapeKernelCirculatingGold() {
	let circ = mapeGoldTotal();
	for (let o = 1; o < mapeKernel.count; o++) circ += mapeKernel.ownerCash[o];
	return circ;
}

function mapeKernelStageNow() {
	const eps = mapeKernelEps();
	const notes = mapeKernelActiveNotes();
	const circ = mapeKernelCirculatingGold();
	return notes > circ * KERNEL_BOOT_NOTE_SHARE || (circ <= eps && notes <= eps) ? 'bootstrap' : 'working';
}

function mapeKernelBootCredit() {
	return mapeKernel.stage === 'bootstrap' && mapeKernel.creditOn && !mapeKernel.creditStop;
}

function mapeKernelOwnForCell(i) {
	if (mapeKernel.ownership === 'O1') return mapeKernelCreateOwner(0);
	const near = mapeNearestSettlement(i % world.size, (i / world.size) | 0);
	if (near >= 0 && mapeKernel.cellOwner[near] > 0) return mapeKernel.cellOwner[near];
	const o = mapeKernelCreateOwner(0);
	if (near >= 0) mapeKernel.cellOwner[near] = o;
	return o;
}

function facilityPurseOf(f) {
	return mape.factoryY[f] * world.size + mape.factoryX[f];
}

function minePurseOf(m) {
	return mape.mineY[m] * world.size + mape.mineX[m];
}

function mapeKernelSyncSites() {
	const prev = mapeGold.actorCells, prevCount = mapeGold.actorCount;
	const slots = mapeKernelSlotCount();
	for (let idx = 0; idx < prevCount; idx++) {
		const i = prev[idx];
		if (mapeGold.actors[i] === 3 && !mapeIsSettlement(i)) {
			const cash = mapeGold.purse[i] + mapeGold.workerPurse[i];
			if (cash > 0) {
				mapeGold.purse[i] = mapeGold.workerPurse[i] = mape.money[i] = 0;
				mapeKernel.custodyGold += cash;
			}
			for (let k = 0; k < slots; k++) {
				const notes = mapeKernel.townNotes[k][i] + mapeKernel.workerNotes[k][i];
				if (notes > 0) {
					mapeKernel.custodyNotes[k] += notes;
					mapeKernel.townNotes[k][i] = mapeKernel.workerNotes[k][i] = 0;
				}
			}
		}
	}
	mapeKernel.maxTownPop = 0;
	for (let k = 0; k < mape.settleCount; k++) {
		const idx = mape.settleCells[k];
		if (!mapeKernel.cellOwner[idx]) mapeKernel.cellOwner[idx] = mapeKernelCreateOwner(0);
		if (!mapeGold.scale[idx]) mapeGold.scale[idx] = 1;
		if (!mapeGold.taxMult[idx]) mapeGold.taxMult[idx] = 1;
		if (mape.pop[idx] > mapeKernel.maxTownPop) mapeKernel.maxTownPop = mape.pop[idx];
	}
	mapeGoldSyncActors();
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE) {
			const o = mapeKernel.factoryOwner[f];
			if (o > 0) {
				const idx = facilityPurseOf(f), cash = mapeGold.purse[idx];
				if (cash > 0) { mapeGold.purse[idx] = 0; mape.money[idx] = mapeGold.workerPurse[idx]; mapeKernel.ownerCash[o] += cash; }
			}
			continue;
		}
		if (mapeKernel.factoryOwner[f] < 0) mapeKernel.factoryOwner[f] = mapeKernelOwnForCell(facilityPurseOf(f));
	}
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) {
			const o = mapeKernel.mineOwner[m];
			if (o > 0) {
				const idx = minePurseOf(m), cash = mapeGold.purse[idx];
				if (cash > 0) { mapeGold.purse[idx] = 0; mape.money[idx] = mapeGold.workerPurse[idx]; mapeKernel.ownerCash[o] += cash; }
			}
			continue;
		}
		if (mapeKernel.mineOwner[m] < 0) mapeKernel.mineOwner[m] = mapeKernelOwnForCell(minePurseOf(m));
	}
}

function mapeKernelFinishSetup(perWorker) {
	if (perWorker !== undefined) mapeKernel.startGoldPerWorker = perWorker;
	mapeGoldReset();
	const n = world.n;
	let towns = 0;
	for (let i = 0; i < n; i++) if (mapeIsSettlement(i)) towns++;
	const total = mape.totalPop * mapeKernel.startGoldPerWorker;
	const townEach = towns ? total * KERNEL_SHARES.towns / towns : 0;
	const walletEach = towns ? total * KERNEL_SHARES.wallets / towns : 0;
	const ownerEach = towns ? total * KERNEL_SHARES.owners / towns : 0;
	for (let i = 0; i < n; i++) {
		if (!mapeIsSettlement(i)) continue;
		mapeGold.scale[i] = 1;
		mapeGold.taxMult[i] = 1;
		const o = mapeKernelCreateOwner(ownerEach);
		mapeKernel.cellOwner[i] = o;
		mapeGold.purse[i] += townEach;
		mapeGold.workerPurse[i] += walletEach;
	}
	const bankTotal = total * KERNEL_SHARES.bank;
	const half = mapeKernel.issuers > 1 ? bankTotal * 0.5 : bankTotal;
	mapeKernel.bankA.reserve = mapeKernel.bankA.capital = half;
	if (mapeKernel.issuers > 1) mapeKernel.bankB.reserve = mapeKernel.bankB.capital = bankTotal - half;
	mapeKernel.bankA.strategy = mapeKernel.strategies[0];
	mapeKernel.bankB.strategy = mapeKernel.strategies[1];
	mapeKernel.seeded = total;
	mapeGold.seeded = total * (KERNEL_SHARES.towns + KERNEL_SHARES.wallets);
	mapeMoney.initial = total;
	mapeMoney.minted = mapeMoney.worn = mapeMoney.mintRate = 0;
	mapeKernelSyncSites();
	mapeKernel.stage = mapeKernelStageNow();
	mapeGoldWriteInterface();
	mapeKernelWriteInterface();
}

function mapeKernelSiteOwner(i, a) {
	const size = world.size, x = i % size, y = (i / size) | 0;
	if (a === 2) {
		const f = mapeFactoryAt(x, y);
		return f >= 0 ? Math.max(0, mapeKernel.factoryOwner[f]) : 0;
	}
	const m = mapeMineAt(x, y);
	return m >= 0 ? Math.max(0, mapeKernel.mineOwner[m]) : 0;
}

function mapeKernelCaptureRevenue() {
	const actors = mapeGold.actors, list = mapeGold.actorCells, count = mapeGold.actorCount;
	for (let idx = 0; idx < count; idx++) {
		const i = list[idx], a = actors[i];
		if (a !== 1 && a !== 2) continue;
		const recv = a === 2 ? GOLD_PAY_GOODS : GOLD_PAY_COAL;
		// A mine also earns timber coin; both channels are the same owner receipt.
		const incoming = mapeGold.coin[recv][i] + (a === 1 ? mapeGold.coin[GOLD_PAY_WOOD][i] : 0);
		if (incoming <= 0) continue;
		mapeGold.coin[recv][i] = 0;
		if (a === 1) mapeGold.coin[GOLD_PAY_WOOD][i] = 0;
		const o = mapeKernelSiteOwner(i, a);
		if (o > 0) {
			mapeKernel.ownerCash[o] += incoming;
			if (a === 1 || mape.factoryState[mapeFactoryAt(i % world.size, (i / world.size) | 0)] === MAPE_FACTORY_STATE.ACTIVE) {
				mapeKernel.receipts[o] += incoming;
				mapeKernel.receiptsInflow[o] += incoming;
			}
		} else {
			mapeGold.purse[i] += incoming;
		}
	}
}

function mapeKernelSweepSites() {
	const costRate = mapeKernel.budgetCost, ownerSites = mapeKernel.ownerSites;
	const bootZero = !mapeKernelHasGold() && mapeKernelBootCredit();
	costRate.fill(0);
	ownerSites.fill(0);
	mapeKernel.facTarget.fill(0);
	mapeKernel.mineTarget.fill(0);
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE) continue;
		const o = mapeKernel.factoryOwner[f];
		if (o <= 0) continue;
		const i = facilityPurseOf(f);
		if (mapeGold.purse[i] > 0) {
			mapeKernel.ownerCash[o] += mapeGold.purse[i];
			mapeKernel.sweeps += mapeGold.purse[i];
			if (mape.factoryState[f] === MAPE_FACTORY_STATE.ACTIVE) {
				mapeKernel.receipts[o] += mapeGold.purse[i];
				mapeKernel.receiptsInflow[o] += mapeGold.purse[i];
			}
			mapeGold.purse[i] = 0;
		}
		if (mape.factoryState[f] !== MAPE_FACTORY_STATE.ACTIVE) continue;
		const crew = bootZero ? Math.max(4, mapeWorkPresent(i)) : mapeWorkPresent(i);
		const rate = crew * mapeGold.priceLabor[i] + mape.factoryCoal[f] * mapeGold.priceCoal[i];
		costRate[o] += rate;
		mapeKernel.facTarget[f] = rate * KERNEL_BUDGET_SEC;
		ownerSites[o]++;
	}
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const o = mapeKernel.mineOwner[m];
		if (o <= 0) continue;
		const i = minePurseOf(m);
		if (mapeGold.purse[i] > 0) {
			mapeKernel.ownerCash[o] += mapeGold.purse[i];
			mapeKernel.sweeps += mapeGold.purse[i];
			mapeKernel.receipts[o] += mapeGold.purse[i];
			mapeKernel.receiptsInflow[o] += mapeGold.purse[i];
			mapeGold.purse[i] = 0;
		}
		const crew = bootZero ? Math.max(3, mapeWorkPresent(i)) : mapeWorkPresent(i);
		// The mine's budget carries wages and the timber it burns: a shaft that cannot fund logs
		// stops bidding for them instead of mining on free wood.
		const timber = mape.mineRes[m] === MAPE_MINE_GOLD ? MAPE_GOLD_WOOD_RATE * tune.gold * mapeGold.priceWood[i] : 0;
		const rate = crew * mapeGold.priceLabor[i] + timber;
		costRate[o] += rate;
		mapeKernel.mineTarget[m] = rate * KERNEL_BUDGET_SEC;
		ownerSites[o]++;
	}
}

function mapeKernelPayoutWage(o, amount) {
	const sites = mapeKernel.ownerSites[o];
	if (sites === 0) { mapeKernel.custodyGold += amount; return; }
	const each = amount / sites;
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.ACTIVE && mapeKernel.factoryOwner[f] === o) {
			mapeGold.coin[GOLD_PAY_WAGE][facilityPurseOf(f)] += each;
		}
	}
	for (let m = 0; m < mape.mineCount; m++) {
		if (mapeMineActive(m) && mapeKernel.mineOwner[m] === o) mapeGold.coin[GOLD_PAY_WAGE][minePurseOf(m)] += each;
	}
}

// Earned-surplus bonuses run only after loans are cleared and paid-in capital is intact, so
// day-one scenario equity is never paid out before wage and input prices form.
function mapeKernelPayHoard(o, dt) {
	const eps = mapeKernelEps();
	if (mapeKernel.bankA.principal[o] > eps || mapeKernel.bankB.principal[o] > eps) return;
	const cr = mapeKernel.budgetCost[o];
	if (cr <= eps || mapeKernel.ownerSites[o] === 0) return;
	const frac = 1 - Math.exp(-dt * GOLD_PAYOUT_RATE);
	const keep = Math.max(mapeKernel.ownerCapital[o], cr * KERNEL_RESERVE_HORIZON);
	const hoard = mapeKernel.ownerCash[o] - keep;
	if (hoard > eps) {
		const pay = hoard * frac;
		mapeKernel.ownerCash[o] -= pay;
		mapeKernelPayoutWage(o, pay);
		mapeKernel.payouts += pay;
	}
	const noteKeep = cr * KERNEL_RESERVE_HORIZON, slots = mapeKernelSlotCount();
	for (let k = 0; k < slots; k++) {
		const excess = mapeKernel.ownerNotes[k][o] - noteKeep;
		if (excess <= eps) continue;
		const pay = excess * frac, each = pay / mapeKernel.ownerSites[o];
		mapeKernel.ownerNotes[k][o] -= pay;
		for (let f = 0; f < mape.factoryCount; f++) {
			if (mape.factoryState[f] === MAPE_FACTORY_STATE.ACTIVE && mapeKernel.factoryOwner[f] === o) {
				mapeKernel.noteCoin[k][GOLD_PAY_WAGE][facilityPurseOf(f)] += each;
			}
		}
		for (let m = 0; m < mape.mineCount; m++) {
			if (mapeMineActive(m) && mapeKernel.mineOwner[m] === o) mapeKernel.noteCoin[k][GOLD_PAY_WAGE][minePurseOf(m)] += each;
		}
		mapeKernel.noteTransit[k * GOLD_STREAMS + GOLD_PAY_WAGE] += pay;
		mapeKernel.noteWages += pay;
	}
}

function mapeKernelKeepBack(bank, o, dt) {
	if (bank.principal[o] <= mapeKernelEps()) return 0;
	const term = bank.termOrig[o] || KERNEL_LOAN_TERM;
	return (bank.principal[o] * bank.rateOrig[o] + bank.original[o] / term) * dt;
}

// Waterfall per owner: smooth receipts, count both gold and accepted notes as working capital
// before requesting a loan, fund site floats, service debt on originating banks, then pay bonuses.
function mapeKernelAllocate(dt) {
	const eps = mapeKernelEps();
	mapeKernelSweepSites();
	const costRate = mapeKernel.budgetCost;
	for (let o = 1; o < mapeKernel.count; o++) {
		mapeKernel.receiptsRate[o] += (mapeKernel.receiptsInflow[o] / dt - mapeKernel.receiptsRate[o]) * Math.min(1, dt / KERNEL_RECEIPT_TAU);
		mapeKernel.receiptsInflow[o] = 0;
		const bank = mapeKernelBankFor(o);
		const keep = mapeKernelKeepBack(mapeKernel.bankA, o, dt) + mapeKernelKeepBack(mapeKernel.bankB, o, dt);
		const notes = mapeKernelOwnerNotesAt(o);
		const want = (mapeKernelBootCredit() ? costRate[o] : Math.min(costRate[o], mapeKernel.receiptsRate[o])) * KERNEL_BUDGET_SEC;
		const liquid = Math.max(0, mapeKernel.ownerCash[o] + notes - keep);
		if (want - liquid > eps && costRate[o] > eps) {
			mapeKernelBankRequest(bank, o, (want - liquid) / KERNEL_BUDGET_SEC, mapeKernel.now);
		}
		let avail = Math.max(0, mapeKernel.ownerCash[o] - Math.max(0, keep - notes));
		for (let f = 0; f < mape.factoryCount && avail > 0; f++) {
			if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE || mapeKernel.factoryOwner[f] !== o) continue;
			const part = Math.min(mapeKernel.facTarget[f], avail);
			avail -= part;
			mapeKernel.ownerCash[o] -= part;
			mapeGold.purse[facilityPurseOf(f)] += part;
			mapeKernel.budgets += part;
		}
		for (let m = 0; m < mape.mineCount && avail > 0; m++) {
			if (!mapeMineActive(m) || mapeKernel.mineOwner[m] !== o) continue;
			const part = Math.min(mapeKernel.mineTarget[m], avail);
			avail -= part;
			mapeKernel.ownerCash[o] -= part;
			mapeGold.purse[minePurseOf(m)] += part;
			mapeKernel.budgets += part;
		}
		mapeKernelBankService(mapeKernel.bankA, o, dt);
		mapeKernelBankService(mapeKernel.bankB, o, dt);
		mapeKernelPayHoard(o, dt);
	}
}

function mapeKernelBanked() {
	let sum = mapeKernel.custodyGold + mapeKernel.bankA.reserve + mapeKernel.bankB.reserve + mapeSalesHeld();
	for (let o = 1; o < mapeKernel.count; o++) sum += mapeKernel.ownerCash[o];
	return sum;
}

// Keep mape.money and mapeMoney.pay strictly gold-denominated so mapeMoneyResidual stays exact,
// while buy, hire and view reflect spendable notes at consenting towns and owner-backed sites.
function mapeKernelWriteInterface() {
	const slots = mapeKernelSlotCount();
	const hasNotes = mapeKernelActiveNotes() > mapeKernelEps();
	const actors = mapeGold.actors, list = mapeGold.actorCells, count = mapeGold.actorCount;
	mapeMoney.external = mapeKernelBanked();
	for (let idx = 0; idx < count; idx++) {
		const i = list[idx], a = actors[i];
		if (a === 3) {
			let localNotes = 0;
			if (hasNotes) for (let k = 0; k < slots; k++) localNotes += mapeKernel.workerNotes[k][i] + mapeKernel.townNotes[k][i];
			const spend = mapeGold.purse[i] + mapeGold.workerPurse[i] + (hasNotes ? mapeKernelTownWalletNotes(i) + mapeKernelTownPurseNotes(i) : 0);
			const full = mape.pop[i] * (GOLD_TOWN_GOODS_NEED * mapeGold.priceGoods[i] + GOLD_TOWN_COAL_NEED * mapeGold.priceCoal[i]) * GOLD_PURSE_SEC;
			mapeMoney.buy[i] = GOLD_BUY_FLOOR + (1 - GOLD_BUY_FLOOR) * mapeGoldFill(spend, full);
			if (localNotes > 0) mapeMoney.view[i] += localNotes;
		} else if (a === 1 || a === 2) {
			const o = mapeKernelSiteOwner(i, a);
			const siteNotes = hasNotes && o && mapeKernel.ownerSites[o] > 0 ? mapeKernelOwnerNotesAt(o) / mapeKernel.ownerSites[o] : 0;
			const full = (a === 2 ? 32 : 12) * mapeGold.priceLabor[i] * GOLD_PURSE_SEC;
			mapeMoney.hire[i] = GOLD_HIRE_FLOOR + (GOLD_HIRE_MAX - GOLD_HIRE_FLOOR) * mapeGoldFill(mapeGold.purse[i] + siteNotes, full);
			if (siteNotes > 0) mapeMoney.view[i] += siteNotes;
		}
	}
	if (!hasNotes) return;
	const land = mapeGold.landCells, landCount = mapeGold.landCount;
	for (let k = 0; k < slots; k++) {
		const c0 = mapeKernel.noteCoin[k][0], c1 = mapeKernel.noteCoin[k][1], c2 = mapeKernel.noteCoin[k][2], c3 = mapeKernel.noteCoin[k][GOLD_PAY_WOOD];
		for (let idx = 0; idx < landCount; idx++) {
			const i = land[idx], t = c0[i] + c1[i] + c2[i] + c3[i];
			if (t > 0) mapeMoney.view[i] += t;
		}
	}
}

function mapeParticleStep(dt) {
	if (dt <= 0) return;
	mapeKernel.now += dt;
	mapeKernel.stage = mapeKernelStageNow();
	mapeKernelSyncSites();
	const fullSweep = (mapeKernel.fieldTick ^= 1) === 1;
	if (fullSweep) mapeGoldUpdateFields(true);
	mapeGoldBill(dt);
	mapeKernelCaptureRevenue();
	mapeKernelAllocate(dt);
	mapeGoldSettle(dt);
	if (fullSweep) {
		for (let s = 0; s < GOLD_STREAMS; s++) {
			if (mapeGold.askMax[s] > 0) mapeGoldTransport(mapeGold.scratch[s] || (mapeGold.scratch[s] = makeGoldScratch(1 << (s + 1))), mapeGold.coin[s], mapeGold.ask[s], 2);
		}
	}
	if (mapeKernel.creditOn || mapeKernelActiveNotes() > mapeKernelEps()) {
		mapeKernelSettleNotes(fullSweep ? 2 : 0);
		mapeKernel.redeemAcc += dt;
		if (mapeKernel.redeemAcc >= KERNEL_REDEEM_SEC) {
			mapeKernel.redeemAcc = 0;
			mapeKernelRedeemPass();
		}
	}
	if (mapeKernel.creditStop && mapeKernelNotesSettled()) {
		mapeKernel.creditOn = false;
		mapeKernel.creditStop = false;
		mapeKernelSavePrefs();
	}
	mapeSalesDrip(dt);
	mapeKernelFoldBankB();
	mapeKernel.stage = mapeKernelStageNow();
	if (fullSweep || mapeKernelActiveNotes() > mapeKernelEps()) {
		mapeGoldWriteInterface();
		mapeWalletAddView(mapeMoney.view, mapeGold.landCells, mapeGold.landCount);
	} else {
		mapeGoldSyncActorBooks();
		mapeWalletAddView(mapeMoney.view, mapeGold.actorCells, mapeGold.actorCount);
	}
	mapeKernelWriteInterface();
}

function mapeKernelTotal() {
	return mapeGoldTotal() + mapeKernelBanked();
}

function mapeKernelLedgerBankLine(bank, idx) {
	const term = mapeKernelTerms(bank);
	let tag = mapeKernelIsSuspended(bank) ? ' SUSPENDED' : '';
	if (idx >= mapeKernel.issuers) tag += ' RUN-OFF';
	return `bank${idx + 1}[${bank.strategy} r${term.rate} c${term.cover}] reserve ${bank.reserve.toFixed(2)} loans ${bank.loans} (boot ${bank.bootLoans}) cleared ${bank.cleared} (boot ${bank.bootCleared}) defaults ${bank.defaults} (boot ${bank.bootDefaults}) notes ${bank.noteIssued.toFixed(2)}/${bank.noteRetired.toFixed(2)} drift ${mapeKernelNoteDrift(idx).toExponential(1)}${tag}`;
}

function mapeKernelLedger() {
	const slots = mapeKernelSlotCount();
	const creditTag = mapeKernel.creditStop ? 'credit stopping' : (mapeKernel.creditOn ? 'credit on' : 'gold only');
	const lines = [
		`stage ${mapeKernel.stage} · ${creditTag} · gold ${mapeKernelTotal().toFixed(3)} (banked ${mapeKernelBanked().toFixed(3)}, custody ${mapeKernel.custodyGold.toFixed(3)})`,
		mapeKernelLedgerBankLine(mapeKernel.bankA, 0)
	];
	if (slots > 1) lines.push(mapeKernelLedgerBankLine(mapeKernel.bankB, 1));
	let cash = 0;
	for (let o = 1; o < mapeKernel.count; o++) cash += mapeKernel.ownerCash[o];
	lines.push(`owners ${mapeKernel.count - 1} cash ${cash.toFixed(2)} payouts ${mapeKernel.payouts.toFixed(2)} noteBills ${mapeKernel.noteBills.toFixed(2)} noteWages ${mapeKernel.noteWages.toFixed(2)} redeemed ${mapeKernel.redeemed.toFixed(2)}`);
	let resident = 0;
	for (let i = 0; i < world.n; i++) resident += mapeGold.workerPurse[i];
	let carriedNotes = 0;
	for (let k = 0; k < slots; k++) carriedNotes += mapeWalletTotal(1 + k);
	lines.push(`timber bought ${mapeGold.woodBilled.toFixed(2)}`);
	lines.push(mapeSalesLedgerLine(), `wallets resident ${resident.toFixed(2)} carried ${mapeWalletTotal(0).toFixed(2)} notes ${carriedNotes.toFixed(2)} · paid ${mapeWallet.paid.toFixed(2)} banked ${mapeWallet.banked.toFixed(2)} remitted ${mapeWallet.remitted.toFixed(2)}`);
	return lines.join('\n');
}

if (typeof module !== 'undefined') {
	module.exports = {
		KERNEL_PREFS_KEY, KERNEL_SHARES, KERNEL_BUDGET_SEC, KERNEL_RESERVE_HORIZON, KERNEL_RECEIPT_TAU,
		mapeKernel, mapeKernelHasOwners, mapeKernelHasNotes, mapeKernelLoadPrefs, mapeKernelSavePrefs, mapeKernelSetCredit,
		mapeKernelPrepare, mapeKernelReset, mapeKernelFinishSetup, mapeParticleStep,
		mapeKernelCreateOwner, mapeKernelHasGold, mapeKernelUnitScale, mapeKernelSiteOwner,
		mapeKernelTotal, mapeKernelLedger
	};
}
