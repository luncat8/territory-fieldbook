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
