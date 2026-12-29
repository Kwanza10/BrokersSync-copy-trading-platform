'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeBar, simulateBar, checkFresh, newState, BAR_MS, VERSION, STREAM } = require('../src/services/reaRibbonPaper');
const start = Math.floor(Date.now() / BAR_MS) * BAR_MS;
function bar(n, overrides = {}) {
  return { version: VERSION, symbol: STREAM, minutes: 5, confirmed: true, side: 0,
    barCloseMs: start + n * BAR_MS, open: 2000, high: 2000.5, low: 1999.5, close: 2000,
    atr14: 1, tickSize: 0.01, ...overrides };
}
function run(...bars) { return bars.reduce(simulateBar, newState()); }

test('strict feed scope, numeric OHLC, exact 5m timestamp, no order/account fields', () => {
  assert.ok(normalizeBar(bar(0)));
  for (const override of [{ symbol: 'XAUUSD.R' }, { minutes: 15 }, { confirmed: false }, { side: 2 },
    { barCloseMs: start + 1 }, { open: '2000' }, { low: 2001 }, { high: 1999 },
    { close: 2000.001 }, { atr14: 0 }, { tickSize: 0 }, { qty: 1 }, { accountId: 1 }, { mode: 'LIVE' }])
    assert.equal(normalizeBar(bar(0, override)), null);
  const sanitized = normalizeBar({ ...bar(0), paperToken: 'secret' });
  assert.ok(!Object.hasOwn(sanitized, 'paperToken'));
});
test('stale or future bars cannot advance state', () => {
  assert.equal(checkFresh(bar(0), start), true);
  assert.equal(checkFresh(bar(0), start + 120000), true);
  assert.equal(checkFresh(bar(0), start + 120001), false);
  assert.equal(checkFresh(bar(0), start - 1), false);
});
test('long signal queues only; next actual bar open sets frozen ATR bracket', () => {
  const queued = run(bar(0, { side: 1 }));
  assert.equal(queued.position, null);
  assert.equal(queued.pending.atr14, 1);
  const next = simulateBar(queued, bar(1, { open: 2001, high: 2001.5, low: 2000.5, close: 2001, atr14: 5 }));
  assert.deepEqual([next.position.entry, next.position.stop, next.position.target], [2001, 2000, 2003]);
  assert.equal(next.position.entryAt, start);
});
test('short signal opens with inverted bracket', () => {
  const s = run(bar(0, { side: -1 }), bar(1));
  assert.deepEqual([s.position.entry, s.position.stop, s.position.target], [2000, 2001, 1998]);
});
test('both sides target or stop touched on same bar => stop-first', () => {
  for (const side of [-1, 1]) {
    const s = run(bar(0, { side }), bar(1, { high: 2003, low: 1997 }));
    assert.equal(s.closed, 1); assert.equal(s.grossR, -1); assert.equal(s.losses, 1);
    assert.equal(s.lastEvents.at(-1).reason, 'STOP');
  }
});
test('both sides hit a 2R target when no stop touched', () => {
  const buy = run(bar(0, { side: 1 }), bar(1, { high: 2002 }));
  const sell = run(bar(0, { side: -1 }), bar(1, { low: 1998 }));
  for (const s of [buy, sell]) { assert.equal(s.closed, 1); assert.equal(s.grossR, 2); }
});
test('known open beyond stop uses worse actual open; favorable open uses conservative target', () => {
  const base = run(bar(0, { side: 1 }), bar(1));
  const stop = simulateBar(base, bar(2, { open: 1998, low: 1997, high: 2003 }));
  const target = simulateBar(base, bar(2, { open: 2003, high: 2004, low: 1998 }));
  assert.equal(stop.grossR, -2); assert.equal(stop.lastEvents[0].reason, 'STOP_GAP');
  assert.equal(target.grossR, 2); assert.equal(target.lastEvents[0].reason, 'TARGET');
});
test('one position: later arrow cannot pyramid or reverse while open', () => {
  const s = run(bar(0, { side: 1 }), bar(1, { side: -1 }), bar(2, { side: 1 }));
  assert.equal(s.opened, 1); assert.equal(s.pending, null); assert.equal(s.position.side, 1);
  assert.equal(s.lastEvents[0].reason, 'position-open');
});
test('missing next candle cancels pending signal, no invented fill', () => {
  const s = run(bar(0, { side: 1 }), bar(2, { side: -1 }));
  assert.equal(s.opened, 0); assert.equal(s.pending, null); assert.equal(s.cancelled, 1); assert.equal(s.gaps, 1);
});
test('missing candle with position is unresolved; not a win or loss', () => {
  const s = run(bar(0, { side: 1 }), bar(1), bar(3, { low: 1900, high: 2100 }));
  assert.equal(s.position, null); assert.equal(s.closed, 0); assert.equal(s.unresolved, 1); assert.equal(s.grossR, 0);
});
test('same bar, older bar, and changed tick size cannot advance stream', () => {
  const s = run(bar(1));
  assert.throws(() => simulateBar(s, bar(1)), /non-monotonic/);
  assert.throws(() => simulateBar(s, bar(0)), /non-monotonic/);
  assert.throws(() => simulateBar(s, bar(2, { tickSize: 0.1 })), /tick-size-changed/);
});
test('causal and deterministic, no prior-state mutation', () => {
  const a = run(bar(0, { side: 1 }));
  const copy = JSON.stringify(a);
  const next = simulateBar(a, bar(1));
  assert.equal(JSON.stringify(a), copy);
  assert.deepEqual(next, run(bar(0, { side: 1 }), bar(1)));
});
