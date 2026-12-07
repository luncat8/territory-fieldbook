# Engine differences — what each transfer mode owns, and where it deliberately differs

The three transfer selectors (`mape.priceFlow`, `mape.itemFlow`, `mape.workerFlow`,
`plan-transfer-engines.md`) each pick a substrate for one thing: how price spreads, how items
move, how workers move. **The substrates are not interchangeable, and they are never required
to be 100 % identical.** A mechanism that needs per-person identity can exist only where
identity exists; adding it to the other mode is not "parity", it is cost without a player.

This document is the standing answer to "why do the engines differ here?", so nobody
re-implements a missing mechanism in a mode that cannot carry it.

| capability | items by diffusion (cell) | items by particles | workers: diffusion / diff+gas | workers: gas (pressure) | workers: particles |
|---|---|---|---|---|---|
| per-item cost basis carried while moving | no — decay is implicit in field fade | yes, per parcel | — | — | — |
| food bag, hunger, starvation death | — | — | **no** | **no** | **yes**, the only mode with a personal food fate |
| personal wallet carried between cells | — | — | companions on the pool, exact mass-weighted share (E.4) | companions on the pool, exact mass-weighted share | per-worker gold/notes on the particle (E.6) |
| worker identity, diary, wealth dot-plot | — | — | **no** — density field | **no** — density field | **yes** |
| workforce pool size | — | — | generated (`MAPE_WF_GEN = 0.05/s`) + recycled (`fresh + depleted` grows over time) | **conserved** (`fresh + depleted === totalPop`) | **conserved** (discrete walkers) |
| walking distance limit | — | — | faded pull (~4-cell decay); `diff+gas` adds mine pressure overlay; time tiring only | walk-graph pull + exponential per-step terrain depletion (`~10..14` cells, steady over time) | bag food / shelter reach |
| wage settlement | — | — | pool share, prepaid into the crew | pool share, prepaid into the crew | pool share, prepaid into the crew, then banked on rest |
| item revenue | consumption billing, coin streams climb the seller ask | paid at parcel admission, split haul/owner | follows `itemFlow` | follows `itemFlow` | follows `itemFlow` |
| rest | — | — | settlement absorbs depleted pool (faded rest pull) | settlement absorbs depleted pool (walk-graph rest pull) | room, shelter (free, slower) or forage |
| who can rest where | — | — | towns only | towns only | towns, shelters beyond reach, or foraging on the move |
| founding a hamlet | — | — | spawn on pooled depleted | spawn on pooled depleted | shelter gather → re-home walkers |

## The rule

- **Identity-bound mechanics live only in the particle modes.** Food bags, hunger, starvation,
  splits, wallets, watch lists and house ownership all need one persistent person or one
  persistent parcel. The cell modes hold stock and density; they cannot and must not grow a
  starvation timer just to match the lab.
- **Cell-mode food is a town-level fact.** In the cell engine workers eat where they live (the
  town's pantry), not on the road, and their starvation on the map is **not** modelled. A
  settlement's food security is its food cover; the missing individual fate is intentional and
  keeps the field cheap (one number per cell, not one life per person). Do not add remote
  starvation, food bags or death by hunger to the diffusion modes.
- **Different magnitudes are expected, equal invariants are required.** Both worker modes must
  pass the same ledger and conservation signature (goods, population, money, note drift) at
  their own magnitudes — that is `experiments/mape_workers.test.js`. Equal *numbers* between
  modes are never a gate.
- **Shared laws stay shared.** Prices, stock antidemand, intake room, CO2 and money are one
  law under every combination; only transport and the things that need identity differ.

## Where the modes visibly differ today (measured, not guessed)

All runs below are 120 s headless on the shipped gates' own fixtures; the flat fixture is one
town of 60 residents and one unlocked coal mine on meadow, founding and factory steps disabled.

**Walking reach.** The fluid field's job pull is a faded diffusion field
(`MAPE_DIFFUSE 1.8` cells²/s, `MAPE_WORK_DECAY 0.10` /s), so the pull is nearly flat far from
the town and the walker wavefront stalls out long before a distant mine:

| mine distance (cells) | seconds a fluid mine is staffed, of 120 |
|---|---|
| 4 | 37 |
| 6 | 4 |
| 8 | 34 |
| 10 | 44 |
| 12 | 45 |
| 16 | 0 |
| 20 | 0 |
| 24 | 0 |

- Tiring is **not** the cause. Setting `MAPE_WF_TIRE` to 0 still leaves a 14-cell mine unstaffed;
  at 0.002/s it is staffed 6 s. Only a real pressure-like pull reaches far jobs.
- Walking speed is **not** the fix either: 2× and 3.3× the shipped walk rate staff a 14-cell
  mine only 5–8 s of 120 and leave the mid-range erratic, because the flat pull gives the
  walker no sustained direction to follow.
- A **pure gas (`gas`) engine** (`plan-worker-pressure.md`) solves both job and rest pulls on
  the walk graph with normalized per-worker bids (`~1.0`), exponential per-step walking
  depletion (`MAPE_GAS_WALK_TIRE = 0.22` per meadow step), active-crew shift tiring
  (`0.08/s`), and a conserved `fresh + depleted === totalPop` pool. Flat meadow steady crew
  (`pop = 60`, `hire = 1.0`, out of 12): `4: 12.5 · 6: 12.1 · 8: 10.6 · 10: 9.2 · 12: 6.0 ·
  14: 3.9 · 16: 2.5 · 18: 1.6 · 20: 1.0 · 24: 0.0` — strictly monotone, invariant from 120 s
  to 600 s, centered at 12 cells (forest `0.4×`, road `2×`). The hybrid **`diff-gas`** mode
  keeps the faded baseline and overlays mine-only pressure (`cost = 0.03/step`), without
  normalizing headcount or pool generation.
- Particle workers do not have this limit at all: on scene `a` (120 s) particle workers mined
  1207 vs 197 for the fluid field, and staffed 5/5 mines evenly.
- Field measurement in the meantime: the fluid field staffs jobs out to about 12 cells, but
  **erratically** — the sweep is not monotone (6 cells staffed 4 s of 120, 12 cells 45 s), so
  there is no safe radius to place around. Mine sites beyond a town's near ring are either
  accepted as unreliable under diffusion workers, or the layout uses particle workers. The
  pressure plan (`plan-worker-pressure.md`) is the fix that makes it a gradient again.

**Food.** Particle workers carry a bag (4 items), refill it at home, forage wild food when the
bag runs low and starve only as a last resort. Fluid workers have no bag and no hunger: a town
eats from its pantry as stock cover (`MAPE_FOOD_COVER_SEC`), and a worker on the map never
dies of hunger. This asymmetry is by design.

## Placement of this rule in the plans

- `plan-transfer-engines.md` E.4 carries the diffusion-worker limit as a **measured
  consequence**, not a rule to tune away.
- `draft/workers-food.md` states that food bags, bazaar purchases and hunger are particle-worker
  features.
- New mechanisms go to the mode that can carry them; a "missing" mechanism in the other mode
  is closed here with a sentence, not with code.
