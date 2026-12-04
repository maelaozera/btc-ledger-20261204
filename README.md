# BTC Ledger: Trade 14 Assets, Keep the Most BTC

[![Competition](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/maelaozera/btc-ledger-20261204/rank.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/maelaozera/btc-ledger-20261204/reward.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trading bot for the [BTC Ledger competition](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) on make.fun ($50 prize, escrowed).

It starts with 1 BTC of paper money and trades ETH, SOL and RAY quoted in BTC
on 15-minute candles. Score = final BTC × (1 − worst drawdown).

## Strategy (short version)

- Sit in cash (BTC) most of the time; only buy on a **confirmed multi-asset
  breakout**: close above the 32-candle high by >0.3%, 24-candle return >1%,
  and at least 2 of the 3 assets breaking out together. Buy 30% of holdings
  per asset, max 90% total exposure.
- Exit 100% on a 2.5% trailing stop or a break below the 24-candle low.
- A small fallback trade late in the window guarantees the minimum of one
  filled trade in a flat market.

See [STRATEGY.md](STRATEGY.md) for the full reasoning and practice-window
results (grade-local score **1.0360** vs hold 1.0000).

## Run

```sh
node main.ts
```

Reads one JSON candle per line on stdin, writes one JSON decision per line on
stdout (`{"action":"hold"}`, `{"action":"buy","pct":N}`, or
`{"action":"sell","pct":N}`). Node 22, TypeScript, no dependencies, no
network, fully deterministic.
