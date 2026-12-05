**Separate profit counter per facility**
- Each site keeps its own lifetime profit, separate from owner cash. With pooled ownership, two sites with the same owner still show their own figures.
- What counts as profit:
  - **Firms:** sales minus the cost of what was sold, including wages and inputs.
  - **Towns:** tax and rest income minus what they buy.
  - **Gold mines:** gold dug minus inputs.
- The counter starts at zero when a facility is placed, founded or resold by the bank, and clears on erase or reset.
- **Banks:** shown as current value minus starting capital, which works out to interest earned minus written-off loans. A bank has no map cell, so its row has no Pin button.
- **Monastery gardens** make no money, so they are left off the plot.
- Map tooltips in both labs now show lifetime profit too, and the particle lab's firm tooltip now also shows profit per second.

**Icons and the combined view**
- Each type has its own icon in the same shape as its map marker: town circle, mine diamond, factory square, gold-mine hexagon, sawmill triangle, farm pentagon, and a small building icon for banks. Labels match the map (S1, T2…).
- **Particle lab:** I went with your checkbox idea. "Workers" and "Facilities" can be shown together on one gold axis or one at a time. Each series runs lowest to highest across the full width and has its own dashed average line. Firm owners changed from a diamond to a star so they don't look like mines.
- **Cell lab:** shows facilities only. Its workers are pooled amounts, not individual people, so a worker plot would be made up.
- Each series has a top-10 list. "Watch" adopts a worker into Watched Workers as before; "Pin" on a facility pins its cell on both maps. The ⧉ button copies the full ranked facility table (label, type, cell, lifetime and current profit, age, owner, shared sites).
- When both series are on, they share one scale. If facility profits are much bigger than wallets, the worker dots get squashed near zero; untick one series to see the other clearly.

**Other fixes in the particle lab**
- Farms were drawn as circles, the same as towns. They are now pentagons, matching the cell lab.
- Farm and sawmill colours now match the cell lab.
- Farm now has a key in the map legend and a pentagon tool icon.

The new shared code is in `prototype/shared/` (`rank-plot.js`, `facility-profit.js`, `rank-panel.js`, plus a test file). I updated `code-index.md`, the two plan files and the shared README, and added a worklog entry and findings notes.

Two things are still open:
- **Different tags for farms and gardens:** the cell lab tags farms "A" and gardens "H"; the particle lab does the reverse. The type numbers behind them also differ between the labs. Should I make them the same?
- **Next parity step:** porting credit notes to the cell lab is still the open item in the parity plan.
