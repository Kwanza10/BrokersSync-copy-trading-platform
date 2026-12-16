# Indicators

Current: **`bias-reversal-breakouts.pine`** ("BIAS, REVERSAL BREAKOUTS", Pine v6), saved as the user pasted it, plus one change:
the single-dot / double-dot alerts and the dots on the chart now share the same fire flags (`fireDotUp/Dn`, `fireRevUp/Dn`).

Archived: `archive/bias-breakouts-tdi-buy-sell.pine`, the earlier version with the TDI BUY / SELL and LS signals.
**The current script has no BUY / SELL and no LS.** Its signals are the pullback dot, the true-reversal double dot, the pullback triangles and the diamond.

## Alerts in the current script
| Alert title | What it is |
|---|---|
| PULLBACK GREEN / RED | the single dot (first dot). Fires when the trigger candle closes. |
| TRUE REVERSAL GREEN / RED | the double dot (a candle closed past the 20 after the single dot). |
| PULLBACK TRIANGLE UP / DOWN | with-trend pullback triangle |
| DIAMOND UP / DOWN | 9/20 mouth open and pulling away from the 200 |
| New Consolidation Box Formed / Broken | range boxes |

TradingView keeps the old script inside every alert. After changing the indicator, delete and recreate its alerts, with trigger **Once per bar close**.

## Sending an alert to the platform
`POST /api/webhook/tradingview` takes `{"token","signal":"BUY|SELL|CLOSE","symbol","size","price","sl","tp"}`.
The signal word comes from YOU in the alert message, so any alert can be mapped to any signal. Example message for TRUE REVERSAL GREEN:
```json
{"token":"YOUR_WEBHOOK_TOKEN","signal":"BUY","symbol":"XAUUSD","size":0.1,"price":{{close}}}
```
- BUY while a SELL is open closes it and opens the buy. BUY while a BUY is open is ignored (retries are harmless). CLOSE closes every open position on the symbol.
- Which alert should mean BUY / SELL / CLOSE is a trading decision. Nothing is mapped by default.
- The indicator has no exit of its own. Use `sl` / `tp`, a CLOSE alert, or the opposite signal.
- Anyone who sees the alert message can see the token.

## Backtesting
`backtest/` ports the OLD TDI BUY / SELL signal only. It has **not** been ported for the new reversal-dot logic, and it has not been run on real gold data yet.
