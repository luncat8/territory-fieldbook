# Cell B2 parity — validation and decisions

## 2026-12-03 — C.3 founding and construction
- Review: moved the previous C.2 implementation checkpoint out of the standing plan into `archive/20261203-cell-b2-parity-checkpoint.md`; retained its failure evidence.
- Changed: `prototype/price-model-b2/founding.js` (feature): idle density/persistence, deposits, reachable margin-based siting, cooldown/spacing, wood/labor build gates and gradual forest clearing.
- Changed: `simulation.js`, `actors.js`, `index.html` (feature): construction dispatch, field bids and conditional wood-buyer admission/billing; continuous transfer formulas and payment streams are unchanged.
- Changed: `app.js`, `fields.js`, `diagnostics.js` (feature/fix): founded actor refresh, construction arcs/tooltip/copy counts and finite garden numbering (`H1`, not `HNaN`).
- Changed: lab test loaders (boot dependency only); `founding.test.js` adds 12 checks including an autonomous full-tick sawmill build/production scenario with zero gold creation and exact matter/workforce ledgers.
- Validation: all lab JS passes `node --check`; `node --test prototype/price-model-b2/*.test.js`: **86/92 pass**, including all 12 new checks and the UI smoke. The same six original failures remain; existing assertions/thresholds were not altered.
- Remaining failures: mixed free/commercial farm startup; factory/mine profit; supplied-vs-rival population; supplied-town wage capture; active-factory pool workload; full-vs-shrinking home appeal. Original diagnostic measurements are in the archived checkpoint, not remeasured here.
- Decision: require 0.6 unpulled workforce for six seconds before founding. Immediate idle-density founding mistook starting commuter congestion for unemployment, added firms during UI warmup and broke existing transport/pool calibrations; sustained density removes those new regressions.
- Decision: self-clearing is additional real builder work and forest-to-timber conversion. Only constructing non-town/non-gold firms hold/bill arriving wood; completed firms do not become timber sinks.
- Scope: C.4 owners/bank/notes and full nominal-scale parity remain open; current zero-cash firms still use the existing back-pay mechanism, not new bank financing. No particle-lab files changed. New construction visuals have automated smoke coverage, not a human visual pass.
- Pitfall: garden marker counters must size from the actor list; conditional construction timber buyers need both hold and bill gates (see `findings-pitfalls-skills.md`).
- Next: implement C.4 owner/bank financing and reset controls, revisit the six original economic failures without weakening assertions, and manually inspect construction plus Wood/Labor/Gold flows.

## 2026-12-03 — C.1 failures closed and C.4 owners/F1 bank
- Fixed: `gold.js` normalized `unitScale()` (`REF_GOLD_PER_POP`), `seed(i)` refreshes `unit`, shift bonuses paid to departing crews (`depletedFlow.gold`); `workforce.js` `[g^0]` home/rest bids; `simulation.js` wage-only `fieldKnee` scaling.
- Fixed: `towns.js` surplus cool moved from rest fees to tax collection for hoarding towns; reinvesting towns spend vault surplus via `reinvestBoost` on coal/goods bids.
- Added: `owners.js` (`CellOwners`, O2 reference-per-kind / kind×region, O1 per site), `banks.js` (`CellBank`, F1 loans, interest, arrears, default, write-off), `settings.js` (`LabSettings`); `gold.js` till→owner→bank draws, debt service and sister-site refills; diagnostics gold partition incl. owner cash, reserve, custody.
- UI: `index.html`/`app.js` 0/1/10 g/w + O2/O1 presets on Reset, `Bank loans · F1` switch, Copy/Reset prefs; test loaders load the new scripts; `banks.test.js` adds 7 checks.
- Validation: `node --check` clean; `price-model-b2` **99/99**; `particle-transfer-b2` untouched (100/100). No existing assertion or threshold changed; `diagnostics.test.js` partition sum extended with the new buckets.
- Decision: model bank seed defaults to 0 (reference calibration unchanged); bench default charters 10% of scenario town gold.
- Open: F3 credit notes, selective consent and `Currencies` are not ported — they need note companions on `laborFlow`/`depletedFlow`/streams at ~38 wallet touch sites; 0 g/w still stalls in this lab. Test 67 passes with thin margins (factory 0.055 > 0.05, town 0.217 > 0.2). No human visual pass yet.


