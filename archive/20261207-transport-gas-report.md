Separated the hybrid pressure overlay into its own selectable mode and implemented a clean **pure gas** worker transfer engine under `Workers transfer: Diffusion | Diff+gas | Gas | Particles`.

### Root causes found (why commuting grew unboundedly)
Your hypothesis about the fresh/depleted model was right — inspecting `map-fluid.js` and the earlier `map-pressure.js` uncovered four compounding bugs:
1. **Unbounded pool inflation (`map-fluid.js`):** `mapeFluidGenerate` adds `pop × 0.05/s` fresh effort forever while `mapeFluidRest` also recycles 100% of `depleted` back into `fresh` with no sink. The pool grows linearly (`1×` pop → `7.0×` at 120 s → `16.0×` at 300 s), pushing effective walking reach outward over time (`d = 16` jumped from `0 s` at 120 s to `111.2 s` at 300 s).
2. **No movement-based tiring (`map-fluid.js`):** `mapeFluidTire` only applied uniform time decay (`0.02/s`, ≈ 45–65 meadow cells). Edge steps and terrain conductance from `mapePushUpGradient` were ignored, so idle townsfolk tired at the same rate as swamp commuters.
3. **Raw-headcount global auction (`map-pressure.js`):** Seeding `need × hire` (`8..32` workers) with `cost = 0.03/step` gave a 267–1067 cell horizon where a 32-crew plant outbid a 12-crew mine from across the map, and never subtracting present workers piled `248` workers onto a `12`-worker mine.
4. **Pre-read shift burn (`map-fluid.js`):** `MAPE_WF_SPEND = 1.0/s` (50× particle shift rate) burned fresh effort *before* `mapeStepMines`/`mapeStepFactories` read `mapeWorkPresent`, wiping out partial incoming crews.

Also fixed a pre-existing mode-switch dust leak discovered by the new test suite: `mapeWorkersBankAll` in `map-workers.js` checked `P.gold[w] > MAPE_WORKER_EPS` (`1e-6`), dropping sub-eps gold (`-1.2e-9`) when disbanding walkers on `particles → fluid` switches; changed to `> 0`.

### What changed
- **4-mode selector (`map-economy.js`, `hud-economy.js`, `map-diffusion.js`):**
  - `MAPE_TRANSFER_MODES.workerFlow = ['diffusion', 'diff-gas', 'gas', 'particles']` (`Diffusion | Diff+gas | Gas | Particles`).
  - Added `mapeWorkerIsFluid()` across `map-economy.js`, `map-wallets.js`, `map-population.js`, `render-economy.js`, `hud-economy.js`, and `hud-scenes.js` so all three density modes share companion wallets, HUD fresh/depleted readouts, and flow overlays.
  - Mode transitions (`mapeSetTransfer`) clear stale `workforce` / `wfRestPull` fields, normalize inflated diffusion pools to `totalPop` when entering `gas` without moving wallet gold, and warm pulls on switch.
- **Hybrid `diff-gas` (`map-pressure.js`):** Restored pure faded diffusion on `'diffusion'` and isolated the prior mine-only pressure overlay (`MAPE_PRESSURE_COST = 0.03`, `0.2 s` stride, same-tick invalidation on `mape.jobSlots` change) on `'diff-gas'`.
- **Pure `gas` engine (`map-pressure.js`, `map-wallets.js`):**
  - **Bounded per-worker job pull (`mape.workforce`):** `urgency × hireFactor` (`URGENCY_FLOOR = 0.2`, `HIRE_FLOOR = 0.7`, zero once `present >= need`) spread with `transportSpreadPrice` at `MAPE_GAS_JOB_COST = 0.05` / meadow step on a **0.25 s (5-tick) stride**, re-solved immediately when `mape.jobSlots` changes.
  - **Walk-graph rest pull (`mape.wfRestPull`):** `0.45 + 0.55 × (free / cap)` at `MAPE_GAS_REST_COST = 0.025` / meadow step on a **0.5 s (10-tick) stride**, re-solved immediately when `mape.settleCount` changes.
  - **Walking depletion instead of starvation:** Per `engine-differences.md` and `draft/workers-food.md`, personal food bags/starvation stay in `particles`. Every accepted edge step in `gas` converts `1 - exp(-0.22 × stepRef / c)` (`MAPE_GAS_WALK_TIRE = 0.22`) from `fresh` to `depleted` (carrying exact wallet shares via `mapeWalletHandOff`), plus weak off-town time tiring (`0.005/s`, idle town residents stay fresh) and active-crew shift tiring (`min(fresh, need) × 0.08/s`).
  - **Conserved pool (`fresh + depleted === totalPop`):** `mapeGasSyncPop` applies per-cell population deltas (remitting companion gold/notes on shrinkage via new `mapeWalletDrain`), resyncs across zero-sum migration, and reconciles hamlet spawns.
  - **CPU savings:** Skips all three per-tick Jacobi passes (`workforce`, `wfRestPull`, `wfDepleted`), caches the walkability mask against `transport.gen`, and solves bounded Dijkstra every 5 / 10 ticks with zero per-tick allocations.
