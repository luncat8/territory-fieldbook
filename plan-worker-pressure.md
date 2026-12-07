# Worker pressure plan — long-reach job pull for the fluid workforce

Standalone design. Adds a delivered-value (pressure) job pull, solved along the walk graph, on
top of the fluid worker's faded-diffusion pull, so a settlement can staff a mine tens of cells
away without giving workers individual identity. Scope: the `workerFlow: 'diffusion'` mode
only; particle workers are untouched and stay the identity-rich mode.

Status: P.1–P.3 shipped as an **overlay**, not a replacement. A single pressure field for every
job turns staffing into a global auction — a 32-crew plant near a town out-bid every mine and
workshop on the map, the survey ran on one plant and the money gates lost their fixtures. So the
faded field stays the baseline for all sites (it keeps near work alive because it is local) and
the pressure field is seeded from **mines only** and laid over it, raising cells the fade cannot
reach. The rest pull keeps its shipped faded law (P.3 allows that: the tired pool is already
near its town). Every other section below describes the shipped shape.

Sources: `engine-differences.md` (measured limit of the shipped field), `draft/workers-food.md`
(fluid workers have no personal food fate), `draft/transfer-engines.md` (workers are a separate
selector), `plan-transfer-engines.md` E.4 (companion wallets ride the pools).

## P.0 Problem and evidence

The shipped pull is `mape.workforce`, a faded diffusion field (`MAPE_DIFFUSE = 1.8` cells²/s,
`MAPE_WORK_DECAY = 0.10` /s, reach ≈ 4 cells). Far from a town it is a nearly flat ridge, so the
walker wavefront carries a short way and then thins out even where the peak is correct. On flat
meadow with one 60-resident town and one unlocked mine (120 s, founding off):

| mine distance | shipped field | pressure field, cost 0.03/step |
|---|---|---|
| 4 | 37 s | 109 s |
| 6 | 4 s | 105 s |
| 8 | 34 s | 104 s |
| 10 | 44 s | 102 s |
| 12 | 45 s | 86 s |
| 16 | 0 s | 66 s |
| 20 | 0 s | 37 s |
| 24 | 0 s | 27 s |

The same table with `MAPE_WF_TIRE = 0` still leaves 16+ cells unstaffed, and 2×/3.3× walking
speed staffs a 14-cell mine for only 5–8 s of 120: neither tiring nor speed is the cause, the
pull's flatness is.

The prototype kept the survey ledgers exact. Its cost is two graph solves per tick (job pull +
rest pull), a paired same-process A/B over 600 s of survey: 2.36–2.50 → 2.84–2.96 ms/tick, i.e.
about +0.15 ms per solve warmed. P.3 spends the same budget once per four ticks instead.

## P.1 The field

- `workforce[i] = unmet × hire` at job cells and `0` elsewhere, rebuilt every 4 ticks (P.3):
  `unmet = max(0, jobNeed[i] − workPresent(i))` and `hire = mapeMoneyHire(i)`, so a broke site
  pulls weakly as today. The raising signal `MAPE_WORK_SIGNAL` no longer applies — the value is
  the field and the spreading itself makes the gradient.
- `wfRestPull[i] = freeSpace(i) / MAPE_POP_CAP` at settlement cells, `0` elsewhere, rebuilt on
  the same stride.
- Each source field is then spread by `transportSpreadPrice(field, off, MAPE_WALK_COST)` — the
  road price solver already in `map-transport.js` (multi-source Dijkstra on the walk graph, edge
  cost `TRANSPORT_STEP_REF / c` meadow steps, water blocked). It writes the spread *into the
  same array*, so each pull needs its own scratch copy of the source and its own call (P.3).
  A cell's pull is the best **delivered value** reachable from it, so a job 20 cells away still
  outbids the empty meadow next to it, and fast ground (a road later) carries pull further at
  the same walking cost.
- `MAPE_WALK_COST = 0.03` value per meadow step is the slope knob (`MAPE_ROAD_COST = 0.08` is
  the price-mode analogue, not this knob). Measured: 0.02–0.03 keeps near jobs preferred and
  still staffs 20+ cells; 0.08 lowers mid-range staffing (16 cells 60 → 49 s) because the far
  value is discounted harder. This is a balance number and starts as a tuning constant.

## P.2 Tiring and speed stay as they are

- `MAPE_WF_TIRE` (0.02/s), `MAPE_WF_REST` and the advection rates keep their shipped values.
  The plan does not "balance" reach with tiring — with a correct pull the wavefront reaches the
  job and tiring does the job it is for (the return trip and the pool bookkeeping).
