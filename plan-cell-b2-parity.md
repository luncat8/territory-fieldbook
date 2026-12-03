# Cell money engine parity plan (`prototype/price-model-b2/`)

Standalone design for updating `prototype/price-model-b2/` to parity with `prototype/particle-transfer-b2/` on shared monetary, resource-chain and founding rules **without altering the Eulerian cell engine's continuous flow dynamics or visual responsiveness**.

Source drafts: `draft/particle_transfer_model.md`, `draft/economy-money-bank.md`, `draft/town-settlement.md`, `draft/workers-food.md`, `draft/company/`.

---

## Substrate boundary: what stays Eulerian vs what is particle-only

### Must remain unchanged (preserves the cell engine's look and feel)

- **Continuous cell-to-cell advection (`PriceEconomy.transport`):** fractional uphill flow every tick (`outflow = stock * rate * dt * slope / (slope + knee)`), normalized `receiving` room admission, smoothed cell headings (`headX, headY`) and live `flowX, flowY` arrow fields. Never introduce discrete batch thresholds (`SPAWN_UNIT`) or parcel timeouts into the cell engine.
- **Counter-flowing payment streams (`GoldMoney.streams`):** goods flow uphill along buyer `price*` fields while coin payments flow uphill along seller `ask` fields, keeping visible two-way trade currents on the Gold view.
- **Companion cell fields (`laborFlow.gold`, `depletedFlow.gold`, `depletedFlow.intent`, `woodFlow.paid`, `foodFlow.paid`):** worker pocket money, settle intent and commercial cost basis move as exact mass-weighted companions on each edge.
- **Town `Harvest` stores & household wild gathering (`harvest.js`):** idle town labor gathers nearby wild food and wood (`paid = 0`) while funded towns simultaneously bid for sawmill timber and farm grain (`paid > 0`), consuming wood for upkeep and room construction.

### Particle-only by design (do not force into the cell substrate)

Per `draft/workers-food.md` and `draft/particle_transfer_model.md`, features requiring persistent individual person identity belong only to the particle engine:
- Single-worker life history and click-to-watch diary (`WorkerTracker` / `TrackedPanel`).
- Ranked individual worker wealth dot plot (`WorkerWealth`).
- House-owning workers who commute back to a personal home (`draft/workers-food.md`).

---

## C.1 Monetary hygiene & scale invariance (`gold.js`, `simulation.js`, `towns.js`, `workforce.js`, `actors.js`, `farms.js`)

1. **One-time scenario starting gold (`M.1`):**
   - Seed `initialHistoricalGold = startGoldPerWorker * totalInitialPop` **once** during `reset()` across initial towns/owners/bank; record in `money.seeded`.
   - `setActor(i, ECONOMY_TOWN)` during interactive editing or dynamic founding mints **`0` gold** and **`0` free food/wood** (`harvest.placed` seeds initial stores only inside `reset()`). Erasing a town moves its municipal `purse[i]` into a non-dripping `custody` bucket rather than injecting unowned wage coins.
2. **Replace cash rebates with fee cooling (`surplusCool`):**
   - Remove the direct municipal `civic` cash transfer from `purse[i]` into `workerPurse[i]` in `GoldMoney.collectTax`.
   - Instead, when an uncrowded town's spendable treasury exceeds `2.5×` its operating reserve, `TownPolicy.townRestTax(i)` cools via `surplusCool(i)` so municipal surpluses recycle naturally through cheaper worker rest and stronger commodity bids.
3. **Adaptive nominal scale (`money.unitScale()`):**
   - Define `money.unitScale()` from live circulating money per population-equivalent (`(seeded + mined + activeNotes) / max(1, totalPopEquivalent)`).
   - Scale `[g^1]` nominal anchors (`SAWMILL_GATE`, `FARM_GATE`, `PRICE_GATE`, `SPLIT_GOLD_FLOOR`, `homeRestBid`, `homeValueBid`, `refFee`) and field slope knees (`GRADIENT_KNEE` relative to live field peak) with `unitScale()` in `derived` mode so `0.5`, `1` and `10 g/worker` produce identical real flow patterns without low-gold stalls.
