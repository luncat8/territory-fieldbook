// owns: particle money engine — the monetary kernel ported from the particle lab (plan M.10 Phase B):
// owner/facility registry, strategy banks (F1 gold + F3 credit notes), note settlement over the gold
// engine's flow fields, redemption queues and the gold/note conservation ledgers.
// edit for: owner budgeting, bank strategy terms, note consent/settlement and the kernel ledgers.
'use strict';

// The kernel rides the gold engine's per-cell settlement (prices, bills, coin transport) and adds the
// accounting layer the lab validated: firms no longer own private purses — facility purses are bounded
// budget allocations swept from a shared owner account, owners borrow working capital from a strategy
// bank when budgets fall short, and consenting towns settle bills in credit notes (M.1a/M.4/M.5).
const KERNEL_START_GOLD_PER_WORKER = 1;
// Scenario allocation of starting gold; sums to 1 and every bucket is recorded once as initial gold.
const KERNEL_SHARES = { bank: 0.25, owners: 0.35, towns: 0.2, wallets: 0.2 };
const KERNEL_BUDGET_SEC = 5;       // per-facility float target; the substrate trims purses above 4 s
const KERNEL_RESERVE_HORIZON = 16; // owner payout horizon so portfolios do not hoard forever
// Game-scale constants: a full crew's working float is ~20 g (lab OWNER_DEBT_LIMIT 6 × the game's
// ~20 g firm unit), and term/grace must outlast the goods delivery lag the lab never had.
const KERNEL_DEBT_LIMIT = 120;
const KERNEL_LOAN_TERM = 240;
const KERNEL_LOAN_GRACE = 90;
const KERNEL_LOAN_MIN = 1.6;
const KERNEL_LOAN_SLACK = 4;
const KERNEL_LOAN_RETRY = 5;
const KERNEL_REDEEM_SEC = 8;       // redemption window cadence per holder
const KERNEL_RECEIPT_TAU = 120;    // revenue smoothing horizon: boot town-purse dumps must not size loans
const KERNEL_REDEEM_SHARE = 0.2;
const KERNEL_EPS = 1e-9;
const KERNEL_OWNER_CAP = 128;
const KERNEL_ISSUERS = 2;

// Fixed lender characters (plan M.4 bank strategies): declared rate + working-capital cover.
const KERNEL_STRATEGIES = {
	bold: { name: 'Bold', rate: 0.0015, cover: 36 },
	steady: { name: 'Steady', rate: 0.002, cover: 24 },
	cautious: { name: 'Cautious', rate: 0.003, cover: 12 }
};
// Bootstrap and similar scarce-money stages get separate behavior (plan M.9): while credit, not gold,
// carries the money supply, every bank lends at expansion terms — tight cover in a moneyless world is
// absent credit, not a safe book. Characters are judged only in the working-economy stage.
const KERNEL_BOOT_TERMS = KERNEL_STRATEGIES.bold;
const KERNEL_BOOT_NOTE_SHARE = 0.5;
const KERNEL_STRATEGY_IDS = ['bold', 'steady', 'cautious'];
// Confirmed defaults (plan M.9): single issuer steady, two issuers bold+cautious — the pair contrasts
// circulation breadth against repayment quality in the working economy.
const KERNEL_DEFAULT_STRATEGIES = ['steady', 'cautious'];
const KERNEL_PAIR_STRATEGIES = ['bold', 'cautious'];
const KERNEL_CONSENT_ALL = 0;
const KERNEL_CONSENT_SELECTIVE = 1;

const mapeKernel = {
	creditOn: false,
	consent: KERNEL_CONSENT_ALL,
	ownership: 'O2',
	strategies: KERNEL_DEFAULT_STRATEGIES,
	issuers: 1,
	// Starting gold is a scenario quantity (plan M.1), never a hardcoded grant; 0 seeds a bootstrap scene.
	startGoldPerWorker: KERNEL_START_GOLD_PER_WORKER,
	stage: 'bootstrap',
	now: 0,
	ownerCash: null,
	ownerCapital: null,
	ownerDebt: null,
	ownerBank: null,
	ownerNotes: null,
	cellOwner: null,
	townNotes: null,
	workerNotes: null,
	custodyNotes: null,
	noteCoin: null,
	kScratch: null,
	budgetCost: null,
	budgetShort: null,
	facTarget: null,
	mineTarget: null,
	factoryOwner: null,
	mineOwner: null,
	bankA: null,
	bankB: null,
	receipts: null,
	receiptsRate: null,
	receiptsInflow: null,
	redeemAcc: 0,
	count: 1,
	nextBank: 0,
	seeded: 0,
	custodyGold: 0,
	maxTownPop: 0,
	sweeps: 0,
	budgets: 0,
	payouts: 0,
	noteBills: 0,
	noteWages: 0,
	redeemed: 0
};

