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
- Terrain is flat meadow, `c = 0.5` on every edge, so no solver wins on geography.
- **Two facilities, 12 cells apart** on the same row:
  - **Mine** at (6, 16) — burns `gold`, makes `coal`.
  - **Gold works** at (18, 16) — burns `coal`, makes `gold`.
- 12 and not 16, deliberately. At 16 the pair is exactly antipodal on a 32-ring: both routes round
  the torus are the same length, the price field is symmetric, and the haul splits in two. That
  measured the map's symmetry, not the engine — it cost the `cell` placement 0.40 → 0.56 items/s
  and the parcels 12.3 s → 17.1 s of flight time when fixed. `longSide` is a constant and a test
  asserts the pair is never antipodal, so the mistake cannot come back silently.
- Both facilities: depot cap 24, safety floor 2, conversion rate 1 item/s while input lasts, start
  with 8 units of their own output. Gold is a resource here, not a currency: one unit is
  interchangeable with one unit of coal at this layer.
- A facility offers only its **own output above the safety floor**. Its input is working stock and
  is never offered, so no engine can starve the crew that feeds the chain by hauling away fuel.
- The pair is closed and coupled: neither side runs without the other's deliveries, so an engine
  that refuses one direction stalls both facilities instead of idling quietly.

## T.2 Selectors

Two orthogonal selectors; the pair chosen is fixed for a run, and switching either starts a fresh
run because comparing engines on half-warmed state compares their memory.

### Price solvers (`solvers.js`)

| id | law |
|---|---|
| `diffusion` | buyer bid spreads by one Jacobi pass per tick and decays 0.03/s |
| `gas` | compressible density, conservative edge flux with a donor cap, density clip, uniform leak |
| `telegraph` | damped wave `∂²u/∂t² + γ∂u/∂t = c²∇²u`, one stencil pass, velocity buffer |
| `dijkstra` | delivered price: buyer bid discounted by haul cost, multi-source max-heap, held |
| `bellman` | soft-min `F ← m − log(Σw·e^(−β(F+c−m)))/β` with **normalized** weights (`Σw = 1`) |

A solver writes the price plane only. It never reads stock directly: the placement reports the bid.
`dijkstra` holds its field between solves and solves on demand; the others run one pass per tick.
`bellman` exposes `1/(1 + cost)` so its field rises toward the buyer like every other price.

### Item placements (`placements.js`)

| id | where stock lives | move |
|---|---|---|
| `cell` | amount plane; separate price plane | gradient push up the price plane |
| `unified` | one plane: price **is** amount | gradient push **down** the stock, draining at the buyer |
| `depot` | depot books only, no map stock | direct depot-to-depot contract against the price gap |
| `parcels` | SoA parcel pool, fixed size | each load climbs the price plane, paid on admission |

The push law is `map-kernels.js`'s share `g·c / (Σg + ref)` with every send donor-bounded and
receiver-room bounded, so all four placements are conservative for any stock and any `dt`.

## T.3 Measured result (60 s, one process, warmed)

Coal items/s. Gold tracks coal within 0.02 everywhere.

| solver | cell | depot | unified | parcels |
|---|---:|---:|---:|---:|
| diffusion | **0.560** | 1.000 | 0.029 | 0.400 |
| gas | 0.526 | 1.000 | 0.029 | 0.400 |
| telegraph | 0.517 | 1.000 | 0.029 | 0.400 |
| dijkstra | **0.572** | 1.000 | 0.029 | 0.400 |
| bellman | 0.568 | 1.000 | 0.029 | 0.400 |

At 180 s the `cell` column settles at 0.55–0.59/s and `parcels` at 0.44–0.45/s with 12.1 s mean
flight, so these are steady states and not warm-up.

What the numbers say, and what they do **not** say:

1. **The `cell` placement runs at ~0.56/s, a little over half of what each facility could convert.**
   Both directions share one map and each depot releases only what sits above its safety floor, so
   the two hauls compete for the same field. The pair is rate-limited by transport, which is the
   interesting regime: a faster engine shows up as throughput instead of being masked by an idle
   facility.
2. **`depot` always finishes at 60/60** because contracts move stock instantly and no mass crosses
   the map. It is a ceiling, not a competitor: it pays nothing for distance, so it is the answer to
   "what if transport were free".
