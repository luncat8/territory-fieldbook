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
