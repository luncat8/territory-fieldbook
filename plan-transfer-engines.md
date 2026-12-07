# Transfer engines plan — game upgrade to the prototype architecture

Standalone design for rebuilding the game economy around the three orthogonal transfer
selectors validated in the prototype labs. Sources of truth: `draft/transfer-engines.md`
(approved 2026-12-06), `draft/particle_transfer_model.md`, `draft/economy-money-bank.md`,
`draft/workers-food.md`, `draft/town-settlement.md`. Reference implementations:
`prototype/cell-diffusion-B2/` (diffusion items + diffusion workers) and
`prototype/particle-transfer-b2/` (particle items + particle workers). Both labs stay frozen
as regression substrate; new features are built in the game per `plan-gold-and-paper-money.md`
M.10 Phase C.

## E.0 Architecture

- Three selectors on `mape`, independent and always combinable:
  - `mape.priceFlow`: `'diffusion'` (default) | `'road'` — how demand/price spreads.
  - `mape.itemFlow`: `'diffusion'` (default) | `'particles'` — how items travel.
  - `mape.workerFlow`: `'diffusion'` (default) | `'diff-gas'` | `'gas'` | `'particles'` — how workers travel (`'diff-gas'` and `'gas'` are detailed in `plan-worker-pressure.md`).
- One money kernel (`map-money-banks.js` + `map-money-particle.js` over the `map-money-gold.js`
  substrate) under every combination; no money selector. Wallet transport follows
  `mape.workerFlow`; facility revenue follows `mape.itemFlow`.
- Retired: `MAPE_ENGINE` (Diffusion / A · Catchment / B · Queue / Sites) and
  `MAPE_WORKFORCE_MODE` (Residents / Fluid field). Queue intake becomes a per-facility
  attribute consumed by both item modes. The bare `'gold'` money engine is archived.
- `mapeDiffusionTick` (`map-diffusion.js`) is the single tick for all combinations: it becomes
  mode-parametric — demand construction by `priceFlow`, transport slice by `itemFlow`,
  workforce step by `workerFlow` — with population, industry, biosphere and money steps shared.
- Availability gating like today's `mapeEngineAvailable`: a selector lists only implemented
  modes, so intermediate slices ship a consistent game.
- Every mode stays in the game; no slice deletes another mode's layer. The tick runs only the
  layers the current selection needs, so cost follows the selection: particle workers skip the
  fluid workforce pools and their companion wallets; particle items skip the per-cell transport
  push and carry coal/goods coin streams only for purchases cash on hand did not cover.
  Diffusion items remain the items default.

### Money transport per combination

| money moving for | diffusion | particles |
|---|---|---|
| item purchases (`itemFlow`) | consumption billing: buyers owe at their cell, coin streams climb the seller ask field (`mapeGoldTransport`) to the nearest receiving seller | paid at parcel admission: buyer purse → transport account + producer's owner; a shortfall becomes the ordinary bill and its coin stream |
| worker wallets (`workerFlow`) | companion wallets: gold/notes ride the fresh/depleted pools as exact mass-weighted shares (E.4) | per-worker gold/notes on the worker particle (E.6) |
| wages | site prepays into the crew present (wallet companions or worker particles); with no crew present the wage coin streams to towns | same |

The coin streams are therefore the diffusion-items settlement path, not a worker mechanism, and
diffusion workers need no separately diffusing money field: their money is the companion share.

## E.1 Selector state and dispatch rework

