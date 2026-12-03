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
