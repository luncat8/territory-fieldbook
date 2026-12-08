// owns: strategy banks & note channels — lender presets, per-loan terms, debt service, par redemption and note settlement
// edit for: bank strategies, bootstrap stage terms, loan recourse, live issuer chartering, SoA queue and note routing
'use strict';

const KERNEL_OWNER_CAP = 256, KERNEL_ISSUERS = 2, KERNEL_QUEUE_CAP = 512;
const KERNEL_EPS = 1e-9, KERNEL_DEBT_LIMIT = 120;
const KERNEL_LOAN_TERM = 240, KERNEL_LOAN_GRACE = 90, KERNEL_LOAN_MIN = 1.6;
const KERNEL_LOAN_SLACK = 4, KERNEL_LOAN_RETRY = 5;
const KERNEL_REDEEM_SEC = 8, KERNEL_REDEEM_SHARE = 0.2, KERNEL_BOOT_NOTE_SHARE = 0.5;
const KERNEL_CONSENT_ALL = 0, KERNEL_CONSENT_SELECTIVE = 1;

const KERNEL_STRATEGIES = {
	bold: { id: 'bold', name: 'Bold', rate: 0.0015, cover: 36 },
	steady: { id: 'steady', name: 'Steady', rate: 0.002, cover: 24 },
	cautious: { id: 'cautious', name: 'Cautious', rate: 0.003, cover: 12 }
};
const KERNEL_BOOT_TERMS = KERNEL_STRATEGIES.bold;
const KERNEL_STRATEGY_IDS = ['bold', 'steady', 'cautious'];
const KERNEL_DEFAULT_STRATEGIES = ['steady', 'cautious'];
const KERNEL_PAIR_STRATEGIES = ['bold', 'cautious'];

function mapeKernelEps() {
	return Math.min(KERNEL_EPS, Math.max(1e-30, mapeKernelUnitScale() * KERNEL_EPS));
}

function mapeKernelMakeBank(slot) {
	return {
		slot, strategy: slot === 0 ? 'steady' : 'cautious',
		reserve: 0, capital: 0, lent: 0, repaid: 0, interest: 0, writtenOff: 0,
		loans: 0, cleared: 0, defaults: 0, refusals: 0,
		bootLoans: 0, bootCleared: 0, bootDefaults: 0,
		noteIssued: 0, noteRetired: 0, noteLiability: 0,
		principal: new Float64Array(KERNEL_OWNER_CAP),
		original: new Float64Array(KERNEL_OWNER_CAP),
		interestDue: new Float64Array(KERNEL_OWNER_CAP),
		principalDue: new Float64Array(KERNEL_OWNER_CAP),
		rateOrig: new Float64Array(KERNEL_OWNER_CAP),
		coverOrig: new Float64Array(KERNEL_OWNER_CAP),
		termOrig: new Float64Array(KERNEL_OWNER_CAP),
		graceOrig: new Float64Array(KERNEL_OWNER_CAP),
		overdue: new Float64Array(KERNEL_OWNER_CAP),
		retryAt: new Float64Array(KERNEL_OWNER_CAP),
		defaulted: new Uint8Array(KERNEL_OWNER_CAP),
		noteLoan: new Uint8Array(KERNEL_OWNER_CAP),
		bootLoan: new Uint8Array(KERNEL_OWNER_CAP),
		qKind: new Uint8Array(KERNEL_QUEUE_CAP),
		qRef: new Int32Array(KERNEL_QUEUE_CAP),
		qAmt: new Float64Array(KERNEL_QUEUE_CAP),
		qCount: 0
	};
}

function mapeKernelResetBank(bank) {
	bank.reserve = bank.capital = bank.lent = bank.repaid = bank.interest = bank.writtenOff = 0;
	bank.loans = bank.cleared = bank.defaults = bank.refusals = 0;
	bank.bootLoans = bank.bootCleared = bank.bootDefaults = 0;
	bank.noteIssued = bank.noteRetired = bank.noteLiability = 0;
	for (const key of ['principal', 'original', 'interestDue', 'principalDue', 'rateOrig', 'coverOrig', 'termOrig', 'graceOrig', 'overdue', 'retryAt', 'defaulted', 'noteLoan', 'bootLoan']) {
		bank[key].fill(0);
	}
	bank.qCount = 0;
}

