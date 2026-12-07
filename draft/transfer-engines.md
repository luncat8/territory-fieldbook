# transfer engines (approved 2026-12-06)

After the prototype labs settled the rules, the game economy is rebuilt around three
orthogonal transfer selectors. Any combination is valid; each selector lists only the
modes that exist in the game at that time.

## price (demand) transfer

How buyer demand spreads over the map.

- by diffusion (default): buyers — facilities with depots that consume resources, and towns —
  raise the price/demand field at their cell; the field diffuses over land and fades with
  distance. Mines and piles of items make a decrement (antidemand) on the price map, so the
  field shows net pull. Items move by gradient.
- by road graph (this is the current 'sites' engine): demand spreads along the walkable
  transport graph as a delivered price — local price plus transport cost per cell of distance.
  Price is discovered at delivery points; the same antidemand applies.

## items transfer

How physical items travel from producers to buyers.

- by diffusion (default; the cell engine): continuous cell-to-cell flux climbing the price
  gradient; distance cost is implicit in field decay.
- by particles (the particle transfer engine): discrete cargo parcels with a cost basis;
  moving adds transport cost; food spoils faster, ore does not deplete; a buyer admits a
  parcel only if its room and spendable money cover it; the payment splits into the
  transport account and the producer's owner. Parcels waiting at a full gate merge into a
  pile on the cell; a full pool holds items at the source, never destroys them.

## workers transfer (separate selector; combines with any price/items choice)

- by particles (default; as in the particle engine): workers are individuals with identity,
  personal wallets, home and job choice.
- by diffusion (the cell engine): workers are density fields (fresh/depleted) that advect to
  jobs along a faded diffusion pull; individual identity cannot be kept in this mode.
- by diff+gas (hybrid): faded diffusion pull baseline with a walk-graph pressure overlay for
  active mines; shares the diffusion density pools and companion wallets.
- by gas (pressure): pure walk-graph delivered-value pulls for both jobs and settlement rest,
  bounded per-worker bids, terrain-weighted walking fresh depletion and a conserved
  fresh + depleted pool matching resident population; density field with companion wallets.

## money

One money kernel (conserved gold, owners, banks, credit notes, ledgers) runs under every
combination — money is not a selector. Where wallets travel follows the workers selector:
particle workers carry their gold and notes; diffusion workers advect them as companions on
the workforce fields. Facility sales bill on consumption when items move by diffusion and at
parcel admission when items move by particles.

## what this replaces in the game

- economy engine selector Diffusion / A · Catchment / B · Queue / Sites: Catchment and Queue
  retire (Queue intake becomes an attribute of a factory or town, not an engine), Sites
  becomes the road-graph price mode.
- workforce selector Residents / Fluid field: Residents retires; Fluid field becomes the
  diffusion-workers mode (upgraded with companion wallets).
- the bare gold money engine (no owners/banks): archived; the shared kernel serves both
  prototypes' rule sets in the game.
