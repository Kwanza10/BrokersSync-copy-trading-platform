const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAlert, buildEvents } = require('../src/services/tradingViewSignalService');

const open = (side, id = 'p1', symbol = 'XAUUSD') => ({ symbol, side, size: 0.1, externalPositionId: id });

test('validateAlert accepts BUY/SELL in any case and requires a size', () => {
  assert.equal(validateAlert({ signal: 'buy', symbol: 'XAUUSD', size: 0.1 }).signal, 'BUY');
  assert.match(validateAlert({ signal: 'BUY', symbol: 'XAUUSD' }).error, /size/);
  assert.match(validateAlert({ signal: 'BUY', symbol: 'XAUUSD', size: -1 }).error, /size/);
  assert.match(validateAlert({ signal: 'HOLD', symbol: 'XAUUSD', size: 1 }).error, /signal/);
  assert.match(validateAlert({ signal: 'BUY', size: 1 }).error, /symbol/);
  assert.match(validateAlert({ signal: 'BUY', symbol: 'X', size: 1, sl: 'abc' }).error, /numbers/);
});

test('CLOSE needs no size', () => {
  assert.equal(validateAlert({ signal: 'CLOSE', symbol: 'XAUUSD' }).error, undefined);
});

test('BUY with nothing open just opens', () => {
  const a = validateAlert({ signal: 'BUY', symbol: 'XAUUSD', size: 0.1, sl: 2300, tp: 2330 });
  const { events, ignored } = buildEvents(a, []);
  assert.equal(ignored, null);
  assert.equal(events.length, 1);
  assert.equal(events[0].eventType, 'position_opened');
  assert.equal(events[0].side, 'buy');
  assert.equal(events[0].sl, 2300);
  assert.match(events[0].externalPositionId, /^tv-/);
});

test('SELL while long closes the long first, then opens the short', () => {
  const a = validateAlert({ signal: 'SELL', symbol: 'xauusd', size: 0.1 });
  const { events } = buildEvents(a, [open('buy', 'old')]);
  assert.deepEqual(events.map((e) => e.eventType), ['position_closed', 'position_opened']);
  assert.equal(events[0].externalPositionId, 'old');
  assert.equal(events[1].side, 'sell');
});

test('same side already open is ignored, so a retried alert cannot stack trades', () => {
  const a = validateAlert({ signal: 'BUY', symbol: 'XAUUSD', size: 0.1 });
  const r = buildEvents(a, [open('buy')]);
  assert.equal(r.events.length, 0);
  assert.match(r.ignored, /already open/);
});

test('positions on other symbols are left alone', () => {
  const a = validateAlert({ signal: 'SELL', symbol: 'XAUUSD', size: 0.1 });
  const { events } = buildEvents(a, [open('buy', 'eur', 'EURUSD')]);
  assert.deepEqual(events.map((e) => e.eventType), ['position_opened']);
});

test('CLOSE closes every open position on the symbol, and says so when none', () => {
  const a = validateAlert({ signal: 'CLOSE', symbol: 'XAUUSD' });
  assert.equal(buildEvents(a, [open('buy', 'a'), open('sell', 'b')]).events.length, 2);
  assert.match(buildEvents(a, []).ignored, /no open position/);
});