function mapeKernelBankFor(o) {
	return mapeKernel.ownerBank[o] === 1 ? mapeKernel.bankB : mapeKernel.bankA;
}

function mapeKernelBankAt(slot) {
	return slot === 1 ? mapeKernel.bankB : mapeKernel.bankA;
}

function mapeKernelTerms(bank) {
	if (mapeKernel.stage === 'bootstrap') return KERNEL_BOOT_TERMS;
	return KERNEL_STRATEGIES[bank.strategy] || KERNEL_STRATEGIES.steady;
}

function mapeKernelHeadroom(o) {
	const open = mapeKernel.bankA.principal[o] + mapeKernel.bankB.principal[o];
	return Math.max(0, mapeKernel.ownerDebt[o] * mapeKernelUnitScale() - open);
}

function mapeKernelIsSuspended(bank) {
	return bank.qCount > 0;
}

function mapeKernelBankSettled(bank) {
	const eps = mapeKernelEps();
	if (bank.noteLiability > eps || bank.qCount > 0) return false;
	for (let o = 1; o < mapeKernel.count; o++) if (bank.principal[o] > eps) return false;
	return true;
}

function mapeKernelNotesSettled() {
	const eps = mapeKernelEps(), a = mapeKernel.bankA, b = mapeKernel.bankB;
	if (a.noteLiability > eps || b.noteLiability > eps || a.qCount > 0 || b.qCount > 0) return false;
	for (let o = 1; o < mapeKernel.count; o++) {
		if ((a.noteLoan[o] && a.principal[o] > eps) || (b.noteLoan[o] && b.principal[o] > eps)) return false;
	}
	return true;
}

function mapeKernelActiveNotes() {
	return mapeKernel.bankA.noteLiability + mapeKernel.bankB.noteLiability;
}

function mapeKernelSlotCount() {
	return mapeKernel.issuers > 1 || !mapeKernelBankSettled(mapeKernel.bankB) ? 2 : 1;
}

function mapeKernelRichTown(cell) {
	return mape.pop[cell] > mapeKernel.maxTownPop * 0.75;
}

function mapeKernelTownAccepts(cell, k) {
	if (mapeGold.actors[cell] !== 3 || k >= mapeKernelSlotCount()) return false;
	const bank = mapeKernelBankAt(k);
	if (mapeKernel.consent === KERNEL_CONSENT_SELECTIVE) {
		return !mapeKernelRichTown(cell) && !mapeKernelIsSuspended(bank);
	}
	return !(mapeKernelRichTown(cell) && mapeKernelIsSuspended(bank));
}

function mapeKernelOwnerAccepts(k) {
	return k < mapeKernelSlotCount() && !mapeKernelIsSuspended(mapeKernelBankAt(k));
}

function mapeKernelCreditDiscovery(cell) {
	if (!mapeKernel.creditOn || mapeKernel.creditStop) return false;
	const slots = mapeKernelSlotCount();
	for (let k = 0; k < slots; k++) if (mapeKernelTownAccepts(cell, k)) return true;
	return false;
}

function mapeKernelTownWalletNotes(cell) {
	let sum = 0;
	const slots = mapeKernelSlotCount();
	for (let k = 0; k < slots; k++) if (mapeKernelTownAccepts(cell, k)) sum += mapeKernel.workerNotes[k][cell];
	return sum;
}

function mapeKernelTownPurseNotes(cell) {
	let sum = 0;
	const slots = mapeKernelSlotCount();
	for (let k = 0; k < slots; k++) if (mapeKernelTownAccepts(cell, k)) sum += mapeKernel.townNotes[k][cell];
	return sum;
}

function mapeKernelOwnerNotesAt(o) {
	let sum = 0;
	const slots = mapeKernelSlotCount();
	for (let k = 0; k < slots; k++) if (mapeKernelOwnerAccepts(k)) sum += mapeKernel.ownerNotes[k][o];
	return sum;
}

