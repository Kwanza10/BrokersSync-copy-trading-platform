---
name: "indicator"
description: "Build, edit and debug the user's TradingView Pine Script v6 gold indicator BIAS, REVERSAL BREAKOUTS (bias panel, 9/20 reversal dots: single pullback dot and double true-reversal dot, pullback triangles, diamond, consolidation boxes with delta volume, FVG, SP/RS, Bayesian trend, alerts). Use for any indicator, panel, dot, triangle, alert or Pine Script request."
---

# Indicator (BIAS, REVERSAL BREAKOUTS)

The user trades gold on TradingView and is building a copy-trading app (project: BrokersSync, repo kwanza10/brokerssync-copy-trading-platform). The current script is `indicators/bias-reversal-breakouts.pine`. The older TDI BUY / SELL / LS version is in `indicators/archive/`. Platform receiver: `POST /api/webhook/tradingview` (see `indicators/README.md`).

## How to work with this user

- Explain like the reader is 10 years old: short sentences, plain words, a tiny analogy when it helps.
- They are in Pacific time and often check on a phone.
- Ask before building only if the request is truly ambiguous. Otherwise take the most sensible reading, say which in one line, and offer a one-sentence way to change it.
- Update only what they asked for. Say what stayed the same.
- For each update on this skill itself, show the proposed change and get a yes first.
- The user's latest script is the truth. The skill has been wrong twice (Gold Helper, then TDI BUY/SELL, both since removed). Read the pasted script before trusting this file.
- Say "I haven't run it in TradingView, please test it" every time, and ask for a screenshot of any red error.
- The Bias Panel is the only table on the chart.

## Workflow for any change

1. Get the current script (pasted, or `indicators/bias-reversal-breakouts.pine`).
2. Save it verbatim first and commit, then make the edit as its own commit so the diff is small and reviewable.
3. Edit in place with small precise edits. Re-read touched lines for the Pine v6 pitfalls below.
4. Deliver the .pine file.
5. Finish with: what changed, what did not, 3 load steps (select all and delete in the Pine Editor, paste, Save, Update on chart), and a reminder to delete and recreate old alerts (TradingView keeps the old code inside each alert). Alerts: trigger "Once per bar close".

## What the script contains

Overlay, 500 labels / boxes / lines. EMA 9 and EMA 200 (green above, red below). Ribbon "20": hand-built Heikin Ashi smoothed by `ma_type` (EMA 20). `rib20 = f_ma_v(close)` is the plain 20 used by the dots, triangles and diamond.

- **Panel**: rows 2m, 5m, 15m, 1H, 4H. Columns TF, 20, 200, DIR, BOX, REVERSAL. The REVERSAL cell shows: dots only (one dot = single pullback dot, two dots = double dot), `P n` (pullback triangle fired, n closed candles since), `R n` (true reversal confirmed, n candles since). Pullback/true colours use `pbUpCol` / `pbDnCol`. Rows come from `f_signals()` (`[brib, b200, dir]`), `f_cons()` and `f_revS()` (`[last*mag, pbOut, rrOut]`) through `request.security`.
- **Consolidation boxes** with delta volume, FVG boxes, SP / RS boxes, Bayesian trend (candle colours optional): unchanged from before. No signal depends on them.
- **No TDI, no BUY / SELL, no LS, no X column, no premarket levels** in this version.

## Reversal dots (`f_rev()`)

Gap `_g = EMA9 - MA20`. Group "Reversal Dots": `revMode`, `revMinGap` (0.5 x ATR), `revConfirm` (2), `revLight` (3), `revCountMax` (30), `dotsOn`, colours, `dotSizeIn` (huge), `dotGap` (0.7 x ATR). Group "Triangles": `showOldDots` (draw the dots), `with200`, `pbUpCol`, `pbDnCol`.

1. **Single dot = pullback dot.** Default mode "Highest high / lowest low (one dot)": while the 9 is above the 20 (or below) and the gap is not calm, track the highest high (or lowest low) of the move. It fires (`_cDn` / `_cUp`) on the first CLOSED candle that closes below the low (or above the high) of that extreme candle, only if the gap was wide (`_tOk` / `_bOk`) and once per extreme. The dot is painted back on the extreme candle (`dotCBar`, `dotCX`), 1 to 3 candles earlier, offset `dotGap` x ATR. Other mode "Confirmed peak": pivot of |gap|, waits `revConfirm` candles, then paints back.
2. **Double dot = true reversal** (`_rUp` / `_rDn`). After a single dot, the first closed candle that closes past the plain 20 (over it for green, under it for red). Two stacked dots on THAT candle. A new low / high beyond the extreme after the trigger cancels the setup. NOTE: there is no `bar_index > trigger` guard, so if the trigger candle itself already closes past the 20, the single and double dot fire on the same candle.
3. All fire flags include `barstate.isconfirmed`, so nothing repaints.

## Alerts and the dots fire together

`fireDotUp / fireDotDn / fireRevUp / fireRevDn` are ONE set of flags. They drive both the `label.new` calls for the dots and the four `alertcondition`s (PULLBACK GREEN / RED, TRUE REVERSAL GREEN / RED). Never write the alert condition and the label condition separately again. `showOldDots` hides only the picture; alerts do not depend on it.

Other alerts: PULLBACK TRIANGLE UP / DOWN, DIAMOND UP / DOWN, New Consolidation Box Formed / Broken (closed candle).

## Pullback triangle and diamond

- **Triangle** (▲ ▼, `pbTriOn`): every pullback while the ribbon colour holds and (if `with200`) the candle is on the right side of the 200. Price touches the 9 or 20 (or stays armed up to 3 candles clear of the 9), then a same-colour candle closes back over / under the 9. One per pullback (`_pBlk`). Drawn clear of the candle, 9, 20 and ribbon (0.3 x ATR).
- **Diamond** (◆, `diamondOn`, group "Diamond"): 9/20 gap at least `dmGap` x ATR and growing, both on one side of the 200 at least `dmSep` x ATR and growing. Once per cross of the 200 (`dmArmUp / dmArmDn`). Drawn 4 ATR out.

## Backtesting and the platform

- `backtest/` ports only the OLD TDI BUY / SELL signal. It does not test the dots, triangles or diamond. No real gold CSV has been run yet. Never quote results that were not run.
- `POST /api/webhook/tradingview` takes `{"token","signal":"BUY|SELL|CLOSE","symbol","size","price","sl","tp"}`. The signal word is written by the user in the alert message. BUY while short closes then opens; same side already open is ignored.

## Pine Script v6 pitfalls seen in this project

- `for i = a to b by -1` is an error; write `for i = a to 0`.
- v6 bool values cannot be na.
- A tuple returned from a function can go through request.security; adding a value means updating every destructuring line (and the `_` placeholders).
- Keep `var` state inside the shared function so each timeframe has its own copy.
- Cap boxes and labels with `max_*_count` (500).
- alertcondition titles are fixed text; put toggles inside the condition.
- Only `alertcondition` on the chart timeframe fires.
- Pivots confirm late by their lookback.
- `ta.barssince` can return na; wrap in `nz(..., 999)`.
- Anything drawn on `barstate.islast` must delete the old objects first.
- Alert and label must come from the same boolean (see above).

## Suggested next improvements (offer, do not apply without a yes)

A `bar_index > trigger` guard if the user wants the double dot never on the same candle as the single dot. One `alert()` call placed inside the same `if` as each dot ("Any alert() function call") to send JSON for the platform. Port the dot logic into the backtester.
