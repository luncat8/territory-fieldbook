# particle-transfer-b2 worklog

plan: plan-particle-transfer.md — Particle Transfer B2 standalone lab with zero-death foraging and Monastery gardens
changed: plan-particle-transfer.md, AGENTS.md, findings-pitfalls-skills.md — design, lab directory rename (`prototype/particle-transfer-b2/`), coarse-field & pool notes (feature)
changed: prototype/particle-transfer-b2/{simulation,land,steering,forage,gold,goods}.js — diffused B2 fields, water/shore/forest land, conductance steering, 24×14 4-tick forage gradient + Monastery gardens, conserved gold/Transport Company vault, SoA goods particles (feature)
changed: prototype/particle-transfer-b2/{workforce,workers,actors,towns,settlement,founding}.js — pareto home policy, SoA worker lifecycle with undisturbed `WORKER_FORAGE`, `matReady`-scaled firm pools, starvation-free town rooms/rations/births, zero-gold town & firm founding (feature)
changed: prototype/particle-transfer-b2/{fields,telemetry,app,index.html,styles.css,README.md} — particle & field dual-map lab UI, `Forage` view, `Garden` tool, watched-worker inspector (feature)
changed: prototype/particle-transfer-b2/{conservation,workers,forage,founding,ui}.test.js — 16-test conservation, lifecycle, zero-death foraging, founding and DOM/canvas suite (feature)
validation: `node --check prototype/particle-transfer-b2/*.js` pass; `node --test prototype/particle-transfer-b2/*.test.js` 16/16 pass (45s chain coal 48u/goods 28u at 120s, ledgers <1e-12; 70s factory-less run 0 deaths, 24+ forage entries, garden+wild rations >10; UI 7 tabs + Garden tool finite canvas coords)
decisions: hungry/broke workers enter undisturbed `WORKER_FORAGE` (ignoring job/home/founding pulls until `food >= FOOD_FULL`) over a half-res `24×14` 4-tick food gradient fed by water shorelines, forests and seasonal Monastery gardens (`0`g charity rations)
decisions: multi-input firms scale labor pool target by `0.15 + 0.85 * matReady` so empty factories keep ~1 standby worker while mines extract coal first
pitfalls: coarse forage cells must use `target <= ambient ? ambient : max(ambient, relaxed)` so weak meadow sources never pull down garden/shore halos — full note in findings
next: playtest `prototype/particle-transfer-b2/index.html` at 64×64 scale (`32×32` forage grid), then port to `map-money-particle.js` under `mape.moneyEngine === 'particle'`

plan: plan-particle-transfer.md — food farms and worker-owned demographics
changed: prototype/particle-transfer-b2/{farms,worker-life}.js — field construction, paid seasonal harvest, personal splits/starvation (feature)
changed: prototype/particle-transfer-b2/{simulation,goods,actors,founding,land,forage,gold}.js — food trade, farm wages/siting/claims/waste (feature)
changed: prototype/particle-transfer-b2/{towns,settlement,workers}.js — remove town births/free food and founding teleport/check-in; preserve worker identity (fix)
changed: prototype/particle-transfer-b2/{app,fields,telemetry,index.html}.js/html — Food tab, Farm tool, food/split/starvation ledgers (feature)
changed: plan-particle-transfer.md, plan-map-economy.md, AGENTS.md — authoritative worker lifecycle and farm design; distinguish cell-engine population (fix)
validation: syntax checks pass; lab suite 26/26; final food-life + DOM suites 11/11; git diff --check pass
validation: canonical 120s farm chain produces >10 food, sells >1 food; food/gold/headcount/tired balances within 1e-8
validation: 180s reference run retains 24 workers, 0 starved, gold error <2e-11; reachable wild food prevents starvation
decisions: town services never own worker creation/removal/routing; founding creates rooms without moving any worker
decisions: split shares gold/food/tired; starvation returns wallet to vault and books removed tired mass
decisions: 45s personal split cooldown plus current needs/food/wealth gates; 120s empty-bag starvation grace
next: manual farm/worker checklist in plan-particle-transfer.md, then particle game-port sizing