- **Docs & standing plans updated:** Rewrote `plan-worker-pressure.md` (clean standalone spec for `diff-gas` + `gas`, removing diary status text); synced `plan-transfer-engines.md`, `draft/transfer-engines.md`, `engine-differences.md`, `code-index.md`, `findings-pitfalls-skills.md`, `archive/transfer-engines-worklog.md`, and `README.md`.

### Paired benchmark (same process, warmed)
**Flat meadow reach** (`pop = 60`, `hire = 1.0`, 120 s, steady crew / 12):
| Mode | d=4 | d=6 | d=8 | d=10 | d=12 | d=14 | d=16 | d=18 | d=20 | d=24 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `diffusion` | 12.7 | 11.9 | 11.8 | 11.8 | 5.5 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| `diff-gas` | 248.1 | 179.4 | 113.4 | 47.8 | 6.7 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| **`gas`** | **12.5** | **12.1** | **10.6** | **9.2** | **6.0** | **3.9** | **2.5** | **1.6** | **1.0** | **0.0** |

`gas` centers at 50% crew right at **12 cells**, tapers smoothly past 14 with zero past 20, stays identical at 100 s / 300 s / 600 s, shrinks on forest (`0.4×`), doubles on `c = 1` roads (`2×`), and stops completely at water.

**64×64 Survey & Test Scenes A/B:**
| Mode | Tick cost | Pool @120s / 300s | Survey mined @120s / 300s | Active fac @120s / 300s | Scene A (mines / mined) | Scene B (mines / mined) |
|---|---:|---:|---:|---:|---:|---:|
| `diffusion` | 2.52 ms/t | 7.00× / 15.95× | 241 / 536 | 15 / 26 | 1/5 (196.7) | 1/3 (57.2) |
| `diff-gas` | 2.59 ms/t | 7.00× / 15.97× | 251 / 501 | 14 / 26 | 2/5 (239.5) | 2/3 (138.9) |
| **`gas`** | **1.81 ms/t** | **1.00× / 1.00×** | 190 / 534 | 13 / 23 | 2/5 (189.7) | **3/3 (197.9)** |
| `particles` | 1.61 ms/t | 1.00× / 1.00× | 245 / 266 | 12 / 20 | 2/5 (1206.9) | 1/3 (716.2) |

### Validation
- **Syntax (L0):** `node --check` passed on all 16 modified/new JS files.
- **New gate (`experiments/mape_gas.test.js`):** 8/8 pass (monotone 10..14 reach & outer tail, time invariance & exact pool conservation, forest/road/water scaling, walking depletion & wallet conservation, near mine vs bigger far factory, empty map & same-tick job removal, `diffusion` vs `diff-gas` isolation, 120 s survey + 4-mode switch ledger invariance `< 1e-9`).
- **Existing test suites (updated for 4 worker modes / 16 combos):** 53/53 pass — `mape_matrix.test.js` (5/5, all 16 combinations including `gas` pool conservation), `mape_transfers.test.js` (12/12), `mape_wallets.test.js` (6/6), `mape_parcels.test.js` (5/5), `mape_particle_money.test.js` (17/17), `mape_workers.test.js` (8/8).
- **Standalone scripts:** 15/15 pass (`smoke`, `dom_smoke` verifying `Diffusion|Diff+gas|Gas|Particles`, `map_views` 84/0, `mape_fluid`, `mape_fluid_migration`, `mape_scenes`, `mape_forestry`, `mape_money`, `mape_population`, `mape_factory`, `mape_farm`, `mape_transport`, `mape_co2`, `mape_forest`, `mape_diffusion_speed`).

Note: browser visual check wasn't run headlessly (`index.html` `.ui-seg` already wraps via `inline-flex; flex-wrap: wrap`). Worth a quick live look comparing `Diffusion`, `Diff+gas`, and `Gas` under **Demand → workforce** in Survey and Test scenes A/B. All changes are uncommitted on `arena/6f4931f0-territory-fieldbook`.