# Transport select lab — plan

Standalone lab comparing the transfer designs in `draft.md` on one fixture. Every price solver
is run against every item placement, so a difference in the table is a difference in the engine
and not in the scenario.

Design source: `draft.md` in this folder. Standing data: `plan-transfer-engines.md`,
`plan-worker-pressure.md`, `units-and-scales.md`, `engine-differences.md`.

## T.1 Fixture

- **32 × 32 cells, torus.** Both axes wrap; every neighbour lookup goes through the shared table,
  distances are shortest-image, and no cell is a border. A `3 × 32` strip mode exists so the short
  axis can be checked for wrap; the race runs the 32 × 32 map only.
- Terrain is flat meadow, `c = 0.5` on every edge, so no solver wins on geography. In strip mode,
  the default separation follows the y axis so the wrapped x coordinates do not overlap.
- **Two facilities**, defaulting to 12 cells apart on the same row:
  - **Mine** at (6, 16) — consumes `gold`, makes `coal`.
  - **Gold works** at (18, 16) — consumes `coal`, makes `gold`.
- Either facility can be dragged to another cell and keeps its own depot, work speed and the
  products already made. There is no restart: the cell, depot and flight stock all stay, only the
  geography changes, and each owner re-routes what now has to reach a different cell — the held
  Dijkstra field is dropped and re-solved from the new buyer, the parcel headings are re-aimed, the
  truck lane is rebuilt and the trucks carry their current load onto it. The race snapshots the
  current map, positions and work speeds so every solver × placement uses the same scenario.
