# BIAS BREAKOUTS indicator on BrokersSync

`bias-breakouts.pine` is the TradingView Pine v6 indicator, saved here exactly as pasted (panel build v29).
Its BUY / SELL alerts can drive a master account on the platform through `POST /api/webhook/tradingview`.

## How a signal travels
TradingView alert -> `/api/webhook/tradingview` -> same trade queue the MT bridges use -> copy engine -> followers.

## Set it up (once per master account)
1. Create a master broker account on the platform and copy its **webhook token** (shown once when the account is created).
2. TradingView: add the indicator (paste `bias-breakouts.pine` into the Pine Editor, Save, Add to chart) on your gold chart.
3. Create **two alerts**. Condition = *BIAS BREAKOUTS* then the alert named below. Tick **Webhook URL** and use `https://YOUR-PLATFORM-DOMAIN/api/webhook/tradingview`.
   Trigger: **Once per bar close**. Replace the alert message with:

   BUY alert (condition "BUY (same as the BUY label on the chart)"):
   ```json
   {"token":"YOUR_WEBHOOK_TOKEN","signal":"BUY","symbol":"XAUUSD","size":0.1,"price":{{close}}}
   ```
   SELL alert (condition "SELL (same as the SELL label on the chart)"):
   ```json
   {"token":"YOUR_WEBHOOK_TOKEN","signal":"SELL","symbol":"XAUUSD","size":0.1,"price":{{close}}}
   ```
   Optional fixed stop / target (absolute prices): add `,"sl":2300.5,"tp":2330` before the closing brace.
   A manual exit alert can send `{"token":"...","signal":"CLOSE","symbol":"XAUUSD"}`.
4. `symbol` must match the symbol your master account trades (and your symbol mappings).

## What the platform does with a signal
- BUY while a SELL is open: closes the sell, opens the buy (stop and reverse).
- BUY while a BUY is already open: ignored. This also makes TradingView retries harmless.
- The indicator has **no exit of its own**. Without `sl` / `tp` or a CLOSE alert, a trade stays open until the opposite signal.
- Bad or missing token: 401, nothing happens.

## Before you copy real money
- The backtester (`node backtest/run.js your.csv`) has not yet been run on real gold data. Do that first.
- TradingView alerts keep the old script inside them. After you change the indicator, delete and recreate the alerts.
- Anyone who sees the alert message can see the token. Do not share screenshots of it.
- Only BUY / SELL are wired. The LS alerts, box alerts and reversal dots are not sent to the platform.
