# Transport select lab — plan

Standalone lab comparing the transfer designs in `draft.md` on one fixture. Every price solver
is run against every item placement, so a difference in the table is a difference in the engine
and not in the scenario.

Design source: `draft.md` in this folder. Standing data: `plan-transfer-engines.md`,
`plan-worker-pressure.md`, `units-and-scales.md`, `engine-differences.md`.

## Transport loss map

A deterministic, periodic three-octave value-noise plane is independent of the flat terrain.
Each topology builds the same shape and normalizes it to 0..1 once; `gridLossSet(max)` then
rescales that shape (never rescaled in place, so it is idempotent) to 1×–max×, holding the raw
plane beside the scaled one. The slider sets `max` from 2 to 20 and defaults to 10; every change
is a live map edit (`runSetLoss`): stock, depots and the clock keep going and the held price fields
are dropped so the next solve reads the new ground. The map is drawn on the live ceiling.

Moving one cell loses `1 − exp(−LOSS_RATE × mean endpoint multiplier)` of cargo, with
`LOSS_RATE = 0.001`: **on the default 8× map a 12-cell haul keeps 94 % of its load at 1×, 82 % at
8× and 52 % at 20×** (mean multiplier on the fixture row: 2.2 / 4.0 / 6.2). Partial parcel and
truck movement uses the corresponding fractional distance, so a fine gradient costs the same per
cell as a coarse one — a delivered unit pays the loss of each cell it crosses, however many ticks a
cell takes. The charge is per edge crossed, which is why the slider has to be strong to matter:
at 0.1 %/cell (the seeded first version) a 12-cell trip cost 3 % at 10×, and the map barely moved
the price field, the route or the throughput. At `LOSS_RATE = 0.01` a 20× map halved the haul and
stalled the pair; 0.001 is the setting where the top of the slider still trades (T.10).

Cell and unified pushes, parcels and the road fleet book the lost stock as waste. Unified also
retains its original 2 % loss. Instant depot contracts have no physical path and are exempt.

Prices are an experimental transport signal, not a monetary valuation of that exact loss rate:
diffusion, gas and telegraph scale local leak by the multiplier; Bellman scales step cost and
Dijkstra discounts exponentially per edge, which keeps a nonzero gradient over long or expensive
routes. Unified has no price solver. Two things about that signal, measured in T.10:

- **The field's height reacts strongly** — mean absolute change against a flat map at 10× is
  +72 % (diffusion), +75 % (gas), +75 % (telegraph), +57 % (dijkstra), +34 % (bellman); at 20×
  it is 80 % or more for four of the five.
- **The field's route reacts almost not at all on this map.** The steepest-ascent direction from
  the mine changes on 17–19 % of cells (diffusion, gas, telegraph), 52–53 % (dijkstra, largest of
  all) and 29–34 % (bellman) — and yet every ascent still walks the straight row. T.10 has the
  mechanism: on this shape the straight road is also the cheapest road, at every setting.

The benchmark on the default 10× map (`node bench.js 180`, rate over the last 120 s):

| placement | coal/s | ms/tick | solver spread | waste |
|---|---:|---:|---:|---:|
| `depot` | **1.000** | 0.153 | 0.000 | 0.00 |
| `cell` | 0.362 | 0.154 | 0.031 | 5.6–6.0 |
| `parcels` | 0.352 | 0.145 | 0.015 | 4.3–4.4 |
| `road` | 0.335 | 0.152 | 0.000 | 5.0 |
| `unified` | 0.013 | 0.156 | 0.000 | 8.7 |

On `cell` at 10×: `diffusion` 0.376 ≥ `telegraph` 0.371 > `gas` 0.361 ≈ `bellman` 0.356 >
`dijkstra` 0.346. The slider, `cell` under `diffusion` (180 s means, the same runs as the 2×/5×/10×
columns of `node bench.js`): 0.497 at 2×, 0.448 at 5×, 0.376 at 10×, 0.268 at 20×. Five-minute
windows show the staircase and the floor: 0.53 / 0.50 / 0.45 / 0.40 at 2×, 0.49 / 0.39 / 0.29 / 0.22
at 10×, 0.43 / 0.28 / 0.17 / 0.10 at 20× — and a flat 1× map still reads 0.52 / 0.43 / 0.35 / 0.28,
because a closed two-depot cycle queues stock above its safety floor over any distance (T.10). The
all-range table (every solver × placement, 1× / 5× / 10× / 20×) is
`node experiments/transport-loss-range.js`: `cell` 0.534 / 0.480 / 0.420 / 0.322 under diffusion
and 0.534 / 0.473 / 0.381 / 0.290 under dijkstra, `parcels` 0.463 / 0.434 / 0.400 / 0.338,
`road` 0.444 / 0.412 / 0.376 / 0.311, `depot` 1.000 throughout, `unified` 0.017 / 0.016 / 0.015 /
0.014.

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
starts a fresh run. A third control, **Price field rate**, strides the *solve* only (every 1st, 2nd,
4th or 8th tick) while transport keeps every tick — the knob behind T.9, there to watch a held field
lag rather than to ship. Facility positions and work speeds change live so production and routing
response can be observed without discarding the cycle; only **Clear products** and the restart
button reset it.

