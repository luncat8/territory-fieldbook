# Investigation — "fluid workers + wallets" and "coin diffusion"

Branch `arena/07526bf1-territory-fieldbook`, base `e580261`. Built from `map-fluid.js`,
`map-wallets.js`, `map-money-gold.js`, `map-money.js`, `plan-transfer-engines.md` (E.4/E.5/E.6).

## Verdict

Neither mechanism is a broken invention. Both are the **cell-engine form** of the thing the
user already described for the particle engine (`workers[k].gold`). They exist only because the
*diffusion* worker mode has no individual worker objects — only fractional pools — so money
cannot be attached to a person and must instead ride the field. Both are gated to
`mape.workerFlow === 'diffusion'` and are slated to disappear under E.6 (particle workers) / E.5
(particle items), which is the planned final default.

## 1. Fluid workers + wallets riding them

- Workforce is a field: `mape.wfFresh` / `mape.wfDepleted` per cell (`map-fluid.js`). They
  advect up the workforce pull (`mapeFluidAdvect`, `mapeFluidAdvectDepleted`) and gas-mix
  (`mapeDepletedPass`). No identities, only density.
- `map-wallets.js` (`mapeWallet`) is a **companion substrate**: `mapeWallet.fresh[c]` /
  `mapeWallet.depleted[c]` parallel arrays, one channel `c` per money type (c=0 gold, c=1+k =
  issuer k's notes). When a pool moves a fraction `share` of its workers out of a cell, the
  wallet moves the *same share* of its gold out (`mapeWalletShift`, `mapeWalletTire`,
  `mapeWalletDiffuse`). Mass-weighted, conserved.
- `mapeWalletOn()` returns `mape.workerFlow === 'diffusion'` — it is OFF in particle mode.
- So in the cell engine "a worker's wallet" = the gold channel of the carried pool at that cell.
  In the particle engine (E.6) it becomes `workers[k].gold` and the companion array goes away.
- Plan evidence: `plan-transfer-engines.md` E.4 "Diffusion workers with companion wallets",
  E.6 "SoA worker particles with stable ids, carried gold/notes". The profile report's note
  "E.4 companion wallets are not wasted work … its wallet law must conserve exactly as the
  particle mode will" confirms the parity intent.

## 2. Coin diffusion

The profile's "coins diffuse over the same grid every 2nd tick at rateScale 2" actually bundles
two money-kernel field ops, both gated to `fullSweep` (every 2nd tick) in `mapeParticleStep`:

- **(a) Price/ask diffusion** — `goldDiffuseSlice` on `priceCoal/priceGoods/priceLabor/ask`.
  This is *information* diffusion, the money layer's twin of the demand/price diffusion the user
  already accepts (`mapeDiffuseSlice`). It spreads market price + haul cost across land so every
  cell knows the local price and the transport wage. Legitimate.
- **(b) Coin advection** — `mapeGoldTransport(scratch, mapeGold.coin[s], mapeGold.ask[s], 2)`.
  This is NOT Laplacian diffusion; it is gradient *advection* of the coin field up the ask
  gradient, i.e. money flowing toward where it is demanded (the seller/town). The `rateScale 2`
  compensates for running only every 2nd tick.

Why does money need to move across the grid at all? Because in the cell engine money is a **field**
(`mapeGold.coin[s][i]`, `mapeGold.purse[i]`, `mapeGold.workerPurse[i]`). When a factory earns coin
it lands on the factory cell; to pay a workforce on another cell the field must physically flow.
In the particle engine the carrier (worker/parcel) moves and its gold moves with it — no separate
coin-grid transport.

## Fit for gameplay / optimality

- Correct and conserved for the cell engine: `mapeMoneyResidual` ≤ 1e-9; exact gold ledger.
- Cost: fluid layer ≈ 30% of tick, money kernel + coin substrate ≈ 20% (`archive/20261206-tick-profile-report.md`).
- The planned particle mode (E.6+E.5) removes the fluid layer (~0.57 ms) and the companion-wallet
  substrate; the remaining dominant cost becomes the genuinely per-cell price field, which is the
  design's own intent ("price field becomes the dominant cost, as it should be").
- The cell mode is a **selectable parity/regression mode**, not the shipped default
  (`workerFlow: 'particles'` is the final default per E.0).

## Unnatural-restriction check

- No caps: no pool cap, no parcel-count cap, no field-reach cutoff (reach = sqrt(D/decay),
  `units-and-scales.md`). Money is conserved, never destroyed by a cap.
- The only "trick" is the every-2nd-tick money cadence (rate stays inside the 2 ms budget). This
  is a perf-cost knob, not a gameplay cap — and the profile explicitly calls it legal *only*
  because the rate stays in budget.
- Risk to watch: if the diffusion worker + companion-wallet + coin-substrate model were ever
  shipped as the *default* rather than a parity mode, the decoupling of money from its carriers is
  exactly the "unnatural" smell to avoid — which is why E.6/E.5 is the intended path.

## Recommendation

Treat E.4 (companion wallets) + the coin substrate as the faithful cell-engine twin of your
particle mental model, not a detour. Prioritise E.6 (particle workers) then E.5 (particle items):
they delete the fluid layer, the companion-wallet substrate and the coin-grid transport in one
move, and they make money literally `workers[k].gold` as the user expects. Keep the diffusion mode
as a regression selector only.
