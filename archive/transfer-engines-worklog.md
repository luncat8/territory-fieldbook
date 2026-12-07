# Transfer engines — decisions and plan

## 2026-12-06 — architecture decision and roadmap
- plan: `draft/transfer-engines.md` (new) + `plan-transfer-engines.md` (new)
- changed: `draft/transfer-engines.md` (plan) — approved design: three orthogonal transfer selectors (price/demand: diffusion | road graph; items: diffusion | particles; workers: particles | diffusion), queue intake as a facility attribute, one shared money kernel under all combinations, bare gold engine archived.
- changed: `plan-transfer-engines.md` (plan) — E.0 architecture (state fields, single mode-parametric tick), E.1..E.7 slices with gates (selector rework; kernel capability gates + gold archive; road-graph price from the Sites law; companion worker wallets; particle items; particle workers; combination matrix).
- changed: `plan-map-economy.md`, `plan-cell-b2-parity.md` (plan) — supersession pointers; `archive/20261206-engines-state-report.md` — decision addendum.
- validation: docs only; no code touched, repo gates not run.
- decisions: user-approved — defaults price=diffusion, items=diffusion, workers=particles (particles ports land in E.5/E.6, so selectors gate by availability until then); Catchment/Queue/Residents retire; Sites becomes the road-graph price mode and its shipment pool retires; wallet transport follows the workers selector; revenue capture follows the items selector (consumption billing vs admission split).
- pitfalls: Sites bundles price + transport in one engine — during E.1 it must be hidden, not deleted, until E.3 splits its price law from its shipment pool; `map-money-gold.js` is the kernel substrate, so "archive gold" removes the dispatch entry, never the file.
- next step suggestion: implement E.1 (selector state, dispatch rework, HUD pickers, Catchment/Queue/Residents removal).

## 2026-12-06 — E.1 selector state and shared dispatch
- plan: E.1; reviewed prior handoff against draft and ownership rules, no design correction needed.
- changed: `map-economy.js`, `map-diffusion.js`, `main.js` (feature) — independent validated transfer selectors, diffusion-only availability, one mode-parametric tick; no persisted transfer preferences.
- changed: `map-market-flow.js`, `map-market-demand.js` (removal) — Catchment/Queue routing retired; Residents-only movement removed from population/diffusion owners; Sites remains loaded, non-dispatched, with its reference price/hold math retained.
- changed: `map-intake.js` (move/feature), `map-kernels.js`, facility owners (feature) — per-facility queue duration, shared room law, conservative diffusion admission and metered household service; default unmetered, removed facilities clear their attribute.
- changed: HUD/actions/render/scenes (feature) — three segmented transfer pickers with notes, signed field legends, engine-independent layout replay; obsolete pressure toggle removed.
- changed: `experiments/` (test) — selector/no-op/queue gates; routing/resident probes migrated to signed demand and fresh pools; bundled-engine comparison and Sites runtime probes retired.
- changed: `code-index.md`, `units-and-scales.md`, `findings-pitfalls-skills.md` (docs) — current owners/scales and substrate-aware probe lesson.
- validation: L0 touched JS + `git diff --check` clean; 21 game gates pass (20 final regression commands plus sequential `mape_spread.js`); both frozen labs + shared tests 231/231 pass, unchanged.
- validation: selector test checks exact no-op snapshots, goods/population/money ledgers in survey + both layouts, full-gate source retention and facility lifetime; sequential live tick 1.88 ms (<2 ms standing gate).
- decisions: only diffusion is selectable on all three axes until their ports land; old delivery-speed expectations do not apply to signed-demand layouts. Bare gold dispatch intentionally stays for E.2.
- manual: HTTP preview on port 8080; automated DOM pause/replay/controls gates pass; no visual browser pass performed.
- next step suggestion: E.2 — replace money-engine string checks with kernel capabilities, archive bare-gold dispatch, run money residual gates and full regression suite.

