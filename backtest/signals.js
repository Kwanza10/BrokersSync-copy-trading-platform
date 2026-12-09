// Exact port of the BUY / SELL block of the "BIAS BREAKOUTS" Pine v6 indicator.
//
//   BUY  = TDI green line crosses ABOVE red while both are BELOW the gold line (a "flip up"),
//          and within `bsWin` candles a candle closes through the 9 EMA / 20 EMA band (see bsCrossUp).
//   SELL = mirror image.
// Signals are decided on the CLOSE of a candle (the Pine code requires barstate.isconfirmed).
const { ema, sma, rsi } = require('./ta');

const DEFAULTS = {
  emaFastLen: 9,
  ribbonLen: 20,      // ma_type = EMA, ma_period = 20 in the indicator
  tdiRsiLen: 13,
  tdiPriceLen: 2,     // green line
  tdiSigLen: 7,       // red line
  tdiBaseLen: 34,     // gold line
  bsWin: 4
};

function computeSignals(candles, opts = {}) {
  const p = { ...DEFAULTS, ...opts };
  const n = candles.length;
  const close = candles.map(c => c.close);
  const high = candles.map(c => c.high);
  const low = candles.map(c => c.low);

  const ema9 = ema(close, p.emaFastLen);
  const rib20 = ema(close, p.ribbonLen);
  const r = rsi(close, p.tdiRsiLen);
  const green = sma(r, p.tdiPriceLen);
  const red = sma(r, p.tdiSigLen);
  const gold = sma(r, p.tdiBaseLen);

  const buy = new Array(n).fill(false);
  const sell = new Array(n).fill(false);
  let lastFlipUp = -1, lastFlipDn = -1;
  let upArmed = false, dnArmed = false;

  for (let i = 1; i < n; i++) {
    const have = [green[i], red[i], gold[i], green[i - 1], red[i - 1], ema9[i], rib20[i]].every(v => !Number.isNaN(v));
    if (!have) continue;

    // ta.crossover(a,b) = a > b and a[1] <= b[1]
    const flipUp = green[i] > red[i] && green[i - 1] <= red[i - 1] && green[i] < gold[i] && red[i] < gold[i];
    const flipDn = green[i] < red[i] && green[i - 1] >= red[i - 1] && green[i] > gold[i] && red[i] > gold[i];
    if (flipUp) lastFlipUp = i;
    if (flipDn) lastFlipDn = i;
    const upAge = lastFlipUp < 0 ? 999 : i - lastFlipUp;   // nz(ta.barssince(...), 999)
    const dnAge = lastFlipDn < 0 ? 999 : i - lastFlipDn;

    const hi = Math.max(ema9[i], rib20[i]);
    const lo = Math.min(ema9[i], rib20[i]);
    const sweep = low[i] <= lo && high[i] >= hi;
    const crossUp = (close[i] > hi && low[i] <= hi) || (sweep && close[i] >= lo);
    const crossDn = (close[i] < lo && high[i] >= lo) || (sweep && close[i] <= hi);

    if (flipUp) upArmed = true;
    if (flipDn) dnArmed = true;
    const stBuy = upArmed && upAge <= p.bsWin && crossUp;
    const stSell = dnArmed && dnAge <= p.bsWin && crossDn;
    if (stBuy) upArmed = false;
    if (stSell) dnArmed = false;
    if (upAge > p.bsWin) upArmed = false;
    if (dnAge > p.bsWin) dnArmed = false;

    // A candle that is both BUY and SELL is contradictory; take no trade on it.
    if (stBuy && !stSell) buy[i] = true;
    if (stSell && !stBuy) sell[i] = true;
  }
  return { buy, sell };
}

module.exports = { computeSignals, DEFAULTS };
