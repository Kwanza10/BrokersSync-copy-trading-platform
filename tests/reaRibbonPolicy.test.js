'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { planRibbonPaper } = require('../src/services/reaRibbonPolicy');
const baseline = {
  mode:'PAPER',symbol:'XAUUSD.R',minutes:5,confirmed:true,side:1,
  barCloseMs: Date.parse('2026-12-29T19:15:00Z'),
  seen:false,hasOpenPosition:false,proposedFill:3600,atr14:2,tickSize:0.01
};
test('paper long bracket: 1 ATR risk and 2 ATR target',()=>{
  const p=planRibbonPaper(baseline);
  assert.equal(p.action,'PAPER_PLAN');assert.equal(p.execution,false);
  assert.equal(p.approval,false);assert.equal(p.stop,3598);assert.equal(p.target,3604);
  assert.equal(p.riskTicks,200);assert.equal(p.targetDistanceTicks,400);
});
test('short symmetric bracket',()=>{
  const p=planRibbonPaper({...baseline,side:-1});
  assert.equal(p.side,'sell');assert.equal(p.stop,3602);assert.equal(p.target,3596);
  assert.equal(p.key,planRibbonPaper(baseline).key);
});
for (const [name,change] of [
  ['no live mode',{mode:'LIVE'}], ['no unknown mode',{mode:undefined}],
  ['exact Gold mapping',{symbol:'XAUUSD'}], ['exact chart timeframe',{minutes:15}],
  ['only confirmed bars',{confirmed:false}], ['aligned timestamp',{barCloseMs:baseline.barCloseMs+1000}],
  ['only arrow flips',{side:0}], ['duplicate signal',{seen:true}],
  ['must know duplicate status',{seen:undefined}], ['one position',{hasOpenPosition:true}],
  ['must know position state',{hasOpenPosition:undefined}], ['positive ATR',{atr14:0}],
  ['finite price',{proposedFill:NaN}], ['tick size',{tickSize:0}], ['tick aligned price',{proposedFill:3600.004}],
  ['no invalid stop',{proposedFill:1,atr14:2}]
]) test(name,()=>assert.equal(planRibbonPaper({...baseline,...change}).action,'HOLD'));
