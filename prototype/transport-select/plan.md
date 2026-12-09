# Transport select lab — plan

Standalone lab for the item/price/transport cycle in `draft.md`. Two selectors separate the price
operator from where goods live. The selected solver's price field is the signal used by physical
movers; there is no second, shared physical-route field.

## T.1 Fixture and controls

- The race uses a 32 × 32 torus on flat meadow (`c = 0.5`). A 3 × 32 strip remains available for
  wrap checks. The two-facility cycle is 12 cells apart, not antipodal: the mine consumes gold and
  makes coal; the gold works consumes coal and makes gold.
- Each facility can move live and has an independent 0–2 items/s work rate. Moving keeps map,
  depot and in-flight stock; the selected field, parcel headings and road lane respond to the new
  position. **Clear products** empties every stock location and starts a new accounting epoch;
  restarting the pair seeds the initial stock again.
- The loss map is deterministic periodic 2D noise, separate from terrain. The live ceiling is 1×–20×,
  default 10×; changing it keeps the current cycle and invalidates affected price fields.
- The race runs all five price solvers against all five item placements on the same fixture.

## T.2 Price solvers

The selected solver is the only price-field source for cell, depot, parcel and road placements.
Cell stock and parcels climb that field; the road lane traces it; depot contracts compare its buyer
and seller prices. `unified` has no separate price field and therefore does not use this selector.

| id | field law and loss response |
|---|---|
| `diffusion` | One Jacobi spread per tick with local decay; decay scales with the square of the map-loss multiplier. |
| `gas` | Conservative pressure flux between clipped potentials, with local loss-scaled decay. |
| `dijkstra` | Buyer bid discounted by cumulative edge cost; held until the bid or stock inputs become stale. |
| `bellman` | Soft-min of neighbor costs, with edge cost from the loss map; shipped β is 300 so the controlled costly crossing does not win through broad-path smoothing. |
| `telegraph` | Damped wave with local loss-scaled decay; movers use the resulting spatial price gradient. |

Diffusion, gas and telegraph use `exp(−SOLVER_LEAK × dt × multiplier²)` as their local price
attenuation. These are second-order spreading fields; squaring the multiplier gives costly ground
enough attenuation for the spatial gradient to reflect a proportional per-distance cost. Dijkstra
and Bellman instead apply loss to each traversed edge in their own price update. These solver laws
are not a shared route search and their absolute price scales are not cargo-survival percentages.

Optional stock feedback lowers the selected field without changing stock. Diffusion, gas and
telegraph use local decay; Dijkstra and Bellman include stock in their edge/path cost. The default
is off. The price-field stride can hold a field between solves while transport continues every tick;
the UI defaults to solving every tick.

## T.3 Item placements

| id | stock location | movement |
|---|---|---|
| `cell` | amount plane beside a price plane | Bounded share of stock moves up the selected field gradient. |
| `depot` | facility depots | Instant contract against a positive selected-field price gap. |
| `unified` | one plane where amount is also price | Stock moves down its own field toward the buyer; no separate solver field exists. |
| `parcels` | fixed SoA parcel pool | Loads climb the selected field's steepest uphill edge and are admitted at the buyer. |
| `road` | facility depots plus a fixed fleet | Trucks follow a lane traced from the selected field and carry stock on a timetable. |

Map-stock movement distributes each cell's budget across its uphill neighbors in proportion to
gradient × conductance, bounded by donor stock and receiver room. Parcels retain identity in flight;
road trucks retain their load on the lane. A lane is traced once a complete climb is available and
rebuilt when its map or facility target is invalidated; if the field peaks beside the buyer, the last
open gate edge is appended for delivery. Cargo loss is booked as waste in both modes.

## T.4 Transport loss

For a full edge, cargo loses `LOSS_RATE × mean(endpoint multipliers)`, where `LOSS_RATE = 0.001`.
A uniform 1× edge loses 0.1% of the amount sent; a uniform 10× edge loses exactly ten times as
much. Fractional parcel and truck travel scales this rule linearly by distance. The unified
placement adds its own crossing loss. Instant depot contracts do not cross the map and are exempt.

The solver's price response and cargo accounting are separate laws: the field incorporates map loss
to guide the move, while the mover applies the per-edge loss to the stock. A price gradient can be
solver-relative; the corridor regression below is the route-choice gate, not a claim that every
noise-map layout or every low-β soft-min field finds the globally least-loss path.