function mapeKernelPrepare() {
	const n = world.n;
	if (mapeKernel.ownerCash) return;
	mapeKernel.ownerCash = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerCapital = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerDebt = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerBank = new Uint8Array(KERNEL_OWNER_CAP);
	mapeKernel.receipts = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.receiptsRate = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.receiptsInflow = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.ownerNotes = [new Float64Array(KERNEL_OWNER_CAP), new Float64Array(KERNEL_OWNER_CAP)];
	mapeKernel.cellOwner = new Int32Array(n);
	mapeKernel.townNotes = [new Float64Array(n), new Float64Array(n)];
	mapeKernel.workerNotes = [new Float64Array(n), new Float64Array(n)];
	mapeKernel.custodyNotes = new Float64Array(KERNEL_ISSUERS);
	mapeKernel.noteCoin = [0, 1].map(() => [0, 1, 2].map(() => new Float64Array(n)));
	// Same buyer masks as the gold coin channels: mines never emit coal coin, factories never emit
	// goods coin, towns never emit wage coin — note channels ride the identical ask gradients.
	mapeKernel.kScratch = [0, 1].map(() => [makeGoldScratch(1 << 1), makeGoldScratch(1 << 2), makeGoldScratch(1 << 3)]);
	mapeKernel.budgetCost = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.budgetShort = new Float64Array(KERNEL_OWNER_CAP);
	mapeKernel.facTarget = new Float64Array(MAPE_FACTORY_CAP);
	mapeKernel.mineTarget = new Float64Array(MAPE_MINE_CAP);
	mapeKernel.factoryOwner = new Int16Array(MAPE_FACTORY_CAP).fill(-1);
	mapeKernel.mineOwner = new Int16Array(MAPE_MINE_CAP).fill(-1);
	mapeKernel.bankA = mapeKernelMakeBank(0);
	mapeKernel.bankB = mapeKernelMakeBank(1);
}

function mapeKernelMakeBank(slot) {
	return {
		slot,
		strategy: 'steady',
		reserve: 0,
		capital: 0,
		principal: new Float64Array(KERNEL_OWNER_CAP),
		original: new Float64Array(KERNEL_OWNER_CAP),
		interestDue: new Float64Array(KERNEL_OWNER_CAP),
		principalDue: new Float64Array(KERNEL_OWNER_CAP),
		overdue: new Float64Array(KERNEL_OWNER_CAP),
		defaulted: new Uint8Array(KERNEL_OWNER_CAP),
		retryAt: new Float64Array(KERNEL_OWNER_CAP),
		noteLoan: new Uint8Array(KERNEL_OWNER_CAP),
		// Rate and stage are pinned at origination: a later stage flip or strategy swap is a new-loan
		// policy, never a retroactive contract change (plan M.8).
		rateOrig: new Float64Array(KERNEL_OWNER_CAP),
		bootLoan: new Uint8Array(KERNEL_OWNER_CAP),
		lent: 0,
		repaid: 0,
		interest: 0,
		writtenOff: 0,
		loans: 0,
		cleared: 0,
		defaults: 0,
		bootLoans: 0,
		bootCleared: 0,
		bootDefaults: 0,
		refusals: 0,
		noteIssued: 0,
		noteRetired: 0,
		noteLiability: 0,
		queue: []
	};
}

function mapeKernelReset() {
	const n = world.n;
	mapeKernel.ownerCash.fill(0);
	mapeKernel.ownerCapital.fill(0);
	mapeKernel.ownerDebt.fill(0);
	mapeKernel.ownerBank.fill(0);
	mapeKernel.receipts.fill(0);
	mapeKernel.receiptsRate.fill(0);
	mapeKernel.receiptsInflow.fill(0);
	for (const col of mapeKernel.ownerNotes) col.fill(0);
	mapeKernel.cellOwner.fill(0);
	for (const col of mapeKernel.townNotes) col.fill(0);
	for (const col of mapeKernel.workerNotes) col.fill(0);
	mapeKernel.custodyNotes.fill(0);
	for (const channels of mapeKernel.noteCoin) for (const col of channels) col.fill(0);
	mapeKernel.budgetCost.fill(0);
	mapeKernel.budgetShort.fill(0);
	mapeKernel.facTarget.fill(0);
	mapeKernel.mineTarget.fill(0);
	mapeKernel.factoryOwner.fill(-1);
	mapeKernel.mineOwner.fill(-1);
	for (const bank of [mapeKernel.bankA, mapeKernel.bankB]) {
		for (const col of [bank.principal, bank.original, bank.interestDue, bank.principalDue, bank.overdue, bank.retryAt, bank.rateOrig]) col.fill(0);
		bank.defaulted.fill(0);
		bank.noteLoan.fill(0);
		bank.bootLoan.fill(0);
		bank.reserve = bank.capital = 0;
		bank.lent = bank.repaid = bank.interest = bank.writtenOff = 0;
		bank.loans = bank.cleared = bank.defaults = bank.refusals = 0;
		bank.bootLoans = bank.bootCleared = bank.bootDefaults = 0;
		bank.noteIssued = bank.noteRetired = bank.noteLiability = 0;
		bank.queue.length = 0;
	}
	mapeKernel.now = 0;
	mapeKernel.stage = 'bootstrap';
	mapeKernel.startGoldPerWorker = KERNEL_START_GOLD_PER_WORKER;
	mapeKernel.redeemAcc = 0;
	mapeKernel.count = 1;
	mapeKernel.nextBank = 0;
	mapeKernel.seeded = 0;
	mapeKernel.custodyGold = 0;
	mapeKernel.maxTownPop = 0;
	mapeKernel.sweeps = 0;
	mapeKernel.budgets = 0;
	mapeKernel.payouts = 0;
	mapeKernel.noteBills = 0;
	mapeKernel.noteWages = 0;
	mapeKernel.redeemed = 0;
}

function mapeKernelCreateOwner() {
	if (mapeKernel.count >= KERNEL_OWNER_CAP) return 0;
	const o = mapeKernel.count++;
	mapeKernel.ownerDebt[o] = KERNEL_DEBT_LIMIT;
	// Firms choose their bank (plan M.9): split across issuers at creation so both books populate.
	mapeKernel.ownerBank[o] = mapeKernel.nextBank++ % mapeKernel.issuers;
	return o;
}

