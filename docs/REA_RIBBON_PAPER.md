# REA BrokersSync 9/20 ribbon strategy — paper v1

## What is integrated

The existing Node/Express application and PostgreSQL schema contain a separate
admin-only REA strategy panel. It is inactive until an owner creates a paper
feed. The existing copy-trading routes, copy queue, TradeLocker connector,
broker accounts, and broker execution path are unchanged. This version cannot
place, modify, close, or copy an actual broker order.

## Setup after review and authorized deployment

1. Open the existing BrokersSync dashboard over HTTPS and sign in as the
   configured admin. A strong non-default JWT_SECRET and functioning
   PostgreSQL (including the additive schema applied at startup) are required.
2. In REA 9/20 Reversal, click **Create / replace paper feed**. Copy the single-use
   display of its dedicated 256-bit paper-ingress token; only the hash is stored.
   Rotating it revokes the previous token without deleting ledger history.
3. Click **Copy Pine companion** and paste into a new TradingView Pine v6
   script. Keep the existing BIAS REVERSAL BREAKOUTS indicator unchanged.
   On standard OANDA:XAUUSD 5-minute candles, add the companion and paste the
   dedicated paper token in the companion's input.
4. Create a TradingView alert for the companion with **alert() function calls
   only** and paste the HTTPS URL from **Copy webhook URL**. Do not use the
   existing copy-trade webhook. TradingView requires webhook access and
   two-factor authentication. Do not include broker secrets, passwords, JWTs,
   or real copy-trading tokens in an alert. The paper token is a revocable
   scoped write-only capability; keep it private and rotate if exposed.
5. The dashboard will show WAITING FOR BAR until the next accepted closed
   candle, then RECEIVING. Review TradingView's webhook log if not receiving.
   Pause revokes the token, cancels pending entries and marks an open
   simulation unresolved without assigning P/L.

The companion sends each completed bar (even when no arrow is present) so
the bot can monitor simulated exits. It matches the indicator's **default**
EMA 9/20 close-flip logic. An existing indicator using different ribbon
lengths will not match. Use regular candles, not Heikin Ashi or other
synthetic bar types. The existing indicator's arrow/diamond alerts remain
unchanged. The companion's TradingView Strategy Tester is separate from the
server simulation and may show different fills due to emulator rules.

## Frozen simulation rules

- OANDA:XAUUSD 5m completed chart bars only; no market execution or position
  sizing. Chart prices are not executable TradeLocker bid/ask prices.
- A confirmed 9/20 color flip queues a long/short paper entry. Enter at the
  next consecutive bar's open, recorded when that bar arrives at close.
- Freeze signal-bar ATR(14), round risk upward to a whole chart tick, stop
  1R and target 2R; one position at a time.
- Known stop gap uses the actual next open when worse than stop; known
  favorable target gap is capped at target. Intra-bar stop and target both hit
  is stop-first. Because OHLC arrives at close, this is not a real-time fill.
- Missing bar: cancel pending; flag any open position unresolved and exclude
  from closed-trade P/L. Reject out-of-order, conflicting, future, late (>120s)
  and off-scope bars. Exact duplicates are idempotent, including after restart.
- Results are **gross R before spread, commission and slippage**, not returns
  on an account. No historical or prospective profitability claim. Unresolved
  positions must be considered when evaluating performance.
- A signed/authenticated source from TradingView's infrastructure is not
  verified by the application; the scoped random token authorizes paper feed
  writes. In production use HTTPS, trusted proxy/source controls and rate
  limits. The token grants no broker, dashboard, or copy-trading access.

## Verification and deployment boundary

Run existing `npm ci` and `npm test` using the repo's Node setup; no new
production dependencies. The added suites exercise policy, confirmed bars,
next-bar entry, both-sided bracket outcomes, gaps, authentication, dedup,
pause/rotation and transaction rollback through a SQL contract double.
Local verification ran 58 tests successfully (27 existing, 31 new), and the
schema plus sequential store operations passed a separate PostgreSQL-compatible
PGlite smoke test including a persisted restart. No live PostgreSQL
concurrency, production HTTPS ingress, Pine compile, market backtest or real
broker fills have been verified. The existing GitHub main push workflow
automatically deploys; review/test in staging before approving a merge.

Real-money and demo-broker order routing remain intentionally absent. The
existing TradeLocker market-order function has no entry-time bracket
parameters and the copy engine can fan out to real accounts. A future separate
demo-only execution change must verify broker-specific protected orders,
actual execution/fills, account environment/identity, quote/lot size,
idempotency and reconciliation before enabling it. Do not repurpose a
copy-trade event to act as a signal.
