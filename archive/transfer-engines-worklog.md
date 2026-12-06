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
