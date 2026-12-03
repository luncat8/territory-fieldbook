## prompt

continue work on updating features of prototype/price-model-b2
making it compatible with prototype/particle-transfer-b2
and along fixing both b2 prototypes issues

## Implemented:

- Wood-gated gold extraction, timber bids/billing, and recorded reset-only bootstrap wood.
- Monastery gardens with reserved plots, seasonal free food, and nearby household rations.
- Garden UI controls, rendering, diagnostics, and regression tests.
- Explicit funding for legacy scenario fixtures—interactive placement still creates no gold or stores.

**Validation:** syntax checks pass; full suite is **74/80 passing**: 68/74 original checks plus 6/6 new checks. Nineteen original failures are resolved; six remain. No existing assertions were weakened.

C.3 founding and C.4 owners/banking remain unfinished. Transport and payment-stream dynamics are unchanged; `particle-transfer-b2` was not modified.

Diagnostics and continuation notes are in `plan-cell-b2-parity.md`, including the remaining failures and a manual checklist:
- Check smooth Wood/Labor/Gold flows.
- Verify timber cutoff/restart at gold mines.
- Place/erase gardens and towns; check free-food delivery, plot release, and unchanged seeded gold.

### user answer

visually ok, proceed with plan-cell-b2-parity.md