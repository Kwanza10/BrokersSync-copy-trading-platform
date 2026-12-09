// Trade simulator. One position at a time. All prices are in instrument points (for gold, 1.0 = $1 per ounce).
//
// Fill rules (deliberately conservative so the result is not flattered):
//  - A signal is known at the CLOSE of candle i, so the trade is entered at the OPEN of candle i+1.
//  - `spread` is the full round-trip cost in points; half is paid on entry, half on exit.
//  - If the stop and the target both fit inside one candle, the STOP is assumed to hit first.
//  - If a candle opens beyond the stop, the fill is at the open (gap), not at the stop price.
const { atr } = require('./ta');

const DEFAULT_CFG = {
  spread: 0.30,         // points, round trip
  slAtr: 0,             // stop distance as a multiple of ATR(14) at entry. 0 = no stop
  tpR: 0,               // target as a multiple of the stop distance. 0 = no target (needs slAtr > 0)
  exitOnOpposite: true, // close (and reverse) when the opposite signal prints
  maxBars: 0,           // time stop, 0 = off
  atrLen: 14
};

function simulate(candles, signals, cfgIn = {}) {
  const cfg = { ...DEFAULT_CFG, ...cfgIn };
  if (!cfg.exitOnOpposite && !cfg.slAtr && !cfg.maxBars) {
    throw new Error('Config has no way to exit a trade (need exitOnOpposite, slAtr or maxBars).');
  }
  const n = candles.length;
  const a = atr(candles.map(c => c.high), candles.map(c => c.low), candles.map(c => c.close), cfg.atrLen);
  const half = cfg.spread / 2;
  const trades = [];
  let pos = null;           // { dir, entry, entryIdx, sl, tp, risk }
  let pendingExit = false;
  let pendingDir = 0;

  const close = (i, price, reason) => {
    const exitPx = pos.dir === 1 ? price - half : price + half;
    const pts = (exitPx - pos.entry) * pos.dir;
    trades.push({
      dir: pos.dir, entryTime: candles[pos.entryIdx].time, exitTime: candles[i].time,
      entry: pos.entry, exit: exitPx, points: pts,
      r: pos.risk ? pts / pos.risk : null, bars: i - pos.entryIdx, reason
    });
    pos = null;
  };

  for (let i = 0; i < n; i++) {
    const c = candles[i];

    if (pos && pendingExit) { close(i, c.open, 'opposite signal'); }
    pendingExit = false;

    if (!pos && pendingDir !== 0 && !Number.isNaN(a[i - 1])) {
      const dir = pendingDir;
      const mid = c.open;
      const risk = cfg.slAtr ? cfg.slAtr * a[i - 1] : 0;   // ATR known at the signal candle's close
      pos = {
        dir, entryIdx: i, entry: dir === 1 ? mid + half : mid - half, risk,
        sl: risk ? mid - dir * risk : null,
        tp: risk && cfg.tpR ? mid + dir * risk * cfg.tpR : null
      };
    }
    pendingDir = 0;

    if (pos) {
      if (pos.sl !== null) {
        const slHit = pos.dir === 1 ? c.low <= pos.sl : c.high >= pos.sl;
        if (slHit) {
          const gap = pos.dir === 1 ? c.open < pos.sl : c.open > pos.sl;
          close(i, gap ? c.open : pos.sl, 'stop');
        }
      }
      if (pos && pos.tp !== null) {
        const tpHit = pos.dir === 1 ? c.high >= pos.tp : c.low <= pos.tp;
        if (tpHit) close(i, pos.dir === 1 ? Math.max(pos.tp, c.open) : Math.min(pos.tp, c.open), 'target');
      }
      if (pos && cfg.maxBars && i - pos.entryIdx >= cfg.maxBars) close(i, c.close, 'time stop');
    }

    const sig = signals.buy[i] ? 1 : signals.sell[i] ? -1 : 0;
    if (sig !== 0) {
      if (pos && pos.dir !== sig && cfg.exitOnOpposite) { pendingExit = true; pendingDir = sig; }
      else if (!pos) { pendingDir = sig; }
    }
  }
  if (pos) close(n - 1, candles[n - 1].close, 'end of data');
  return trades;
}

// contractSize: ounces per 1.0 lot (gold = 100). Returns marketplace-style numbers plus detail.
function summarize(trades, { balance = 10000, lots = 0.1, contractSize = 100 } = {}) {
  const usdPerPoint = lots * contractSize;
  const pnl = trades.map(t => t.points * usdPerPoint);
  const wins = pnl.filter(v => v > 0), losses = pnl.filter(v => v <= 0);
  const grossWin = wins.reduce((s, v) => s + v, 0);
  const grossLoss = -losses.reduce((s, v) => s + v, 0);

  let eq = balance, peak = balance, maxDD = 0, maxDDpct = 0, streak = 0, worstStreak = 0;
  const monthly = new Map();
  trades.forEach((t, k) => {
    eq += pnl[k];
    peak = Math.max(peak, eq);
    maxDD = Math.max(maxDD, peak - eq);
    maxDDpct = Math.max(maxDDpct, (peak - eq) / peak * 100);
    streak = pnl[k] <= 0 ? streak + 1 : 0;
    worstStreak = Math.max(worstStreak, streak);
    const key = new Date(t.exitTime * 1000).toISOString().slice(0, 7);
    monthly.set(key, (monthly.get(key) || 0) + pnl[k]);
  });
  const monthRets = [...monthly.values()].map(v => v / balance * 100);
  const rs = trades.map(t => t.r).filter(v => v !== null);
  const avg = arr => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0);

  return {
    trades: trades.length,
    winRate: trades.length ? wins.length / trades.length * 100 : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : 0),
    netPoints: trades.reduce((s, t) => s + t.points, 0),
    netUsd: pnl.reduce((s, v) => s + v, 0),
    avgPoints: avg(trades.map(t => t.points)),
    expectancyR: rs.length ? avg(rs) : null,
    maxDrawdownUsd: maxDD,
    maxDrawdownPct: maxDDpct,
    monthlyReturnPct: avg(monthRets),
    profitableMonthsPct: monthRets.length ? monthRets.filter(v => v > 0).length / monthRets.length * 100 : 0,
    months: monthRets.length,
    worstLosingStreak: worstStreak,
    longTrades: trades.filter(t => t.dir === 1).length,
    shortTrades: trades.filter(t => t.dir === -1).length
  };
}

module.exports = { simulate, summarize, DEFAULT_CFG };
