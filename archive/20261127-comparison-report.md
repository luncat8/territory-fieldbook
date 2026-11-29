
task was

compare af4fc06 with alternate implementation branch 509d630fea4893624f445f1113b0766aa82fe081

it also solved similar issues, need to think what approaches are better and plan to get good findings.

now pay attention to that issues with weak economy that both branches solved few commits ago and approaches difference.

agent made plan  archive/20261129-weak-economy-branch-comparison.md

so you can consult both or what is proper sequence to implement


## previous agent answer 


Both `main` (`af4fc06`) and `bb` (`509d630`) branched from the **exact same design commit (`8e9f3c5`)** to implement `plan-gold-and-paper-money.md` (`G1 + O2 + D1 + G2 + T1 + B0 + P0 + P1`) in `prototype/particle-transfer-b2/` (with `main` also updating `map-money-gold.js` and `prototype/price-model-b2/`).

Comparing them side-by-side — both in code and by running identical headless simulations against both trees — shows **neither branch is strictly dominant on every axis**:
- **`main` (`af4fc06`) has the far stronger simulation substrate, monetary scale invariance, and circular flow** (sustaining all 4 commodity chains, births, and autonomous loan amortization),
- **`bb` (`509d630`) has cleaner modular boundaries (`currencies.js`, `settings.js`), selective note consent, local employer wage quotes, facility-purchase verbs, and diagnostic separation** — and caught several real bugs that **still exist on `main`**, while introducing severe economy-stalling bugs of its own.

---

### 1. Head-to-Head Runtime Evidence

#### A. Reference Open Economy (`120 s` / `7200` ticks, `1 g/worker`, gold-only)
| Metric | `main` (`af4fc06`) | `bb` (`509d630`, `bankCapital = 6`) | Why they diverge |
|---|---:|---:|---|
| Coal made / burned | **35.71 / 29.99** | 17.59 / 14.04 | `main` scales haulage with labor & uses whole-particle FIFO admission |
| Goods made / eaten | **21.51 / 19.40** | 7.73 / 7.08 | `main` caps coal-less factories to 1 standby worker (`workers.js:261`) |
| Commercial food made / eaten | **70.11 / 43.87** | **0.00 / 0.00** | In `bb`, founded farms have `0 g` cash, `wageBid` caps on `cash(i)`, and firms **never borrow autonomously** |
| Wood made / used | **11.16 / 8.27** | 14.64 / 3.07 | In `bb`, `fellVisit` bypasses `spawnAmount`, so sawmills never throttle (`looseWood` missing) |
| Mined / wages / taxes (`g`) | 71.26 / **80.73** / **29.61** | 72.29 / 22.06 / 7.90 | `bb` has no earned-worker bonus waterfall, so >70% of mined gold hoards in the gold-mine owner purse |
| Workers / births / deaths | **28 / 4 / 0** | 24 / **0** / 0 | `bb` kept hardcoded `WORKER_SPLIT_GOLD = 16` |
| Loans / repaid / defaults | **4 / 2 / 0** | **0 / 0 / 0** | `bb` only originates loans on manual UI button clicks |

#### B. Closed-Economy Scale Invariance (`35 s` / `2100` ticks, gold mine removed)
- **`main` (`af4fc06`)**: Matches real quantities (`coal`, `goods`, `wood`, `food`, `labor`) and normalized flows (`wages/gpw`, `taxes/gpw`) to **15 significant digits** across 12 orders of magnitude (`1e-6 .. 1e6 g/worker`).
- **`bb` (`509d630`)**: Fails scale invariance (`coal = 15.99`, `taxes/gpw = 0` at `1e-6` vs `coal = 38.16`, `taxes/gpw = 2.76` at `1`) due to residual `[g^1]` gates (`workers.js` `gold <= 1e-6`, `towns.js` `1e-5` ration & `1e-4` broke-town floors, `goods.js` `bid + 1e-6 >= ask`, `worker-life.js` `16 g` split threshold).

---

### 2. Approach-by-Approach Comparison: What Each Branch Did Better