- Walking speed (`MAPE_WF_FLOW`, `MAPE_WF_RETURN = 3.6` cells/s, `tune.walk`) is untouched. It
  was measured as a non-fix above.

## P.3 Cost control

- **Half-rate solve, hold in between.** Both fields rebuild every **4 ticks** and the walkers
  advect up the held values; measured at stride 4 the reach table is *better*, not worse
  (D6/D12/D20/D24 = 107/103/41/31 s of 120), because the held field is less jittery than a
  per-tick rebuild. A tick with a solve costs ~0.15 ms more than the shipped field.
- **One solve, two pulls.** The job value and the rest pull are the same delivered-value
  quantity with different sources, so a *single* spread on the union source cannot keep them
  apart: `transportSpreadPrice` writes one field. Keep two solves per stride and run them in
  the same tick; if the budget is tight, the rest pull keeps its cheap faded-diffusion law
  (tired walkers only need a homeward bias). The measured A/B above is this exact shape.
- For scale: the price-road mode already runs four solves per tick (2.45 → 4.39 ms/tick) and is
  accepted; two solves at a quarter rate stay far below it.
- Scratch arrays stay in `transport` (no new per-tick allocation); `wfRestPull` already exists.
- `experiments/mape_spread.js` (tick budget) and `experiments/probe_tick_profile.js`
  (`nowallet` A/B) are the cost gates; if the budget is tight, the solve becomes sparse (only
  cells within a bounded walking cost of a source are settled) before any rate is touched.

## P.4 What it changes in the game

- `map-fluid.js`: `mapeFluidAdvect` / `mapeFluidAdvectDepleted` read the same `workforce` and
  `wfRestPull` buffers, so *nothing in the advection code moves* — only the two field builders
  change owner: `mapeStepWorkforce` (`map-diffusion.js`) and `mapeFluidRestPull` (`map-fluid.js`)
  switch from injection-plus-diffusion to value-plus-`transportSpreadPrice`.
- `mape.workforceNext` is freed for the diffused fields; `wfRestPullNext` likewise.
- `MAPE_WORK_SIGNAL` retires (only `mapeStepWorkforce` reads it). `MAPE_WORK_DECAY` stays: the
  test-only kernel entry `mapeKernelStep` still uses it, and `experiments/mape_diffusion_speed.js`
  audits it as the shipped pull fade.
- Rendering: the pull view reads `mape.workforce` unchanged, so the heat map keeps its meaning
  ("where jobs call") and simply becomes distance-shaped instead of fade-shaped.

## P.5 Identity and food stay out

- The field carries no person: no bag, no hunger, no starvation (see `engine-differences.md`).
  Food stays town-level stock cover in this mode.
- Wallets still ride the pools as companions (`map-wallets.js`); the field change does not touch
  money bookkeeping.

## P.6 Gates

- **Reach**: flat-fixture sweep at 4…24 cells must be **monotone to within noise** (the shipped
  field is not: 6 cells staffs 4 s while 12 staffs 45 s) and must staff the 16-cell mine for at
  least half of a 120 s run; near cells (4–8) must not fall below the shipped table.
- **Ledgers**: survey 120 s — money residual < 1e-9, goods < 1e-7, population < 1e-3, note drift
  < 1e-9 (the standing signature, unchanged).
- **Mode independence**: `workerFlow: 'particles'` results are bit-identical to the current
  build (the pressure field only exists in the diffusion tick).
- **Cost**: `mape_spread.js` tick budget on a quiet machine (machine-load flapping is a known,
  documented issue) plus a paired A/B of both worker modes — the accepted delta is the measured
  two-solve figure (+0.5 ms/tick), and `probe_tick_profile.js` shows the solves where expected
  with nothing else regressed.
- **Behaviour**: a town with no jobs and a mine with no town both stay quiet (no phantom pull;
  the field is zero where no job or no free space exists), a removed buyer drops its pull the
  same tick, and the mine-cell falloff still prefers near jobs over far ones.

## P.7 Sequencing

P.1 → P.2 → P.3 (stride and cost) → P.6 (gates) → P.4 (retire `MAPE_WORK_SIGNAL`).
L0 `node --check` per touched file; L1 `mape_fluid.js`, `mape_fluid_migration.js`,
`mape_wallets.test.js`; L2 at the end (full suite + `map_views`, `dom_smoke`, `smoke`).
