// Turns a TradingView alert (BUY / SELL / CLOSE from the BIAS BREAKOUTS indicator) into the same
// position_opened / position_closed events the MT bridges already send, so the existing copy
// engine fans them out to followers unchanged.
//
// Rules:
//  - BUY / SELL while the OPPOSITE side is open on that symbol: close it, then open the new side (stop and reverse).
//  - BUY / SELL while the SAME side is already open: ignored (no stacking, and it makes TradingView retries harmless).
//  - CLOSE: close every open position on that symbol.
const crypto = require('crypto');

const SIGNALS = ['BUY', 'SELL', 'CLOSE'];

function num(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

// Returns { error } or { signal, symbol, size, price, sl, tp }.
function validateAlert(body = {}) {
  const signal = String(body.signal || '').trim().toUpperCase();
  if (!SIGNALS.includes(signal)) return { error: `signal must be one of: ${SIGNALS.join(', ')}` };
  if (!body.symbol || typeof body.symbol !== 'string') return { error: 'symbol is required.' };

  const out = { signal, symbol: body.symbol.trim(), size: null, price: num(body.price), sl: num(body.sl), tp: num(body.tp) };
  if ([out.price, out.sl, out.tp].some(Number.isNaN)) return { error: 'price, sl and tp must be numbers when given.' };
  if (out.price !== null && out.price <= 0) return { error: 'price must be positive.' };

  if (signal !== 'CLOSE') {
    out.size = num(body.size);
    if (out.size === null || Number.isNaN(out.size) || out.size <= 0) return { error: 'size must be a positive number.' };
  }
  return out;
}

function newPositionId(now = Date.now()) {
  return `tv-${now}-${crypto.randomBytes(3).toString('hex')}`;
}

// openPositions: latest-state open events for the account (tradeEventService.getOpenPositionsForAccount).
// Returns { events: [...], ignored: reason|null }.
function buildEvents(alert, openPositions = [], now = Date.now()) {
  const sym = alert.symbol.toLowerCase();
  const open = openPositions.filter((p) => String(p.symbol || '').toLowerCase() === sym);
  const events = [];

  const closeEvent = (p) => ({
    eventType: 'position_closed', symbol: p.symbol, side: p.side || null, size: p.size ?? null,
    price: alert.price, sl: null, tp: null, externalPositionId: p.externalPositionId
  });

  if (alert.signal === 'CLOSE') {
    open.forEach((p) => events.push(closeEvent(p)));
    return { events, ignored: events.length ? null : 'no open position on that symbol' };
  }

  const side = alert.signal.toLowerCase();
  if (open.some((p) => p.side === side)) {
    return { events: [], ignored: `a ${side} position is already open on ${alert.symbol}` };
  }
  open.filter((p) => p.side && p.side !== side).forEach((p) => events.push(closeEvent(p)));
  events.push({
    eventType: 'position_opened', symbol: alert.symbol, side, size: alert.size, price: alert.price,
    sl: alert.sl, tp: alert.tp, externalPositionId: newPositionId(now)
  });
  return { events, ignored: null };
}

module.exports = { validateAlert, buildEvents, SIGNALS };