function mapeKernelCollectNoteTax(cell, share) {
	if (share <= 0) return;
	const slots = mapeKernelSlotCount();
	for (let k = 0; k < slots; k++) {
		const tax = mapeKernel.workerNotes[k][cell] * share;
		mapeKernel.workerNotes[k][cell] -= tax;
		mapeKernel.townNotes[k][cell] += tax;
	}
}

function mapeKernelSetStrategies(ids) {
	const pick = id => ids && KERNEL_STRATEGY_IDS.includes(id) ? id : 'steady';
	mapeKernel.strategies[0] = pick(ids && ids[0]);
	mapeKernel.strategies[1] = pick(ids && ids[1]);
	mapeKernel.bankA.strategy = mapeKernel.strategies[0];
	mapeKernel.bankB.strategy = mapeKernel.strategies[1];
}

function mapeKernelFoldBankB() {
	if (mapeKernel.issuers > 1 || !mapeKernelBankSettled(mapeKernel.bankB)) return;
	const a = mapeKernel.bankA, b = mapeKernel.bankB;
	if (b.reserve > 0 || b.capital > 0) {
		a.reserve += b.reserve;
		a.capital += b.capital;
		b.reserve = b.capital = 0;
	}
	for (let o = 1; o < mapeKernel.count; o++) mapeKernel.ownerBank[o] = 0;
}

// Live 1<->2 issuer switching transfers uncommitted bank equity without minting gold and leaves
// open loan contracts on their originating bank until settled.
function mapeKernelSetIssuers(count) {
	const eps = mapeKernelEps(), next = count >= 2 ? 2 : 1;
	mapeKernel.issuers = next;
	mapeKernelSetStrategies(next > 1 ? KERNEL_PAIR_STRATEGIES : KERNEL_DEFAULT_STRATEGIES);
	if (mapeKernel.count <= 1) return;
	const a = mapeKernel.bankA, b = mapeKernel.bankB;
	if (next === 2) {
		if (b.reserve <= eps && a.reserve > eps) {
			const share = a.reserve * 0.5;
			a.reserve -= share;
			a.capital = Math.max(0, a.capital - share);
			b.reserve += share;
			b.capital += share;
		}
		let turn = 0;
		for (let o = 1; o < mapeKernel.count; o++) {
			if (a.principal[o] > eps || b.principal[o] > eps || a.defaulted[o] || b.defaulted[o]) continue;
			mapeKernel.ownerBank[o] = turn++ % 2;
		}
		return;
	}
	for (let o = 1; o < mapeKernel.count; o++) {
		if (b.principal[o] <= eps) mapeKernel.ownerBank[o] = 0;
	}
	mapeKernelFoldBankB();
}

// Originate a working-capital loan with contract terms (denomination, rate, cover, term, grace)
// pinned on the loan slot so later strategy or stage changes never rewrite open debt.
function mapeKernelBankRequest(bank, o, costRate, now) {
	const eps = mapeKernelEps();
	if (bank.slot >= mapeKernel.issuers || now < bank.retryAt[o]) return 0;
	if (mapeKernel.bankA.defaulted[o] || mapeKernel.bankB.defaulted[o]) return 0;
	if (mapeKernel.bankA.principal[o] > eps || mapeKernel.bankB.principal[o] > eps) return 0;
	if (mapeKernelIsSuspended(bank)) {
		bank.refusals++;
		bank.retryAt[o] = now + KERNEL_LOAN_RETRY;
		return 0;
	}
	const useNotes = mapeKernel.creditOn && !mapeKernel.creditStop;
	const bootCredit = mapeKernel.stage === 'bootstrap' && useNotes;
	const cap = bootCredit ? mapeKernelHeadroom(o) : Math.min(mapeKernelHeadroom(o), mapeKernel.receiptsRate[o] * KERNEL_BUDGET_SEC);
	const terms = mapeKernelTerms(bank);
	const amount = Math.min(costRate * terms.cover, cap);
	if (amount <= eps || amount < KERNEL_LOAN_MIN * mapeKernelUnitScale()) return 0;
	if (useNotes) {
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
		bank.noteLoan[o] = 0;
	}
	bank.principal[o] = bank.original[o] = amount;
	bank.interestDue[o] = bank.principalDue[o] = bank.overdue[o] = 0;
	bank.rateOrig[o] = terms.rate;
	bank.coverOrig[o] = terms.cover;
	bank.termOrig[o] = KERNEL_LOAN_TERM;
	bank.graceOrig[o] = KERNEL_LOAN_GRACE;
	bank.bootLoan[o] = mapeKernel.stage === 'bootstrap' ? 1 : 0;
	bank.loans++;
	if (bank.bootLoan[o]) bank.bootLoans++;
	return amount;
}