### Price solvers (`solvers.js`)

| id | law |
|---|---|
| `diffusion` | buyer bid spreads by one Jacobi pass per tick and decays 0.03/s |
| `gas` | compressible density, conservative edge flux with a donor cap, density clip, uniform leak |
| `dijkstra` | delivered price: buyer bid discounted by haul cost, multi-source max-heap, held until an input moves |
| `bellman` | soft-min `F ← m − log(Σw·e^(−β(F+c−m)))/β` with **normalized** weights (`Σw = 1`) |
| `telegraph` | damped wave `∂²u/∂t² + γ∂u/∂t = c²∇²u`, one stencil pass, velocity buffer |

`telegraph` is listed and raced last on purpose: it is the only solver whose field rings (T.9 measures
18 up-down reversals on the corridor against 0 for `dijkstra`), so it reads as the odd one out when
it sits in the middle of a list of four settling laws.

By default, a solver reads stock only through the buyer bid. The optional live stock-feedback
checkbox applies a local price sink based on cell stock, depot inventory and parcels in flight, and it
does not change stock. It is experimental, and it is one experiment with two laws, because a sink is
not the same operation on a field that persists between ticks and on one that is rebuilt from scratch:

| field family | solvers | what the sink is |
|---|---|---|
| persistent | `diffusion`, `gas`, `telegraph` | a decay *rate*: `price ×= exp(−dt·stock/CELL_CAP)`, a local leak the source keeps feeding |
| path | `dijkstra`, `bellman` | a step *cost*: a cell holding `CELL_CAP` is as expensive to haul out of as `SOLVER_STOCK = 1` slow cells, which lowers the delivered price at and beyond it |

A full cell of stock on the corridor prices the map behind it exactly one step lower — at x = 12 on
the `cell` row, x = 10/11/12 read 0.760/0.790/0.820 without the pile and 0.730/0.760/0.790 with one,
while x ≥ 13 and the buyer are unchanged. That is what a glut should do to a delivered price: the
haul out of it costs more, and every cell further from the buyer inherits the discount.

Multiplying a solved path field instead is what made `dijkstra` + feedback look broken: the sink
compounded on a field nothing re-solved, so the corridor's prices decayed away from the buyer's bid and
throughput fell to a quarter (0.589 → 0.148 items/s over 180 s, measured before the fix). A path solver now re-solves when its inputs move
— the bid drifts past `1e-3`, or (under feedback) any cell's stock past `2e-3` — and never charges the
sink twice. T.9 has the cost of that.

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

**These numbers predate the transport loss map** (they are the loss-free fixture, kept because the
engine comparisons they support are still the reference). The with-loss numbers are in the section
above and in T.10; at the default 10× map `cell` reads 0.362 and `parcels` 0.352, and the ordering
of the solvers on `cell` stays inside the spread except where T.10 says otherwise.

| placement | coal/s | ms/tick | solver spread | mean flight | waste |
|---|---:|---:|---:|---:|---:|
| `depot` | **1.000** | 0.043 | 0.000 | — | 0.00 |
| `cell` | 0.585 | 0.044 | 0.039 | — | 0.00 |
| `road` | 0.477 | 0.043 | 0.000 | 9.6 s | 0.00 |
| `parcels` | 0.470 | 0.040 | 0.021 | 12.1 s | 0.00 |
| `unified` | 0.016 | 0.063 | 0.000 | — | 8.12 |

On the `cell` placement, per solver: `dijkstra` 0.597 (0.006 ms/tick, held) ≥ `bellman` 0.597 (0.146)
≈ `diffusion` 0.596 (0.015) > `telegraph` 0.578 (0.019) > `gas` 0.558 (0.034). On `depot`, `road`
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
7. **Cost**: 0.002–0.065 ms/tick for four of the five solvers; `bellman` is 0.14–0.16 ms/tick
   because it runs a four-neighbour soft-min per cell per tick (four `exp` calls per cell), and it buys
   +0.001 items/s over `diffusion` on the placement that cares. All are far inside the lab's 2 ms
   budget. T.9 splits that cost into solve and tick, and asks what a stride would buy.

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
| `rate.js` | headless rate lab: solve cost, field rise time, stride error (held and coarse), move response, ringing |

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
  the soft-min β sweep monotone in throughput; a held `dijkstra` field is re-solved once its bid or
  its stock moves; the stock field counts cell stock, depot books and parcels at their cells.
