# Weak-economy fix comparison: `af4fc06` (main) vs `509d630` (bb) · next plan

# task

Both branches forked the same design commit `8e9f3c5` and each fixed the **weak economy** — the stall
after starting gold dropped from ~14 g/worker to 1 g/worker — a few commits apart. Compare the two
approaches on that specific problem, decide which is better per axis, and plan what to do next.

- main: `4c0c59c` (independent seed / adaptive prices) → `57ec8f1` (arbitrary-scale invariance &
  flow stabilization) → `4862050` (economy report).
- bb: `e2ff28c` (G1/O2 foundation: gold-only ownership and adaptive quotes).

Fresh evidence below: identical head-to-head Node runs, 7200 ticks (120 s), 1 g/worker, both tips,
plus both full suites (`node --test`: main **59/59**, bb **90/90**, green before any change).

# report by agent

## 1. What "weak economy" was

Dropping scenario gold 327 g → 1 g/worker exposed every `[g^1]` nominal constant in the particle lab:
per-cell haulage (`HAUL_COST_RATE = 0.032 g/u/cell`) exceeded spatial price decay `κ · p`, so any good
priced below ~0.52 g/u went underwater in transit (96/97 coal particles stopped mid-road); proportional
`admitKind` shaving split queues into thousands of unsellable crumbs; nominal gates (`SAWMILL_GATE`,
`PRICE_GATE`, `FARM_MIN_PRICE`, `wealthRatio ≥ 0.45`, `BASE_REST_FEE = 1.05`, `WORKER_SPLIT_GOLD = 16`)
and fixed epsilons (`bid + 1e-6 ≥ ask`, `gLen > 1e-9`) blocked micro-scale trade; unrebated town purses
sterilized 41.2% of all gold while the entry wage was 0.099 g.

## 2. main's approach (`57ec8f1`): scale-invariance engineering

Derive **everything** from live prices/wallets/`money.unitScale()`, then prove it:

- `unitScale()` / `eps()` (`1e-9 · scale`) replace absolute gold epsilons; peak-relative
  `fieldKnee`/`fieldDock` replace `GRADIENT_KNEE`/`DOCK_SLOPE`.
- Haulage = `max(HAUL_LABOR · priceLabor, HAUL_VALUE_FLOOR · priceKind)` — a labor floor survives even
  when the good's own price collapses.
- `itemGate(k,i)` labor-relative dispatch gates; sequential **whole-particle FIFO** `admitKind`
  (boundary particle splits only, never proportional crumb shaving).
- Town fees derive from observed wallets (`REST_WALLET_SHARE = 0.24 · localWealth`); `baseTaxRate =
  max(walletFlow, purseFlow)` so a rich purse raises the town's own bid budgets and drains through
  purchases (share 41.2% → 24.6% measured).
- Coal-less factories hold 1 standby worker; farm crews size from dimensionless `priceFood/wage`;
  split threshold `0.5 · unitScale()` → births happen at 1 g/worker.
- **Proof**: `gold-seeding.test.js` — closed economy matches to **15 significant digits** across
  `goldPerWorker ∈ {1e-6 … 1e6}` on coal/goods/wood/food/labor and `wages/gpw`, `taxes/gpw`; zero-gold
  run mints nothing and survives by foraging.