function mapeKernelBankService(bank, o, dt) {
	const eps = mapeKernelEps();
	if (bank.principal[o] <= eps) return;
	const notes = mapeKernel.ownerNotes[bank.slot];
	const rate = bank.rateOrig[o], term = bank.termOrig[o] || KERNEL_LOAN_TERM, grace = bank.graceOrig[o] || KERNEL_LOAN_GRACE;
	bank.interestDue[o] += bank.principal[o] * rate * dt;
	bank.principalDue[o] = Math.min(bank.principal[o], bank.principalDue[o] + (bank.original[o] / term) * dt);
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
	bank.noteLiability = Math.max(0, bank.noteLiability - notePaid);
	bank.noteRetired += notePaid;
	bank.reserve += goldPaid;
	bank.interestDue[o] = Math.max(0, bank.interestDue[o] - effInt);
	bank.principalDue[o] = Math.max(0, bank.principalDue[o] - effPrin);
	bank.principal[o] = Math.max(0, bank.principal[o] - effPrin);
	bank.interest += effInt;
	if (!bank.noteLoan[o]) bank.repaid += effPrin;
	if (goldPaid > 0) mapeKernelDrainQueue(bank);
	if (bank.principal[o] <= eps) {
		if (!bank.noteLoan[o]) bank.repaid += bank.principal[o];
		bank.principal[o] = bank.original[o] = bank.interestDue[o] = bank.principalDue[o] = bank.overdue[o] = 0;
		bank.noteLoan[o] = 0;
		bank.cleared++;
		if (bank.bootLoan[o]) { bank.bootCleared++; bank.bootLoan[o] = 0; }
		return;
	}
	const slack = (bank.original[o] / term + bank.principal[o] * rate) * KERNEL_LOAN_SLACK;
	bank.overdue[o] = bank.interestDue[o] + bank.principalDue[o] > slack ? bank.overdue[o] + dt : 0;
	if (bank.overdue[o] >= grace) {
		bank.writtenOff += bank.principal[o];
		bank.principal[o] = bank.original[o] = bank.interestDue[o] = bank.principalDue[o] = bank.overdue[o] = 0;
		bank.noteLoan[o] = 0;
		bank.defaulted[o] = 1;
		bank.defaults++;
		if (bank.bootLoan[o]) { bank.bootDefaults++; bank.bootLoan[o] = 0; }
	}
}

function mapeKernelPayRedeem(bank, isTown, ref, fill) {
	const k = bank.slot;
	if (fill <= 0) return;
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
	bank.noteLiability = Math.max(0, bank.noteLiability - fill);
	bank.noteRetired += fill;
	mapeKernel.redeemed += fill;
}

function mapeKernelQueue(bank, isTown, ref, amount) {
	for (let q = 0; q < bank.qCount; q++) {
		if (bank.qKind[q] === isTown && bank.qRef[q] === ref) {
			bank.qAmt[q] += amount;
			return;
		}
	}
	if (bank.qCount >= KERNEL_QUEUE_CAP) return;
	const idx = bank.qCount++;
	bank.qKind[idx] = isTown;
	bank.qRef[idx] = ref;
	bank.qAmt[idx] = amount;
}

