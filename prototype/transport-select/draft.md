
lets return to prototyping, because need to clarify approaches

implement minimal prototype example to select type and transfer engine (all proposed types). 3x32 cells map, wrap xy,
coal, gold, and two facilities: gold works consumes coal to make gold; a mine consumes gold to make coal.

Keep the live test to the item/price/transport cycle. Let the user drag either facility to a map cell and set its work speed independently from 0 to 2 items/s. Speed changes and movement apply live; button to clean items (and cells) from map.

## price

cell size 1km

transportation cost 0.1/km  (may variable by map). not 10% but 0.1 gold

### settings: buying price

buyer set desired price on map

each 1km (cell size) price decrease -=0.1
price reach seller. if price is ok, seller place items to map
items move by gradient
once items reach buyer he buy

### settings: direct selling price

mine set price 1 (1 gold per 1 coal for example) to map
each 1km (cell size) price increases +=0.1

price reach buyer. if price is ok, buyer set his own increment to make gradient better and items moving to him.
item do not change his price after placement on map
once items reach buyer he buy them if price is ok

## experiment 1

without workers, wages, money

## next

add transport loss map, similar as main game or better, in prototype we need simple 2d noise with 1x...10x loss, i expect all Price solvers can work with it and produce useful price gradient

## experiment 2

without workers, wages,
use gold money (as main game do). think difference from experiment 1 where we exchange gold-coal. write short conclusions.

## experiment 3

with workers transport selection. gold money, without banks and owners to simplify experiment.

# proposed architecture


## 2 maps per resource (price (demand) and amount)
can use diffuse | gas pressure | Dijkstra | telegraph equation | soft-min Bellman, 

items location: in map cells
map: separate price and transport
facility sell items to map (transport company) as 'amount' for the price from cell where facility located. this price is low because stock in cell create gradient. Once facility need items - it bought it from amount map cell for the price from price map cell. difference is automatically in transport company. No bids, no contracts, no spend CPU. items collected from map as 'amount'.

## 1 map of price (demand) and optional road graph

items location: In facility depots only
map: A field used to find buyers, sellers, or market opportunities
facility do not sell and buy from map. it look on prices in cell of buyer and best of sellers and make contract. items amount - what available is store depots. (items do not placed on map). difference between prices goes to transport company.
possible:
- items delivered virtually instantly.
- items delivered by roads graph

## 1 map of price (demand) unified with amount

items location: in map cells
map: combined price and transport
seller instantly got money as place amount on map, amount is same as price and deplete during movement, difference is rot to waste and got transport company, finally buyer got amount for rest of price in his cell 


## particle transport

items location: on map particle
map: A field that guides movement or affects willingness to trade
1 map create price gradient ( can use above mentioned engines like  Dijkstra, gas, etc), items placed on map by producer as it produce it and as price is ok. items as particles move by gradient and may be bought as reach buyer. 

# workers movement and wage

in cell-based worker's transport worker has no purse and individuality. they just work and return to town. wage is problematic, maybe returned to nearest town

in particle transport worker is particle with money, hunger, fresh force (not tired)


# proposed cell solver to make gradient

## diffusion (may be slow movement or reasonable amount)

## gas pressure (compressible liquid)


## Dijkstra / Fast Marching


## Telegraph equation instead of gas: the telegraph equation

You don’t need a fully compressible gas model (Euler/NS)—it’s a heavyweight, finicky, overcomplicated operator. You need a **minimal hyperbolic operator that becomes diffusion at steady state**: the damped wave equation (telegraph / Cattaneo):

```
∂²u/∂t² + γ·∂u/∂t = c²·∇²u + S(x,t)
```

Properties that fit your use case exactly:
- **Front speed = c** cells/sec. An explicit scheme requires `c·dt/dx ≤ 1` for stability, but even with `c = dx/dt`, this gives `c >> √D`—orders of magnitude faster than diffusion.
- **Damping γ** kills the wave over roughly `1/γ`, and the field settles to the solution of `∇²u = -S/c²`—the same result diffusion would produce. So you get both a fast front and a “diffusion-like” steady state.
- **Just 2 buffers** (`u` and `u_prev`), ping-pong, one stencil pass. Much cheaper than gas by a wide margin.
- **Bonus:** `v = (u - u_prev)/dt` gives you a ready-made flow field. You can move agents along `v` while the wave is propagating (better than using `∇u`—it preserves the “away from the source” direction), then along `∇u` at steady state, when `v→0`. Wind, current, drift tendency—all of these can be added as a `w·∇u` term at no extra cost.
- **Great for animation:** you can see the expanding front and watch it fade into a gradient. This is exactly what you want, rather than “a solution in one step.”

This is the same “compressible gas that works better for you,” just without the extra variables (density/momentum/energy) and stability issues.

You don’t need a full gas model. The **telegraph equation** is your sweet spot: gas-like propagation speed, diffusion-like steady state, two buffers, one stencil pass, stable, cheap, and easy to animate. For prices with transport costs, use a wavefront/Bellman–Ford approach if you need honest max-reachability; otherwise, use the telegraph equation. It all fits nicely into a multi-rate architecture, with different update frequencies for different fields.

## Bellman soft-min

An equation in which diffusion and waves are two limits of a single parameter. This is **soft-min (eikonal) propagation**, also known as Bellman iteration with entropic regularization:

```
F(x) ← -1/β · log( Σ_j  w(x,j) · exp( -β · ( F(j) + c(x,j) ) ) )
```

where
- `F` is the field of “convenience/cost/strength” at a point,
- `c(x,j)` is the local cost of traversing a step (terrain type, transport, dead time),
- `w(x,j) = γ · conductance(x,j)` is the attenuation per step (rumor decay, losses),
- `β` is the **mode control**.

A numerically stable version (without overflow):

```glsl
float m = 1e9;
for (j in neighbors) m = min(m, F[j] + c[j]);
float s = 0;
for (j in neighbors) s += w[j] * exp(-beta * (F[j] + c[j] - m));
float Fnew = m - log(s) / beta;
```

What happens as β changes:

- **β → 0**: `Σw=1` gives `Σ w_j(F_j − F_i)`, which, to first order, is exactly the discrete Laplacian → ordinary diffusion, √t. This is your current slow branch.
- **β → ∞**: hard `min` → the field becomes a **shortest-path / arrival-time field**. Information travels one cell per iteration, meaning **linear time**—gas-like speed.
- **Intermediate β**: a smoothed cost field—the gradient exists everywhere and is discontinuous nowhere.

This is exactly what you need, and it’s **one texture, one pass, with no CFL stability constraint** (the scheme is explicit, but monotone and dissipative, so there’s nothing to blow up).