plan: archive/20261126-branch-comparison-report.md — finish the d198120 carryover picks (follow-up review)
changed: prototype/particle-transfer-b2/gold.js — claim table grows in place (growClaims) and settlement/release compact order-preserving (dropClaim, removeClaimsFor): no cap-silent loss, FIFO preserved (fix)
changed: prototype/particle-transfer-b2/{gold,diagnostics}.test.js — 129-hire overflow regression, FIFO-order regression, food in-flight diagnostics test (test)
changed: prototype/particle-transfer-b2/diagnostics.js — full food counterpart of coal/goods asks: field mean/max/best buyer, particles, flight, ask/book/haul, underwater flag, copy line, inspector rows (feature)
changed: prototype/particle-transfer-b2/index.html — restore 16× playback option, 1× default kept (feature)
changed: findings-pitfalls-skills.md — merge still-applicable general lessons from old d198120 (mass-weighted per-worker state, write-time founding, placement cones, neutral-land fixtures, gradient-gate/saddle/queue traps, wallet ownership, batched conservation counters)
changed: AGENTS.md, prototype/notes.md, archive/20261126-branch-comparison-report.md — ownership/test counts, remediation ledger, resolution section; tag archive/d198120-old-main preserves old main (doc)
validation: `node --test` particle-transfer-b2 41/41, price-model-b2 72/72; `node --check` on edited JS
decisions: the fixed claim cap was replaced with growth rather than a larger constant — a larger cap only postpones the silent entitlement loss
decisions: FIFO is a documented settlement contract, so removals compact in place instead of swap-removing the newest claim ahead of older ones
next: none outstanding from the branch-comparison pick list; the obsolete particle-transfer engine stays archived, not restored

