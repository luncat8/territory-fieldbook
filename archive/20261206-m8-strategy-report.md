# M.8 lender-character comparison — repaid-loan and circulation outcomes, 2026-12-06

Plan: `plan-gold-and-paper-money.md` M.8 (lender-character axis) / M.9 decision 7.
Runner: `node experiments/m8_matrix.js` (3 seeds × 7,200 ticks = 120 s each; full raw output in
`20261206-m8-strategy-matrix.txt`). Nine strategy scenes on the frozen particle-lab kernel: three
single-issuer scenes (one character at a time, credit notes on, `CONSENT_ALL`, 1 g/worker open), three
distinct two-issuer pairs, and the three characters in the 0 g closed F3 bootstrap. Everything else
(O2, D1, T0, terms, grace, real economy) is frozen so rate + cover are the only moving parts.

## Results (mean of seeds 0, 1, 2)

### Single issuer, 1 g open — one character at a time

| Character | Loans | Cleared | Defaults | WrOff | Notes Iss/Ret | Circulating | Gini | Goods | Pop Δ |
|---|---:|---:|---:|---:|---|---:|---:|---:|---:|
| bold | 4.0 | 1.7 | 1.3 | 0.7 | 2.5/0.7 | 1.77 | 0.49 | 11.3 | +1.3 |
| steady | 4.3 | 1.7 | 1.0 | 0.5 | 2.1/0.6 | 1.54 | 0.50 | 10.5 | +0.7 |
| cautious | 4.0 | 1.7 | 1.0 | 0.5 | 1.6/0.3 | 1.24 | 0.49 | 11.7 | +1.3 |

### Distinct pairs, 1 g open, 2 issuers (per-bank books)

| Pair | Bank | Loans | Cleared | Defaults | Circulating |
|---|---|---:|---:|---:|---:|
| bold+steady | bold | 2.0 | 0.7 | 0.7 | 0.35 |
| | steady | 2.3 | 1.0 | 0.3 | 1.15 |
| bold+cautious | bold | 2.0 | 0.7 | 0.7 | 0.42 |
| | cautious | 2.0 | 1.0 | 0.3 | 0.80 |
| steady+cautious | steady | 2.0 | 0.7 | 0.7 | 0.41 |
| | cautious | 2.0 | 1.0 | 0.3 | 0.80 |

### 0 g closed F3 bootstrap — where the character is the whole money supply

| Character | Coal | Goods | Food | Pop Δ | Found/Cls | Defaults | Gini |
|---|---:|---:|---:|---:|---|---:|---:|
| bold | 61.8 | 15.8 | 123.1 | +4.0 | 7.0/0.7 | 6.0 | 0.63 |
| steady | 63.1 | 11.6 | 105.3 | +1.7 | 6.7/0.0 | 4.3 | 0.70 |
| cautious | 37.4 | 2.3 | 61.7 | +0.0 | 7.0/3.7 | 2.7 | 0.79 |

Invariants held everywhere: max gold/note drift 9.2e-17 .. 6.9e-12, suspension 0% in every strategy
scene (the selective-consent 86% suspension control is a different axis).

## Reading

1. **Repaid-loan outcomes: `cautious` best, `bold` worst — but only relatively.** Cleared counts are
   nearly equal (all three clear ~1.7 of ~4 single-issuer loans; the horizon is 1.3 loan terms), so the
   separating metric is failure exposure: bold defaults ~30% more often in gold-rich single-issuer
   scenes (1.3 vs 1.0). Correction (2026-12-06): the pair tables cannot separate characters at all —
   per-bank outcomes follow the bank *slot*, not the character. Every first-listed bank shows 2.0
   loans / 0.7 defaults and every second bank 0.3, including `steady` (0.7) in the `steady+cautious`
   pair. Only the single-issuer scenes are a per-character read.
2. **Circulation outcomes: `bold` > `steady` > `cautious`, monotonic in cover.** Bold keeps ~40% more
   paper circulating than cautious (1.77 vs 1.24 g) in single-issuer scenes. Low rate + long cover makes
   notes that actually move; tight cover makes notes that come home.
3. **The real economy barely notices in a gold-rich world.** Goods/labor/pop are within noise across
   the three characters (10.5..11.7 goods) — when gold circulates anyway, the lender character only
   redistributes failure exposure and paper volume.
4. **When money is scarce, the character is decisive.** In the 0 g bootstrap, bold bootstraps the full
   economy (15.8 goods, +4 births, 0.7 closures), steady muddles through (11.6), and cautious starves it:
   5–7× less goods, zero births, 3.7 firm closures and the worst inequality (Gini 0.79). Tight credit in
   a moneyless world is not "safe", it is absent credit.

## Decision (confirmed 2026-12-06, with the stage correction)

The axis conclusion is amended: **bootstrap and similar scarce-money conditions are a separate stage
with separate bank behavior, and banks are not judged on that stage the same as in the working economy.**

- **Working economy (the judging stage):** `cautious` dominates repaid-loan quality with no real-economy
  cost; `steady` is the neutral baseline; `bold` buys circulation breadth and pays for it in defaults.
  Characters are chosen and judged here only.
- **Bootstrap / scarce-money stage (behavior, not judgment):** the 0 g table above does not rank
  characters — it shows the *stage* needs expansion lending. Tight cover in a moneyless world is absent
  credit. Under the confirmed stage rule every bank lends at expansion terms (`bold` rate and cover)
  while outstanding notes dominate circulating gold, and pre-revenue owners borrow against their cost
  horizon; defaults there are the stage's cost, counted separately (`bootLoans`/`bootCleared`/
  `bootDefaults`), never held against the assigned character.
- **Two-issuer default:** `bold` + `cautious` stands, justified by the working-economy contrast
  (circulation breadth vs repayment quality) — no longer by "bold bootstraps".
- **Confirmed game defaults (`map-money-particle.js`):** single issuer `steady` (current), issuers = 2 →
  `bold` + `cautious` (applied by `mapeKernelSetIssuers`); loan-minimum gates ride the live money frame
  per worker. The full zero-gold game-world bootstrap additionally needs the substrate's unit-relative
  price frame (the lab's `unitScale()` fallback) — a separate port slice, not part of this decision.

## Port constants calibrated by this run

The game substrate differs from the lab in money scale and delivery lag, so the kernel's global terms
were calibrated there (lab values in parentheses): debt limit 120 (6, i.e. 6 × the game's ~20 g firm
float), `LOAN_MIN` 1.6 (0.08), term 240 s (90 s), grace 90 s (30 s). Loan sizing rides smoothed revenue
(`KERNEL_RECEIPT_TAU = 120 s`) — plan M.4's "projectLimit derives from a conservative repayment budget" —
because lending into the pre-revenue delivery lag defaulted every boot loan in the game world
(log: first 26 F1 loans all written off before first sale). Facility floats ride revenue, not cost:
a site whose wage bill outruns receipts pays what it earns (settle share) and accrues claims, exactly
like the gold baseline it replaced.
