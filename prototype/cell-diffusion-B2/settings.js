// Owns: versioned JSON + localStorage persistence for the cell B2 bench — start gold, bank, issuers, ownership,
// credit notes and selective consent plus the view switches.
// Edit for: saved preference schema, v1-to-v2 migration, validation bounds and the reset-on-change rule.
'use strict';

const LAB_SETTINGS_KEY = 'fluxfield.cell-diffusion-B2.settings';

class LabSettings {
	static defaults() {
		return { v: 2, credit: false, consent: false, goldPerWorker: 1, bank: true, issuers: 1, ownership: 'O2', decay: true, derived: true, suppression: true, wrap: true, flow: true };
	}

	static normalize(input) {
		let raw = input;
		if (typeof raw === 'string') {
			try { raw = JSON.parse(raw); } catch (err) { return null; }
		}
		if (!raw || typeof raw !== 'object' || (raw.v !== 1 && raw.v !== 2)) return null;
		const d = LabSettings.defaults(), gpw = Number(raw.goldPerWorker);
		const flag = (key) => raw[key] === undefined ? d[key] : Boolean(raw[key]);
		return {
			v: 2,
			credit: Boolean(raw.credit),
			consent: raw.v >= 2 ? Boolean(raw.consent) : false,
			goldPerWorker: Number.isFinite(gpw) && gpw >= 0 ? gpw : d.goldPerWorker,
			bank: flag('bank'),
			issuers: raw.issuers === 2 ? 2 : 1,
			ownership: raw.ownership === 'O1' ? 'O1' : 'O2',
			decay: flag('decay'),
			derived: flag('derived'),
			suppression: flag('suppression'),
			wrap: flag('wrap'),
			flow: flag('flow')
		};
	}

	static capture(model, ui = {}) {
		return {
			v: 2,
			credit: Boolean(model.creditOn),
			consent: Boolean(model.currencies && model.currencies.consentMode === CONSENT_SELECTIVE),
			goldPerWorker: model.money.startGoldPerWorker,
			bank: model.bank.enabled && model.bank.seedShare > 0,
			issuers: model.issuerCount,
			ownership: model.owners.mode === OWNERS_O1 ? 'O1' : 'O2',
			decay: Boolean(model.decay),
			derived: Boolean(model.derived),
			suppression: Boolean(model.suppression),
			wrap: Boolean(MAP_WRAP),
			flow: ui.flow !== false
		};
	}

	// Start gold, bank charter, issuer count and ownership shape the world, so changing any of them resets the map.
	// Credit and consent are engine switches applied live (no world reset).
	static apply(model, input, opts = {}) {
		const s = LabSettings.normalize(input);
		if (!s) return null;
		model.decay = s.decay;
		model.derived = s.derived;
		model.suppression = s.suppression;
		model.creditOn = s.credit;
		if (!s.credit) model.creditStop = false;
		if (model.currencies) model.currencies.setConsentMode(s.consent ? CONSENT_SELECTIVE : CONSENT_ALL);
		if (MAP_WRAP !== s.wrap) {
			setMapWrap(s.wrap);
			model.land.refresh();
		}
		const mode = s.ownership === 'O1' ? OWNERS_O1 : OWNERS_O2, share = s.bank ? BANK_SEED_SHARE : 0;
		const needReset = model.money.startGoldPerWorker !== s.goldPerWorker || model.owners.mode !== mode
			|| model.bank.enabled !== s.bank || model.bank.seedShare !== share || model.issuerCount !== s.issuers;
		model.money.startGoldPerWorker = s.goldPerWorker;
		model.owners.setMode(mode);
		model.issuerCount = s.issuers;
		for (const bank of model.bankPair) {
			bank.enabled = s.bank;
			bank.seedShare = share;
		}
		if (needReset && opts.reset !== false) model.reset();
		return s;
	}

	static toJSON(model, ui = {}) {
		return JSON.stringify(LabSettings.capture(model, ui));
	}

	static store(storage) {
		try { return storage || (typeof localStorage !== 'undefined' ? localStorage : null); }
		catch (err) { return null; }
	}

	static save(model, ui = {}, storage) {
		const json = LabSettings.toJSON(model, ui), store = LabSettings.store(storage);
		if (store) {
			try { store.setItem(LAB_SETTINGS_KEY, json); } catch (err) { /* quota or sandboxed */ }
		}
		return json;
	}

	static load(storage) {
		const store = LabSettings.store(storage);
		if (!store) return null;
		try {
			const raw = store.getItem(LAB_SETTINGS_KEY);
			return raw ? LabSettings.normalize(raw) : null;
		} catch (err) {
			return null;
		}
	}

	static clear(storage) {
		const store = LabSettings.store(storage);
		if (!store) return;
		try { store.removeItem(LAB_SETTINGS_KEY); } catch (err) { /* ignore */ }
	}
}

if (typeof module === 'object') module.exports = { LabSettings, LAB_SETTINGS_KEY };
