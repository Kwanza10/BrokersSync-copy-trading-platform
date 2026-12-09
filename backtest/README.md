# Indicator backtester

Backtests the BUY / SELL signal of the "BIAS BREAKOUTS" Pine v6 indicator (TDI ribbon flip, then a candle through the 9 and 20 EMAs).

```bash
node backtest/run.js data/XAUUSD_5m.csv --spread 0.3 --lots 0.1 --balance 10000 --json result.json
```

CSV needs time, open, high, low, close columns (TradingView, MT4/MT5 and most broker exports work).

## What it does
- `signals.js` is a line-by-line port of the indicator's BUY / SELL block (`ta.js` matches Pine's ema / sma / rma / rsi / atr seeding).
- The indicator has no exit, so `run.js` tries a set of exit rules (reverse on opposite signal, ATR stops, R targets).
- The exit rule is chosen on the first 60% of the data only. The last 40% is the honest test.
- The marketplace listing it prints uses the out-of-sample numbers only.

## Fill assumptions (conservative on purpose)
Signal known at candle close, entry at next open. Spread charged on every trade. Stop assumed to hit before target when both fit in one candle. Gaps fill at the open.

## Not covered
- The LS (sweep then CHoCH) signal. It is alert-only in the indicator.
- Swap, slippage beyond the spread, and broker session gaps.
- Pine runs on TradingView's own data. Small differences from the broker feed are normal.
