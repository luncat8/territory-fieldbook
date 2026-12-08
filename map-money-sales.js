// owns: parcel sale settlement — priced item bids, gold-then-notes debit, shortfall billing, admission payment split and the transport account
// edit for: which items carry a price stream, payment order, transport drip time constant
'use strict';

const SALES_DRIP_SEC = 10;

// The transport account is kernel-level custody: it rides mapeKernelBanked and the note drift.
const mapeSales = {
	transportGold: 0, transportNotes: null, notePaid: null,
	sales: 0, haul: 0, revenue: 0, dripped: 0, billed: 0
};

function mapeSalesPrepare() {
	if (mapeSales.transportNotes) return;
	mapeSales.transportNotes = new Float64Array(KERNEL_ISSUERS);
	mapeSales.notePaid = new Float64Array(KERNEL_ISSUERS);
}

function mapeSalesReset() {
	mapeSalesPrepare();
	mapeSales.transportGold = mapeSales.sales = mapeSales.haul = mapeSales.revenue = mapeSales.dripped = mapeSales.billed = 0;
	mapeSales.transportNotes.fill(0);
}

// Parity with the substrate bills: coal is bought by towns and factories, goods by towns, and
// logs by a gold mine as its timber input — the one purchased wood stream (B2 G2).
function mapeSalesBid(r, i) {
	const a = mapeGold.actors[i];
	if (r === MAPE_RES.COAL && (a === 3 || a === 2)) return mapeGold.priceCoal[i];
	if (r === MAPE_RES.GOODS && a === 3) return mapeGold.priceGoods[i];
	if (r === MAPE_RES.LOGS && a === 1) return mapeGoldWoodAsk(i);
	return 0;
}

// Which bill a purchase opens: a mine buying logs owes its owner a timber payment, not coal.
function mapeSalesStream(r, buyer) {
	if (r === MAPE_RES.LOGS && mapeGold.actors[buyer] === 1) return GOLD_PAY_WOOD;
	return r === MAPE_RES.COAL ? GOLD_PAY_COAL : GOLD_PAY_GOODS;
}

// Towns spend municipal gold, then resident and municipal notes (the bill-settlement order);
// factories spend their float, then their owner's notes. Per-slot note amounts land in notePaid.
function mapeSalesDebit(i, want) {
	const a = mapeGold.actors[i];
	const gold = Math.min(want, Math.max(0, mapeGold.purse[i] - mapeGoldOwed(i)));
	mapeGold.purse[i] -= gold;
	mape.money[i] -= gold;
	let paid = gold;
	mapeSales.notePaid.fill(0);
	if (!goldHasNotes()) return paid;
	const o = a === 2 ? mapeKernelSiteOwner(i, a) : 0;
	const slots = mapeKernelSlotCount();
	for (let k = 0; k < slots && want - paid > 0; k++) {
		const left = want - paid;
		let take = 0;
		if (a === 3 && mapeKernelTownAccepts(i, k) && mapeKernelOwnerAccepts(k)) {
			const w = Math.min(left, mapeKernel.workerNotes[k][i]);
			const t = Math.min(left - w, mapeKernel.townNotes[k][i]);
			mapeKernel.workerNotes[k][i] -= w;
			mapeKernel.townNotes[k][i] -= t;
			take = w + t;
		} else if (a === 2 && o > 0 && mapeKernelOwnerAccepts(k)) {
			take = Math.min(left, mapeKernel.ownerNotes[k][o]);
			mapeKernel.ownerNotes[k][o] -= take;
		}
		mapeSales.notePaid[k] = take;
		paid += take;
	}
	return paid;
}

function mapeSalesCreditGold(payee, town, gold) {
	if (gold <= 0) return;
	if (payee > 0) {
		mapeKernel.ownerCash[payee] += gold;
		mapeKernel.receipts[payee] += gold;
		mapeKernel.receiptsInflow[payee] += gold;
	} else if (town >= 0) {
		mapeGold.purse[town] += gold;
		mape.money[town] += gold;
	} else {
		mapeKernel.custodyGold += gold;
	}
}

function mapeSalesCreditNotes(k, payee, town, notes) {
	if (notes <= 0) return;
	if (payee > 0) mapeKernel.ownerNotes[k][payee] += notes;
	else if (town >= 0) mapeKernel.townNotes[k][town] += notes;
	else mapeKernel.custodyNotes[k] += notes;
}

