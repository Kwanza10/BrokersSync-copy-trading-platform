'use strict';
// Pure paper-policy proposal for BrokersSync. Not an execution adapter.
// All bar, symbol mapping, account mode, state and dedupe inputs must
// eventually be furnished by an independently authorized receiver.
const hold = reason => Object.freeze({ action: 'HOLD', reason, execution: false });

function planRibbonPaper(input) {
  if (!input || input.mode !== 'PAPER') return hold('paper-only');
  const { symbol, minutes, confirmed, side, barCloseMs, seen, hasOpenPosition,
          proposedFill, atr14, tickSize } = input;
  if (symbol !== 'XAUUSD.R' || minutes !== 5) return hold('scope');
  if (confirmed !== true || !Number.isSafeInteger(barCloseMs) ||
      barCloseMs <= 0 || barCloseMs % 300000 !== 0) return hold('unconfirmed-or-invalid-time');
  if (side !== 1 && side !== -1) return hold('not-a-ribbon-flip');
  if (seen !== false || hasOpenPosition !== false) return hold('duplicate-or-position-state');
  if (![proposedFill, atr14, tickSize].every(x => typeof x === 'number' && Number.isFinite(x) && x > 0))
    return hold('invalid-price-or-atr');
  const fillTicks = Math.round(proposedFill / tickSize);
  const riskTicks = Math.max(1, Math.ceil(atr14 / tickSize));
  const stopTicks = fillTicks - side * riskTicks;
  const targetTicks = fillTicks + side * 2 * riskTicks;
  if (![fillTicks, riskTicks, stopTicks, targetTicks].every(Number.isSafeInteger) ||
      Math.abs(proposedFill / tickSize - fillTicks) > 1e-7 ||
      stopTicks <= 0 || targetTicks <= 0) return hold('invalid-tick-bracket');
  const stop = stopTicks * tickSize;
  const target = targetTicks * tickSize;
  if (![stop, target].every(Number.isFinite)) return hold('invalid-tick-bracket');
  return Object.freeze({
    action: 'PAPER_PLAN', execution: false, approval: false,
    key: `REA_RIBBON_V1:${symbol}:${minutes}:${barCloseMs}`,
    symbol, side: side === 1 ? 'buy' : 'sell',
    proposedFill, stop, target, riskTicks, targetDistanceTicks: riskTicks * 2
  });
}
module.exports = { planRibbonPaper };
