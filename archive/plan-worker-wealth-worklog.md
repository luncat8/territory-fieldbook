# Worker money distribution — evidence

## W.1–W.5
- changed: `plan-worker-wealth.md` — prototype design, money definitions, approval/port gates and manual review checklist.
- changed: `prototype/particle-transfer-b2/wealth.js` — read-only snapshots, owner-marked SVG, all-worker mean, top ten, copy and stable-id Watch adoption.
- changed: particle `app.js`, `index.html`, `styles.css` — panel wiring, 4 Hz/input-only refresh, responsive layout and paused redemption/funding/selection updates.
- changed: particle `wealth.test.js`, `ui.test.js` — money/owner/ranking/capacity/compaction contracts, real script-order stub boot, copy and paused refresh regressions.
- changed: `AGENTS.md` — feature ownership entry.
- review: existing map clicks changed only the map watch id, not tracker membership; map and chart picks now share the adoption bridge so the audit and map agree.
- validation: touched JS syntax and `git diff --check` pass; Particle Transfer suite **69/69**; main `experiments/smoke.js` and `experiments/dom_smoke.js` report **0 failures**.
- validation: live static preview serves the Particle Transfer panel; graphical Chromium check unavailable because sandbox lacks `libnspr4.so`, so visual/manual review remains pending.
- decisions: price-model-b2 has fractional pools, not people; no invented individual dots or watch identities. Money holdings explicitly exclude assets/debt; notes use face value. Main-game runtime unchanged.
- next: review the live prototype and money measure; port only after explicit approval and completion of the prototype M.10 gate.

## W.6 — facility profit series, shared panel, borderless marks (2026-12-03)
- changed: both `simulation.js` (feature) — per-site `facilityProfit`/`facilityOpened` books fed by `earned`; `openBooks` on place/erase, plus town founding in both `settlement.js` and founding/resale in particle `founding.js`.
- changed: `prototype/shared/rank-plot.js`, `facility-profit.js`, `rank-panel.js` (feature) — typed borderless glyph plot, facility+bank snapshot, panel with Workers/Facilities checkboxes; CSS moved from particle `styles.css` to `shared/lab.css` as `rank-*`.
- changed: particle `wealth.js` (refactor) — `WorkerWealthPanel` removed; `WorkerWealth` is now a `RankPanel` source; owner glyph diamond → star (mine keeps the map diamond).
- changed: both `app.js`/`index.html` (feature) — panel wiring, Pin-from-plot, refresh on inspect clicks; both `fields.js` tooltips show lifetime profit; particle farm marker pentagon + farm/sawmill ink and legend aligned with cell lab (fix).
- validation: `node --test` cell + particle + shared **211/211** (99 + 104 + 8; new: glyph/no-outline test, 3 facility-book tests, cell UI smoke panel assertion; particle UI tests updated to the new panel).
- validation: headless Chromium 1366×1000 both labs: panel renders, 0 page errors, no horizontal overflow.
- decisions: books use per-site `earned` rather than owner cash, because O2 owners pool cash. Resale opens fresh books, matching `facilityId` attribution in `goods.js`. Bank profit = equity − capital. Gardens are excluded because they are non-commercial.
- decisions: series overlay by normalized rank on one gold axis; a log/dual axis was rejected, so users untick a series when one scale crushes the other.
- pitfalls: bank rows use negative ids, so `activeId()` must map the unpinned `-1` sentinel to `null` (see findings).
- next: user visual review; consider unifying the farm/garden map tags (cell `A`/`H` vs particle `H`/`A`) and ECONOMY_* kind numbers across B2 labs; C.4 F3 note companions remain the open parity step.
