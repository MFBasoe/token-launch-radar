# token-launch-radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/MFBasoe/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/MFBasoe/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A deterministic token launch radar: it reads one frozen DefiLlama snapshot
(758 protocols, fetched 2026-11-14), ranks the 40 watchlist protocols plus
160 early pre-token protocols below the $50M floor by implied value, and
gives every ranked protocol a concrete six-step farm plan with costs and
times. Live-token protocols are set aside in their own view, shown with
their market caps — never ranked by implied value.

The value model is calibrated from the snapshot itself: the base multiple
is the median market-cap / TVL ratio of the live-token protocols that
report both figures (about 0.2138 on this snapshot), not a hand-picked
number. Implied value is then TVL × that multiple × a clamped growth
multiplier × a maturity multiplier for how long the protocol has run
while recording no token. The dashboard recomputes every row in the page
and says whether it agrees with `board.json`.

A protocol "records no token" when its DefiLlama record carries no market
cap, CoinGecko id or symbol — that is the record, not proof that no token
exists. Implied value is a model, not a promise and not a price.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node ≥ 22.18, standard library only, no network. The program writes
`board.json`, `data.js`, a copy of `dashboard/`, a copy of `screenshots/`
and `dossier.json` (last) under the output directory, and exits 1 if the
board fails any of its own gate checks.

<sub>Entered on [make.fun](https://make.fun/?ref=mper1xdz&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
