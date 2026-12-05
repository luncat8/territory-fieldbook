# Economy Engines Guide — Plain-English Trade Mechanics, Cell vs Particle Parity & Draft Audit

This document explains in plain game terms:
1. How item movement and trade currently work in `prototype/particle-transfer-b2/` — and what strange terms like **slots**, **attempted admission**, and **cash-rejection** actually mean.
2. Which features in `prototype/particle-transfer-b2/` (particle model) correspond to `prototype/cell-diffusion-B2/` (cell money model), where the cell model fell behind, and what is particle-only by nature.
3. Where previous agents misunderstood or drifted away from `draft/` in either engine.

For the concrete step-by-step fix roadmaps, see [`plan-particle-trade-natural.md`](../plan-particle-trade-natural.md) and [`plan-cell-b2-parity.md`](../plan-cell-b2-parity.md).

---

## 1. How Item Movement & Trade Work in the Particle Engine

### The basic loop (4 simple steps)

Every resource price (`priceCoal`, `priceGoods`, `priceFood`, `priceWood`) is a smooth heatmap on the grid: buyers (towns and factories) raise the price at their cell, and that signal spreads outward and fades with distance. Physical items are moving cargo parcels ("carts") that climb uphill on that price map:

1. **Barn / internal depot (`spawnAmount`):** When a mine, factory, or farm produces output, it goes into that building's own storage buffer together with how much it cost to make (`spawnCost`). Once enough accumulates to form one parcel (`0.15` coal, `0.36` food, `0.06` goods) **and** a neighboring cell offers a higher price than the building's cost + 4% margin, one parcel steps onto the map. *(Exception from `draft/`: felled forest logs appear directly on the cut forest cell.)*
2. **Walking uphill on the map (`stepMove`):** Each tick, the parcel steps toward higher price. Moving across terrain adds **transport cost** to the parcel (`transportCost`). Food and comfort goods slowly lose a tiny fraction to spoilage; coal and wood have zero rot rate. At any moment, the parcel's current break-even price is `(factoryCost + transportCost) / amount` — that is what colors the dot on screen.
3. **Arriving at a buyer (`admitKind`):** When the parcel steps onto a buyer cell (e.g., coal reaching a factory or town) and the buyer's posted price covers the parcel's break-even price, the buyer buys as much of the parcel as fits in its **warehouse room** (`cap - stock`) and **spendable money** (`cashAt`).
4. **Splitting the payment:** Out of what the buyer pays (`buyerPay`):
   - First, accumulated **transport cost** goes to the Transport account (`min(buyerPay, transportCost)`).
   - Everything left goes to the **producer's owner** (`buyerPay - transportPaid`), giving exact profit `buyerPay - (factoryCost + transportCost)` without creating or losing a single coin.

---

### What those strange terms actually mean (and whether they fit the game)

#### A. "Slots" (three unrelated things share this word in the code)

| Term in code/reports | Plain meaning | Fits `draft/`? |
|---|---|---|
| **1. Worker & room slots** (`shiftSlots`, `poolSlots`, `rooms`, `waitCap`) | How many active workstations a firm has, how many beds a town has, and how many extra workers can wait in the entry queue so shifts stay seamless without gaps. | **Yes — natural.** Directly implements `draft/workers-food.md` (slots + waiting pool). |
| **2. Goods-pool array slots** (`MAX_GOODS_PARTICLES = 2048`) | A fixed technical array size in JavaScript (`Float64Array(2048)`) used to avoid memory allocation per frame. Each moving dot on screen takes 1 array index regardless of whether it carries `0.01` or `5.0` coal. | **Technical detail leaked into gameplay.** When all 2,048 indices fill up, `emit()` destroys newly cut wood into `spoiled`! An array cap should hold items at the source, never destroy goods. |
| **3. Currency slots** (`slot 0`, `slot 1`) | Array column `0` = Bank A paper notes, column `1` = Bank B paper notes. | **Internal data layout only** (not a game mechanic). |

#### B. "Attempted admission" (`arriving[p] = 1` vs `admitKind`)

