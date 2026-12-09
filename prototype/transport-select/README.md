# Transport select lab

Open `index.html` directly in a browser (`file://` works). No install, server or build step.

```sh
node --test          # both suites: fixture/conservation gates and the stub-DOM page
node bench.js 180    # every solver x placement, timed: the markdown table plan.md quotes
node probe.js 60 diffusion unified   # one pair, headless: planes, rate windows, residual
```

A mine burns gold to make coal; a gold works burns coal to make gold. They sit 12 cells apart on a
32 × 32 torus. Every **price solver** (diffusion, gas, telegraph, Dijkstra, Bellman soft-min) runs
against every **item placement** (amount + price maps, depots behind a price map, one unified plane,
parcels, a fixed road fleet), and the race button fills a table of throughput, haul work, flight
time and cost for all twenty-five pairs on that same fixture.

The two selectors are independent: a solver decides how a buyer's bid becomes a field, a placement
decides where stock lives and how it moves. Money, workers and wages are deliberately out of scope;
the pair trades by barter so a pricing bug cannot masquerade as an engine result.

Design and measured results: `plan.md`. Draft: `draft.md`. The one-map (`unified`) placement was
reported as broken; `plan.md` T.7 has the mechanism (a stock plane spreads, it cannot route) and
T.8 has the verdict — `cell` + `diffusion` wins on throughput, `road` matches `parcels` with the
physical minimum latency and a throughput a player can compute.
