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
