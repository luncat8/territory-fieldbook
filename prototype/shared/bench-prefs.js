// Owns: B2 preference interchange validation, cell/particle schema translation and the paste-to-import controls.
// Edit for: portable bench settings and explicit rejection of unsupported monetary experiments.
'use strict';

class BenchPrefs {
	static read(input, target) {
		let raw;
		try { raw = typeof input === 'string' ? JSON.parse(input) : input; }
		catch (err) { return { error: 'Invalid JSON. Paste the complete Copy prefs output.' }; }
		if (!raw || typeof raw !== 'object' || Array.isArray(raw) || ![1, 2].includes(raw.v)) return { error: 'Unsupported preferences version.' };
		if (typeof raw.goldPerWorker !== 'number' || !Number.isFinite(raw.goldPerWorker) || raw.goldPerWorker < 0
			|| !['O1', 'O2'].includes(raw.ownership)) return { error: 'Starting gold must be a nonnegative number and ownership must be O1 or O2.' };
		for (const key of ['bank', 'bankEnabled', 'credit', 'consent', 'decay', 'derived', 'suppression', 'wrap', 'flow']) {
			if (raw[key] !== undefined && typeof raw[key] !== 'boolean') return { error: `${key} must be true or false.` };
		}
		if (raw.bank !== undefined && raw.bankEnabled !== undefined && raw.bank !== raw.bankEnabled) return { error: 'Conflicting bank settings.' };
		const bank = raw.bankEnabled === undefined ? raw.bank : raw.bankEnabled;
		if (typeof bank !== 'boolean') return { error: 'Missing bank setting.' };
		const settings = Object.assign({}, raw);
		if (target === 'particle') {
			settings.v = 2;
			settings.bankEnabled = bank;
			delete settings.bank;
			return { settings };
		}
		// The cell lab ports credit notes and selective consent (C.4); the remaining fields are
		// particle-only engine switches the cell still rejects with an explicit error.
		const unsupported = [];
		if (raw.issuers !== undefined && raw.issuers !== 1) unsupported.push('multiple issuers');
		if (raw.bankCharter !== undefined && raw.bankCharter !== 'scenario') unsupported.push('owner-funded bank');
		if (raw.transport !== undefined && raw.transport !== 'T0') unsupported.push('retained transport fees');
		if (raw.depot !== undefined && raw.depot !== 'D1') unsupported.push('map-output depot mode');
		if (unsupported.length) return { error: `Cell B2 does not support: ${unsupported.join(', ')}. No settings changed.` };
		settings.v = 2;
		settings.bank = bank;
		return { settings };
	}

	static goldPreset(select, value) {
		const text = String(value);
		select.value = text;
		if (select.value === text) return;
		const option = document.createElement('option');
		option.value = text;
		option.textContent = `${text} g/w`;
		select.appendChild(option);
		select.value = text;
	}

	static bind(target, apply, report) {
		const input = $('import-prefs');
		$('import-settings').addEventListener('click', () => {
			const result = BenchPrefs.read(input.value, target);
			if (result.error) {
				report(result.error);
				return;
			}
			apply(result.settings);
			report('Preferences imported on a new reference map. Shared controls match; transport and workforce rules remain engine-specific.');
		});
	}
}

if (typeof module === 'object') module.exports = { BenchPrefs };
