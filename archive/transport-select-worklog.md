# transport-select worklog

## 2026-12-08 — T.1–T.5, the whole lab in one slice
- plan: `prototype/transport-select/plan.md` T.1–T.5 (new; written from `draft.md`, then corrected
  by what the first measurements actually showed).
- changed: `prototype/transport-select/` (feature, 12 new files) — `grid.js`, `heap.js`, `trade.js`,
  `fields.js`, `placements.js`, `solvers.js`, `parcels.js`, `runner.js`, `render.js`, `app.js`,
  `index.html`, `styles.css`, `harness.test.js`, `ui.test.js`, `README.md`, `plan.md`.
- changed: `code-index.md` — new section 5, later sections renumbered.
- validation: L0 `node --check` on all 12 JS files; L1/L2 `node --test` 40/40 in the lab; the race
  button exercised through a stub DOM (20 rows × 9 columns, no exceptions); page served locally.
  Conservation worst residual 1.3e-13 over 20 pairs. Tick cost 0.02–0.08 ms/tick (bellman 0.21).
- numbers (60 s, coal items/s; gold within 0.01): `cell` diffusion .395 / gas .335 / telegraph .344 /
  dijkstra .416 / bellman .414; `depot` 1.000 for every solver (contracts are instantaneous);
  `unified` .027 for every solver; `parcels` .300 except telegraph .254, mean flight 17.1 s.
  At 180 s the cell column settles at .36–.43/s.
- decisions:
  - Two orthogonal selectors (price solver × item placement), not one list. The draft mixes "which
    field operator" with "where items live"; separating them is what makes the table readable.
  - No money/workers/wages in this slice. Barter on a closed two-facility cycle is the only fixture
    where a pricing bug cannot be mistaken for an engine result.
  - The `cell` placement's ~0.42/s ceiling is recorded as a fixture property, not tuned away: both
    directions share one map and each depot releases only what sits above its safety floor.
  - `unified` is left slow on purpose. With price = amount there is no bid to climb, which is the
    draft's own predicted weakness; fixing it would need a second field and stop being one map.
  - Parcel loads coalesce at the gate (cap 2.4 units, 0.75-cell radius). Without it a slow climb
    fills the fixed pool with trace loads in seconds.
- pitfalls:
  - `shortDx` must use the half-open interval `(−w/2, w/2]`; a mod-based formula that yields `+w/2`
    makes the exact half-map offset ambiguous and a parcel heading flips direction at random.
  - A parcel that steers only by its immediate price rise parks in the seller's local dip: the
    buyer's own cell is a price *maximum*, and arrival must be tested before steering.
  - The soft-min needs **normalized** weights (`Σw = 1`). Unnormalized, it is a soft-max and the
    cost field runs away to `1e53` within 60 s.
  - A held Dijkstra solve must not claim a field before it has solved once; `held` set on tick 0
    left an all-zero price and every parcel launched into a dead plane.
  - `SOLVER_STEP / c` with `SOLVER_STEP` already scaled by meadow speed is a double division: it
    halves the reach of every haul-cost field and reads as a broken solver.
- correction (same slice): the fixture originally put the facilities **16 cells apart** on a 32-ring
  — exactly antipodal. Both routes round the torus then measure the same, the price field is
  symmetric, and the haul splits into two half-rate corridor. It read as an engine ceiling of
  0.42/s for weeks of the day; at 12 cells the cell placement reaches 0.56/s and parcels' flight
  drops 17.1 s → 12.3 s. `FIXTURE.longSide` is now 12 and a test asserts the pair is never
  antipodal. The blank amount pane under `parcels` (stock lives in the pool, so the field paints
  empty) is fixed by folding the pool onto a scratch plane before the ramp.
- next step suggestion: give the lab one non-flat terrain pack (forest band across the pair) to
  measure reach per solver, then port the two-selector table shape into
  `plan-transfer-engines.md` §E.7 so the game's matrix gate reports the same columns.

## 2026-12-08 — visual ranges and per-item fields
- changed: `render.js`, `app.js` (fix) — price canvas now samples price, both ramps auto-normalize min–max, and captions report both endpoints.
- changed: `fields.js`, `render.js` (fix) — flow vectors are stored/rendered per item; parcel stock is a display projection, not a write to model state.
- changed: `placements.js` (fix) — unified display cache resizes with map mode; `ui.test.js` adds range, item, parcel and strip checks; `README.md` corrects the 12-cell fixture distance.
- validation: L0 `node --check` on touched JavaScript; L1 `node --test prototype/transport-select/*.test.js`, 43/43 passed, including all 20 solver/placement conservation gates; after readout cadence adjustment, UI suite rerun 10/10.
- decision: price fields retain each solver's own numeric meaning; visual auto-range maps observed minimum to the ramp floor and maximum to its ceiling, without changing simulation values.
- next step suggestion: try the maps in the browser with each solver and placement, especially unified-price projection and the 3 × 32 strip mode.

## 2026-12-09 — adjustable closed-cycle fixture
- plan: `prototype/transport-select/plan.md` T.1, T.2 and T.5; draft now specifies drag placement and live work speeds.
- changed: `trade.js`, `runner.js`, `placements.js`, `fields.js`, `solvers.js` (feature/fix) — configurable sites/rates, zero-demand gating, per-item solver state.
- changed: `app.js`, `index.html`, `styles.css`, both tests (feature) — facility drag, live speed sliders, cycle reset on drop, race snapshot of the active setup.
- changed: `draft.md`, `plan.md`, `code-index.md` (docs) — record the minimal scope and current ownership/behavior.
- validation: L0 `node --check` on touched JavaScript; L1 `node --test prototype/transport-select/*.test.js`, 57/57; `git diff --check` clean; HTTP preview returns 200.
- decisions: work speed is 0–2 items/s (default 1); zero closes demand and blocks new transfers, while already-launched loads stay accounted for.
- decisions: dropping a moved facility starts a fresh run so parcels, price fields and road routes share the new geography; strip defaults stay distinct.
- pitfalls: Dijkstra held/field cache must be per item, otherwise pausing one buyer can freeze the other item's field.
- next step suggestion: manually drag both markers and exercise 0/1/2 items/s in the browser preview, including strip and road modes.
