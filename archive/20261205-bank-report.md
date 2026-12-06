## 1. Interbank decision: what a bank does with another bank's notes it holds

**Recommendation: spend-as-payments as the primary channel, net-clearing-with-gold as the rescue — your preference, and the mechanics back it up.**

What exists today (particle lab, the only one with a second issuer):

- `receiveSale` books foreign notes at **face into `foreignNotes`/`bankHeld`** — counted in equity, never gold, and then… nothing. They are a dead asset: no spending path, no redemption path (the redeem queue is per-holder — owner/worker/town — and a bank-held aggregate isn't a holder), no disposal. That's the open decision you're answering.
- The owner-level cross-bank leg in `settleOwner` already converts an *owner's* foreign notes into debt service at their own bank — so holders have a path, banks don't.

Why spend-first is the right primary:

1. **It's the only option that exercises the experiment you actually care about.** Value of paper comes from who accepts it and at what rate. Notes that sit in a vault prove nothing; notes that pay for real goods somewhere test acceptance every time they move.
2. **It creates organic cross-currency demand.** If Bank A will accept B-notes in its own payments, B-notes gain a circulation region beyond B's own loan book — and A's willingness to take them at a discount *is* an exchange rate, discovered by trade rather than declared. That's your "growth dynamics determine the rate" in its purest form.
3. **It reuses plan-sanctioned machinery.** Plan M.4 already says a bank may buy gold from a holder "with notes only if that seller accepts the notes," and F2 explicitly allows lending *another bank's notes*. Lending foreign notes is spending in credit form: borrowers receive B-notes, spend them, and must earn B-notes back to repay — repayment pull keeps them circulating instead of pooling.

Why net-clearing is correctly the rescue, not the default:

- Bilateral netting (A's B-notes cancel B's A-notes up to `min`, residual settles in gold through the existing bounded/queued redemption) bounds gold movement to the **true imbalance** — no gold caravan for gross flows, matching the plan's "declared clearing abstraction."
- But if gold settlement were always available at par, every bank would dump foreign paper for sure gold the moment it could, and spend-as-payments would never be tested. Making it a rescue preserves the experiment; making it the default destroys it.
- One caution to encode: par net-settlement is a run channel against a weak issuer. The existing queue/suspension discipline (reserve-bounded, queued remainder, visible suspension) is exactly the right constraint — reuse it, don't mint a new unbounded path.

What I'd explicitly reject: **holding at face forever** (current behavior — it lets banks accrue claims they can never use, quietly inflating equity), and **unlimited par redemption on demand** (turns every foreign note back into a gold claim, collapsing the distinction between the two monies you're trying to observe).

---

## 2. Zero-percent paper issuance at launch: yes — the plan already prescribes it

Plan M.4, Model B, verbatim: *"Use zero interest first to isolate issuance. Then compare interest and maturity settings; interest must be funded by real circulation, not automatic printing to let every borrower repay."* Your proposal matches the confirmed plan. The reasoning, made explicit:

- **The bootstrapping paradox at positive rates.** If the bank issues N notes and charges interest, the borrower must repay N + i in notes — but only N were ever issued. The extra i must come from somewhere else in circulation. At launch there *is* nowhere else: you get artificial defaults that have nothing to do with the project's real quality, and they poison the very acceptance dynamics you're measuring. Zero percent makes the note circuit **self-liquidating**: issue N, circulate, repay N, retire exactly N. Clean isolation of the issuance variable — the plan's own stated goal.
- **It's the borrower-preference signal you asked for.** `LOAN_RATE = 0.002` currently accrues on *both* gold and note loans (`service()` accrues unconditionally). Zero on notes vs. a positive rate on F1 gold loans makes the rational borrower prefer money — which is the answer to "how to make borrowers want loans in money rather than gold," alongside the structural levers that already exist:
  - **Availability:** F3 note issuance is never reserve-bounded; F1 gold loans are capped by reserve and impossible from an empty bank (plan: *"bootstrap mining first"*). In gold-scarce worlds, notes are the only credit that exists.
  - **Headroom:** `debtHeadroom`'s capScale already upscales the debt ceiling in zero-gold scenes, so note issuance isn't starved by a vanished nominal unit.
  - **Matched currency:** the borrower sells output into note-accepting wallets and repays in the same notes — no FX risk between revenue and debt, unlike borrowing gold while earning paper.
