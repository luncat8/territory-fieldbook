// Owns: versioned JSON + localStorage persistence for Particle Transfer B2 experiment settings.
// Edit for: saved preference schema, v1-to-v2 migration, validation bounds and import/export helpers.
'use strict';

const LAB_SETTINGS_KEY = 'fluxfield.particle-transfer-b2.settings';
const LAB_SHAPES = ['triangles', 'points', 'large'];

class LabSettings {
	static defaults() {
		return {
			v: 2,
			credit: false,
			consent: false,
			transport: 'T0',
			goldPerWorker: 1,
			decay: true,
			derived: true,
			suppression: true,
			wrap: true,
			shape: 'triangles',
			flow: true
		};
	}

	static normalize(input) {
		let raw = input;
		if (typeof raw === 'string') {
			try { raw = JSON.parse(raw); } catch (err) { return null; }
		}
		if (!raw || typeof raw !== 'object' || (raw.v !== 1 && raw.v !== 2)) return null;
		const d = LabSettings.defaults();
		const gpw = Number(raw.goldPerWorker);
		return {
			v: 2,
			credit: Boolean(raw.credit),
			consent: raw.v >= 2 ? Boolean(raw.consent) : false,
			transport: raw.transport === 'T1' ? 'T1' : 'T0',
			goldPerWorker: Number.isFinite(gpw) && gpw >= 0 ? gpw : d.goldPerWorker,
			decay: raw.decay === undefined ? d.decay : Boolean(raw.decay),
			derived: raw.derived === undefined ? d.derived : Boolean(raw.derived),
			suppression: raw.suppression === undefined ? d.suppression : Boolean(raw.suppression),
			wrap: raw.wrap === undefined ? d.wrap : Boolean(raw.wrap),
			shape: LAB_SHAPES.includes(raw.shape) ? raw.shape : d.shape,
			flow: raw.flow === undefined ? d.flow : Boolean(raw.flow)
		};
	}

	static capture(model, ui = {}) {
		return {
			v: 2,
			credit: Boolean(model.creditOn),
			consent: Boolean(model.currencies && model.currencies.consentMode === CONSENT_SELECTIVE),
			transport: model.money.transportPreset === 'T1' ? 'T1' : 'T0',
			goldPerWorker: model.scenario.goldPerWorker,
			decay: Boolean(model.decay),
			derived: Boolean(model.derived),
			suppression: Boolean(model.suppression),
			wrap: Boolean(MAP_WRAP),
			shape: LAB_SHAPES.includes(ui.shape) ? ui.shape : 'triangles',
			flow: ui.flow !== false
		};
	}

	static apply(model, input, opts = {}) {
		const s = LabSettings.normalize(input);
		if (!s) return null;
		model.decay = s.decay;
		model.derived = s.derived;
		model.suppression = s.suppression;
		model.creditOn = s.credit;
		if (!s.credit) model.creditStop = false;
		if (model.currencies) model.currencies.setConsentMode(s.consent ? CONSENT_SELECTIVE : CONSENT_ALL);
		model.money.transportPreset = s.transport;
		if (opts.applyWorld) {
			if (typeof setMapWrap === 'function' && MAP_WRAP !== s.wrap) {
				setMapWrap(s.wrap);
				model.land.refresh();
				model.forage.rebuildCoarse();
				model.forage.warm();
			}
			if (model.scenario.goldPerWorker !== s.goldPerWorker) {
				model.scenario.goldPerWorker = s.goldPerWorker;
				model.reset();
				model.money.transportPreset = s.transport;
			}
		}
		return s;
	}

	static toJSON(model, ui = {}) {
		return JSON.stringify(LabSettings.capture(model, ui));
	}

	static save(model, ui = {}, storage) {
		const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
		const json = LabSettings.toJSON(model, ui);
		if (store) {
			try { store.setItem(LAB_SETTINGS_KEY, json); } catch (err) { /* quota or sandboxed */ }
		}
		return json;
	}

	static load(storage) {
		const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
		if (!store) return null;
		try {
			const raw = store.getItem(LAB_SETTINGS_KEY);
			return raw ? LabSettings.normalize(raw) : null;
		} catch (err) {
			return null;
		}
	}

	static clear(storage) {
		const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
		if (!store) return;
		try { store.removeItem(LAB_SETTINGS_KEY); } catch (err) { /* ignore */ }
	}
}

if (typeof module === 'object') module.exports = { LabSettings, LAB_SETTINGS_KEY };
