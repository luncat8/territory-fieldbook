# Gold and paper money — design evidence

## M.0–M.9 · Proposed design, 2026-11-27
- changed: `draft/gold-and-paper-money.md` — design brief, separated proposals and five approval questions.
- changed: `plan-gold-and-paper-money.md` — inspected baseline, gold/transport rules, three monetary models, gates and comparison tests.
- changed: `plan-particle-transfer.md` — proposed monetary-extension cross-reference; runtime baseline unchanged.
- review: prior wage-claim remediation preserves stable-worker FIFO ownership; carry that invariant into mine/credit design.
- evidence: both labs credit gold directly via `money.dig`; particle town placement seeds gold; haul fees/custody share a town-dripped vault.
- evidence: particle wood is local farm stock, not a traded resource; neither lab app/model provides save/load persistence.
- decisions: backed notes are a control, credit notes test liquidity expansion, public notes test tax/service demand; no automatic universal acceptance.
- validation: local Markdown targets and baseline code paths reviewed; `git diff --check`; no runtime changes or simulation reruns.
- next: confirm source-draft choices, then implement G1/G2 in the particle lab before banking.


## M.1a/M.1b/M.4/M.7–M.9 · Ownership, funding and depot design, 2026-11-27
- changed: `plan-gold-and-paper-money.md` — owner/facility identities, shared budgets, gold lending, debt/rate policy, depot alternatives and comparison gates.
- changed: `gold-and-paper-money-LLM-suggestion.md` — concise alternatives and open decisions; identifies human draft rather than impersonating it.
- changed: `plan-particle-transfer.md` — corrected source link and proposed owner/depot/bank boundaries; runtime baseline unchanged.
- review: previous plan linked a nonexistent human draft and missed the now-traded wood/sawmill chain; corrected active documents, preserved historical review.
- evidence: particle `actors.js` gold recipe is labor-only; `goods.js` trades wood and retains route-gated output; money/cargo ownership remains cell-indexed.
- decisions: one owner registry supports isolated/shared purses; gold lending precedes note issuance; existing output buffers are the depot control.
- decisions: compare ownership, inventory, funding and issuer policy independently; defer currency couriers, upgrades and site negotiations.
- validation: local Markdown targets and referenced code paths reviewed; `git diff --check` passed; documentation only, no simulation reruns.
- next: confirm historical starting gold, shared-owner recourse, depot/log exception and paper/save scope, then implement one mine–wood–gold-loan loop.

## M.0–M.9 · Confirmed decisions from human answers, 2026-11-27
- changed: `plan-gold-and-paper-money.md` — status to confirmed design; starting gold = 1 g/worker scenario amount; shared owners default; internal depot + demand-gated transport; D2 removed; credit notes primary, backed notes control; debt limit, bankruptcy and bank takeover; worker-owner founding; first end-to-end scenario.
- changed: `gold-and-paper-money-LLM-suggestion.md` — resolution table of accepted/revised/rejected proposals.
- changed: `plan-particle-transfer.md` — monetary extension and firm-founding sections updated to confirmed shared-owner, credit-note and worker-owner rules; runtime baseline unchanged.
- decisions: fully backed one-for-one banknotes rejected as a game feature (substitution, not expansion); credit notes are the only paper mechanism.
- decisions: no reserved buyer-directed dispatch — cell and particle transport engines cannot support it by design.
- decisions: price/demand fields always emitted and faded; item transport skipped only when there is no demand gradient.
- decisions: forest-cut logs placed at the cut cell; food-in-depot deferred to a later comparison.
- evidence: human answers recorded in `draft/economy-money-bank.md` (answers section), source of the decisions above.
- validation: documentation-only change; `git diff --check` on touched Markdown; no runtime changes or simulation reruns.
- next: implement G1/O2/D1 + G2/B0 in the particle lab — the gold-site, forest-sawmill, bank-loan first scenario.

