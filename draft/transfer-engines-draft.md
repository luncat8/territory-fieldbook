after done B2 prototypes we found good approaches:

price (demand) transfer:
- by diffusion (default)
- by road graph (currently it named as 'sites' engine)
in particle engine price (demand) spread from sources of items: facilities with depots who consume resources. items moving by gradient.
mines and piles of items make decrement (anti-demand) of price map.


items transfer:
- by diffusion - cell engine (default)
- by particles - particle transfer engine

workers transfer: (separate selector, can use any combinations of engines)
- by particles - as in particle transfer engine (default)
- by diffusion - cell engine (cant keep identity) - probably this also need money diffusion transfer an separate field (agent told 'gradient *advection* of the coin field up the ask gradient' - but i am  not sure)
