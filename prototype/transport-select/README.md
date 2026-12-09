# Transport select lab

Open `index.html` directly in a browser (`file://` works). No install, server or build step.

```sh
node --test          # both suites: fixture/conservation gates and the stub-DOM page
node bench.js 180    # every solver x placement, timed: the markdown table plan.md quotes
node rate.js 60      # multi-rate lab: solve cost, field rise time, stride error, ringing (T.9)
node probe.js 60 diffusion unified   # one pair, headless: planes, rate windows, residual
node ../../experiments/transport-loss-range.js   # the slider's cost: 25 pairs, flat / 10x / 20x
```

A mine burns gold to make coal; a gold works burns coal to make gold. They sit 12 cells apart on a
32 × 32 torus. Every **price solver** (diffusion, gas, Dijkstra, Bellman soft-min, telegraph) runs
against every **item placement** (amount + price maps, depots behind a price map, one unified plane,
parcels, a fixed road fleet), and the race button fills a table of throughput, haul work, flight
time and cost for all twenty-five pairs on that same fixture.

The two selectors are independent: a solver decides how a buyer's bid becomes a field, a placement
decides where stock lives and how it moves. Money, workers and wages are deliberately out of scope;
the pair trades by barter so a pricing bug cannot masquerade as an engine result.

Transport loss is a seeded 2D noise map, rescaled live by a **Loss map range** slider (1×–20×,
default 10×). Every cell crossed costs `1 − exp(−0.001 × loss there)` of the load, booked as waste;
instant depot contracts are exempt. The range includes a flat 1× baseline. Field height changes alone do not establish correct
detour routing; the audit in `../../archive/20261209-prototype-transport-report.md` records the limits.

Telegraph is last in the picker on purpose: it is the only field that rings, and T.9 measures the
ringing against the four that settle. `dijkstra` holds its field and re-solves when its bid or its
stock moves — holding it across a moving stock sink was a real bug, see T.2.

Design and measured results: `plan.md`. Draft: `draft.md`. The one-map (`unified`) placement was
reported as broken; `plan.md` T.7 has the mechanism (a stock plane spreads, it cannot route) and
T.8 has the verdict — `cell` is the fastest real transport (0.586 items/s; `dijkstra` 0.597 at a
held field's 0.006 ms/tick, `diffusion` 0.596 at 0.015), `road` matches `parcels` with the physical
minimum latency and a throughput a player can compute, and T.9 says nothing here needs a stride yet.
