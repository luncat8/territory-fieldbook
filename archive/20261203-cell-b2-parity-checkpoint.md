# C.2 handoff evidence

Historical checkpoint retained from the C.2 handoff; subsequent validation is in `archive/cell-b2-parity-worklog.md`.

## Implementation checkpoint — 2026-12-03

C.2 engine/UI work is implemented and its six focused regressions pass. **The full lab is not green yet:** `node --test` reports **74 pass / 6 fail / 80 total** (68/74 original checks plus 6/6 new checks; baseline was 49/74). No existing assertion or throughput threshold was relaxed. C.3 and C.4 are still unimplemented; full nominal-scale equivalence and L2 visual validation remain outstanding.

### Changes and fixture diagnoses

- Gold mines now buy/advertise/consume wood. Reference reset records 0.6 bootstrap wood per mine in `harvest.seededWood`; interactive placement gets none. Consuming wood expenses its cost, removes its proportional `paid` fraction and records disposal/usage. The wage helper follows labor's new recipe index.
- Optional Monastery gardens reserve legal fertile plots using `LandFirms.plotOwner`, produce seasonal noncommercial food, and distribute continuous local free rations to nearby needy town households before starvation updates. They reserve land rather than stamping industrial wasteland. Erasing releases plots; food already grown remains physical stock. This is an aggregate-cell household-gathering adaptation, not particle worker identities or a new transport mode.
- Garden tools, actor badges/markers, diagnostic labels and UI smoke coverage are wired. The continuous transport kernel, flow arrows, payment streams and companion advection are unchanged. No particle-lab files were changed.
- Synthetic behavioral scenarios that assumed placement funding now call explicit `scenarioTown` helpers (the same recorded gold/store endowment as reset). These are opt-in test fixtures, never production placement hooks. Synthetic gold wage scenarios explicitly supply recorded bootstrap timber. Editor/conservation and intentionally broke-town scenarios retain raw `setActor` calls.
- Diagnosed placement-funding failures: isolated residents were being evicted from broke towns; commodity-price/arrival/seam tests had zero taxpayer cash and hence zero bids; sawmill/farm scenarios had no funded commodity buyer; tax/appeal/vacancy/wealth-class scenarios had zero savings, making tax comparisons or eviction wallets degenerate. Explicit endowments resolve those assumptions without restoring click-to-mint behavior. The new wood requirement also explains the wage-split fixture's otherwise empty shift and NaN per-worker result.
- Reference-map wood production and the mined-gold inflation comparison now pass after adding mine timber demand. The new regressions separately check wood cutoff/restart, commercial timber billing, bootstrap-only seeding, free garden food with paid stock preserved, plot release, and repeated zero-money town/garden edits (1e-11 gold tolerance).

### Six remaining original failures (assertions preserved)

| Check | Diagnostic observation after explicit scenario funding |
|---|---|
| Mixed wild forage / commercial farm billing (`farms.test.js`) | Farm never hires or claims plots. At 25s food bid ~0.194 at farm versus scaled farm gate ~0.517, with abundant free forage supplying the town. Diagnose commercial startup/demand before changing any fixture beyond its funding. |
| Factory / mine / town profits (`simulation.test.js`) | At 45s factory profit ~0.0119 versus >0.05 assertion, mine ~0.000018 versus >0.005, town ~0.253, population ~12.17. Wages and trade are positive. |
| Supplied town vs rival (`simulation.test.js`) | At 40s goods ~11.97 passes >5; population ~12.70 vs rival ~10, below the required +6 contrast. Food sat=1 and no starvation. |
| Anti-siphon wage capture (`worker-money.test.js`) | Supplied-town gold gain ~0.928 vs required ~0.962 (30% of ~3.205 mined); idle bystander gain only ~0.000378. Wage stream remains negligible. |
| Worker/town pool balance (`worker-money.test.js`) | Active-factory workload ~0.03765 vs >0.05, idle=0; active/idle pool ~0.400/0.153, town/quiet ~0.336/0.215. |
| Full healthy / shrinking town appeal (`worker-money.test.js`) | Full home bid ~2.963 vs dying ~0.778 (required contrast >5×). Unsupplied shrinking town still gets a spare-capacity comfort lift; inspect `restComfort` against the draft before altering the check. |

Before assuming C.1 complete, examine the still-fixed experimental `fieldKnee`, nominal floors/home-field units, and the fact that `surplusCool` is in `townRestTax` but not `townEffectiveMult` (used by ongoing living-tax collection). These are investigation leads, not verified fixes.

### L2 click-through (not performed)

1. Open `prototype/price-model-b2/index.html`, select Wood, Labor and Gold in turn; step/run the reference map and confirm smooth two-way flows and nonzero sawmill production.
2. Place a gold mine interactively: no free timber or cash should appear. Supply real timber and workers and verify extraction starts; remove delivery and let the stock run out.
3. Place Garden on fertile empty land, inspect its surrounding reserved plots, and run through the six-second growing season. Nearby broke households should receive free food without commercial food bills. Erase it and check the plots become available again while existing food remains.
4. Place/erase towns and check seeded gold does not change. Check all resource-view arrows still respond immediately and continuously.
5. Repeat wrap/bounded topology switching, inspect garden markers/tooltips, and copy diagnostics to confirm the new actor does not break rendering.
6. Monetary reset presets and bank/credit toggles await C.4; their side-by-side visual validation cannot yet be claimed.
