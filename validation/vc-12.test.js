const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const flash = require(path.join(__dirname, '..', 'thermo', 'flash.js'));

test('VC-12: Recycle + Purge Inert Steady State — Loop Inert 40%', async (t) => {
  // System parameters:
  // Fresh feed = 100 kmol/h with 2.0 mol% inert (e.g. Ar, CH4)
  // Purge stream = 5.0% of fresh feed flow = 5.0 kmol/h
  const params = {
    freshFeedKmolH: 100.0,
    freshInertFrac: 0.02, // 2.0 mol%
    purgeFracOfFresh: 0.05, // 5.0%
    isRecycleOn: true
  };
  const res = flash.solveInertRecyclePurgeSteadyState(params);

  await t.test('Steady-state loop inert concentration reaches exactly 40.0%', () => {
    // y_inert_loop = z_inert_fresh / purgeFrac = 0.02 / 0.05 = 0.40 (40.0%)
    assert.equal(
      res.loopInertPct,
      40.0,
      `Expected loop inert to be exactly 40.0%, got ${res.loopInertPct}%`
    );
    assert.equal(
      res.loopInertFraction,
      0.40,
      `Expected loop inert fraction to be 0.40, got ${res.loopInertFraction}`
    );
  });

  await t.test('Exact inert mass/molar closure: Inert entering in fresh feed equals inert leaving in purge', () => {
    assert.equal(res.inertInFlowKmolH, 2.0, 'Fresh inert flow must be 2.0 kmol/h (100 * 0.02)');
    assert.equal(res.inertOutFlowKmolH, 2.0, 'Purge inert flow must be 2.0 kmol/h (5.0 * 0.40)');
    assert.ok(
      res.inertClosureError < 1e-12,
      `Inert steady-state accumulation error must be zero: ${res.inertClosureError}`
    );
  });

  await t.test('Parametric sensitivity: halving purge doubles loop inert, doubling purge halves loop inert', () => {
    // Case 1: Purge = 2.5% -> loop inert = 2% / 0.025 = 80.0%
    const resLowPurge = flash.solveInertRecyclePurgeSteadyState({
      freshFeedKmolH: 100.0,
      freshInertFrac: 0.02,
      purgeFracOfFresh: 0.025,
      isRecycleOn: true
    });
    assert.equal(resLowPurge.loopInertPct, 80.0, 'Halving purge must double loop inert to 80%');

    // Case 2: Purge = 10.0% -> loop inert = 2% / 0.10 = 20.0%
    const resHighPurge = flash.solveInertRecyclePurgeSteadyState({
      freshFeedKmolH: 100.0,
      freshInertFrac: 0.02,
      purgeFracOfFresh: 0.10,
      isRecycleOn: true
    });
    assert.equal(resHighPurge.loopInertPct, 20.0, 'Doubling purge must halve loop inert to 20%');
  });
});
