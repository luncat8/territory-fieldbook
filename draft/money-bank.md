
### 4.4 money

to make more easy exchange and save capital - big towns make money. money has cost as long as someone accept this money in exchange for resource or work. all prices comes from resources and work demand and availability now.

### price_model_b : diffusion propagation as demand from buyer

- in this model dont need separate demand. but replace demand gradient with price gradient
- if factory lack of resource and sell price of product is very high in place where factory located - factory adjust buy price of resource (that is demand price)
- price demand depleted while diffusion on map, similar was as demand was - to emulate transportation cost


### money source

it is not good to allow towns just emit some strict number of money.
i think:

### universal gold money (implement now)

for now better use gold as universal money:
mine gold, some gold amount pre-exist in towns. some starting price level to start from some point, next prices can be any and not limited.


### faction's emitted money (write md plan for future work) and influence

optionally in settings checkbox for faction's money

player influence -> towns become faction of player
faction can emit money and set desired price of gold for their money and exchange rate and use it to buy/sell money exactly same mechanics as other items. so money cost also not limited and can be any as anyone want it.

open question: how forest pay for CO2 :)

## bank

If interbank clearing is picked: what should a bank do with another bank's notes that it holds?

Spend as payments - looks interesting. "Net clearing, rest in gold" - as rescue variant. The main point is that economic growth dynamics matter most at this stage, and they determine how paper money acquires value: who is willing to accept it, and at what exchange rate, in exchange for their goods instead of gold (if there is no gold). The alternative for facility owners would simply be to lower the gold price so there is enough of it. This is a complication. We have no central issuer, and each bank can print its own money. The question is how to get that money into circulation and how to make borrowers want to take loans in money rather than in gold. I propose that banks initially issue paper money at zero percent interest to launch it into circulation. think what is good.



for now (until faction influence implemented better) - Banks keep no service area and lend to every firm (geography does not gate lending).

bank owner
good to have few bank strategies (character of owner) to compare what woks better and to allow firms choose what they prefer but to not mirror same bank behavior
Each bank runs one of three fixed lender characters — bold / steady / cautious — differing in rate and working-capital cover (term/grace/min stay global so the comparison isolates those two axes).

Each owner carries a stable bankSlot choosing its bank (replacing the old (o & 1) parity mirror); owners are split across issuers at creation.

It's acceptable if most paper money becomes useless and firms drop to one bank — that's an outcome of the comparison.

bank economy bootstraps AND similar conditions need separate behavior and do not judge banks on this stage same as in working economy stage.