## 2026-12-06 — E.2 shared money kernel and bare-gold archive
- plan: E.2; compliance fix on E.1: guarded `module.exports` in `map-intake.js` and trimmed blank lines in `hud-economy.js`.
- changed: `map-money-particle.js`, `map-money-gold.js`, `map-money.js`, `map-seed.js` (feature/fix) — replaced `mape.moneyEngine` string gates with `mapeKernelHasOwners` / `mapeKernelHasNotes` capability checks; synced `mape.money` immediately in `mapeGoldPlayer`.
- changed: `map-economy.js`, `map-money-gold.js`, `map-money.js`, `hud-economy.js` (removal) — removed `mape.moneyEngine`, bare-gold `mapeGoldFinishSetup`/`mapeGoldStep` entries, legacy stubs and HUD gold-engine fallback.
- changed: `experiments/mape_gold_seed.test.js` (removal); `experiments/mape_money.js`, `mape_particle_money.test.js`, `mape_transfers.test.js`, `dom_smoke.js`, `smoke.js` (test) — dropped `'gold'` leg, enforced `<= 1e-9` residual across boot/trade/120 s and kernel-only HUD ledger.
- changed: `code-index.md`, `findings-pitfalls-skills.md` (docs) — updated money ownership entries and recorded same-frame multi-slot trade pitfall.
- validation: L0 `node --check` + `git diff --check` clean; all 20 game gates pass (`mape_money.js` boot `1.6e-12`, 120 s `2.5e-12`, trade `1.4e-12`; `mape_particle_money.test.js` 17/17; sequential `mape_spread.js` 1.63 ms/tick < 2 ms); frozen labs untouched.
- decisions: capability helpers live on `map-money-particle.js` (`mapeKernelHasOwners`, `mapeKernelHasNotes`) and `map-money-gold.js` (`mapeGoldReady`) so substrate/seed/interface layers never read `mapeKernel` internals.
- pitfalls: `actionsSellAll` loops `mapeSell` across all cargo slots in one frame; `mapeGoldPlayer` must update `mape.money[idx]` immediately or later slots re-spend a drained town purse (`findings-pitfalls-skills.md`).
- next step suggestion: E.3 — port the Sites delivered-price law into the shared tick as `priceFlow: 'road'` and retire the Sites SoA shipment pool.

## 2026-12-06 — E.3 shared road-graph prices and Sites retirement
- plan: E.3; reviewed E.2 comment budgets, worklog placement and draft alignment; no compliance fixes needed.
- changed: `map-price-road.js`, `map-transport.js` (feature) — Sites stock scarcity law and preallocated multi-source graph bid propagation using harmonic terrain edge travel time; reserved speed 1 costs half a meadow step.
- changed: `map-diffusion.js`, `map-economy.js` (feature) — road availability, shared tick/warm dispatch, shared signed stock antidemand; CO2, item diffusion, intake, workers and money retain their shared paths.
- changed: `map-sites.js`, `index.html` (removal/wiring) — deleted Sites orders, SoA shipments, arrival/metabolism/step and margin-scan engine; loaded the price-only owner instead.
- changed: `map-factory-scan.js` (feature) — merged road net-buyer revenue and reachable delivered-input costs into the shared score, retaining terrain travel, forward-use reserves and disturbance weights.
- changed: HUD, selector/DOM/view tests, index/scales/plan/findings (feature/test/docs) — exposed Road graph, documented bid-vs-ask signs and graph units, retired diffusion-only selector assumptions.
- validation: L0 touched JS + `git diff --check` clean; 19 existing game/lab-probe scripts pass; expanded transfer tests 10/10 and money-kernel tests 17/17 pass (money run in two name-filtered batches); frozen lab sources unchanged.
- validation: road tests cover fast detours, water barriers, multiple buyers, reserved road speed, stock law/antidemand, removed buyers, idle-factory demand, scan margins/reserves, switch no-mass/no-clock effects, replay, CO2 equality and market trade; both layouts conserve goods/population/money through 120 s.
- decisions: delivered asks add haul, outward buyer bids subtract it; road signals rebuild each tick as max reachable net bid, then take the same local stock decrement as diffusion. No shipment pool or alternative siting dispatcher remains.
- manual: headless DOM covers Road graph selection and switch preservation; no visual browser pass performed. Existing sequential diffusion tick gate remains green at 1.40 ms (<2 ms).
- next step suggestion: E.4 — port mass-weighted companion wallets onto the diffusion workforce pools and validate wage/tax/worker-gold conservation.

