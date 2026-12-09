# findings, pitfalls, skills

## loading the page in node for tests

Classic scripts in one `vm` context share top-level `const`/`let` as lexical globals, but they
are not properties of the context object: `ctx.main` is undefined. Read them with
`vm.runInContext('main.setup()', ctx)`. Deriving the script list from `index.html` keeps the
test honest about load order.

## stub DOM needs ImageData

`render.js` paints a 64×64 `ImageData` and scales it with `drawImage`. A stub canvas context
must provide `createImageData(w, h)` returning `{data: new Uint8ClampedArray(w*h*4)}`, plus
`putImageData`, `drawImage` and the path methods, or boot throws before any check runs.

## forbidden spawn heuristics

"farthest walkable cell" put a rival on a corner island with two water neighbours: it never
moved and never claimed. Score spawn cells by walkable neighbours (≥6 of 8) as well as
distance, and give movers a sidestep escape instead of a straight-line greedy step.

## per-frame allocations hide in ctx calls

`ctx.setLineDash([4, 5])` allocates a fresh array every frame. Keep dash patterns, palettes and
CSS colour strings as module constants; only cell values may vary per frame.

## territory pacing

Rival claims are cheap (arrive and claim), player claims need fully investigated cells. With a
map-wide rival search the map is exhausted by AI claims before the player can compete; giving
each rival a home region (18 cells) keeps the race territorial and winnable. Claim decay
(0.004/h) is what makes maintenance matter — tune it together with the source radius.

## hover preview versus a periodic refresh

A view switch painted from `hudRefresh` every 0.2 s must not write `radio.checked`. Rewriting
checked state from the render path erases a hover preview between pointer moves and makes the
preview flicker. Keep the checked state written only where the mode is actually applied, and let
hover check the radio (`radio.click()`) so the browser's `change` event stays the single writer.
Gate the preview on `matchMedia('(hover: hover) and (pointer: fine)')` read per event, not cached
at boot: hybrid laptops can swap pointer classes while the page is open.

## hidden radio still needs its label to look focusable

`opacity: 0` on the input keeps it focusable, but the visible `span` must carry every state —
`:checked`, `:hover`, `:focus-visible`, `:disabled` — or keyboard users see nothing. Use
`input:focus-visible + span { outline: …; outline-offset: -2px }` so the ring sits inside the
joined group instead of overlapping the neighbour.

## a radius reads as a plate, not a gradient, when the effect saturates

A sweep whose centre gain is above 1 gets clamped, so every cell inside the clamp radius renders
at 100 % and the falloff shows only in the last ring — the disk looks like a plate and the
falloff you tuned is invisible. Judge a radial effect by the mean per distance band, not by the
centre cell: a 3.5-cell reach with centre gain 1.33 recorded every meadow cell within 2.3 cells
in one press. Keep the centre gain near 1.0 so the core completes and the ring keeps a gradient.
Hours and effort multiply, so tune their product and drop the spare factor.

## dense markers and field conservation

Drawing ~82 settlements as separate `beginPath`/`fill` calls or scanning 4096 cells to find them
hurts the render path; keep a compact `settleCells` index array and emit one batched `beginPath`
with `moveTo(cx + r, cy); arc(...)` before a single `fill`, and store direct site indices on
storages instead of calling `sitesAt` per marker. In diffusion designs, diffusing signed demand
alone leaves physical `goods` stranded at mines — `goods` must also advect up the demand gradient,
and decay must be sized from `sqrt(D / decay)` (~15 cells on a 64×64 map) rather than per-tick
guesses. When stocks live in `Float32Array`, check `sum(goods)` conservation at `1e-4` and
`Float64` process counters at `1e-6`, recording `after - before` on cell writes so rounding does
not masquerade as mass creation.

## normalized gradient flow and worker recruitment on a 2D diffused field

Raw gradient flux `goods * (demand[j] - demand[i])` stalls 4–6 cells from a mine because 2D
screened diffusion (`K_0(r/L)`) flattens rapidly with distance; normalizing by
`g_k / (gSum + ref)` keeps steady haul speed across 20 cells and bends smoothly around water.
For diffused workforce, retain permanent residents only at site-job cells (`siteNeed > 0`),
give villages a slow departure rate (`MAPE_WORK_LEAVE`) paired with fast transit walking
(`MAPE_WORK_SPEED`) so diffusion lag never empties a village, and mark mine/factory cells so
arrived workers do not register as settlement markets. Round pairwise edge transfers directly
through `Float32Array` slots (avoiding `Math.fround` lookups) with a `1e-12` subnormal floor
for exact zero conservation drift; benchmark classic scripts via `vm.runInThisContext` because
`vm.createContext` intercepts cross-script globals and inflates tight numerical loops 3–5×.

## import pull and intake capacity are different controls

A short queue reading only its own stock barely notices a spill on the tile next door.
Let nearby accessible stock cool the pull, but don't also scale queue service by that cooled
pull: supply would increase congestion, reduce service, and push demand down again. With a
fixed service window and a stock-sensitive signal, the backlog can clear and the route can
recover. Trace accepted transfers, not proposed ones: a full queue can refuse an otherwise
steep uphill route.

## a second canvas is a resource, not a selected view

Always allocate/bind both field canvases, then derive paired visibility and draw routing from
the selected mode. Testing `demandCtx` for the active layout couples the survey to scene-only
boot and silently forces paired rendering once the context exists. Keep looks separate from
engine changes: palette/overlay switches must not warm demand or mutate stocks. Reduced motion
should disable animated trace phase, not hide static evidence of accepted transfers.

## float32 population accounting is not enough for a settlement ledger

Migration flux is computed in double precision but applied to Float32 population cells.
Record the actual source-plus-destination change after each pair write in `popDelta`; the
proposed flux alone accumulates measurable residual over long runs. This was measured the
hard way: 3 000 steps of ordinary growth on the seeded map left `mapePopResidual()` at
0.032 people with every write already booked, because each cell update rounds at ~6e-5 and
150 000 of them accumulate. `mape.pop` and `mape.popNext` are now `Float64Array` and the
residual is exactly zero. Widen the field rather than loosening the tolerance — the
tolerance is what catches a real leak, and a rounded ledger cannot tell the two apart.

## satisfaction reported from stock the rule forbids you to spend

`mapeUseCatchmentStock` summed a cell's *usable* goods (`max(0, stock - reserve)` at a
settlement), but spent the *raw* stock and recorded the full request as consumed. A town sat
at exactly the reserve with `satG = 1.0` and ate 0.033/s forever: satisfaction without a
source, which then fed growth and hid the map's deficit. Any "what can I spend" rule and the
debit that follows must be the same expression — `mapeSpendUsable` now returns what it
actually took and the caller records that. When satisfaction and stock disagree, print the
reserve, the raw stock and the recorded use side by side; a town that eats without its
granary falling is a one-line diagnosis.

## one-sided accounting cannot drive migration

Every settlement exports fresh workforce on its first tick and no settlement receives
another's export, so boundary balance is structurally negative for every town. Feeding that
number into population migration drains the whole map (`1165 -> 747`, 64 towns) no matter
how small the share, and a dual-sided debit makes it worse rather than better. Migration needs
a *two-sided* signal: staffed versus vacant job slots per town conserves people by
construction and leaves famine and waste as the only ways to lose them.

## signals that gain per second need a bounded display, not a bounded field

An additive demand signal (`field += need * gain * dt`, decay per second) settles at
`gain * need / decay`, so its peak grows with the need at the source and its halo spans
orders of magnitude. A fixed linear or `sqrt` display scale then paints either a few white
pixels or a faint haze. Draw it with `v / (v + ref)` (Michaelis-Menten) so one scale shows
both the halo and the saturated source; keep a separate `sqrt` scale for factual amounts
like job slots. Never clamp the field itself to make the picture readable — the advection
kernel is gradient-normalized and only cares about direction.

## spawn scans must exclude occupied cells

A pool threshold spawn that overwrites `pop[idx]` on a cell that already has residents
silently destroys population while adding the seed to `popDelta`, and only shows up as a
large negative `pop_residual`. Any "place a new settlement" scan has to reject `pop > 0`:
concentrating a pool (advection toward rest) makes a settlement's own cell exceed the
threshold far more often than scattered diffusion did.

