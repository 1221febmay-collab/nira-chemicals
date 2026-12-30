const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const flash = require(path.join(__dirname, '..', 'thermo', 'flash.js'));
const reactionEngine = require(path.join(__dirname, '..', 'reaction-engine.js'));
const methanolEngine = require(path.join(__dirname, '..', 'methanol-engine.js'));

test('VC-13: Zero-Purge + Inerts Rejection — Behavioral Physics Rule (S2B1-FIX)', async (t) => {
  await t.test('thermo/flash.js strictly rejects zero purge with inerts and provides clear physical explanation', () => {
    const invalidConfig = {
      freshFeedKmolH: 100.0,
      freshInertFrac: 0.02, // 2.0 mol% inert
      purgeFracOfFresh: 0.0, // 0% purge
      isRecycleOn: true
    };

    assert.throws(
      () => flash.solveInertRecyclePurgeSteadyState(invalidConfig),
      (err) => {
        assert.ok(err instanceof Error, 'Must throw an Error object');
        assert.equal(err.code, 'ERR_ZERO_PURGE_INERT_ACCUMULATION');
        assert.equal(err.isPhysicsViolation, true);
        assert.ok(
          err.message.includes('INVALID OPERATING CONDITION REJECTED'),
          'Error message must state invalid operating condition'
        );
        assert.ok(
          err.message.includes('accumulate without bound'),
          'Error message must explain unbounded inert accumulation'
        );
        assert.ok(
          err.message.includes('F_Inert,in > 0') || err.message.includes('F_Inert'),
          'Error message must describe mass balance contradiction'
        );
        return true;
      }
    );
  });

  await t.test('Anti-clamping verification: never silently clamp 0% purge to 0.2% or fake convergence', () => {
    // When purge is 0%, the function must NOT clamp to 0.002 and return 1000% inert
    assert.throws(() => {
      flash.solveInertRecyclePurgeSteadyState({
        freshFeedKmolH: 100.0,
        freshInertFrac: 0.01,
        purgeFracOfFresh: 0.0,
        isRecycleOn: true
      });
    });
  });

  await t.test('Clean recovery: providing positive purge fraction immediately restores physical steady state', () => {
    const validConfig = {
      freshFeedKmolH: 100.0,
      freshInertFrac: 0.02,
      purgeFracOfFresh: 0.05, // restored to 5%
      isRecycleOn: true
    };
    const res = flash.solveInertRecyclePurgeSteadyState(validConfig);
    assert.equal(res.loopInertPct, 40.0);
    assert.equal(res.inertClosureError, 0.0);
  });

  await t.test('Cross-engine S2B1-FIX alignment: Ammonia (reaction-engine) and Methanol (methanol-engine) also reject 0% purge', () => {
    // 1. Ammonia engine check
    const nh3ZeroPurge = reactionEngine.solveAmmoniaHaberBosch({
      freshFeedKmolH: 100.0,
      feedComposition: { N2: 0.245, H2: 0.735, NH3: 0.0, Ar: 0.02 }, // Ar = 2 mol%
      singlePassConversion: 0.22,
      nh3RecoveryFraction: 0.97,
      purgeFraction: 0.0, // 0% purge
      isRecycleOn: true
    });
    assert.equal(nh3ZeroPurge.converged, false, 'Ammonia loop must not report convergence at 0% purge');
    assert.ok(
      nh3ZeroPurge.rejectionReason && nh3ZeroPurge.rejectionReason.includes('unbounded inert accumulation'),
      `Ammonia rejection reason expected unbounded inert accumulation: ${nh3ZeroPurge.rejectionReason}`
    );

    // 2. Methanol engine check
    const meohZeroPurge = methanolEngine.solveMethanolSynthesis({
      feedMode: 'm-gas',
      feedMassFlowKgH: 250.0,
      feedComposition: { CO: 0.22, CO2: 0.08, H2: 0.68, CH3OH: 0.0, H2O: 0.0, Inert: 0.02 },
      singlePassConversion: 0.25,
      sepRecovery: 0.96,
      distMeohRecovery: 0.995,
      purgeFraction: 0.0, // 0% purge
      isRecycleOn: true
    });
    assert.equal(meohZeroPurge.converged, false, 'Methanol loop must not report convergence at 0% purge');
    assert.ok(
      meohZeroPurge.rejectionReason && meohZeroPurge.rejectionReason.includes('accumulate without bound'),
      `Methanol rejection reason expected accumulate without bound: ${meohZeroPurge.rejectionReason}`
    );
  });
});