function mapeSalesNoteTotal() {
	let sum = 0;
	for (let k = 0; k < mapeSales.notePaid.length; k++) sum += mapeSales.notePaid[k];
	return sum;
}

// Buyer pays amount × bid from cash on hand; the haul share goes to the transport account first,
// the rest to the producer's owner, or to the town nearest an ownerless origin. Timber is the one
// purchase whose payee is chosen at the buyer's cell: the sawmill nearest the shaft.
function mapeSalesSettle(buyer, r, amount, haulCost, payee, origin) {
	if (r === MAPE_RES.LOGS && mapeGold.actors[buyer] === 1) payee = mapeGoldWoodPayee(buyer);
	const want = amount * mapeSalesBid(r, buyer);
	if (want <= 0) return 0;
	const paid = mapeSalesDebit(buyer, want);
	// What cash on hand does not cover becomes the bill the diffusion path writes on use, paid
	// later from the buyer's purse through the ordinary bill streams.
	if (want > paid) {
		mapeGold.owed[mapeSalesStream(r, buyer)][buyer] += want - paid;
		mapeSales.billed += want - paid;
	}
	if (paid <= 0) return 0;
	const haulFrac = Math.min(paid, haulCost) / paid;
	const town = payee > 0 ? -1 : mapeNearestSettlement(origin % world.size, (origin / world.size) | 0);
	const gold = paid - mapeSalesNoteTotal();
	const haulGold = gold * haulFrac;
	mapeSales.transportGold += haulGold;
	mapeSalesCreditGold(payee, town, gold - haulGold);
	const slots = mapeKernelSlotCount();
	for (let k = 0; k < slots; k++) {
		const notes = mapeSales.notePaid[k];
		if (notes <= 0) continue;
		const haulNotes = notes * haulFrac;
		mapeSales.transportNotes[k] += haulNotes;
		mapeSalesCreditNotes(k, payee, town, notes - haulNotes);
	}
	mapeSales.sales += paid;
	mapeSales.haul += paid * haulFrac;
	mapeSales.revenue += paid * (1 - haulFrac);
	return paid;
}

// Timber admitted by a mine becomes the paid log backlog the shaft gates on. Admission already paid
// the sawmill through the ordinary sale split, so this books the input only; nothing is billed twice.
function mapeSalesReceiveWood(buyer, amount) {
	if (amount > 0) mapeGold.woodPaid[buyer] += amount;
}

function mapeSalesDrip(dt) {
	const frac = 1 - Math.exp(-dt / SALES_DRIP_SEC);
	let pop = 0;
	for (let k = 0; k < mape.settleCount; k++) pop += mape.pop[mape.settleCells[k]];
	if (pop <= 0) return;
	const gold = mapeSales.transportGold * frac;
	if (gold > 0) {
		let given = 0;
		for (let k = 0; k < mape.settleCount; k++) {
			const i = mape.settleCells[k], share = gold * mape.pop[i] / pop;
			mapeGoldCreditResidents(i, share);
			given += share;
		}
		mapeSales.transportGold -= given;
		mapeSales.dripped += given;
	}
	const slots = mapeKernelSlotCount();
	for (let s = 0; s < slots; s++) {
		const notes = mapeSales.transportNotes[s] * frac;
		if (notes <= 0) continue;
		let given = 0;
		for (let k = 0; k < mape.settleCount; k++) {
			const i = mape.settleCells[k], share = notes * mape.pop[i] / pop;
			mapeKernelCreditResidentNotes(s, i, share);
			given += share;
		}
		mapeSales.transportNotes[s] -= given;
	}
}

function mapeSalesHeld() {
	return mapeSales.transportGold;
}

function mapeSalesHeldNotes(k) {
	return mapeSales.transportNotes ? mapeSales.transportNotes[k] : 0;
}

function mapeSalesLedgerLine() {
	return `sales ${mapeSales.sales.toFixed(2)} haul ${mapeSales.haul.toFixed(2)} producers ${mapeSales.revenue.toFixed(2)} · transport account ${mapeSales.transportGold.toFixed(2)} dripped ${mapeSales.dripped.toFixed(2)} · billed ${mapeSales.billed.toFixed(2)}`;
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeSales, mapeSalesPrepare, mapeSalesReset, mapeSalesBid,
		mapeSalesSettle, mapeSalesDrip, mapeSalesHeld, mapeSalesHeldNotes, mapeSalesLedgerLine, mapeSalesStream, mapeSalesReceiveWood, SALES_DRIP_SEC
	};
}