## a field view whose ramp starts at black paints a black map

`RENDER_POP_RAMP` begins at `(30, 26, 30)`, so every cell without population rendered as
near-black while the few settlement cells were single bright pixels — the map read as
"nothing there". Give a sparse field its own dim base (a fraction of the terrain colour, see
`RENDER_CIVIC_DIM`/`RENDER_CIVIC_GAIN`) and blend the ramp on top, so empty land still shows
coastlines and the data reads as dots. Also drop markers that cover the cell they explain:
a settlement ring is larger than the town's own colour patch.

## waste placed "around" a source must beat recovery on the ring

Distributing a source's waste to its neighbours is useless while `LAND_RECOVERY` (~`2e-4`/s)
is larger than the share each ring cell receives: the ring decays to zero every tick and only
the source cell ever looks disturbed. Check the ring cell's rate, not the source's — a
factory at `0.0006`/s gave each neighbour `1e-4`/s and left no trace. Mine spoil is emitted as
a ring-only halo so the shaft keeps the productivity its yield multiplies by.

## sample locations when scarcity should cost search time

Reservoir-sampling only eligible forest cells guarantees a cut whenever any forest is nearby;
it hides the effort of finding a sparse patch. For search friction, sample one cell from the
fixed patch and let an ineligible result consume the attempt. This keeps per-tick work constant
and makes output probability track forest coverage.

## a fading pull's reach is an outcome — tune the rates, never a distance