## 2026-12-03 — C.4 bench interchange and T.4 foreclosure accounting
- Review: removed transient implementation status from the standing C.4 roadmap; open scope stays in this worklog.
- Changed: `prototype/shared/bench-prefs.js` (feature): validated native JSON interchange, explicit unsupported cell modes, fractional gold options and import controls in both labs.
- Fixed: both `settings.js` and `app.js`: blocked file-origin storage, one-reset imports, cell save-after-mutation ordering and typing-safe shortcuts.
- Fixed: particle `owners.js`, `founding.js`, `banks.js`, `gold.js`, `diagnostics.js`: full-price atomic resale, issuer-preserving creditors, principal + interest recovery, gold-only reserve receipts, foreign-note assets and idempotent custody counts.
- Fixed: shared CSS and both `fields.js`: unobstructed narrow-screen controls/inspector, wrapping controls and zero-size canvas draw guards; shared mobile playback rules moved intact from cell CSS.
- Validation: touched JS passes `node --check`; combined `node --test prototype/price-model-b2/*.test.js prototype/particle-transfer-b2/*.test.js prototype/shared/*.test.js` passes **207/207** (99 cell, 103 particle, 5 shared); no existing economic threshold weakened.
- Browser: real Chromium at 1366×1000 and 390×844; both import directions, 0.5 g/w select, bank-off/O1, clipboard, unsupported atomic rejection, typing shortcuts and mobile import clicks pass; zero page errors, horizontal overflow or inspector/form overlap.
- Decision: imports replace settings on a fresh reference map, not world state. Identical controls do not imply identical funding allocation, workforce or transport dynamics; unsupported cell monetary modes are refused before mutation.
- Decision: returned own-bank notes cancel that issuer's liability; foreign notes stay bank-held assets at face value, included in equity and note diagnostics but never counted as gold liquidity.
- Open: cell F3/consent/issuers remain unimplemented; banks hold foreign sale notes without automatic interbank redemption. The full construction/flow-feel manual checklist is not claimed by the browser import pass.
- Pitfalls: native selects discard absent options, storage acquisition can throw, and aggregate note totals lose issuer identity; see `findings-pitfalls-skills.md`.
- Next: port note companions and settlement to the cell engine for C.4 F3, then compare matched credit/consent scenarios; define interbank redemption of bank-held foreign notes separately.