// Scenario funding (plan M.1): one gram per worker split into bank equity, owner capital, town
// treasuries and workforce wallets, recorded once. Settlements that grow later never mint.
function mapeKernelFinishSetup() {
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
		mapeGold.actors[i] = 3;
		mapeGold.scale[i] = 1;
		mapeGold.taxMult[i] = 1;
		const o = mapeKernelCreateOwner();
		mapeKernel.cellOwner[i] = o;
		mapeGold.purse[i] += townEach;
		mapeGold.workerPurse[i] += walletEach;
		mapeKernel.ownerCash[o] = ownerEach;
		mapeKernel.ownerCapital[o] = ownerEach;
	}
	const bankTotal = total * KERNEL_SHARES.bank;
	const half = mapeKernel.issuers > 1 ? bankTotal * 0.5 : bankTotal;
	mapeKernel.bankA.reserve = mapeKernel.bankA.capital = half;
	if (mapeKernel.issuers > 1) mapeKernel.bankB.reserve = mapeKernel.bankB.capital = bankTotal - half;
	mapeKernel.bankA.strategy = mapeKernel.strategies[0];
	mapeKernel.bankB.strategy = mapeKernel.strategies[1];
	mapeKernel.seeded = total;
	mapeMoney.initial = total;
	mapeMoney.minted = 0;
	mapeMoney.worn = 0;
	mapeMoney.mintRate = 0;
	mapeKernel.stage = mapeKernelStageNow();
	mapeKernelWriteInterface();
}

// Issuer count applies the confirmed strategy defaults (plan M.9); explicit ids still override via
// mapeKernelSetStrategies. Owner bank slots already assigned keep their bank — switch before seeding.
function mapeKernelSetIssuers(count) {
	mapeKernel.issuers = count === 2 ? 2 : 1;
	mapeKernel.strategies = (mapeKernel.issuers > 1 ? KERNEL_PAIR_STRATEGIES : KERNEL_DEFAULT_STRATEGIES).slice();
	mapeKernel.bankA.strategy = mapeKernel.strategies[0];
	mapeKernel.bankB.strategy = mapeKernel.strategies[1];
}

function mapeKernelSetStrategies(ids) {
	const pick = id => KERNEL_STRATEGY_IDS.includes(id) ? id : 'steady';
	mapeKernel.strategies = [pick(ids[0]), pick(ids[1])];
	mapeKernel.bankA.strategy = mapeKernel.strategies[0];
	mapeKernel.bankB.strategy = mapeKernel.strategies[1];
}

// Assign every active facility a stable owner (plan M.1a): O2 portfolios anchor to the nearest
// settlement's owner at activation; O1 isolates each site. Slots keep the assignment across ticks.
function mapeKernelSyncOwners() {
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE || mapeKernel.factoryOwner[f] >= 0) continue;
		mapeKernel.factoryOwner[f] = mapeKernelOwnForCell(mape.factoryY[f] * world.size + mape.factoryX[f]);
	}
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m) || mapeKernel.mineOwner[m] >= 0) continue;
		mapeKernel.mineOwner[m] = mapeKernelOwnForCell(mape.mineY[m] * world.size + mape.mineX[m]);
	}
}

function mapeKernelOwnForCell(i) {
	if (mapeKernel.ownership === 'O1') return mapeKernelCreateOwner();
	const near = mapeNearestSettlement(i % world.size, (i / world.size) | 0);
	if (near >= 0 && mapeKernel.cellOwner[near] > 0) return mapeKernel.cellOwner[near];
	const o = mapeKernelCreateOwner();
	if (near >= 0) mapeKernel.cellOwner[near] = o;
	return o;
}

// Bootstrap stage: credit notes, not gold, carry the money supply — including an untouched zero-gold
// scene. Stage-scoped ledgers keep the working economy's book quality a separate judgment (plan M.9).
function mapeKernelCirculatingGold() {
	let circ = mapeGoldTotal();
	for (let o = 1; o < mapeKernel.count; o++) circ += mapeKernel.ownerCash[o];
	return circ;
}

function mapeKernelStageNow() {
	let notes = mapeKernel.bankA.noteLiability;
	if (mapeKernel.issuers > 1) notes += mapeKernel.bankB.noteLiability;
	const circ = mapeKernelCirculatingGold();
	return notes > circ * KERNEL_BOOT_NOTE_SHARE || (circ <= KERNEL_EPS && notes <= KERNEL_EPS) ? 'bootstrap' : 'working';
}

// Bootstrap credit: notes are the only money and there is no revenue history to judge, so lending
// overrides the assigned character and rides the cost horizon (the lab's validated 0 g F3 rule).
function mapeKernelBootCredit() {
	return mapeKernel.stage === 'bootstrap' && mapeKernel.creditOn;
}

// Money frame per worker (plan M.1): nominal loan gates ride monetized gold, not a 1 g constant — a
// fixed minimum strands every borrower at small scenarios. Monetized stock, not circulating: gold
// parked in a vault still sets the price frame.
function mapeKernelUnitScale() {
	const frame = mapeMoney.initial + mapeMoney.minted + mapeMoney.playerIn - mapeMoney.playerOut - mapeMoney.worn;
	return Math.max(KERNEL_EPS, frame / Math.max(1, mape.totalPop));
}

