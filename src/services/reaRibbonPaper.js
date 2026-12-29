'use strict';
const { planRibbonPaper } = require('./reaRibbonPolicy');

const BAR_MS = 300000;
const MAX_DELAY_MS = 120000;
const STREAM = 'OANDA:XAUUSD';
const VERSION = 'REA_RIBBON_V1';
const BAR_FIELDS = ['version', 'symbol', 'minutes', 'confirmed', 'side', 'barCloseMs', 'open', 'high', 'low', 'close', 'atr14', 'tickSize'];
const positive = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
const onTick = (price, tick) => Number.isSafeInteger(Math.round(price / tick)) &&
  Math.abs(price / tick - Math.round(price / tick)) <= 1e-7;

function normalizeBar(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).some(k => !BAR_FIELDS.includes(k) && k !== 'paperToken')) return null;
  const b = Object.fromEntries(BAR_FIELDS.map(key => [key, payload[key]]));
  if (b.version !== VERSION || b.symbol !== STREAM || b.minutes !== 5 ||
      b.confirmed !== true || ![-1, 0, 1].includes(b.side) ||
      !Number.isSafeInteger(b.barCloseMs) || b.barCloseMs <= 0 || b.barCloseMs % BAR_MS !== 0 ||
      ![b.open, b.high, b.low, b.close, b.atr14, b.tickSize].every(positive) ||
      ![b.open, b.high, b.low, b.close].every(p => onTick(p, b.tickSize)) ||
      b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close) ||
      b.high < b.low || !Number.isSafeInteger(Math.ceil(b.atr14 / b.tickSize))) return null;
  return b;
}

function newState() {
  return { version: VERSION, lastBarCloseMs: null, tickSize: null, pending: null, position: null,
    bars: 0, signals: 0, opened: 0, closed: 0, wins: 0, losses: 0,
    grossR: 0, gaps: 0, unresolved: 0, cancelled: 0, lastEvents: [] };
}

function checkFresh(b, now) {
  return Number.isSafeInteger(now) && b.barCloseMs <= now &&
    now - b.barCloseMs <= MAX_DELAY_MS;
}

function simulateBar(previous, b) {
  // Caller holds a database row lock and persists state + bar together.
  // Never invent missing bars or use price data that did not arrive.
  const state = { ...previous };
  if (state.version !== VERSION || (state.lastBarCloseMs !== null &&
      b.barCloseMs <= state.lastBarCloseMs)) throw new Error('non-monotonic-or-invalid-state');
  if (state.tickSize !== null && b.tickSize !== state.tickSize) throw new Error('tick-size-changed');
  state.tickSize = b.tickSize;
  const events = [];
  let gap = false;
  if (state.lastBarCloseMs !== null && b.barCloseMs - state.lastBarCloseMs !== BAR_MS) {
    gap = true;
    state.gaps++;
    if (state.pending) {
      state.cancelled++;
      events.push({ type: 'PENDING_CANCELLED_GAP', signalAt: state.pending.signalAt });
      state.pending = null;
    }
    if (state.position) {
      state.unresolved++;
      events.push({ type: 'POSITION_UNRESOLVED_GAP', position: state.position });
      state.position = null;
    }
    events.push({ type: 'DATA_GAP', lastBarCloseMs: state.lastBarCloseMs });
  }
  if (state.pending && !gap) {
    const pending = state.pending;
    state.pending = null;
    const plan = planRibbonPaper({ mode: 'PAPER', symbol: 'XAUUSD.R', minutes: 5,
      confirmed: true, side: pending.side, barCloseMs: pending.signalAt,
      seen: false, hasOpenPosition: false, proposedFill: b.open,
      atr14: pending.atr14, tickSize: b.tickSize });
    if (plan.action === 'PAPER_PLAN') {
      state.position = { side: pending.side, signalAt: pending.signalAt, entryAt: b.barCloseMs - BAR_MS,
        entry: plan.proposedFill, stop: plan.stop, target: plan.target, riskTicks: plan.riskTicks };
      state.opened++;
      events.push({ type: 'PAPER_OPEN', position: state.position });
    } else {
      state.cancelled++;
      events.push({ type: 'PENDING_CANCELLED', reason: plan.reason });
    }
  }
  if (state.position) {
    const p = state.position;
    // Compare integer tick prices to avoid floating point equality errors.
    const ticks = price => Math.round(price / b.tickSize);
    const entry = ticks(p.entry), stop = ticks(p.stop), target = ticks(p.target);
    const open = ticks(b.open), high = ticks(b.high), low = ticks(b.low);
    const stopGap = p.side === 1 ? open <= stop : open >= stop;
    const targetGap = p.side === 1 ? open >= target : open <= target;
    const stopHit = p.side === 1 ? low <= stop : high >= stop;
    const targetHit = p.side === 1 ? high >= target : low <= target;
    let result = null;
    // Known bar-open outcome takes precedence; ambiguous intra-bar path is stop-first.
    if (stopGap) result = { reason: 'STOP_GAP', exitTicks: open };
    else if (targetGap) result = { reason: 'TARGET', exitTicks: target };
    else if (stopHit) result = { reason: 'STOP', exitTicks: stop };
    else if (targetHit) result = { reason: 'TARGET', exitTicks: target };
    if (result) {
      const grossR = p.side * (result.exitTicks - entry) / p.riskTicks;
      state.closed++;
      if (grossR > 0) state.wins++;
      else if (grossR < 0) state.losses++;
      state.grossR += grossR;
      events.push({ type: 'PAPER_CLOSE', position: p, reason: result.reason,
        exit: result.exitTicks * b.tickSize, grossR, observedAt: b.barCloseMs });
      state.position = null;
    }
  }
  if (b.side !== 0) {
    state.signals++;
    if (!state.position && !gap) {
      state.pending = { side: b.side, signalAt: b.barCloseMs, atr14: b.atr14 };
      events.push({ type: 'SIGNAL_QUEUED', pending: state.pending });
    } else {
      events.push({ type: 'SIGNAL_IGNORED', reason: gap ? 'data-gap' : 'position-open' });
    }
  }
  state.bars++;
  state.lastBarCloseMs = b.barCloseMs;
  state.lastEvents = events;
  return state;
}

module.exports = { BAR_MS, MAX_DELAY_MS, STREAM, VERSION, normalizeBar, newState, checkFresh, simulateBar };