- **The costs, stated honestly:** the bank earns nothing on F3 during launch — acceptable, since plan line 431 says *"Keeping every bank profitable is not a simulation rule."* And when interest is later switched on, it must obey the plan's constraint: **funded by real circulation** — borrowers earn the interest premium by selling goods for notes, never by the bank printing it. That constraint is itself a growth-dynamics requirement: the note economy must grow large enough that i is earnable in notes, or the rate stays at zero.
- **Implementation is small but not free:** skip interest accrual when `noteLoan[o]` (keep `LOAN_RATE` for F1 — `banks.test.js:55` asserts `interest > 0` on gold loans and must keep passing). Note-loan tests assert no interest anywhere, so they're compatible; the one flag is `cell/credit.test.js:248`, whose comment and setup model "a little cash for accrued interest" — that test needs a review pass when the change lands. Not doing it now: plans first, and the plan gates implementation behind your confirmation.

---

## 3. How paper acquires value without a central issuer — the growth-dynamics question

Your framing maps cleanly onto what the plan already commits to (M.5), so the answer isn't a new mechanism, it's the causal story connecting the pieces:

**Entry point:** notes enter circulation *only* through productive loans (F3) — never placement, never decree. The M.4 ring test proves the loop: loan → notes-first wages (`payOnEntry`) → workers hold notes → spend at consenting towns → borrower earns notes back → repayment retires them. Issuance and retirement are both anchored to real activity.

**Who accepts it:** per-actor, per-issuer consent policy — already in code as ALL / SELECTIVE (Rich towns reject) / REFUSAL. No universal `acceptPaper = true`. Acceptance spreads when spending opportunities spread: a note is accepted because the holder can *spend or redeem it for real goods*, never because gold is scarce (M.5's exact words).

**At what rate:** M.5's `effectiveValue = executableOrExpectedGoldValue × acceptanceFactor`, with `acceptanceFactor` driven by redemption success and spending reach. Growth dynamics *are* the acceptance factor: more actors accepting, more goods purchasable, repayment observed → factor rises → the note trades toward parity or at its own premium; over-issuance relative to real goods → discount. In a **zero-gold world** there's no gold leg at all — pure note economy, so the "rate" is just goods-prices in notes and the breadth of who takes them. The cell lab's zero-gold credit scenes + capScale exist to run exactly this.

**The competition between banks:** with no central issuer and (for now) at most two, each bank's notes are accepted where *its* credit reach and repayment record hold up. A-notes vs B-notes vs gold develops three-way quotes out of relative acceptance — which is why the interbank spending answer above matters: banks accepting each other's paper is one of the forces that discovers those quotes.

**Your gold-price complication — I'd state it sharply:** in a gold world, sellers can always deflate goods prices until the existing gold stock turns over enough, so paper must justify itself against *price deflation as the adjustment mechanism*. It can, but not as a medium of exchange — as **elastic credit**. Deflation has costs the sim already implies: gold-denominated debts get heavier as prices fall (real burden rises exactly when borrowers are weakest), hoarding is rewarded, and growth that needs working capital is starved because money supply can't expand with it. Paper issued at zero percent against productive loans grows the money supply *with* real output and repays from it — that's the trade the credit-on vs. credit-off reference runs are designed to display (gold conserved identity vs. exact note partition). The experiment's job is to make that comparison visible: same real economy, deflation-adjustment vs. credit-adjustment.

---

**Net:** your three instincts — spend-as-payments primary, net-clearing as rescue, zero-percent launch — are each consistent with the plan and with the code as it stands; the zero-percent one is already plan text awaiting implementation. If you confirm this reading, the next step per the draft→plan workflow is to record the interbank disposition (spend / F2-lend primary, bounded net-clearing rescue, no dead holding, no unbounded par redemption) and the zero-percent F3 launch as confirmed decisions — the interbank half into `plan-gold-and-paper-money.md` where the open item currently lives, and the rate decision as the M.4 sequencing note it already is. Say the word and I'll write them in; implementation (interest skip + a foreign-note spending path) would follow as its own planned slice afterward.