function mapeKernelTerms(bank) {
	if (mapeKernel.stage === 'bootstrap') return KERNEL_BOOT_TERMS;
	return KERNEL_STRATEGIES[bank.strategy] || KERNEL_STRATEGIES.steady;
}

function mapeKernelBankFor(o) {
	return mapeKernel.ownerBank[o] === 1 ? mapeKernel.bankB : mapeKernel.bankA;
}

function mapeKernelHeadroom(o) {
	return Math.max(0, mapeKernel.ownerDebt[o] - mapeKernelBankFor(o).principal[o]);
}

function mapeKernelIsSuspended(bank) {
	return bank.queue.length > 0;
}

// Bounded F3 note issuance or F1 reserve lending, sized to the strategy's cover horizon (plan M.4).
function mapeKernelBankRequest(bank, o, costRate, now) {
	if (bank.defaulted[o] || bank.principal[o] > KERNEL_EPS || now < bank.retryAt[o]) return 0;
	if (mapeKernelIsSuspended(bank)) {
		bank.refusals++;
		bank.retryAt[o] = now + KERNEL_LOAN_RETRY;
		return 0;
	}
	// Working capital rides proven revenue in the working economy (plan M.4: projectLimit from a
	// conservative repayment budget): pre-revenue sites take no loan, because the delivery lag defaults
	// them regardless. Bootstrap credit has no revenue history — the loan funds the cost horizon, and
	// its defaults are the stage's cost, judged separately (plan M.9).
	const cap = mapeKernelBootCredit() ? mapeKernelHeadroom(o)
		: Math.min(mapeKernelHeadroom(o), mapeKernel.receiptsRate[o] * KERNEL_BUDGET_SEC);
	const amount = Math.min(costRate * mapeKernelTerms(bank).cover, cap);
	if (amount <= KERNEL_EPS || amount < KERNEL_LOAN_MIN * mapeKernelUnitScale()) return 0;
	if (mapeKernel.creditOn) {
		// F3: the notes are the bank's own liability — expansion adds notes, never gold.
		mapeKernel.ownerNotes[bank.slot][o] += amount;
		bank.noteLiability += amount;
		bank.noteIssued += amount;
		bank.noteLoan[o] = 1;
	} else {
		if (amount > bank.reserve) {
			bank.refusals++;
			bank.retryAt[o] = now + KERNEL_LOAN_RETRY;
			return 0;
		}
		bank.reserve -= amount;
		mapeKernel.ownerCash[o] += amount;
		bank.lent += amount;
	}
	bank.principal[o] = bank.original[o] = amount;
	bank.interestDue[o] = bank.principalDue[o] = bank.overdue[o] = 0;
	bank.rateOrig[o] = mapeKernelTerms(bank).rate;
	bank.bootLoan[o] = mapeKernel.stage === 'bootstrap' ? 1 : 0;
	bank.loans++;
	if (bank.bootLoan[o]) bank.bootLoans++;
	return amount;
}

// Simple interest at the originated rate, interest before principal, arrears after slack, default after
// grace (plan M.4) — a stage flip or strategy swap never reprices an open loan.
function mapeKernelBankService(bank, o, dt) {
	if (bank.principal[o] <= KERNEL_EPS) return;
	const notes = mapeKernel.ownerNotes[bank.slot];
	const rate = bank.rateOrig[o];
	bank.interestDue[o] += bank.principal[o] * rate * dt;
	bank.principalDue[o] = Math.min(bank.principal[o], bank.principalDue[o] + bank.original[o] / KERNEL_LOAN_TERM * dt);
	const due = bank.interestDue[o] + bank.principalDue[o];
	let purse = mapeKernel.ownerCash[o];
	if (bank.noteLoan[o]) purse += notes[o];
	const paid = Math.min(purse, due);
	const notePaid = bank.noteLoan[o] ? Math.min(paid, notes[o]) : 0;
	const goldPaid = Math.min(mapeKernel.ownerCash[o], paid - notePaid);
	const effInt = Math.min(paid, bank.interestDue[o]);
	const effPrin = Math.max(0, paid - effInt);
	notes[o] -= notePaid;
	mapeKernel.ownerCash[o] -= goldPaid;
	bank.noteLiability -= notePaid;
	bank.noteRetired += notePaid;
	bank.reserve += goldPaid;
	bank.interestDue[o] -= effInt;
	bank.principalDue[o] -= effPrin;
	bank.principal[o] -= effPrin;
	bank.interest += effInt;
	if (!bank.noteLoan[o]) bank.repaid += effPrin;
	mapeKernelDrainQueue(bank);
	if (bank.principal[o] <= KERNEL_EPS) {
		if (!bank.noteLoan[o]) bank.repaid += bank.principal[o];
		bank.principal[o] = bank.original[o] = 0;
		bank.interestDue[o] = bank.principalDue[o] = bank.overdue[o] = 0;
		bank.noteLoan[o] = 0;
		bank.cleared++;
		if (bank.bootLoan[o]) {
			bank.bootCleared++;
			bank.bootLoan[o] = 0;
		}
		return;
	}
	const installment = bank.original[o] / KERNEL_LOAN_TERM;
	const slack = (installment + bank.principal[o] * rate) * KERNEL_LOAN_SLACK;
	bank.overdue[o] = bank.interestDue[o] + bank.principalDue[o] > slack ? bank.overdue[o] + dt : 0;
	if (bank.overdue[o] >= KERNEL_LOAN_GRACE) {
		// Default writes down the loan asset only — circulating money stays untouched (plan M.4).
		bank.writtenOff += bank.principal[o];
		bank.principal[o] = bank.original[o] = 0;
		bank.interestDue[o] = bank.principalDue[o] = bank.overdue[o] = 0;
		bank.noteLoan[o] = 0;
		bank.defaulted[o] = 1;
		bank.defaults++;
		if (bank.bootLoan[o]) {
			bank.bootDefaults++;
			bank.bootLoan[o] = 0;
		}
	}
}