4. **Halo-safe multi-input firm bids (`ActorOptimizer.firmBids`):**
   - Cap `ITEM_LABOR` inside multi-input `otherCost` at `min(priceLabor[i], entryWage(i))` so a rich gold mine's diffused `priceLabor` halo next door never zeroes a profitable factory's `coal` bid.

---

## C.2 Gold-mine timber input & Monastery gardens (`actors.js`, `simulation.js`, `harvest.js`, `farms.js`)

1. **Gold mine requires delivered wood (`G2`):**
   - Add `ECONOMY_GOLD` to `woodFlow.buyers` (`(1 << ECONOMY_TOWN) | (1 << ECONOMY_GOLD)`).
   - Extend `recipes[ECONOMY_GOLD]` inputs to `[{ item: ITEM_WOOD, need: GOLD_WOOD }, { item: ITEM_LABOR, need: GOLD_LABOR }]` so `firmBids` posts a derived `priceWood` bid from the mine and `stepFirm` consumes delivered timber per gram of extracted gold.
   - Seed a small recorded initial timber stock (`GOLD_START_WOOD` in `seededWood`) on reference gold mines at `reset()` so zero-gold bootstrap scenes extract their first shift before buying sawmill deliveries.
2. **Monastery gardens (`ECONOMY_GARDEN`, `draft/workers-food.md`):**
   - Add optional `ECONOMY_GARDEN` tool/actor in `LandFirms` + `Harvest`: claims fertile surrounding plots like a farm, harvests seasonal zero-cost food (`paid = 0`, `sell = 0`), and injects a local free-food pull used by nearby hungry towns/workers at `0` gold before `STARVE_SECONDS` can trigger.

---

## C.3 Free-workforce firm founding on cells (`founding.js` in `prototype/price-model-b2/`)

- **Idle fresh-worker density:** each tick, cells with unpulled fresh workforce `idleFresh = labor[i] * laborFlow.still[i]` splat `idleFresh` into a `5×5` gather buffer (`idleGrid`), tracking the highest-idle anchor at write time (matching `Settlements.pledge` with zero map rescans).
- **Siting scan (every `FIRM_SCAN_TICKS`, with cooldown):** around the anchor (`radius = 6`), evaluate empty walkable non-claimed cells by net margin (`outputPrice * yield - inputCosts`) and resource gates:
  - `ECONOMY_MINE` on deterministic coal-deposit mask where `priceCoal` clears labor + margin;
  - `ECONOMY_SAWMILL` where `forestShare > 0.3` and `priceWood` clears gate;
  - `ECONOMY_FARM` on moist legal plots where `priceFood` clears seasonal labor cost;
  - `ECONOMY_FACTORY` where both `priceGoods` margin and reachable `coal` exist.
- **Construction (`draft/company/new-construction-build.md`):** new firms enter `building[i] = 1` with `0` minted gold, draw construction wood (`woodFlow` buyer while building, or self-cleared forest for sawmills/farms) plus local `labor[i]` until `FIRM_BUILD_WORK` completes, then open as active firms.

---

## C.4 Shared owners, bank loans & optional credit notes (`owners.js`, `banks.js`, `currencies.js`)

- **Owner accounts over cell actors (`O2` default, `O1` toggle):**
  - Bind each firm cell to an `OwnerRegistry` account (`facilityOwner[i]`). Multiple firms can share one owner's cash and debt (`1 / facilities[o]` per-site buying budget).
  - Keep `GoldMoney.streams` unchanged for map visuals: when seller coins arrive at firm cell `i` (`settle`), they credit `owners.cash[ownerAt(i)]` rather than an isolated cell purse.
