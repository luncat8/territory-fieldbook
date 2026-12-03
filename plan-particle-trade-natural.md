# Particle trade cleanup & draft alignment plan

Standalone design for replacing artificial pool/admission patches in `prototype/particle-transfer-b2/` with natural physical trade rules and aligning firm founding, bankruptcy and town wood mechanics with `draft/`. Apply and verify in `prototype/particle-transfer-b2/` before porting the kernel to `map-money-particle.js`.

Source drafts: `draft/particle_transfer_model.md`, `draft/economy-money-bank.md`, `draft/town-settlement.md`, `draft/workers-food.md`, `draft/company/`.

---

## Goals

1. **One buyer affordability rule:** a buyer never posts a bid or invites cargo arrival unless it has room and cash for at least one minimum parcel (`SPAWN_DUST`), eliminating sub-dust cash rejection loops at the source.
2. **Physical conservation by item nature:** food and comfort goods spoil gradually; coal and wood never rot or evaporate on a timer (`draft/particle_transfer_model.md`).
3. **Bounded particle count without cargo deletion:** stationary parcels of the same resource and owner on the same cell merge into a single pile; array-cap backpressure holds stock at the source instead of destroying it.
4. **Faithful `draft/` lifecycle for towns and firms:** young hamlets can fell local forest without gold while mature towns use wood for upkeep and room growth; free workers found firms without an upfront wallet stake; insolvent closed firms transfer to the bank for resale rather than vanishing.

---

## T.1 Single buyer checkout & cash-backed bids (`goods.js`, `actors.js`, `towns.js`)

- **Minimum payable parcel (`minParcel`):** `SPAWN_DUST` (`0.006`) when buyer `stock[cell] > 0`, or `1e-9` when `stock[cell] === 0` so an empty buyer can accept a small final remainder.
- **Shared eligibility helper (`canAccept(kind, cell)`):** returns `true` iff:
  1. `isBuyer(kind, cell)` holds;
  2. `cap[kind][cell] - stock[kind][cell] >= minParcel`; and
  3. either `priceField[cell] <= 0` or `money.cashAt(cell) >= minParcel * priceField[cell]`.
- **Bid gating:** firm material bids (`ActorOptimizer.firmBids`) and town commodity bids (`TownRules`) emit `0` whenever `money.cashAt(i)` cannot cover `minParcel` at the proposed bid. A broke buyer stops calling cargo across the map.
- **Cash-only buyer settlement:** remove involuntary supplier trade credit (`bookInputDebt` / `inputClaimRoom` on goods purchases). Firms short of input cash borrow from `GoldBank` (`F1`/`F3`) or wait for sales revenue; suppliers are never forced to hand over physical stock for unpaid IOUs.
- **Consistent arrival & checkout:** `stepMove` sets `arriving[p] = 1` using `canAccept(k, cell) && bid >= ask`, and `admitKind` settles FIFO using the exact same `minParcel` and `cashAt` bounds. Any parcel still queued after an earlier parcel spent the buyer's cash simply remains on the cell as `buyerQueue` (cooling the buyer's bid) without any timer loophole.

---

## T.2 Non-perishable persistence & stationary coalescing (`goods.js`)

- **Spoilage by physical nature only:**
  - `ITEM_FOOD` (`0.012 /s`) and `ITEM_GOODS` (`0.0035 /s`) decay continuously in transit and while waiting; when `amount <= 1e-11` the trace dust books to `spoiled` and removes the particle.
  - `ITEM_COAL` and `ITEM_WOOD` have `spoilShare = 0` and **never expire into `spoiled`**. Remove the `stranded()` timer deletion on non-perishable cargo.
- **Underwater & stalled cargo:**
  - Perishable cargo (`FOOD`, `GOODS`) waiting at a local price maximum with `bid < ask` past `CONSIGN_WAIT_TICKS` (`3 s`) spot-sells into available buyer room/cash at the live `bid`, booking the loss (`writtenDown`) on `payee` so rotting harvests clear at clearance prices before spoiling completely.
  - Non-perishable cargo (`COAL`, `WOOD`) waiting at a saturated buyer or zero-slope cell parks on that cell (`hx = 0, hy = 0`, zero haul-cost accrual while stationary) and resumes moving as soon as a buyer gradient clears `ask` (or sells when local `bid >= ask`). After prolonged idle consignment (`CONSIGN_RELAX_TICKS`), its `ask` relaxes slowly toward `factoryCost / amount` (waiving sunk haul margin, never deleting physical mass).