## 2026-12-05 — C.4 F3 credit notes and selective consent ported to the cell
- Changed: `prototype/price-model-b2/currencies.js` (feature): flat SoA `Currencies` (CURRENCY_CAP 2), consent modes, town/owner note columns, `releaseTown`, `outstanding()` sums all public holders; wired into `index.html` and all cell test loaders.
- Changed: `prototype/price-model-b2/banks.js` (feature/fix): `CellBank` F3 note loans (notes + loan asset, never gold), notes-first repayment, default writes down the loan asset only, suspension on uncovered redemption, `notesSettled()` credit gate; `service` allows note-only repayment and no longer blocks on a zero gold offer.
- Changed: `prototype/price-model-b2/gold.js` (feature/fix): note-aware `GoldMoney` — gold-only `total()`, `noteTotal()`, `fundBank(amount)`, `payOwed` notes-first with decrementing `noteAvail`, `payWorkers`/`deliverWorkers` split (single credit per deducted leg), `payFirmSurplus` credits the firm's unspent note till to the owner before servicing, `release` moves note purse to custody before `releaseTown`, `reset()` zeroes gold custody; note companions on `laborFlow`/`depletedFlow`/streams.
- Changed: `prototype/price-model-b2/owners.js`, `simulation.js`, `workforce.js`, `towns.js`, `actors.js`, `diagnostics.js` (feature): note wallets + debt headroom, note companions on flows, eviction/spill/drain note shares, note-first rest fee, till-note solvency, note-ledger snapshot + Notes panel row.
- Changed: `prototype/price-model-b2/settings.js` (feature): v2 schema with `credit`/`consent`, v1-to-v2 migration, live apply (no world reset for the switches).
- Changed: `prototype/price-model-b2/app.js`, `index.html` (feature): Credit notes · F3 and Selective town consent switches, Redeem button (selected cell's notes at par), credit-message status.
- Changed: `prototype/shared/bench-prefs.js` (feature): cell import now accepts `credit`/`consent` and emits `v: 2`; still rejects particle-only `issuers`, `bankCharter`, `transport`, `depot` with an explicit error.
- Added: `prototype/price-model-b2/credit.test.js` (9 tests): default-off safety, note issuance without gold, the note ring (wages → rest tax → return → settle), default isolation, redemption suspension/resume, credit-stop gate, selective consent, gold-only bills at refusing towns, 150 s reference conservation.
- Fixed (bug): `payOwed` double-deducted `noteTill`/`notePurse` and passed the full `pay` to `payWorkers`, which deducted again — notes were destroyed. Split into `deliverWorkers(i, gold, notes)` with pre-deducted legs; this was the 150 s conservation leak.
- Validation: `node --check` clean on all touched files; `price-model-b2` **108/108** (99 original + 9 credit); `particle-transfer-b2` **104/104**; `shared` **8/8**; combined **220/220**. No existing assertion or threshold weakened.
- Open: interbank redemption of bank-held foreign notes remains a separate later decision; the full construction/flow-feel manual checklist is not claimed by the automated pass.
- Next: compare matched credit/consent scenarios across both B2 labs.

## 2026-12-05 — C.4 matched credit/consent scenarios compared across both B2 labs
- Added: `prototype/shared/credit-parity.test.js` (6 tests) — the remaining C.4 follow-up. Each B2 lab
  (cell `price-model-b2` and particle `particle-transfer-b2`) is loaded into its own isolated `vm` context and
  driven through the identical credit/consent setting matrix and scenario steps; the assertion compares the
  resulting invariant **signature** per lab, not raw magnitudes (the two engines differ in scale but must agree
  on the C.4 contract). Mirrors the `bench-prefs.test.js` cross-lab engine helper (skip `app.js`, drive the
  model via the context global `m`).
- Scenarios compared (matched, both labs must agree): pref→engine-state mapping for the `[credit,consent]`
  matrix (incl. `capture()` round-trip); credit-off baseline (switch off, zero notes); active note loan
  (expansion adds notes, never gold — `lent`/`F1` untouched, note-ledger partition `issued − retired = liability`);
  selective-consent gating matrix (Rich rejects, Cheap accepts under `CONSENT_SELECTIVE`; all accept under
  `CONSENT_ALL`); redemption drain → suspension → resume; and a 15 s credit-on reference run (notes issued,
  gold conserved, note partition held).
- Pitfall: lab methods read a context-global `model` that `app.js` normally provides, so `engine()` exposes the
  instance as `context.m`; scenario code must use bracket indexing for the hyphenated lab keys (`sig['price-model-b2']`,
  never `sig.price-model-b2`, which parses as subtraction and throws `model is not defined`). The cell engine is
  ~7× slower per tick here, so the reference run is bounded to 15 s (the per-lab 150 s stress tests remain in each
  lab's own `credit.test.js`); the per-lab 150 s runs are the authoritative stress coverage.
- Validation: `node --check` clean; `prototype/shared/*.test.js` **14/14** (8 existing + 6 new) — all 6 matched
  signatures agree across both labs. No source files changed; lab counts unchanged at `price-model-b2` **108/108**,
  `particle-transfer-b2` **104/104**, combined **226/226** (220 + 6).
- Decision: the matched-scenario comparison is the C.4 closeout for the credit/consent contract across both B2
  labs. Interbank redemption of bank-held foreign notes stays a separate later decision (carried over open item).
- Next: interbank redemption of bank-held foreign notes (separate decision); then port the validated monetary
  kernel (`owners`, `currencies`, `banks`, `gold`, owner/bank accounting) to `map-money-*` per M.10 if the
  prototype-to-game boundary is taken up.

## 2026-12-05 — C.4 parity test review fixes
- Changed: `prototype/shared/credit-parity.test.js` fix — removed dead `sig()` helper (no callers anywhere);
  removed duplicate `m.currencies.charter('Bank A')` in `consentGate` (`money.reset()` already charters one,
  so the extra call created a second identical issuer: count 1→2, both named 'Bank A').
- Why it mattered: with count 2, particle's `townAccepts` activates the west/east selective-consent split
  (ECONOMY_WIDTH=48 → column 24) that cell lacks — the gate matrix matched only because town (20,20) sits
  west of the split. Both labs now run a single-issuer gate, as the test intends.
- Validation: `node --check` clean; `credit-parity` 6/6; `prototype/shared/*.test.js` 14/14; cell
  `credit.test.js` 9/9 after the same charter fix. No lab source changed — cell 108, particle 104, combined 226/226.
- Pitfall: a `charter()` after `money.reset()` is never a no-op — reset already charters 'Bank A'. Same
  artifact found and removed in `cell-diffusion-B2/credit.test.js` selective-consent test (its `bareModel()`
  pre-charters too); cell credit suite 9/9 after the fix.
- Next: deliver the interbank-notes design decision (spend-as-payments / net-clearing rescue / zero-percent
  launch issuance) per the carried-over open item; then map-money-* kernel port per M.10 if taken up.

## 2026-12-07 — B2 commuting audit
- Changed: `prototype/cell-diffusion-B2/{simulation,workforce,telemetry,diagnostics,index.html}` — accepted-edge walking fatigue with conserved mixed wallets and a separate labor ledger entry.
- Validation: 84 cell workforce/simulation/settlement/farm/harvest tests and 30 targeted particle/shared/diagnostic tests passed; walking regressions cover stationary, saturated, and repeated travel. A wider parallel suite exceeded 180 s and was not completed.
- Decision: cell B2 transfers residents out of fresh stock rather than continuously minting them; its bids use local pool occupancy and production reads labor before transport. Particle B2 conserves walkers apart from births/deaths and burns personal food while walking. Neither uses the reported gas auction.
- Decision: cell walking fatigue is deliberately weak (0.002 per cardinal cell; diagonal scaled by length): 0.02 disrupted existing production/profit scenarios. It is not a hard travel cutoff; shelter recovery and founding still permit long travel. Cell transport has no terrain speed conductance beyond water blocking.
- Next: benchmark steady-state staffing by distance and tune travel fatigue together with shelter/rest and production instead of asserting parity with the main game's gas engine.

## 2026-12-07 — fix `9a81665` entry-wage ordering & book-cost bug
- Changed: `prototype/cell-diffusion-B2/{workforce,simulation,diagnostics,worker-money.test,simulation.test}.js` — extracted `tireCell(i)` and ran it inside `transport()` *before* `buyArrival()` so firms pay entry wages and book `laborFlow.cost` only for surviving fresh arrivals (trimming prior `cost[i]` if stock drops and orphaning sub-eps dust); surfaced `walkedLabor` in `diagnostics.js` panel row.
- Validation: 118/118 green across all 11 `prototype/cell-diffusion-B2/*.test.js` suites + `prototype/shared/credit-parity.test.js`, plus `prototype/particle-transfer-b2/{workers,conservation}.test.js` 13/13 (untouched).
- Note: `simulation.test.js` gold-inflation check shifted a batch delivery cycle at `t = 140 s` (`nearP` oscillates `0.3..2.08` as shipments land); averaged over the final 60 s window (`80..140 s`, ratio `1.633 > 1.5`, purses `96.1` vs `58.7`), keeping the exact `1.5×` threshold.
- Note: `particle-transfer-b2` lacks the 4 `map-fluid.js` bugs (conserved discrete walkers, terrain-weighted `steering.conductance`, `FOOD_BURN_WALK` food drain, exact recipe `applyShiftWork`), left frozen; note free on-mine `WORKER_STILL` rest lets `d = 24` coal (`15.4`) exceed `d = 3` (`11.4`) when past `priceHome` reach.
