# BTC Ledger — Strategy

## The game

Start with 1 BTC of paper money, trade ETH, SOL and RAY quoted in BTC on
15-minute candles, 0.3% fee per trade, every trade 20–100% of total holdings,
fills at the next candle's open. Score = final BTC × (1 − worst drawdown).
Holding only BTC scores exactly 1.0 but takes no prize (at least one filled
trade is required). So the bot must beat 1.0 **and** keep its drawdown small:
a 5% gain with a 5% drawdown scores ~1.0, i.e. nothing.

## What the practice window taught us

On the practice window (1–4 Dec 2026) all three assets were flat for two
days, then rallied +9–11% together on day 3. Two lessons:

1. **Chop is expensive.** A plain one-candle momentum bot trades ~440 times
   in 288 steps and scores ~0.62 — the 0.6% round-trip fee eats it alive.
   An EMA-crossover trend bot does little better (~1.00): it enters late,
   exits late, and whipsaws through the rally's pullbacks.
2. **Real moves are market-wide breakouts.** The day-3 rally showed up as
   all three assets breaking their 8-hour highs together, with strong 6-hour
   momentum. False breakouts in chop are marginal (new high by <0.3%) and
   usually single-asset.

## The strategy

The bot sits in cash (BTC) most of the time and only buys on a **confirmed
multi-asset breakout**:

- **Entry.** For an asset, when its close breaks above the highest close of
  the previous 32 candles (8 hours) by more than 0.3%, **and** its 24-candle
  (6-hour) return exceeds 1%, **and** at least 2 of the 3 assets are breaking
  out at the same time, buy 30% of total holdings. Total exposure is capped
  at 90% (a small internal ledger replicates the engine's exact integer
  math — balances, positions, pending fills, fees — so the cap is enforced
  on the same numbers the engine uses).
- **Exit.** Once in a position, sell 100% when either the close falls more
  than 2.5% below the highest close since entry (trailing stop) or the close
  breaks below the lowest close of the previous 24 candles. No pyramiding:
  one entry per asset per trend.
- **Eligibility fallback.** If no trade has filled by step 240 (12 hours
  left), buy 20% of the asset with the best 24-candle momentum. This only
  exists to satisfy the minimum-one-trade bar in a flat final window; an
  eligible score of ~0.99 ranks above an ineligible 1.0.
- **Everything else is a hold.** No trades in chop, no trades on weak or
  single-asset signals, no trades against the trend. The bot never shorts
  (it cannot) — in a down market it simply stays in BTC.

## Why this should survive the final window

The rules are deliberately regime-agnostic: no fitted price levels, no
day-of-week effects, no parameters tuned to one rally. The entry filter was
checked on the practice window plus synthetic regimes built from it — flat
chop, an inverted (down) market, and smooth low-noise trends — and it stays
near 1.0 in bad regimes (worst ~0.985) while capturing ~1.03–1.05 when a
real multi-hour rally appears. The trailing stop bounds the loss on any
single trend reversal to roughly 2.5% of the exposed capital, and the 90%
exposure cap bounds gap risk.

## Practice result (grade-local, kit's frozen practice window)

Score **1.0360** (final BTC 1.0490, worst drawdown 1.67%, 4 trades) versus
hold 1.0000 and the kit's momentum baseline ~0.62.
