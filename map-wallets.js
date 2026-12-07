// owns: companion worker wallets — gold and notes carried by the diffusion workforce pools
// edit for: mass-weighted companion moves, wage hand-off at work sites, rest banking and dust remittance
'use strict';

// Channel 0 carries gold, channel 1 + k carries issuer k's notes. Pools hold no identities, so a
// wallet is the money riding a pool cell: every move of workers takes the same share of it.
const mapeWallet = {
	fresh: null, depleted: null, live: null, scratch: null, channels: 0,
	paid: 0, banked: 0, remitted: 0
};

function mapeWalletPrepare() {
	const n = world.n;
	if (mapeWallet.scratch && mapeWallet.scratch.length === n) return;
	mapeWallet.channels = 1 + KERNEL_ISSUERS;
	mapeWallet.fresh = [];
	mapeWallet.depleted = [];
	for (let c = 0; c < mapeWallet.channels; c++) {
		mapeWallet.fresh.push(new Float64Array(n));
		mapeWallet.depleted.push(new Float64Array(n));
	}
	mapeWallet.live = new Uint8Array(mapeWallet.channels);
	mapeWallet.scratch = new Float64Array(n);
}

function mapeWalletReset() {
	for (let c = 0; c < mapeWallet.channels; c++) {
		mapeWallet.fresh[c].fill(0);
		mapeWallet.depleted[c].fill(0);
	}
	mapeWallet.live.fill(0);
	mapeWallet.paid = mapeWallet.banked = mapeWallet.remitted = 0;
}

function mapeWalletOn() {
	return mapeWorkerIsFluid();
}

// Shares are measured against the pool before the push, so carried money leaves with exactly the
// workers mapePushUpGradient moved (mapePushMoved: left, right, up, down).
function mapeWalletShift(pools, i, before, size) {
	const moved = mapePushMoved;
	if (before <= 0 || moved[0] + moved[1] + moved[2] + moved[3] <= 0) return;
	for (let c = 0; c < mapeWallet.channels; c++) {
		if (!mapeWallet.live[c]) continue;
		const money = pools[c];
		const here = money[i];
		if (here === 0) continue;
		const per = here / before;
		let sent = 0;
		if (moved[0] > 0) { const g = per * moved[0]; money[i - 1] += g; sent += g; }
		if (moved[1] > 0) { const g = per * moved[1]; money[i + 1] += g; sent += g; }
		if (moved[2] > 0) { const g = per * moved[2]; money[i - size] += g; sent += g; }
		if (moved[3] > 0) { const g = per * moved[3]; money[i + size] += g; sent += g; }
		money[i] = here - sent;
	}
}

// Moves carried money for accepted fresh edge steps, splitting each destination's walking drop
// directly into depleted wallets so arriving walkers never cross-mix with workers already there.
function mapeWalletShiftFresh(i, before, size, dL, dR, dU, dD) {
	const moved = mapePushMoved;
	if (before <= 0 || moved[0] + moved[1] + moved[2] + moved[3] <= 0) return;
	for (let c = 0; c < mapeWallet.channels; c++) {
		if (!mapeWallet.live[c]) continue;
		const fresh = mapeWallet.fresh[c];
		const dep = mapeWallet.depleted[c];
		const here = fresh[i];
		if (here === 0) continue;
		const per = here / before;
		let sent = 0;
		if (moved[0] > 0) { const g = per * moved[0], t = g * dL; fresh[i - 1] += g - t; dep[i - 1] += t; sent += g; }
		if (moved[1] > 0) { const g = per * moved[1], t = g * dR; fresh[i + 1] += g - t; dep[i + 1] += t; sent += g; }
		if (moved[2] > 0) { const g = per * moved[2], t = g * dU; fresh[i - size] += g - t; dep[i - size] += t; sent += g; }
		if (moved[3] > 0) { const g = per * moved[3], t = g * dD; fresh[i + size] += g - t; dep[i + size] += t; sent += g; }
		fresh[i] = here - sent;
	}
}

function mapeWalletHandOff(i, share) {
	for (let c = 0; c < mapeWallet.channels; c++) {
		const g = mapeWallet.fresh[c][i] * share;
		if (g === 0) continue;
		mapeWallet.fresh[c][i] -= g;
		mapeWallet.depleted[c][i] += g;
	}
}

function mapeWalletTire(share) {
	for (let c = 0; c < mapeWallet.channels; c++) {
		if (!mapeWallet.live[c]) continue;
		const fresh = mapeWallet.fresh[c];
		const depleted = mapeWallet.depleted[c];
		for (let i = 0; i < fresh.length; i++) {
			const g = fresh[i] * share;
			if (g === 0) continue;
			fresh[i] -= g;
			depleted[i] += g;
		}
	}
}

