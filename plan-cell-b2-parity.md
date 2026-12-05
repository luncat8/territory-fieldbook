# Cell money engine parity plan (`prototype/cell-diffusion-B2/`)

Standalone design for updating `prototype/cell-diffusion-B2/` to parity with `prototype/particle-transfer-b2/` on shared monetary, resource-chain and founding rules **without altering the Eulerian cell engine's continuous flow dynamics or visual responsiveness**.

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
- Ranked individual worker wealth dot plot (`WorkerWealth`). The facility profit series of the same panel is shared by both labs (`plan-worker-wealth.md` W.6).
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

## C.3 Free-workforce firm founding on cells (`founding.js` in `prototype/cell-diffusion-B2/`)

- **Idle fresh-worker density:** each tick, empty walkable cells with unpulled fresh workforce `idleFresh = labor[i] * laborFlow.still[i]` splat `idleFresh` into a `5×5` gather buffer (`idleGrid`). Require at least `0.6` workforce for six consecutive seconds in a catchment before it can anchor a firm; a starting commute is not sustained unemployment. Track the highest eligible idle anchor at write time (matching `Settlements.pledge`, without a separate anchor-search pass).
- **Siting scan (every 150 ticks, with a 360-tick founding cooldown):** around the anchor (`radius = 6`), evaluate empty walkable non-claimed cells reachable through non-water cells by net margin (`outputPrice * yield - inputCosts`) and resource gates:
  - `ECONOMY_MINE` on deterministic coal-deposit mask where `priceCoal` clears labor + margin;
  - `ECONOMY_SAWMILL` where `forestShare > 0.3` and `priceWood` clears gate;
  - `ECONOMY_FARM` on moist legal plots where `priceFood` clears seasonal labor cost;
  - `ECONOMY_FACTORY` where both `priceGoods` margin and reachable `coal` exist.
- **Construction (`draft/company/new-construction-build.md`):** new firms enter `building[i] = 1` with `0` minted gold. Building one firm takes `1` labor and `0.3` wood, at up to `0.12` labor/second scaled by terrain build ease. Construction bids pull normal wood deliveries and on-site labor, with entry wages and timber billed through existing accounting. Sawmills/farms may slowly clear unclaimed forest using additional builder labor; cleared trees become physical zero-cost timber plus litter, never disappear. Paid timber loses its proportional paid share/cost when consumed; shift workers become depleted with their exact wallets intact. Production and scale adaptation remain off until construction completes.
- **Contention and lifecycle:** keep at least a six-cell catchment between same-kind firms. Construction labor bids cool to zero on a full builder pool; wood bids depend on remaining build requirements, independently of pool occupancy. Only building firms are added to timber buyers; finished mines/factories/farms/sawmills must not intercept or bill passing timber. Erase/reset clears project state without destroying existing material stocks. Show construction progress in markers, tooltips and copy diagnostics.

---

## C.4 Shared owners, bank loans & optional credit notes (`owners.js`, `banks.js`, `currencies.js`)

- **Owner accounts over cell actors (`O2` default, `O1` toggle):**
  - Bind each firm cell to an `OwnerRegistry` account (`facilityOwner[i]`). Multiple firms can share one owner's cash and debt (`1 / facilities[o]` per-site buying budget).
  - Keep `GoldMoney.streams` unchanged for map visuals: when seller coins arrive at firm cell `i` (`settle`), they credit `owners.cash[ownerAt(i)]` rather than an isolated cell purse.
- **Bank & credit notes (`F1` gold loans + `F3` credit notes toggle):**
  - Port the compact SoA `GoldBank` and `Currencies` (`CURRENCY_CAP = 2`, `CONSENT_ALL` / `CONSENT_SELECTIVE`) so newly founded zero-purse cell firms borrow working capital from the bank to pay `payOnEntry` wages and repay from arriving seller coin streams.
  - Keep each lab's saved prefs local, with Copy/Import JSON interchange for shared controls: starting gold (including fractional values), O1/O2 ownership, bank on/off, credit notes, selective consent, topology and view switches. Import validates before mutation and starts one new reference map; it never transfers a saved world. Cell imports accept credit/consent (ported in C.4) and two issuers (C.5), and explicitly reject unsupported particle charter, transport and depot modes rather than silently changing the experiment. Shared knobs do not imply identical starting allocations or transport/worker rules.
  - Expose the same experiment bench controls (`0 / 1 / 10 g/w` reset preset, `Credit notes`, `Selective consent`, `Copy/Reset prefs`) in `prototype/cell-diffusion-B2/index.html` so both B2 labs can be compared side-by-side under identical monetary settings.

---

## C.5 Two note issuers on cells (`currencies.js`, `banks.js`, `gold.js`, `owners.js`, `simulation.js`)

