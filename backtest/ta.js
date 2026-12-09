// TradingView-compatible helpers (same seeding rules as Pine's ta.* functions).
// Every function takes and returns plain arrays; NaN means "no value yet".

function ema(src, len) {
  const a = 2 / (len + 1);
  const out = new Array(src.length).fill(NaN);
  let prev = NaN;
  for (let i = 0; i < src.length; i++) {
    if (Number.isNaN(src[i])) { out[i] = prev; continue; }
    prev = Number.isNaN(prev) ? src[i] : a * src[i] + (1 - a) * prev;
    out[i] = prev;
  }
  return out;
}

function sma(src, len) {
  const out = new Array(src.length).fill(NaN);
  for (let i = len - 1; i < src.length; i++) {
    let s = 0, ok = true;
    for (let k = i - len + 1; k <= i; k++) {
      if (Number.isNaN(src[k])) { ok = false; break; }
      s += src[k];
    }
    if (ok) out[i] = s / len;
  }
  return out;
}

// Pine ta.rma: first value is the SMA of the first `len` valid values, then Wilder smoothing.
function rma(src, len) {
  const out = new Array(src.length).fill(NaN);
  let prev = NaN, n = 0, sum = 0;
  for (let i = 0; i < src.length; i++) {
    if (Number.isNaN(src[i])) continue;
    if (Number.isNaN(prev)) {
      sum += src[i]; n++;
      if (n === len) { prev = sum / len; out[i] = prev; }
    } else {
      prev = (prev * (len - 1) + src[i]) / len;
      out[i] = prev;
    }
  }
  return out;
}

function rsi(src, len) {
  const up = new Array(src.length).fill(NaN);
  const dn = new Array(src.length).fill(NaN);
  for (let i = 1; i < src.length; i++) {
    const ch = src[i] - src[i - 1];
    up[i] = Math.max(ch, 0);
    dn[i] = Math.max(-ch, 0);
  }
  const u = rma(up, len), d = rma(dn, len);
  return src.map((_, i) => {
    if (Number.isNaN(u[i]) || Number.isNaN(d[i])) return NaN;
    return d[i] === 0 ? 100 : 100 - 100 / (1 + u[i] / d[i]);
  });
}

function atr(high, low, close, len) {
  const tr = high.map((h, i) => (i === 0
    ? h - low[i]
    : Math.max(h - low[i], Math.abs(h - close[i - 1]), Math.abs(low[i] - close[i - 1]))));
  return rma(tr, len);
}

module.exports = { ema, sma, rma, rsi, atr };