// Facility purses are owner budget allocations, not private cash: sweep receipts, allocate bounded
// per-facility budgets, borrow the shortfall from the owner's bank, service debt, pay out the hoard.
function mapeKernelAllocate(dt) {
	const costRate = mapeKernel.budgetCost, short = mapeKernel.budgetShort;
	const facTarget = mapeKernel.facTarget, mineTarget = mapeKernel.mineTarget;
	costRate.fill(0);
	short.fill(0);
	facTarget.fill(0);
	mineTarget.fill(0);
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE) continue;
		const o = mapeKernel.factoryOwner[f];
		if (o <= 0) continue;
		const i = facilityPurseOf(f);
		mapeKernel.ownerCash[o] += mapeGold.purse[i];
		mapeKernel.sweeps += mapeGold.purse[i];
		// Only active production proves revenue: pre-activation coin is the substrate's redistribution
		// of the seeded goods stock, not a repayment basis.
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.ACTIVE) {
			mapeKernel.receipts[o] += mapeGold.purse[i];
			mapeKernel.receiptsInflow[o] += mapeGold.purse[i];
		}
		mapeGold.purse[i] = 0;
		// Sites under construction have receipts only after delivery lag — they carry no budget and
		// take no working-capital loan, or the grace period defaults them before first sale (log 12-06).
		if (mape.factoryState[f] !== MAPE_FACTORY_STATE.ACTIVE) continue;
		const rate = mapeWorkPresent(i) * mapeGold.priceLabor[i] + mape.factoryCoal[f] * mapeGold.priceCoal[i];
		costRate[o] += rate;
		facTarget[f] = rate * KERNEL_BUDGET_SEC;
	}
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		const o = mapeKernel.mineOwner[m];
		if (o <= 0) continue;
		const i = minePurseOf(m);
		mapeKernel.ownerCash[o] += mapeGold.purse[i];
		mapeKernel.sweeps += mapeGold.purse[i];
		mapeKernel.receipts[o] += mapeGold.purse[i];
		mapeKernel.receiptsInflow[o] += mapeGold.purse[i];
		mapeGold.purse[i] = 0;
		const rate = mapeWorkPresent(i) * mapeGold.priceLabor[i];
		costRate[o] += rate;
		mineTarget[m] = rate * KERNEL_BUDGET_SEC;
	}
	mapeKernel.maxTownPop = 0;
	for (let k = 0; k < mape.settleCount; k++) {
		const pop = mape.pop[mape.settleCells[k]];
		if (pop > mapeKernel.maxTownPop) mapeKernel.maxTownPop = pop;
	}
	// Waterfall (plan M.1): claims settle from purses in the substrate; then bounded floats, then debt
	// service, then payout. This tick's installment is reserved from allocatable cash so a profitable
	// borrower stays current even when the float would otherwise swallow the margin.
	for (let o = 1; o < mapeKernel.count; o++) {
		mapeKernel.receiptsRate[o] += (mapeKernel.receiptsInflow[o] / dt - mapeKernel.receiptsRate[o]) * (dt / KERNEL_RECEIPT_TAU);
		mapeKernel.receiptsInflow[o] = 0;
		const bank = mapeKernelBankFor(o);
		const keepBack = bank.principal[o] > KERNEL_EPS
			? (bank.principal[o] * bank.rateOrig[o] + bank.original[o] / KERNEL_LOAN_TERM) * dt
			: 0;
		let avail = Math.max(0, mapeKernel.ownerCash[o] - keepBack);
		// Floats ride revenue, not cost: a site whose wage bill outruns its receipts pays what it
		// earns (settle share) and accrues the rest as claims — the kernel never advances the gap.
		// In the bootstrap stage there is no revenue to ride; the float funds the full cost horizon.
		const want = (mapeKernelBootCredit() ? costRate[o] : Math.min(costRate[o], mapeKernel.receiptsRate[o])) * KERNEL_BUDGET_SEC;
		if (want - avail > KERNEL_EPS && costRate[o] > KERNEL_EPS) {
			mapeKernelBankRequest(bank, o, (want - avail) / KERNEL_BUDGET_SEC, mapeKernel.now);
		}
		for (let f = 0; f < mape.factoryCount && avail > 0; f++) {
			if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE || mapeKernel.factoryOwner[f] !== o) continue;
			const part = Math.min(facTarget[f], avail);
			avail -= part;
			mapeKernel.ownerCash[o] -= part;
			mapeGold.purse[facilityPurseOf(f)] += part;
			mapeKernel.budgets += part;
		}
		for (let m = 0; m < mape.mineCount && avail > 0; m++) {
			if (!mapeMineActive(m) || mapeKernel.mineOwner[m] !== o) continue;
			const part = Math.min(mineTarget[m], avail);
			avail -= part;
			mapeKernel.ownerCash[o] -= part;
			mapeGold.purse[minePurseOf(m)] += part;
			mapeKernel.budgets += part;
		}
		mapeKernelBankService(bank, o, dt);
		if (costRate[o] > KERNEL_EPS) {
			// Reserve horizon caps hoarding: the excess recirculates as earned wages (plan M.1 waterfall).
			const hoard = mapeKernel.ownerCash[o] - costRate[o] * KERNEL_RESERVE_HORIZON;
			if (hoard > KERNEL_EPS) {
				const payout = hoard * (1 - Math.exp(-dt * GOLD_PAYOUT_RATE));
				mapeKernel.ownerCash[o] -= payout;
				mapeKernelPayoutWage(o, payout);
				mapeKernel.payouts += payout;
			}
		}
	}
}

