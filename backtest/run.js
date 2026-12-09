#!/usr/bin/env node
// Usage: node backtest/run.js <candles.csv> [--spread 0.3] [--lots 0.1] [--balance 10000] [--split 0.6] [--bsWin 4] [--json out.json]
const fs = require('fs');
const { loadCandles } = require('./csv');
const { computeSignals } = require('./signals');
const { simulate, summarize } = require('./engine');
const { createStrategyListing, getStrategyPerformanceSnapshot } = require('../src/services/strategyMarketplaceService');

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--') && !/^-?\d/.test(a) && args.indexOf(a) === 0);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
if (!file) { console.error('Usage: node backtest/run.js <candles.csv> [options]'); process.exit(1); }

const spread = +opt('spread', 0.3), lots = +opt('lots', 0.1), balance = +opt('balance', 10000);
const split = +opt('split', 0.6), bsWin = +opt('bsWin', 4);
const acct = { balance, lots };

const candles = loadCandles(file);
const iso = t => new Date(t * 1000).toISOString().slice(0, 10);
console.log(`Loaded ${candles.length} candles, ${iso(candles[0].time)} to ${iso(candles[candles.length - 1].time)}`);
if (candles.length < 2000) console.warn('WARNING: fewer than 2000 candles. Results will not mean much.');

const signals = computeSignals(candles, { bsWin });
console.log(`Signals: ${signals.buy.filter(Boolean).length} BUY, ${signals.sell.filter(Boolean).length} SELL`);

const cut = Math.floor(candles.length * split);
const inSample = { c: candles.slice(0, cut), s: { buy: signals.buy.slice(0, cut), sell: signals.sell.slice(0, cut) } };
const outSample = { c: candles.slice(cut), s: { buy: signals.buy.slice(cut), sell: signals.sell.slice(cut) } };

// The indicator only says WHEN to get in. It has no exit, so we test a handful of common exit rules.
const configs = [
  { name: 'Reverse on opposite signal', exitOnOpposite: true },
  { name: 'Reverse + 1.5 ATR stop', exitOnOpposite: true, slAtr: 1.5 },
  { name: 'Reverse + 2 ATR stop', exitOnOpposite: true, slAtr: 2 },
  ...[1, 1.5, 2].flatMap(sl => [1, 1.5, 2].map(r => ({ name: `Stop ${sl} ATR, target ${r}R`, exitOnOpposite: false, slAtr: sl, tpR: r }))),
  { name: 'Stop 1.5 ATR, target 2R, or reverse', exitOnOpposite: true, slAtr: 1.5, tpR: 2 }
].map(c => ({ ...c, spread }));

const fmt = (v, d = 2) => (v === Infinity ? 'inf' : Number(v).toFixed(d));
const row = (name, s) => `${name.padEnd(38)} ${String(s.trades).padStart(5)} ${fmt(s.winRate, 1).padStart(6)}% PF ${fmt(s.profitFactor).padStart(5)} net $${fmt(s.netUsd, 0).padStart(8)} maxDD ${fmt(s.maxDrawdownPct, 1).padStart(5)}%`;

const results = configs.map(cfg => {
  const full = summarize(simulate(candles, signals, cfg), acct);
  const ins = summarize(simulate(inSample.c, inSample.s, cfg), acct);
  const oos = summarize(simulate(outSample.c, outSample.s, cfg), acct);
  return { cfg, full, ins, oos };
});

console.log(`\n=== In-sample (first ${Math.round(split * 100)}%) ===`);
results.forEach(r => console.log(row(r.cfg.name, r.ins)));
console.log(`\n=== Out-of-sample (last ${Math.round((1 - split) * 100)}%, never used to choose anything) ===`);
results.forEach(r => console.log(row(r.cfg.name, r.oos)));

// Choose the exit rule using IN-SAMPLE data only, then report how it did on data it never saw.
const eligible = results.filter(r => r.ins.trades >= 30);
const best = (eligible.length ? eligible : results).sort((a, b) => b.ins.profitFactor - a.ins.profitFactor)[0];
console.log(`\nBest on in-sample: "${best.cfg.name}"`);
console.log('  in-sample :', row('', best.ins).trim());
console.log('  out-sample:', row('', best.oos).trim());
const holds = best.oos.profitFactor > 1.1 && best.oos.trades >= 30;
console.log(holds
  ? '  -> Edge held on unseen data (profit factor above 1.1 with 30+ trades). Still not proof.'
  : '  -> Edge did NOT clearly hold on unseen data. Do not list this strategy yet.');

const o = best.oos;
const listing = createStrategyListing({
  name: 'BIAS BREAKOUTS (XAUUSD)', traderId: 'REPLACE_ME',
  riskLevel: o.maxDrawdownPct >= 15 ? 'high' : o.maxDrawdownPct >= 8 ? 'moderate' : 'low',
  winRate: +o.winRate.toFixed(1), monthlyReturn: +o.monthlyReturnPct.toFixed(2),
  maxDrawdown: +o.maxDrawdownPct.toFixed(2), strategyType: 'intraday', status: 'draft'
});
console.log('\nMarketplace listing (from OUT-OF-SAMPLE numbers):', listing, getStrategyPerformanceSnapshot(listing));

const out = opt('json', null);
if (out) {
  fs.writeFileSync(out, JSON.stringify({
    data: { candles: candles.length, from: iso(candles[0].time), to: iso(candles[candles.length - 1].time) },
    account: acct, spread, bsWin, results, chosen: best.cfg.name, listing
  }, null, 2));
  console.log('Wrote', out);
}