## 2026-12-06 — E.4 companion wallets for diffusion workers
- plan: E.4; reviewed E.3 comment budgets and draft alignment; fixed a stale "Catchments" comment in `tuning.js`.
- changed: `map-wallets.js`, `index.html` (feature/wiring) — per-currency fresh/depleted wallets advected by `mapePushMoved` accepted edge moves (`map-kernels.js`), gas-mixed, tired, banked on rest/spawn, swept to wage remittance.
- changed: `map-fluid.js`, `map-money-gold.js`, `map-money-banks.js` (feature) — crewed wages and note wages prepay into site wallets split by fresh/depleted share; rest credits resident purses; towns tax resident purses only.
- changed: `map-money.js`, `map-money-particle.js`, `hud-economy.js` (feature) — totals, note drift, ledger views and the inspector include carried money.
- changed: `experiments/mape_wallets.test.js`, `experiments/mape_money.js` (test) — frame partition, crew split, resident-only tax, exact advect/mix, sweep and note drift; wage-flow check accepts wallet pay.
- validation: L2 — 17 game scripts pass; wallet 6/6, transfers 10/10, money kernel 17/17; 300 s residual ~1e-12, note drift ~1e-15.
- validation: `mape_spread.js` tick budget flaps around 2 ms both ways (E.4 1.99–2.14 ms, baseline 1.84–2.05 ms); wallet cost ~2% of profile.
- decisions: rest banks with no fee; day-one wallets start empty; wallets ride the diffusion workforce pools only, particle wallets wait for E.6.
- pitfalls: wallet banking/remit inside `mapeFluidStep` must write `mape.money`/`mapeMoney.pay` immediately; carried float (~40–65 g) lowers taxes ~15% (`findings-pitfalls-skills.md`).
- next step suggestion: E.5 — items by particles (`itemFlow: 'particles'`).

## 2026-12-06 — tick profile after E.4 (investigation, no code change)
- plan: E.4 aftermath; `archive/20261206-tick-profile-report.md` + `experiments/probe_tick_profile.js` (new probe, boot checksum matches the gate map).
- changed: `experiments/probe_tick_profile.js` (test) — nested exclusive-time tick profile; `code-index.md` (docs).
- validation: gate 1.66–1.83 ms here (2.15 under contention); profile: ~60% dense per-cell field work, ~20% money, wallet A/B 0.05–0.08 ms (2.5–4.5%); kernel bench s64_r4 0.65 → s256_r4 9.37 ms.
- decisions: budget pressure is the substrate, not E.4; biggest designed lever is E.6 before E.5 (fluid layer ~30% > item push ~13%); render-only flow recording (~5%) is the top no-rule cleanup.
- pitfalls: wrapper profiling must bench raw BEFORE installing wrappers — wrapping per-cell leaves (~17k calls/tick) triples the tick and reshapes shares; gate readings swing with machine contention (findings already note this).
- next step suggestion: E.6 — workers by particles (`workerFlow: 'particles'`), reordering ahead of E.5 for the larger tick saving; decide with user.

## 2026-12-06 — E.5 particle items
- plan: E.5 (taken before E.6: the parcel kernel was ready; E.6 still holds the larger tick saving); plan now has the per-combination money table and the shipped E.5 mapping.
- changed: `map-parcels.js`, `map-money-sales.js`, `index.html` (feature/wiring) — SoA parcel pool, depot launch, gradient climb with haul effort, doorstep handover, coalescing, food spoilage, parcel antidemand; admission settlement (haul → transport account, rest → owner or nearest town), shortfall billed as `owed`, 10 s drip.
- changed: `map-economy.js`, `map-diffusion.js`, `map-money-gold.js`, `map-money-particle.js`, `map-money-banks.js` (wiring) — selector mode, tick slot, no double billing, banked total + note drift include the transport account.
- changed: `map-intake.js` (fix) — towns never take iron; parcel room 8 s for unmetered buyers. `map-industry.js` — sawmill yard counts its unsold logs on the road.
- changed: `render-economy.js`, `hud-economy.js` (UI) — parcel dots, inspector loads, item note covers both modes.
- changed: `experiments/mape_parcels.test.js` (new), transfers/dom_smoke/map_views/forest (test) — particles now a valid item mode.
- validation: L2 — smoke, dom_smoke, map_views 81/0, transfers 10/10, wallets 6/6, money kernel 17/17, parcels 5/5, scenes, forest, spread (1.67 ms), transport/factory/forestry/farm/co2/population/fluid/diffusion_speed pass.
- results: survey 60–180 s diffusion → particles: coal 261 → 244, goods 189 → 308, food 2065 → 1966; tick 2.4 → 1.9 ms; residuals ≤ 1e-8 goods, ≤ 1e-11 money.
- decisions: no hard cash gate on demand (it cut survey coal to 52% — earning towns sit near zero purse between income drips); parcels deliver across the last edge because a buyer's own stock digs its demand cell below its neighbours.
- pitfalls: antidemand only on resting parcels let crawling loads stall on plateaus; merging only resting parcels filled the 6144 pool with food convoys; `mapeMoney.external` refreshes once per tick, so a mid-tick money check needs `mapeKernelWriteInterface()`.
- next step suggestion: E.6 — workers by particles (removes the fluid layer, ~30% of tick), then E.7 matrix.

