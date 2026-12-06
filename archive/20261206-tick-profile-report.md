# Tick profile report — where the 2 ms budget goes

Why the `tick_budget` gate (`mape_spread.js`, live 64×64 R=4 tick < 2.0 ms) sits so close to its
line after E.4, measured 2026-12-06. Tooling: `experiments/probe_tick_profile.js` (nested
exclusive-time wrappers on a boot-identical map — checksum `terr=10561 pop=1165.47 goods=1762.02
mines=5 fabs=0 settle=82` proves it is the gate's own state) plus a `node --cpu-prof` run at
120 µs sampling. Gate readings this sandbox: 1.66–1.83 ms typical, ~2.15 under CPU contention;
the E.4 worklog already recorded 1.99–2.14 ms on a busier machine with the 1.84–2.05 baseline.

## What the gate protects

Plan-map-economy "Performance budget": `< 2 ms` per tick ≈ 160 ms of sim CPU per real second at
4× (80 ticks/s), i.e. headroom for 16× game speed plus render in one frame. It is a smoothness
guarantee for the top clock rate, not an arbitrary number.

## Where one tick goes (≈ 1.9 ms instrumented; cpu-prof leaf times in brackets)

| group | µs/tick | share | notes |
|---|---|---|---|
| demand diffusion ×4 + workforce slice (`mapeDiffuseSlice`, one Jacobi pass each) | ~320 | 17% | [mapeDiffuseLandPass ≈ 345] |
| item transport push ×5 (`mapeTransportSlice` incl. push + haul budget) | ~240 | 13% | [mapePushUpGradient ≈ 407 incl. fluid pushes, mapeApplyTransfer ≈ 121] |
| fluid workers (`mapeFluidAdvectDepleted` ≈ 296, `mapeFluidDiffuse` ≈ 187, advect ≈ 54, tire/generate/rest/migrate/spawn ≈ 35) | ~570 | 30% | [mapeDepletedPass ≈ 149] |
| money kernel + coin substrate (`mapeGoldUpdateFields` 134, goldTransport ≈ 45, kernelAllocate ≈ 30, settle/write/sweep ≈ 50, note passes [mapeKernelTownWalletNotes ≈ 50 + mapeKernelTownPurseNotes ≈ 33], [goldDiffuseSlice ≈ 68]) | ~380 | 20% | coins diffuse over the same grid every 2nd tick at rateScale 2 |
| demand injection + antidemand (`mapeInjectDemand`, `mapeStockAntidemand`) | ~100 | 5% | per land cell |
| population + ecology (`mapePopulationStep`, growth [mapeIsSettlement ≈ 33 via growth loop], `economyStep` [economyBiosphere ≈ 103]) | ~190 | 10% | |
| tick glue: double-buffer copies + flow clears (`goodsNext.set` ×2 ≈ 384 KB, `flowX/flowY.fill` ≈ 556 KB) | ~120 | 6% | [mapeDiffusionTick self ≈ 123] |
| visualization-only: `mapeFluidRecordDiffusionFlow` | ~93 | 5% | depleted-flow recording feeds tests only; render reads `mape.flowX/flowY` slots it does not use |
| GC | ~42 | 2% | |

Wallet (E.4) marginal cost measured directly by stubbing the nine `mapeWallet*` passes:
**0.05–0.08 ms/tick (2.5–4.5%)** — real but small; it rides the fluid layer it advects with.

Scaling of the bare field kernel (`mape_spread` bench, canonical tick):
s64_r4 = 0.65 ms, s128_r4 = 2.83 ms, s256_r4 = 9.37 ms (s256_r8 = 17.6 ms) — quadratic in map
size, exactly what plan-map-economy answers with "larger maps can stagger the solve".

## Reading

- Roughly **60% of the tick is dense per-cell field work** (diffusion passes, gradient transport,
  CO2, fluid workers, wallets, flow recording) that runs over all 4096 cells every tick whether
  or not anything moves. The units law (`units-and-scales.md`) already forces the cheapest legal
  form: one pass per field per tick, no substeps. Nothing here is accidentally wasteful at the
  algorithm level; the cost is the substrate itself.
- **~20% is money**: the coin substrate diffuses over the same grid, and the kernel's note/purse
  passes iterate owners per tick. ~2% of the whole is GC.
- The single best lever is the one the approved design already contains: **particle substrates
  cost O(moving entities), not O(cells × fields)**. E.6 (workers by particles) removes the fluid
  layer ≈ 0.57 ms + the workforce slice; E.5 (items by particles) replaces the transport push with
  parcel stepping that scales with traffic. With the diffusion price law kept (the design default),
  the remaining tick is ≈ 1.0–1.2 ms at current activity, and the price field — genuinely per-cell
  information — becomes the dominant cost, as it should be.
- E.4 companion wallets are not wasted work: the approved selector table keeps diffusion workers
  as a selectable mode, and its wallet law must conserve exactly as the particle mode will.

## Available options, by naturalness

1. **Implement E.6 (and E.5) as planned** — designed, gameplay-natural, biggest saving. Reordering
   E.6 before E.5 buys more tick time per slice (fluid layer > item push).
2. **Render-cadence cleanup, no design change**: record diffusion flow only for slots something
   consumes (the depleted-flow recorder feeds tests only, ~5%); clear only the flow slots the tick
   writes (~2%); settlement bitmap instead of per-cell `mapeIsSettlement` in the growth loop (~2%);
   ping-pong `goods`/`goodsNext` references instead of the two full copies (~2%); chase the ~2% GC
   source. Combined ≈ 10–13% without touching any rule.
3. **Not available under the units law**: extra diffusion passes or substeps; demand-field
   cadence staggering (mix would be 0.18 > 0.15 budget — the coins' every-2nd-tick trick is legal
   only because their rate stays inside the budget).
4. **Rejected as unnatural restrictions**: caps on stocked cells, parcel counts or field reach —
   the design's reach is `sqrt(D/decay)` "never a cutoff", and "no destruction by pool cap" is
   written into E.5.
5. **Bigger maps (128/256)**: per the plan, stagger the solve per region rather than growing the
   per-frame cost; the scaling bench above is the reference for that work.
