## The hidden root cause: town founding has been dead since tick 0

Every run — including your log's — had **only the 2 initial towns alive**. The 205 "foundings" in your totals were all *firms*; `settlement.js` never placed a single town. Four stacked defects in the founding path:

1. **`FOUND_REACH = 0.25` was an absolute threshold inside the diffused rest/home price fields** — town emissions diffuse to ≥1.9 everywhere on the map, so "beyond town reach" was unreachable by 10–27×.
2. **The intent ramp was softened** (`goal = 1 − reach/limit`): intent only builds when reach < half the limit — the ambient killed it.
3. **The gather grid was wiped every pledge tick**, so settlers could never accumulate across rest cycles (plan: writes accumulate until founding; the cooldown gates *placement*).
4. **Eligibility demanded an empty home cell** — workers rest on firm/road cells, so eligible writers ≈ 0 (measured: 1 pledge call in 60k ticks).

This single deadlock explains your **factory flooding around towns** (firms anchor on idle peaks near the only towns), the thin demand geography, and the weak rest/ration loop.

**Fix** (`settlement.js`): `FOUND_REACH` is now a 0.4 share of the *smoothed peak town-field reach* (scale-free, self-limiting as the network densifies), binary intent ramp per plan, writes accumulate per rest episode until founding, workers pledge wherever they rest. **Towns: 2 → 13 by 60–112k**, founded at firm frontiers. A workforce-emission rescale I tried first was **reverted** — it descaled the walk-home knee/dock calibration (−14% shift throughput, 3 test pins broke); the relative threshold made it unnecessary.

## Your log's pathologies, verified at 113k ticks (74/74 tests green)

| Pathology (your log) | Now |
|---|---|
| Wage-claim debt spiral (5736 written down, owed 515) | **47.6 written down, owed 66** — claims ceiling + input trade credit + insolvency closure |
| Abandoned/stuck cargo (8485 written down, pool wedge) | **1410** — underwater abandonment + claim-financed delivery |
| Factory flooding (166 factories) | **12 factories, 83 mines**, spaced, staked founders |
| 392 idle workers | **idle 0**, labor worked +22% |
| Spoiled food/wood (1135 + 172) | **food spoil 0**, wood spoil 881 (wood: −22%) |
| Coal ask 1.45 vs bid 6.00 | asks 0.27 vs bids 0.19, deliveries +37%, goods eaten ×1.9 |
| 17068 loan refusals | **1499** (bank winding down, see below) |
| 69% wallet hoarding | wallets 60% / towns 38% (improved, not solved) |

Gold conserved (err 2.3e-9), births 488/deaths 0, founding active all run.

## Remaining residuals (honest)

- **Bank equity winds to ~0** (90 small defaults ≈ 5.5 of 6.0 initial written off). This is the *designed* loss sink (plan M.4: write-offs hit loan assets; redemption suspends credit when the reserve empties) — the economy continues on founder stakes, trade credit and retained earnings. Note: claims outrank loans in the owner waterfall, so lending to a claim-carrying owner is structurally doomed; the new bank guard blocks the worst of it.
- **Wallet hoarding** is the plan's structural equilibrium: worker drains are rest fees + rations only (comfort purchases are town-side). More towns = shorter rest walks, which is the lever now working.

Work is committed per-file (14 commits, pushed), probes in `experiments/probe_*.js`, worklog updated. Worth a browser playtest next; the one further candidate I'd flag is capping mine founding to visible coal demand to cut the coal surplus (spoil 1886).