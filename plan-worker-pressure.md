# Worker pressure plan — hybrid overlay (`diff-gas`) and pure gas engine (`gas`)

Standalone design for the two walk-graph delivered-value workforce modes on the `mape.workerFlow`
selector (`'diffusion' | 'diff-gas' | 'gas' | 'particles'`). Owner: `map-pressure.js`.

Sources: `draft/transfer-engines.md` (independent worker selector), `draft/workers-food.md`
(fluid density modes carry no personal food bag or hunger), `engine-differences.md` (capability
boundaries), `plan-transfer-engines.md` E.4 (companion wallets).

## P.0 Why two pressure modes exist

Pure faded diffusion (`workerFlow: 'diffusion'`) keeps `mape.workforce` local
(`MAPE_DIFFUSE = 1.8`, `MAPE_WORK_DECAY = 0.10`, reach ≈ 4 cells). Three structural properties
of the legacy diffusion pool (`map-fluid.js`) distort distance behavior when paired with a
long-range pull:

1. **Unbounded pool generation.** `mapeFluidGenerate` adds `pop × MAPE_WF_GEN` (`0.05/s`) fresh
   effort forever while `mapeFluidRest` also recycles 100% of `depleted` back into `fresh`.
   Total pool grows linearly (`1× pop` at 0 s → `7×` at 120 s → `16×` at 300 s), so any fixed
   pull threshold expands commuting reach indefinitely over time.
2. **No movement-based tiring.** `mapeFluidTire` only applies uniform time decay
   (`MAPE_WF_TIRE = 0.02/s`, 50 s mean lifetime ≈ 45–65 meadow cells) and ignores edge steps and
   terrain conductance returned by `mapePushUpGradient`. Idle residents in town tire at the same
   rate as workers walking across swamp.
3. **Shift burn & raw-headcount auction.** `MAPE_WF_SPEND = 1.0/s` subtracts a full crew per
   second *before* `mapeStepMines`/`mapeStepFactories` read `mapeWorkPresent`, zeroing out
   partial incoming waves. Seeding a pressure pull with raw crew counts (`8..32 × hire`) minus
   `0.03/step` puts the 32-crew plant 667 steps above a 12-crew mine — a map-wide auction.

Keeping all four worker selectors lets the game test and compare each law cleanly:
- `'diffusion'` (**Diffusion**) — pure faded pull + legacy fluid pool (`map-fluid.js`).
- `'diff-gas'` (**Diff+gas**) — faded pull baseline with mine-only pressure overlay.
- `'gas'` (**Gas**) — pure walk-graph job and rest pulls, normalized per-worker bids,
  exponential walking-distance fresh depletion, active-crew shift tiring, and a conserved pool.
- `'particles'` (**Particles**) — individual walkers with identity, food bags and hunger.

## P.1 Hybrid overlay (`workerFlow: 'diff-gas'`)

- Runs `mapeStepWorkforceFade(dt)` for all sites, then `mapeStepWorkforce(dt)` overlays active
  mines onto `mape.workforce` (`work[i] = max(work[i], field[i])`).
- Each active mine seeds `jobNeed[i] × mapeMoneyHire(i)` (full crew need while active so remote
  shafts stay pulled while waves tire); spread by `transportSpreadPrice` at
  `MAPE_PRESSURE_COST = 0.03` per meadow step.
- Stride: `MAPE_PRESSURE_INTERVAL = 0.2` s (4 ticks), re-solved immediately if `mape.jobSlots`
  changes. Rest pull and pool mechanics stay on `mapeFluidStep`.

## P.2 Pure gas engine (`workerFlow: 'gas'`)

Pure pressure fields replace both faded workforce pulls — no `mapeDiffuseSlice` runs for jobs
or rest, and no depleted gas-mixing pass runs.

### Job pull (`mape.workforce`)

- Seeded for every cell with `jobNeed[i] > 0` and `unmet = jobNeed[i] - mapeWorkPresent(i) > 0`:
  `urgency = MAPE_GAS_URGENCY_FLOOR + (1 - MAPE_GAS_URGENCY_FLOOR) * sqrt(unmet / need)`
  `bid = urgency * (MAPE_GAS_HIRE_FLOOR + (1 - MAPE_GAS_HIRE_FLOOR) * mapeMoneyHire(i))`
- Constants (`map-pressure.js`):
  - `MAPE_GAS_JOB_COST = 0.05` value lost per meadow step (`TRANSPORT_STEP_REF / c`).
  - `MAPE_GAS_URGENCY_FLOOR = 0.2` — keeps unfilled sites pulling; filled sites (`unmet <= 0`)
    drop to `0` so excess workers flow to other open jobs instead of piling up.
  - `MAPE_GAS_HIRE_FLOOR = 0.7` — cash-poor sites (`hire = 0.35`, `bid ≈ 0.805`) still recruit
    locally (~16 Manhattan steps) while rich sites (`hire = 1.5`, `bid ≈ 1.15`) outbid them and
    reach slightly farther (~23 Manhattan steps).
- Bounded multi-source Dijkstra (`transportSpreadPrice`) settles only cells where `bid - cost > 0`
  (within ~16–23 Manhattan steps / ~11–16 diagonal Euclidean steps on meadow). Because bids are
  per-worker (~1.0), a 32-crew plant never steals workers across the map from a nearer mine.
- Stride: `MAPE_GAS_JOB_INTERVAL = 0.25` s (5 ticks), re-solved on the same tick whenever
  `mape.jobSlots` changes (added, unlocked, idled, exhausted, or removed sites).

### Rest pull (`mape.wfRestPull`)