function facilityPurseOf(f) {
	return mape.factoryY[f] * world.size + mape.factoryX[f];
}

function minePurseOf(m) {
	return mape.mineY[m] * world.size + mape.mineX[m];
}

// Surplus pays the crew that earned it: split across the owner's live facilities as wage coin.
function mapeKernelPayoutWage(o, amount) {
	let sites = 0;
	for (let f = 0; f < mape.factoryCount; f++) if (mape.factoryState[f] !== MAPE_FACTORY_STATE.GONE && mapeKernel.factoryOwner[f] === o) sites++;
	for (let m = 0; m < mape.mineCount; m++) if (mapeMineActive(m) && mapeKernel.mineOwner[m] === o) sites++;
	if (sites === 0) {
		mapeKernel.custodyGold += amount;
		return;
	}
	const each = amount / sites;
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] !== MAPE_FACTORY_STATE.GONE && mapeKernel.factoryOwner[f] === o) mapeGold.coin[GOLD_PAY_WAGE][facilityPurseOf(f)] += each;
	}
	for (let m = 0; m < mape.mineCount; m++) {
		if (mapeMineActive(m) && mapeKernel.mineOwner[m] === o) mapeGold.coin[GOLD_PAY_WAGE][minePurseOf(m)] += each;
	}
}

function mapeKernelRichTown(cell) {
	return mape.pop[cell] > mapeKernel.maxTownPop * 0.75;
}

function kernelTownAccepts(k, cell) {
	if (mapeGold.actors[cell] !== 3) return false;
	const bank = k === 1 ? mapeKernel.bankB : mapeKernel.bankA;
	// M.5 consent: Rich towns reject notes outright in selective mode; suspended issuers lose acceptance.
	if (mapeKernel.consent === KERNEL_CONSENT_SELECTIVE) {
		if (mapeKernelRichTown(cell)) return false;
		return !mapeKernelIsSuspended(bank);
	}
	if (mapeKernelRichTown(cell) && mapeKernelIsSuspended(bank)) return false;
	return true;
}

// Owners accept paper for their goods while the issuer stands (M.5: suspended issuers lose acceptance).
function mapeKernelOwnerAccepts(k) {
	return !mapeKernelIsSuspended(k === 1 ? mapeKernel.bankB : mapeKernel.bankA);
}

// Bills the gold settle could not cover pay in notes: towns spend workforce/treasury paper, firms
// spend the owner's borrowed notes on wages. Notes enter the same coin channels and ride the same asks.
function mapeKernelSettleNotes() {
	const n = world.n;
	for (let i = 0; i < n; i++) {
		const a = mapeGold.actors[i];
		if (a === 3) {
			for (let s = 0; s < 2; s++) {
				const owed = mapeGold.owed[s][i];
				if (owed <= KERNEL_EPS) continue;
				for (let k = 0; k < mapeKernel.issuers; k++) {
					if (!kernelTownAccepts(k, i) || !mapeKernelOwnerAccepts(k)) continue;
					const pay = Math.min(owed, mapeKernel.workerNotes[k][i] + mapeKernel.townNotes[k][i]);
					if (pay <= KERNEL_EPS) continue;
					const w = Math.min(pay, mapeKernel.workerNotes[k][i]);
					mapeKernel.workerNotes[k][i] -= w;
					mapeKernel.townNotes[k][i] -= pay - w;
					mapeKernel.noteCoin[k][s][i] += pay;
					mapeGold.owed[s][i] -= pay;
					mapeKernel.noteBills += pay;
					if (mapeGold.owed[s][i] <= KERNEL_EPS) break;
				}
			}
		} else if (a === 1 || a === 2) {
			const owed = mapeGold.owed[GOLD_PAY_WAGE][i];
			if (owed <= KERNEL_EPS) continue;
			const o = a === 2 ? mapeKernel.factoryOwner[mapeKernelFindFactory(i)] : mapeKernel.mineOwner[mapeKernelFindMine(i)];
			if (o <= 0) continue;
			for (let k = 0; k < mapeKernel.issuers; k++) {
				const pay = Math.min(owed, mapeKernel.ownerNotes[k][o]);
				if (pay <= KERNEL_EPS) continue;
				mapeKernel.ownerNotes[k][o] -= pay;
				mapeKernel.noteCoin[k][GOLD_PAY_WAGE][i] += pay;
				mapeGold.owed[GOLD_PAY_WAGE][i] -= pay;
				mapeKernel.noteWages += pay;
				if (mapeGold.owed[GOLD_PAY_WAGE][i] <= KERNEL_EPS) break;
			}
		}
	}
	for (let k = 0; k < mapeKernel.issuers; k++) {
		for (let s = 0; s < 3; s++) mapeGoldTransport(mapeKernel.kScratch[k][s], mapeKernel.noteCoin[k][s], mapeGold.ask[s]);
		mapeKernelReceiveNotes(k);
	}
}