- **Stock feedback**: the decay still depresses the local price and still leaves stock alone, and
  `dijkstra` under feedback keeps >80 % of its no-feedback throughput with the buyer still worth more
  than the mine — the regression gate for the decayed-field bug in T.2.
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
| fastest real transport here | **`cell`** — 0.585 items/s mean, 0.044 ms/tick |
| cheapest solver that gets the full throughput | **`dijkstra`** — 0.597 at 0.006 ms/tick (a held field, re-solved on change); `diffusion` is 0.596 at 0.015, `bellman` 0.597 at 0.146 |
| cheapest solver with no input to hold | **`diffusion`** — 0.596 at 0.015 ms/tick, 62 % of its tick, and it strides safely (T.9) |
| best second design | **`road`** — 0.477 items/s, 9.6 s flight (the physical minimum), solver-independent, throughput tunable by fleet size |
| keep for unit identity (money, settlement) | **`parcels`** — 0.470 items/s, 12.1 s, the only design where an item has an owner and an arrival time |
| ceiling only | **`depot`** — 1.000 items/s because transport is free; it is a yardstick, not a competitor |
| reject | **`unified`** — 0.016 items/s and falling; T.7 |

The solver choice only matters where a field does the hauling (`cell`, `parcels`: spreads of 0.039
and 0.021 items/s across solvers). Designs that match through the price map and then move stock
some other way (`depot`, `road`) are flat at 0.000 — for them the field is a yes/no market test,
and any of the five will do; `diffusion` is the cheap one.