// FIFO par redemption over preallocated SoA slots: partial fills decrement qAmt in place so the
// claim clears once remaining gold arrives instead of holding the bank suspended forever.
function mapeKernelDrainQueue(bank) {
	const eps = mapeKernelEps(), k = bank.slot;
	let head = 0;
	while (head < bank.qCount && bank.reserve > eps) {
		const isTown = bank.qKind[head], ref = bank.qRef[head];
		const held = isTown ? mapeKernel.workerNotes[k][ref] + mapeKernel.townNotes[k][ref] : mapeKernel.ownerNotes[k][ref];
		const want = Math.min(bank.qAmt[head], held);
		if (want <= eps) { head++; continue; }
		const fill = Math.min(want, bank.reserve);
		mapeKernelPayRedeem(bank, isTown, ref, fill);
		bank.qAmt[head] -= fill;
		if (bank.qAmt[head] <= eps || fill >= want - eps) head++;
		else break;
	}
	if (head > 0) {
		const rem = bank.qCount - head;
		if (rem > 0) {
			bank.qKind.copyWithin(0, head, bank.qCount);
			bank.qRef.copyWithin(0, head, bank.qCount);
			bank.qAmt.copyWithin(0, head, bank.qCount);
		}
		bank.qCount = rem;
	}
}

function mapeKernelRedeem(bank, isTown, ref, want) {
	const eps = mapeKernelEps(), k = bank.slot;
	if (want <= eps) return 0;
	const held = isTown ? mapeKernel.workerNotes[k][ref] + mapeKernel.townNotes[k][ref] : mapeKernel.ownerNotes[k][ref];
	const req = Math.min(want, held);
	if (req <= eps) return 0;
	mapeKernelDrainQueue(bank);
	if (bank.qCount > 0) {
		mapeKernelQueue(bank, isTown, ref, req);
		return 0;
	}
	const fill = Math.min(req, bank.reserve);
	if (fill > eps) mapeKernelPayRedeem(bank, isTown, ref, fill);
	if (req - fill > eps) mapeKernelQueue(bank, isTown, ref, req - fill);
	return fill;
}

function mapeKernelRedeemPass() {
	const eps = mapeKernelEps(), slots = mapeKernelSlotCount();
	const actors = mapeGold.actors, list = mapeGold.actorCells, count = mapeGold.actorCount;
	for (let k = 0; k < slots; k++) {
		const bank = mapeKernelBankAt(k);
		mapeKernelDrainQueue(bank);
		if (bank.reserve <= eps) continue;
		for (let o = 1; o < mapeKernel.count && bank.reserve > eps; o++) {
			const want = Math.min(mapeKernel.ownerNotes[k][o] * KERNEL_REDEEM_SHARE, bank.reserve);
			if (want > eps) mapeKernelRedeem(bank, 0, o, want);
		}
		for (let idx = 0; idx < count && bank.reserve > eps; idx++) {
			const i = list[idx];
			if (actors[i] !== 3) continue;
			const held = mapeKernel.workerNotes[k][i] + mapeKernel.townNotes[k][i];
			const want = Math.min(held * KERNEL_REDEEM_SHARE, bank.reserve);
			if (want > eps) mapeKernelRedeem(bank, 1, i, want);
		}
	}
}

function mapeKernelCreditResidentNotes(k, cell, notes) {
	mapeKernel.workerNotes[k][cell] += notes;
}

function mapeKernelRemitNoteWage(k, cell, notes) {
	mapeKernel.noteCoin[k][GOLD_PAY_WAGE][cell] += notes;
	mapeKernel.noteTransit[k * GOLD_STREAMS + GOLD_PAY_WAGE] += notes;
}

// Note wages join the crew's carried wallets before transport, mirroring mapeGoldPayCrew. The transit
// tally is left high on purpose: it is recounted after transport, and an undercount would idle channels.
function mapeKernelPayNoteCrews(k) {
	if (!mapeWalletOn()) return;
	const actors = mapeGold.actors, list = mapeGold.actorCells, count = mapeGold.actorCount;
	const wages = mapeKernel.noteCoin[k][GOLD_PAY_WAGE];
	for (let idx = 0; idx < count; idx++) {
		const i = list[idx], a = actors[i];
		if ((a === 1 || a === 2) && mapeWalletDeliver(i, 1 + k, wages[i])) wages[i] = 0;
	}
}