function mapeKernelFindFactory(i) {
	for (let f = 0; f < mape.factoryCount; f++) {
		if (mape.factoryState[f] === MAPE_FACTORY_STATE.GONE) continue;
		if (facilityPurseOf(f) === i) return f;
	}
	return -1;
}

function mapeKernelFindMine(i) {
	for (let m = 0; m < mape.mineCount; m++) {
		if (!mapeMineActive(m)) continue;
		if (minePurseOf(m) === i) return m;
	}
	return -1;
}

// Notes convert where a real payee sits: sale notes at a facility become owner balances, wage notes at
// a town join the local wallets. Anything still in the channel stays in transit, never destroyed.
function mapeKernelReceiveNotes(k) {
	const n = world.n;
	const coins = mapeKernel.noteCoin[k];
	for (let i = 0; i < n; i++) {
		const a = mapeGold.actors[i];
		if ((coins[GOLD_PAY_COAL][i] > KERNEL_EPS || coins[GOLD_PAY_GOODS][i] > KERNEL_EPS) && (a === 1 || a === 2)) {
			const o = a === 2 ? mapeKernel.factoryOwner[mapeKernelFindFactory(i)] : mapeKernel.mineOwner[mapeKernelFindMine(i)];
			if (o > 0) {
				mapeKernel.ownerNotes[k][o] += coins[GOLD_PAY_COAL][i] + coins[GOLD_PAY_GOODS][i];
				coins[GOLD_PAY_COAL][i] = 0;
				coins[GOLD_PAY_GOODS][i] = 0;
			}
		}
		if (coins[GOLD_PAY_WAGE][i] > KERNEL_EPS && a === 3) {
			mapeKernel.workerNotes[k][i] += coins[GOLD_PAY_WAGE][i];
			coins[GOLD_PAY_WAGE][i] = 0;
		}
	}
}

// Convertibility window (M.5): the bank converts what its reserve actually covers; uncovered demand
// queues FIFO and suspends new credit until gold returns. The probe never manufactures demand beyond
// the reserve — the lab redeems on holder demand only, so a 0 g reserve bank is not suspended by the
// window itself (its notes were accepted as credit, not as gold claims).
function mapeKernelRedeemPass() {
	for (let k = 0; k < mapeKernel.issuers; k++) {
		const bank = k === 1 ? mapeKernel.bankB : mapeKernel.bankA;
		for (let o = 1; o < mapeKernel.count; o++) {
			mapeKernelRedeem(bank, k, 0, o, Math.min(mapeKernel.ownerNotes[k][o] * KERNEL_REDEEM_SHARE, bank.reserve));
		}
		const n = world.n;
		for (let i = 0; i < n; i++) {
			if (mapeGold.actors[i] !== 3) continue;
			mapeKernelRedeem(bank, k, 1, i, Math.min((mapeKernel.workerNotes[k][i] + mapeKernel.townNotes[k][i]) * KERNEL_REDEEM_SHARE, bank.reserve));
		}
	}
}

function mapeKernelRedeem(bank, k, isTown, ref, want) {
	if (want <= KERNEL_EPS) return;
	const held = isTown ? mapeKernel.workerNotes[k][ref] + mapeKernel.townNotes[k][ref] : mapeKernel.ownerNotes[k][ref];
	const fill = Math.min(want, held, bank.reserve);
	if (fill > KERNEL_EPS) {
		if (isTown) {
			const w = Math.min(fill, mapeKernel.workerNotes[k][ref]);
			mapeKernel.workerNotes[k][ref] -= w;
			mapeKernel.townNotes[k][ref] -= fill - w;
			mapeGold.workerPurse[ref] += fill;
		} else {
			mapeKernel.ownerNotes[k][ref] -= fill;
			mapeKernel.ownerCash[ref] += fill;
		}
		bank.reserve -= fill;
		bank.noteLiability -= fill;
		bank.noteRetired += fill;
		mapeKernel.redeemed += fill;
	}
	if (want - fill > KERNEL_EPS) mapeKernelQueue(bank, isTown, ref, want - fill);
}

function mapeKernelQueue(bank, isTown, ref, amount) {
	for (const entry of bank.queue) {
		if (entry[0] === isTown && entry[1] === ref) {
			entry[2] += amount;
			return;
		}
	}
	bank.queue.push([isTown, ref, amount]);
}

// Fills queued redemption demand from gold returning to the reserve (debt service or funding).
// A holder who spent the notes voids that slice — the claim is the notes themselves.
function mapeKernelDrainQueue(bank) {
	const k = bank.slot;
	while (bank.queue.length > 0 && bank.reserve > KERNEL_EPS) {
		const entry = bank.queue[0];
		const held = entry[0] ? mapeKernel.workerNotes[k][entry[1]] + mapeKernel.townNotes[k][entry[1]] : mapeKernel.ownerNotes[k][entry[1]];
		if (held <= KERNEL_EPS) {
			bank.queue.shift();
			continue;
		}
		mapeKernelRedeem(bank, k, entry[0], entry[1], Math.min(entry[2], held, bank.reserve));
		if (entry[2] <= KERNEL_EPS) bank.queue.shift();
		else break;
	}
}

// Dead towns must not strand spendable paper: sweep wallet notes to a named custody account.
function mapeKernelSweepNotes() {
	const n = world.n;
	for (let k = 0; k < mapeKernel.issuers; k++) {
		for (let i = 0; i < n; i++) {
			if (mapeGold.actors[i] === 3) continue;
			if (mapeKernel.townNotes[k][i] > 0 || mapeKernel.workerNotes[k][i] > 0) {
				mapeKernel.custodyNotes[k] += mapeKernel.townNotes[k][i] + mapeKernel.workerNotes[k][i];
				mapeKernel.townNotes[k][i] = 0;
				mapeKernel.workerNotes[k][i] = 0;
			}
		}
	}
}