// Jacobi gas mixing is a gross exchange: each edge swaps mix · c of both pools, so the companion
// takes the same linear pass on its own amounts (edge fluxes from a snapshot) and stays mass-weighted.
function mapeWalletDiffuse(size, mix, cond) {
	const snap = mapeWallet.scratch;
	const end = size - 1;
	const condR = cond.condR;
	const condD = cond.condD;
	for (let c = 0; c < mapeWallet.channels; c++) {
		if (!mapeWallet.live[c]) continue;
		const money = mapeWallet.depleted[c];
		snap.set(money);
		for (let y = 0; y < size; y++) {
			const row = y * size;
			for (let x = 0; x < size; x++) {
				const i = row + x;
				const here = snap[i];
				if (x < end && here !== snap[i + 1] && condR[i] > 0) {
					const f = mix * condR[i] * (here - snap[i + 1]);
					money[i] -= f;
					money[i + 1] += f;
				}
				if (y < end && here !== snap[i + size] && condD[i] > 0) {
					const f = mix * condD[i] * (here - snap[i + size]);
					money[i] -= f;
					money[i + size] += f;
				}
			}
		}
	}
}

// Rested workers bank what they carry with the residents; the resident purse is what towns tax,
// so pay crossing a town inside a pool is never taxed on the way.
function mapeWalletBank(i, share) {
	const all = share >= 1;
	for (let c = 0; c < mapeWallet.channels; c++) {
		const money = mapeWallet.depleted[c];
		const g = all ? money[i] : money[i] * share;
		if (g === 0) continue;
		money[i] = all ? 0 : money[i] - g;
		if (c === 0) {
			mapeGoldCreditResidents(i, g);
			mapeWallet.banked += g;
		} else {
			mapeKernelCreditResidentNotes(c - 1, i, g);
		}
	}
}

// Wages land in the pockets of the crew on the site: fresh still working, depleted just off shift.
function mapeWalletDeliver(i, c, amount) {
	const fresh = mape.wfFresh[i];
	const depleted = mape.wfDepleted[i];
	const crew = fresh + depleted;
	if (amount <= 0 || crew <= MAPE_WF_EPS) return false;
	const off = amount * depleted / crew;
	mapeWallet.depleted[c][i] += off;
	mapeWallet.fresh[c][i] += amount - off;
	mapeWallet.live[c] = 1;
	if (c === 0) mapeWallet.paid += amount;
	return true;
}

function mapeWalletRemit(c, i, amount) {
	if (c === 0) {
		mapeGoldRemitWage(i, amount);
		mapeWallet.remitted += amount;
	} else {
		mapeKernelRemitNoteWage(c - 1, i, amount);
	}
}

function mapeWalletDrain(pools, i, share) {
	const all = share >= 1;
	for (let c = 0; c < mapeWallet.channels; c++) {
		if (!mapeWallet.live[c]) continue;
		const money = pools[c];
		const g = all ? money[i] : money[i] * share;
		if (g === 0) continue;
		money[i] = all ? 0 : money[i] - g;
		mapeWalletRemit(c, i, g);
	}
}

// Money left on an emptied pool cell rides the wage stream home instead of vanishing with the dust.
function mapeWalletSweep() {
	const n = world.n;
	const freshPool = mape.wfFresh;
	const depletedPool = mape.wfDepleted;
	for (let c = 0; c < mapeWallet.channels; c++) {
		if (!mapeWallet.live[c]) continue;
		const fresh = mapeWallet.fresh[c];
		const depleted = mapeWallet.depleted[c];
		for (let i = 0; i < n; i++) {
			if (fresh[i] !== 0 && freshPool[i] <= MAPE_WF_EPS) {
				mapeWalletRemit(c, i, fresh[i]);
				fresh[i] = 0;
			}
			if (depleted[i] !== 0 && depletedPool[i] <= MAPE_WF_EPS) {
				mapeWalletRemit(c, i, depleted[i]);
				depleted[i] = 0;
			}
		}
	}
}

function mapeWalletTotal(c) {
	if (!mapeWallet.live[c]) return 0;
	const fresh = mapeWallet.fresh[c];
	const depleted = mapeWallet.depleted[c];
	let sum = 0;
	for (let i = 0; i < fresh.length; i++) sum += fresh[i] + depleted[i];
	return sum;
}

function mapeWalletAt(i) {
	let sum = 0;
	for (let c = 0; c < mapeWallet.channels; c++) sum += mapeWallet.fresh[c][i] + mapeWallet.depleted[c][i];
	return sum;
}

function mapeWalletAddView(view, cells, count) {
	for (let c = 0; c < mapeWallet.channels; c++) {
		if (!mapeWallet.live[c]) continue;
		const fresh = mapeWallet.fresh[c];
		const depleted = mapeWallet.depleted[c];
		for (let k = 0; k < count; k++) {
			const i = cells[k];
			const carried = fresh[i] + depleted[i];
			if (carried > 0) view[i] += carried;
		}
	}
}

if (typeof module !== 'undefined') {
	module.exports = {
		mapeWallet, mapeWalletPrepare, mapeWalletReset, mapeWalletOn, mapeWalletShift, mapeWalletShiftFresh, mapeWalletHandOff, mapeWalletTire,
		mapeWalletDiffuse, mapeWalletBank, mapeWalletDrain, mapeWalletDeliver, mapeWalletSweep, mapeWalletTotal, mapeWalletAt, mapeWalletAddView
	};
}