- **Stationary parcel coalescing (`coalesceCell`):**
  - Stationary parcels (`hx === 0 && hy === 0`) on the same `cell` with matching `kind`, `payee` and `originFacility` merge in place into the first parcel:
    - `amount[a] += amount[b]`
    - `factoryCost[a] += factoryCost[b]`
    - `transportCost[a] += transportCost[b]`
    - `waitTicks[a] = Math.max(waitTicks[a], waitTicks[b])`
  - Coalescing runs in `O(count)` using a scratch per-cell head array (`cellHead.fill(-1)`), zero heap allocations. Dozens of small batches queued outside one factory or stalled at one saddle collapse into **one** particle slot.
  - When a coalesced pile above `2 * spawnUnit(kind)` starts moving again and pool headroom exists (`count < MAX_GOODS_PARTICLES * 0.75`), it dispatches one `spawnUnit` parcel per step so road visuals remain a stream of normal-sized carts rather than one giant dot.
- **Non-destructive pool cap:**
  - If `count >= MAX_GOODS_PARTICLES`, `stepSpawn` keeps stock in `spawnAmount` (already true) and `placeHarvest` / `flushOwner` store unemitted timber in a per-cell ground pile (`groundWood[cell]`, `groundWoodCost[cell]`, `groundWoodOrigin[cell]`) drained before new spawns. `MAX_GOODS_PARTICLES` never writes to `spoiled`.

---

## T.3 Hamlet self-gathering & ongoing town wood demand (`settlement.js`, `towns.js`, `farms.js`)

- **Young-town self-gathering (`tier < WOOD_TIER_CAP`):**
  - When a young town needs wood (`needWood(i) > 0`) and has either no reachable sawmill supply or insufficient treasury cash to buy wood, resting/still workers at the town slowly fell small amounts of forest in radius `2` (`HAMLET_FELL_RATE`, lower efficiency than a sawmill) directly into `m.wood[i]` at `0` gold cost (`draft/town-settlement.md`). Funded young towns still post `woodBid` so nearby sawmills speed up construction.
- **Mature-town wood upkeep & room-build cost:**
  - Populated towns consume delivered wood at `WOOD_USE` per occupant/s (with mild comfort/heating weight or upkeep) and draw `WOOD_PER_ROOM` wood from `m.wood[i]` when expanding built `rooms[i]` above their current built peak.
  - `woodTarget(i)` covers young-town tier build (`tier < WOOD_TIER_CAP`) **plus** mature upkeep buffer and pending room expansion, keeping the forestry → sawmill → town chain alive throughout the game.

---

## T.4 Zero-stake worker founding & bank takeover (`founding.js`, `owners.js`, `banks.js`)

- **Worker-owner founding without paid initiation (`draft/economy-money-bank.md`):**
  - Where `idle` fresh workers in radius `2` reach `FIRM_FOUNDERS` and a candidate site passes the full-cost net margin and resource gates, pick a random eligible free worker within `FIRM_SEARCH_RADIUS` as founder (`assignOwner`, creating or reusing his `O2` owner account).
  - Remove mandatory `FOUNDER_STAKE_SHIFTS` wallet deduction. Founding proceeds when **any** financing path can pay the first shift after sweat-equity construction completes:
    1. the site is a self-funding `ECONOMY_GOLD` mine (`G2`);
    2. `bankEnabled` has lendable gold (`F1`) or unsuspended credit-note headroom (`F3`) for the founder's owner account; or
    3. the founder's existing owner/personal balance voluntarily covers one shift above personal rest/food reserve.