function mapeKernelStep(dt) {
	if (dt <= 0) return;
	mapeKernel.now += dt;
	mapeKernel.stage = mapeKernelStageNow();
	mapeKernelSyncOwners();
	mapeKernelAllocate(dt);
	mapeGoldStep(dt);
	mapeKernelSettleNotes();
	mapeKernel.redeemAcc += dt;
	if (mapeKernel.redeemAcc >= KERNEL_REDEEM_SEC) {
		mapeKernel.redeemAcc = 0;
		mapeKernelRedeemPass();
	}
	mapeKernelSweepNotes();
	mapeKernelWriteInterface();
}

function mapeKernelWriteInterface() {
	const n = world.n;
	for (let i = 0; i < n; i++) {
		if (mapeGold.actors[i] !== 3) continue;
		let spendable = 0;
		for (let k = 0; k < mapeKernel.issuers; k++) {
			if (kernelTownAccepts(k, i)) spendable += mapeKernel.workerNotes[k][i] + mapeKernel.townNotes[k][i];
		}
		if (spendable > 0) {
			// Notes a town can actually spend count toward its demand backing (M.5 effective value).
			const full = mape.pop[i] * (GOLD_TOWN_GOODS_NEED * mapeGold.priceGoods[i] + GOLD_TOWN_COAL_NEED * mapeGold.priceCoal[i]) * GOLD_PURSE_SEC;
			mapeMoney.buy[i] = GOLD_BUY_FLOOR + (1 - GOLD_BUY_FLOOR) * mapeGoldFill(mapeGold.purse[i] + mapeGold.workerPurse[i] + spendable, full);
		}
		for (let k = 0; k < mapeKernel.issuers; k++) mapeMoney.view[i] += mapeKernel.workerNotes[k][i] + mapeKernel.townNotes[k][i];
	}
	mapeMoney.external = mapeKernelBanked();
}

function mapeKernelBanked() {
	let sum = mapeKernel.bankA.reserve + mapeKernel.custodyGold;
	if (mapeKernel.issuers > 1) sum += mapeKernel.bankB.reserve;
	for (let o = 1; o < mapeKernel.count; o++) sum += mapeKernel.ownerCash[o];
	return sum;
}

function mapeKernelTotal() {
	return mapeGoldTotal() + mapeKernelBanked();
}

// Note conservation per issuer: issued − retired equals every outstanding balance, counted once.
function mapeKernelNoteDrift(k) {
	const bank = k === 1 ? mapeKernel.bankB : mapeKernel.bankA;
	let held = bank.noteIssued - bank.noteRetired;
	for (let o = 1; o < mapeKernel.count; o++) held -= mapeKernel.ownerNotes[k][o];
	const n = world.n;
	for (let i = 0; i < n; i++) {
		held -= mapeKernel.townNotes[k][i] + mapeKernel.workerNotes[k][i];
		for (let s = 0; s < 3; s++) held -= mapeKernel.noteCoin[k][s][i];
	}
	held -= mapeKernel.custodyNotes[k];
	return held;
}

function mapeKernelLedger() {
	const lines = [`stage ${mapeKernel.stage} · gold ${mapeKernelTotal().toFixed(3)} (banked ${mapeKernelBanked().toFixed(3)}, custody ${mapeKernel.custodyGold.toFixed(3)})`];
	for (let k = 0; k < mapeKernel.issuers; k++) {
		const bank = k === 1 ? mapeKernel.bankB : mapeKernel.bankA;
		const term = mapeKernelTerms(bank);
		lines.push(`bank${k + 1}[${bank.strategy} r${term.rate} c${term.cover}] reserve ${bank.reserve.toFixed(2)} loans ${bank.loans} (boot ${bank.bootLoans}) cleared ${bank.cleared} (boot ${bank.bootCleared}) defaults ${bank.defaults} (boot ${bank.bootDefaults}) notes ${bank.noteIssued.toFixed(2)}/${bank.noteRetired.toFixed(2)} drift ${mapeKernelNoteDrift(k).toExponential(1)}${mapeKernelIsSuspended(bank) ? ' SUSPENDED' : ''}`);
	}
	let cash = 0;
	for (let o = 1; o < mapeKernel.count; o++) cash += mapeKernel.ownerCash[o];
	lines.push(`owners ${mapeKernel.count - 1} cash ${cash.toFixed(2)} payouts ${mapeKernel.payouts.toFixed(2)} noteBills ${mapeKernel.noteBills.toFixed(2)} noteWages ${mapeKernel.noteWages.toFixed(2)} redeemed ${mapeKernel.redeemed.toFixed(2)}`);
	return lines.join('\n');
}

if (typeof module !== 'undefined') {
	module.exports = { mapeKernel, mapeKernelPrepare, mapeKernelReset, mapeKernelFinishSetup, mapeKernelStep, mapeKernelSetStrategies, mapeKernelSetIssuers, mapeKernelTerms, mapeKernelTotal, mapeKernelNoteDrift, mapeKernelLedger, mapeKernelIsSuspended, KERNEL_STRATEGIES, KERNEL_STRATEGY_IDS, KERNEL_SHARES, KERNEL_DEBT_LIMIT };
}