- **Plain meaning:** Imagine 5 coal carts reach the same town gate on the same frame, carrying `0.75` coal total, while the town warehouse only has room for `0.20` coal (or cash for `0.20` coal). The code handles this in two passes:
  1. **Pass 1 ("attempted admission" in `stepMove`):** All 5 carts see the town wants coal and has *some* room and money, so all 5 line up at the gate (`arriving = 1`).
  2. **Pass 2 ("actual admission" in `admitKind`):** The gatekeeper buys from Cart #1 (`0.15`), buys `0.05` from Cart #2, and now the town is full/out of money. Cart #2 (with `0.10` left) and Carts #3–#5 are **not admitted** this tick — they wait outside as the town's visible arrival queue (`buyerQueue`), which cools the town's price bid down so mines stop sending more.
- **Verdict:** **The underlying idea (lining up at a warehouse gate) is natural, just badly named.** The trouble came when Pass 1 and Pass 2 disagreed on whether the buyer actually had enough money — which created "cash-rejection" below.

#### C. "Sub-dust cash rejection" (and the "timeout loophole")

- **Plain meaning:** Suppose coal costs `1 gold/unit` and a town has **`0.001 gold`** left in its treasury (`> 0`, but almost empty). A cart with `0.15` coal arrives:
  1. Pass 1 checked *"does the town have `> 0` gold?"* → **Yes (`0.001 > 0`)!** So the cart marked itself "arriving" and reset its "stuck timer" (`waitTicks = 0`).
  2. Pass 2 checked *"how much coal can `0.001 gold` buy?"* → Only `0.001` units. Earlier, an agent added a rule: *"Never shave off microscopic crumbs smaller than `SPAWN_DUST = 0.006` when a buyer already has stock, or waiting queues get sliced into hundreds of tiny dust dots."* So Pass 2 **refused** the sale ("sub-dust cash rejection").
  3. Next tick, Pass 1 again saw `0.001 > 0`, reset the timer to `0`, and Pass 2 again refused! Over 1,600 carts parked forever outside nearly-empty buyers until the 2,048 particle array filled up.
- **How the last agent patched it (`goods.js` `stranded()`):** They stopped resetting `waitTicks` until Pass 2 actually buys something, and if a cart waits **720 ticks (`12 seconds`)** without moving or selling, `stranded()` **deletes the cart into `spoiled` and writes off its cost** so the array slot opens up.
- **Why your intuition felt something is wrong — you are right!**
  1. **Why was a town with `0.001 gold` advertising a `1 gold` buy price in the first place?** If a buyer cannot even afford one minimum `SPAWN_DUST` purchase at its own bid, its effective bid and gate check should simply be `0` — then Pass 1 and Pass 2 never disagree!
  2. **Deleting coal and wood after 12 seconds (`stranded()`) violates `draft/particle_transfer_model.md` ("food faster deplete, ore dont deplete")!** Right now, if coal or logs sit unsold at a full factory or road saddle for 12 seconds, they literally evaporate into "spoiled" (`74%` of all produced food and thousands of coal units in long runs vanish this way) just to recycle array slots!
  3. **Why did slots fill up at all on a tiny 48×28 map?** Because parcels are tiny (`0.06`–`0.36` units) and **waiting parcels on the same cell never combine**. If 30 coal parcels stop at one full factory gate, they occupy 30 array slots instead of merging into **1 coal pile** of `4.5` units on that cell!

#### D. Automatic "Input Trade Credit" (`bookInputDebt` in `goods.js`)

- **Plain meaning:** Even if a factory has **zero gold**, an agent added `inputClaimRoom` so the factory still posts a positive coal bid, accepts delivered coal, and forces the coal mine to take an unpaid IOU (`bookInputDebt`).
- **Verdict:** **Not in `draft/` and unnatural.** In `draft/economy-money-bank.md`, a firm short of working capital borrows from a **bank** (or uses owner cash), rather than forcing random upstream suppliers to hand over resources for free on involuntary IOUs.

---

## 2. Particle Engine vs Cell Money Engine — What Corresponds to What

There are currently **three** economy implementations in the repo:
- **`prototype/particle-transfer-b2/`** — Lagrangian particle lab (goods & workers are SoA particles over diffused price fields).
- **`prototype/cell-diffusion-B2/`** — Eulerian cell-field money lab (goods, workers & worker wallets flow smoothly cell-to-cell over the exact same kind of diffused price fields).
- **`map-money-gold.js` (main game)** — Older B1 port (`price-model-b`): goods move via game diffusion/catchment, workers don't carry wallets in transit (`PAY_WAGE` coin stream instead), no wealth classes or B2 worker pools yet.

