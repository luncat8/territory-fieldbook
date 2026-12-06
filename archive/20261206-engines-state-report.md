# Engine state report — game vs `prototype/cell-diffusion-B2` vs `prototype/particle-transfer-b2`

What exists today, how the three relate, where they duplicate each other, and what is missing
for the game to offer both B2 engines as an optional choice. Validation runs of 2026-12-06:
game `smoke` + `mape_money` green (both engines, residual ≤ 2e-12); lab suites green —
cell 108, particle 109, shared 14 (231 total).

## 1. The three implementations

| | Main game (repo root, 64×64) | particle-transfer-b2 (48×28 lab) | cell-diffusion-B2 (48×28 lab) |
|---|---|---|---|
| Goods/workers transport | game-owned `mape.engine`: Diffusion / Catchment A / Queue B / Sites (all cell-based) | discrete SoA parcels + worker particles (`goods.js`, `workers.js`) | continuous fractional uphill cell flux (`simulation.js transport`, `routeUphill`) |
| Payment settlement | consumption billing (`mapeGoldBill` on used coal/goods/wages) → owed → coin streams | atomic credit on parcel admission (`admitKind`, owner + transport split) | counter-flowing coin streams (`gold.js streams`, 5 kinds incl. wood/food) |
| Worker money | settlement-cell `workerPurse` + `PAY_WAGE` stream; wallets do not move | per-particle wallet gold + notes | companion advection: `laborFlow.gold/notes`, `depletedFlow.gold/notes` ride the workforce fields |
| Owners / banks / notes | `map-money-particle.js` (`mapeKernel`) + `map-money-banks.js` (SoA, 1–2 issuers, strategies, run-off, note channels) | `owners.js` OwnerRegistry, `banks.js` GoldBank F1/F3, `currencies.js` | `owners.js` CellOwners O1/O2, `banks.js` CellBank F1/F3, `currencies.js`, note companions on flows |
| Scale invariance | `mapeMoneyUnitScale` (gold/pop, notes fallback) + `mapeGoldEps` supply-relative | relative knees/gates (`unitScale`) | relative knees/gates (`unitScale`) |
| Tests | `experiments/mape_money.js` (both engines), `mape_gold_seed.test.js`, `mape_particle_money.test.js` | 109 (`node --test`) | 108 (`node --test`) |

## 2. Relation (as planned, not accidental)

- `plan-gold-and-paper-money.md` M.10 (Prototype-to-game boundary): the labs are **rules labs**;
  the game ports the **monetary kernel**, never the lab substrate/UI. Phase A (lab rules settled)
  and Phase B (kernel ported to `map-money-banks.js` + `map-money-particle.js` over
  `map-money-gold.js`, default `'particle'`) are marked complete there.
- `plan-cell-b2-parity.md` C.1–C.4 brought the cell lab to rule parity with the particle lab
  (one-time scenario gold, no placement minting, scale-relative anchors, gold-mine timber,
  gardens, founding, O1/O2 owners, F1/F3 notes + consent). Its "Relationship to main-game
  `map-money-gold.js`" section is the standing instruction for the missing step: keep
  `mapeMoney` as the single game interface so **`'cell-b2'` (upgraded `map-money-gold.js`) and
  `'particle'` (`map-money-particle.js`) share the same owner/bank accounting kernel and differ
  only in transport substrate**.
- `prototype/shared/` dedups lab **UI** (panel, bench prefs, rank/facility panels) and keeps the
  two labs behaviorally aligned via `credit-parity.test.js` (signature invariants, not magnitudes).

## 3. Current game money engines (`mapeMoneyStep`, `map-economy.js`)

- `'particle'` (default) = `mapeParticleStep`: kernel (owners, budget waterfall, credit notes,
  stage ledger) **riding the gold substrate** — it calls `mapeGoldUpdateFields/Bill/Settle/Transport`
  directly; the substrate is cell-style continuous coin transport in both engines.
- `'gold'` = bare `mapeGoldStep`: same substrate without owners/banks/notes. It is the older
  B1 `price-model-b` port kept as a regression base (`experiments/mape_gold_seed.test.js` pins it).
- `'legacy'` minted engine already archived verbatim in `archive/map-money-legacy.js` (not loaded).
- No HUD switch exists for `moneyEngine`; only kernel toggles (credit, issuers, strategies),
  disabled unless `'particle'`.

## 4. Coupling and duplication

- The kernel is fused to the substrate: 24 direct `mapeGold.purse` references plus coin/actor/price
  reads in `map-money-particle.js`, and 7 `mape.moneyEngine === 'particle'` gates inside
  `map-money-gold.js` / `map-money.js` / `map-seed.js` (note-aware tax, bids, unit scale, trade
  crossing, placement guard). Any second engine on this substrate inherits kernel support only by
  passing those gates.
- Bank/owner/currency code exists in three variants: particle lab (class-based, per-owner),
  cell lab (class-based, O1/O2 + companions), game (SoA, 2 issuers, strategies, run-off). Only the
  lab pair is parity-tested; the game variant is tested game-side.
- Game substrate gaps vs the cell lab: no companion worker-wallet advection (wallets sit in
  settlement purses), 3 coin streams instead of 5 (game maps logs/food onto the goods slot; its
  industry chain — sawmills → charcoal/wood works — is game-owned, so full stream parity is not a
  goal), and gold has no mine source (scenario seeding only, by design).

## 5. Gap to "both B2 engines as optional choice"

1. No `'cell-b2'` engine exists in the game; the slot is occupied by the B1 bare `'gold'` engine.
2. The owner/bank/notes kernel is not shared — it is hardwired into the `'particle'` path, so a
   second engine would either duplicate it or need the gates removed (capability check instead of
   engine-name check).
3. No UI selection for the money engine (economy-engine picker covers only `mape.engine`).
4. Labs↔game: the cell lab has no game-side port target yet; the game substrate already absorbed
   the C.1 hygiene (unit scale, cooling, no placement minting) during the kernel port, so the
   remaining cell-lab substrate feature is companion worker-wallet advection.

## 6. Options for the update (per the standing plan text)

- **A. Shared kernel, two substrates (the plan's words):** make the kernel engine-agnostic
  (capability gates, not `'particle'` string checks), add `'cell-b2'` as the upgraded
  `map-money-gold.js` engine whose substrate difference is companion worker-wallet/note advection,
  keep `'particle'` on today's settlement-purse substrate, dispatch + seed + HUD switch for both,
  archive or demote bare `'gold'`.
- **B. Shared kernel, one substrate:** both engines run the same substrate and share the kernel;
  the choice only toggles kernel rules. Minimal work, but the "two engines" would not differ in
  transport substrate, which contradicts the plan sentence and the labs' reason to exist.
- Option A is the reading consistent with `plan-cell-b2-parity.md` §Relationship and with the
  user's "both B2 engines + common deduplicated code".

**Decision 2026-12-06:** the architecture was refined beyond both options — three orthogonal
transfer selectors (price/demand: diffusion | road-graph; items: diffusion | particles;
workers: particles | diffusion) replace the economy-engine and workforce selectors; the money
kernel is shared under all combinations (no money selector); the bare gold engine is archived.
See `draft/transfer-engines.md` and `plan-transfer-engines.md`.
