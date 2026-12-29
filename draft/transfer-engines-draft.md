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



## no target buyer

bulk items has no target buyer, anyone can buy them. in particle engine according to draft items only track seller and initial price and price change due transportation and time to be possible finally subtract and calculate what seller finally got. in cell engine all even more simple


#### transportation speed map

so i.e. diffusion of products amount over swamp will be slower

##### transport company

map has end price of item by design as price fade during time. who receive this money? this is open question. transport company single on whole map who live in towns and facilities and receive cost.
next possible to make few transport companies to faction of player or be managed by player himself as his business. but need to think how companies compete: divide map by zones according to influence or use additional layer (cell engine) or particles properties (in case of particle-based item movement engine).