- **Clear products** empties the map: cells, both depots and every load in flight (landed back at its
  seller's gate), then restarts the clock. It is a new accounting epoch, not a reset: the products
  are removed rather than returned, so the lifetime counters restart with the clock and the books
  stay closed. Facility positions and work speeds stay. With no stock anywhere the pair starves — the
  works has no coal and the mine none of the gold its fuel needs — until the cycle is seeded again,
  so the control reports the cleared total and says so. It never grants stock to hide that: an empty
  map that still made product would be a leak wearing a button.
- Each facility's live work speed is independently adjustable from 0 to 2 items/s, default 1.
  Zero pauses production and closes its input gate; speed changes keep the current cycle and stocks.
- 12 and not 16, deliberately. At 16 the pair is exactly antipodal on a 32-ring: both routes round
  the torus are the same length, the price field is symmetric, and the haul splits in two. That
  measured the map's symmetry, not the engine — it cost the `cell` placement 0.40 → 0.56 items/s
  and the parcels 12.3 s → 17.1 s of flight time when fixed. The default `longSide` stays 12 and
  the fixture test checks that baseline; manual placement can intentionally explore antipodal sites.
- Both facilities: depot cap 24, safety floor 2, default conversion rate 1 item/s while input lasts,
  and 8 units of their own output at cycle start. Gold is a resource here, not a currency: one unit is
  interchangeable with one unit of coal at this layer.
- A facility offers only its **own output above the safety floor**. Its input is working stock and
  is never offered, so transport cannot ship away fuel already reserved for production.
- The pair is closed and coupled: neither side runs without the other's deliveries, so an engine
  that refuses one direction stalls both facilities instead of idling quietly.

## T.2 Selectors

Two orthogonal selectors; the solver and placement are fixed for a run, and switching either
starts a fresh run. Facility positions and work speeds change live so production and routing
response can be observed without discarding the cycle; only **Clear products** and the restart
button reset it.

### Price solvers (`solvers.js`)

| id | law |
|---|---|
| `diffusion` | buyer bid spreads by one Jacobi pass per tick and decays 0.03/s |
| `gas` | compressible density, conservative edge flux with a donor cap, density clip, uniform leak |
| `telegraph` | damped wave `∂²u/∂t² + γ∂u/∂t = c²∇²u`, one stencil pass, velocity buffer |
| `dijkstra` | delivered price: buyer bid discounted by haul cost, multi-source max-heap, held |
| `bellman` | soft-min `F ← m − log(Σw·e^(−β(F+c−m)))/β` with **normalized** weights (`Σw = 1`) |

By default, a solver reads stock only through the buyer bid. The optional live stock-feedback checkbox applies a local exponential price sink based on cell stock, depot inventory and parcels in flight (one capacity of stock gives a 1/s sink). It is experimental, does not change stock, and does not apply to unified placement or cargo on road trucks.
`dijkstra` holds its field between solves and recomputes instantly when demand vanishes; the time-stepping solvers retain and relax their fields. Bellman fades its exposed field when its source disappears. Parcels stop without an uphill edge; their heading only resolves ties.
`bellman` exposes `bid/(1 + cost)` so its field rises toward the buyer like every other price.

### Item placements (`placements.js`, `convoy.js`, `parcels.js`)

| id | where stock lives | move |
|---|---|---|
| `cell` | amount plane; separate price plane | gradient push up the price plane |
| `unified` | one plane: price **is** amount | gradient push **down** the stock, draining at the buyer |
| `depot` | depot books only, no map stock | direct depot-to-depot contract against the price gap |
| `parcels` | SoA parcel pool, fixed size | each load climbs the price plane, paid on admission |
| `road` | depot books only, no map stock | a fixed fleet hauls a known lane on a timetable |

The two map placements move with `map-kernels.js`'s share `g·c / (Σg + ref)`, every send
donor-bounded and receiver-room bounded, so they are conservative for any stock and any `dt`.
`depot`, `parcels` and `road` never put stock on a cell: contracts move it instantly, parcels
carry it, trucks haul it, and all three report the want a seller can still fill — a buyer whose
buyer with no room or a stopped work rate reports no bid.

`road` is the draft's "items delivered by roads graph" and the game's own direction
(`plan-transfer-engines.md` E.0, `priceFlow: 'road'`). Stock and matching are exactly the depot
design's; delivery is not. Each item runs `ROAD_FLEET` trucks of `ROAD_LOAD` units over the
12-cell lane at `ROAD_SPEED` × conductance, loaded at the seller's gate and emptied at the
buyer's. Throughput is therefore Little's law with a knob: fleet × load ÷ round trip —
3 × 4 ÷ 19.2 s = 0.625 items/s ceiling on this fixture, measured 0.477 at a 76 % load factor.
The fleet departs on a timetable (`slot = k × round trip ÷ fleet`), because three trucks that
leave the gate together deliver together: the platoon floods the buyer once per round trip and
starves it in between — measured 0.30 items/s with 86 s of stall in 180 s against 0.477 with 6 s.

## T.3 Measured result (180 s, one process, warmed: the rate is read over the last 120 s)

Coal items/s, averaged over the five solvers, with the spread across solvers in brackets. Gold
tracks coal within 0.02 everywhere. Full 25-pair table: `node bench.js [seconds]`.

| placement | coal/s | ms/tick | solver spread | mean flight | waste |
|---|---:|---:|---:|---:|---:|
| `depot` | **1.000** | 0.059 | 0.000 | — | 0.00 |
| `cell` | 0.586 | 0.057 | 0.037 | — | 0.00 |
| `road` | 0.477 | 0.057 | 0.000 | 9.6 s | 0.00 |
| `parcels` | 0.470 | 0.056 | 0.018 | 12.1 s | 0.00 |
| `unified` | 0.016 | 0.071 | 0.000 | — | 8.12 |

On the `cell` placement, per solver: `dijkstra` 0.597 (0.054 ms/tick) ≥ `bellman` 0.597 (0.159)
≈ `diffusion` 0.596 (0.019) > `telegraph` 0.578 (0.016) > `gas` 0.560 (0.039). On `depot`, `road`
and `unified` all five solvers return identical numbers — those designs only need a positive
price gap, so a better field buys them nothing.

What the numbers say, and what they do **not** say:

1. **`cell` is the fastest real transport at 0.59 items/s, a little over half of what each
   facility could convert.** Both directions share one map and each depot only releases what sits
   above its safety floor, so the two hauls compete for the same field. The pair is rate-limited by
   transport, which is the interesting regime: a faster engine shows up as throughput instead of
   being masked by an idle facility.
2. **`depot` always finishes at 180/180** because contracts move stock instantly and no mass
   crosses the map. It is a ceiling, not a competitor: it pays nothing for distance, so it is the
   answer to "what if transport were free".
3. **`unified` is an order of magnitude slower (0.016/s) and still falling**, and it is the only
   design that pays waste: 4.1 units of rot per item over 180 s against 3.6 delivered — 8.1 across
   the pair. T.7 has the mechanism; it is a structural failure, not a tuning problem.
4. **`parcels` lands at 0.470/s with 12.1 s mean flight** — the field walk, load by load, with the
   pool coalescing at the gate. **`road` lands at 0.477/s with 9.6 s mean flight**, which is exactly
   the one-way haul (12 cells ÷ 1.25 cells/s on meadow) and nothing else: no search, no wander.
   Two designs, the same throughput, but road's latency is the physical minimum and its result does
   not move when the solver changes.
5. **Haul work is nearly identical wherever stock really moves**: `cell` 5 181, `road` 4 006,
   `parcels` 3 416 effort units for 210 / 162 / 161 delivered units — about 25 units of work per
   delivered item on every design. Throughput differences come from *when* stock moves, not from
   how far: `road` pays for a schedule, `cell` pays for a corridor, `parcels` pays for a search.
6. **Conservation is exact everywhere**: worst residual 8.8e-13 over 25 pairs, against a 1e-6 gate.
7. **Cost**: 0.013–0.079 ms/tick for four of the five solvers; `bellman` is 0.16–0.17 ms/tick
   because it runs a four-neighbour soft-min per cell per tick, and it buys +0.001 items/s over
   `diffusion` on the placement that cares. All are far inside the lab's 2 ms budget.

## T.4 Architecture

Classic `<script>` tags, plain top-level globals, no modules, no build, `file://` works. Every file
carries the 2-line `// Owns:` header. One owner per file, no junk drawers.

| File | Owns |
|---|---|
| `grid.js` | torus size modes, wrapped neighbour table, edge conductance, shortest-image distance |
| `heap.js` | one preallocated binary min-heap, shared by `dijkstra` (and free for future solvers) |
| `trade.js` | fixture: facility coordinates, work rates, depots, gates, conversion, start state, per-run counters |
| `fields.js` | amount/price planes, the bounded gradient push, the flux read-out |
| `placements.js` | the five item placements and their moves |
| `solvers.js` | the five price solvers and the per-run solver state |
| `parcels.js` | the SoA parcel pool, launch, flight and admission |
| `convoy.js` | the road fleet: lane, timetable, load, haul and delivery |
| `runner.js` | run reset, tick order, the conservation residual |
| `render.js` | the two canvas maps, facility markers, parcel/truck dots, flow arrows |
| `app.js` | boot, frame clock, pickers, facility drag/work-speed controls, the clear control, readouts, the race table |
| `index.html`, `styles.css` | page shell and layout |
| `harness.test.js` | headless gates: conservation, liveness, cost, solver stability |
| `ui.test.js` | stub-DOM boot, pickers, stepping, race table |
| `probe.js` | headless probe: run one pair and print the planes, the rate windows, the residual |
| `bench.js` | headless benchmark: all solver × placement pairs, timed, as a markdown table |

### Tick order

```
gate        depots put output on cells / take input off; unified drains its buyer
solve       build the price plane the placement will read this tick
transport   push / contract / launch + fly / haul
produce     burn input, make output, on the same dt every engine paid for
```

`gate` runs before `solve` so a bid is computed on the stock that actually exists this tick, and
`produce` runs after `transport` so no engine gets to convert an item it has not delivered.

## T.5 Gates

`node --test` in this folder runs both suites.

- **Conservation**: `seeded + made − used − waste = in depots + on cells + in flight`, per item,
  residual `< 1e-6` on all 25 pairs (parcel loads and truck loads both count as in flight).
- **Liveness**: both items made above 6 in 60 s on every pair except `unified` (gate 0.5 there,
  with its own test stating the measured reason).
- **Steady state**: 180 s `cell` runs land in 0.15–1.0 items/s and stall less than 30 s.
- **Parcels**: pool below 90 % of capacity and non-empty at 60 s on every solver.
- **Depots**: every solver writes contracts with a positive margin.
- **Road**: the lane is the fixture's 12-cell haul, one fleet per item, mean flight equals the
  one-way travel time, and every solver delivers with a positive margin.
- **Unified**: after 60 s the plane covers more than 90 % of the map and still makes under 5 units —
  the homogenization T.7 describes, asserted so it cannot silently change.
- **Cost**: every pair under 2 ms/tick.
- **Solvers**: finite non-negative price fields on every cell; telegraph stable at γ ∈ {0.2, 1.2, 4};
  the soft-min β sweep monotone in throughput.
- **Scenario controls**: distinct facility coordinates and work rates conserve stock across all five
  placements; zero work speed closes input acceptance; live speed changes do not reset stored stock.
- **Move**: two live moves kept running for a further minute on every solver × placement conserve
  stock, keep their counters, and make and *burn* more than 5 units in both directions. Burnt input
  is the gate that catches a re-route that silently died (a held field or a lane still aimed at the
  old gate leaves stock sitting in depots while nothing is consumed).
- **Clear**: on every placement the returned total equals what was held (cells + depots + flight),
  everything is zero afterwards, the clock and the lifetime counters restart, the facilities do not
  move, the ledger still closes, and 10 s of starved running makes nothing and leaks nothing.
- **UI**: page ids match what `app.js` reads, script order, pickers built, pause/step, engine switch
  restarts, both map canvases drag facilities without overlap, a drop keeps the cycle's products and
  counters and resumes its running state, the clear control empties cells, depots and flight while
  the facilities stay put, work-speed sliders update the live sim, and the race table renders
  25 rows × 9 columns.

## T.6 Non-goals

- No money, owners, workers, wages or hunger. The pair trades by barter and the transport margin is
  reported as a number. Money is where the engines would stop being comparable: it would let a
  pricing bug look like an engine result. See `plan-transfer-engines.md` for the game-side rules.
- No terrain scenarios in the race (flat meadow only); terrain-dependent reach is the game's
  `map-transport.js` question, not this lab's.
- No bounded map. The draft asks for wrap and the torus is what removes the border artefact.
- No game code changes; nothing here is loaded by the game's `index.html`.
- The B2 labs stay frozen. Laws are copied (push share, gas flux, parcel motion), files are not.

## T.7 Why `unified` does not work (investigation)

The complaint was that the one-map placement is "not working or unstable". It is not unstable — it
is structurally unable to route, and it dies slowly rather than blowing up.

**Ruled out first.** No NaN, no negative stock, residual ~1e-14, and the 60 s total barely moves
when the tick is halved or doubled (1.79 / 1.72 / 1.62 units of coal at dt/2, dt, 2dt). There is
no stiff mode and no oscillation to damp. What is left is four structural facts:

1. **Stock used as its own potential spreads, it does not steer.** The share law releases a fixed
   share of a cell's stock per tick toward any lower neighbour — magnitude-blind, because
   `Σ(g·c)/Σg = c` on flat ground. So a pile flattens at the same rate whatever its slope, and
   within seconds the plane is a film: at 60 s coal covers 1019 of 1024 cells at ~0.003 each, peak
   0.0037 even at 600 s. The buyer's cell is pinned to the bottom, but a pin is one cell wide: it
   shapes its own ring and nothing beyond it. A `cell` placement does not have this problem
   because its corridor is drawn by the *price* field, which knows where the buyer is.
2. **Throughput follows the film level, and the film is thin.** The drain ring empties at about
   1.2/s × its own stock and is refilled only by the film's near-zero slope: 0.047 items/s in the
   second 10 s window, 0.016/s over the last 120 s of a 180 s run, and still falling.
3. **The draft's per-crossing rot compounds the winding.** `UNIFIED_LOSS` keeps 2 % of every cell
   crossing, and a film has no reason to take the short way: measured `moved` is ~95 crossings per
   delivered unit against 13 for `cell`. Eight crossings in ten are therefore booked as waste —
   4.1 units lost per item against 3.6 delivered in 180 s — so the plane leaks itself dry (0.66 units of
   coal left on the whole map at 600 s), the film thins further, and the rate falls with it. That
   is the "instability" on screen: a map whose maximum decays every second while the chain starves.
4. **The safety floor turns slow into stuck.** A depot only offers what sits above 2 units, so once
   a design is slower than production both depots sink to exactly 2.00 and the pair runs on
   residuals. Every unified run ends there.

**Two more findings that looked like instability but were not.** The solver picker changes nothing
because `placementBids()` returns false for unified, so `solverStep` returns before any solver
runs — the five rows are one run by construction (the placement note now says so). And the unified
gate fell through into the cell gate (a missing `return`), so the buyer took its input twice a
tick; removing it changes nothing measurable (1.720 vs 1.721 units in 60 s) — it was redundant,
not the cause.

**A fix that was tried and rejected.** The Darcy law — budget = `rate·dt·Σ g·c`, the physically
correct law for a plane whose potential is its own stock, so a pile keeps a slope instead of
dissolving — was implemented and measured: 180 s coal 3.61 → 2.39. The share law's magnitude-blind
release is what keeps a thin film moving at all. The law is not the problem.

**Why no local rule can be.** With one plane and local rules, news of the buyer travels only where
stock travels, so direction is whatever the stock's own shape implies — and a pile's own shape is
isotropic. Routing needs a field that knows the destination, which is the second plane this design
refuses. (A fixed funnel sunk around the buyer *would* work — and it is a precomputed Dijkstra
field, i.e. the `cell` design in different clothes. The experiment that proves it is one line:
replace `potential[i] = plane[i]` with `plane[i] − funnel[i]` and the film becomes a corridor.)

## T.8 Verdict — what to choose

| question | answer |
|---|---|
| fastest real transport here | **`cell`** — 0.586 items/s mean, 0.057 ms/tick |
| cheapest solver that gets the full throughput | **`diffusion`** — 0.596 at 0.019 ms/tick; `dijkstra` ties at 0.054, `bellman` at 0.159 |
| best second design | **`road`** — 0.477 items/s, 9.6 s flight (the physical minimum), solver-independent, throughput tunable by fleet size |
| keep for unit identity (money, settlement) | **`parcels`** — 0.470 items/s, 12.1 s, the only design where an item has an owner and an arrival time |
| ceiling only | **`depot`** — 1.000 items/s because transport is free; it is a yardstick, not a competitor |
| reject | **`unified`** — 0.016 items/s and falling; T.7 |

The solver choice only matters where a field does the hauling (`cell`, `parcels`: spreads of 0.037
and 0.018 items/s across solvers). Designs that match through the price map and then move stock
some other way (`depot`, `road`) are flat at 0.000 — for them the field is a yes/no market test,
and any of the five will do; `diffusion` is the cheap one.

For the game (`plan-transfer-engines.md`): keep `itemFlow: 'diffusion'` (this lab's `cell`) as the
default with the `diffusion` price law, keep `'particles'` where settlement needs identity, and
build `'road'` as the road-graph mode — it is the design that turns distance into a schedule
instead of into a search, and its ceiling formula (fleet × load ÷ round trip) is the one a player
can reason about.