| Design Axis | `main` (`af4fc06`) | `bb` (`509d630`) | Verdict: Better Approach |
|---|---|---|---|
| **Data layout (`owners.js`, `banks.js`)** | Growable typed-array SoA (`OwnerRegistry`, `GoldBank`), zero per-tick object allocations; towns keep separate treasuries (`M.1a`) | JS object arrays (`accounts.push({...})`, `loans.push({...})`); mixes towns into `OwnerAccounts` (`municipal: true`) | **`main`**. Follows `AGENTS.md` SoA rules and avoids ghost `municipal` town purses on town erase. |
| **Currency & settings modules (`M.3`, `M.7`)** | Missing `currencies.js` and `settings.js`; single-issuer `notes` hardcoded across 5 files; minimal inline `{v:1,credit}` localStorage | Dedicated `currencies.js` (`CURRENCY_CAP = 2`, per-issuer balances, `accept[k]`, `invariantError(k)`) and `settings.js` (JSON `export`/`import` + all lab knobs) | **`bb`** (adapted to typed-array SoA). Required before P2 competing issuers or reproducible M.8 presets. |
| **Employer wage settlement (`workers.js`)** | Bills `m.priceLabor[c] * fr` (the **diffused** field) | Bills `opt.entryWage(c) * fr` (the **employer's own quote**) and prevents rival `otherCost` from vetoing joint bids (`actors.js:143`) | **`bb`**. On `main`, idle/full farms & sawmills with `ownQuote = 0` pay neighbors' `~0.026 g/u` wage halos, inflating cost basis and stranding `2.9 coal` & `6.4 food` underwater! |
| **Owner cash waterfall & loan service (`M.1`, `M.4`)** | Senior wage claims → 4 s operating reserve → autonomous loan request → amortized installments from cash **above** reserve → debt-free earned-worker bonuses (`payCredited`) | Senior wage claims → per-tick interest with **0 reserve** → **100% bullet sweep** at `120 s` draining `account.cash` to `0`; manual-only loans; no bonuses | **`main`** for waterfall/amortization/bonuses + **`bb`**'s manual UI `Fund` / `Borrow` / `Redeem` controls layered on top. |
| **Goods admission, haulage & write-downs (`goods.js`)** | Labor/value-scaled haulage (`HAUL_LABOR`), labor-scaled `itemGate`, `looseWood` sawmill throttle, **sequential whole-particle FIFO** `admitKind` | Price-only haulage, proportional crumb-shaving `admitKind`, no `looseWood` throttle — **but** adds in-flight cost relaxation at local maxima + explicit `writtenDown[k]` ledger (`M.1b`) | **`main`**'s FIFO admission, `itemGate` & `looseWood` + **`bb`**'s `writtenDown[k]` counter (and optional slow in-flight relaxation). |
| **Ownership verbs & founding (`M.1a`)** | Auto-founds sawmills + enforces `FARM_SPACING`/`SAWMILL_SPACING`; **no** `buyFacility`/`invest`; founders walk away mid-build; remote placement grabs nearest worker across map | Implements `buyFacility` & `invest`; `hasProject` keeps founders on unfinished sweat-equity builds; **missing** sawmill auto-founding & farm spacing | **Merge both**: keep `main`'s sawmill founding & spacing, port `bb`'s `buyFacility`, `invest`, `hasProject`, and local-only `founderId`. |
| **Transport & custody (`T0`/`T1`, `M.2`)** | Moves erased-town purses to `custody`, **but** drips `custody` to towns even under `T1` (`gold.js:343`) and hides `T0/T1` from UI | Keeps `custody` strictly non-dripping, exposes `T0/T1` dropdown in UI + diagnostics (**but** forgets to move erased-town cash/notes to `custody`) | **`bb`**'s strict non-dripping `custody` + `T0/T1` UI, paired with `main`'s `releaseTown` → `custody`. |
| **Credit-note circulation (`P1`, `M.4`, `M.5`)** | Full circular ring (wages → rations/rest → **towns pay suppliers in notes** → borrower repays loan); exact balance-sheet handling when gold pays note principal | Selective town consent (`Cheap`/`Med` accept, `Rich` refuses) + proper separation of note interest (`bankHeld`) vs principal (`retired`) | **Must combine both** — each branch has major P1 defects (detailed below). |
| **Credit switch disable rule (`M.3`)** | Blocks unchecking while `!notesSettled()`, enters `'stopped'` state (halts new note loans, resumes F1 gold loans) | Unchecks immediately to `false` even with notes/loans outstanding | **`main`**, after fixing the `OWNER_CAP` loop bug in `notesSettled()`. |
| **Rendering & UI (`fields.js`, `track.js`)** | Fixes `SNaN` sawmill tags and scales field/gold ramps dynamically, **but** early `return;` (`fields.js:278`) hides walking workers on all 4 commodity views | Draws walking workers on every stock view (`7569333`), **but** still has `SNaN` / `counts[7]` sawmill bugs and fixed `START_PRICE` ramps | **`main`** + restore `bb`'s always-on walking workers (`fields.js:278`) and inspector/bank controls. |

---

### 3. Critical Bugs Uncovered by Cross-Testing Both Branches

#### Defects on `main` (`af4fc06`) that distort credit/economy findings today
1. **Premature self-suspension without any redemption run (`banks.js:76–80`, `93–96`)**:
   `isSuspended()` checks `this.reserve <= eps && this.noteLiability > eps`. When bank gold reserve is `0` (e.g., pure credit bootstrap or reserve already lent out in F1), the bank grants **one** tiny `0.08` note loan and **immediately suspends itself** before anyone ever asks to redeem — and `request()` omits `retryAt` on suspension, generating **14,302 refusals in 90 s**! Suspension should trigger on **unmet redemption demand** (`qCount > 0`), not mere zero reserve prior to redemption.
2. **Zero-gold world disables `debtHeadroom` (`gold.js:89–94`, `owners.js:97–100`)**:
   At `0 g/worker` with `mined = 0` and `workers.count > 0`, `money.unitScale()` returns `0`, making `owners.debtHeadroom(o) = 0` and blocking even F3 credit-note origination in a strict zero-gold bootstrap. (`unitScale` also divides by `workers.count` instead of `workers.totalAmount()`.)
3. **`townCool` and worker wealth ignore held notes (`gold.js:189`, `towns.js:307`, `workers.js`, `worker-life.js`)**:
   A town holding `0 g` gold and `10 n` notes reports `cashAt = 10` yet `townCool = Infinity`, collapsing `goodsBid`, `foodBid`, and `coalBid` to **`0`**! Similarly, workers paid in notes look penniless to `walletWeight`, `observeWallet`, split eligibility, and `WorkerTracker`, and `settleOwner` never pays `owed` wage claims in notes.
4. **Note interest is retired instead of held (`banks.js:143–148`) + universal acceptance (`M.5`)**:
   Interest paid in notes reduces `noteLiability` (`noteRetired += notePaid`) instead of entering bank-held notes (`M.4`/`M.6`), mixes gold and note interest into `this.interest`, and every actor (even `Rich` towns and during suspension) accepts notes 1:1 unconditionally.
5. **Stale `OWNER_CAP` bound in `notesSettled()` (`banks.js:85`)**: loops `o < OWNER_CAP` (`64`) instead of `this.model.owners.count`, missing grown owner slots.
6. **Employer check-in bills diffused `priceLabor[c]` (`workers.js:263`)**: causes zero-quote firms to hire at neighbor halo wages and manufacture underwater inventory.

#### Defects on `bb` (`509d630`) that explain why we should NOT switch wholesale to `bb`
1. **Zero-gold note borrowers cannot bid or hire (`actors.js:157`, `farms.js:100`)**:
   `firmBids` and `farms.wageBid` cap bids by `m.money.cash(i)` (**gold only**). A `0 g` sawmill that borrows `4` credit notes has `sawmillLaborBid = 0` and `entryWage = 0` — it hires nobody and slowly pays its unspent loan back as interest until default. (`bb`'s `end-to-end.test.js` only passed because `1 g/worker` left ~`1 g` of gold on the sawmill!)
2. **Broken half-ring & instant redemption freeze (`goods.js:343`, `banks.js:126, 217–225`)**:
   Towns cannot spend notes on goods (`admitKind` spends gold only) and instead dump `50%/s` of held notes at the bank's gold window; when reserves run dry, `suspended = true` flips `notesSpendable()` to `false`, freezing all circulating notes. Meanwhile `this.redemptionQueue = 0` wipes manual `redeemNotes()` queues on the next tick, and gold-settled note principal fakes `ownerIssue` + `ownerRetire` (double-counting `issued` and `retired`).
3. **`WORKER_TOWN_WAIT` 1-tick eviction bug (`workers.js:341`)**: admits a note-only worker into `TOWN_WAIT`, then kicks them out on the next tick because `this.gold[w] <= 1e-6` omits `canTenderNotes`.
4. **Doc defect in `bb`'s `plan-particle-transfer.md:264`**: writes gold conservation as `seeded + mined + interest − write-downs` (conflating bank equity with conserved physical gold).

---

### 4. Plan to Consolidate the Best of Both & Produce Strong M.8 Findings

Keep **`main` (`af4fc06`)** as the base and execute four tight, testable steps before closing the prototype at the M.10 gate:

#### Phase 1 — Fix Simulation & Wage-Quote Contamination on `main`
1. **Local employer wage quote (`actors.js`, `farms.js`, `workers.js`)**:
   - Port `bb`'s `optimizer.entryWage(c)` so `tryAdmitFirm` bills the employer's own executable quote (never a neighbor's diffused `priceLabor` halo), and port `bb`'s multi-input `otherCost` guard (`actors.js:143`).
   - Port `bb`'s `founding.hasProject(workerId)` (sweat-equity founders finish building), local-only `founderId`, `buyFacility`, and `invest` onto `OwnerRegistry` (SoA).
   - Restore always-on walking workers in `fields.js:278` and add `writtenDown[k]` ledger tracking in `goods.js`.
   - Separate `custody` from `T0` drip (`custody` never drips in `T0` or `T1`; `T0` drips only `transport`).

#### Phase 2 — Upgrade Credit-Money Kernel (`currencies.js` + `banks.js` + `settings.js`)
1. **Introduce SoA `currencies.js` (`CURRENCY_CAP = 2`) & `settings.js` from `bb`**:
   - Preallocated typed-array note balances for owners, workers, towns, transport, custody, and `bankHeld[k]` + per-issuer `accept[k][cell]` consent (`Cheap`/`Med` towns and consenting suppliers accept; `Rich` towns require gold).
2. **Fix the 5 P1 accounting & behavioral bugs**:
   - **Suspension**: trigger suspension on **unmet redemption** (`qCount > 0`), not `reserve == 0` alone; add `retryAt` backoff on refused credit; keep existing notes spendable among consenting actors and for loan repayment while halting new issuance and queueing redemptions FIFO (`main`'s `drainQueue`).
   - **Endogenous redemption**: holders only queue gold redemption when facing gold-only counterparties (e.g., workers heading to `Rich` towns or non-consenting firms, or town excess note balances above operating buffer), keeping `main`'s full B2B note ring alive!
   - **Interest vs principal**: route note-paid interest to `bankHeld[k]` (not `noteRetired`), track gold vs note interest/repayments separately (like `bb`), and keep `main`'s clean balance-sheet handling when gold settles note principal (`reserve += goldPaid`, no fake issue+retire).
   - **Note-aware budgets & scale**: include accepted spendable notes in `townCool`, `brokeTown`, `walletWeight`, `observeWallet`, and `workerLife` split checks; fix `notesSettled()` (`o < owners.count`); use `workers.totalAmount()` and a positive note-inclusive/fallback scale in `unitScale()` so `0`-gold credit bootstrap works.
   - **UI controls**: expose `goldPerWorker`, `T0/T1`, `Fund`, `Borrow`, `Borrow notes`, `Redeem`, and JSON settings `export`/`import` (`settings.js`).

#### Phase 3 — Run Controlled M.8 Experiment Matrix (`experiments/` Node harness)
Once Phases 1–2 are green, run a single deterministic multi-seed Node comparison script (`3..5` seeds × `180 s`, identical geography and real stocks, changing **one policy axis at a time**) to record machine-readable findings in `findings-pitfalls-skills.md`:

1. **Experiment 1 — Monetary Scale & Zero-Gold Bootstrap (`G1` / `G2`)**:
   - Compare `goldPerWorker ∈ {0, 1e-6, 0.5, 1, 2, 1e6}` with mine off (redenomination invariance) vs mine on (`0 g` sweat-equity + timber reserve vs `1 g` funded): measure time-to-first-goods, real consumption, price adaptation, and wage-claim clearance.
2. **Experiment 2 — Gold Scarcity / Hoarding Shock: `F0` (no bank) vs `F1` (gold bank) vs `F3` (credit notes)**:
   - Freeze starting gold in immobilized/hoarded reserves or spawn uncapitalized sawmills/farms mid-run while real forest, deposits, and free workers exist.
   - Measure whether **F3 credit notes genuinely unlock real output (`coal`, `goods`, `food`, `wood` consumed)** that `F0`/`F1` leave idle, alongside basket price inflation and default rate.
3. **Experiment 3 — Shared (`O2`) vs Isolated (`O1`) Ownership & Debt Contagion**:
   - Pair one profitable site and one marginal/starved site under equal starting capital: measure cross-subsidy survival vs portfolio-wide default contagion.
4. **Experiment 4 — Transport Liquidity Sink (`T0` town drip vs `T1` retained company cash)**:
   - Quantify how fast `T1` drains circulating gold into `transport` (velocity collapse & deflationary pressure) so we know the exact recirculation requirement before building game-side transport staffing (`T2`).
5. **Experiment 5 — Redemption Run & Selective Consent (`Rich` gold-only towns vs `Cheap`/`Med` consenting towns)**:
   - Measure endogenous redemption queue buildup, suspension onset, and recovery via mined-gold loan repayments vs borrower default write-downs.

#### Phase 4 — Freeze Lab & Port (`M.10`)
- Record the decision table in `findings-pitfalls-skills.md` and `archive/gold-and-paper-money-worklog.md`, freeze `prototype/particle-transfer-b2/`, and port the validated SoA kernel (`owners`, `currencies`, `banks`, `gold`, depots) to `map-money-particle.js`.

Would you like to start with **Phase 1 + Phase 2** (consolidating the fixes and `bb`'s `currencies.js`/`settings.js`/`entryWage` wins onto this branch), or adjust any of the comparison axes first?