- **Bank & credit notes (`F1` gold loans + `F3` credit notes toggle):**
  - Port the compact SoA `GoldBank` and `Currencies` (`CURRENCY_CAP = 2`, `CONSENT_ALL` / `CONSENT_SELECTIVE`) so newly founded zero-purse cell firms borrow working capital from the bank to pay `payOnEntry` wages and repay from arriving seller coin streams.
  - Expose the same experiment bench controls (`0 / 1 / 10 g/w` reset preset, `Credit notes`, `Selective consent`, `Copy/Reset prefs`) in `prototype/price-model-b2/index.html` so both B2 labs can be compared side-by-side under identical monetary settings.

---

## Relationship to main-game `map-money-gold.js`

`map-money-gold.js` in the main game is an earlier B1 port (`price-model-b`). Do **not** maintain three diverging money implementations at once:
1. Validate Stages `C.1–C.3` (and optional `C.4`) in `prototype/price-model-b2/` first, verifying that continuous visual dynamics stay crisp.
2. When porting to the main game, keep `mapeMoney` (`map-money.js`) as the single game interface so both `'cell-b2'` (upgraded `map-money-gold.js`) and `'particle'` (`map-money-particle.js`) share the same owner/bank accounting kernel and differ only in transport substrate.

---

## Validation

- **L0:** `node --check` on all touched files in `prototype/price-model-b2/`.
- **L1:** `node --test` in `prototype/price-model-b2/`:
  - Existing 74 cell-lab behavioral and conservation checks (updated only where `setActor` placement-minting fixtures explicitly opt into scenario funding).
  - Closed-economy scale invariance: `0.5`, `1` and `10 g/worker` runs match normalized coal, goods, wood, food and labor throughput without low-gold stalls.
  - Zero placement minting: placing/erasing towns and founding firms/hamlets conserve `seeded + mined === total()` to `< 1e-11`.
  - Gold-mine wood gate: cutting off sawmill wood halts gold extraction after initial timber runs out; restoring wood restarts extraction.
  - Cell firm founding: idle fresh `labor` near forest + wood demand founds and builds a working sawmill with `0` minted gold.
  - Bank loop (C.4): a zero-purse founded sawmill borrows `F1` gold (and `F3` credit notes when enabled), pays `payOnEntry` wages into `laborFlow.gold`, and repays principal + interest from `PAY_WOOD` stream receipts.
- **L2 (manual feel & visual pass in `prototype/price-model-b2/index.html`):**
  - Flow arrows on Coal, Goods, Wood, Food, Labor, Depleted and Gold views remain smooth, continuous and immediately responsive to placing/removing actors — no pulsing freezes or dead rings.
  - Switching `0 / 1 / 10 g/w` on reset keeps identical smooth motion while price legends rescale naturally.
  - Placed towns start broke and earn gold from resting commuters rather than conjuring gold on click.


## Implementation checkpoint — 2026-12-03

C.2 engine/UI work is implemented and its six focused regressions pass. **The full lab is not green yet:** `node --test` reports **74 pass / 6 fail / 80 total** (68/74 original checks plus 6/6 new checks; baseline was 49/74). No existing assertion or throughput threshold was relaxed. C.3 and C.4 are still unimplemented; full nominal-scale equivalence and L2 visual validation remain outstanding.

### Changes and fixture diagnoses

