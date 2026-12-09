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

## 2026-12-09 — live moves and a separate clear control
- plan: `prototype/transport-select/plan.md` T.1–T.5. The draft's "speed changes and movement
  apply live; button to clean items (and cells) from map" was implemented as drop → full reset, so a
  move deleted every product on the map and the clear control did not exist.
- changed: `app.js` (feature) — a drag is a live move, not a restart; the drop no longer rebuilds the
  cycle and only the drag itself pauses. New `Clear products` button on the map foot.
- changed: `placements.js` (feature) — `placementMoveFacility` (one move, tells each owner) and
  `placementClear`; the depot-parcel-road bid is now the want a seller can fill, not a flat 1.
- changed: `solvers.js` (fix) — Dijkstra re-stamps `visit[cell] = 0` on every solve. First on-demand
  solve (a moved buyer) re-used a stale stamp and popped before settling the source: zero field,
  dead chain. `solverRelocate` drops the held field on a move.
- changed: `parcels.js`, `convoy.js` (fix/feature) — parcel headings re-aimed after a move (and no
  longer computed for a load that starts on the buyer's cell); lanes rebuilt on a move, fleet keeps
  its cargo; `convoyPath` ends on the gate instead of truncating at a 51-cell guard.
- changed: `trade.js`, `runner.js` (feature) — `runMoveFacility`, `runClear`, `scenarioNewLedger` /
  `scenarioStripStock`; the residual itself is unchanged (see the correction below).
- changed: `index.html`, `styles.css`, both tests, `plan.md` (feature/docs).
- validation: L0 `node --check` on all touched files; L1 `node --test prototype/transport-select/*.test.js`
  60/60 (2 new harness gates, 1 rewritten + 1 new UI gate). Both new gates verified to fail when the
  fix they cover is removed (Dijkstra invalidation; clear). `node bench.js 180` unchanged against
  plan T.3 — cell 0.586, depot 1.000, unified 0.016, parcels 0.470, road 0.477.
- decisions: a move keeps stock and counters; only `Clear products` and the restart button reset the
  cycle. Clear does not seed stock back: an empty map starves, the controls report it, and restocking
  is a separate act (the restart button). A clear starts a new accounting epoch so the rate read-out
  cannot divide a fresh clock into lifetime totals.
- pitfalls: a held Dijkstra solve must reset `visit[cell]` — `stamp` starts at 0 on a fresh run so the
  first solve only worked by luck; `convoyPath`'s guard was shorter than the longest torus detour, so
  a lane that had to swerve quietly ended cells short of its gate. Full notes in
  `findings-pitfalls-skills.md`.
- correction (same slice): the first cut kept a per-item `cleared` counter and subtracted it in the
  residual. Once a clear empties every container and restarts the counters, that term is always
  zero — it exists only if stock can be removed *and* the totals kept, which no control in this lab
  does. Removed; `placementClear` returns its total for the button only. The same pass dropped a
  "Cleared" metric tile that no handler ever wrote.
- next step suggestion: give the road fleet a lane that may revisit a cell (currently a torus walk can
  pass the gate's row before reaching it) and measure the detour cost, then port the move/clear split
  to the game's scene tools, which still rebuild on placement.

## 2026-12-09 — the stock sink on a held field, telegraph last, and a rate lab
- plan: `prototype/transport-select/plan.md` T.2 (sink laws), T.3 (fresh numbers), T.9 (new).
  Reported: `dijkstra` + stock feedback gives a wrong result; telegraph makes waves and should be
  last; and a comparison of which solver can be stepped every Nth frame.
- bug: `dijkstra` held its field and the sink multiplied that field in place every tick, so nothing
  ever re-solved it — the corridor's prices decayed away from the buyer's bid (0.589 → 0.148 items/s
  over 180 s) while the far side, which holds no stock, kept its price. Not a slow field: a field
  drifting away from its own answer.
- changed: `solvers.js` (fix) — one stock field (`solverStockField`) built per item from cells, depot
  books and parcels, and two laws that read it. Persistent fields (`diffusion`, `gas`, `telegraph`)
  keep the decay *rate*. Path fields (`dijkstra`, `bellman`) charge the glut in their **step cost**
  (`SOLVER_STOCK`), which is what lowers a delivered price at and beyond a pile, and is dt-free.
  `dijkstra` now re-solves when its inputs move (`solverStale`: bid moved 1e-3, any stock 2e-3) instead
  of holding across them; the bid check also fixes a bid change from the buyer's own cell fill that
  the held field never saw.
- changed: `solvers.js` (feature) — `SOLVER_IDS` puts `telegraph` last (wave last, after four settling
  laws); `runner.js` grew `runStep(dt, solverEvery, solverDt)`, the multi-rate hook (defaults = every
  frame, so no behaviour change); new `rate.js` (the lab below).
- changed: `app.js`, `index.html`, `ui.test.js` (feature) — a **Price field rate** picker (every 1st /
  2nd / 4th / 8th tick) that strides `runStep`'s solver only, so the lag T.9 measures can be watched
  on the map; it defaults to every tick, which is the recommendation.
- changed: `harness.test.js` (gates) — 3 new: the stock field's three sources, held-field
  invalidation, and dijkstra+feedback keeping >80 % of its throughput with the buyer still worth more
  than the mine (the regression gate for this bug); the sink test now builds the stock field first.
  `plan.md` T.2/T.3/T.4/T.5/T.8 and `README.md` updated.
- validation: L1 `node --test prototype/transport-select/*.test.js` 66/66. `node bench.js 180`
  unchanged against T.3 except the reordered rows (cell 0.586, depot 1.000, unified 0.016, parcels
  0.470, road 0.477); dijkstra+feedback now 0.599 vs 0.599 without (was 0.148). `node rate.js 60`
  fills T.9; worst residual 9.8e-15.
- numbers (T.9, 60 s, per solve of both items on 1024 cells): dijkstra 0.1–0.4 µs held / 54 µs to
  solve, diffusion 9.6 µs, telegraph 12.1, gas 28.1, bellman 141.7. Tick 0.006 / 0.015 / 0.018 /
  0.034 / 0.147 ms. Held between solves at every stride N ≤ 30 the field is the same field (rms
  0.00 % against the every-frame field at the same solver time) and only arrives N× later — 4 s after
  a drag, 100 % for the two path solvers, 71 / 62 / 61 % for diffusion / telegraph / gas. Stepped at
  dt × N instead: diffusion and telegraph break at N = 4 (D·dt = 0.60 against a 0.25 wall), gas is
  22 % wrong already at N = 2, dijkstra and bellman survive to N = 8 untouched.
- decisions: no solver gets a stride in the app — the frame is 0.006–0.147 ms against a 2 ms budget, so
  the stride question only bites on a bigger map or with several fields running; `rate.js` exists to
  answer it with numbers when that happens, and `runStep`'s hook is the one call site it would use.
  Telegraph last is cosmetic for the picker but honest for the table: 18 up-down reversals in 12 s
  after a drag against 0 for dijkstra, so it is the one field that is wrong at any given instant while
  being right on average.
- pitfalls: `solverSet` runs before `solverReset` on a fresh run, so per-run arrays added to
  `priceEngineState` must be null-guarded there (`bid.fill(-1)`). A held field must snapshot its
  inputs per item (`solvedStock` is `n × ITEM_COUNT`) — one shared snapshot makes item 1's solve
  validate item 0's staleness.
- next step suggestion: if the map grows past ~2048 cells, wire `runStep`'s stride to a UI control and
  re-run `rate.js` — the bellman number (0.6 ms at 4096 cells) is where a stride starts to matter.

## 2026-12-09 — transport loss map

- Changed: added deterministic periodic 2D loss noise, a fixed 1×–10× map and inspector, loss-aware price fields, and distance-based waste for cell, unified, parcel and road transport. Instant depot contracts remain exempt; unified has no separate price solver.
- Validation: lab 72/72; experiment tests 77/77; main smoke, DOM smoke and map views passed. Syntax checks and `git diff --check` passed. A combined test run exceeded the 180 s timeout, so the suites were run separately. `bench.js 180` loss-on mean coal/s: cell 0.362, depot 1.000, unified 0.013, parcels 0.352, road 0.335; all residuals < 6e-13, slowest measured tick 0.365 ms under concurrent load. `rate.js` completed.
- Decisions: normalized seeded noise wraps with the torus; a 0.1% per-cell base rate is multiplied by the map and charged by distance, not by frame. Price attenuation is a separate tuning signal, not a claim of monetary parity with physical waste. Exponential Dijkstra discount preserves long-range gradients; all five solvers are tested against both uniform extremes and the actual noise map.
- Pitfalls: heterogeneous routes invalidate the old claim that a sharper Bellman β must increase throughput; the gate now checks that all tested β values remain live.
- Next: compare player-selected seeds and calibrated price/physical-loss coupling if the prototype graduates to the main game.

## 2026-12-09 — the loss map's range slider, and what the map really moves

- plan: `prototype/transport-select/plan.md` — the "Transport loss map" section and new T.10.
  Reported: the 1×–10× map was hard to see in the solvers' fields and in the routes; add a slider.
- changed: `grid.js` (feature) — `gridLossNoise` now keeps the 0..1 shape beside the plane and
  `gridLossSet(max)` rescales from it (idempotent; ceiling 2..20, default 10, `LOSS_DEFAULT`);
  the base rate stays 0.001 but the map's ceiling doubles (10 → 20) and the default sits at 10×,
  so a 12-cell haul goes from 3 % loss (old map's mean ~1.35× on that row) to 13 % at the default
  and 24 % at 20×. Unified, parcel and road waste scale with the slider.
- changed: `fields.js`, `solvers.js` (fix) — `diffusePlane` takes a decay rate and uses one
  `Math.exp` per cell instead of `Math.pow(keep, loss)`: diffusion's tick 0.153 → 0.052 ms.
  `solverSink` holds the buyer's cell at its bid (never a stale maximum) after every solve; at 2×
  the buyer's price had been pinned above 1 by a leak rate larger than the bid could fill.
  `solverInvalidate` drops held fields when the map changes.
- changed: `runner.js` (feature) — `runSetLoss(max)`: live map edit, keeps stock/depots/clock.
- changed: `app.js`, `index.html`, `render.js`, `styles` (feature) — **Loss map range** slider
  (1×–20×, default 10×) with live legend, the loss pane scales to the live ceiling, the inspector
  prints m× and %/cell, intro and notes carry the measured numbers.
- changed: `harness.test.js` (gates) — 4 new: the 20× ceiling stays playable, the range is a live
  edit (shape kept, clock kept, held field dropped), a wall of loss throttles without freezing,
  the range scales every cell; noise test now checks the shape + setter, the loss-response test
  fills both maps. `ui.test.js`: the slider moves the plane, legend and canvas without a restart.
  Loss floors adjusted to the 10× map (made floor 20 → 12; live-move floor 5 → 2 units).
- changed: `experiments/transport-loss-range.js` (new) — every solver × placement at
  1× / 5× / 10× / 20×; README, code-index updated.
- validation: L1 `node --test` 58 + 20. `node bench.js 180` (10×): cell 0.362, depot 1.000,
  unified 0.013, parcels 0.352, road 0.335; worst residual 3.5e-13; ms/tick ≤ 0.29.
  `experiments/transport-loss-range.js`: cell 0.534 / 0.480 / 0.420 / 0.322 (diffusion) and
  0.534 / 0.473 / 0.381 / 0.290 (dijkstra) at 1× / 5× / 10× / 20×; depot 1.000 throughout.
- decisions: the charge stays per cell crossed — a per-trip charge (steps-to-buyer × loss) that I
  tried first double-counted the hops the push already charges and starved the pair. 1 %/cell
  deleted a fifth of each haul at 1× and stalled 20×; 0.001 with a 2..20 slider keeps the top
  playable (0.27 items/s at 20×).
  Map shape left untouched: every route number in this file was measured on it, and at this
  smoothness the straight row is also the cheapest row on every setting (T.10 has the table).
- pitfalls: on this noise map a stronger price response does not turn routes — the steepest-ascent
  road is the straight row at 1× and at 20×, even where `dijkstra`'s heading map is rewritten on
  half the cells. A closed two-depot cycle also has a throughput floor that is not the map: a flat
  1× map reads 0.52 → 0.28 items/s over five minutes, so a lossy run must not be blamed for all of
  its decay. `gridLossSet` must rescale from the raw shape — scaling the scaled plane compounds.
- next: if routes are the goal, the follow-up is a *cost-weighted* field (price net of the loss the
  delivery would pay), not a stronger multiplier; and a line-shaped map (barrier belts), which is
  the one shape a push can walk around. Both are separate plans.

## 2026-12-09 — T.10 audit correction
- changed: `fields.js` — fix double-applied diffusion leak; `grid.js` — allow flat 1× slider setting.
- changed: `harness.test.js`, `ui.test.js` — exact leak, flat baseline and controlled Dijkstra detour gates.
- changed: report, plan and help — withdraw formula-as-mandate claim and unsupported routing assurances.
- validation: full lab run 80/81; sole failure was the obsolete 2× minimum assertion; corrected UI suite passes 20/20.
- decisions: retain physical loss rate and solver identities; field-height changes do not prove detour routing.
- next: common two-corridor acceptance fixture across all five solvers, then physical-cost calibration.

## 2026-12-09 — selected-field loss-aware routing
- plan: `prototype/transport-select/plan.md` T.2, T.4 and T.10; follow the selected-price-gradient model, not a shared route field.
- changed: `solvers.js`, `fields.js` (fix) — quadratic local loss attenuation for diffusion/gas/telegraph; Bellman default β=300; cell movement now splits the original budget proportionally across uphill edges.
- changed: `routing.test.js`, `harness.test.js`, `convoy.js` — controlled 10× detour gate across all solvers, plus road lanes traced from the selected field.
- changed: `plan.md`, `index.html`, `rate.js`, `code-index.md`, `findings-pitfalls-skills.md` — describe selected-field routing and the solver-specific loss law.
- validation: L1 `node --test` on harness, routing and UI suites: 85/85; `git diff --check` clean.
- decisions: cargo loss stays linear per distance; price attenuation is solver-specific and is not claimed to equal cargo survival.
- pitfalls: linear local leak gives second-order fields only a square-root response to map loss; test actual movement at competing routes.
- next: use the live preview to inspect the loss response across the five fields and compare future price/cargo calibration.
