---
name: "indicator"
description: "Build, edit and debug the user's TradingView Pine Script v6 gold indicator BIAS BREAKOUTS (bias panel, TDI + 9/20 BUY/SELL, LS sweep-then-CHoCH, reversal dots, consolidation boxes with delta volume, FVG, SP/RS, Bayesian trend, alerts). Use for any indicator, panel, BUY/SELL, alert or Pine Script request."
---

# Indicator (BIAS BREAKOUTS)

The user trades gold on TradingView and is building a copy-trading app (project: BrokersSync, repo kwanza10/brokerssync-copy-trading-platform). The current script lives in the repo at `indicators/bias-breakouts.pine`. Backtester: `backtest/`. TradingView receiver: `POST /api/webhook/tradingview` (see `indicators/README.md`).

## How to work with this user

- Explain like the reader is 10 years old: short sentences, plain words, a tiny analogy when it helps. Keep tables and bullets for scanning, not jargon.
- They are in Pacific time and often check results on a phone. Give times in Pacific when talking about sessions.
- Ask before building only if the request is truly ambiguous. Otherwise make the most sensible reading, say which reading you took in one line, and offer a one-sentence way to change it.
- Update only what they asked for. When they say "don't change the chart" or "only the Signal", touch nothing else, and say what stayed the same.
- For each update on this skill itself, show the proposed change and get a yes first.
- The user's latest script is the truth. When the skill and the script disagree, fix the skill first. This already happened once: the skill described an older Gold Helper script (pullback BUY/SELL, X and Signal columns, premarket add-on) after the user had moved to the script below.
- Be honest that Pine Script cannot be run in this workspace. Say "I haven't run it in TradingView, please test it" every time, and ask for a screenshot of any red error.
- The Bias Panel is the only table on the chart. No extra tables.
- Compare screenshots cell by cell before deciding what is wrong.

## Workflow for any change

1. Get the current script (the user pastes it, or read `indicators/bias-breakouts.pine`). Work on their latest version.
2. Edit in place with small precise edits. Do not rewrite the whole script for a small request.
3. Re-read touched lines for the Pine v6 pitfalls below.
4. Deliver the .pine file. Mention the file name once.
5. Finish with: what changed, what did not change, 3-step load instructions (select all and delete in the Pine Editor, paste, Save, then Update on chart), and a reminder to delete and recreate old alerts (TradingView keeps the old code inside each alert). Say when no alert changed.

Loading tips: select all and delete before pasting or the script ends up twice (CE10095). After updating, check the legend for a second copy. If lines float away from candles, use the three-dot menu, "Pin to scale".

## What the indicator contains (panel build 2026-12-04 v29)

Overlay, max 500 labels / boxes / lines, max_bars_back 5000.

- **EMA 9** and **EMA 200**, green when close is above, red when below.
- **Ribbon ("20")**: Heikin Ashi candles built by hand, each smoothed by the MA type (default EMA, period 20, `ma_type` switchable). `rib20 = f_ma_v(close)` is the plain 20 used in BUY/SELL. `ma_ha_o` / `ma_ha_c` is the HA ribbon drawn on the chart.
- **Bias Panel**: rows 2m, 5m, 15m, 1H, 4H. Columns **TF, 20, 200, DIR, BOX, REVERSAL**. (There is no X column, no Signal column and no LQ column in this version.)
  - 20: ribbon bull or bear. 200: close above or below EMA 200, shown lighter when the candle touches the 200 (too close to call; there is no hand-built estimate any more). DIR: direction of the current candle, live. BOX: consolidation box on that timeframe, NEW or BOX n (candles since it formed). REVERSAL: last reversal dot, arrow up or down.
  - Rows come from `f_signals()` returning `[_brib, _b200, _dir]`, `f_cons()`, `f_revS()`, each through `request.security(..., barmerge.gaps_off, barmerge.lookahead_off)`.
- **FVG boxes**, **SP / RS boxes** (pivot lookback 5), both extend right until price closes through.
- **Consolidation zones**: price stays inside a range of `rangeBars` (20) candles that is at most `rangeATR` (4) x ATR tall. Box stays until broken (Close Break or Wick Break). Shows the last 3. Right end tinted by a breakout lean (`f_upPct` mixes timeframe trend, nearby levels and break history; `f_emaLean`).
- **Delta volume** inside boxes (horizontal or vertical, optional 3D), counted on lower-timeframe candles (`request.security_lower_tf`). Needs volume.
- **Bayesian trend** (`f_bayes`): ChartPrime-style posterior; optional candle colours (off by default). Not part of any signal.
- **LS labels**, **reversal dots**, **BUY / SELL**: next sections.
- **Clean mode** hides LS, FVG, SP/RS and range boxes. Panel, EMAs, ribbon and alerts stay.

## BUY / SELL (the ONLY buy / sell signal)

