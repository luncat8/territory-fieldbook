// Owns: the preallocated binary min-heap reused by the Dijkstra and Bellman engines.
// Edit for: capacity and the key/cell layout only.
'use strict';

const heap = { key: null, cell: null, size: 0 };

function heapReset(n = grid.n * 4) {
	heap.key = new Float64Array(n + 1);
	heap.cell = new Int32Array(n + 1);
	heap.size = 0;
	return heap;
}

function heapPush(key, cell) {
	const keys = heap.key, cells = heap.cell;
	let k = heap.size;
	while (k > 0) {
		const up = (k - 1) >> 1;
		if (keys[up] <= key) break;
		keys[k] = keys[up];
		cells[k] = cells[up];
		k = up;
	}
	keys[k] = key;
	cells[k] = cell;
	heap.size++;
}

// The caller reads the root before popping; popping re-sifts the tail into place.
function heapPop() {
	const keys = heap.key, cells = heap.cell;
	const last = --heap.size;
	const key = keys[last], cell = cells[last];
	if (last === 0) return;
	let k = 0;
	for (;;) {
		let child = 2 * k + 1;
		if (child >= last) break;
		if (child + 1 < last && keys[child + 1] < keys[child]) child++;
		if (keys[child] >= key) break;
		keys[k] = keys[child];
		cells[k] = cells[child];
		k = child;
	}
	keys[k] = key;
	cells[k] = cell;
}

if (typeof module !== 'undefined') {
	module.exports = { heap, heapReset, heapPush, heapPop };
}