function mapeKernelReceiveNotes(k) {
	const eps = mapeKernelEps(), actors = mapeGold.actors, list = mapeGold.actorCells, count = mapeGold.actorCount;
	const coins = mapeKernel.noteCoin[k];
	for (let idx = 0; idx < count; idx++) {
		const i = list[idx], a = actors[i];
		// Timber notes ride the same owner receipt as coal and goods: a sawmill is paid for its logs.
		if ((coins[GOLD_PAY_COAL][i] > eps || coins[GOLD_PAY_GOODS][i] > eps || coins[GOLD_PAY_WOOD][i] > eps) && (a === 1 || a === 2)) {
			const o = mapeKernelSiteOwner(i, a);
			if (o > 0) {
				const sale = coins[GOLD_PAY_COAL][i] + coins[GOLD_PAY_GOODS][i] + coins[GOLD_PAY_WOOD][i];
				mapeKernel.ownerNotes[k][o] += sale;
				if (a === 1 || mape.factoryState[mapeFactoryAt(i % world.size, (i / world.size) | 0)] === MAPE_FACTORY_STATE.ACTIVE) {
					mapeKernel.receipts[o] += sale;
					mapeKernel.receiptsInflow[o] += sale;
				}
				coins[GOLD_PAY_COAL][i] = coins[GOLD_PAY_GOODS][i] = coins[GOLD_PAY_WOOD][i] = 0;
			}
		}
		if (coins[GOLD_PAY_WAGE][i] > eps && a === 3) {
			mapeKernel.workerNotes[k][i] += coins[GOLD_PAY_WAGE][i];
			coins[GOLD_PAY_WAGE][i] = 0;
		}
	}
}

// Settle unpaid firm wages/coal bills and consenting town goods/coal bills with circulating notes,
// then transport each issuer's active note channels along the seller ask fields.
function mapeKernelSettleNotes(rateScale = 1) {
	const eps = mapeKernelEps(), slots = mapeKernelSlotCount();
	const actors = mapeGold.actors, list = mapeGold.actorCells, count = mapeGold.actorCount;
	for (let idx = 0; idx < count; idx++) {
		const i = list[idx], a = actors[i];
		if (a === 3) {
			for (let s = 0; s < 2; s++) {
				if (mapeGold.owed[s][i] <= eps) continue;
				for (let k = 0; k < slots; k++) {
					if (!mapeKernelTownAccepts(i, k) || !mapeKernelOwnerAccepts(k)) continue;
					const pay = Math.min(mapeGold.owed[s][i], mapeKernel.workerNotes[k][i] + mapeKernel.townNotes[k][i]);
					if (pay <= eps) continue;
					const w = Math.min(pay, mapeKernel.workerNotes[k][i]);
					mapeKernel.workerNotes[k][i] -= w;
					mapeKernel.townNotes[k][i] -= pay - w;
					mapeKernel.noteCoin[k][s][i] += pay;
					mapeKernel.noteTransit[k * GOLD_STREAMS + s] += pay;
					mapeGold.owed[s][i] -= pay;
					mapeKernel.noteBills += pay;
					if (mapeGold.owed[s][i] <= eps) break;
				}
			}
		} else if (a === 1 || a === 2) {
			const o = mapeKernelSiteOwner(i, a);
			if (o <= 0) continue;
			// A factory owes coal and wages; a mine owes wages and the timber it bought.
			for (let s = a === 2 ? GOLD_PAY_COAL : GOLD_PAY_WAGE; s < GOLD_STREAMS; s++) {
				if (a === 1 && s === GOLD_PAY_COAL) continue;
				if (mapeGold.owed[s][i] <= eps) continue;
				for (let k = 0; k < slots; k++) {
					if (s === GOLD_PAY_COAL && !mapeKernelOwnerAccepts(k)) continue;
					const pay = Math.min(mapeGold.owed[s][i], mapeKernel.ownerNotes[k][o]);
					if (pay <= eps) continue;
					mapeKernel.ownerNotes[k][o] -= pay;
					mapeKernel.noteCoin[k][s][i] += pay;
					mapeKernel.noteTransit[k * GOLD_STREAMS + s] += pay;
					mapeGold.owed[s][i] -= pay;
					if (s === GOLD_PAY_WAGE) mapeKernel.noteWages += pay;
					else mapeKernel.noteBills += pay;
					if (mapeGold.owed[s][i] <= eps) break;
				}
			}
		}
	}
	for (let k = 0; k < slots; k++) {
		mapeKernelPayNoteCrews(k);
		if (rateScale > 0) {
			for (let s = 0; s < GOLD_STREAMS; s++) {
				if (mapeKernel.noteTransit[k * GOLD_STREAMS + s] > eps && mapeGold.askMax[s] > 0) {
					mapeGoldTransport(mapeKernel.kScratch[k][s], mapeKernel.noteCoin[k][s], mapeGold.ask[s], rateScale);
				}
			}
		}
		mapeKernelReceiveNotes(k);
		for (let s = 0; s < GOLD_STREAMS; s++) {
			if (mapeKernel.noteTransit[k * GOLD_STREAMS + s] <= eps) continue;
			const col = mapeKernel.noteCoin[k][s], land = mapeGold.landCells, lc = mapeGold.landCount;
			let sum = 0;
			for (let idx = 0; idx < lc; idx++) sum += col[land[idx]];
			mapeKernel.noteTransit[k * GOLD_STREAMS + s] = sum;
		}
	}
}