TDI is rebuilt inside the script: `tdiRsi = rsi(close,13)`, green = sma(rsi,2), red = sma(rsi,7), gold = sma(rsi,34).

- `tdiFlipUp = crossover(green, red) and green < gold and red < gold`. `tdiFlipDn = crossunder(green, red) and green > gold and red > gold`.
- Band = between EMA 9 and the plain 20. `bsSweep` = low <= band low and high >= band high.
- `bsCrossUp = (close > bandHi and low <= bandHi) or (bsSweep and close >= bandLo)`. `bsCrossDn` is the mirror.
- A flip arms its side. `bsWin` (default 4, max 5, group "BUY / SELL") = how many candles the crossing candle may come after the flip. 0 = same candle.
- `stBuy = bsUpArmed and bsUpAge <= bsWin and bsCrossUp`. Firing clears the arm, so one BUY per flip. An old flip expires when age > bsWin.
- Labels and alerts share this one setting. Alerts: "BUY (same as the BUY label on the chart)" and "SELL (...)", both gated by `barstate.isconfirmed`.
- There is NO exit signal in the script. Exits are decided elsewhere (backtester configs, platform stop-and-reverse, or alert `sl` / `tp`).

## LS (sweep, then CHoCH) - stricter than the old LQ

Inputs group "Liquidity": `showLQ`, `chochWindow` (20), `lqLookback` (5). Alerts only fire with `emaApart` (EMA 9 at least 0.25 x ATR from the 20).

1. Swings from `ta.pivothigh / pivotlow` (lookback each side). Sweep: `high > swH and close < swH` (or the low mirror). A level is spent when swept or closed through.
2. At the sweep, remember the CHoCH level (last opposite swing) and whether the sweep candle was already in the trend direction (`bearOff` / `bullOff`).
3. After the sweep, before CHoCH, BOTH must be seen: a candle in the new direction (`colBear` = HA ribbon bearish and close < EMA 9; `colBull` mirror), and a same-direction FVG (`bearFvgNow` / `bullFvgNow`).
4. `chochDown = ... and bearColSeen and bearFvgSeen and close < bearLvl` (mirror for up). Waiting sweep is dropped when used, when price closes past the sweep extreme, or after `chochWindow` bars.
5. Label "LS" (lime under, red over) shares one label with BUY / SELL on the same candle. Alerts: "LS UP ..." and "LS DOWN ...".

## Reversal dots

`f_rev()`: price runs away from EMA 9, the extreme is remembered, and the first candle that turns back fires. Needs the extreme at least `revStretch` (1.5) x ATR from the 9, a candle in the turning direction that also closes beyond the previous close, and `barstate.isconfirmed`. The dot is drawn on the run's lowest low / highest high, pushed beyond any BUY / SELL / LS label using stored line counts. One dot per run. Green = buy from the bottom, red = sell from the top. No alert.

## Alerts in this script

New Consolidation Box Formed, Consolidation Box Broken, LS UP, LS DOWN, BUY, SELL. No EXIT alerts, no X alerts. Only `alertcondition` on the chart timeframe fires.

## Backtesting and the platform

- `node backtest/run.js <candles.csv>` ports the BUY / SELL block exactly (TradingView-style EMA / SMA / RMA / RSI / ATR), enters at the next open, charges spread, assumes the stop hits first, picks the exit rule on the first 60% of data and reports the last 40%. If out-of-sample profit factor is not above 1.1 with 30+ trades, do not list the strategy.
- It does not test LS, reversal dots or boxes.
- As of the last session no real gold CSV had been run. Never quote results that were not run.
- `POST /api/webhook/tradingview` takes `{"token","signal":"BUY|SELL|CLOSE","symbol","size","price","sl","tp"}`. BUY while short closes then opens (stop and reverse). Same side already open is ignored.

## Pine Script v6 pitfalls seen in this project

- `for i = a to b by -1` is an error in v6. Write `for i = a to 0`.
- v6 bool values cannot be na. Check `na()` only on numbers.
- A tuple returned from a function can go through request.security. Adding a column means adding to the tuple and every destructuring line (2m, 5m, 15m, 60, 240).
- Keep `var` state inside the shared function so each timeframe has its own copy.
- Cap boxes and labels with `max_*_count` (500 used).
- alertcondition titles are fixed text; toggles go inside the condition.
- Pivots confirm late by their lookback; do not draw anything that depends on future bars without offset handling.
- `ta.barssince` can return na; wrap in `nz(..., 999)`.
- request.security_lower_tf has a bar limit (`lowerTFLimit`); the script guards delta volume with it.
- Drawings and arrays rebuilt on `barstate.islast` must delete the old ones first.

## Suggested next improvements (offer, do not apply without a yes)

An exit rule (the 9 crossing back through the 20, or ATR stop and target) as its own alert; webhook-ready JSON in the alertcondition messages; a higher-timeframe agreement filter; an LS entry backtest.
