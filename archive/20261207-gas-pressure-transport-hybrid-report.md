**What shipped** (`7d34daa`, `map-pressure.js`):

The job pull as **delivered value over the walk graph** — `transportSpreadPrice` at 0.03/meadow step, solved every 0.2 s and held. Reach on the flat fixture, staffed seconds of 120:

| cells | 4 | 6 | 8 | 12 | 16 | 20 | 24 |
|---|---|---|---|---|---|---|---|
| shipped | 37 | 3.7 | 34 | 45 | 0 | 0 | 0 |
| now | 111 | 109 | 108 | 107 | 105 | 46 | 42 |

Monotone, and d16 is 105 s against the plan's 60 s gate.

**One deviation from the plan, forced by measurement.** A single pressure field for *every* job makes staffing a global auction: a 32-crew plant out-bids every mine and workshop on the map. The survey ran on one plant — the mine held 0.00 fresh at 120 s, 19 of 32 factories sat building, and two money gates lost their fixtures. So the faded field stays the baseline (it's local, which is why near work survives) and the pressure field is seeded from **mines only** and overlaid, raising cells the fade can't reach. Mines seed their full crew need while unfilled — seeding only the remainder switched the pull off the moment the first wave tired (d16 42 s instead of 105 s).

Also, per P.3's allowed option, the rest pull keeps its shipped faded law.

**Gates:** L1/L2 all green — fluid, fluid_migration, wallets, transfers, workers, particle_money, matrix, parcels, scenes, map_views, dom_smoke, smoke. Cost 2.60–2.97 ms/tick vs 2.67–2.68 shipped (noise). Survey trade-off at 300–600 s is mild and honest: build 5/4 → 9/5, staff share 0.63/0.61 → 0.55/0.58. `mape_spread`'s tick budget flaps, but it flaps on the unmodified baseline too (2.04 vs 2.32 ms) — known machine-load issue.

**Documented:** worklog entry, plan status rewritten to the overlay shape, code-index owner row, and a findings entry ("a global pull is an auction; a local one is a queue").

Next up per the roadmap is M.10 Phase C (`draft/economy-money-bank.md`), though a visual pass on a remote mine would be worth doing first.