plan: draft/company/all.md — general wood market: sawmills fell forest into tradable wood; towns and farms buy delivered wood to build (feature)
changed: prototype/particle-transfer-b2/simulation.js — ITEM_WOOD/priceWood/nextPriceWood fields, REFERENCE_SAWMILLS seed, erase zeroes wood stockCost, updatePrices wires town/farm wood bids (feature)
changed: prototype/particle-transfer-b2/goods.js — 6th item slot (buffers/spoiled/flushOwner), admitKind wood, sawmill spawn gate, farms count as wood buyers before the isBuilding guard (feature)
changed: prototype/particle-transfer-b2/actors.js — sawmill recipe (patch:true), sellPrice wood floor, forest-room clamps in firmBids/adaptFirms, stepFirms dispatches sawmills to farms.stepSawmill (feature)
changed: prototype/particle-transfer-b2/towns.js — woodBid for young towns (WOOD_BID_VALUE 0.14, share trim 0.35, YOUNG_PULL 0.05) and wood stock cap (feature)
changed: prototype/particle-transfer-b2/settlement.js — woodTarget/needWood, tier build draws delivered m.wood with cost drawdown; dead local fellAround removed (fix)
changed: prototype/particle-transfer-b2/farms.js — stepSawmill/fellVisit felling shifts, forestShare/forestRoom, farm construction woodBid+cap, ledger credits in clearVisit and consumedWood on build draws (feature)
changed: prototype/particle-transfer-b2/gold.js — settleFirm sawmill arm uses SAWMILL_RATE/SAWMILL_LABOR for the wage surplus reserve (fix)
changed: prototype/particle-transfer-b2/{app,fields,diagnostics,telemetry}.js + index.html + styles.css — Sawmill tool (triangle icon/ink #f2ba7a), Wood resource tab, wood price/flow stats, wood ledger balance line, S actor count (feature)
changed: prototype/particle-transfer-b2/conservation.test.js — wood ledger identity in checkLedgers; young-town market test forcing REFERENCE_TOWNS[0] to tier 0 over 60s (test)
validation: node --check on all 12 touched files; full particle-transfer-b2 suite 43/43 (42 prior + 1 new); behavioral probe: 60s run fells 11.2u forest, 8.5u wood in flight, town reaches wood target 1.0, tier 0→0.62, spoiled 0
decisions: sawmill output books at the mill cell (pool owner = spawn cell) because felled cells may be empty and revenue would misroute
decisions: cap[ITEM_WOOD] is never zeroed in stepFirms — farms rewrite it in farms.step (after goodsPool.step) and it persists one tick; towns rewrite theirs in stepTowns before the pool steps
decisions: town demand is the negative feedback — when the young town matures (tier ≥ 0.5) bids stop, priceWood collapses below the sawmill gate and felling idles
pitfalls: isBuyer wood arm must precede the isBuilding guard or farms mid-construction refuse their own deliveries; vm.load order makes SAWMILL_* usable from farms.js before actors.js defines the recipe
next: browser playtest of the preview (place sawmills, watch wood flow), then Phase 4 game port stays deferred per plan

plan: prototype/particle-transfer-b2 — long-run regression: debt-spiral fix + settlement founding repair
changed: prototype/particle-transfer-b2/founding.js — staked founding (FOUNDER_STAKE_SHIFTS × wage via owners.invest), wealthiest-founder pick, FIRM_SPACING 22/12/8, founder-reach mask so scans never site past any rested worker, insolvency closure (no staff + empty purse + owed 45s → drop claims, zero owed, setActor 0, claimWriteOff counter) (fix)
changed: prototype/particle-transfer-b2/goods.js — input trade credit: admission pays cash then books the shortfall as input debt (bookInputDebt), underwater stuck consignments abandoned after 2× hold, debt enters the cost basis (fix)
changed: prototype/particle-transfer-b2/gold.js — addClaim owner-ref claims, claimCeiling/inputClaimRoom, payWageClaims routes owner-ref claims through creditOwner (fix)
changed: prototype/particle-transfer-b2/{workers,actors,banks}.js — admission refuses claim-maxed owners, material bids need cash or claim room, bank refuses lending at the claim ceiling (fix)
changed: prototype/particle-transfer-b2/settlement.js — town founding was dead since t=0: absolute FOUND_REACH sat inside the diffused rest/home ambient (unreachable 10–27×), the softened intent ramp needed reach < limit/2, the gather grid wiped every pledge tick so settlers never accumulated, and eligibility demanded an empty home cell; now FOUND_REACH is a 0.4 share of the smoothed peak town reach, the ramp is binary per plan, writes accumulate per rest episode until founding (cooldown gates placement), and resting workers pledge wherever they are (fix)
changed: prototype/particle-transfer-b2/diagnostics.js — firmsClosed/claimWriteOff/poolParticles + pool-stall flag (instrument)
changed: experiments/probe_{longrun,census,towns,flows,firms}.js — TSV long-run probes, not loaded by the page (instrument)
validation: full suite 74/74; 113k run: towns 2→13, labor worked 9491 (+22% vs log), goods eaten 1171 (×1.9), wage-claim write-off 47.6 (log 5736), abandoned write-down 1410 (log 8486), food spoil 0, owed 66 (log 515), gold conserved err 2.3e-9
decisions: workforce.js rest/home emission rescale (quality-scale bids) was tried and reverted — it descaled the walk-home knee/dock calibration, cut shift throughput 14% and broke 3 pins; the relative founding threshold works at any scale
decisions: bank equity winds to ~0 by 112k (90 small defaults ≈ 5.5 of 6.0 written off) — M.4 makes write-offs the loss sink and redemption suspends credit when the reserve empties; the economy continues on stakes, trade credit and retained earnings
next: browser playtest of the preview; consider capping mine founding to visible coal demand to cut the coal surplus (spoil 1886)

plan: prototype/particle-transfer-b2 — playtest log 20261129-3 economy audit & low-margin mine founding guard
changed: prototype/particle-transfer-b2/founding.js — full-cost + SELL_MARGIN + itemGate + buyer-reach (0.12–0.20·peak) scan using max(priceLabor[i], anchor, 0.75·meanFirmWage, 0.12·refRestFee), MINE_SPACING 6, FARM_SPACING 22→11 (fix)
changed: prototype/particle-transfer-b2/goods.js — gate cost markdown on sIdle≥SPAWN_FLUSH_TICKS so D1 throttles oversupply; COAL_SPAWN_UNIT 0.15 & FOOD_SPAWN_UNIT 0.36; write down zero-slope stranded road cargo after 2·holdTicks (fix)
changed: prototype/particle-transfer-b2/{simulation,actors,workers}.js — smoothed active-firm refLabor for priceLabor fieldDock + itemGate floor + 1.5× relaunchFresh hysteresis so gold-mine slot toggles do not strobe commuters (fix)
changed: prototype/particle-transfer-b2/{towns,settlement}.js — damp single-visitor wallet spikes, cool uncrowded surplus town fees (>2.5× reserve), overflow + claim≤0.12 town siting at FOUND_RADIUS 6 (fix)
changed: prototype/particle-transfer-b2/{gold,banks}.js — skip building reserves, cap costRate wage by entryWage, service overdue loans from full purse, clamp goldPaid≤owners.cash for 0-ULP zero-gold invariance (fix)
changed: prototype/particle-transfer-b2/{founding,conservation,forage}.test.js + experiments/probe_*.js — mine-profit/spacing, stranded road cargo, scale-invariant surplus fee tests; probe script list synced with currencies/settings (test)
validation: node --check all lab + probe files; full suite 77/77 pass; 45031-tick log replay: mines 43→16, closed 13→2, defaults 39→9 (bank equity -1.79→+6.12), farms 2→6, empty bazaars 5→0, comfort 0.39→1.00, town gold 53%→26%, broke 261→46, underwater asks 0/4
decisions: kept SPAWN_UNIT 0.06 for comfort goods/wood (raising goods batch slowed early comfort saturation in 120s split gate) while scaling bulk coal/food parcels to 0.15/0.36
pitfalls: re-steering off !hasRoom buyers with floor=0 made underwater cargo ping-pong onto road cells with waitTicks=0; road cells also needed 2·holdTicks abandonment for non-perishables
next: browser playtest at 12–20 min to inspect regional 5-town / 6-farm balance and optional credit-on long-run dynamics

plan: prototype/particle-transfer-b2 — playtest log 20261129-4 sawmill work radius, forest animation and diagnostics flags
changed: prototype/particle-transfer-b2/settlement.js — sumAround takes an explicit window radius instead of hard-coding FOUND_RADIUS (fix)
changed: prototype/particle-transfer-b2/farms.js — forestShare sums forest over SAWMILL_RADIUS (5×5 work window), so canCut/forestRoom/founding siting see the mill's actual clearing radius, not the 13×13 founding window (fix)
changed: prototype/particle-transfer-b2/fields.js — paintCells tints live forest cover over the static terrain (bg += 22·cover, br −= 6·cover) so felling and regrowth are visible on the map (feature)
changed: prototype/particle-transfer-b2/diagnostics.js — idleFarms flag now also requires optimizer.isHiringFirm (a full barn resting by design is not idle); wallet-share flag/panel threshold 0.5 → 0.85 (fix)
changed: prototype/particle-transfer-b2/goods.js — emit defaults origin to the emitting cell when the producer tag is omitted, so 4-arg test emits stop booking payee/facility/looseWood against cell 0 (fix)
changed: prototype/particle-transfer-b2/{conservation,food-life,render}.test.js — 7 new tests: outputHeld depot+loose-wood accounting, stepFirm depot clamp, wage-bid/barn cooling, forestShare radius, one-cell felling visit, forest cover tint pixel (test)
changed: experiments/probe_longrun.js — pool column added and foodSpoil reads s.foodSpoiled (was s.spoiledFood, always 0) (fix)
changed: AGENTS.md — particle-transfer-b2 test count 77 → 84 (doc)
validation: node --check on all touched files; full suite 84/84 pass (77 prior + 7 new); exact 12-order scale invariance restored (worst rel 0 after reverting the generalized outputHeld); 100k probe: workers 512, births 488, gold conserved err 2.6e-9, bankEq 16.8, wallet 69%, pool 2048/2048 with food spoiled 6583 — same regime as log4 (t=27:42)
decisions: depot + loose-wood outputHeld reverted — counting in-transit particles for every kind fed money-ULP-noisy particle sums into >= gate boundaries (breaking 1e-10 scale invariance: worst rel 1.36e-5) and, with pipeline stock against depot-sized buffer targets, halved throughput (coal 18.2→7.3, labor 56→22, births 3→0), failing 4 threshold pins; the plan already specifies depot-scoped barns (:241) and wood-only unsold-total throttling (:224, baseline looseWood), so no plan wording change is needed
decisions: diagnostics wallet-share threshold raised to 0.85 because a 70% worker share is the designed steady state (returns only through paid town rest), not a stall — the flag now fires only on genuine hoarding
pitfalls: goods-pool saturation at 100k (2048/2048, food spoiled 6583 vs log4 7116) predates these fixes and remains the top long-run bottleneck; bisect note — reverting actors.js alone made invariance worse (rel 0.065), only reverting goods.js restored exact 0, so the gate-boundary coupling lived entirely in the outputHeld generalization
next: attack the pool saturation (stopped shipments wedge depots → production spoils at emit), then browser playtest of the forest tint and sawmill radius in the preview

plan: particle-transfer — goods-pool saturation investigation (2026-11-30)
changed: experiments/particle_pool.js — observational lifetime/cap-loss census, experiment-only capacity override and sub-dust admission stall reproduction
changed: archive/20261130-particle-pool-{report.md,2048.jsonl,4096.jsonl,stall.jsonl} — findings and decision evidence; no browser/runtime edits
validation: full lab suite 84/84; node --check probe; 100k baseline exactly reproduces reported rounded gold error/equity/births; 100k doubled-cap comparison; focused stall assertions pass
validation: baseline first full tick 29255, 20559 ticks ending full, 432/2048 zero headings at 100k; zero rejected food emits, 334 rejected wood bundles (86.15 u)
decisions: do not raise capacity as a fix — 4096 slots never fills, but food consumed +0.77%, food spoiled +58.10%, comfort goods consumed −8.91% on the compared trajectory
pitfalls: positive cash can mark cargo arriving/reset wait, while admitKind rejects sub-dust partial purchases; one coal parcel survives 5000 goods updates with no delivery and wait=0
next: regress and repair timeout resets on attempted rather than successful admission/movement; measure released slots before changing dispatch fairness or farm output

plan: particle-transfer — timeout loophole fix + released-occupancy measurement (2026-11-30)
changed: prototype/particle-transfer-b2/goods.js — wait clock now tracks actual progress: stepMove buyer-arrival branch advances the clock and writes down at holdTicks*2 when admission keeps failing; moveParticle returns bool and never resets the clock (reset only on a real advance); admitKind resets waitTicks on acceptance; new stranded(p,k) helper owns the deadline for blocked-advance and local-maximum stalls uniformly
changed: prototype/particle-transfer-b2/timeout.test.js — 3 regressions: sub-dust cash rejection stall, blocked steering-advance wedge, positive-control legitimate delivery (genuine: 2 fail on original goods.js, all pass on fix)
changed: experiments/particle_pool.js — --repro repurposed from bug-reproducer to fix-guard (asserts loophole_closed: clock advances pre-deadline, shipment written down post-deadline)
changed: archive/20261130-particle-pool-timeout-fix-report.md, -fixed-{2048,4096,repro}.jsonl — post-fix census evidence
validation: node --check goods.js + particle_pool.js SYNTAX OK; full suite 87/87 pass (84 conservation + 3 timeout), 0 fail; 100k census fixed-2048 pool 1016 never full vs baseline 2048 full @29255; fixed-4096 identical to fixed-2048 (scale invariance restored); --repro passes on fix, fails on original (peak 0)
decisions: do NOT raise capacity or tune production — the timeout loophole was the entire cause of full saturation; closing it released ~1032 slots at 2048 (now ~50% occupancy, never full) and restored exact cap-invariance; freed slots lifted throughput (food emitted +101%, goods emitted +47%, food consumed +19%, defaults 23→19) so no dispatch/farm tuning is warranted; spoilage rose (+164% food) but that is correct — previously-pinned unspoiled cargo that never delivered is now written down for fresh delivering cargo
next: none blocking — loophole closed and saturation quantified; browser playtest of the pool under normal play remains the open runtime check

plan: particle-transfer + gold-and-paper-money M.8/M.10 — halo-safe bids, multi-slot M.8 presets & 7-axis matrix (2026-12-01)
changed: archive/20261130-particle-pool-timeout-fix-report.md; prototype/particle-transfer-b2/goods.js — previous-task cleanup: removed stray JS headers on markdown report, deduplicated stepMove timeout write-down blocks via stranded(p,k), and restored single-tab indentation/comment budget (fix)
changed: prototype/particle-transfer-b2/{actors,fields,diagnostics,wealth,workers,worker-life,towns,founding}.js — capped ITEM_LABOR in firmBids otherCost at min(priceLabor, entryWage), enabled walking-worker draw on commodity views, made worker/owner diagnostics and wealth multi-slot note-aware, and added O1/O2 founding isolation (fix/feature)
changed: prototype/particle-transfer-b2/{simulation,land,farms,currencies,owners,banks,gold,settings,app}.js — wired deterministic scenario.seed, D0/D1 depot mode, O1/O2 owner mode, F0 bank-off & owner-charter funding, and 2-issuer Bank A/Bank B runtime with rival-note par redemption (feature)
changed: prototype/particle-transfer-b2/{render.test,m8-modes.test}.js, experiments/m8_matrix.js, AGENTS.md, plan-particle-transfer.md, findings-pitfalls-skills.md — 5 new M.8 regressions (92 total tests), 3-seed 7-axis experiment runner, synced docs (test/doc)
validation: node --check all touched .js; node --test prototype/particle-transfer-b2/*.test.js 92/92 pass; smoke + dom_smoke 0 fail; m8_matrix 63 runs (19 configs x 3 seeds + stress) |drift| <= 5.2e-12, 0 deaths
decisions: freeze M.10 defaults for game port — G1, O2 (spoil 29.9 vs O1 64.1), D1 (wrDown 1.54 vs D0 3.33), T0, F1 default + F3 toggle, CONSENT_ALL default + SELECTIVE toggle, 1-issuer default on 2-issuer SoA kernel
pitfalls: scaling goldPerWorker alone preserves the 25% reserve ratio by redenomination invariance; test convertibility stress via shares.bank or 0g + CONSENT_SELECTIVE (84.7% suspended)
next: freeze particle-transfer-b2 lab and port validated monetary kernel to map-money-particle.js (M.10 Phase B)