## 2026-12-06 — E.6 minimal slice: workers by particles
- plan: E.6 minimal viable slice (user decision): substrate + basic lifecycle + dispatch running with money/wallets; founding, foraging, splits, identity panels and the population-on-particles rewrite defer to the rest of E.6.
- changed: `map-workers.js` (new), `index.html` (load after `map-wallets.js`) — SoA worker pool, walk-job → shift → walk-home → room, pull-gradient climb with slot-capped `shiftAt` admission, wage split with remainder into carried gold, rest-time banking to the home cell.
- changed: `map-economy.js` (wiring) — `workerFlow: ['diffusion','particles']`, prepare/reset/seed hooks, bank-and-reopen switch in `mapeSetTransfer`, finish-setup seeds walkers; `map-diffusion.js` tick dispatch `else if (particles) mapeWorkersStep(dt)`.
- changed: `map-money.js`, `map-money-gold.js` (money) — totals count `mapeWorkersCarried()`, `mapeGoldPayCrew` pays walkers when wallets are off; `map-population.js` industry capacity guard mode-independent; `map-industry.js` workforce stats sum both flows; `hud-economy.js` worker note.
- changed: `experiments/mape_transfers.test.js` (gate, now 12) — modes list + no-op skip, both-worker-modes conservation over 3 scenes with walker-bin invariant, wage lifecycle (staff → bill → carry → bank, exact residual); `dom_smoke.js`/`map_views.js` accept the pick and switch back.
- validation: transfers 12/12, smoke 0, dom_smoke 0, map_views 82/0, money 0, particle-money 17/17, wallets 6/6, parcels 5/5, scenes/forest/transport/factory/forestry/farm/co2/population/fluid/diffusion_speed pass, labs 108 + 109; spread correctness green — `check_tick_budget` fails on stashed baseline too (2.02 vs 2.0 budget, machine load).
- decisions: one walker per floor(pop) resident from all populated cells (cap 4096); diffusion companion wallets stay parked and counted so mode switches move no money and `switchKeptProgress` stays exact; population keeps its diffusion fields this slice.
- pitfalls: hand-typed `\t` in `write_file` produced literal escapes — `node --check` after every write; the switch must hook `mapeSetTransfer` or the mode flips with no seed; particle mode correctly disables `ui-flow` (no workforce advection arrows), so UI checks assert the disable.
- next step suggestion: rest of E.6 (founding, foraging, splits, identity panels, population ledger) or E.7 combination matrix, per user.

