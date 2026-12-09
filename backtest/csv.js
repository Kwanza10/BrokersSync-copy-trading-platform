// Reads candle CSVs exported from TradingView, MT4/MT5 or most brokers.
// Needs columns for time, open, high, low, close (any order, any case). Optional: volume.
const fs = require('fs');

function parseTime(raw) {
  const s = String(raw).trim().replace(/^"|"$/g, '');
  if (/^\d+(\.\d+)?$/.test(s)) {
    const v = Number(s);
    return v > 1e11 ? Math.floor(v / 1000) : Math.floor(v);        // ms or seconds
  }
  let t = s.replace(/^(\d{4})\.(\d{2})\.(\d{2})/, '$1-$2-$3');       // MT5: 2024.01.02
  t = t.replace(' ', 'T');
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(t)) t += 'Z';                    // no zone given = treat as UTC
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? NaN : Math.floor(ms / 1000);
}

function loadCandles(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new Error('CSV has no data rows.');
  const delim = [',', ';', '\t'].map(d => [d, lines[0].split(d).length]).sort((x, y) => y[1] - x[1])[0][0];
  const head = lines[0].split(delim).map(h => h.trim().toLowerCase().replace(/^"|"$/g, '').replace(/[<>]/g, ''));
  const find = (...names) => head.findIndex(h => names.includes(h));
  const idx = {
    time: find('time', 'date', 'datetime', 'timestamp', 'gmt time', 'local time'),
    open: find('open'), high: find('high'), low: find('low'), close: find('close')
  };
  for (const [k, v] of Object.entries(idx)) {
    if (v < 0) throw new Error(`CSV is missing a "${k}" column. Found: ${head.join(', ')}`);
  }
  // MT5 exports split date and time into two columns.
  const timeCol2 = head.indexOf('time') >= 0 && head.indexOf('date') >= 0 ? head.indexOf('time') : -1;
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const f = lines[i].split(delim).map(x => x.trim().replace(/^"|"$/g, ''));
    const time = parseTime(timeCol2 >= 0 ? `${f[head.indexOf('date')]} ${f[timeCol2]}` : f[idx.time]);
    const c = { time, open: +f[idx.open], high: +f[idx.high], low: +f[idx.low], close: +f[idx.close] };
    if ([c.time, c.open, c.high, c.low, c.close].some(Number.isNaN)) continue;
    out.push(c);
  }
  out.sort((a, b) => a.time - b.time);
  return out.filter((c, i) => i === 0 || c.time !== out[i - 1].time);
}

module.exports = { loadCandles, parseTime };