- Replace `mape.engine` / `mape.workforceMode` with the three fields; setters validate and
  keep ledgers whole (reuse the stock-ledger crossing used by today's engine switch).
- Enable only the existing capabilities: price `'diffusion'`, items `'diffusion'`, workers
  `'diffusion'` (the fluid field pools). Catchment and Queue code (`map-market-flow.js`,
  `map-market-demand.js`) is removed together with their options; their queue intake is
  kept as the facility intake attribute the item modes share. Sites is hidden but loaded
  until E.3 turns its price law into the `'road'` mode. Residents mode is removed.
- HUD (`hud-economy.js`): three segmented pickers — price transfer, items transfer, workers
  transfer — with the same notes style as the current engine picker. Per-session selection,
  no persistence, matching today's engine switch.
- Experiments: `mape_compare.js` (A/B engines) retires; `dom_smoke` / `map_views` update to
  the three pickers.

## E.2 Shared money kernel, bare gold archived

- Replace `mape.moneyEngine === 'particle'` string gates in `map-money-gold.js`,
  `map-money.js`, `map-seed.js` with kernel capability checks (notes/owners present), so the
  kernel is a layer over the substrate rather than a parallel engine.
- Remove the `'gold'` dispatch branch (`mapeStepMoney`, `mapeFinishSetup` else-path) and
  `mapeGoldFinishSetup`'s engine entry; the substrate functions stay (the kernel rides them).
- Retire `experiments/mape_gold_seed.test.js` (its seeding math moves into the kernel's
  budget-share seeding, already covered by `mape_money.js` and `mape_particle_money.test.js`);
  `mape_money.js` drops its `'gold'` leg.
- Gate: money residual stays ≤ 1e-9 across boot, player trade and 120 s runs; HUD money panel
  shows the kernel ledger only.

## E.3 Price by road graph (`priceFlow: 'road'`)

- Port the Sites delivered-price law into the shared tick: buyer demand propagates along the
  walkable transport graph as delivered price (terrain-speed cost per cell, roads reserved at
  1.0); mines and item piles apply the same antidemand as diffusion mode.
  Delivered ask = base value × reference stock / (stock + 1) + 0.08 × travel time in
  meadow steps (edge time = 0.5 / conductance). The gradient-facing bid is the maximum
  buyer stock price minus this haul cost, floored at zero before local stock antidemand;
  disconnected cells receive no buyer bid. CO2 keeps its shared diffusion law.
- Items under `'road'` still move by `itemFlow` (diffusion first); the Sites SoA shipment pool
  and its separate step retire. The shared factory scan (`map-factory-scan.js`) remains the one
  siting path; Sites' margin-siting weights merge into it.
- Settlement market trade (`map-trade.js`) and population intake work unchanged on the
  road-priced demand field.
- Gate: same-seed goods/population ledgers conserve; a pulse at a town reaches along fast
  ground around water (travel-time test, like the old catchment stencil checks).

## E.4 Diffusion workers with companion wallets

- Upgrade the fluid field pools to the cell-lab semantics: worker pocket gold (and notes)
  advect as exact mass-weighted companions on the workforce fields (`laborFlow.gold` /
  `depletedFlow.gold` pattern), firms prepay wages into the companions, towns tax resident
  wallets; shelter rest and settle intent follow the existing fluid model.
- The kernel reads worker money from companions in this mode and from particle wallets in E.6;
  `mapeMoneyUnitScale` and the ledgers partition both.
- Gate: worker-gold conservation (wallet companions + purses + wages in flight = seeded gold
  delta), no double taxation when a worker crosses cells mid-shift.
- **Shuttle range is an outcome, not a rule.** The job pull is a faded diffusion field, so it is
  nearly flat far from a town and the fresh wavefront stalls out: a fluid mine is staffed for
  37/4/34/44/45/0/0/0 s of 120 at 4/6/8/10/12/16/20/24 cells on flat meadow
  (`engine-differences.md`). No `MAPE_WF_*` rate fixes this — zero tiring still leaves a 14-cell
  mine unstaffed, and 2–3× walking speed staffs it only a few seconds. Do not tune the pool to
  reach the map edge: the field staffs jobs out to ~12 cells and erratically even inside that
  (the sweep is not monotone), so remote layouts belong to `workerFlow: 'particles'` and a real
  long-reach field is `plan-worker-pressure.md`.
  Cell-mode workers also have no food bag, hunger or starvation, by design (same document).

## E.5 Items by particles (`itemFlow: 'particles'`) — shipped

- Port the lab goods kernel to game scale (64×64): preallocated SoA parcels — resource,
  amount, haul cost, payee, origin, position, heading, wait timer; gradient stepping with
  terrain speed; spoilage on food only; payment split to the transport account and the
  producer's owner via the kernel revenue path.
- No destruction by pool cap: parcels of one item, payee and origin on one cell coalesce into
  one slot, moving or resting; a full pool launches nothing and stock waits in its depot. Pool
  size scales with map area (1.5 slots per cell; lab: 2048 on 48×28).
- Game mapping (`map-parcels.js`, settlement in `map-money-sales.js`):
  - Sources and buyers come from the shared intake law: a cell buys item r when
    `mapeIntakeRate(r, cell) > 0` (towns: coal, goods, logs, food — never iron; general
    factories: coal + iron; charcoal/wood works and building sites: logs). Stock of r at any
    other cell is depot stock — mine and factory output, workshop goods, sawmill logs at cut
    cells, stock left by a mode switch — and launches parcels. Buyer stock stays put and is
    consumed by the shared metabolism.
  - Launch: one parcel per depot cell and item per tick when the demand field rises toward a
    neighbor; size = max(unit, stock × the diffusion haul fraction), `unit` = 0.25 items (food
    0.5), a smaller remainder after 2 s without a launch.
  - Motion climbs the demand field (`priceFlow` decides how it is built) along 4-neighbor
    edges at `MAPE_FLOW_SPEED × tune.haul × c × rise / (rise + MAPE_GRAD_REF)` cells/s, capped at
    0.45 cells per tick, with a heading smoothed over 0.18 s; food keeps its quarter speed;
    water is never entered.
  - Cost basis: production cost is already paid through the shared wage stream, so a parcel's
    cost basis is the haul it has absorbed: effort (`MAPE_WORKFORCE_PER_UNIT` worker-seconds per
    item per edge / c) × local wage. Haul effort also counts into `mape.transportWork`.
  - Antidemand: every parcel, moving or resting, takes the same stock antidemand as cell
    stock, so a crawling load digs its own pit and leaves a flat plateau as diffused stock
    would.
  - Doorstep: demand peaks sit beside a buyer, whose own stock digs its cell down; a parcel
    beside a buyer with room hands over across that last edge and pays its haul.
  - Room: metered facilities admit up to their queue limit; unmetered buyers hold 8 s of
    their own use (`MAPE_INTAKE_PARCEL_SEC`), the rest waits on the cell.
  - Sawmill yard: unsold logs on the road launched from a cutting patch count toward its yard
    limit, so a crew does not out-cut its market.
  - Billing parity with the three-stream money substrate: coal is priced at towns and general
    factories (`priceCoal`), goods at towns (`priceGoods`); iron, logs and food carry no price
    stream yet and admit on room alone. Consumption billing skips coal/goods purchases in this
    mode (wages unchanged), so no unit is billed twice.
  - Payment at admission from cash on hand, gold first then accepted notes:
    `min(pay, haul cost)` → kernel transport account, rest → the payee owner's cash and
    receipts; ownerless producers (workshops) pay their nearest town purse. What cash does not
    cover becomes the same `owed` bill diffusion writes on use, paid later from the buyer's
    purse through the ordinary bill streams. Buyers keep calling while short, as under
    diffusion billing: a hard cash gate on demand left broke-but-earning towns unsupplied and
    cut survey coal to 52%.
  - The transport account drips back to resident wallets by population with a 10 s time
    constant (lab T0), notes likewise; it counts in the kernel banked total and the note drift.
  - Switching back to diffusion drops every parcel into the stock of its cell, so the goods
    ledger stays whole.
- Render: the amount view draws one dot per load (area ∝ amount) instead of flow traces; the
  inspector shows loads on the cell.
- Gate (`experiments/mape_parcels.test.js`): parcel ledger launched = admitted + spoiled +
  in flight exact; goods ledger < 1e-7, money residual < 1e-9 and note drift < 1e-9 in both
  price modes on all scenes; exact replay; switch-back conserves stock; scenes a/b deliver
  ≥ 90% of diffusion coal. Measured 60–180 s window on the survey (diffusion → particles):
  coal 261 → 244, goods 189 → 308, food 2065 → 1966 with 257 spoiled in transit, tick
  2.4 → 1.9 ms; scene a coal 348 → 375, scene b 151 → 195.

## E.6 Workers by particles (`workerFlow: 'particles'`)

- Port the lab worker system: SoA worker particles with stable ids, carried gold/notes,
  life-cycle states (walk job → shift → home → forage), entry wages, personal comfort, split
  cooldown/inheritance, prolonged empty-bag removal; towns keep rooms and wait pools as
  facility attributes.
- Population dynamics run on the particle substrate (intake, satisfaction, splits, starvation);
  `mape.pop` becomes a binned view of resident workers for rendering and money unit scale.
- Identity-only features gate to this mode: watched-worker diary, wealth dot-plot, house
  owners later. In `'diffusion'` those panels state the limitation.
- Gate: worker money conservation across shifts/splits; population ledger (births + intake −
  deaths = Δ workers); both worker modes pass the same monetary signature checks with different
  magnitudes (the `prototype/shared/credit-parity.test.js` pattern, game-side).
- Minimal slice first (user decision 2026-12-06): SoA substrate, walk-job → shift → walk-home
  lifecycle, tick dispatch, wage billing into carried gold with rest-time banking, walker bins
  feeding `mapeWorkPresent`, both modes green on the standing suite. Founding, foraging, splits,
  identity panels and the population-on-particles rewrite defer to the rest of E.6; the full
  gate above lands with them.

## E.7 Combination matrix and close-out

- All sixteen combinations (`2 × 2 × 4`) run one reference scene each; smoke invariants hold per combination
  (money residual, goods/workforce conservation, finite prices, no NaN).
- `experiments/` matrix gate replaces per-engine probes; README gains the three pickers.
- Manual pass list (L2): place/remove a town under each price mode and watch demand respond;
  cut a mine's buyer under each item mode and watch stock pile or flow; starve a settlement
  under each worker mode and watch intake, rest and founding behave.

## Sequencing and validation

- Slices land in order E.1 → E.7, one green slice per commit group; scope per slice is its own
  L0 (`node --check`) + L1 (`smoke`, `dom_smoke`, touched `mape_*`) + the slice gate above;
  L2 full suite at E.2, E.5, E.6 and E.7.
- Standing gates that must stay green throughout: `smoke.js`, `dom_smoke.js`, `map_views.js`,
  `mape_money.js`, `mape_particle_money.test.js`, both lab suites (untouched).
- The labs are never loaded by the game; ports are written in game style (plain globals, SoA,
  no allocations in the hot loop) following `AGENTS.md`.

## Non-goals

- No money-engine selector: the kernel is always the money layer; its credit/issuer/strategy
  controls stay as today.
- No third price or item mode; roads stay a transport-speed reserve until `draft/road-transport.md`
  matures.
- No lab changes; parity disagreements are settled by the draft, not by editing frozen labs.