## T.5 Tick order and ownership

Each run steps in this order: facility gates; selected price solve; item movement; production; ledger
update. The solve sees current buyer room and the movement reads the field built for that tick.

| file | responsibility |
|---|---|
| `grid.js` | torus geometry, conductance and loss map |
| `heap.js` | preallocated heap used by the selected Dijkstra solver |
| `trade.js` | coal/gold fixture, work rates, depots and facility gates |
| `fields.js` | amount/price planes and bounded gradient movement |
| `placements.js` | the five item placements and their facility/stock operations |
| `solvers.js` | five selected price fields, loss response, stock feedback and solver state |
| `parcels.js` | parcel launch, gradient flight, loss and buyer admission |
| `convoy.js` | road lane trace, timetable, truck loads and delivery |
| `runner.js` | run reset, live controls, tick order and conservation ledger |
| `harness.test.js` | liveness, conservation, performance and UI-independent behavior gates |
| `routing.test.js` | per-edge loss and controlled selected-field route-choice gates |
| `ui.test.js` | page boot, controls and race-table checks |
| `bench.js`, `rate.js` | all-pair benchmark and selected-field update-rate probe |

## T.6 Acceptance gates

`node --test` in this folder runs the harness, UI and routing suites.

- Every solver × placement pair conserves stock and stays within the lab tick budget; both products
  keep the closed cycle alive except for the separately asserted `unified` limitation.
- Cell, parcel and road placement use the selected price field. Depot contracts require a positive
  price gap; parcel and road cargo remain accounted for while in flight.
- Every selected field stays finite and non-negative. Telegraph remains stable over its damping
  sweep; Bellman keeps the trading cycle alive across its β sweep.
- Facility moves and work-rate changes preserve stock and counters; clear empties cells, depots and
  flight without silently reseeding products.
- The controlled corridor checks actual cell and parcel movement for all five selected solvers and
  verifies that road lanes trace those same field gradients around the costly cell.
- Per-edge cargo loss is checked for cell stock, fractional parcels and fractional truck travel.

## T.7 Unified placement boundary

The unified placement intentionally has one stock/price plane, not a separate destination signal.
In this implementation the buyer drains that plane and cell stock moves down its local potential;
noise and repeated crossings can spread stock broadly rather than encode a route. It remains a
separate comparison, not evidence about the selected price solvers' routing behavior.

## T.8 Non-goals

No money, owners, workers, wages or hunger; the closed pair trades by barter. The race uses flat
terrain and the torus/strip geometries only. This prototype is not loaded by the game. The B2 labs
remain frozen; the lab shares laws, not source files.

## T.9 Price-field rate probe

`node rate.js [seconds] [placement]` probes selected-field solve cost, rise time, stride lag and
recovery after a facility move. By default it compares cell and parcel movement, which read the
field continuously. Striding changes only solve cadence; transport keeps every tick. This probe is
diagnostic and does not replace the routing gate.

## T.10 Loss-aware route acceptance

The `routing.test.js` corridor puts a source at (6, 16), buyer at (8, 16), and a 10× cell at
(7, 16). Their direct connection is two edges; the alternate route goes through
(6, 15) → (6, 14) → (7, 14) → (8, 14) → (8, 15), for six normal-loss edges total. Every open
edge has conductance 0.5. With feedback off, the test gives each non-Dijkstra field 2,400 solve
ticks before moving stock so route response is attributable to map loss rather than a stock sink.

For each selected solver, the first detour cell must price above the direct 10× cell. One cell-flow
tick must put more stock onto that detour step than into the costly crossing; a parcel must reach the
buyer without entering the 10× cell; and the road lane must trace the detour from the same selected
field. The test also checks that a 10× cargo edge removes ten times the amount lost on a 1× edge.
Dijkstra has an additional exact check: its source price equals the best complete path price under
its own edge-cost law. Bellman's default β is tested here; lower β deliberately smooths across
alternatives and is not asserted to choose the same discrete route.

Run `node experiments/transport-loss-range.js [seconds]` for the current throughput response at
1×, 5×, 10× and 20× across solver/placement pairs. Those measurements describe performance, not
route-choice correctness; the controlled regression above is the acceptance test.