## 2026-12-06 — E.6 full: forage, founding, splits, population on particles
- plan: rest of E.6 — foraging, shelter founding, splits, identity panels, population-on-particles rewrite; full E.6 gate (worker-money conservation, population ledger, both-mode signature parity).
- changed: `map-forage.js` (new) — wild-food field: caps from meadow/shore/forest·biomass·(1−disturbed), water/desert/swamp 0; exp regrow + coarse response-diffusion every 4th tick; `Pick` = CappedPick → bag, massIn+transit.
- changed: `map-founding.js` (new) — shelter gather × settle value every 40 ticks (cooldown 600, spacing stamp 6, value/disturbed/pop/industry filters); Found rehomes sheltered walkers in reach up to capacity, eventsAdd+diary.
- changed: `map-workers.js` — 6-state life (forage on bag ≤ .5 climbing Score, shelter beyond reach 8), food bags (BAG 4, FILL .06/s from home pantry), hunger/starve 120 s (deaths bank gold, last resort), splits (45 s, needs ≥ .75, food ≥ 3, tired ≤ .3, wealth = pocket + home-purse share ≥ .5·unitScale, room cap), stats/diary for the watched walker, RebuildPop bins + publishes totalPop/popPeak.
- changed: `map-population.js` (particles early-return, FOOD use skipped), `map-economy.js` (forage/founding hooks, SetTransfer crossing recomposes transit), `map-diffusion.js` (worker dispatch + tick-end transit = parcels+bags), `map-parcels.js` (drop no longer wipes shared transit), `map-scenes.js` (pop-edit resyncs walkers), `hud-economy.js` (worker identity panel/top/watch, inspector loads), `render-economy.js` (walker dots), `index.html` (script order).
- changed: `experiments/mape_workers.test.js` (new gate, 8) — pop bins + all ledgers; splits with exact money/pop; capacity+pinned blocks; starvation conserves; forage mass ledger; founding rehome; both-mode signature parity; switch inertness.
- validation: L2 — workers 8/8, transfers 12/12, parcels 5/5, wallets 6/6, particle-money 17/17 (48/48 total); smoke 0, dom_smoke 0, map_views 82/0, population fixture clean; measured 120 s particles: goods −1.0e-8, money −4e-13, pop 0, transit−bag −3.6e-8 (bag-identity tolerance 1e-6).
- decisions: seeding mints day-one rations (massIn+transit) because pantry stock can't pre-fund a 4-food/worker buffer, so Disband destroys unspent rations instead of pouring them — toggle cycles are stock-neutral and `switchKeptProgress` stays exact; transit recomposed from live in-flight totals (parcelTotal+bagTotal) at tick end and after crossings, so neither engine can claim the shared field; founding reach uses the stamp's square metric (Euclidean edge sites silently no-op'd); setup preserves `workerFlow` (tests reset explicitly).
- pitfalls: `drainBags` at the home cell refills the pantry it drains (bags must park on a water cell — parcels haul any reachable surplus to money-backed demand, satFood does not gate it); setup-grown wildFood lingers in desert fixtures (clear the field); `mape.totalPop` went stale between rebuilds until RebuildPop published it per tick.
- next step suggestion: E.7 — 8-combination matrix + manual pass list.

## 2026-12-06 — E.7 combination matrix and close-out
- plan: E.7 — matrix gate over all eight transfer combinations, README pickers, headless passes of the manual list; review of E.1–6 compliance first.
- changed: `code-index.md` (review fix) — added the missing owner rows for `map-forage.js`/`map-founding.js` and the `mape_workers.test.js` gate entry (E.6 had shipped them unindexed); plus the new gate entry.
- changed: `experiments/mape_matrix.test.js` (new, 5 tests) — 8 combos × 120 s on scene 'a' with smoke invariants (money/goods/pop ledgers, note drift, finite prices, no NaN, transit identity, per-mode workforce conservation) and engine engagement markers (parcels launched vs transportWork, walker bins vs depleted pools); price-law routing (road ≠ diffusion demand); town place/remove per price mode (demand responds, intake law closes, road bid drops / diffusion demand decays); famine per worker mode (population ledger, founding quiet); mine-buyer cut per item mode (intake closure, buyer mask, frozen cut cell, demand dim, shipments redirect).
- changed: `README.md` — the three transfer pickers (price/items/workers).
- validation: matrix 5/5 (68 s); L2 — 53/53 node tests, smoke 0, dom_smoke 0, map_views 82/0, money/transport/factory/co2/diffusion_speed/forest/population/scenes/fluid/fluid_migration/forestry/farm pass; `mape_spread` tick budget flaps 2.09 vs 2.0 (machine load, fails on baseline too — documented since E.4).
- decisions: scenarios run on the survey — scene layouts pin households (`mape.fixedResidents`), so migration, famine decay and founding only live there; workforce conservation is per-mode (fluid pools are a generated field, particle bins are the exact population); the mine gate asserts per-law responses (intake closure, buyer mask, frozen cut cell, demand dim, redirect) rather than a mine-cell pile — diffusion demand decays for minutes after a cut and stock antidemand spreads buyer-less stock as a film, so a local pile is not the lawful observable.
- pitfalls: `world.settleValue` is computed at worldgen only (zero it to starve; terrain edits don't touch it); the fluid pull is a faded diffusion field, so its slope dies out and the walker wavefront stalls roughly 12 cells from town and unevenly inside that (tiring is not the cause — corrected 2026-12-07 in `engine-differences.md`); a big town's demand field monopolizes parcel climbs over a nearer factory; `mapeParcels.buyers` refreshes inside `mapeParcelStep` — read it a tick after the cut.
- next step suggestion: transfer-engines plan complete — user performs the visual manual pass (E.7 L2 list in `plan-transfer-engines.md`); next roadmap decision per `plan-gold-and-paper-money.md` M.10 Phase C.

## 2026-12-07 — worker reach, food scope, engine-differences doc
- plan: E.7 follow-up (user review); no code change.
- changed: `engine-differences.md` (new) — per-mode capability table, the "identity-bound features stay in particle modes" rule, and the measured shuttle-reach table.
- changed: `plan-transfer-engines.md` (E.4), `draft/workers-food.md`, `plan-worker-pressure.md` (new) — fluid-worker reach is an outcome, not a tunable; food/hunger is particle-only; pressure (delivered-value) pull plan for long reach.
- changed: `code-index.md`, `AGENTS.md`, `findings-pitfalls-skills.md` — doc index, standing read-before-"fix-a-gap" rule, reusable reach lesson.
- validation: probes only, no game code touched: flat-fixture distance sweep 4–24 cells for the shipped field and the pressure field; tiring (0 / 0.002 / 0.02) and walk speed (1× / 2× / 3.3×) A/Bs; paired survey A/B (2.36–2.50 → 2.84–2.96 ms/tick, ledgers exact); warm solve 0.14 ms.
- decisions: diffusion workers keep their single generated pool and its uneven ~12-cell shuttle; no rate tweak (measured as a non-fix); remote layouts use `workerFlow: 'particles'`. Long reach is a new engine (`plan-worker-pressure.md`), not a rebalance.
- pitfalls: tiring and speed do not cause the reach wall — the faded pull's flatness does; single-call timings mislead before JIT warmup (see findings).
- next step suggestion: review `plan-worker-pressure.md`; implement P.1–P.3 if approved, else proceed to M.10 Phase C.

## 2026-12-07 — P.1–P.3 pressure (gas) job pull, shipped as a mine overlay
- plan: P.1–P.3 of `plan-worker-pressure.md` — delivered-value job pull over the walk graph, 0.2 s stride, walk-cost slope; advection, tiring and speed untouched.
- changed: `map-pressure.js` (new) — walk mask, `transportSpreadPrice` solve, mine seed, overlay onto `mape.workforce`; `map-transport.js` — `transportSpreadPrice(field, off, cost, walk)` optional walk mask, one all-zero guard; `map-diffusion.js` — fade renamed `mapeStepWorkforceFade` and always runs, overlay called after it in fluid mode; `map-economy.js` reset hook; `index.html` load order; `code-index.md` owner row.
- validation: reach sweep flat fixture, d4–d24 = 111/109/108/107/105/46/42 s of 120 (shipped 37/3.7/34/44/45/0/0, non-monotone); full L1/L2 green — fluid, fluid_migration, wallets, transfers, workers, particle_money, matrix, parcels, scenes, map_views, dom_smoke, smoke; survey A/B same process t300/t600 build 5/4 → 9/5, staff share 0.63/0.61 → 0.55/0.58; cost 2.68/2.67 → 2.60/2.97 ms/tick (noise); `mape_spread` tick budget flaps on baseline too (2.04 shipped vs 2.32).
- decisions: **overlay, not replacement** — a global pressure pull makes staffing a winner-take-all auction (measured: mine fresh 0.00 at 120 s, build 19 of 32, two money fixtures lost); seeding mines only keeps factories on the shipped fade and is the one site the player asks to work at a distance. Mine seed is its full crew need while unfilled: seeding only the unmet remainder switched the pull off as the first wave tired (d16 42 s vs 105 s). Rest pull stays faded (P.3 option). `MAPE_WORK_SIGNAL` stays (the fade is still the baseline for every mode).
- pitfalls: a pressure source that is additive crew size competes globally, so the biggest crew wins every cell regardless of distance; `mapeFluidSpendAt` spends fresh into depleted, so "present" for the pull must be the fresh pool (counting depleted drops the pull exactly when the wave tires); a shared due-token clock starves the second call site in the same tick — give each field its own clock.
- next step suggestion: user visual pass on a remote mine; then M.10 Phase C per `plan-gold-and-paper-money.md`.

## 2026-12-07 — selectable Diff+gas hybrid + clean pure Gas worker engine
- plan: `plan-worker-pressure.md` P.0–P.5 — separate `diffusion` / `diff-gas` / `gas` / `particles` on `mape.workerFlow` (`Diffusion | Diff+gas | Gas | Particles`).
- review fix: previous task folded the mine pressure overlay into `'diffusion'` without a selector and left diary-style status text in `plan-worker-pressure.md`; restored pure `'diffusion'`, exposed `'diff-gas'`, rewrote `plan-worker-pressure.md` standalone.
- changed: `map-pressure.js` (feature) — added cached `walkGen` mask, `overlaySlots` same-tick check, and pure `mapeGasStep` (normalized urgency×hire job pull `0.05`/step every 0.25 s, rest pull `0.025`/step every 0.5 s, exponential per-step walking depletion `0.22`/meadow step, off-town time tire `0.005`/s, active-crew shift tire `0.08`/s, conserved `fresh + depleted === pop` sync).
- changed: `map-economy.js` (`MAPE_TRANSFER_MODES.workerFlow`, `mapeWorkerIsFluid`, mode-switch pool normalization + pull clear/warm), `map-diffusion.js` (4-way dispatch), `map-wallets.js` (`mapeWalletOn`, `mapeWalletDrain`), `map-workers.js` (fix: `mapeWorkersBankAll` `> 0` instead of `> MAPE_WORKER_EPS`, closing `-1.2e-9` disband dust leak), `map-population.js`, `map-fluid.js` (comment), `render-economy.js`, `hud-economy.js`, `hud-scenes.js`.
- changed: `experiments/mape_gas.test.js` (new gate, 8 tests), updated `dom_smoke.js`, `map_views.js`, `mape_transfers.test.js`, `mape_matrix.test.js` (16 combos + gas pool conservation), `mape_forestry.js`, plus `plan-worker-pressure.md`, `plan-transfer-engines.md`, `draft/transfer-engines.md`, `engine-differences.md`, `code-index.md`, `findings-pitfalls-skills.md`, `README.md`.
- validation: L0 all touched clean; L1/L2 all green — `mape_gas` 8/8, `mape_matrix` 5/5 (16 combos), `mape_transfers` 12/12, `mape_wallets` 6/6, `mape_parcels` 5/5, `mape_particle_money` 17/17, `mape_workers` 8/8 (61/61 node tests), `smoke` 0, `dom_smoke` 0, `map_views` 84/0, plus all 12 other `mape_*.js` standalone checks.
- numbers: paired warmed survey `ms/tick` — diffusion `2.52`, diff-gas `2.59`, **gas `1.81`**, particles `1.61`; gas pool `1.00×` (`1166`/`1173` at 120/300 s vs `7.0×`/`16.0×` diffusion); flat meadow steady crew (`pop=60`, `hire=1`, /12): `4:12.5 6:12.1 8:10.6 10:9.2 12:6.0 14:3.9 16:2.5 18:1.6 20:1.0 24:0.0` (identical at 120/300/600 s); scene B mines `3/3` (`197.9` vs `57.2` diff / `138.9` diff-gas).
- decisions: chose walking fresh depletion + conserved pool over road starvation (density fields carry no person/hunger per `engine-differences.md` & `draft/workers-food.md`); kept `diffusion` & `diff-gas` legacy pool intact so standing comparisons stay faithful; `gas` skips depleted diffusion pass, cutting tick cost ~30%.
- next step suggestion: visual pass comparing all four worker modes on Demand → workforce (fresh/depleted) in Survey and Test scene A/B; consider porting the conserved-pool + walking-tire lesson to `diffusion` only if legacy parity is no longer wanted.
