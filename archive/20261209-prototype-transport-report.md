# Transport-loss audit correction — 2026-12-09

> **Disputed / superseded.** This archived report contains claims the user identified as wrong or
> hallucinatory. Do not use its conclusions, equations or measurements as project requirements or
> current evidence. The current prototype behavior and reproducible route/range checks are documented
> in `prototype/transport-select/plan.md` T.10 and `routing.test.js`.

This document is retained for provenance only. The “proposed cell solver” section is an illustrative
mathematical example, not a project rule.

## Required behavior and the relevant math

A route keeps `exp(-LOSS_RATE * sum(edge multipliers))` of its cargo. Thus minimizing summed
loss exponents maximizes survival. A five-edge 1× route beats a one-edge 10× crossing if other
costs are equal. Multiplicative survival and additive negative-log cost are equivalent; putting
loss into a cost term is not inherently wrong. Adding time/terrain costs can change that comparison.

Goods climbing a price field need an ascending path around an expensive patch. Changing the
field's overall height or observing nonzero throughput does not prove that property. Diffusion
and gas fields do not automatically optimize the cheapest individual route: they combine paths,
and the implemented gas also clips pressure. Solver labels are not correctness guarantees.

## Verified in this checkout

- Cargo uses `LOSS_RATE = 0.001` per cell; at multiplier 10, the lost fraction is
  `1-exp(-0.01)`, about 0.995%, versus about 0.100% at 1×. “10×” multiplies the loss
  exponent; the finite lost fraction is nearly, not exactly, tenfold.
- Diffusion passed `keep=exp(-SOLVER_LEAK*dt)` and then multiplied `log(keep)` by
  `SOLVER_LEAK` again. With `SOLVER_LEAK=0.03`, the intended leak was suppressed by a
  factor of about 33.3. Fixed to `keep^multiplier`; tested at 1×, 10× and 20×.
- Gas and telegraph already use `keep^multiplier`. This does not establish that their
  steady-state prices agree with physical cargo survival.
- Dijkstra uses `exp(-solverStepCost(conductance)*mean multiplier)` per edge. At meadow
  conductance the coefficient is 0.03, versus physical cargo's 0.001. That is an existing
  pricing/transport calibration difference, not evidence that additive cost is forbidden.
- Bellman uses cell loss in a soft-min step cost and exposes `bid/(1+cost)`; this differs
  from Dijkstra's endpoint-averaged edge cost and exponential price. No equivalence is claimed.
- The UI already offers a ceiling up to 20×, default 10×. Its setter incorrectly clamped
  the advertised flat 1× setting to 2×; fixed and covered through both headless and UI tests.
- A controlled Dijkstra regression now compares a two-edge route through a 10× cell with
  a six-edge 1× detour. The cheap branch has higher price at the fork, every detour step
  rises toward the buyer, and the source price matches the six-edge path cost.

## Scope and remaining work

No loss-rate, map-shape or fixture rebalance was made. The diffusion fix is a verified bug fix,
not a claim that all five solvers now provide least-loss routes. The existing throughput and
conservation gates do not establish that. Next: apply a shared two-corridor routing acceptance
fixture to every gradient solver, compare against physical route survival, then choose a common
transport-price calibration without quietly replacing all operators with Dijkstra.