3. **`unified` is an order of magnitude slower (0.029/s).** With price = amount there is no bid to
   climb; stock spreads off full cells and the buyer can only skim what lands on its own cell. The
   map shows it plainly: the buyer's cell is a dark *hole* in a bright seller, where every other
   placement has a bright buyer. This is the draft's predicted weakness, measured not described.
4. **Parcels land at 0.40/s with 12.1–12.5 s mean flight**, and the pool stabilizes at ~14 loads
   once loads coalesce at the gate. A naive one-load-per-tick launch fills a 768-slot pool in
   seconds; coalescing is what makes a fixed pool usable.
5. **Solver differences are modest but ordered**: `dijkstra` ≥ `bellman` > `diffusion` > `gas` ≥
   `telegraph` on the cell placement, and all five are identical on `depot`, `unified` and `parcels`.
   A delivered-price field reaches a 12-cell buyer slightly better than a decaying diffusion field;
   a damped wave and a gas ramp are both a little worse. Any of the five is usable at this size —
   the differences are a few per cent, which is the honest answer for a 12-cell haul.
6. **Conservation is exact everywhere**: worst residual 1.3e-13 over 20 pairs, against a 1e-6 gate.
7. **Cost**: 0.02–0.09 ms/tick for four of the five; `bellman` is 0.21 ms/tick because it runs a
   four-neighbour soft-min per cell per tick. All are far inside the lab's 2 ms budget.

## T.4 Architecture

Classic `<script>` tags, plain top-level globals, no modules, no build, `file://` works. Every file
carries the 2-line `// Owns:` header. One owner per file, no junk drawers.

| File | Owns |
|---|---|
| `grid.js` | torus size modes, wrapped neighbour table, edge conductance, shortest-image distance |
| `heap.js` | one preallocated binary min-heap, shared by `dijkstra` (and free for future solvers) |
| `trade.js` | fixture: depots, gates, conversion, start state, per-run counters |
| `fields.js` | amount/price planes, the bounded gradient push, the flux read-out |
| `placements.js` | the four item placements and their moves |
| `solvers.js` | the five price solvers and the per-run solver state |
| `parcels.js` | the SoA parcel pool, launch, flight and admission |
| `runner.js` | run reset, tick order, the conservation residual |
| `render.js` | the two canvas maps, facility markers, parcel dots, flow arrows |
| `app.js` | boot, frame clock, pickers, readouts, the race table |
| `index.html`, `styles.css` | page shell and layout |
| `harness.test.js` | headless gates: conservation, liveness, cost, solver stability |
| `ui.test.js` | stub-DOM boot, pickers, stepping, race table |

### Tick order

```
gate        depots put output on cells / take input off; unified drains its buyer
solve       build the price plane the placement will read this tick
transport   push / contract / launch + fly
produce     burn input, make output, on the same dt every engine paid for
```

`gate` runs before `solve` so a bid is computed on the stock that actually exists this tick, and
`produce` runs after `transport` so no engine gets to convert an item it has not delivered.

## T.5 Gates

`node --test` in this folder runs both suites.

- **Conservation**: `seeded + made − used − waste = in depots + on cells + in flight`, per item,
  residual `< 1e-6` on all 20 pairs.
- **Liveness**: both items made above 6 in 60 s on every pair except `unified` (gate 0.5 there,
  with its own test stating the measured reason).
- **Steady state**: 180 s `cell` runs land in 0.15–1.0 items/s and stall less than 30 s.
- **Parcels**: pool below 90 % of capacity and non-empty at 60 s on every solver.
- **Depots**: every solver writes contracts with a positive margin.
- **Cost**: every pair under 2 ms/tick.
- **Solvers**: finite non-negative price fields on every cell; telegraph stable at γ ∈ {0.2, 1.2, 4};
  the soft-min β sweep monotone in throughput.
- **UI**: page ids match what `app.js` reads, script order, pickers built, pause/step, engine switch
  restarts, race table renders 20 rows × 9 columns.

## T.6 Non-goals

- No money, owners, workers, wages or hunger. The pair trades by barter and the transport margin is
  reported as a number. Money is where the engines would stop being comparable: it would let a
  pricing bug look like an engine result. See `plan-transfer-engines.md` for the game-side rules.
- No terrain scenarios in the race (flat meadow only); terrain-dependent reach is the game's
  `map-transport.js` question, not this lab's.
- No bounded map. The draft asks for wrap and the torus is what removes the border artefact.
- No game code changes; nothing here is loaded by the game's `index.html`.
- The B2 labs stay frozen. Laws are copied (push share, gas flux, parcel motion), files are not.
