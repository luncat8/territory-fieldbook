The question deserves a real audit, not a restatement. Let me read how the price actually gates trade, then measure what each solver thinks the map means.

Let me test the draft's own formula against what the code computes — that's the crux. Draft Bellman: `w = γ·conductance` = **attenuation** ("rumor decay, losses"), `c` = step cost. Loss belongs in `w`, multiplicatively. Two solvers instead fold it into `c`.

The draft is explicit: loss is **attenuation `w`**, not step cost `c`. Testing both readings side by side, with stock feedback preserved.

Your instinct is right on the important point, and I can now be specific. The draft says (`draft.md`, Bellman section): `w(x,j) = γ·conductance(x,j)` is the *attenuation* — "rumor decay, losses" — and `c(x,j)` is the step cost. Loss belongs **multiplicatively in `w`**. Two solvers don't do that.

## What each solver actually computes today

Let me define the thing that matters: `D(i)` = the price field, and `Δln D` per cell between the mine and the buyer — the "haul cost" the field believes in. The cargo pays a *different* number (0.33 %/cell at 10×, measured as waste/made = 0.040 over 12 cells). That gap is the bug you suspected.

| solver | 10× "haul cost" it believes | what the draft says it should be | verdict |
|---|---|---|---|
| diffusion | 4.7 %/cell (of which 1.5 from map) | attenuation, additive in log → `LOSS_RATE·m` | **conforms** — `keep^(m)` is exactly `exp(−decay·m)`, loss in `w` |
| gas | 13 %/cell (7.4 from map) | `w` attenuation, `c` geo only | **conforms in law**, but the map is 1.35× too strong (see below) |
| telegraph | 11.7 %/cell (6.9 from map) | `w` attenuation | **conforms in law**, same over-strength |
| **dijkstra** | 9.7 %/cell → **0.31 ratio** | attenuation only, `c` = geometric | **WRONG** — multiplies loss into `c`: `exp(−stepCost·c·m)`. At 10× this discounts **5.3 %/cell** from the map alone vs the draft's 0.33 % |
| **bellman** | 12.3 %/cell (3.2 from map) | `w = γ·cond·exp(−loss)` additive in the soft-min exponent | **WRONG in form** — same `c·m` multiplication; and because the soft-min is executed *on cost*, the loss became a cost penalty instead of an attenuation, so the map can only *raise* the apparent haul, never shorten the reach of a bid |

Measured both ways, same stock feedback kept (`/tmp/draftcheck`, 180 s, `cell`):

| | shipped (`c·m`) | draft (`w` attenuation) |
|---|---|---|
| dijkstra 1×/10×/20× coal/s | 0.516 / 0.346 / 0.248 | 0.516 / **0.375** / **0.266** |
| bellman 1×/10×/20× coal/s | 0.516 / 0.356 / 0.254 | 0.516 / **0.375** / **0.266** |
| dijkstra mine/buyer price ratio @10× | 0.313 | **0.671** (≈ the cargo's 0.96^12, matching the physical waste) |

At 1× all six numbers are identical — so this isn't a preference, it's a wrong exponent the flat map hides. The `c·m` form also collapses Dijkstra and Bellman onto the same numbers once fixed, because both then compute the same delivered price; that's a finding, not a coincidence.

## Is it "completely wrong"? No — three narrow things

1. **Two of five solvers** put loss in the wrong term. The other three (diffusion/gas/telegraph) are right in form.
2. **Gas and telegraph over-read the map** (7.4 %/cell from the map vs diffusion's 1.5) because they multiply `keep` by `m` in a steady-state whose leak already sets the reach — the draft's `w` law gives `exp(−LOSS_RATE·m)` **per step**, not per steady-state tick. Same class of error as Dijkstra's, opposite sign (too strong instead of too weak).
3. **The physical charge and the price are inconsistent in every solver.** Cargo pays 0.33 %/cell because I set `LOSS_RATE = 0.001` to keep the top of the slider playable after the old 1 %/cell stalled. The draft wants loss to be a real cost that prices can reflect; at 0.33 %/cell the map can't be a real economic fact, only a visual/route influence. That was my tuning decision, and it's the deeper mismatch.

## What I'd change (and what I won't)

The draft is the design law here (`AGENTS.md`: code that conflicts with `draft/` follows the draft, or ask). So my read is:

- **Fix Dijkstra and Bellman to `w` attenuation.** It's a three-line change each, keeps stock feedback in `c`, and it's the draft's formula. Both become faster at a given slider setting because the map stops being a step cost — that is the correct behaviour.
- **Rework gas/telegraph to `w` per step too**, not per steady-state tick. More invasive, because both are "persistent field" solvers whose leak *is* the reach; the honest fix is to move the map term out of the leak and into the edge flux/lax step. That's a plan item, not a screenshot fix.
- **Decide the loss scale honestly.** If the cargo really should pay ~1 %/cell (draft's 1×–10× map intent), it's not a slider problem — it's a supply/depot problem. The pair starved at 1 %/cell because `safety = 2` and `depotCap = 24` on a closed two-depot cycle; the draft doesn't promise that pair survives 1 %. I should retune the fixture *around* the honest rate instead of shrinking the rate to fit the fixture.
- **Not doing:** rewriting the map shape. `draft.md` says "simple 2d noise"; that's satisfied. The routes not bending is the map's smoothness, already recorded in T.10 — and the draft never promised solvers would route around it, only that they'd "work with it and produce a useful price gradient", which they do (field height falls 34–75 % at 10×).
