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
- Added: `prototype/shared/credit-parity.test.js` (6 tests): each lab in its own `vm` context, identical
  `[credit, consent]` matrix and scenario steps; per-lab invariant signatures must agree (magnitudes differ).
- Compared: pref→engine mapping + `capture()` round-trip; credit-off baseline; note loan adds notes, never gold
  (`lent` untouched, `issued − retired = liability`); selective consent (Rich rejects, Cheap accepts; all accept
  under `CONSENT_ALL`); redemption drain → suspension → resume; 15 s credit-on reference run.
- Validation: shared **14/14**; labs unchanged (cell 108/108, particle 104/104).
- Decision: this closes C.4 for the credit/consent contract. Interbank redemption of bank-held foreign notes stays open.
- Pitfall: cell engine is ~7× slower per tick under node — shared run bounded to 15 s (findings: cross-lab tests).
- Next: interbank redemption decision; then the M.10 kernel port if the prototype-to-game boundary is taken up.

## 2026-12-05 — rename to `cell-diffusion-B2`, previous-task compliance
- Changed: `prototype/price-model-b2/` → `prototype/cell-diffusion-B2/` (move); prefs key
  `fluxfield.cell-diffusion-B2.settings`; living docs, shared tests and lab labels follow; `archive/` keeps history.
- Changed: `prototype/shared/lab-vm.js` (new) owns the vm lab loader that three shared tests had duplicated (fix);
  `credit-parity.test.js` header/comment budget, unused `sig()` removed (fix); plan status/test-count line removed
  from `plan-cell-b2-parity.md`; previous entry trimmed to 15 lines (fix).
- Validation: `node --check` on touched JS; cell 108/108 after rename; shared suite rerun after loader dedup.
- Decision: no migration of the old prefs key (AGENTS: no legacy support); old saved prefs reset to defaults once.

## 2026-12-05 — C.5 two note issuers on cells
- Changed: `prototype/cell-diffusion-B2/` `currencies.js`, `gold.js`, `banks.js`, `owners.js`, `simulation.js`,
  `workforce.js`, `towns.js`, `actors.js` (feature): per-issuer note columns on every holder, value-advected streams
  (coin + notes), `CellBank(model, slot)`, Bank B, odd owners → Bank B, west/east selective consent.
- Changed: `settings.js`, `app.js`, `index.html`, `diagnostics.js` (feature): Issuers preset (resets map), even charter
  split, per-issuer redeem/credit gate, Issuers panel row; `shared/bench-prefs.js` accepts `issuers` for the cell.
- Fixed: wage-dust orphaning re-zeroed the column it had just refilled (`simulation.js` worker-flow drain), leaking
  ~1e-8 gold per 20 s once streams carried coin; `gold.reset` now resets Bank B too (stale reserve after 2 → 1).
- Added: `issuers.test.js` (6); `shared/credit-parity.test.js` two-issuer signature (both labs agree).
- Decision: owner-funded charter, `T1` and `D0` not ported — cell owners hold no scenario gold, cell transport has
  no carrier fee, cell output already is stock. Bench import keeps rejecting them explicitly.
- Validation: `node --check` clean; cell **114/114**, particle **104/104**, shared **15/15**; no threshold weakened.
- Finding: in the 15 s reference run the cell has both banks lending; the particle lab only one so far (timing).
- Open: bank-held foreign notes, 0 % launch window and net clearing (plan-gold-and-paper-money) are not coded.
