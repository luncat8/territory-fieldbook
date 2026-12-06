# units and scales

Rules for time, fields, rates and steps. Stability comes from the units: every update is a
bounded fraction of what it applies to, so 0.1 items and 1000 items behave identically and one
fixed rule per tick is always safe. Multipass splitting and simulation substeps are not
stability mechanisms and must not be reintroduced — a coefficient that needs them is scaled
wrong (see the audit in experiments/mape_diffusion_speed.js).

## time

- One sim tick = SIM_STEP_SEC = 0.05 s (main.js). Transfer ticks take a duration in seconds and advance
  whole canonical ticks; a final partial tick is never longer than the tick.
- Game speed multiplies tick count (CLOCK_RATES 0/1/2/4/16x), never dt.
- Every rate in the code is per sim-second: the per-tick amount is rate x dt with dt <= 0.05 s.

## fields

| field | unit | range |
| --- | --- | --- |
| goods (coal, iron, logs, goods, food) | items per cell | >= 0, bounded by the transfer budget |
| population | people per cell | 0..MAPE_POP_CAP (600) |
| signed demand, workforce pull, rest pull | gradient signal | sign + relative height only |
| CO2 | ppm | 0..100 |
| moisture, biomass, soil | fraction | 0..1 |

Signals never carry goods. Hauling reads them as a normalized gradient (each direction's share
is g·c / (Σg + ref)), so their magnitude scale is free.

## transport — a fraction of the sender's own stock

- A move takes a fraction of what the source cell holds: budget = stock x speed x dt, capped by
  MAPE_STEP_FRAC_MAX = 0.75 and by the stock that is actually there. A cell can never send more
  than it has, so the rule is identical for 0.1 or 1000 items, never goes negative, and needs no
  amount cap for stability.
- Shipped speeds are rates at c = 1 (cells/s): haul 3.6 and workforce flow/return 3.6. A move
  sends at most budget x max(c), so meadow (c = 0.5) runs at half these. Per-tick fractions
  stay under MAPE_STEP_FRAC_MAX. Food stock uses one quarter of the haul speed; price diffusion
  is unchanged. Road pricing changes only the demand field; items still follow their own
  transfer selector.

- Terrain speed is dimensionless: meadow 0.5, desert 0.4, forest 0.2, hills 0.1,
  swamp 0.05, water 0. Edge conductance is the harmonic mean of endpoint speeds;
  either blocked endpoint gives c = 0. Haul effort per unit scales as 1/c.
- Direction shares are g·c / (Σg + ref) with the unweighted gradient sum: a weighted sum would
  cancel c on uniformly slow ground, so swamp would haul nearly as fast as a road.
- Effective speeds are capped at 1 by normalizing the whole map when tuning pushes
  its maximum above 1. Roads and ships are deferred; the reserved maximum is twice
  meadow. Ordinary terrain tuning below the cap keeps its absolute scale.
- Road prices and factory scans use travel time in meadow steps (edge cost 0.5 / c).
  Road delivered ask = base value × reference stock / (stock + 1) + 0.08 × travel time.
  The road pull field is max(0, max over buyers of local stock price − 0.08 × travel time),
  rebuilt by multi-source graph search each tick, then decremented locally by the same
  stock × MAPE_STOCK_SIGNAL × dt antidemand as diffusion. No reachable buyer gives zero
  pull before antidemand; water blocks graph edges. CO2 demand still diffuses in either mode.
- Facility queues bound depot room by consumption rate x intake seconds; zero seconds means unmetered. CO2, hydrology
  and leachate do not use this speed map.

## parcels — particle items (`itemFlow: 'particles'`)

- Depot stock (stock of an item at a cell that does not buy it) launches one parcel per cell
  and item per tick: max(0.25 items, stock × the transport fraction above), food 0.5; a smaller
  remainder ships after 2 s idle. Launch needs a rising demand neighbor and a free pool slot
  (1.5 slots per cell); a full pool holds stock in its depot, never destroys it.
- A parcel climbs at MAPE_FLOW_SPEED × haul × c × rise / (rise + MAPE_GRAD_REF) cells/s along
  the steepest 4-neighbor edge (≤ 0.45 cells per tick, heading smoothed over 0.18 s): the same
  speed law as the push, so a parcel moves at the mean velocity of diffused stock. Food uses
  one quarter of the haul speed and loses 0.4%/s in transit.
- Haul effort = amount × distance / c × MAPE_WORKFORCE_PER_UNIT worker-seconds, priced at the
  local wage into the parcel's haul cost; all parcels take stock antidemand like cell stock.
- A buyer admits up to its queue limit, or 8 s of its own use when unmetered, on its cell or
  across the last edge from a neighbor.

## diffusion — one Jacobi pass per tick

- The update, exactly once per field per tick:

		next = cur + D * dt * Σ c_edge * (neighbour - cur)

- Explicit four-neighbour mixing is stable while mix <= 0.25 (convex weights). The design budget
  is D · max(c) · dt <= MAPE_MIX_MAX = 0.15, and it holds by construction: max(c) <= 1,
  dt <= 0.05 s and every shipped D <= 3 cells^2/s give mix <= 0.15. There is no runtime clamp and no pass count — a rate above
  the budget fails the audit instead of silently splitting into passes.
- Fades are keep = exp(-k * dt) in (0, 1) for any k >= 0: multiplicative, scale-free.
- Reach = sqrt(D / k) is an outcome of the two, never a cutoff. When D changes by a factor a,
  change k by the same factor and the reach is unchanged; only the transient slows.
- Legal coefficient range at the canonical tick: D in (0, 3] cells^2/s. Faster diffusion needs a
  smaller tick — never more passes.

### shipped rates at the canonical tick (mix/reach shown at c = 1)

| constant | D cells^2/s | mix | reach sqrt(D/k) |
| --- | --- | --- | --- |
| MAPE_DIFFUSE — signed demand, workforce pull | 1.8 | 0.09 | ~15 cells (k = MAPE_DECAY 0.008) |
| MAPE_CO2_DIFFUSE — CO2 stock | 0.9 | 0.045 | pairwise, no fade |
| MAPE_WF_DIFFUSE — fluid depleted pool | 0.875 | 0.044 | pools, no fade |

For land-bound fields, uniform terrain shrinks reach by sqrt(c); meadow therefore has ~0.707× the listed
reach and swamp ~0.224×. Shipped D and warm/response rates are unchanged.

Workforce/rest pulls reuse MAPE_DIFFUSE with their own fades (MAPE_WORK_DECAY 0.1 -> ~4 cells,
MAPE_WF_REST_DECAY 0.02 -> ~9 cells).

## gpu / cache target

- Flat Float32Arrays, structure of arrays: field[resolution * n + cell]. Neighbours come from
  grid-local edge conductance tables (`transport.condR` / `transport.condD`); terrain is a byte
  mask read once per cell.
- One pass per field per tick: read src, write dst, then swap. The JS code blits the slice back
  so buffer identities stay stable (demandView subarrays point into mape.demand); a GPU
  implementation swaps pointers instead.
- Diffusion/advection kernels have grid-sized loop counts: one dispatch per field. Road-price
  graph search is a CPU multi-source Dijkstra exception, reusing preallocated transport scratch;
  it carries signals only, never inventory.
- Inventory kernels use two update shapes: convex mix (diffusion) and fraction-of-stock
  transfer (advection). Both are local per-cell operations with fixed coefficients.

## capacity numbers

- MAPE_POP_CAP = 600 people per cell. MAPE_STORAGE_CAP = 96 storage sites — a site count, not a
  per-cell goods cap: goods per cell stay uncapped and safe because transport is fraction-based.
