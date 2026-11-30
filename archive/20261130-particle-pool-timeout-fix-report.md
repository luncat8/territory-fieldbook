// Owns: post-fix saturation census — timeout loophole closure and released-occupancy measurement.
// Edit for: whether the goods-pool consignment timeout still causes capacity saturation.

## The loophole (confirmed pre-fix)
`stepMove` and `moveParticle` reset `waitTicks[p] = 0` on every attempted admission / every
attempted movement. A shipment that kept failing to be admitted (sub-dust partial cash, full
buyer cell) or kept failing to advance (blocked steering against a wall/seam) therefore looped
at `waitTicks 0` and never reached the `holdTicks*2` write-down deadline. Its slot leaked, and
the leakage was the dominant cause of full-pool saturation.

## The fix (`prototype/particle-transfer-b2/goods.js`)
- The wait clock now tracks *actual progress*: it advances on every update a shipment sits
  unadmitted/unmoved, and is reset to 0 only on a real advance (`moveParticle` returns true
  after new coords are applied) or an accepted delivery (`admitKind` acceptance path).
- New `stranded(p,k)` helper owns the deadline uniformly: increment `waitTicks`, write down +
  remove at `holdTicks*2` (coal/wood wait `CONSIGN_WAIT_TICKS*2`, perishables `CONSIGN_WAIT_TICKS`).
- Both the buyer-arrival branch and the road-cell branch feed blocked/no-progress cases through
  `stranded`, so the two reset sites are gone.

## Regressions added (`prototype/particle-transfer-b2/timeout.test.js`)
1. Sub-dust cash rejection: clock must advance while admission keeps failing, then the stranded
   shipment is written down and the slot recovered.
2. Blocked steering advance: clock must advance on a wedged shipment, then it is written down.
3. Positive control: a deliverable shipment is accepted, not written down.

Verified genuine: against the original `goods.js`, tests 1 and 2 fail (and the positive control
passes); against the fix, all 3 pass. The `--repro` probe in `experiments/particle_pool.js` was
repurposed from bug-reproducer to fix-guard (`status: loophole_closed`); it fails on the original
(`peak 0`) and passes on the fix.

## Census: saturation before vs after (100k ticks)

| metric | baseline 2048 | fixed 2048 | baseline 4096 | fixed 4096 |
|---|---|---|---|---|
| pool occupancy | 2048 (full) | **1016** | 1909 | **1016** |
| first full tick | 29255 | never | never | never |
| full ticks | 20559 | 0 | 0 | 0 |
| waitZero shipments (pinned) | ~1610 | **~1** | ~1732 | **~1** |
| food emitted | 32807 | **65963** | 44498 | 65963 |
| food made / eaten | 11686 / 4977 | **23541 / 5921** | 15846 / 5015 | 23541 / 5921 |
| goods emitted | 40076 | **58867** | 39321 | 58867 |
| goods eaten | 1478 | **1921** | 1346 | 1921 |
| coal emitted | 31498 | **33598** | 25306 | 33598 |
| defaults | 23 | **19** | 23 | 19 |
| bank equity | 16.81 | **17.22** | 15.72 | 17.22 |
| food spoiled | 6583 | 17418 | 10407 | 17418 |

## What this means for capacity / production tuning
- **Remaining saturation at the 2048 cap is ~50% (1016/2048) and never reaches 100%.** The timeout
  loophole was the *entire* cause of full saturation; closing it released ~1032 slots at 2048 and
  ~893 at 4096.
- **Scale invariance is restored:** fixed-2048 and fixed-4096 are byte-identical (pool, per-kind
  counts, emitted, spoiled). The baseline was not invariant (2048-full vs 4096-1909) — the leakage
  scaled with cap.
- **Capacity raise is not justified.** The pool now runs at half capacity with headroom; doubling
  the cap changes nothing.
- **Production tuning is not justified.** Freed slots let throughput rise sharply (food emitted
  +101%, goods emitted +47%, food consumed +19%, defaults down, equity up). The system is healthier
  without touching farm output or dispatch order.
- The one trade is spoilage (+164% food written off). This is *correct*: cargo that could never
  deliver (sub-dust rejection / wedged) was previously pinned unspoiled and never delivered;
  writing it down frees the slot for fresh cargo that does deliver.

## Not done (per scope)
No `MAX_GOODS_PARTICLES` change, no dispatch-order change, no generalized in-flight `outputHeld`
(the latter broke depot scope and scale invariance in earlier work). The fix is confined to the
timeout state machine in `goods.js`.

## Artifacts
- `prototype/particle-transfer-b2/goods.js` — the fix.
- `prototype/particle-transfer-b2/timeout.test.js` — 3 regressions.
- `experiments/particle_pool.js` — `--repro` now asserts `loophole_closed`.
- `archive/20261130-particle-pool-fixed-2048.jsonl`, `-fixed-4096.jsonl`, `-fixed-repro.jsonl` — post-fix census evidence.
- `archive/20261130-particle-pool-2048.jsonl`, `-4096.jsonl` — pre-fix baselines.
- `node --test` → 87/87 pass (84 conservation + 3 timeout regressions), 0 fail.
