# token-radar-01-v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/naylafeb/token-radar-01-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/naylafeb/token-radar-01-v2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar — what a pre-token protocol's token would be worth if it issued today, and how to farm it. 226 rows (all 40 watchlist protocols plus every rankable pre-token protocol below the $50M floor), each with an implied value, a launch score, a composite score and a six-step farm plan. Model `radar-2`: implied value = TVL × category tier (0.30/0.20/0.12/0.15) × growth × maturity; launch score L is a SCORE, never a probability; the allocation chance is unknowable from the snapshot and is never estimated, only ranged. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

The program reads the sealed snapshot, writes the ranked board to `out/board.json`, the dashboard data to `out/data.js`, copies `dashboard/` and `screenshots/` to `out/`, and writes `out/dossier.json`. Node 22, standard library only, no dependencies. Two runs are byte-identical.

## How it works

- **Selection**: every watchlist protocol, plus every rankable pre-token protocol below the $50M floor (pre-token = symbol, gecko_id and mcap all null; rankable = pre-token, not a CEX, name not version-marked). No TVL cut at the bottom.
- **Valuation**: `implied_value_usd = TVL × M_cat × growth_mult × maturity_mult`, with growth re-centred on the week's median −8.23% and maturity in [0.80, 1.00]. Uncertainty as multiplicative intervals [÷2,×2] (high/mid tiers) / [÷3,×3] (low/default), widened ×1.5 when age is unknown.
- **Ranking**: published rank follows implied value; the composite score S = 0.25L + 0.25V + 0.20U + 0.10C + 0.10F + 0.10R orders ties, sets the dashboard's default sort and the farm priority.
- **Farm plans**: six steps per row — wallet hygiene, the category's action, weekly actions, the hold, claim/check, a farm log — with capital by TVL band ($25–$250), hold by age (30/45/60 days) and gas ranges by chain family (assumptions, labelled as such).
- **Live tokens**: the top 24 token-bearing protocols by market cap, excluding CEXs, shown separately from the ranked pre-token board.

See `research/` in the companion notes for the full derivations (model, valuation, ranking, farming, validation). The dashboard's "How this radar works" panel states every assumption A1–A14 and the model's limits.

---

<sub>Entered on [make.fun](https://make.fun/?ref=nxwnbx2d&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