- Gold mines now buy/advertise/consume wood. Reference reset records 0.6 bootstrap wood per mine in `harvest.seededWood`; interactive placement gets none. Consuming wood expenses its cost, removes its proportional `paid` fraction and records disposal/usage. The wage helper follows labor's new recipe index.
- Optional Monastery gardens reserve legal fertile plots using `LandFirms.plotOwner`, produce seasonal noncommercial food, and distribute continuous local free rations to nearby needy town households before starvation updates. They reserve land rather than stamping industrial wasteland. Erasing releases plots; food already grown remains physical stock. This is an aggregate-cell household-gathering adaptation, not particle worker identities or a new transport mode.
- Garden tools, actor badges/markers, diagnostic labels and UI smoke coverage are wired. The continuous transport kernel, flow arrows, payment streams and companion advection are unchanged. No particle-lab files were changed.
- Synthetic behavioral scenarios that assumed placement funding now call explicit `scenarioTown` helpers (the same recorded gold/store endowment as reset). These are opt-in test fixtures, never production placement hooks. Synthetic gold wage scenarios explicitly supply recorded bootstrap timber. Editor/conservation and intentionally broke-town scenarios retain raw `setActor` calls.
- Diagnosed placement-funding failures: isolated residents were being evicted from broke towns; commodity-price/arrival/seam tests had zero taxpayer cash and hence zero bids; sawmill/farm scenarios had no funded commodity buyer; tax/appeal/vacancy/wealth-class scenarios had zero savings, making tax comparisons or eviction wallets degenerate. Explicit endowments resolve those assumptions without restoring click-to-mint behavior. The new wood requirement also explains the wage-split fixture's otherwise empty shift and NaN per-worker result.
- Reference-map wood production and the mined-gold inflation comparison now pass after adding mine timber demand. The new regressions separately check wood cutoff/restart, commercial timber billing, bootstrap-only seeding, free garden food with paid stock preserved, plot release, and repeated zero-money town/garden edits (1e-11 gold tolerance).

### Six remaining original failures (assertions preserved)

| Check | Diagnostic observation after explicit scenario funding |
|---|---|
| Mixed wild forage / commercial farm billing (`farms.test.js`) | Farm never hires or claims plots. At 25s food bid ~0.194 at farm versus scaled farm gate ~0.517, with abundant free forage supplying the town. Diagnose commercial startup/demand before changing any fixture beyond its funding. |
| Factory / mine / town profits (`simulation.test.js`) | At 45s factory profit ~0.0119 versus >0.05 assertion, mine ~0.000018 versus >0.005, town ~0.253, population ~12.17. Wages and trade are positive. |
| Supplied town vs rival (`simulation.test.js`) | At 40s goods ~11.97 passes >5; population ~12.70 vs rival ~10, below the required +6 contrast. Food sat=1 and no starvation. |
| Anti-siphon wage capture (`worker-money.test.js`) | Supplied-town gold gain ~0.928 vs required ~0.962 (30% of ~3.205 mined); idle bystander gain only ~0.000378. Wage stream remains negligible. |
| Worker/town pool balance (`worker-money.test.js`) | Active-factory workload ~0.03765 vs >0.05, idle=0; active/idle pool ~0.400/0.153, town/quiet ~0.336/0.215. |
| Full healthy / shrinking town appeal (`worker-money.test.js`) | Full home bid ~2.963 vs dying ~0.778 (required contrast >5×). Unsupplied shrinking town still gets a spare-capacity comfort lift; inspect `restComfort` against the draft before altering the check. |

Before assuming C.1 complete, examine the still-fixed experimental `fieldKnee`, nominal floors/home-field units, and the fact that `surplusCool` is in `townRestTax` but not `townEffectiveMult` (used by ongoing living-tax collection). These are investigation leads, not verified fixes.

### L2 click-through (not performed)

1. Open `prototype/price-model-b2/index.html`, select Wood, Labor and Gold in turn; step/run the reference map and confirm smooth two-way flows and nonzero sawmill production.
2. Place a gold mine interactively: no free timber or cash should appear. Supply real timber and workers and verify extraction starts; remove delivery and let the stock run out.
3. Place Garden on fertile empty land, inspect its surrounding reserved plots, and run through the six-second growing season. Nearby broke households should receive free food without commercial food bills. Erase it and check the plots become available again while existing food remains.
4. Place/erase towns and check seeded gold does not change. Check all resource-view arrows still respond immediately and continuously.
5. Repeat wrap/bounded topology switching, inspect garden markers/tooltips, and copy diagnostics to confirm the new actor does not break rendering.
6. Monetary reset presets and bank/credit toggles await C.4; their side-by-side visual validation cannot yet be claimed.
