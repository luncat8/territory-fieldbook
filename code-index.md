# Code index — files, classes and globals

> **Implementation map only — NOT design law.**
> Human design truth lives in `draft/`. Approved roadmaps live in `plan-*.md`.
> This index records what files, classes and top-level objects *currently exist* in the repository so agents can find code owners without mistaking current implementation details for immutable game rules.

Keep this index updated when a file or class owner is added, moved or removed. Every `.js` source file still carries its own 2-line `// owns:` / `// edit for:` header (`head -12` checks relevance).

---

## 1. Main game (`index.html`, script load order)

Classic `<script>` tags, plain top-level globals, `main.js` is the sole composer.

| File | Owned global(s) | Current responsibility |
|---|---|---|
| `random.js` | `random`, `randomRange`, `randomInt` | Seeded LCG streams for terrain, sites and rivals |
| `tuning.js` | `tune`, `TUNE_INDEX`, `TUNE_HINT` | Live playtest multipliers, group × kind products, shareable `tune:` text |
| `world.js` | `world`, `TERRAIN`, `MAP_SIZE` | 64×64 terrain grid, seeded generation, soil baseline and map queries |
| `prototype/archive/water-humidity/{terrain,simulation}.js` | `WaterTerrain`, `WaterSimulation` | Shared lab water-cycle model used by `hydrology.js` |
| `hydrology.js` | `hydrology` | Survey water cycle, terrain adapter and root-zone soil moisture |
| `events.js` | `events` | Event feed and transient status line |
| `land.js` | `land` | Disturbed fraction, productivity, waste spreading, recovery and restoration |
| `economy.js` | `economy`, `RES` | Party resources, field recipe, biosphere and party conservation ledger |
| `sites.js` | `sites`, `SITE`, `SITE_STATE` | Site pool, discovery, claims, extraction and payouts; normal-map finite gold deposit seeding |
| `map-economy.js` | `mape`, `MAPE_RES`, `MAPE_TRANSFER_MODES`, `mapeSetTransfer`, `mapeWorkerIsFluid` | Shared map-economy fields, settlement/industry pools, independent price/item/worker selectors and ledgers |
| `map-seed.js` | `mapePlaceSettlement` | Survey seeding: settlement placement (guarded against minting when kernel owners exist), starter town and initial atmosphere |
| `map-trade.js` | `mapeTrade*` | Player trade at settlement markets: prices, selling, supplies and hiring |
| `map-transport.js` | `transport`, `mapeFoodFlowMultiplier` | Food haul-speed multiplier, per-cell transport speed, terrain generation counter (`transport.gen`), harmonic-mean edge conductance, travel-time search and multi-source delivered-price propagation |
| `map-industry.js` | `mapeJobTotals`, `mapeNearestSawmill` | Mine/factory pools, deposit locks, workshops and forestry production |
| `map-farm.js` | `mapeFarm*` | Farm fields: clearing to farmland, one worker per cell, batch harvest and food |
| `map-kernels.js` | `mapeDiffuse*`, `mapePush*`, `mapePushMoved` | Single-pass kernels: conductance Jacobi, CO2 pairwise pass, bounded transfer, gradient push with per-direction accepted moves |
| `map-diffusion.js` | `mapeDiffusionTick`, `mapeStepDiffusion`, `mapeStepWorkforceFade`, `mapeResetMarketFields` | Single mode-parametric tick, signed demand initialization/injection, diffusion haul and worker flow, the faded job pull every worker mode climbs |
| `map-pressure.js` | `mapePressure`, `mapePressureJobBid`, `mapeStepWorkforce`, `mapePressureSeedMines`, `mapeGasStep` | Gas (pressure) worker pull fields: bounded unmet-slot mine overlay (`diff-gas`) and pure walk-graph job/rest pulls (`gas`) with `transport.gen` invalidation; delegates pool movement to `map-fluid.js` |
| `map-factory-scan.js` | `mapeScanRegion`, `mapeScanStock` | Shared factory placement scan: region need, site choice, road-mode delivered-price margins and kind selection |
| `map-price-road.js` | `mapeRoadPrice`, `mapeRoadDemand` | Stock-based Sites price law, graph-discounted buyer bids and shared stock antidemand; no item transport |
| `map-intake.js` | `mapeIntake*`, `mapePrepareIntake` | Per-cell facility queue duration (`mape.intakeSeconds`), shared capacity law, preallocated admission ceilings, parcel room (`mapeIntakeRoom`) and household service |
| `map-parcels.js` | `mapeParcels`, `mapeParcelStep` | Particle items: preallocated SoA parcel pool, depot launch, gradient climb with haul effort, doorstep handover, admission, food spoilage, coalescing, parcel antidemand and switch-back drop |
| `map-population.js` | `mapePopulation*` | Settlement intake, satisfaction, subsistence, population dynamics and waste |
| `map-money.js` | `mapeMoney`, `MAPE_PAY` | Shared money container, price-slot layout, unit-scale/price-ref helpers (`mapeMoneyUnitScale`, `mapeMoneyPriceRef`) and the `external` engine-held gold bucket (legacy minted engine in `archive/map-money-legacy.js`) |
| `map-money-gold.js` | `mapeGold` | Conserved gold substrate: finite-mine issuance (`mapeGoldDig`), per-cell purses, terrain-synced `landCells`/`innerCells`/`coastCells`/`actorCells`, unit-relative & note-aware bids, price diffusion, four payment streams (coal/goods/wages/mine timber, billed and settled here) with the model-ordered waterfall, comfort-gated taxes and unrolled payment transport |
| `map-money-timber.js` | `mapeGoldMineWoodValue`, `mapeGoldWoodAsk` | Gold-mine timber economics: per-shaft log valuation and buffer-gated bid, the bill rate a staffed shaft burns, the market ask floored by that valuation and the sawmill receipt for settled timber coin |
| `map-money-banks.js` | `KERNEL_STRATEGIES`, `mapeKernelBank*` | Strategy banks (`bold`/`steady`/`cautious`), per-loan pinned terms (`rateOrig`, `coverOrig`, `termOrig`, `graceOrig`), live `1<->2` issuer chartering/run-off, F1/F3 lending & debt service, preallocated SoA redemption queue and multi-issuer note channel settlement |
| `map-money-sales.js` | `mapeSales`, `mapeSalesSettle` | Parcel sale settlement: priced bids (coal, goods, and a gold mine's timber), gold-then-notes debit, shortfall billed on the matching `owed` stream, haul share to the transport account (kernel custody) and its population drip |
| `map-money-particle.js` | `mapeKernel`, `mapeParticleStep` | Shared money kernel (`mapeKernelHasOwners`, `mapeKernelHasNotes`): O2 owner/facility registry, bounded waterfall budgets, earned-surplus bonus guard, M.3 `creditStop` run-off, `localStorage` money prefs, stage-aware conservation ledgers (`mapeKernelLedger`) and `mapeParticleStep` |
| `map-fluid.js` | `mapeFluid`, `mapeFluid*` | Shared conserved fluid workforce substrate (`diffusion`, `diff-gas`, `gas`): pop-synced `fresh + depleted === totalPop`, terrain-weighted edge walking fatigue, off-town time tiring, post-read active-crew shift tiring, settlement rest (`tune.labour`) and resident-conserving hamlet founding |
| `map-wallets.js` | `mapeWallet` | Companion wallets on the fluid workforce pools (`diffusion`, `diff-gas`, `gas`): per-currency carried gold/notes advected with accepted moves (`mapeWalletShiftFresh` splits walk-tired arrivals without destination cross-mixing), gas-mixed, tired, banked on rest, drained/remitted on shrinkage or emptied cells (`mapeWalletTire`, `mapeWalletDrain`, `mapeWalletTotal`) |
| `map-forage.js` | `mapeForage` | Wild food: shoreline/forest/meadow caps on undisturbed ground, regrow with coarse response diffusion, low-reach score field and the forager pick into worker bags (`mapeForageStep`, `mapeForageScore`, `mapeForagePick`) |
| `map-founding.js` | `mapeFounding` | Shelter founding: workers resting beyond town reach gather on high-value ground every 40 ticks and found hamlets that re-home them up to capacity (`mapeFoundingStep`) |
| `map-workers.js` | `mapeWorkers`, `WORKER_*` | Particle worker substrate: SoA pool with stable ids, walk-job → shift → walk-home → room / shelter / forage lifecycle, conductance-scaled speed (`transport.condR/D`), per-step walking fatigue (`MAPE_WORKER_WALK_TIRE`), slot-capped admission, wage split into carried gold and exact `> 0` rest/starve/disband banking (`mapeWorkersStep`, `mapeWorkersDeliverWage`, `mapeWorkersCarried`) |
| `map-scenes.js` | `mapScene`, `MAPE_SCENE_LAYOUTS` | Seeded coal scenes and scene-only actor placement tools |
| `investigate.js` | `investigation` | Investigation progress, float radius, Euclidean falloff, survey sweep and nearby list |
| `party.js` | `party`, `SKILL`, `UNLOCK_NAME` | Members, condition/morale/funds/supplies, skills, movement, camping and hiring |
| `territory.js` | `territory` | Per-faction influence fields, cell control, share and contest |
| `rivals.js` | `rivals` | Rival agents: target choice, travel, claims, extraction and scouting |
| `victory.js` | `victory` | Victory conditions, declaration check and feedback |
| `render.js` | `render`, `VIEW` | Shared canvas routing, terrain painting and survey overlays |
| `render-economy.js` | `renderEconomy`, `RENDER_STYLE` | Display presets, palettes, cached grid, demand isolines, accepted-flow traces and parcel dots |
| `render-markers.js` | `renderMarkers` | Settlement/industry markers and cached actor labels |
| `input.js` | `input` | Canvas clicks, hover target and keyboard bindings |
| `hud.js` | `hud` | Side panel, view/item switches, around-list, context actions and feed |
| `hud-economy.js` | `hudEconomy` | Three availability-gated transfer pickers, stock feedback, legends, cell/jobsite inspector and money panel (credit toggle with `creditStop` hold, `1/2` bank issuer & strategy selectors, kernel ledger) |
| `hud-display.js` | `hudDisplay` | Look radios, overlay controls and paired-map layout |
| `hud-scenes.js` | `hudScene` | Scene playback controls, actor tools and coal readouts |
| `hud-tune.js` | `hudTune` | Left tuning panel: sliders, copy/apply settings text and saved knobs |
| `hud-copy.js` | `hudCopy*` | ⧉ copy buttons on inspector, site, workforce, money ledger, party, around and events panels |
| `actions.js` | `actions*` | Player verbs spanning features (move, work, sell, hire, restore, declare) |
| `main.js` | `main`, `clock`, `$` | Composer: boot, wiring, shared clock and fixed-step tick order |

---

## 2. Shared prototype lab UI (`prototype/shared/`)

Loaded by both B2 prototype labs before each lab's `app.js`.

| File | Globals / classes | Current responsibility |
|---|---|---|
| `prototype/shared/lab.css` | — | Common layout, cards, controls and inspector styles overridden per lab by `styles.css` |
| `prototype/shared/lab-ui.js` | `$`, `ICON_PATHS`, `labIcon`, `labCopyHtml`, `labBindCopy` | DOM lookup, inline SVG icons and ⧉ clipboard buttons |
| `prototype/shared/bench-prefs.js` | `BenchPrefs` | Native B2 prefs interchange, explicit unsupported-mode rejection, import controls and fractional starting-gold select options |
| `prototype/shared/bench-prefs.test.js` | — | Cross-engine settings, validation, select, blocked-storage and zero-size render regressions (`node --test prototype/shared/*.test.js`) |
| `prototype/shared/economy-panel.js` | `EconomyPanel` | Pure inspector view (grouped stat rows, stall flags, ⧉ copy) over each lab's `diagnostics.js` |
| `prototype/shared/rank-plot.js` | `RANK_GLYPHS`, `rankNumber`, `rankGlyphPath`, `rankLegendHtml`, `rankPlotSvg` | Ranked money dot-plot SVG: borderless typed glyphs (worker, owner, town, mine, factory, gold, sawmill, farm, bank), multi-series overlay on one gold axis, zero line, per-series means |
| `prototype/shared/facility-profit.js` | `FacilityProfit`, `FACILITY_CAVEAT` | Read-only per-site lifetime profit snapshot (map-labelled facilities + bank equity rows), top 10, pin-on-map pick and copy report |
| `prototype/shared/rank-panel.js` | `RankPanel` | Wealth & profit panel shell: series checkboxes, source controls, summaries, plot, per-source top-10 lists and ⧉ copy |
| `prototype/shared/facility-profit.test.js` | — | Per-site book lifecycle, shared-owner separation, bank row and read-only snapshot regressions for both labs |

---

## 3. Particle economy lab (`prototype/particle-transfer-b2/`, load order)

Standalone 48×28 rules lab (`node --test` runs `*.test.js` in this folder).

| File | Class / globals | Current responsibility |
|---|---|---|
| `simulation.js` | `PriceEconomy` | Grid, torus/bounded neighbours, diffused price/appeal fields, cell-view rebuild, tick order and per-site lifetime profit books (`facilityProfit`) |
| `land.js` | `Land` | Terrain, moisture, shoreline flags, wasteland/claim cones, rest factor and site quality |
| `steering.js` | `Steering` | Edge conductance, full-res & coarse-forage gradient sampling and bounded particle movement |
| `forage.js` | `ForageSystem` | Half-resolution 4-tick food gradient, regenerating shore/forest wild food and Monastery gardens |
| `gold.js` | `GoldMoney` | Gold origin ledger, scenario funding, town purses, owner waterfall (routes each owner to its chosen bank), claims and transport/custody accounts |
| `owners.js` | `OwnerRegistry` | Owner and facility identities, shared/isolated cash & debt, per-facility budgets, debt limits, stable `bankSlot` firm→bank choice and atomic bank resales with issuer-preserving proceeds |
| `currencies.js` | `Currencies` | Flat SoA paper-note balances (`CURRENCY_CAP = 2`), per-town consent and note conservation drift |
| `banks.js` | `GoldBank`, `STRATEGIES` | Gold (`F1`) and credit-note (`F3`) loans, fixed lender-strategy characters (`bold`/`steady`/`cautious`), owner chartering, simple interest, default, FIFO par redemption, suspension, sale receipts and bank-held foreign-note assets |
| `goods.js` | `GoodsPool` | SoA goods particles, producer spawn buffers, haul/spoilage accrual and buyer room/cash admission |
| `workforce.js` | `WorkerPolicy`, `walletWeight` | Wallet-weighted Pareto home score (`priceHome` vs `priceRest`) and shelter rest rate |
| `workers.js` | `WorkerPool` | SoA worker particles, life-cycle states (`WALK_JOB..FORAGE`), shift/pool/room queues and entry wages |
| `worker-life.js` | `WorkerLife` | Personal comfort smoothing, split cooldown/inheritance and prolonged empty-bag removal |
| `farms.js` | `FarmSystem` | Commercial farm clearing, paid seasonal humidity harvests, outside-ring waste and 5×5 sawmill felling |
| `actors.js` | `ActorOptimizer` | Firm recipes (mine, factory, gold mine, sawmill), joint-budget input bids, conversion and scale adaptation |
| `towns.js` | `TownRules` | Room rest services, bazaar food trade, wood bids and Cheap/Med/Rich tax and room adaptation |
| `settlement.js` | `Settlements` | Forest regrowth, worker settle intent, write-time gather grid, young-town founding and wood tier build |
| `founding.js` | `FirmFounding` | Idle fresh-worker grid, deposit mask, firm siting scan, construction and insolvency closure |
| `track.js` | `WorkerTracker` | Named watched-worker personal ledger, visit tallies, event ring and wallet history |
| `diagnostics.js` | `EconomyDiagnostics` | Economy inspector snapshot, stall flags, stride history and copyable text dump |
| `tracked.js` | `TrackedPanel` | Watched Workers UI panel, sparkline and spawn/fund debug controls |
| `fields.js` | `FieldPlot`, `FieldRelief` | Dual-map canvas renderer (terrain, docked buffers, goods/worker particles, contours, tooltips) |
| `telemetry.js` | `EconomyTelemetry` | Header sparklines, Field Guide conservation ledgers and watched-worker readout |
| `wealth.js` | `WorkerWealth` | Worker personal/business money snapshot, top-10 ranking, measure control and stable-id Watch bridge (Workers source of `RankPanel`) |
| `settings.js` | `LabSettings` | Versioned JSON / `localStorage` persistence for lab experiment toggles |
| `app.js` | `RESOURCE_TITLES`, `TOOL_HINTS` | Lab composer: frame clock, map tools, preset controls and panel refresh |

---

## 4. Cell money lab (`prototype/cell-diffusion-B2/`, load order)

Standalone 48×28 Eulerian cell-field money lab (`node --test` runs `*.test.js` in this folder).

| File | Class / globals | Current responsibility |
|---|---|---|
| `simulation.js` | `PriceEconomy` | Grid, torus/bounded neighbours, diffused price/appeal fields, cost-basis advection, companion worker-gold flow and per-site lifetime profit books (`facilityProfit`) |
| `actors.js` | `ActorOptimizer` | Universal firm recipes (mine, factory, gold mine, sawmill, farm), fresh-worker pools, joint bids and scale adaptation |
| `towns.js` | `TownPolicy` | Town rooms, wait pools, crowding living tax, coal/goods/food/wood bids and Cheap/Med/Rich strategies |
| `owners.js` | `CellOwners`, `OWNERS_O1`, `OWNERS_O2` | Firm owner accounts: O2 (reference firms per kind, later sites per kind×region) or O1 per site, pooled cash, `1 / facilities` budgets and erase estates |
| `banks.js` | `CellBank`, `BANK_SEED_SHARE` | F1 gold bank: scenario-chartered reserve (bench preset), working-capital loans, simple interest, service, arrears, default and write-off |
| `gold.js` | `GoldMoney` | Conserved municipal & resident purses, firm tills, carried worker wallets, owner/bank draws, entry wages, living taxes, seller streams and the normalized `[g]` unit |
| `workforce.js` | `WorkerPolicy`, `walletWeight` | Self-moving resident workers, Pareto home blend, roadside shelter rest, commute tracking, splits and starvation |
| `land.js` | `Land` | Terrain build ladder, moisture, wild-food capacity, wasteland/claim cones, litter/CO2 disposal and healing |
| `settlement.js` | `Settlements` | Forest regrowth, cell-advected settle intent, write-time gather grid, young-town founding and tier growth |
| `harvest.js` | `Harvest` | Idle-resident foraging, scenario bootstrap timber, town food/wood stores, room-build draw, hunger and local free garden rations |
| `farms.js` | `LandFirms` | 5×5 patch sawmills, plot-clearing moisture farms with outside-ring waste and shared-claim seasonal Monastery gardens |
| `founding.js` | `FirmFounding` | Sustained idle-workforce gather grid, coal deposits, reachable profitable firm siting, wood/labor construction and self-clearing |
| `fields.js` | `FieldPlot`, `FieldRelief` | Cell-aligned heatmaps, contours, stock/gold flux vectors, plot/actor markers and tooltips |
| `telemetry.js` | `EconomyTelemetry` | Header sparklines and resource/waste/people/gold conservation ledgers |
| `diagnostics.js` | `EconomyDiagnostics` | Cell-lab adapter implementing the shared `EconomyPanel` snapshot (gold partition incl. owner cash, bank reserve, custody) and copy text |
| `settings.js` | `LabSettings`, `LAB_SETTINGS_KEY` | Versioned JSON / `localStorage` bench prefs (start gold, bank, ownership, view toggles); world changes reset the map |
| `app.js` | `TOOL_KINDS`, `RESOURCE_TITLES`, `TOOL_HINTS` | Lab composer: frame clock, map tools, funding/ownership/bank presets, saved prefs, topology/rule toggles and linked inspection |

---

## 5. Transport select lab (`prototype/transport-select/`, load order)

Standalone transfer-engine comparison on a 32×32 torus with a coal ⇄ gold facility pair.
`node --test` runs `harness.test.js` (fixture + conservation gates), `routing.test.js` (loss-aware gradient checks) and `ui.test.js` (stub DOM).

| File | Globals / classes | Current responsibility |
|---|---|---|
| `grid.js` | `GRID_SIZES`, `grid`, `gridBuild`, `gridLossNoise`, `gridLossSet`, `LOSS_RATE`, `LOSS_MAX`, `LOSS_DEFAULT`, `lossEdge`, `gridReset`, `gridCell`, `gridDistance`, `shortDx`, `shortDy` | Torus geometry, edge conductance, the loss map (raw shape kept beside the range-scaled plane) and travel loss rate |
| `heap.js` | `heap`, `heapReset`, `heapPush`, `heapPop` | One preallocated binary min-heap for the delivered-price solver |
| `trade.js` | `FIXTURE`, `scenarioReset`, `scenarioProduce`, `scenarioOffer`, `scenarioRoom`, `scenarioAccept`, `scenarioNewLedger`, `scenarioStripStock`, `ITEM_*`, `FACILITY_*` | Coal ⇄ gold cycle, facility positions and work speeds, depots and gate rules, clear's stock pass |
| `fields.js` | `fields`, `fieldReset`, `amountPlane`, `pricePlane`, `pushAmount`, `pushAll`, `diffusePlane` | Amount/price planes, proportionally split gradient push, flux read-out |
| `placements.js` | `PLACE_*`, `itemLayout`, `placementBid`, `placementGate`, `placementMove`, `placementContracts`, `placementSyncCells`, `placementMoveFacility`, `placementClear` | Five item placements: cell, depot, unified, parcels and road; the live facility move and the clear control's invalidation order |
| `solvers.js` | `SOLVER_*`, `priceEngine`, `priceEngineState`, `solverStockField`, `solverStep`, `solverClear`, `solverRelocate`, `solverInvalidate` | Five selected price fields with map-loss propagation; all physical placements read the selected field, and held Dijkstra prices re-solve when their bid or stock moves |
| `parcels.js` | `parcel`, `parcelReset`, `parcelLaunch`, `parcelStep`, `parcelRelocate`, `parcelStrip`, `PARCEL_*` | SoA parcel pool: coalescing launch, gradient climb, doorstep admission, re-aim on a move and landing on clear |
| `convoy.js` | `convoy`, `convoyReset`, `convoyPath`, `convoyUpdateLanes`, `convoyRelocate`, `convoyStrip`, `convoyStep`, `ROAD_*` | Scheduled road fleet: lanes traced from the selected price gradient, cargo carried across a move, cargo landed on clear |
| `runner.js` | `RUN_DT`, `simRun`, `runReset`, `runMoveFacility`, `runSetLoss`, `runClear`, `runStep`, `runResidual` | Run reset, the live map controls (facility move, loss range, clear), tick order (gate → solve → transport → produce) with an optional solver stride, conservation ledger |
| `render.js` | `FieldCanvas`, `RAMP_STOCK`, `RAMP_PRICE`, `RAMP_LOSS`, `rampLut`, `rampCss` | The amount, price and loss canvas maps (the loss one scaled to the live ceiling), draggable facility markers, parcel/truck dots, flow arrows |
| `app.js` | `app`, `appBoot`, `appDragStart`, `appClear`, `appSetWorkSpeed`, `appSetLossRange`, `appRace`, `appRaceTable`, `APP_SPEEDS`, `APP_SOLVER_RATES` | Boot, frame clock, selectors, price-field stride, loss-range slider, live facility drag, clear control, work-speed controls, readouts, 25-pair race |
| `routing.test.js` | — | Controlled cargo-loss and cell/parcel/road gradient acceptance across all selected price solvers |

## 6. Node experiments & probes (`experiments/`, never loaded by pages)

- **Main-game gates:** `smoke.js` (sim loop), `dom_smoke.js` + `dom_fixture.js` (stub-DOM boot/UI), `map_views.js` (display modes/overlays), `survey_spread.js`, `hydrology.js`, `mape_gold_sites.test.js` (finite gold-deposit map seeding and no minting), `mape_gold_mine.test.js` (staffed timber-gated extraction, owner issuance, depletion and conservation).
- **Map-economy checks:** `mape_transfers.test.js`, `mape_matrix.test.js` (E.7 gate: all sixteen transfer combinations on one reference scene with smoke invariants, engine engagement markers and headless passes of the plan's manual list), `mape_gas.test.js` (pure `gas` & hybrid `diff-gas` reach, time invariance, terrain walk cost, walking depletion, no-auction and switch/ledger gates), `mape_parcels.test.js`, `mape_wallets.test.js`, `mape_workers.test.js`, `mape_scenes.js`, `mape_population.js`, `mape_fluid.js`, `mape_fluid_migration.js`, `mape_forest.js`, `mape_forestry.js`, `mape_factory.js`, `mape_farm.js`, `mape_diffusion_speed.js`, `mape_co2.js`, `mape_money.js`, `mape_spread.js`, `mape_transport.js`.
- **Transport-lab probes:** `transport-loss-range.js` (the loss slider's cost: every solver × placement at 1× / 5× / 10× / 20×).
- **Particle-lab probes:** `particle_pool.js` (pool occupancy & timeout check), `m8_matrix.js` (multi-seed monetary preset comparison incl. the M.9 lender-character axis with per-bank repaid/circulation tables), `mape_particle_money.test.js` (game-side kernel gates: gold/note conservation, owner identity stability, strategy lending, F1/F3 lifecycle), `probe_longrun.js`, `probe_census.js`, `probe_firms.js`, `probe_flows.js`, `probe_towns.js`, `probe_tick_profile.js` (per-subsystem exclusive tick times on the gate's live map; `argv[4]='nowallet'` also A/Bs the E.4 wallet passes).

---

## 7. Standing documents & folders

- `draft/` (and `draft2.txt`) — **human design authority**: goals, mechanics and approved answers.
- `plan-*.md` — standalone design roadmaps derived from `draft/`.
- `prototype/economy-engines-guide.md` — plain-language explanation of particle trade mechanics, particle-vs-cell correspondence and draft audit.
- `units-and-scales.md` — field units, rate budgets and the single-pass stability rule (`D · dt <= 0.15`).
- `engine-differences.md` — what each transfer mode owns and where it deliberately differs (no food/hunger in cell workers, measured shuttle reach, identity limits).
- `findings-pitfalls-skills.md` — reusable numerical, UI and simulation lessons for agents.
- `archive/` & `prototype/archive/` — worklogs, measurement reports and archived B1 labs.
