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