- Seeded at settlements with `free = mapeFluidFreeSpace(i) > 0`:
  `bid = MAPE_GAS_REST_FLOOR + (1 - MAPE_GAS_REST_FLOOR) * (free / MAPE_POP_CAP)`
- Constants: `MAPE_GAS_REST_FLOOR = 0.45`, `MAPE_GAS_REST_COST = 0.025` per meadow step
  (18–40 step homeward gradient, zero on full towns so crowded overflows wait or found hamlets).
- Stride: `MAPE_GAS_REST_INTERVAL = 0.5` s (10 ticks), re-solved immediately when
  `mape.settleCount` changes.

### Walking-distance depletion, time tiring, and shift tiring

- **Movement depletion (`mapeGasAdvectFresh`).** For every accepted edge push `moved` across
  conductance `c`, fraction `1 - exp(-MAPE_GAS_WALK_TIRE * TRANSPORT_STEP_REF / c)`
  (`MAPE_GAS_WALK_TIRE = 0.22` per meadow step) converts `fresh -> depleted` on arrival.
  Remaining fresh share over any path is `exp(-0.22 * meadowSteps)`: forest (`c = 0.2`,
  2.5× cost) shrinks reach to `0.4×`; future roads (`c = 1.0`, 0.5× cost) double reach to `2×`.
  Companion wallets transfer the exact mass fraction via `mapeWalletHandOff`.
- **Off-town time tiring (`mapeGasTireOffTown`).** `MAPE_GAS_TIME_TIRE = 0.005` /s on
  non-settlement cells only, subordinate to walking cost so distance dominates and idle
  residents waiting in town stay fresh.
- **Active-crew shift tiring (`mapeGasSpendJobs`).** Consumes
  `min(fresh[idx], need) * MAPE_GAS_SHIFT_TIRE * dt` (`MAPE_GAS_SHIFT_TIRE = 0.08` /s, ~12.5 s
  mean shift), matching the per-worker shift semantics of `map-workers.js` so partial crews
  stay nonzero for `mapeStepMines`, `mapeStepFactories` and wage billing.

### Conserved workforce pool (`fresh + depleted === totalPop`)

- `mapeGasSyncPop` tracks per-cell `mape.pop` deltas (`mapePressure.popPrev`):
  - Births and placed towns add `+dp` to `wfFresh[i]`.
  - Famine decay, clamped industry pop, and erased towns withdraw `-dp` locally from `wfFresh`
    then `wfDepleted` (remitting companion wallets via `mapeWalletDrain`); any remaining deficit
    from away commuters trims proportionally across `wfDepleted` then `wfFresh`.
  - Migration (`mapeFluidMigrate`) is zero-sum on `pop`, so `popPrev` resyncs right after
    without teleporting in-flight commuters.
  - Hamlet founding (`mapeFluidSpawn`) banks wallets for `MAPE_WF_SPAWN` and restores
    `MAPE_WF_SPAWN + dp` to `wfFresh` on the new hamlet cell so total pool tracks `totalPop`.
- On switching from an inflated diffusion pool into `'gas'`, `mapeGasNormalizePool` rescales
  `wfFresh` and `wfDepleted` uniformly to `mape.totalPop` while keeping carried companion
  wallets on their exact cells (zero money movement). Switching across worker modes clears
  `mape.workforce` (and `wfRestPull` when crossing `'gas'`) so stale pressure cones never
  linger in `'diffusion'`.

## P.3 Cost & caching

- `mapePressureWalkMask` caches the walkability mask against `transport.gen` for live terrain.
- All scratch buffers (`walk`, `field`, `restField`, `popPrev`) stay preallocated inside
  `mapePressure` with zero per-tick allocations.
- Skipping the three per-tick Jacobi passes (`workforce`, `wfRestPull`, `wfDepleted`) while
  running bounded Dijkstra every 5 / 10 ticks makes `'gas'` faster than both `'diffusion'` and
  `'diff-gas'` (paired warmed 64×64 survey: `1.81` vs `2.52` / `2.59` ms/tick).

## P.4 Identity and food stay out

- Both `'diff-gas'` and `'gas'` remain density fields: no personal food bag, hunger, or road
  starvation (`engine-differences.md`). Companion wallets (`map-wallets.js`) ride the fresh
  and depleted pools in all three fluid modes (`mapeWorkerIsFluid()`).

## P.5 Measured gates (`experiments/mape_gas.test.js`)

- **Reach (flat meadow, `pop = 60`, `hire = 1.0`, 120 s, steady crew / 12):**
  `4: 12.5 · 6: 12.1 · 8: 10.6 · 10: 9.2 · 12: 6.0 · 14: 3.9 · 16: 2.5 · 18: 1.6 · 20: 1.0 · 24: 0.0`
  (monotone, 50% crew centered at 12 cells inside the 10..14 target, small tail to 20, zero by 22+).
- **Time invariance:** 100 s vs 300 s (and 600 s) steady crew identical; far cell (`d = 24`) stays `0`;
  `|sum(wfFresh + wfDepleted) - totalPop| < 0.05`.
- **Terrain & barriers:** forest shrinks reach vs meadow; `c = 1` road reaches ~2× farther; water
  wall completely blocks pull and walkers.
- **No global auction:** near mine (`d = 4`, 12 crew) stays staffed beside a larger far factory
  (`d = 10`, 32 crew).
- **Same-tick removal & quiet empty map:** zero pull with no jobs or towns; removed job drops
  `mape.workforce` on the exact tick.
- **Ledgers & switches:** money residual `< 1e-9`, goods `< 1e-7`, population `< 1e-3`, note
  drift `< 1e-9` across all 16 transfer combinations (`mape_matrix.test.js`) and mid-run switches
  across all four worker modes.
