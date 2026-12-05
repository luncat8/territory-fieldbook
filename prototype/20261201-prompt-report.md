Following `prototype/20261201-prompt.md`, I started with **#3** (extracting implementation/worklog text out of `AGENTS.md`), audited both prototype labs against `draft/`, wrote a plain-language guide (`prototype/economy-engines-guide.md`, opened in your viewer), and created standalone plans for **#1** and **#2**.

---

### 1. Done first (#3): Separated rules (`AGENTS.md`) from current implementation (`code-index.md`)

- **`AGENTS.md` (216 → 98 lines):** Removed all worklog summaries, test-count diaries, phase status notes and per-file implementation catalogs. Added an explicit **`## authority`** section stating that `draft/` is the human design truth, `plan-*.md` are roadmaps, and current code/`code-index.md` are **not** approved design law.
- **`code-index.md` (new):** Complete ownership index of files, classes, and globals in `index.html` load order across the **main game**, **`prototype/shared/`**, **`prototype/particle-transfer-b2/`**, **`prototype/cell-diffusion-B2/`**, and **`experiments/`**, with a top banner marking it strictly as a factual implementation map.

---

### 2. Investigation & Plan for #1: Why `slots`, `attempted admission`, and `cash-rejection` felt unnatural

Full plain-English breakdown is in **`prototype/economy-engines-guide.md` (§1 & §3)**. Your instinct was right — several engine patches solved technical symptoms in ways that conflict with `draft/`:

1. **"Attempted admission" + "sub-dust cash rejection":**
   - In plain terms: when multiple carts reach a buyer at once, Pass 1 (`stepMove`) lines them up at the gate (`arriving = 1`) and Pass 2 (`admitKind`) buys FIFO until warehouse room or cash runs out.
   - **Why it broke:** A nearly-empty town with `0.001 g` still posted a `1 g` bid and passed Pass 1 (`0.001 > 0`), while Pass 2 refused to slice off a `< 0.006` (`SPAWN_DUST`) crumb. The carts looped forever.
   - **Why the current patch is unnatural:** To free array slots, `stranded()` now **deletes unsold cargo into `spoiled` after 12 seconds (`720` ticks)** — including **coal and wood**, directly violating `draft/particle_transfer_model.md` (*"food faster deplete, ore dont deplete"*). Also, waiting tiny parcels (`0.06–0.36` u) on the same cell never combine, so 30 small coal loads eat 30 array slots instead of merging into 1 pile.
2. **Other `draft/` mismatches found in `particle-transfer-b2`:**
   - **Young towns & wood (`draft/town-settlement.md`):** An earlier edit deleted young-town forest self-gathering (`fellAround`) and set mature-town wood demand to `0`, so penniless frontier hamlets cannot build without an existing sawmill and mature towns stop buying wood.
   - **Paid founder stake (`draft/economy-money-bank.md`):** `founding.js` requires founders to pay 2 shifts upfront from their own wallet (`FOUNDER_STAKE_SHIFTS = 2`), blocking penniless free workers from founding a sawmill and borrowing from the bank.
   - **Forced supplier IOUs & firm deletion:** `goods.js` forces mines to give coal on unpaid IOUs (`bookInputDebt`) to zero-cash factories, and `closeFirm()` deletes insolvent buildings (`setActor(i, 0)`) and wipes worker claims instead of transferring facilities to the bank for resale.

**Plan created — `plan-particle-trade-natural.md`:**
- **T.1:** One shared `canAccept` rule — if a buyer cannot afford 1 minimum parcel, its bid and arrival gate are `0`; remove forced supplier IOUs.
- **T.2:** Coal & wood never rot/evaporate; stationary parcels of the same kind + owner on the same cell **coalesce into one pile** (keeping slot count low naturally); full particle array holds stock at the source instead of spoiling.
- **T.3:** Restore broke-hamlet forest self-gathering + ongoing mature-town wood upkeep and room-growth wood cost.
- **T.4:** Remove upfront founder wallet stake (gate on gold-mine self-funding, bank loan headroom, or optional founder cash) and transfer foreclosed facilities to the bank for resale.

---

### 3. Investigation & Plan for #2: Particle (`particle-transfer-b2`) vs Cell Money (`cell-diffusion-B2`)

Side-by-side table is in **`prototype/economy-engines-guide.md` (§2)**:
- **Already matching:** Diffused price/appeal fields, rival bid pass-through, `ActorOptimizer` joint input bids & 4% cost-basis floor, Cheap/Med/Rich town classes, Pareto wallet home choice (`priceHome`/`priceRest`), roadside shelter rest, young-town founding gather grid, 5×5 sawmills, and 7s moisture farms. *(And `cell-diffusion-B2` actually kept young-town wood gathering + mature-town wood use right!)*
- **Where `cell-diffusion-B2` fell behind:** Still mints gold & free stores when placing towns; still rebates municipal cash (`civic`); still anchored to `START_PRICE = 4` / fixed `0.006` knees; gold mine doesn't use wood yet; no free-workforce firm founding; no shared owners / bank / credit notes; no Monastery garden.
- **Particle-only by nature (keep out of cells):** Individual worker `#id` history/watch, personal wealth dot plot, and future house owners (`draft/workers-food.md`).

**Plan created — `plan-cell-b2-parity.md`:**
Updates `prototype/cell-diffusion-B2/` in 4 clean stages (**C.1** scenario-only gold + `unitScale()` invariance + `surplusCool`, **C.2** gold-mine wood input + Monastery gardens, **C.3** cell-based idle-worker firm founding, **C.4** shared owners + bank/credit notes) **without touching** continuous `transport()` cell advection, `flowX/flowY` arrows, or counter-flowing `coin` payment streams.

---

### Suggested next step

Review the 3 short confirmation questions at the bottom of **`plan-particle-trade-natural.md`** (coalesced pile display, mature-town wood shortage effect, and long-unsold bank-foreclosed ruins), then we can implement **`plan-particle-trade-natural.md` (`T.1–T.2`)** or **`plan-cell-b2-parity.md` (`C.1–C.2`)** first.