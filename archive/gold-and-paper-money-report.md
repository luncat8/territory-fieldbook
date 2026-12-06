**1. M.8 lender-character comparison** (raw run in `archive/20261206-m8-strategy-matrix.txt`, reading in the report now open):

| Character | Repaid-loan outcome | Circulation | 0 g bootstrap |
|---|---|---|---|
| **bold** (rate .0015, cover 36) | worst: 1.3 def/single-issuer, 0.7 def in pairs | most: 1.77 g | only one that bootstraps: 15.8 goods, +4 births |
| **steady** (rate .002, cover 24) | middle: 1.0 def | 1.54 g | muddles through: 11.6 goods |
| **cautious** (rate .003, cover 12) | best: 0.3 def in pairs, safest book | least: 1.24 g | starves it: 2.3 goods, 3.7 closures, Gini 0.79 |

Reading: cautious dominates repayment quality with no real-economy cost at 1 g (goods/pop within noise), bold buys paper circulation and pays in defaults — and when money is scarce the character is decisive. Proposed defaults: single issuer `steady`, two issuers → `bold`+`cautious` (recorded for your M.9 confirmation). All 28 configs held drift ≤ 6.9e-12, and pre-existing axis rows reproduce the frozen 2026-12-01 results exactly.

**2. M.10 Phase B port** — `map-money-particle.js` is now the default engine, with `mape.moneyEngine` dispatching particle/gold/legacy and the lab kernel's full behavior: owner portfolios (O2), strategy banks, F1 gold + F3 note lending, revenue-riding facility floats, note settlement, redemption queues, per-issuer drift ledgers. The one real bug found during gating was in `map-money-gold.js` itself: sold revenue never left the gold books — now routed through `mapeGoldPlayer` into town purses then worker wallets.

Final gate status: **9/9 kernel tests**, **12/12 engine-agnostic money gates** (particle *and* gold), **4/4 gold-seed**, smoke/dom_smoke/map_views **0 failures**, `node --check` clean. The stale artifacts are gone or repaired: `_probe_kernel.js` deleted, `mape_money.js` rewritten to the contract, gold-seed test pinned to the gold engine, smoke fixed to step before sampling display fields.