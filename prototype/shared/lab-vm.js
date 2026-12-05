// Owns: loading one B2 lab's index.html scripts (minus app.js) into an isolated node vm context for cross-lab tests.
// Edit for: script discovery or context globals shared by every prototype/shared/*.test.js.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadLab(lab) {
	const context = vm.createContext({ console });
	const root = path.join(__dirname, '..', lab);
	const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
	for (const [, file] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
		if (file === 'app.js') continue;
		vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
	}
	return { context, run: code => vm.runInContext(code, context) };
}

module.exports = { loadLab };