### Side-by-side comparison (`particle-transfer-b2` vs `cell-diffusion-B2`)

| Mechanic | `particle-transfer-b2` (Particles) | `cell-diffusion-B2` (Cells) | Status |
|---|---|---|---|
| **Price & appeal fields** (`coal`, `goods`, `wood`, `food`, `labor`, `home`, `rest`) | 1-pass diffusion + fade + `stepBid` rival pass-through | **Identical** 1-pass diffusion + fade + `stepBid` | **In sync** |
| **Firm input bidding & cost-basis sell floor** (`ActorOptimizer`) | Joint-budget input split, `SELL_MARGIN = 4%` floor, **plus** neighbor wage-halo cap | Joint-budget input split, `SELL_MARGIN = 4%` floor *(missing 1-line wage-halo cap)* | **95% in sync** |
| **Goods movement & transport cost** | Discrete parcels (`GoodsPool`) accruing explicit `transportCost` -> Transport account | Continuous uphill cell flux (`transport()`); distance cost is implicit in spatial `PRICE_DECAY` | **Intended substrate difference** (keeps cell flow smooth & responsive) |
| **Payment settlement** | Immediate atomic credit to owner + transport account on parcel arrival | Seller `coin` payment streams (`PAY_COAL`, `PAY_GOODS`, `PAY_WOOD`, `PAY_FOOD`) flowing back uphill to sellers | **Intended substrate difference** (gives cell lab its visible gold-flow waves) |
| **Worker money & entry wages** | Each worker particle carries `gold` + `notes`; firm prepays wage at entry | `laborFlow.gold` & `depletedFlow.gold` advect proportionally with worker density; firm prepays into `laborFlow.gold` | **Compatible B2 equivalents** |
| **Home choice & Cheap/Med/Rich towns** | Per-worker `walletWeight` blends `priceHome` (value) & `priceRest` (quality); Cheap/Med/Rich room & tax rules | Per-cell mean `walletWeight` (`mix[i]`) blends `priceHome` & `priceRest`; same Cheap/Med/Rich rules | **In sync** |
| **Roadside shelter rest & young-town founding** | `STILL` tired workers shelter-rest free, raise `intent`, write to `gather` grid -> found broke young town | High-`still[i]` `depleted` cells shelter-rest free, advect `intent[i]`, write to `gather` grid -> found broke young town | **In sync** |
| **Sawmills & commercial farms** | 5×5 random forest cut -> wood on cut cell; 7s moisture-based plot harvest + ring waste | **Same** 5×5 random forest cut -> `paid` wood on cut cell; **same** 7s moisture harvest + ring waste | **In sync** |
| **Town & wild food / wood** | Personal `food` bag; town bazaar sells rations; hungry workers walk coarse `forage` field to shores/forest/**Monastery garden**; *mature towns currently use 0 wood (!)* | Town `Harvest` stores; idle town workers forage nearby wild food/wood; **mature towns use wood for upkeep & room growth**; *no Monastery garden yet* | **Split — each has half of `draft/`!** |
| **Starting gold & placement minting** | Scenario `1 g/worker` recorded once; placing/founding towns mints `0` gold; town surplus cools fees (`surplusCool`) | **Behind:** `setActor(TOWN)` still mints new gold & free food/wood; `collectTax` still pays `civic` cash rebates | **Cell lab left behind** |
| **Monetary scale invariance** (`0.5 / 1 / 10 g`) | Relative knees, gates and fees work across any gold supply | **Behind:** still anchored to `START_PRICE = 4` and fixed `GRADIENT_KNEE = 0.006`, `SAWMILL_GATE = 0.1` | **Cell lab left behind** |
| **Gold mine requires wood** (`draft/economy-money-bank.md`) | Gold mine buys & consumes delivered `ITEM_WOOD` | **Behind:** gold mine uses labor only (`woodFlow` only sells to towns) | **Cell lab left behind** |
| **Free-workforce firm founding** (`draft/workers-food.md`) | `FirmFounding` (`idle` grid -> spawns mines, factories, farms, sawmills) | **Behind:** no dynamic firm founding yet (only town founding) | **Cell lab left behind** |
| **Shared owners, banks & credit notes** (`draft/economy-money-bank.md`) | `OwnerRegistry` (`O2`), `GoldBank` (`F1` gold / `F3` credit notes), `Currencies` | **Behind:** per-cell `purse[i]` only, no bank or credit notes | **Cell lab left behind** |
| **Individual worker life log, wealth dot-plot & house owners** | Persistent `workers.id[w]`, `WorkerTracker`, `WorkerWealth`, future house-buying | Cannot track one person's identity across fluid cells | **Particle-only by nature** (per `draft/workers-food.md`) |

### Why the cell engine still feels so good visually
In `prototype/cell-diffusion-B2/`, every cell transfers a smooth fraction of its stock every tick (`outflow = stock * rate * dt * slope / (slope + knee)`). There is no waiting for a `0.36` batch to fill before anything moves, no discrete queue stalling on `0.006` dust thresholds, and payment `coin` streams paint continuous counter-flowing gold currents against goods currents. Updating `cell-diffusion-B2` to parity should **keep 100% of this continuous cell transport** and only upgrade the economic rules on top of it (`plan-cell-b2-parity.md`).

---

## 3. Audit of Draft Misunderstandings (Both Engines)

Reviewing both labs directly against `draft/` turned up **6 concrete mismatches** where agents drifted from your design notes:

1. **Young towns ("hamlets") lost self-harvesting & mature towns lost wood demand in `particle-transfer-b2`**
   - **`draft/town-settlement.md`:** Young towns in construction can gather nearby forest themselves without buying; towns also need wood continuously (`x` per person/s) and a big amount to grow rooms (driving sawmill demand).
   - **What happened:** `cell-diffusion-B2` (`harvest.js`) implemented this properly, but in `particle-transfer-b2` an agent deleted `fellAround` and set `woodTarget = 0` once `tier >= 0.5` — so frontier hamlets without a nearby sawmill freeze at `tier 0`, and once every town reaches `tier 0.5` the entire wood/sawmill market dies except for gold mines!
2. **Paid initiation stake added to firm founding in `particle-transfer-b2`**
   - **`draft/economy-money-bank.md`:** *"spawned firms like sawmill just by select random free worker from that free workforce around... without some paid initiation... sawmill owner get money from bank to be able pay workers."*
   - **What happened:** `founding.js` (`stakedFounder`) requires the founder to pay `FOUNDER_STAKE_SHIFTS = 2` shifts upfront out of pocket, blocking penniless free workers from founding firms even when the bank has lendable funds.
3. **Non-perishable coal & wood evaporate after 12 seconds in `particle-transfer-b2`**
   - **`draft/particle_transfer_model.md`:** *"food faster deplete, ore dont deplete."*
   - **What happened:** `goods.js` (`stranded()`) deletes unsold coal and wood into `spoiled` after 720 ticks (`12 s`) to free particle-array indices.
4. **Insolvent firms vanish instead of transferring to the bank in `particle-transfer-b2`**
   - **`draft/economy-money-bank.md`:** *"if firm cant pay workers and cant get more money or sold last facility - firm closed, all factories become ownership by bank, bank sell them."*
   - **What happened:** `founding.js` (`closeFirm()`) calls `setActor(i, 0)` (erasing the facility from the map) and deletes unpaid worker claims (`dropClaim`).
5. **Forced unconsented supplier trade credit (`bookInputDebt`) in `particle-transfer-b2`**
   - **What happened:** `goods.js` lets zero-cash factories keep bidding for and consuming coal while booking forced IOUs onto the supplying mine owner, instead of requiring cash or bank credit.
6. **Town placement minting & cash rebates remain in `cell-diffusion-B2` (and `map-money-gold.js`)**
   - **`draft/economy-money-bank.md`:** Gold mines (plus one-time scenario starting gold) are the only source of gold.
   - **What happened:** Placing a town in `cell-diffusion-B2` still calls `money.seed(i)` and `harvest.placed(i)`, minting fresh gold and free food/wood out of thin air, and `collectTax` still rebates municipal gold directly into `workerPurse`.