- **Insolvency takeover & bank resale (`draft/economy-money-bank.md`):**
  - When an operating firm has `0` workers on site, `0` spendable cash/notes, unpaid obligations (`owed > eps` or overdue bank loan), and no remaining credit headroom for `FIRM_FAIL_SECONDS`:
    - Do **not** erase the actor (`setActor(i, 0)`) or silently wipe worker wage claims.
    - Transfer the facility to **bank custody** (`owners.bankOwned[i] = 1`, pausing hiring until bought). If the owner has other solvent facilities (`O2`), selling one negative facility to the bank writes down the agreed share of owner debt; if it was the owner's last facility, the owner closes and the bank holds the site for resale.
    - **Resale (`stepBankResale`):** on founding scans (or owner reinvestment checks), a funded worker or profitable owner can buy a bank-owned facility where current price/resource margin is positive at a discounted liquidation price (`BANK_RESALE_SHARE` of construction labor value, or `0` initiation with a fresh restructured bank loan if no cash buyer exists after a cooldown), recovering unpaid claims from sale proceeds first.
    - Resale is atomic at the full quoted positive price. Preserve each note issuer through creditor recovery (wages, principal and accrued interest). Only paid gold enters the selling bank's reserve; its own returned notes cancel liabilities, while foreign notes remain bank-held note assets valued at par, not lendable gold. Track sale income separately from loan interest. Seizure/detach are idempotent for facility counts; private sales cannot bypass bank custody or sell the site twice.

---

## Open questions to confirm before implementation

1. **Non-perishable roadside cargo visual:** When coalesced coal/wood waits unsold on a non-buyer cell, should it stay drawn as a stationary cargo triangle/pile on the map, or fold into cell stock display? *(Default in plan: keep as 1 coalesced stationary particle so owner attribution and cost basis stay intact without new arrays.)*
2. **Mature-town wood shortage:** If a mature town runs out of upkeep wood (`m.wood[i] === 0`), should that only pause room expansion (`deltaRooms <= 0`), or also trim town comfort slightly (e.g. `0.1` weight alongside coal `0.2` and goods `0.7`)? *(Default in plan: pause room growth + small upkeep bid, without collapsing existing comfort.)*
3. **Bank-owned idle facility:** If a bank-owned foreclosed mine/factory finds no buyer for a long time (e.g. deposit exhausted or forest gone), should it remain an idle ruin marker or eventually dismantle back to wood + wasteland? *(Default in plan: keep built site available for resale; dismantle only if local resource is permanently zero.)*

---

## Validation

- **L0:** `node --check` on touched files in `prototype/particle-transfer-b2/`.
- **L1:** `node --test` in `prototype/particle-transfer-b2/`:
  - `canAccept` parity: a town with `0.001 g` posts `0` bid and flags `0` arrivals; no sub-dust loop occurs even without a deletion timer.
  - Non-perishable conservation: `producedCoal - burnedCoal === storedCoal + depotCoal + transitCoal` to `< 1e-9` with **`spoiled[ITEM_COAL] === 0` and `spoiled[ITEM_WOOD] === 0`** over long runs (`100,000` ticks).
  - Coalescing bound: `GoodsPool.count` stays well below `MAX_GOODS_PARTICLES` (`< 800` on `48×28`) over `100,000` ticks without timeout deletion; `emit` at artificially low cap (`64`) loses `0` mass.
  - Hamlet & mature-town wood: a penniless founded hamlet with nearby forest and no sawmill reaches `WOOD_TIER_CAP` via self-gathering; mature towns continue buying sawmill wood for upkeep and room expansion.
  - Zero-stake founding & bank takeover: penniless free workers found a sawmill when `GoldBank` has lendable funds (`F1`/`F3`) and repay the loan; an insolvent firm transfers to `bankOwned` without erasing the building or worker wage claims, and resumes under a new buyer when demand returns.
  - Closed-economy redenomination invariance (`1e-6 .. 1e6 g/worker`) and gold/note conservation (`< 1e-11`).
- **L2 (manual pass in `prototype/particle-transfer-b2/index.html`):**
  - Moving parcels still stream smoothly along terrain-weighted price gradients and warm in color with haul cost.
  - Waiting coal/wood outside a full factory forms one clean waiting pile instead of vanishing after 12 seconds.
  - Sawmills stay active in late game supplying growing/mature towns and gold mines.
  - Foreclosed firms visibly change owner to Bank and reopen when bought rather than popping out of existence.