## M.1/M.10 · Starting food and prototype-to-game boundary, 2026-11-27
- changed: `plan-gold-and-paper-money.md` — workers start with full food in the particle engine (real-asset grant, not gold); added M.10 prototype-to-game boundary and end-of-prototype gate.
- decisions: workers begin with a full `food` bag so the opening transient is not a starvation cycle; funding the bag is a scenario real-asset grant, not money.
- decisions: the particle lab is a rules lab, not a second game. Build in it only what tests a monetary rule; transport staffing, science and other gameplay features build straight in the game.
- decisions: prototype ends at the M.7 end-to-end gate (G1+O2+D1+G2+B0/P1); then port the kernel to `map-money-particle.js`, flip the default, archive the lab.
- validation: documentation-only change; `git diff --check` on touched Markdown; no runtime changes or simulation reruns.
- next: run the money prototype to the M.7 gate, then port the kernel to the game.

## G1/O2/D1/G2/F1 · First money slice in the particle lab, 2026-11-27
- changed: `prototype/particle-transfer-b2/` — new `owners.js` (shared owners, facility ids, budgets, debt limit) and `banks.js` (F1 loans, interest, grace default, write-off); `gold.js` rewritten (origin ledger, scenario funding, owner waterfall, transport/custody); goods payee/origin particles; gold mine needs wood; logs placed at the cut cell; worker-owner founding incl. sawmills; diagnostics/tooltips/ledger UI.
- decisions: starting gold `1 g × workers` split bank 25 / owners 35 / towns 20 / wallets 20 %, recorded once; empty buckets fold into bank equity.
- decisions: bonuses only from earnings (no open loan, never below paid-in capital); extracting owners self-fund; claims stay owner debts after facility erase.
- decisions: D1 is the existing spawn gate — output waits in the depot until a demand gradient clears its floor.
- evidence: 180 s default run — mined 104 g, 0 starved, 1 loan cleared (reference sawmill, t≈98 s), 3 defaults (new founders' farm/mine/factory), coal 19 vs 62 legacy.
- evidence: start-gold knob 0.5/1/2/14 → coal 17/19/22/38, goods eaten 2/3/6/11; nominal constants are calibrated to the old money level.
- validation: `node --test` in the lab → 49/49 (L1); new `banks.test.js` covers loan repay, default, limits, portfolios, wood-gated gold and the M.7 scenario.
- next: scale nominal price constants with the scenario money level (or a price-level knob), then add credit notes (P1).

## Independent seed / adaptive nominal prices
- changed: `map-money-gold.js` — independent 1 g/population-proxy scenario seed; optional setup amount; horizon split preserved, target-price calibration removed.
- changed: `prototype/price-model-b2/gold.js`, `towns.js` — independent scenario amount; adaptive rest fee no longer has a permanent starting-tax floor.
- changed: cell regressions — historical throughput/billing fixtures explicitly retain 5.165384615384615 g/proxy unit; default low-gold circulation tested separately; extraction inflation uses a same-gold no-extraction control; crowd fee checks isolate crowding from changed resident wealth.
- changed: both money plans — preset prices are transient guards, not equilibrium targets; monetary-scale acceptance and zero-start/redenomination distinctions.
- validation: syntax checks pass; main seed/price/full-tick tests 4/4; new cell funding/circulation tests 2/2 (0.5/1/2 g, 30 s without extraction); cell existing tests 72/72 across scoped runs (42 + 2 revised, 27 + 1 revised).
- decisions: no starting-money → preset-price coupling. Main/cell allocation still uses their existing population proxy; particle scenario funding already uses actual headcount.
- pitfalls: decoupled seeding is not full scale invariance. Particle taxes/fee floors and nominal transport/affordability constants remain to audit; low-gold cell throughput differs from the historical fixture.
- next: remove persistent nominal anchors using current-budget/earning signals; compare normalized real throughput across gold amounts, including the particle lab, without raising scenario funding to mask stalls.

## Particle-transfer B2 · Arbitrary-scale invariance & flow stabilization, 2026-11-27
- changed: `prototype/particle-transfer-b2/{simulation,steering,gold,owners,banks,towns,workforce,settlement,goods,actors,farms,founding,workers,worker-life,fields,track,diagnostics}.js` — audited and replaced all `[g^1]` nominal floors/knees/epsilons, labor-relative haulage (`HAUL_LABOR`), town reserve rebates, sequential FIFO `admitKind`, barn-full farm throttling, `SNaN` sawmill tag, and adaptive field ramps.
- changed: `prototype/particle-transfer-b2/{gold-seeding.test,ui.test}.js`, `plan-particle-transfer.md`, `plan-gold-and-paper-money.md`, `findings-pitfalls-skills.md` — 12-decade closed-economy invariance, zero-gold, 1 g/worker open-economy health, and canvas `fillText` NaN tests.
- decisions: haulage, item gates, gradient knees/dock slopes, rest/ration fees, unpaid-claim caps and split thresholds derive from live prices/wallets/`unitScale()`; `admitKind` admits whole FIFO particles against live `cashAt` instead of proportional crumb shaving.
- evidence: closed-economy 35 s / 55 s runs at `goldPerWorker ∈ {1e-6, 0.5, 1, 2, 14, 1e6}` match to 15 digits across coal, goods, wood, food, labor, `wages/gpw` and `taxes/gpw`; default 1 g/worker 5201-tick & 7200-tick runs sustain all 4 chains, births = 4, defaults = 0, gold error `< 5e-12`.
- validation: `node --check prototype/particle-transfer-b2/*.js` and all 12 `*.test.js` suites (`52/52` subtests) pass with zero edits to existing test assertions.
- next: proceed to credit notes (P1) or port validated particle money kernel to `map-money-particle.js` per M.10.

## M.3/M.4/M.7 · Credit notes (P1) in the particle lab, 2026-11-27
- changed: `prototype/particle-transfer-b2/banks.js` — F3 note issuance (reserve-unbounded, never gold), `noteLoan` per-owner flag, notes-first debt service, FIFO redemption queue with partial fills, live `isSuspended`/`notesSettled`, equity net of `noteLiability`; `gold.js` — note purse/transport/custody ledgers, notes-first `debit`/`creditOwner`/`payEntryWage`/`payTown`/`payTransport`, `noteTotal()`, note escheat in `dripToTowns`, combined gold+notes `settleOwner` trigger and service budget (re-read after `request`, matching the original waterfall).
- changed: `prototype/particle-transfer-b2/owners.js`, `workers.js`, `worker-life.js`, `towns.js`, `goods.js`, `simulation.js` — note wallet columns, notes-first ration/room/admission splits (tracker keeps gold portions only so the watched-ledger identity stays exact), notes shared on split and escheated on death, `creditOn`/`creditStop` preference outside `model.reset()`.
- changed: `prototype/particle-transfer-b2/{diagnostics,telemetry,app}.js`, `index.html` — snapshot fields, two Gold panel rows, suspension stall flag, copy line, owner `note` state; `notes-issued/retired/held` ledger line; credit checkbox (localStorage-only restore, `{v:1,credit}`), Redeem control for the watched worker, credit messages.
- changed: `prototype/particle-transfer-b2/credit.test.js` — new 7 tests: default-off safety, issuance without gold, M.4 repayment ring, default isolation, redemption suspend/resume, stop gate, 150 s reference identities; `plan-particle-transfer.md`, `AGENTS.md` P1 status and test counts (59/74).
- decisions: expansion adds notes, never gold — issuance books owner notes against a matching loan asset; only repayment/redemption touch the reserve. Payment is notes-first (Gresham) everywhere except the bonus waterfall, wage claims, `held()` and `money.total()`, which stay gold-only.
- decisions: the credit switch may only fall once `notesSettled()`; a blocked uncheck stops new note loans (F1 resumes), reverts the checkbox and leaves the liability to run off. Partial redemption fills at par, queues the rest FIFO with the holder, and voids slices whose holder has spent the notes.
- evidence: credit-off lockstep against pre-change HEAD at 1e6 g/worker shows zero divergence over 2100 ticks after fixing a stale pre-request `spendable` read — debt service must see the fresh loan, exactly as the original cash-only waterfall did.
- validation: `node --check` all lab files; particle `node --test` → 59/59 (52 existing untouched + 7 new); price-model → 74/74.
- next: M.7 lab gate (B0/P1) is green — port the validated money kernel to `map-money-particle.js` per M.10, or take P2 issuers first if comparison work should precede the port.

## Weak-economy consolidation · SoA currencies, selective consent & 0 g/worker F3 bootstrap, 2026-11-29
- changed: `prototype/particle-transfer-b2/currencies.js`, `settings.js` — flat SoA `Currencies` (`CURRENCY_CAP = 2`, slot-0 zero-overhead alias to `owners.notes`/`money.notePurse`/`workers.notes`, `CONSENT_ALL`/`CONSENT_SELECTIVE`, `drift(k)`) and versioned `LabSettings` (`v1`→`v2` migration, JSON/storage persistence).
- changed: `prototype/particle-transfer-b2/{owners,banks,gold,actors,workers,worker-life,towns,founding,goods,steering,simulation}.js` — `invest`/`buyFacility` with watched-worker gold tracking; stable worker ids in `GoldBank` redemption queue, `goldInterest`/`noteInterest` split, `refusalCool`; non-dripping `custody`, `T0`/`T1` transport presets, notes-first wage claims & bonuses, `0 g/worker` F3 bootstrap (`townCool`, `unitScale`, `debtHeadroom`); `min(entryWage, priceLabor)` + `!hasBetterNeighbor` job pass-through with relative `1e-12` tie-breaker; `writtenDown` ledger; local `hasProject`.
- changed: `prototype/particle-transfer-b2/{diagnostics,app,index.html,credit.test,ui.test,currencies.test}.js`, `AGENTS.md`, `plan-particle-transfer.md`, `findings-pitfalls-skills.md` — lab controls (`0/1/10 g/w`, `T0/T1`, selective consent, prefs export/reset), M.6 metrics, updated standing specs, and 5 new multi-currency/consent/0g-F3/custody/settings tests.
- decisions: rejected `bb`'s per-tick `.reduce()` allocations, hardcoded `[g^1]` gates, `credit.js` wrapper and `WEALTH_RICH` breaking default `CONSENT_ALL`; Rich towns demand gold under `CONSENT_SELECTIVE` and workers redeem notes on demand at check-in/ration purchase.
- evidence: `0 g/worker` closed economy (`creditOn = true`, no gold mine, 7200 ticks) originates 10 note loans (`goldTotal = 0`, `drift = -1e-15`), sustains all 4 commodity chains (`coal = 43.4, goods = 18.9, wood = 3.7, food = 96.5`) and `births = 4, deaths = 0`; 12-decade closed-economy invariance holds to `< 1e-10`.
- validation: `node --check prototype/particle-transfer-b2/*.js`; `node --test` `prototype/particle-transfer-b2/*.test.js` (`74/74` pass); `smoke` (`0` failures) + `dom_smoke` (`0` failures).
- next: freeze the particle lab at the completed M.7/P2 gate and port the monetary kernel (`owners`, `currencies`, `banks`, `gold` waterfall, depot/settlement) to `map-money-particle.js` per M.10 Phase B.

## M.8 Controlled Experiment Matrix & M.10 Lab Freeze Gate, 2026-12-01
- changed: `prototype/particle-transfer-b2/{simulation,land,farms,goods,actors,owners,currencies,banks,gold,workers,worker-life,towns,founding,fields,wealth,diagnostics,settings,app}.js` — added halo-safe `otherCost` labor cap (`min(priceLabor, entryWage)`), `O1`/`O2` owner mode, `D0`/`D1` depot mode, `F0` bank-off & `charterFromOwners`, live `issuerCount = 2` (`Bank A`/`Bank B`, east/west `CONSENT_SELECTIVE`, rival-note par redemption), fractional-worker `unitScale()`, and multi-slot note-aware diagnostics/render/wealth.
- changed: `prototype/particle-transfer-b2/{m8-modes.test,render.test}.js`, `experiments/m8_matrix.js`, `findings-pitfalls-skills.md`, `AGENTS.md`, `plan-particle-transfer.md` — 5 M.8 regression tests (`92/92` total), 3-seed × 7,200-tick 7-axis matrix runner, recorded results and M.10 frozen defaults.
- decisions: freeze `G1` + `O2` + `D1` + `G2` + `T0` + `F1` (with `F3` & `CONSENT_SELECTIVE` toggles) + `1` default issuer on the 2-issuer SoA kernel (`P1` strict separation) for the `map-money-particle.js` port; keep `O1`, `D0`, `F0`, `T1`, and `2`-issuer modes as lab comparison presets.
- evidence: across 57 controlled runs (`seeds ∈ {0,1,2}`, `7200` ticks), `O2` cuts spoilage `64.1 -> 29.9` and Gini `0.45 -> 0.38` vs `O1`; `D1` cuts write-downs `3.33 -> 1.54` and defaults `0.3 -> 0.0` vs `D0`; `F1` matches `F1_own` identically; `0g F3 ALL` bootstraps all 4 chains while `0g F3 SELECTIVE` suspends `84.7%` under Rich-town gold demand; max gold/note drift `<= 5.2e-12`, `0` deaths.
- validation: `node --check` on all touched `.js` files; `node --test` `prototype/particle-transfer-b2/*.test.js` (`92/92` pass); `smoke` + `dom_smoke` (`0` failures).
- next: port frozen monetary kernel (`owners`, `currencies`, `banks`, `gold`, `D1` depot) to `map-money-particle.js` under `mape.moneyEngine === 'particle'` (M.10 Phase B).

## M.4 Bank strategies (characters) + firm bank choice, 2026-12-06
- changed: `plan-gold-and-paper-money.md` — recorded confirmed decision: banks keep no service area and lend to all firms; each bank runs one of three fixed lender characters (`bold`/`steady`/`cautious`, differing in rate and cover); each owner carries a stable `bankSlot` choosing its bank; acceptable if most paper money becomes useless and firms drop to one bank.
- changed: `prototype/particle-transfer-b2/banks.js` — `STRATEGIES`/`STRATEGY_IDS` table; `GoldBank` takes a `strategy` id and uses its rate/cover in `request`/`service`; term/grace/min stay global.
- changed: `prototype/particle-transfer-b2/{owners,gold,simulation,founding,settings,app,diagnostics,index.html}.js` — owner `bankSlot` column with round-robin split at creation; `bankForOwner` routes by `bankSlot` (not parity); `setBankStrategies` live swap; founder loan sized from the bank's own cover; settings schema `bankStrategies`; two strategy selectors + per-bank diagnostics rows.
- decisions: distinct default strategies (`bold`/`cautious`) so two issuers do not mirror; firm choice is a stable assignment split across issuers (adaptive choice deferred); cover/rate are the isolated comparison axes.
- evidence: new `bank-strategies.test.js` (5 tests) — characters ordered bold<steady<cautious in rate and reversed in cover; request sizes by cover; service accrues by rate; owners split across both banks; settings round-trip preserves strategies; 2-issuer distinct-strategy run conserves gold and both note ledgers.
- validation: `node --check` on all touched `.js`; `node --test` particle lab → `109/109` (104 existing + 5 new); `smoke` (`0` failures).
- next: run the M.8 comparison matrix with distinct strategies to measure which character yields better repaid-loan/circulation outcomes, then port the kernel per M.10 Phase B.


## M.8 lender-character comparison + M.10 Phase B kernel port, 2026-12-06
- changed: `experiments/m8_matrix.js` — lender-character axis (9 scenes: 3 single-issuer characters, 3 distinct pairs, 3 × 0 g bootstrap) with per-bank repaid/circulation tables and `Cleared/Repaid`/`Circ` columns; raw run in `archive/20261206-m8-strategy-matrix.txt`, reading + decision in `archive/20261206-m8-strategy-report.md`.
- changed: `map-money-particle.js` (new), `map-economy.js` (dispatch `mapeStepMoney` → `mapeKernelStep`, engine hooks in `mapeInit`/`mapeReset`/`mapeFinishSetup`, `moneyEngine` default flipped to `'particle'` per M.10 Phase B), `index.html` (script order), `map-money.js` (`external` engine-held gold bucket in the residual identity; player trade routed to the active engine's books), `map-money-gold.js` (`mapeGoldPlayer`: trade debits town purse then wallets — fixes a live leak where sold revenue never left the gold books), `code-index.md`.
- changed: `experiments/mape_particle_money.test.js` (new, 9 gates: 1 g/worker split across bank/owner/town/wallet buckets, no placement minting, stable owner ids across closure, trade conservation, strategy ordering + fallback, issuer split, F1 reserve lending + service, F3 note conservation, credit toggle mints nothing), `experiments/mape_money.js` (rewritten to the engine-agnostic contract; it still referenced the archived minted engine and crashed), `experiments/mape_gold_seed.test.js` (full-boot test pins `moneyEngine = 'gold'`), `experiments/smoke.js` (step before sampling settlement funds after trade).
- decisions: kernel rides the gold substrate's prices/bills/coin transport and adds owner accounts (O2 portfolios anchored to settlements), strategy banks, bounded revenue-riding facility floats (insolvent sites accrue claims instead of borrowing the gap, plan M.1), notes as parallel per-channel columns over the same ask gradients, redemption queue + suspension, game-calibrated global terms (limit 120, min 1.6, term 240, grace 90) — lab scale constants defaulted every boot loan; loan sizing rides a 120 s revenue EMA (plan M.4 repayment budget), not the transient town-purse dump.
- evidence: M.8 — cautious best per-loan repayment (pair defaults 0.3 vs bold 0.7), bold most circulation (1.77 vs 1.24 g), real economy indifferent at 1 g, bold decisive at 0 g (15.8 vs 2.3 goods); drift ≤ 6.9e-12 across 28 configs. Port — 9/9 kernel gates, `mape_money` 12/12 both engines, gold-seed 4/4, smoke/dom_smoke/map_views 0 failures; default-engine boot conserves gold to ~1e-11 over 480 s with owners (82), F1 loans, payouts and wage flow.
- pitfalls: probe scripts must step before reading `mapeMoney` residuals — display fields refresh on the write-interface pass, not at trade time; boot town-purse dumps spike revenue EMAs, so loan sizing needs a longer smoothing horizon than the lab.
- next: confirm the M.8 decision (single-issuer `steady`, two-issuer `bold`+`cautious`) and record it in M.9; then credit-money toggle UI + ledger panel (⧉ `mapeKernelLedger`) in the game HUD, followed by Phase C game-side features.

## M.9 stage rule confirmed + bootstrap credit + money HUD panel, 2026-12-06
- changed: `map-money-particle.js` — bootstrap stage (`mapeKernelStageNow`: outstanding notes > half of circulating gold, incl. an untouched 0 g scene) overrides every bank with expansion terms and rides the cost horizon instead of proven revenue (plan M.9 separate behavior); stage-split `bootLoans`/`bootCleared`/`bootDefaults` ledgers; per-loan `rateOrig` pinning so a stage flip or strategy swap never reprices an open loan (plan M.8: new rates affect new loans only); convertibility window capped at the reserve (a blanket sweep manufactured suspension demand the lab never had); `mapeKernelSetIssuers` applies confirmed defaults (single `steady`, pair `bold`+`cautious`); `startGoldPerWorker` scenario knob (plan M.1) + money-frame unit scale for the loan minimum (fixed 1.6 g strands 0.05 g/worker frames).
- changed: `experiments/mape_particle_money.test.js` — 5 gates: stage detection + terms override + scenario top-up flip; boot credit contract (cost-horizon sizing, pinned bold rate, note conservation, no manufactured suspension); 0.05 g/worker frame lending + conservation; pinned rates survive a live strategy swap; issuer strategy defaults.
- changed: `index.html`/`hud-economy.js`/`hud.js`/`hud-copy.js` — money panel: credit-notes toggle + stage-aware kernel ledger with ⧉ copy (worklog 12-06 next step).
- changed: `draft/economy-money-bank.md`, plan M.8/M.9, `archive/20261206-m8-strategy-report.md` (pair tables follow the bank slot, not the character — corrected), findings — the confirmed stage rule recorded at all levels.
- decisions: the 0 g table measures takeoff, not book quality; `bold`+`cautious` stands for the working-economy contrast, no longer because bold bootstraps. Exact-0 g game bootstrap stays deferred: absolute price fields (start at 0, purse-derived bids) leave nothing to borrow against until the substrate gains the lab's unit-relative price frame.
- validation: kernel gates 14/14; `mape_money` 12/12 both engines; smoke/dom_smoke 0 failures; map_views 84 checks 0 failures; gold-seed 4/4; `node --check` clean. 0 g probe: stage bootstrap → scenario top-up flips working; boot loan pins the bold rate; drift 0.
- pitfalls: judgement across stages mixes regimes (see findings); residual identities must be read on stepped frames after reseeds.
- next: substrate unit-relative price frame for the exact-0 g game bootstrap; issuer/strategy selectors once per-loan terms storage exists; then Phase C game-side features.

## Exact-0 g bootstrap frame + per-loan terms + live issuer/strategy HUD (M.10 Phase B complete), 2026-12-06
- compliance fix: split `map-money-particle.js` (774L → `map-money-banks.js` 515L + `map-money-particle.js` 581L, `map-money-gold.js` 592L), renamed colliding `mapeKernelStep` → `mapeParticleStep`, replaced `bank.queue` `push`/`shift` and load-time `GOLD_NEIGHBORS` with preallocated SoA (`qKind`/`qRef`/`qAmt`) and `transport.gen`-synced land/inner/coast/actor cell lists, and stopped `mapePlaceSettlement` from minting legacy cash (`t=0` residual `-2.9e+4` → `-2.3e-13`).
- changed: `map-money.js`, `render-economy.js`, `map-money-gold.js` — `mapeMoneyUnitScale`/`mapeMoneyPriceRef` `[g]` frame, cooled `mapeKernelCreditDiscovery` town bids + note-backed firm `hire`/coal settlement for exact-`0 g` F3 bootstrap (`0 g` credit-off stays strictly zero), comfort-gated `mapeGoldCollectTax`, unrolled stack-local `mapeGoldTransport` + zero-sum `dust` snap and single-slice `goldDiffuseSlice`.
- changed: `map-money-banks.js`, `map-money-particle.js`, `hud-economy.js`, `index.html` — pinned per-loan `rateOrig`/`coverOrig`/`termOrig`/`graceOrig`, live `1<->2` issuer chartering + `bankB` run-off, M.3 `creditStop` run-off, earned-bonus capital guard, and `localStorage` prefs (`territory-fieldbook.money`) wired to `#ui-money-credit`/`#ui-money-issuers`/`#ui-money-bank-a`/`#ui-money-bank-b`.
- changed: `experiments/mape_particle_money.test.js` (`vm.runInThisContext`, 16/16 gates), `experiments/dom_smoke.js`, `code-index.md`, `plan-gold-and-paper-money.md`, `findings-pitfalls-skills.md`.
- validation: `node --check` clean; `mape_particle_money.test.js` 16/16 (`0 g`, `0.05/1/10 g`, live `1<->2`, SoA queue, `creditStop`); `mape_gold_seed.test.js` 4/4; `mape_money` 0 fail; `mape_spread` 0 fail (`live_ms=1.62–1.79 < 2.0`); `smoke`/`dom_smoke` 0 fail.
- next: M.10 Phase B is complete — start Phase C game-side features on the ported particle money engine (e.g. staffed transport depots `T2` or firm wood/construction loop in `map-industry.js`/`map-sites.js`).


## M.10 Phase C · ordinary-map gold deposit seed, 2026-12-07
- changed: `sites.js`, `render.js`, `hud.js` — two finite gold deposits are seeded on ordinary survey maps and rendered/identified separately from barterable resources.
- changed: `draft/economy-money-bank.md`, `plan-gold-and-paper-money.md` — ordinary-map gold deposits confirmed; gold remains a finite geological source, not placement funding.
- validation: `mape_gold_sites.test.js` 2/2; `mape_particle_money.test.js` 17/17; `mape_scenes.js`, `smoke.js`, `dom_smoke.js`, `map_views.js` pass; touched JS syntax and `git diff --check` clean.
- decision: gold-site placement restores the shared seed, preserving existing deposit, rival and scenario layouts.
- scope: deposits are geological sites only in this slice; no gold is minted by seeding or player work. Port staffed, wood-gated extraction and its money settlement before treating the source rule as complete.
- next: link gold deposits to owner-backed mines; add wood admission/billing and conservation tests in both item transfer modes.

## 2026-12-07 — M.10 Phase C: extraction slice
- feature: `map-industry.js`, `map-economy.js`, `sites.js` register finite gold mines; staff + timber gate extraction; consume timber in mass ledger, not gold grams.
- feature: `map-money-gold.js` credits owner cash directly (including final depleted shift), tracks minted/mined gold and gold-specific labor bid.
- feature: `map-diffusion.js`, `map-intake.js` expose timber demand/admission; `tuning.js`, HUD/render files expose gold mines and tuning.
- tests: `experiments/mape_gold_mine.test.js` covers lock/no seed mint, staffed dig, owner issuance, timber outage/resupply, demand/intake, exhaustion, no-worker halt.
- validation: extraction 6/6, deposit 2/2, particle money 17/17; smoke 0 failures; DOM smoke 0 failures after knob-count update; map views 84/84; touched-JS syntax and diff whitespace pass.
- decision: use B2 0.4 g/s and 0.102 logs/g, shared game mine staffing; no gold cargo/resource slot; bootstrap 0.6 timber on unlock.
- scope: Phase C remains open. Log transport currently admits without monetary settlement; demand/intake is NOT a paid wood purchase. No worker-wealth plot port.
- next: port validated wood pricing/payment stream and mine budget costs, then run the M.10 end-to-end/transfer matrix and visual review gates.

## 2026-12-08 — M.1 · paid mine timber stream (game)
- feature: `map-money-gold.js` — log valuation per shaft (`mapeGoldMineWoodValue`), buffer-gated bid, market ask floored by valuation, fourth bill stream `GOLD_PAY_WOOD`, timber in the waterfall (`GOLD_PAY_ORDER`: wages → timber → input bills, committed in order instead of pro rata), `mapeGoldReceiveWood` handing the seller's coin to the nearest sawmill.
- feature: `map-money-sales.js`, `map-parcels.js` — a mine bids on admitted logs and pays the sawmill at its own cell; paid log backlog gates the dig.
- feature: `map-industry.js` — `mapeNearestSawmill` (timber payee); particle items burn the mine's paid timber, not cell stock.
- feature: `map-money-particle.js`, `map-money-banks.js` — notes and escrow widened to 4 streams (`noteTransit` `k*GOLD_STREAMS+s`, mine timber coin joins the owner receipt, firm note bills cover a mine's timber alongside wages); mine cash budget carries `MAPE_GOLD_WOOD_RATE·priceWood`.
- feature: `map-money.js` price slot 6 = timber ask; `hud-economy.js` shows log price and the shaft's timber bill/buffer.
- move: timber rules split out of `map-money-gold.js` (734L) into `map-money-timber.js` (76L, owner of valuation/bid/ask/burn/receipt); script order gold → timber → banks.
- validation: `node --check` clean; `mape_gold_mine` 10/10 (new: billed-never-free, sawmill receipt leaves the mine purse, waterfall order, buffer gate); `mape_particle_money`+`mape_wallets`+`mape_parcels`+`mape_transfers` 50/50; `mape_gas`/`mape_gold_sites`/`mape_matrix`/`mape_workers` 27/27; `map_views`/`dom_smoke` pass. Invariant probe (2 mines staffed, 1200 ticks): `mapeKernelTotal == initial + minted` exactly, `mapeMoneyResidual` ≈ 1e-13.
- decision: ask is `max(priceWood, valuation)`, not the cooled *bid*. Bid is gated by buffer and cash (B2 `need`), so using it as a price made stocked mines pay near zero and no-price maps pay nothing.
- decision: dense `MAPE_GOLD_WOOD_RATE` (0.041 logs/s) against a 12 s buffer makes the buffer gate the bid almost always; the in-game price is therefore formed at the sawmill ask, and the mine bid is a backstop.
- pitfall: a gold-mine owner's cash is fully committed to wages by `mapeKernelPayHoard`/`SweepSites` order — until O2/M.1b waterfall reserves exist, a mine's timber bill stays outstanding (by design: unfinished wood aborts the next dig, never mints).
- next: M.2 `haulPaid`/`producerReceipt` split so a sawmill's log sale survives reload, then the M.10 end-to-end matrix.