function mapeKernelNoteDrift(k = 0) {
	const bank = mapeKernelBankAt(k), n = world.n;
	let held = bank.noteIssued - bank.noteRetired - mapeKernel.custodyNotes[k] - mapeSalesHeldNotes(k);
	for (let o = 1; o < mapeKernel.count; o++) held -= mapeKernel.ownerNotes[k][o];
	for (let i = 0; i < n; i++) {
		held -= mapeKernel.townNotes[k][i] + mapeKernel.workerNotes[k][i];
		for (let s = 0; s < GOLD_STREAMS; s++) held -= mapeKernel.noteCoin[k][s][i];
	}
	return held - mapeWalletTotal(1 + k);
}

if (typeof module !== 'undefined') {
	module.exports = {
		KERNEL_OWNER_CAP, KERNEL_ISSUERS, KERNEL_QUEUE_CAP, KERNEL_EPS, KERNEL_DEBT_LIMIT,
		KERNEL_LOAN_TERM, KERNEL_LOAN_GRACE, KERNEL_LOAN_MIN, KERNEL_LOAN_SLACK, KERNEL_BOOT_TERMS,
		KERNEL_CONSENT_ALL, KERNEL_CONSENT_SELECTIVE,
		KERNEL_STRATEGIES, KERNEL_STRATEGY_IDS, KERNEL_DEFAULT_STRATEGIES, KERNEL_PAIR_STRATEGIES,
		mapeKernelEps, mapeKernelMakeBank, mapeKernelResetBank, mapeKernelBankFor, mapeKernelBankAt,
		mapeKernelTerms, mapeKernelHeadroom, mapeKernelIsSuspended, mapeKernelBankSettled,
		mapeKernelNotesSettled, mapeKernelActiveNotes, mapeKernelSlotCount,
		mapeKernelTownAccepts, mapeKernelCreditDiscovery, mapeKernelTownWalletNotes,
		mapeKernelTownPurseNotes, mapeKernelOwnerNotesAt, mapeKernelCollectNoteTax,
		mapeKernelSetStrategies, mapeKernelFoldBankB, mapeKernelSetIssuers,
		mapeKernelBankRequest, mapeKernelBankService, mapeKernelRedeem, mapeKernelDrainQueue,
		mapeKernelRedeemPass, mapeKernelSettleNotes, mapeKernelNoteDrift,
		mapeKernelCreditResidentNotes, mapeKernelRemitNoteWage
	};
}