Weakness kept: settlement **semantics** were not re-audited — admission still bills the *diffused*
`priceLabor[c]` field (a rival's halo becomes your wage bill), cost write-downs are untracked, and the
credit kernel added later (`af4fc06`) carries the defects listed in Phase A.3.

## 3. bb's approach (`e2ff28c`): settlement-semantics engineering

Fix what money **means** at each hop, without a scale proof:

- Stable owner/facility identity (`owners.js`), scenario capital allocated once, no placement minting,
  durable cargo payees (`ownerAt(source)` — a reused cell never inherits receipts).
- **Employer-quote wages**: `tryAdmitFirm` bills `opt.entryWage(c) * fr` — the firm's own executable
  bid — never the diffused field; finding recorded: *"competing wage signals are not executable
  employer quotes; paying the field makes a poor site promise a rival's wage and silently manufactures
  bad debt."*
- **Cash-bounded joint bids**: `bidOut[k] ≤ cash / (inputs · quantity)`; a rival's wage can no longer
  veto the whole joint bid (`otherCost` clamped to `outValue · (1 − 1/inputs.length)`).
- Price-relative haulage (`HAUL_COST_RATE · local price`), exponential cost relaxation with an explicit
  **`writtenDown[k]`** ledger (M.1b), wallet-mean wealth instead of `WALLET_REFERENCE`.
- Towns become **municipal owner accounts** — one registry, no separate purse arrays.
- **Proof**: `owners-economy.test.js` (16 tests) — funding once, identity across erase/rebuild,
  envelope budgets, tiny-gold delivery at 1e-6 g, denomination-invariant gradient direction,
  *"hiring uses the employer quote, never a richer rival wage diffused across its cell."*

Weakness kept: no redenomination lockstep test, so residual absolute gates survive
(`WORKER_SPLIT_GOLD = 16`, `WALLET_PRICE_REFERENCE = 8`, `bid + 1e-6 ≥ ask`, `gLen > 1e-9`,
`gold ≤ 1e-6` wallet checks, `cash < 1e-4` broke-town) — and two structural deadlocks below.

## 4. Head-to-head runtime (7200 ticks, 1 g/worker, identical scenes)

| Metric | main `af4fc06` credit-off | main credit-on | bb `509d630` bank=0 | bb bank=6 |
|---|---:|---:|---:|---:|
| coal made / burned | **35.71 / 29.99** | 34.39 / — | 20.91 / 15.97 | 17.59 / 14.04 |
| goods made / eaten | **21.51 / 19.40** | 21.97 / — | 8.97 / 8.41 | 7.73 / 7.08 |
| food made / eaten | 70.11 / 43.87 | **81.73 / —** | 94.66 / 41.92 | **0.00 / 0.00** |
| wood made / used | 11.16 / **8.27** | 10.63 / — | 18.89 / 4.09 | 14.64 / 3.07 |
| workers / births | 28 / **4** | 28 / **14** | 24 / **0** | 24 / **0** |
| wages / taxes (g) | **80.73 / 29.61** | — / — | 17.03 / 13.89 | 22.06 / 7.90 |
| wallets (g) | **55.93** | — | 15.14 | 26.16 |
| town purse share | 24.6% | 27.0% | 15.3% | 9.4% |
| loans / repaid / defaults | **4 / 2 / 0** | — / 0 / 0 | **0 / 0 / 0** | **0 / 0 / 0** |
| notes issued / retired | — | 2.58 / 0.88 | — | — |
| gold error | −4.2e-12 | −4.1e-12 | conserved | conserved |

Two sharpest findings:

1. **On main, switching credit on improves the weak economy** (births 4 → 14, food 70 → 82, no
   defaults/refusals/suspension over 120 s). On bb, **chartering the bank breaks it**: food 94.66 → 0.
2. **bb's bank is inert in free runs** (0 loans — `requestLoan`/`requestNoteLoan` are UI-button only),
   while its charter *sweeps* owner cash at reset. Pinned mechanism: the chartered scene's farm was
   founded onto a **new owner account with `cash = 0`**; `farms.wageBid = min(cash/crewTarget, …) = 0`;
   `entryWage = 0` → `tryAdmitFirm` refuses (`quote ≤ 0`); no autonomous firm borrowing exists to
   re-capitalize it → the bank's 6 g sits idle and the farm never staffs. The bank=0 run's farm
   attached to a funded scenario owner (1.06 g) and staffed 5 shifts — food only works by luck of
   ownership assignment.

## 5. Verdict per axis (weak-economy scope)

| Axis | main `57ec8f1` | bb `e2ff28c` | Better approach |
|---|---|---|---|
| Monetary scale invariance | Full kernel derivation + 15-digit 12-decade proof | Residual absolute gates; no lockstep test | **main** |
| Wage settlement quote | Bills diffused `priceLabor` (contaminated) | Bills employer's own `entryWage` | **bb** |
| Hiring under cash stress | Claim-based: hire now, book wage debt — never blocks on cash | Cash-cap: quote→0 → never hires; no autonomous credit | **main** (but bill the own quote) |
| Haulage | labor + value dual floor | price-only | **main** (survives goods-price collapse) |
| Buyer admission | sequential whole-particle FIFO | proportional crumb shaving | **main** |
| Town purse recycling | wallet-adaptive fees + `purseFlow` tax; wallets 55.9 g | municipal accounts; but circulation broken (wallets 15.1 g) | **main** mechanism (bb's lower town share is poverty, not recycling) |
| Write-down ledger (M.1b) | missing | `writtenDown[k]` explicit | **bb** |
| Births / splits at 1 g | `0.5 · unitScale()` → births 4–14 | `WORKER_SPLIT_GOLD = 16` absolute → births 0 | **main** |
| Autonomous credit | `settleOwner → bank.request` every tick (4 loans, 2 cleared) | manual UI only (0 loans) | **main** |
| Verification style | scale proof (invariance) | settlement proof (identity/semantics) | **complementary — both required** |

**Neither branch is dominant.** main's weak-economy engineering is the stronger *substrate*
(scale-free, FIFO, autonomous credit, circulation, births); bb's is the missing *semantic half*
(executable quotes, cash-bounded bidding, write-downs, durable payees). The combination is strictly
better than either — and bb's own failure mode (charter sweep + cash-cap + manual lending) is exactly
what main's autonomous lending already solves, while main's diffused-field wage bill is exactly what
bb's `entryWage` fixes.

## 6. Plan to get good findings — what next

Keep **main as the base**. Four phases, each with an exit gate; no phase opens the next until green.

### Phase A — Consolidate weak-economy semantics on main (small, testable diffs)

1. **Employer-quote wages, claim-based admission**: port `optimizer.entryWage(c)` so `tryAdmitFirm`
   bills the firm's own executable quote (never the diffused field); keep main's wage-claim fallback
   (cash shortfall books an SoA claim — do **not** port bb's `quote ≤ 0 → refuse`, which deadlocks
   hiring). Strip bb's cash-cap from the *settlement* price; keep it only as a bidding signal.
   Port bb's `otherCost` joint-bid guard (`actors.js`) as-is.
2. **`writtenDown[k]` ledger** in `goods.js` (main already relaxes book cost; just track it) +
   restore always-on walking workers (remove the early `return` at `fields.js:278` that hides walkers
   on all four commodity views — bb `7569333` fixed this).
3. **Credit-kernel defects carried from cross-testing** (all on main today):
   - suspension must trigger on **unmet redemption** (`qCount > 0`), not `reserve ≤ eps` — today a
     pure-credit bootstrap grants one tiny loan then self-suspends (reproduced: 216 refusals in
     300 ticks at 0 g/worker); add `retryAt` backoff on suspension refusals;
   - `notesSettled()` loops `o < OWNER_CAP` (64) instead of `owners.count`;
   - `unitScale()` divides by `workers.count` and returns 0 in a zero-gold world → `debtHeadroom = 0`
     blocks F3; use `totalAmount()` and a positive note-inclusive fallback;
   - note-aware budgets: `townCool`, `walletWeight`, `observeWallet`, split eligibility and
     `settleOwner` wage payouts must count spendable notes (a town with 0 g + 10 n currently reports
     `townCool = Infinity` → all bids collapse to 0);
   - note interest → `bankHeld[k]`, not `noteRetired`; track gold vs note interest separately;
     keep main's clean gold-settles-note-principal balance sheet (no fake issue+retire).
4. **Custody / T0**: `custody` never drips (bb's strict rule) while `transport` keeps the T0 drip;
   expose `T0/T1` + `goldPerWorker` + `Fund/Borrow/Redeem` in the UI (bb's controls).
5. **Doc-vs-code reconciliation**: `plan-particle-transfer.md:175` and the economy report claim
   *"excess town purse above operating reserve (`max(4, pop) · 1.5 · refRestFee`) rebates to resting
   workers"* — **no such code exists in the lab** (purse outflows are only goods `debit` and
   `releaseTown`). The real mechanism is wallet-adaptive fees + `purseFlow` bids. Either implement the
   rebate or correct both documents; do not leave a phantom mechanism in the plan.
   - Exit: `node --test` green (59 + new), `gold-seeding` invariance still 15 digits, credit-on
     120 s run keeps births ≥ 4 with zero suspension-at-zero-reserve refusals.

### Phase B — Port bb's structural wins (SoA-adapted)

1. `currencies.js` as typed-array SoA (`CURRENCY_CAP = 2`, per-issuer `issued − retired = held`
   identity, per-cell `accept[k]` consent: Cheap/Med towns accept, Rich towns gold-only) and
   `settings.js` (JSON `export`/`import` of every lab knob — required for reproducible M.8 presets).
2. Ownership verbs from bb: `buyFacility`, `invest`, `hasProject` (founders finish sweat-equity
   builds), local-only `founderId` — while keeping main's sawmill auto-founding and
   `FARM_SPACING`/`SAWMILL_SPACING`.
3. Port bb's acceptance suites against main: `owners-economy`, `bootstrap-bank`, `credit-notes`,
   `end-to-end` (adapted to main's API) — they encode the settlement semantics main lacks.
   - Exit: main runs bb's four suites green on top of its own 59.

### Phase C — M.8 experiment matrix (the findings engine)

Single deterministic Node harness, 3–5 declared seeds × 180 s, identical geography/real stocks,
**one policy axis changed per run**, machine-readable output into `findings-pitfalls-skills.md`:

1. **Scale & zero-gold** (G1/G2): `goldPerWorker ∈ {0, 1e-6, 0.5, 1, 2, 1e6}`, mine off (redenomination
   invariance) and mine on (sweat-equity bootstrap) — regression guard for Phase A.
2. **Charter-source axis** (F0/F1/F3, the bb failure made into an experiment): bank capitalized by
   scenario share (main today) vs **transferred from named existing owners** (M.8's literal rule, bb's
   charter) vs no bank; measure whether main's autonomous `bank.request` re-capitalizes swept owners
   (expected: yes) versus bb's starvation mode (food → 0, bank gold idle). This decides the charter
   rule before the port.
3. **Wage-quote axis**: diffused field vs employer quote vs employer quote + claim fallback — measure
   underwater inventory, wage debt, real output. Hypothesis from §5: quote+claim wins on all three.
4. **Admission axis**: FIFO vs proportional — count crumbs, micro-deliveries, delivery latency.
5. **Transport sink** (T0 vs T1): velocity collapse from retained transport cash → recirculation
   requirement before T2 staffing.
6. **Redemption & consent**: Rich (gold-only) vs Cheap/Med (accepting) towns — queue buildup,
   suspension onset, recovery via mined-gold repayments vs default write-downs.
7. **Ownership contagion** (O2 vs O1): one profitable + one marginal site, equal capital —
   cross-subsidy survival vs portfolio default contagion.

### Phase D — Freeze and port (M.10)

Decision table → `findings-pitfalls-skills.md` + worklog entry; freeze
`prototype/particle-transfer-b2/`; port the validated SoA kernel (owners, currencies, banks, gold,
depots) to `map-money-particle.js`, flip the default engine, archive the lab. Per M.10 the lab does
not reopen afterwards — transport staffing, science and UI richness build in the game.

# validation

- documentation-only: both tips' full particle suites run green before writing (main 59/59, bb 90/90);
  fresh 7200-tick head-to-head runs for every number in §4; zero-gold credit probe for the suspension
  claim; `git diff --check` on touched Markdown; no runtime changes in this report.
