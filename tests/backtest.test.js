const test = require('node:test');
const assert = require('node:assert/strict');
const { ema, sma, rma, rsi } = require('../backtest/ta');
const { computeSignals } = require('../backtest/signals');
const { simulate, summarize } = require('../backtest/engine');
const { parseTime } = require('../backtest/csv');

const mk = (rows) => rows.map((r, i) => ({ time: 1700000000 + i * 300, open: r[0], high: r[1], low: r[2], close: r[3] }));
const flat = (px, n) => Array.from({ length: n }, () => [px, px, px, px]);

test('ema seeds from the first value and smooths like Pine', () => {
  const e = ema([10, 20, 30], 3);           // alpha = 0.5
  assert.deepEqual(e, [10, 15, 22.5]);
});

test('sma and rma are NaN until they have enough data; rma starts as an sma', () => {
  assert.ok(Number.isNaN(sma([1, 2, 3], 4)[2]));
  assert.equal(sma([1, 2, 3, 4], 4)[3], 2.5);
  const r = rma([2, 4, 6, 8, 10], 3);
  assert.equal(r[2], 4);                    // sma of 2,4,6
  assert.equal(r[3], (4 * 2 + 8) / 3);
});

test('rsi is 100 on a straight rise and ~0 on a straight fall', () => {
  const up = rsi(Array.from({ length: 30 }, (_, i) => 100 + i), 13);
  const dn = rsi(Array.from({ length: 30 }, (_, i) => 100 - i), 13);
  assert.equal(up[29], 100);
  assert.equal(dn[29], 0);
});

test('no signals on a dead-flat market', () => {
  const s = computeSignals(mk(flat(100, 300)));
  assert.equal(s.buy.some(Boolean), false);
  assert.equal(s.sell.some(Boolean), false);
});

test('signals never fire on the same candle both ways and only on real candles', () => {
  let px = 2000, seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rows = Array.from({ length: 3000 }, () => {
    const o = px, c = px + (rnd() - 0.5) * 4, h = Math.max(o, c) + rnd() * 1.5, l = Math.min(o, c) - rnd() * 1.5;
    px = c; return [o, h, l, c];
  });
  const s = computeSignals(mk(rows));
  assert.ok(s.buy.filter(Boolean).length > 0, 'expected some BUYs on 3000 random candles');
  assert.ok(s.sell.filter(Boolean).length > 0, 'expected some SELLs');
  s.buy.forEach((b, i) => assert.ok(!(b && s.sell[i])));
});

const base = (n) => Array.from({ length: n }, () => [100, 100.5, 99.5, 100]);   // range 1 -> ATR settles at 1

test('engine enters on the next open, pays spread, and exits on the target', () => {
  const candles = mk([...base(20), [100.5, 103, 100.4, 102.5], [102.5, 102.6, 102, 102.2]]);
  const buy = new Array(candles.length).fill(false), sell = [...buy];
  buy[19] = true;                                       // signal on candle 19 close
  const t = simulate(candles, { buy, sell }, { spread: 0.2, slAtr: 1, tpR: 1, exitOnOpposite: false });
  assert.equal(t.length, 1);
  assert.equal(t[0].dir, 1);
  assert.equal(t[0].reason, 'target');
  assert.ok(Math.abs(t[0].entry - 100.6) < 1e-9);       // next open 100.5 + half of 0.2 spread
  assert.ok(Math.abs(t[0].exit - 101.4) < 1e-9);        // target 101.5 minus half spread
  assert.ok(Math.abs(t[0].r - 0.8) < 1e-9);
});

test('engine assumes the stop hits first when stop and target are in one candle', () => {
  const candles = mk([...base(20), [100, 110, 90, 100], [100, 100.5, 99.5, 100]]);
  const buy = new Array(candles.length).fill(false), sell = [...buy];
  buy[19] = true;
  const t = simulate(candles, { buy, sell }, { spread: 0, slAtr: 1, tpR: 1, exitOnOpposite: false });
  assert.equal(t[0].reason, 'stop');
  assert.ok(t[0].points < 0);
});

test('opposite signal closes and reverses at the next open', () => {
  const candles = mk([...base(25)]);
  const buy = new Array(candles.length).fill(false), sell = [...buy];
  buy[19] = true; sell[22] = true;
  const t = simulate(candles, { buy, sell }, { spread: 0, exitOnOpposite: true });
  assert.equal(t.length, 2);
  assert.equal(t[0].dir, 1);
  assert.equal(t[0].reason, 'opposite signal');
  assert.equal(t[1].dir, -1);
  assert.equal(t[1].reason, 'end of data');
});

test('refuses a config that can never exit', () => {
  assert.throws(() => simulate(mk(base(5)), { buy: [], sell: [] }, { exitOnOpposite: false }));
});

test('summarize computes win rate, profit factor and drawdown', () => {
  const trades = [5, -2, 3, -4].map((p, i) => ({ points: p, r: null, dir: 1, bars: 1, exitTime: 1700000000 + i * 86400 }));
  const s = summarize(trades, { balance: 1000, lots: 0.01, contractSize: 100 });   // $1 per point
  assert.equal(s.trades, 4);
  assert.equal(s.winRate, 50);
  assert.equal(s.profitFactor, 8 / 6);
  assert.equal(s.netUsd, 2);
  assert.ok(Math.abs(s.maxDrawdownUsd - 4) < 1e-9);
});

test('csv time parsing handles unix, ISO and MT5 formats', () => {
  assert.equal(parseTime('1700000000'), 1700000000);
  assert.equal(parseTime('1700000000000'), 1700000000);
  assert.equal(parseTime('2023-11-14T22:13:20Z'), 1700000000);
  assert.equal(parseTime('2023.11.14 22:13:20'), 1700000000);
});