- **Per-issuer note companions:** every note holder has one column per issuer slot (`CURRENCY_CAP = 2`): town
  purses, resident purses, firm tills, owner wallets, custody, the carried `laborFlow`/`depletedFlow` wallets and
  each payment stream. Slot 0 keeps the single-issuer names (`notePurse`, `noteResident`, `noteTill`,
  `owners.notes`, `flow.notes`). Proportional moves (transport edges, spills, deaths, rest) move every slot by the
  same share. Per-issuer conservation is `issued − retired = public holdings + bank-held`.
- **Payment streams advect value:** a stream's transported stock is gold + notes. Gold (`coin`) and each issuer's
  notes ride along as exact companions, so note payments reach the seller like coin does.
- **Issuers preset (`1` / `2`, resets the map):** Bank B is a second `CellBank` (`slot 1`). The scenario bank
  charter splits evenly between the two banks. Odd owners borrow from Bank B and repay in its notes (particle
  lab rule). Payers spend notes first, slot order; firms and workers take either issuer.
- **Consent:** under `CONSENT_ALL` towns accept both issuers while unsuspended. Under `CONSENT_SELECTIVE`, Rich
  towns take gold only, and non-Rich towns split west (Bank A) / east (Bank B). A suspended issuer loses
  acceptance. Towns tax, rest and pay bills only in issuers they accept.
- **Not ported (no cell counterpart):** owner-funded charter (cell scenario gold is seeded into towns, so owners
  hold no gold to charter from), retained transport fees `T1` (cell transport has no fee-taking carrier) and map
  output `D0` (a cell's output already is its stock). Bench import keeps rejecting these with an explicit message.

---

## Relationship to main-game `map-money-gold.js`

`map-money-gold.js` in the main game is an earlier B1 port (`price-model-b`). Do **not** maintain three diverging money implementations at once:
1. Validate Stages `C.1–C.3` (and optional `C.4`) in `prototype/cell-diffusion-B2/` first, verifying that continuous visual dynamics stay crisp.
2. When porting to the main game, keep `mapeMoney` (`map-money.js`) as the single game interface so both `'cell-b2'` (upgraded `map-money-gold.js`) and `'particle'` (`map-money-particle.js`) share the same owner/bank accounting kernel and differ only in transport substrate.

---

## Validation

- **L0:** `node --check` on all touched files in `prototype/cell-diffusion-B2/`.
- **L1:** `node --test` in `prototype/cell-diffusion-B2/`:
  - Existing cell-lab behavioral and conservation checks (updated only where `setActor` placement-minting fixtures explicitly opt into scenario funding).
  - Closed-economy scale invariance: `0.5`, `1` and `10 g/worker` runs match normalized coal, goods, wood, food and labor throughput without low-gold stalls.
  - Zero placement minting: placing/erasing towns and founding firms/hamlets conserve `seeded + mined === total()` to `< 1e-11`.
  - Gold-mine wood gate: cutting off sawmill wood halts gold extraction after initial timber runs out; restoring wood restarts extraction.
  - Cell firm founding: sustained idle fresh `labor` near forest + wood demand founds and builds a working sawmill with `0` minted gold, including through full simulation ticks. Temporary congestion, absent inputs, water barriers and reserved plots must not found unsuitable firms.
  - Construction lifecycle: delivered wood and labor gates, exact paid-stock/wallet accounting, forest conversion, cooldown, torus/bounded edges, erase/reset and finite garden label numbering.
  - Bank loop (C.4): a zero-purse founded sawmill borrows `F1` gold (and `F3` credit notes when enabled), pays `payOnEntry` wages into `laborFlow.gold`, and repays principal + interest from `PAY_WOOD` stream receipts.
  - Two issuers (C.5): per-issuer note drift `< 1e-9` and gold conservation over a credit-on reference run; odd owners hold only Bank B notes; selective consent splits western/eastern towns; note payments reach sellers through the stream companions (no notes left at payer cells).
- **Shared bench checks:** `node --test prototype/shared/*.test.js`; copy/import both directions with bank disabled and fractional starting gold, reject unsupported cell modes without changing the world, and verify file-origin storage denial does not break boot. Type JSON without triggering playback/help shortcuts. At narrow widths the inspector must not cover controls.
- **L2 (manual feel & visual pass in `prototype/cell-diffusion-B2/index.html`):**
  - Flow arrows on Coal, Goods, Wood, Food, Labor, Depleted and Gold views remain smooth, continuous and immediately responsive to placing/removing actors — no pulsing freezes or dead rings.
  - A sustained idle workforce near an unmet commodity bid creates a construction site; its hollow marker fills a progress arc, tooltip reports percent built, and production starts only on completion. Inspect mine/factory wood deliveries and farm/sawmill forest clearing. Erasing an unfinished site preserves stocks; resetting removes every construction marker.
  - Switching `0 / 1 / 10 g/w` on reset keeps identical smooth motion while price legends rescale naturally.
  - Placed towns start broke and earn gold from resting commuters rather than conjuring gold on click.
