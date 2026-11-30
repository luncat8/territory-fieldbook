# Particle Transfer B2: pool saturation investigation

No browser code, visuals, simulation rules or default capacities changed. The new probe is headless and observational; its capacity override changes only the in-memory source used by that experiment.

## Reproduction

From the repository root:

```sh
(cd prototype/particle-transfer-b2 && node --test)
node experiments/particle_pool.js 100000
node experiments/particle_pool.js 100000 4096
node experiments/particle_pool.js --repro
```

Validation: **84/84 tests pass**, including the closed-economy 12-order redenomination test. Both long probes use the default open economy, credit notes off, and run for 100,000 ticks (27:46.7 simulated time). The baseline reproduces the previous worklog's result exactly at the reported precision.

Evidence: `20261130-particle-pool-{2048,4096,stall}.jsonl` alongside this report. Tick samples are every 20,000 ticks; emission counters and end-of-tick full occupancy are accumulated every tick. `stopped` means zero heading, not measured displacement; `maxNoMoveTicks` independently measures unchanged coordinates. Capacity experiments are deterministic single trajectories, not statistical estimates.

## What the headline missed

| Metric at tick 100,000 | Default 2,048 slots | Experimental 4,096 slots |
|---|---:|---:|
| Workers / births / deaths | 512 / 488 / 0 | 512 / 488 / 0 |
| Goods-pool occupancy | 2,048 | 1,909 |
| First end-of-tick full occupancy | 29,255 | Never |
| Ticks ending full | 20,559 | 0 |
| Bank equity, g | 16.8148 | 15.7153 |
| Cumulative bank defaults | 23 | 23 |
| Gold error, g | 2.605e-9 | 2.609e-9 |
| Food produced, u | 11,686.45 | 15,845.59 |
| Food consumed, u | 4,977.08 | 5,015.22 |
| Food spoiled, u | 6,582.69 | 10,407.49 |
| Comfort goods consumed, u | 1,478.00 | 1,346.34 |
| Wood lost specifically to full-pool emit rejection, u | 86.15 | 0 |

- **512 workers is a separate, explicit demographic cap**, not evidence that the goods pool broke births. With 24 seeds, 488 births and no deaths, 512 is expected; a full worker pool deliberately refuses splits without dividing the parent wallet or food.
- **Positive bank equity does not mean zero defaults.** There are 23 cumulative defaults by 100k. The short default-health test's zero-default gate is at 7,200 ticks, not at 100k.
- **The pool is not merely packed with permanently stopped cargo.** At the final default snapshot, coal occupies 770 slots, comfort goods 1,005, food 263 and wood 10. Only 432/2,048 have zero headings; 1,616 have nonzero headings. Only 11 parcels are below `SPAWN_DUST`, so tiny remnants are not the dominant slot consumer at that snapshot. Nonzero heading is not proof of useful delivery progress.
- **Food spoilage is not failed emission at a full pool in these runs.** There are zero rejected food emissions. `stepSpawn()` checks capacity before removing a batch from its depot. `spoiled` combines in-transit decay, abandonment, disposal on facility removal and rounding residues, as well as failed emits. Direct harvest emission does lose wood when slots are full (334 rejected bundles). The existing diagnostic's blanket “production spoils at emit” explanation is too broad.
- **Doubling slots is not a demonstrated economic fix.** It removes full occupancy on this trajectory and eliminates rejected wood emissions, but food consumption improves only 0.77%, food spoilage rises 58.10%, and comfort-goods consumption falls 8.91%. Capacity changes alter subsequent founding and production decisions, so these are whole-run outcomes, not isolated throughput estimates. More capacity permits more excess production without solving demand matching.

## Confirmed timeout loophole

`--repro` isolates the goods subsystem with one coal shipment at a town:

- Stock 0.5 u, capacity 1 u, bid 1 g/u, purse 0.001 g, shipment 0.15 u at zero ask.
- `stepMove()` sees positive cash and available stock room, marks it arriving and resets `waitTicks` to zero.
- `admitKind()` rejects the 0.001 u partial purchase because stock is already positive and the purchase is below `SPAWN_DUST = 0.006`.
- After **5,000 goods-update iterations**, shipment amount remains 0.15 u, deliveries remain zero and `waitTicks` remains zero. The usual 720-tick coal abandonment deadline never applies while this condition persists.

This is a real disagreement between admission eligibility and admission execution. It is not proof that all saturated slots share this cause, or that a town's cash stays fixed under the full canonical tick. The reproduction intentionally holds other subsystems still to expose the mechanism.

A second reset deserves a focused regression before a fix: `moveParticle()` resets the wait clock even if `steering.advance()` returns false, and a failed attempt leaves the previous heading intact. In the 4,096-slot run, three wood parcels at the final sample had not changed coordinates for over 720 ticks; the maximum was 2,454 ticks despite every wood wait clock being zero. The current timer measures neither uninterrupted immobility nor time since successful admission reliably. The precise blocked-movement geometry has not been isolated here.

## Recommended next change

1. Add regressions for the sub-dust cash rejection and a failed steering advance. Make the timeout track **actual progress**: attempted admission or attempted movement alone must not renew it. Preserve proportional cost/write-down accounting and reset the clock on real movement or accepted cargo, without imposing an arbitrary total shipment lifetime on slow valid routes.
2. Re-run the cap census and conservation/redenomination tests. Quantify how much occupancy this repair actually releases before calling it the main bottleneck fix.
3. If pressure remains, measure dispatch fairness (current order is coal → goods → food → wood) and completed deliveries per slot-second. Food oversupply/demand matching is a separate target; increasing global capacity or restoring generalized in-flight `outputHeld` is not justified by these results. The previous worklog already documents that the latter violated the intended depot scope and disturbed scale invariance.

No gameplay changes are bundled into this investigation. The focused timeout fix is the smallest evidence-backed follow-up; broader transport or farm tuning should wait for its measured effect.