Demand fields here have no cutoff: a signal diffuses (`D`, cells²/s) and fades (`k`, /s), and
how far it carries is `sqrt(D / k)`. The town pull once faded at `0.025/s` (~10 cells) while
seeded towns sat 2–5 cells apart: neighbouring pulls merged into one flat sheet (town/background
contrast 1.02–1.17) and every town read the same. The fix was a faster fade (`0.8/s`, ~5 cells
at today's `D`), not a radius. Measure the contrast, not the peak: sort land cells, compare the
town median to the background median. Write reach as a measured consequence ("about five cells
at D = 24"), never as a rule — a later speed change moves it on purpose, and comments that call
it a fixed halo invite someone to clamp the field to keep it.

## explicit diffusion breaks silently when its speed is a per-pass mix

The A/B pull mixed `0.2 · dt / 0.05` per Jacobi pass and the signed kernel mixed
`0.72 · 0.25 · dt / 0.2`. Both were fine at today's numbers and both were one tuning step from
exploding: per-pass mix above `0.25` oscillates, and a 0.2 s A/B step blew the 0–1 pull to
`3e38`. Multipass splitting hid the problem — the pass count made any coefficient "safe" while
the units were wrong. The fix that stuck is scale, not passes (**units-and-scales.md**): one
Jacobi pass per canonical tick, every shipped `D · SIM_STEP_SEC ≤ MAPE_MIX_MAX = 0.15` by
construction (a rate above it fails `experiments/mape_diffusion_speed.js` instead of quietly
splitting), and a speed change rescales `decay` with `D` so `sqrt(D / decay)` — the reach —
stays put. Fade with `exp(−k · dt)` for the same reason. Trade-off to remember: reach is
preserved but transients slow with the rescale, so scene gates that watch a pull re-aim need
seconds, not one tick.

## never scale a physical need by the signal that decides where supply goes

Catchment A consumed `rate × demandAtCenter × dt` from its reach. Stock cooled the demand
(feedback), the cooled demand cut consumption, stock survived longer and cooled it further:
towns hoarded 2715 coal, nothing was hauled, the field decayed to ~0 and the demand map went
black. A pull field decides *where* goods go; metered use is a separate, need-driven rate.
Two coupled quantities pointing at each other always find the dead fixed point.

## a single pinned demand cell loses to a graded halo next door

A factory's coal pull was one cell at 1.0 against a pop-60 town haloing 0.3–0.5 over a 10-cell
reach: haulage moved the coal toward the town and the plant starved one cell from its own
stock. A consumer that owns a catchment needs a pull zone with falloff (an active plant now
uses a 4-cell half-width, `1 − ring/5`); compare the consumer's demand against the *sum* of
competing halo values over the cells the haul would cross.

## the demand palette must be tuned to where town pull lives

The Fieldbook need ramp put its bright half above 0.5 of a 0–1 range, which only a pinned
consumer reaches; town pull sits at 0.2–0.5, so a correct field looked uniformly dark. Spend
the midtones where the data is, and give the ramp a warm low end (the old first stop was the
same colour as water). Check the rendered pixel of a known town against the number in the
inspector before blaming the physics.

## the site engine diverges from diffusion on purpose — name the divergences

Diffusion hauls down a water gradient over shared fields; Sites matches orders
point-to-point by euclidean distance and an eta delay, so delivery timing is a
shipping schedule, not a front velocity. Transport cost is charged as workforce
but never throttles a shipment — it only prices orders, so material always moves
if a seller exists. Sellers are chosen globally by price (abundance at distance
beats scarcity next door); diffusion can only push locally. Factories site by
margin against the hungriest buyer; diffusion's scan weighted centroid toward
deposits. Transport work is split across both shipment endpoints — charging it
all at the origin paints the seller side with a work halo and pumps the buying
town's Residents toward the supplier (orders recur faster than WORK_DECAY).

## revenue that adds haulage selects the farthest buyer

Margin revenue must be `buyer price − dist · COST`: haulage is what the seller
gains by delivering, so it is a discount on the offer. Adding distance to the
revenue term pays the plant for travelling and the scan walks to the farthest
town — inverting "best nearby goods buyer" while looking like a delivery fee.
Costs already pay haulage on the input side; revenue only ever discounts it.

## in-transit stock must join the conservation ledger

A shipment debited on arrival alone lets a seller spend the same stock twice
(reserve nothing, sell everything). Debit on departure, credit on arrival, and
carry the in-flight total as `transit` in the residual — `|(goods + massOut +
transit) − (initial + massIn)|` — or a mid-flight engine switch mints goods out
of nothing when the pool is settled into a different accounting.

## goods arrays are sliced by resource — `mape.goods[cell]` writes coal

Every writer needs the offset: `mape.goods[MAPE_RES.GOODS * world.n + cell]`, or
the `mape.goodsView[res][cell]` view. A test seeding a seller with
`mape.goods[cell] = 300` lands in the r=0 (coal) slice, the follow-up coal line
overwrites it, and a growth gate fails on a map whose "goods" seller holds no
goods — with a perfectly conserved ledger, because both writes were valid coal.

## a chain whose first link is gated by the second never starts

The placement scan sited sawmills while regional logs sat below the build
reserve and log-fed works only above it — but the sawmill cuts only where log
demand reaches it, and that demand comes only from charcoal and wood works.
Default survey: three fully staffed mills planned in the first 15 s, then zero
logs, zero coal satisfaction, no consumer, forever. When a producer's output is
gated on a consumer's signal, the rule must allow one consumer as soon as the
producer stands (its own demand pulls the first cut); keep the scarcity reserve
for every later build. Diagnose by printing the gate variable the producer
waits on, not just what was placed.

## a household commodity has two sides in every engine — demand and use

Adding an item the towns consume touches demand injection, use rates, local use,
catchment/queue serve, Sites hold, Sites orders, Sites metabolism and the
`used*`/`sat*` arrays. A sawmill-chain draft that made logs a market item
removed logs from Sites household holds and orders but kept Sites consumption:
towns ate logs nobody ordered, and only the Sites engine showed it. Grep every
existing site of the item (`MAPE_RES.LOGS`, `MAPE_NEED_*`) and change the
demand and use sides as a pair; a four-engine "households pull without a
producer" gate catches the missing side.

## charge labour in input units, so a yield constant stays a pure yield

The sawmill charged cut work per log produced (`logs / RATE`). Halving the
forest→log yield then left logs/s unchanged and silently doubled forest draw —
the opposite of "produce less wood". Work now costs `felled / FELL_RATE` (forest
units), and `FOREST_PER_LOG` changes output only. For any recipe, put the
workforce rate on the input it physically handles; output-side rates couple
the yield knob to depletion.

## a live multiplier must scale a rate, not a constant baked at dispatch

Tuning knobs multiply per-second rates where they are spent (`rate * tune.x * dt`), never a
value frozen into state. Site shipments store an ETA at dispatch; scaling the speed there
leaves every in-flight load at the old pace and a ×0.1 → ×1 move strands them for minutes.
Scale the countdown (`eta -= dt * tune.haul`) instead. Construction is the same trap the
other way: speeding progress alone makes builds cheaper, so the pace multiplies the log
draw and the progress together and total cost stays authored.

## a stub DOM missing one API fails the whole boot silently

`hud-economy.js` called `classList.toggle`, the dom fixture had no `classList`, and
`dom_smoke` reported a single `check_boot=fail` — every later check was skipped, not failed,
and `map_views` hid a stale duplicate check behind the same crash. When boot fails in the
fixture, grep the boot error for the missing member first and add it to `makeElement`.

## a scan that only tries the best region freezes the whole map

The placement scan picked the single neediest region and returned when that region had no legal
cell for its kind. On the seeded survey the first farm took the region centre and cleared its
forest; every later scan chose the same region, failed the cover floor at the same centroid,
and the map built one farm in ten minutes. Rank the regions and fall through to the next,
skipping anchors that describe the same towns. Let a mill search wider for forest than a works
searches for its centroid — the town centre is where cover is thinnest.

## a demand floor gates where, not how much

The sawmill cut wherever log pull cleared a tiny floor, and works keep the pull high near them,
so one crew of 32 out-cut a dozen works and the scan read the piles as surplus and kept siting
consumers to the cap. A local stock check — uncollected logs in the cutting patch hold the crew
— ties output to what haulage takes away. Count only free stock as surplus: a works' input
buffer on its own cell is spoken for.

## a weighted share denominator cancels the speed it weights

Hauling as g·c / (Σg·c + ref) saturates once Σg·c ≫ ref, so a uniform swamp sent 0.92 of
what meadow sent on a steep gradient (queue admission 0.996) — conductance only steered
routes. The speed map passed every route and detour gate anyway; only a uniform-slow test
exposes it (`uniform_slow_ground_sends_less`). Saturate on raw slopes (Σg + ref) and let c
weight the send, then express shipped rates at c = 1 so the reference ground keeps its pace.

## guard before the debit, never after it

`mapeSitesShip` took stock from the seller and only then returned on a dust shipment
(`shipped <= MAPE_EPS`), so each dropped order vanished from the ledger: a steady
−6e-9/s drift that sat just under the 1e-6 gate until an unrelated balance change
crossed it. A linear residual is a leak, not float noise — wrap each tick phase with a
ledger delta (`mapeLedgerResidual` before/after) to find it in one run.

## money as a field: a payer must never be its own sink

Payments moving up an "owed" pull get stuck on any cell that both pays and is owed: its own
pull source is a local maximum, so `mapePushUpGradient` finds no uphill neighbour. Split the
money in transit by direction (households → industry, industry → towns) so every payer injects
into a stock whose sinks exclude it. Output-as-claim (steers pull) plus payment-as-cash keeps
the ledger exact without matching buyers to sellers.

## ratio fields need a signed ramp

A price (or any ratio around 1) on a one-sided 0–1 palette puts the neutral value in bright
midtones and the whole map reads "hot". Draw log(ratio) signed through the existing negative
(teal) branch; and keep the ratio's ease term large enough (0.5) that empty, unwanted land is 1×.

## emergent display gates move with the economy

`mape_co2` band max (peak plume on 0–2) swung 0.65–0.87 when purses changed coal burning. Gates on
emergent magnitudes need slack or a scene with pinned sources; don't treat a shift as a regression.

## stream per receiver kind: payments without an owed-pull field

Extends the entry above. price-model-b gold (`prototype/price-model-b/gold.js`): goods climb the buyer's bid, gold climbs the
seller's ask. One coin stream per receiver kind (coal→mines, goods→factories, wage→towns) with
an ask injected by receivers reuses item transport and keeps every payer off its own stream.
Test helpers that clear actors must also reset money, or seeded purses stay on empty cells and
the gold ledger breaks while the model is fine.

## finite buffer cooling, transit delay and multi-buyer pass-through

Three traps surfaced together in `prototype/price-model-b/`:

- **A stock-cooled bid whose cell capacity sits near `STOCK_REF` never reaches zero.** Capping a
  buyer cell at `0.085` while cooling by `1 + stock / 0.08` froze the divisor at `2.06`, so
  towns kept bidding ~50 % of max even when flooded and pulled free (`price = 0`) stock into
  an endless ring around themselves. Cooling linearly as `max(0, 1 − stock / target)` with
  `cap[buyer] = target` drops both the bid and intake room to exact zero once finite need is met.
- **An input buffer shorter than spatial transit time pulses on and off.** A `0.6 s` labor
  buffer at a mine `12` cells from town (`~2 s` walk) filled in one burst, cut the wage bid by
  96 %, halted incoming commuters, and starved `0.6 s` later. Size `BUFFER_SECONDS` (`1.5 s`)
  comparable to neighborhood refill time so steady flow locks in without bullwhip oscillation.
- **A satisfied buyer must not clamp down a rival's steeper price.** When both towns and
  factories buy coal (or mines and factories both hire labor), relaxing a full town toward
  `bid = 0` creates a cold sink that blocks a nearby factory's coal bid. Yielding to `ambient`
  whenever `ambient > here && ambient > relaxed` passes steeper external bids across while
  leaving lonely-buyer cooling unchanged.

## cost-basis asks, joint input budgets and civic tax rebates

Four traps surfaced when unifying firms and towns in `prototype/price-model-b/actors.js`:

- **Seller ask floors must gate `planOutflow`, never inject into diffused buyer prices.**
  Writing `sell[i]` into `priceGoods` turns an expensive unsold warehouse into a local price
  peak that pulls neighboring goods *toward* the seller. Keep `price*` purely buyer-driven and
  test `price[to] > Math.max(price[i], sell[i])` at departure while carrying input `cost[i]`
  into output stock so conversion never pauses and inventory never ships at a loss.
- **Independent complement-margin bids (`priceOut − otherCost`) overbid 130 % on startup.**
  When `priceCoal = 0` and `priceLabor = 0`, two inputs bidding `0.65 · outValue` each commit
  `1.30 · outValue` before costs settle. Normalize `rawSum` against `JOINT_BUDGET_SHARE · outValue`
  when `derived` is active, and keep a profit-driven wage floor (`0.35 · drive`) on labor so
  full shift buffers do not collapse wages at profitable firms.
- **Unconditional treasury rebates manufacture fake town profit.** Paying `civic` from town
  `purse` into `workerPurse` while `comfort` is low lets an unsupplied town tax back its own
  rebate and report positive `profit[i]`. Gate `civic` on `comfort > 0.4 && taxMult <= 1.1`,
  and price `adaptTownTax` against actual consumed rations (`sat * need`), not hypothetical
  full-need rations, or partially supplied profitable towns never lower `taxMult` below `1`.

## stock-suppressed bids are only safe when the price drives its own transport

In `prototype/price-model-b`, a bid is suppressed to 0 when local stock exceeds a buffer target,
and that is safe because the price it feeds also drives the transport that drains the stock. When
porting the price model into a game whose resource transport is **separate and demand-driven**
(goods/coal move on their own diffusion/catchment tick), the same suppression is a trap: the
game's transport keeps delivering, stock stays above target, the bid stays pinned to 0, and the
price field never leaves 0 - so every derived price (goods, then labour, which reads the goods
price) is frozen and the economy is silently dead. Drive bids by marginal value plus a cash
(`cool`) term instead, and let the separate transport handle delivery. Test that every price
slot the HUD reads is non-zero after a few ticks.

## companion worker-gold fields, appeal scaling and dominated-town hold release

Five traps surfaced when giving cell-based workforce real carried money in `prototype/cell-diffusion-B2/` and the game's diffusion workers:

- **Never attach resident savings to idle commuting `labor` leaving a town.** Fresh `labor` fills a
  standing neighborhood buffer even when no firm pulls it; bleeding a per-tick share of
  `workerPurse` onto `laborFlow.gold` drains town savings into unpulled rings. Keep household
  savings in `workerPurse` until a town actually shrinks (`deltaPop < 0` attaches proportional
  savings to emigrating `depleted`), while firms pay wages directly into `depletedFlow.gold` at
  the work cell. Sweep subnormal (`stock <= 1e-12`) remainder gold into orphan remittance rather
  than zeroing it so machine-precision gold conservation holds.
- **Scale `priceHome` appeal to `START_PRICE` and divide by actual gold tax, never `taxMult` alone.**
  Dividing appeal by dimensionless `taxMult` while multiplying by `workerPurse` makes inflated
  high-gold-tax towns near a gold mine look more attractive than cheap towns; an unscaled `[0, 1]`
  appeal also produces per-cell slopes below `GRADIENT_KNEE` (`0.006`) that lose to `DEPLETED_SPREAD`.
  Injecting `START_PRICE · shelter · popRoom · (START_TAX_PER_POP / goldTax)` keeps slopes above
  the knee and trades off real gold tax against distance fade.
- **Buyer `holds` must release `depleted` on dominated towns (`hasHigherNeighbor`).** Giving every
  town a small `BASE_SHELTER` appeal lets lonely mining towns bring workers home, but a unconditional
  buyer hold on `ECONOMY_TOWN` would trap shed migrants on a struggling town's own cell. Hold
  `depleted` only at local `priceHome` maxima (`!hasHigherNeighbor(priceHome, i)`).
- **Wallet crossings outside the money step must update the money views at once.** In the game,
  `mapeFluidStep` banks rested wallets into `workerPurse` and remits swept wallets into the wage
  coin before `mapeParticleStep` refreshes `mape.money`/`mapeMoney.pay`. Unless each crossing also
  writes the view (as `mapeGoldPlayer` does), the ledger residual drifts to ~1e-8 within minutes
  while the substrate total stays exact. Advect wallets with the kernel's accepted per-edge moves
  (`mapePushMoved`), not a re-derived flux, or capped moves leave money behind its workers.
- **Carried money lowers town tax and lifts goods bids.** With companion wallets ~40-65 g rides in
  depleted workers still walking home or queued for rest; that gold is untaxable until it banks, so town
  taxes fall ~15% and goods price peaks rise against the purse-only baseline. Read it as float,
  not leakage: the totals include wallets.

## occupancy-balanced worker pools, proportional shift settlement and town rent pressure

Three traps surfaced when adding fresh-worker and living wait pools in `prototype/cell-diffusion-B2/`:

- **A profit-proportional wage floor (`0.35 · drive`) blocks overflow wage cooling.** Keeping a
  non-zero labor floor on profitable firms keeps `priceLabor > 0` even when fresh workers fill the
  on-site pool, pulling idle commuters into surrounding cells. Size the on-site fresh-worker pool
  from a standby shift base plus smoothed realized shift throughput (`workLoad`), and emit hire
  demand strictly as `1 − occ` so overflow cools wages to `0` while active firms buffer commute lag.
- **Settling entry-billed wages into `depletedFlow.gold` alone starves later pool shifts.** When
  arriving `labor` is billed into `PAY_WAGE` on pool entry and settled after one tick's shift,
  crediting `depletedFlow.gold` whenever `depleted > 0` dumps the entire cohort's pay onto tick 1's
  tiny departing slice and leaves the remaining pool workers penniless on subsequent shifts. Split
  settled wages across `(labor, depleted)` by worker share so every shift departs at full wage.
- **Multiplying `townHomeBid` by linear `popRoom = 1 − pop / POP_MAX` inverts appeal at both ends.**
  At `pop = POP_MAX`, `popRoom = 0` zeroes home appeal and locks out a healthy town's own returning
  commuters, while shrinking unsupplied towns get a fake high-`popRoom` bonus. Route wait-pool
  crowding and near-`POP_MAX` fullness into `townRestTax` (`goldTax`) instead so full towns stay
  reachable to commuters while pricing surplus migrants toward cheaper, uncrowded towns.

## still workers, pareto home choice and hamlet founding in B2

Traps from moving the particle draft's worker rules into `prototype/cell-diffusion-B2/` (`workforce.js`, `settlement.js`):

- **Tiring still fresh labor drains towns.** Turning queued fresh labor into depleted makes it pay
  rest tax again; resident purses empty, the town raises `taxMult`, the goods bid collapses and a
  distant chain ate 1.75 instead of 9.3. Fresh labor waits for work; only depleted rests in place.
- **One home field cannot serve rich and poor.** Score each cell with w = wallet/(wallet+2·refFee)
  over a value field (rest per gold) and a quality field (rest only). Both stay linear, so one weight
  per cell or particle ranks every town. Gate town rest to the local best home, and scale shelter by
  housing (goal pop / pop), or shrinking towns keep catching migrants.
- **Settlement units and pacing.** Labor stock is not pop: convert settlers with the migrant rate
  (0.2/LABOR_PER_POP) capped at the tier pop cap, or founding pop reaches 34 and sheds workers into
  a cascade. Scan every 5 s, not every 1 s, so a new hamlet's home field spreads first; 1 s scans
  tiled the map with 8 hamlets. Count only depleted·still, and only where priceHome+priceRest is
  below a reach threshold.

## per-worker state on a cell field, write-time founding and land factors in B2

General cell-engine lessons carried over from the old particle-transfer drafts (still apply to
`prototype/cell-diffusion-B2/` `land.js`, `settlement.js`):

- **Carry per-worker state as a mass-weighted mean, not as mass.** Store `intent[i]` in `[0,1]`, move
  `intent·amount` on each edge and re-average by stock on arrival. Rest, founding and town intake then remove
  workers without touching intent; carrying `intent·amount` as mass would need a hook at every removal.
- **Let writers find the best site.** Ready workers splat their amount into a gather grid; a cell's count only
  grows within a tick, so the max of `count · site` seen at write time equals the max over final values. No
  per-candidate radius sum, no periodic scan; clear the grid only after a tick that had writes.
- **Stamp actor cones on placement, never per tick.** Wasteland and town claim change only when an actor is
  placed, removed or founded; a full refresh then costs O(actors · reach²) once.
- **Adding a land factor breaks rule tests silently.** Fixtures placed towns at (24,14), now desert, and three
  tax/appeal tests failed. Rule checks run on flattened land (`neutralLand`); land behaviour gets its own tests.
- **A still crowd thins fast.** Depleted dispersal spreads a 3×3 stranding to ~30% at its centre within the 3 s
  intent build-up, so the founding threshold reads against the settled-down count, not the stranded amount.

## gradient gates, saddles and queue admission

Traps from the particle-transfer lab that apply to any walker/labour field (cell B2 included):

- **A hard `GRADIENT_KNEE` gate strands commuters.** A wage field decays to a slope under the knee a few cells
  from the firm; with "move only above the knee" the town dock never released and the mine starved. The cell
  engine moved at `s / (s + knee)` instead. Gate docks at `0.1 · knee` (still > 0.9) and let speed scale.
- **The blended gradient cancels between two equal buyers.** A town midway between a mine and a factory launched
  walkers with heading ≈ 0 and they never left. Launch along the steepest edge; the smoothed heading then carries
  the walker off the saddle.
- **A queue must cool the bid, not the admission cap.** Counting queued walkers in `need` zeroed the bid, the
  zero bid set `cap = stock`, and an emptied pool admitted nobody: 65 walkers parked forever at a cell boundary.
  Call `firmBids(i, recipe, false)` for the cap decision.
- **Partial admission hides a queue.** Walkers admitted at a tiny normalized share each tick never "hover", so a
  queue counted only from hovering walkers stayed zero. Count the post-admission remainder too.

## persistent worker identity, wallet ownership and conservation counters

Carried over from the particle-transfer lab; these govern the persistent-worker model generally:

- Continuous labor/rest recipes must change a worker's fresh/tired portions, not clamp his physical amount to
  aggregate stocks. Clamping silently dissolves identities; flipping whole units against fractional stock targets
  can immediately flip them back. Store fixed `amount` plus `tired` and reconcile births only from unowned stock.
- A wallet's pool backing changing state is not income/expenditure. Never redistribute savings as a wage pool,
  bank a commuter during rest, or pay an employer's old wage debt to its current replacement workers.
- Accumulate walking recovery once per tick before updating global conservation counters: thousands of tiny
  per-worker additions to large totals can drift beyond the mass tolerance despite locally conservative moves.
- Tests of aggregate profit at a single timestamp or town growth can accidentally require confiscated commuter
  savings. Keep conservation strict; assert actual persistent lifecycles and real cash transactions independently.

## household harvest, build ladder and consumption litter in B2

- **Household harvest is not paid work.** Booking a resident's harvest as tiring labor queues it for
  paid rest at home: wait pools pass 4× occupancy, purses drain and the town starves. Spend the labor,
  keep its gold in the resident purse and emit no depleted.
- **Need pull fields carry no gold.** Wood/food pulls built from town need steer harvest home without a
  router or a payer; keep them separate from price fields so ledgers stay untouched.
- **Litter must heal faster than a busy town lays it.** Above ~0.05 litter per consumed unit with 0.05
  recovery, litter around towns climbs without bound; logistic healing (slower on spoiled land) at 0.08
  keeps it flat while fully spoiled land stays spoiled.
- **Edge flags need their own name.** Reusing a `dry` flag for shore/marsh edges gave every non-dry
  cell the edge bonus; test the build ladder order on the default map.

## particle transfer, multi-input pools and coarse forage fields

- **Empty multi-input firms hoarding integer workers starve upstream extractors.** With small discrete
  headcounts (`WORKER_UNIT = 1`), an unscaled standby pool at an empty factory locks 3–4 workers while
  coal mines lack miners to supply it. Scale multi-input firm labor pool targets by material readiness
  (`0.15 + 0.85 · matReady`) so empty factories hold ~1 standby worker until raw materials arrive.
- **Weak background sources in a coarse gradient must never pull down diffused halos.** Relaxing every
  `src > 0` cell toward `src` makes low-food meadow (`src = 0.08`) act as a sink on a nearby shoreline
  or Monastery garden halo while zero-source desert conducts `ambient` untouched. Update coarse forage
  cells with `target <= ambient ? ambient : max(ambient, relaxed)` so food sources only lift the field.


## worker splits and food refills

- A near-full-food requirement must be an eligibility gate after an age/cooldown, not a long continuous
  prosperity timer: bags normally fall below the near-full threshold before workers buy their next ration.
  Requiring 45 uninterrupted near-full seconds with refill at 75% silently disables reproduction.
- Worker pool compaction must copy lifecycle columns as well as motion/wallet columns. Reverse traversal
  lets splits append and deaths swap-remove without processing a survivor or newborn twice that tick.

## idle pause, cached labels and ⧉ copy

- Skipping paused frames entirely (no `renderDraw`, no `hudTick`) is only safe when every input path repaints
  itself. Clicks, keys and buttons already did; pointer hover relied on the frame loop. `inputHoverRepaint()`
  repaints on hover-cell change, but only while paused — running frames cover it at HUD rate.
- A text layer keyed only on age goes stale on paused edits (frame clock frozen, age stays 0). Rebuild every
  paused paint: a paused paint only happens on input, so that is still input-rate, never frame-rate.
- Clipboard flashes run in a promise `.then`; assert on the copied text, not on the ✓ glyph.
- Moving a lab to `prototype/archive/` must grep `index.html` for its `<script src>`: the game shared
  `water-humidity/{terrain,simulation}.js` and boot failed with ENOENT until the paths followed the move.

## scenario money level and owner cash waterfall

- Lowering starting money (327 g → 1 g/worker) exposes every `[g^1]` nominal constant, gate and epsilon:
  per-cell haulage (`HAUL_COST_RATE`) exceeding spatial price decay `κ · p` strands coal/food particles across 8+ cells;
  nominal gates (`SAWMILL_GATE`, `PRICE_GATE`, `FARM_MIN_PRICE`, `wealthRatio ≥ 0.45`, `BASE_REST_FEE`, `BASE_RATION_FEE`,
  `START_PRICE · 1.5`, `WORKER_SPLIT_GOLD`) and fixed `[g^1]` epsilons (`GRADIENT_KNEE`, `DOCK_SLOPE`, `gLen > 1e-9`,
  `bid + 1e-6 ≥ ask`, `1e-9` wallet/cash checks) break micro-scale trade;
  and proportional `room / req` particle shaving in `admitKind` splits large queues into hundreds of unsellable crumbs.
  Expressing haulage, gates, knees, fees and epsilons relative to live prices/wallets/`unitScale()` (without town-to-worker
  cash rebates) plus sequential whole-particle FIFO admission restores exact 15-digit closed-economy invariance across `1e-6 .. 1e6` g/worker.
- Zero-gold credit bootstrap (`goldPerWorker = 0`, `creditOn = true`) stalls at tick 0 if `townCool` returns `∞` when
  `townSpendable(i) === 0` or `eps()` collapses to `0`: consenting towns need a cooled finite discovery divisor while
  unsuspended credit is active so upstream firms see demand and request the first F3 note loan, and `unitScale()`/`eps()`
  must fall back to `noteLiability / workers` when `initial + mined === 0`.
- Billing raw `m.priceLabor[cell]` on firm entry lets a rich factory's diffused wage halo overbill a neighboring cheap
  mine; billing raw `entryWage` without capping by `priceLabor` makes newly founded farms overpay local market wages,
  and gating `entryWage` on `roomNeed` (`present < shiftSlots`) kills `poolSlots` standby admissions. Compute marginal
  reservation `entryWage` without `roomNeed` and bill `min(entryWage, priceLabor)`.
- Storing live worker pool indices in `GoldBank`'s redemption queue corrupts wallets when `workerLife.remove()` swap-compacts
  a survivor into a despawned worker's slot; store stable `workers.id[w]` and resolve via `indexOfId`.
- A bonus rule "pay cash above N seconds of cost" drains the scenario capital on tick one, because the cost
  reserve is ~0 before wage fields form. Pay bonuses only from earnings: never while a loan is open and never
  below paid-in capital (`owners.capital`).
- A `money.reset()` that clears only its own arrays leaks gold once balances move to other owners (owner
  registry, bank): reset must zero every gold balance while keeping identities and facility links.
- Relaxing `spawnCost` on active depots (`sIdle < SPAWN_FLUSH_TICKS`) defeats D1 inventory backpressure: mines mark
  freshly dug stock down to remote decayed bids every tick, keeping `outputHeld ≈ 0` and flooding transit with underwater
  cargo. Gate cost markdown on `sIdle >= SPAWN_FLUSH_TICKS`, and apply the `2 · holdTicks` abandonment write-down to
  zero-slope road cells (`!isBuyer`) as well as saturated buyers so non-perishable particles (`spoilShare === 0`) never
  leak pool slots when downstream buyers fill up mid-haul.
- In `GoldBank.service`, splitting `cap` into `interest = min(cap, interestDue)` and `principal = min(cap - interest, principalDue)`
  can round `interest + principal` 1 ULP above `owners.notes[o]` when `owners.cash[o] === 0`; clamp `goldPaid` to
  `owners.cash[o]` so zero-gold credit runs stay bit-exact at `0` gold.
- In multi-input `ActorOptimizer.firmBids`, subtracting raw diffused `m.pricesAt(ITEM_LABOR)[i]` in `otherCost` lets a rich
  neighbor's wage halo (e.g. a gold mine next to a factory) zero the factory's material (`coal`) bid even when the firm's
  actual admission wage `min(entryWage(i), priceLabor[i])` leaves positive margin. Cap `ITEM_LABOR` in `otherCost` at
  `min(priceLabor[i], entryWage(i))` — never a flat `outValue * (1 - 1/n)` clamp, which emits phantom positive labor bids
  when material costs make `entryWage(i) === 0`.

## M.8 controlled comparison matrix and M.10 frozen defaults

3-seed (`seed ∈ {0, 1, 2}`), 7,200-tick (`120 s`) headless matrix (`experiments/m8_matrix.js`) holding map, recipes and
worker count fixed across all 7 comparison axes (`|goldDrift|, |noteDrift| <= 5.2e-12`, `0` starvation deaths in all 63 runs):

| Axis | Control vs Variant | Key 3-seed means (`coal / goods / eaten`, `spoil / wrDown`, `loans / def`, `Gini`) | M.10 Decision |
|---|---|---|---|
| Ownership | `O2` portfolio (`B_F1`) vs `O1` isolated (`O1_open`, `O1_weak`) | Open: `O2` `30.6/19.2/18.1`, spoil `29.9`, wrDown `1.54`, loans `3.3/0`, Gini `0.38` vs `O1` `27.5/17.2/16.0`, spoil `64.1`, wrDown `2.47`, loans `5.3/0`, Gini `0.45` (`0.25g` closed Gini `0.46 -> 0.61`). | **Freeze `O2`** (`1/facilities[o]` per-site budget cap); keep `O1` as comparison preset. |
| Dispatch | `D1` internal depot (`B_F1`) vs `D0` speculative push (`D0_open`) | `D1` spoil `29.9`, wrDown `1.54`, def `0.0` vs `D0` spoil `48.1` (`+61%`), wrDown `3.33` (`+116%`), def `0.3`. | **Freeze `D1`** buyer-gated internal depot. |
| Transport | `T0` town drip (`B_F1`) vs `T1` retained pool (`T1_open`) | `T0` `19.2/18.1` goods, spoil `29.9`, loans `3.3` vs `T1` `18.7/17.5`, spoil `34.7`, loans `3.7` (carrier pool hoards fees until `T2` exists). | **Freeze `T0`** (`custody` never drips) until game-side `T2` carrier workers exist; keep `T1` toggle. |
| Bank & charter | `F0` no bank vs `F1` scenario vs `F1_own` owner-charter vs `F3` notes | `F0` drops coal `-9.5%` (`27.7`), spoil `+22%` (`36.5`), Gini `0.42`; `F1` and `F1_own` match identically (`30.6/19.2`, `3.3/0` loans); `F3` at `1g` matches real output while substituting `2.8g` notes for vault gold. | **Freeze `F1` default + `F3` runtime toggle**; chartering from owner gold is allocation-neutral and mint-free. |
| Weak-gold bootstrap | `0g F0` vs `0g F3 ALL` vs `1g F1` (closed) | `0g F0`: `0` market output, `0` deaths (forage survival); `0g F3 ALL`: `54.9` coal, `20.2` goods (`13.5` eaten), `94.1` food, `+4.0` births, `3.0/5.0` defaults (unbacked interest cannot all extinguish without ongoing expansion). | Confirms **`G2` forage floor + `F3` zero-gold bootstrap** and M.4 interest-extinction constraint. |
| Consent & convertibility | `CONSENT_ALL` vs `CONSENT_SELECTIVE` (`0g` & `1%` thin reserve) | Scaling `goldPerWorker` alone preserves the `25%` reserve ratio by redenomination invariance; true convertibility stress is `0g F3 SEL` (`84.7%` suspended, goods `20.2 -> 0.8`, closures `0.3 -> 4.7`) or `1%` reserve. | **Freeze `CONSENT_ALL` default + `CONSENT_SELECTIVE` toggle**; test convertibility via `shares.bank` or `0g`, not `goldPerWorker` alone. |
| Issuers | `1` issuer vs `2` competing issuers (`thin_1_sel` vs `thin_2_sel`) | At `25%` reserve `1` and `2` issuers match; at `1%` split reserve (`thin_2_sel`), fragmented reserves + regional clearing raise loans `4.0 -> 4.7`, defaults `0.0 -> 0.3`, Gini `0.41 -> 0.43`. | **Freeze `1` issuer default** with `CURRENCY_CAP = 2` SoA kernel ready for game-side faction banks. |


## Cell construction: sustained idleness and conditional buyers

- A worker field's initial doorway/commuter congestion is not persistent unemployment. Instantaneous 5×5 idle-density founding can place competing firms during UI warmup and invalidate otherwise healthy flow calibrations. Gate eligible catchments by sustained density, while retaining write-time best-anchor selection; test both transient congestion and a genuinely idle cluster through full simulation ticks.
- Adding construction firms to a resource buyer bitmask changes both holding and arrival billing. Check dynamic construction eligibility at both boundaries: a completed factory or mine must neither trap nor pay for timber passing through its cell. Keep construction wood demand independent of labor-pool occupancy, or a full builder pool can turn off wood bids and deadlock construction.
- Actor-indexed counters must size from the actor enumeration/name table. Adding gardens without extending a fixed seven-slot marker counter silently produces `HNaN`, even when the separate actor badge counts correctly.

## cell B2 money scale, shift bonuses and municipal hoards

Traps found closing the last six cell-lab (`prototype/cell-diffusion-B2/`) economic failures and adding C.4:

- **Normalize the `[g]` unit to the price frame.** `unitScale()` returned raw gold per pop (≈5.17 at the
  reference 5.165 g/w fixture), so every `X * unit` anchor was 5× off the `START_PRICE` frame. Divide by
  `REF_GOLD_PER_POP` (unit 1 at the reference) and refresh `unit` in `seed(i)`. Home/rest appeal bids are
  `[g^0]` (comfort per tax ratio) — multiplying them by `unit` double-counted scale.
- **Shift bonuses must reach the leaving crew.** A gold mine holds ~0.55 standby labor vs ~0.002 departing per
  tick, so splitting firm surplus by `(labor, depleted)` parked 99.6% of bonuses in the waiting pool. Pay surplus
  into `depletedFlow.gold` when anyone departs; keep the proportional split only for back-pay.
- **Hoarders vs reinvestors need opposite surplus levers.** A closed economy deflates as town vaults absorb
  resident gold. Cool tax *collection* only for towns taxing without supply (comfort ≤ 0.4 or taxMult > 1.15);
  comfortable low-tax towns instead spend vault surplus above 1.5× ration reserve via stronger coal/goods bids.
  Cooling rest fees by vault size gave dying high-tax towns fake home appeal (14× gap test).
- **Scale only the wage knee.** `GRADIENT_KNEE * unit` on commodity fields shrank firm margins (revenue is the
  first-hop field price); on the wage field alone it restored town profit without starving factories.
- **A bank seeded from town gold deflates the reference scene.** 10% idle reserve cut town profit ~45% at 45 s.
  The model charters an empty bank by default; the bench preset funds `BANK_SEED_SHARE` on reset.
- **Pooled owner cash needs a loan exception.** With `1 / facilities` budgets a fresh O2 loan sized for one
  short site was only one-third drawable; let the borrowing site draw past its share right after a loan.


## B2 preference interchange and foreclosure proceeds

- DOM listener order is accounting order for saved prefs: save only after the change handler mutates the model, otherwise reloading restores the previous click. Reading `localStorage` itself can throw on a file origin, before any `getItem` try/catch; guard acquisition too.
- Native `<select>` controls discard a value without a matching option. A plain DOM stub happily stores `0.5`, but a real browser turns it into `''`; reset then reads zero gold. Add the custom option before resetting and test actual select semantics. JSON inputs must be excluded from global playback/help shortcuts.
- A multi-issuer purchase cannot carry only aggregate `notePaid` into settlement. Preserve each debit slot through creditor recovery; never credit the same sum to both issuers. Only gold enters bank reserves. Retire only the receiving bank's own paper; foreign paper stays a note asset and must appear in both issuer conservation and bank equity, even while outside public wallets.
- Foreclosed sites already decrement their former owner's facility count at seizure. Repeated seizure or later detach must not decrement again, and private transfer must not bypass custody. Check full buyer account + wallet funding before investing anything; partial funding must leave both ownership and balances untouched.
- Responsive controls need an unobstructed hit target, not merely zero horizontal overflow. A fixed diagnostic panel can cover the entire import form on a phone; place it in normal flow at narrow widths and exercise the controls in a real browser. Zero-size intermediate canvases during layout/resize also need a draw guard; canvas stubs do not reject empty source images like real Chromium does.

## Sentinel ids vs synthetic rows (prototype plots)
- A "nothing selected" sentinel (`-1`) collides with synthetic negative row ids (bank rows `-1`, `-2`). Normalize the sentinel to `null` at the source boundary before comparing.

## Headless browser in the egress-restricted sandbox
- Playwright browser downloads are blocked. `npm i @sparticuz/chromium playwright-core`, brotli-decompress `bin/al2023.tar.br` (+ `fonts.tar.br`) into `/tmp/al`, then launch with `LD_LIBRARY_PATH=/tmp/al/lib:/tmp` and `executablePath: await require('@sparticuz/chromium').default.executablePath()`.
- Element screenshots of 4 Hz panels time out on "stable"; pause the lab (Space) and use `page.screenshot({ clip })`.

## Strategy characters and firm→bank choice
- Route every per-entity policy decision through one accessor keyed on a stable per-entity slot assigned at
  creation (`bankForOwner(o)` → `owners.bankSlot[o]`). Scattered parity mirrors (`o & 1`) make competing
  entities behave identically, defeating the comparison the characters exist to run.
- Keep the comparison axes isolated: term/grace/minimum stay global, only rate and coverage vary per character,
  so a run measures the character and not an entangled policy bundle.
- Size a founder's first loan from the bank's own cover (`shift / bank.terms().cover`), not a global constant —
  a tight-cover character would otherwise fail to finance one shift and block founding, confounding the test.

## Economy stages: bank behavior and judgment are stage-scoped (plan M.9)

- Judging banks across economy stages mixes regimes: a 0 g bootstrap measures whether credit starts the real
  economy, a working economy measures book quality. Split each bank's loans/cleared/defaults per stage at the
  source (`bootLoans`/`bootCleared`/`bootDefaults`), or reports conclude "bold is the only bank that works"
  from what is really "tight credit is absent credit".
- Two-issuer comparison scenes cannot separate lender characters: per-bank outcomes follow the bank slot (its
  owner mix), not the character — `steady` defaulted exactly like `bold` when it sat in slot A. Only
  single-character scenes rank characters; pair scenes test issuer interaction.
- Pin each loan's interest rate (and stage flag) at origination. Reading the live strategy rate in service
  turns a stage flip or a mid-run strategy swap into a retroactive contract change (plan M.8: new rates affect
  new loans only).
- A periodic convertibility sweep manufactures redemption demand the lab never had — the lab redeems on holder
  demand only, so a 0 g reserve bank is never suspended by a sweep there. Cap a sweep at the reserve, or a
  zero-gold credit bootstrap suspends permanently on its first window.
- A money-frame-relative unit (`monetized gold / workers`, lab `unitScale()` falling back to `Math.max(1, activeNotes / pop)` at zero) must
  gate nominal loan minima, debt caps and render price references: a fixed `KERNEL_LOAN_MIN = 1.6` is 32× the
  whole per-worker frame at 0.05 g/worker and strands every borrower, while omitting the `1` floor at `0 g`
  collapses `unitScale` 730× on the first single-firm note loan. For exact-`0 g` game bootstrap, settlements
  with zero gold and zero notes emit a cooled discovery bid (`mapeKernelCreditDiscovery`) only while `creditOn`
  is active, and owner-held notes back facility `hire` + coal bills so `0 g` credit-off stays strictly zero.

## Game money kernel port: global collisions, terrain invalidation and stencil register pressure

- Classic `<script>` globals share one namespace: `map-money-particle.js` originally defined `mapeKernelStep`,
  silently shadowing `map-kernels.js`'s helper of the same name. Audit top-level `function`/`const` declarations
  across `index.html` script order whenever adding or splitting a module (`mapeParticleStep`).
- `map-money-gold.js` previously built `GOLD_NEIGHBORS` at script-load time before `world.terrain` existed and
  never filtered `TERRAIN.WATER`. Rebuild land/inner/coast neighbor tables lazily against `transport.gen` so
  both initial setup and post-setup terrain edits (`blankMap` in `mape_spread.js`, scenes) stay water-safe.
- Never write directly to `mapeGold.actors[i]` before `mapeGoldSyncActors()` runs: incremental `actorCells`
  population (`if (!actors[i]) list[count++] = i`) skips pre-marked cells and leaves `actorCount === 0`. Also
  guard `mapePlaceSettlement` against minting legacy display cash on `'gold'`/`'particle'` engines (`t=0`
  residual `-2.9e+4` → `-2.3e-13`).
- Replace `Array.push`/`shift` redemption queues with preallocated SoA (`qKind`/`qRef`/`qAmt`/`qCount`) and
  decrement `qAmt[head]` in place on partial reserve fills so a partial refill never drops the remaining claim.
- In V8, calling an 11-arg scalar stencil helper `6 × 3,287` times/tick cost `0.62 ms`, while fusing 3 arrays
  into one 8-neighbor loop spilled registers (`0.26 ms` vs `0.16 ms` single-field `innerCells`/`coastCells`
  pass). Unrolling `mapeGoldTransport` into stack locals (`n0..n7`, `r0..r7`, `w0..w7`) plus a zero-sum
  steepest-neighbor `dust` snap (`unitScale * 2e-3`) cut transport cost `5×` while keeping exact conservation.
- `actionsSellAll` loops `mapeSell(r, idx)` across all `RES_COUNT` cargo slots in one frame without a tick
  between slots. Because `mapeSell` caps purchases by `mape.money[idx]`, `mapeGoldPlayer` must sync
  `mape.money[idx]` (and `mapeMoney.view[idx]`) immediately and return the actual debited delta — deferring
  that sync to the end-of-tick interface write lets later cargo slots re-spend an emptied settlement purse and
  books phantom `playerOut` into `mapeMoneyResidual()`.

## transfer probes must measure the active worker substrate

Diffusion-worker staffing reads `wfFresh`, not resident `pop`. Controlled construction and
harvest probes must supply fresh crews directly; commuting probes must sample peak fresh
workforce rather than demand that residents remain on an industry cell. Likewise, signed
price fields are not bounded 0..1. Retire assertions for removed representations instead of
keeping compatibility selectors just to make old probes pass. Measure tick budgets without
concurrent lab suites; shared CPU contention is not a simulation regression.

## Road-price fields are bids, not delivered asks

A delivered seller ask adds haul cost, but a buyer's outward pull must subtract it:
`max_buyer(local stock price - cheapest graph haul)`. Adding cost outward reverses the
item gradient. Use terrain conductance for the route, not Euclidean distance; reuse
preallocated multi-source Dijkstra scratch, then apply local signed stock antidemand.
Keep graph prices out of inventory/ETA code so changing only `priceFlow` cannot move mass.

## a faded pull has a reach; a walk has a distance

A worker field steered by a diffusing pull only carries as far as the pull stays steep:
`MAPE_DIFFUSE`/`MAPE_WORK_DECAY` reach ~4 cells, so on flat meadow a fluid mine is staffed
37/4/34/44/45/0/0/0 s of 120 at 4/6/8/10/12/16/20/24 cells while its peak sits correctly on
the mine — and the usable range is *uneven* inside 12 cells, so never quote a safe radius from
a non-monotone sweep. Do not blame tiring — with `MAPE_WF_TIRE = 0` the 16-cell mine is still unstaffed —
and do not blame speed: 2–3.3× walk rate buys a few seconds at 14 cells, not a commute. The
observable is "is the far cell ever staffed", not "does the peak look right". A delivered-value
solve along the walk graph does reach (109…27 s over the same sweep at cost 0.03/step) and
costs ~0.15 ms per solve warmed; use it when reach matters, and keep the faded field for
local work. Corollary: never "balance" reach with the tire rate — the two are unrelated
levers. Measure a solve after JIT warmup (single-call timing read 4 ms, 0.14 ms warm).

## a global pull is an auction; a local one is a queue

Replacing a faded job pull with a single delivered-value field for *every* site makes staffing
a winner-take-all auction: a 32-crew plant near a town out-bids every mine and workshop on the
map (measured: the survey stood at 19 of 32 factories building, 13 active, staff share 0.21,
the mine holding 0.00 fresh at 120 s, and two money gates lost their fixtures). Additive crew
size is what does it; normalizing to a crew share stops the giant but then the field is flat
enough that reach collapses (d6 0 of 120). The shipped fade is local, which is exactly why near
work stays alive. Keep the fade as the baseline and overlay the pressure field only where it is
needed — mines, the one site a player asks to work at a distance. Seed a mine with its full
crew need while it has any unfilled slot: seeding only the remainder switches the pull off as
the first wave tires, because the tired workers still camp on the mine (d16 42 s vs 105 s).
Present effort for the pull is the fresh pool; `mapeFluidSpendAt` moves fresh into depleted, so
counting depleted cuts the pull exactly when it is needed.

## fluid workforce reach bugs: pool inflation, missing step tire, raw-crew bids & pre-read burn

Three separate flaws caused infinite commuting reach and the global-auction failure in the first
gas-pressure replacement:
1. `mapeFluidGenerate` mints `pop × 0.05/s` fresh forever while `mapeFluidRest` also recycles
   100% of `depleted` back into `fresh` with no sink (except `-10` on hamlet spawn), so total
   pool climbs `1× → 7×` (120 s) → `16×` (300 s) and reach creeps outward indefinitely.
2. `mapeFluidTire` only applies uniform time decay (`0.02/s`, ≈ 45–65 meadow cells); edge step
   effort from `mapePushUpGradient` was discarded, so walking had zero distance/terrain cost.
3. Seeding raw headcount (`need × hire`, 8..32) with `cost = 0.03/step` gave a 267–1067 cell
   horizon (16× map width) where a 32-crew plant outbid a 12-crew mine from 667 cells away;
   normalizing per-worker bid (`urgency × hireFactor ≈ 1.0`, `cost = 0.05/step`) keeps every
   site inside a local cone without collapsing the gradient slope. Also `MAPE_WF_SPEND = 1.0/s`
   runs before `mapeStepMines`, zeroing partial incoming waves unless scaled by active crew
   `min(fresh, need) × shiftTire`.
4. `mapeWorkersBankAll` checked `P.gold[w] > MAPE_WORKER_EPS` (`1e-6`), silently dropping sub-eps
   dust gold (`-1.2e-9` across ~1160 walkers) during `mapeWorkersDisband()` mode switches; always
   use `> 0` when draining a pool before clearing it.

- Cell B2 walking fatigue must debit accepted edge flow, not elapsed time or requested flow; transfer companion wallets and ledger the fresh-to-tired conversion separately from productive work. A small per-edge rate can change the whole economy through shelter/rest feedback, so validate sustained production as well as conservation before tuning it.
- In Cell B2 `transport()`, always tire incoming `laborFlow` *before* `buyArrival()` so firms pay entry wages and book `laborFlow.cost` only for the surviving fresh arrival, not commuters who drop tired on the doorstep. In main-game fluid advection, split outgoing edge wallets directly into destination `fresh` and `depleted` (`mapeWalletShiftFresh`) instead of calling `mapeWalletHandOff(dst, actual / df)` after summing, which cross-mixed poor arrivals with richer pre-existing residents.
- In particle founding (`map-workers.js` / `map-founding.js`), re-homing sheltered founders must switch `WORKER_SHELTER -> WORKER_WALK_HOME` and skip sheltered walkers already inside an existing settlement's `MAPE_FOUND_SPACING` radius; otherwise slowly resting founders get swept into a second hamlet after the 30 s cooldown, despawning the hamlet they just founded.

## an antipodal fixture measures the map, not the engine

On a torus, a pair of facilities exactly `w/2` apart has **two equal shortest routes**. The price
field between them is symmetric, so a gradient haul splits into two half-rate corridors and every
throughput number comes out at about half of what the engine can do. In `prototype/transport-select`
this read as a hard "0.42 units/s ceiling" for the whole comparison; moving the facilities to
12 cells on a 32-ring (one unique shortest path) raised the same code to 0.56/s and cut parcel
flight time from 17.1 s to 12.3 s. Choose fixture separation so `2 · gap ≠ w`, and assert it in a
test, because the failure is invisible in the map (a symmetric corridor looks healthy) and shows up
only as a suspiciously round throughput cap.

Two smaller UI lessons from the same lab: a placement that keeps stock off the map (a parcel pool)
needs its amount pane painted from the pool, or the pane reads as a dead sim; and a stub DOM whose
`getElementById` auto-creates missing elements will hide every typo in an element id — make it throw
on ids the page does not declare.

## a soft-min needs normalized weights, and a torus needs a half-open distance

Three lessons from comparing five price solvers on one torus fixture (`prototype/transport-select`):

- **Soft-min with unnormalized weights is a soft-max.** `F ← m − log(Σ w·e^(−β(F+c−m)))/β` only
  approximates a min when `Σw = 1`; with four unit weights the iteration adds `log 4 / β` every
  pass and the cost field reaches `1e53` in 60 s. Normalize by the neighbour count, and that same
  average is exactly the Laplacian the draft promises at `β → 0`.
- **`x mod w` is not a torus distance.** `((d + w/2) % w + w) % w − w/2` returns `+w/2` for the
  exact half-map offset, so a 32-wide map has two "shortest" images and anything that picks a
  heading from the sign flips it at random. Use the half-open interval `(−w/2, w/2]`.
- **An agent steering by a field must test arrival before direction.** A buyer's own cell is a
  local *maximum* of the price field, so a parcel that has arrived sees every neighbour lower and
  walks back out. Check the doorstep first, then steer.
- Two more from the same lab: a solver that holds its field between solves must not report
  "holding" before its first solve (it left an all-zero plane and every parcel launched into it),
  and a haul cost already scaled by meadow speed must not be divided by conductance again — a
  double division halves reach and reads as a broken solver rather than a short one.

## a live move invalidates held state; a clear is an epoch, not a reset

From making `prototype/transport-select`'s facility drag live (it used to restart the run):

- **"Movement applies live" is a set of invalidations, not a deleted `reset()` call.** Every owner
  keeps state pinned to geography: a held Dijkstra field (the buyer's cell), fixed parcel headings,
  a precomputed truck lane. Removing the reset alone leaves the field pointing at the old buyer and
  the run reads as frozen while the ledger stays perfectly clean — no stock is lost, it just stops
  moving. Ask per owner "what did this move falsify?" and invalidate that one thing.
- **A held solve must reset `visit[cell]` for its own source.** `visit` is stamped by a global
  counter that starts at 0, so the first solve of a run worked only because `0 ≠ stamp`; the first
  *on-demand* solve (a moved buyer) met a stale stamp on the source, skipped it, drained the heap
  and produced an all-zero field. Any cache keyed by a monotonic stamp needs its source explicitly
  re-stamped on every solve, not once at construction.
- **A clear that keeps stock and a clear that keeps the counters are different promises.** If the
  clock restarts and the lifetime totals do not, every rate read-out spikes; if the totals restart
  while any unit remains, conservation goes negative. The honest pair is: remove every unit, then
  start a new accounting epoch, and close the ledger on the *new* epoch's zeroes.
- **Clearing stock can legitimately starve a coupled cycle.** With no input anywhere, nothing
  converts; the map stays empty forever and that is correct, not a bug to paper over by seeding
  stock back. Say it on the control ("cleared · starved") so the empty map reads as a state, and
  leave restocking to the restart button. A silent grant would make the map look alive by leaking.
- **A guard must be longer than the worst legal path.** `convoyPath` walked at most `w + h + 2`
  steps; a greedy torus head that crosses the target's row before reaching its column needs about
  twice the axis sum, so the lane silently truncated a few cells short of the gate. Gate tests that
  only use the fixture's aligned pair never touch the swerve; a move is the first thing that does.
- **Test a re-route by what it burns, not by what it holds.** Stock sitting in depots hides a dead
  haul: the conservation residual stays at 1e-13 while the chain is frozen. Assert the *used* input
  (and made output) over the window after the move; that check fails when the invalidation is
  dropped, and the held-stock check does not.

### Transport-lab loss calibration

A supplied `keep = exp(-rate*dt)` already contains the rate: scaling its exponent by the rate
again silently weakens decay. Test a uniform plane against the exact one-step value before
interpreting route plots. Multiplicative survival and additive negative-log loss are equivalent;
never infer a mandatory implementation from a draft's example notation. A flat multiplier of
1 still charges base loss, and changed field heights or throughput do not prove cheapest-path
routing. Use competing corridors and check the whole ascending route.

For `∂t u = D∇²u − λu`, the steady-state attenuation length scales as `√(D/λ)`. If a local
price leak is proportional to map multiplier `m`, the spatial penalty only grows as `√m`; use
`λ ∝ m²` when the intended per-distance penalty should scale with `m`. Then verify the actual
mover's first step at a competing-route fork. Also split each cell's transfer budget from the
original total, not the shrinking remainder, or neighbor iteration order biases which gradient
receives stock.
