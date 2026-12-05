# Worker money distribution

## W.1 Scope and rollout

Particle Transfer B2 exposes persistent individual worker ids, an owner registry and a watched-worker audit. Its worker-money panel is a read-only prototype diagnostic, not a new economic rule. Cell Diffusion B2 stores fractional workforce pools rather than individual people; it must not invent individual identities or offer a misleading Watch action. Individual-worker UI targets Particle Transfer B2 only. A future pooled comparison needs separately labelled cohort statistics.

Main-game integration is gated on both explicit approval of this prototype UI and completion of the prototype money end-to-end gate in plan-gold-and-paper-money.md M.10. No main-game runtime or default engine changes belong to this feature. At port time, carry the panel's read-only snapshot contract and stable-id selection into the game's money inspector, adapting to the validated individual-worker kernel.

## W.2 Measures

- Default: **Wallet money** = personal gold + personal bank notes at face value.
- Optional: **Wallet + business money** = wallet money + cash and notes in all accounts owned by that worker, each counted once even when several firms share the account.
- These are money holdings, not net worth: exclude assets, debt, wage claims, bank equity and communal accounts. Notes may not be immediately redeemable. State this limitation visibly and in copied output.
- Population: every living worker record, including broke workers, resting workers and owners. Exclude dead owners even when an orphaned account remains.
- Firm-owner marker: stable worker id is linked to at least one current facility. Retained business accounts still contribute to the optional measure after the last facility closes.
- Arithmetic mean = sum of selected measure / living worker count. Empty population has no mean, no ranking and no dots.

## W.3 View and interaction

An in-flow Wealth & profit panel below the maps uses a linear dot plot: horizontal axis = money rank, poorest to richest; vertical axis = selected money measure. Ties resolve by ascending stable worker id. One point per living worker; small borderless blue circles are workers, amber stars are firm owners. A pale ring identifies the currently watched worker. Checkboxes overlay the Workers and Facilities series (W.6) on one gold axis, each ranked across the full width. The y range includes zero; an all-zero distribution uses a finite fallback range. A horizontal labelled mean line spans the plot. Statistics and plot use the same snapshot.

The top-ten list ranks richest first, breaking ties by ascending stable id. Show worker id, owner marker, selected money amount and a Watch/Watched action. Clicking a point or Watch resolves the current worker index from the stable id, adopts it into the existing tracker and selects it in Watched Workers. Never reuse a stale array index after swap-removal. Existing tracked workers remain selectable when the tracker is full; untracked workers receive an explicit capacity message without displacing history. A worker removed since the snapshot produces a clear stale-selection message.

A selected-worker readout shows wallet gold, wallet notes, business gold and business notes. Copy exports the measure, caveat, overall count/mean and the ranked top ten as plain text. The top list is the keyboard-accessible selection route; dot titles identify worker and amount.

## W.4 Ownership and refresh

- `prototype/particle-transfer-b2/wealth.js`: read-only money snapshot, measure control, stable-id watch bridge and copy report (the Workers source).
- `prototype/shared/rank-plot.js` / `rank-panel.js`: plot rendering, series checkboxes, top-10 lists and combined copy, shared with Cell B2.
- `app.js`: constructs the panel, calls refresh on the existing 4 Hz text cadence and on state-changing inputs, and repaints map selection after panel Watch.
- `index.html`: panel host and classic-script load order.
- `styles.css`: in-flow responsive chart/list layout with owner and watched styling.

No simulation mutation except existing explicit Watch APIs. No new per-frame work. Paused animation frames neither redraw the plot nor touch panel text; input handlers refresh after changes. The panel uses an SVG with a fixed view box for responsive sizing without resize-driven text rendering.

## W.6 Facility profit series (both B2 labs)

- Each site keeps its own lifetime profit book (`PriceEconomy.facilityProfit`), separate from owner cash: O2 owners pool many sites, so owner cash cannot show which site earns. The book sums the per-site realized profit flow `earned`: firms book sales minus cost of goods sold (wages and inputs carried in the cost basis), towns book tax/rest revenue minus purchases, gold mines book dug gold minus inputs.
- Placement, firm or town founding and bank resale open fresh books; erase zeroes them; reset clears all.
- Banks plot as one row per issuer: equity minus chartered capital (interest less write-offs). Monastery gardens are non-commercial and not plotted.
- Glyphs repeat map marker shapes: town circle, mine diamond, factory square, gold mine hexagon, sawmill triangle, farm pentagon, bank pediment. Labels match map tags (`S1`, `T2`). Clicking a facility mark or Pin pins its cell on both maps; banks have no cell.
- Cell B2 shows the Facilities series only — pooled workforce has no individuals (W.1).

## W.5 Validation and review

Automated: exact wallet/notes sums; all-worker mean including zero; shared business account counted once; multiple accounts for a worker; firm removal versus retained cash; deceased-owner exclusion; deterministic ties; empty/all-zero distributions; stable-id adoption after compaction; capacity/existing watch/stale selection; read-only sampling; UI boot/load order; owner/mean markup; copy; paused frames; manual-step refresh. Run the complete affected Particle Transfer suite once at the completion checkpoint.

Manual review in browser: readable axes and mean at ordinary and narrow widths; distinguish owners without relying on colour; select a dot and a top-ten worker and verify the map ring and Watched Workers agree; change metric; pause/step/reset; reach tracker capacity; inspect zeros and large money disparities. Visual approval remains a user gate, not an automated-test claim.

Next stage: review the prototype UI and money definition; refine only from feedback, then carry the approved diagnostic to the game at the M.10 port gate.