For the game (`plan-transfer-engines.md`): keep `itemFlow: 'diffusion'` (this lab's `cell`) as the
default with the `diffusion` price law, keep `'particles'` where settlement needs identity, and
build `'road'` as the road-graph mode — it is the design that turns distance into a schedule
instead of into a search, and its ceiling formula (fleet × load ÷ round trip) is the one a player
can reason about.

## T.9 Multi-rate: which solver can run every Nth frame

The question was which price law costs least CPU for the same work, so that it can be stepped every
frame or every Nth frame without the map looking wrong or the game playing wrong. `node rate.js
[seconds]` produces every number below (`cell` and `parcels`; `depot` and `road` are left out because
their transport is instant or timetable-bound, so a price stride cannot move them).

**The trap in the first reading.** Coal/s is the same for all five solvers (0.599 / 0.601 / 0.600 /
0.579 / 0.558) because this fixture is production-limited: a slower field still fills the depots, it
just arrives in a lumpier shape. So throughput cannot rank the solvers, and a stride that halves the
CPU without touching coal/s is not "free" — the field has to be judged on the map and on its response
to a move, not on the total. Hence four measurements: cost per solve, cost per tick, how wrong the
field is at the same *solver* time, and how much of a dragged buyer's new map has arrived 4 s later.

### What one solve costs (both items, 1024 cells)

| solver | solve µs/call | tick ms, every frame | tick ms, field held | solve share of the tick |
|---|---:|---:|---:|---:|
| `dijkstra` (`cell`) | 0.1–0.4 | **0.006** | 0.006 | 2 % |
| `diffusion` (`cell`) | 9.6 | 0.015 | 0.006 | 62 % |
| `telegraph` (`cell`) | 12.1 | 0.018 | 0.006 | 68 % |
| `gas` (`cell`) | 28.1 | 0.034 | 0.007 | 83 % |
| `bellman` (`cell`) | 141.7 | 0.147 | 0.010 | 96 % |

`dijkstra` is not cheap because its law is cheap — a full two-item solve is 54 µs — it is cheap
because it is *not a time-stepping solver*: the field is a function of the current bid and map, so it
is held and re-solved only when an input moves. On a settled map that is 0.1 µs per tick. `bellman` is
the expensive one for the opposite reason: four `exp` calls per cell per tick, 97 % of its frame.

### Holding the field between solves (mode B)

A held field is the *same* field sampled N× less often: at every stride N the rms difference against
the every-frame field at the same solver time is 0.00 %, for all five solvers and all N up to 30. What
it costs is response time, and that is exactly N×:

| solver | field arrives 4 s after a drag, every frame | held @2 | held @4 |
|---|---:|---:|---:|
| `dijkstra` | 100 % | 100 % | 100 % |
| `bellman` | 100 % | 100 % | 100 % |
| `diffusion` | 71 % | 60 % | 55 % |
| `telegraph` | 62 % | 52 % | 49 % |
| `gas` | 61 % | 51 % | 45 % |

So a held field is *never* wrong-looking in shape — it is late. At stride 4, four seconds after a drag,
55 % of the new map has arrived where the every-frame field has 71 %, and the shortfall grows with N.
The every-frame field itself is no speedster: `diffusion` needs 7.0 s to reach 90 % of its settled
total, `telegraph` and `gas` 7.5 s, while the two path solvers have it whole in 0.5 s because they
re-solve instead of relaxing. Holding is the safe way to save CPU; it buys lag, not errors.

### Stepping the solver at `dt × N` (mode A, no hold)

This is the tempting way — same number of field updates per second of *simulated* time — and it is
where the small-dt requirement shows up. rms against the every-frame field at the same wall time:

| solver | @2 | @4 | @8 | @16 | @30 |
|---|---:|---:|---:|---:|---:|
| `dijkstra` | 0.0 % | 0.0 % | 0.0 % | 0.0 % | 0.0 % |
| `bellman` | 0.0 % | 0.1 % | 0.1 % | 6.8 % | 19.4 % |
| `diffusion` | 0.4 % | **breaks** | **breaks** | **breaks** | **breaks** |
| `telegraph` | 5.0 % | **breaks** | **breaks** | **breaks** | **breaks** |
| `gas` | 22.5 % | 36.6 % | 57.0 % | 73.5 % | 76.7 % |

`diffusion` runs one explicit Jacobi pass at `D = 9 cells²/s`, so it needs `D·dt < 0.25`: at 60 fps
that is 0.15 and it is already two-thirds of the way to the wall, and 4× dt puts it at 0.60 — the
field does not decay gracefully, it goes non-physical and the corridor dies. `telegraph` has the same
wall for the same reason (`c²·dt²` terms), and `gas` is the worst of the three even at 2×: its clipped
donor flux is nonlinear, so a coarse step does not just lag, it mis-prices (22 % error with the front
still standing). Neither `dijkstra` (a heap solve, no dt in the law) nor `bellman` (one relaxation
pass, no CFL condition) cares at all — the draft's claim that the soft-min has no CFL budget holds
up to 8×, and it only distorts (6.8 %) where β is close to a hard min.

### Ringing, which is why `telegraph` is last

After a live drag, watching one mid-corridor cell for 12 s: `telegraph` reverses direction 18 times,
`diffusion` and `bellman` twice, `gas` once, `dijkstra` never. Peak-to-final overshoot is 1.66 for
`diffusion`, 1.64 for `bellman`, 1.09 for `gas`, 1.00 for `dijkstra`. `telegraph`'s 1.00 overshoot is
the tell: it is not converging slowly, it is *oscillating* — the field is right on average and wrong
at any given moment, which is exactly the wave the picker was reporting by eye.

### Recommendation

| solver | ship at | why |
|---|---|---|
| `dijkstra` | every frame | costs nothing held (2 % of a tick); re-solves on change, so the 54 µs solve lands only on the frames that need it |
| `diffusion` | every frame; hold at stride ≤ 4 if CPU ever matters | 62 % of a tick, and the only solver that is cheap enough to stride without visible loss — but never at `dt × N` |
| `telegraph` | every frame, small dt, last in the list | rings at every frame; dies at `dt × 4`; its 18 reversals are the waves in the report |
| `gas` | every frame, small dt | mis-prices at `dt × 2`; striding is safe (shape exact) but it is the least accurate field of the five |
| `bellman` | stride 4–8, or every frame if 0.147 ms does not matter | the only solver where a stride buys anything real (96 % of the tick), and it survives a coarse step |

The **Price field rate** control in the page is exactly this stride (`runStep(dt, n)`); it defaults to
every tick, which is the recommendation for all five solvers at this map size.

At 1024 cells **no solver needs a stride** — the whole frame is 0.006–0.147 ms against a 2 ms budget,
so the 60 fps cost of the most expensive law is 7 % of one frame and the cheapest is 0.3 %. The stride
question matters when the map grows (cost is linear in cells: `bellman` at 4096 cells is ~0.6 ms, a
third of the frame) or when several fields run at once. The one case where CPU forced the issue is
`dijkstra` under stock feedback: re-solving on every stock move takes it from 0.006 to 0.012 ms/tick
on `cell` and to 0.056 on `parcels` (3 766 solves in 60 s), still far below `bellman`, and it is the
price of a field that is not lying. Holding it longer than its inputs hold is how the T.2 bug happened.

## T.10 What the loss map actually does (measured)

The question this answers: the loss map is visible on its own pane, yet the price fields, the
routes and the throughput barely moved when it was first added (0.1 %/cell base, 1×–10×). Three
separate effects were hiding there, and only one of them is the map's fault.

### 1. The charge was too small to see

Moving one cell is `1 − exp(−LOSS_RATE × mean m)`. At `LOSS_RATE = 0.001` and the fixture's mean
multiplier of ~2.4, a **12-cell haul loses 3 %** of its load — less than the run-to-run noise of the
cycle. The table below is `cell`, first 300 s in 75 s windows (`node probe.js`-style headless run):

| base rate | 1× trip kept | 10× trip kept | 20× trip kept | 20×, fifth minute |
|---|---:|---:|---:|---:|
| 0.001 (shipped) | 94 % | 87 % | 76 % | 0.10 items/s |
| 0.0015 | 96 % | 82 % | 60 % | 0.03 |
| 0.003 | 92 % | 77 % | 37 % | stalls |

(`trip kept = exp(−rate × 12 × mean m)`, with the row's mean multiplier 2.4 / 4.0 / 6.2.)

The first version also let the map scale that 0.1 % rate, so at the default 10× a trip cost the
same 3 %. What the slider would have shown is the 20× column of the 0.003 row — a pair that starves
halfway through the first minute. The shipped setting is 0.001 with a 1×–20× map, default 10×,
which keeps the cycle trading at the top of the slider (`cell` 0.268 items/s at 20×, `road` 0.258,
`parcels` 0.285, 180 s means).

### 2. The price fields do react — the routes do not

Against a flat-loss field, mean absolute change per cell at 10×, and the share of cells whose
steepest-ascent direction changes:

| solver | mean |Δprice/price| at 10× | at 20× | ascent direction changes at 10× | at 20× |
|---|---:|---:|---:|---:|
| `diffusion` | 72 % | 84 % | 17 % | 19 % |
| `gas` | 75 % | 86 % | 17 % | 19 % |
| `telegraph` | 75 % | 86 % | 18 % | 19 % |
| `dijkstra` | 57 % | 80 % | **52 %** | 53 % |
| `bellman` | 34 % | 48 % | 29 % | 34 % |

`dijkstra` is the one solver whose *heading map* is rewritten by the ground — half the map points
somewhere new — and it is the one the eye catches first. But follow any field from the mine to the
buyer and it walks the straight row at every setting, because on this noise the straight row is
also the cheapest row. The first octave is a 4×4 lattice smoothed into a blobby 4×4 period: the
expensive ground sits in broad lobes, and any 12-cell haul can thread between them without
detouring. A test that reshaped the map (sharper octaves, ridges, a finer period) can produce a
detour, but it stops being the map every number in this plan was measured on, so the shape stays
and the finding is recorded here instead.

What would make routes turn is not a stronger multiplier but a different question: a *cost-weighted*
field (price per unit delivered, loss included) rather than a price that merely decays, or a map
with line-like obstacles. Both are follow-ups, not knobs.

### 3. The throughput has a floor that is not the map

The closed pair is a queue: the seller offers only stock above its `safety` floor of 2, so whatever
sits above the floor keeps circulating through the map to be drained. On a flat 1× map, with no
loss at all, `cell` still reads 0.52 / 0.43 / 0.35 / 0.28 items/s in four 75 s windows. The decay is
the queueing of a supply cycle whose depot floor is small, not the map. The loss map multiplies it
(0.43 / 0.28 / 0.17 / 0.10 at 20×), and the union is why a high setting "keeps getting worse" for
minutes. Galvanic check: raising `FIXTURE.safety` makes it worse, not better (safety 4 reads
0.31 / 0.19 / 0.12 / 0.07 over 600 s at 10×, safety 6 reads 0.18 / …), so the cycle is transport-
limited at every setting; the floor belongs to the fixture, and T.10 records it rather than tuning
it away.

### The slider

`gridLossSet(max)` rescales the raw shape (kept beside the scaled plane, so repeated 10 → 20 → 10
round-trips are identical) to `1 + (max − 1) · shape^1.5`, ceiling clamped to 2..20. It is a live
edit: `runSetLoss` drops the held price fields and leaves stock, depots and the clock alone, so a
change can be watched on the same cycle it lands on. The loss pane scales to the live ceiling, the
inspector prints both `m×` and `%/cell`, and the intro quote follows the same numbers.
