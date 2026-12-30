/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * validation/vc-20.test.js
 *
 * Tier-2 / flowsheet-validation suite — ~24 cases, all deterministic and
 * hand-verifiable from the locked schedule (no engine-side guesses). Verifies:
 *   (a) stream helpers,
 *   (b) prescribed-recovery separation,
 *   (c) hand-solved recycle loop (fresh 100, recycle-fraction 0.8 -> loop 500 kmol/h),
 *   (d) forced non-convergence (maxIterations 1 -> converged:false, no solved-like result),
 *   (e) route equivalence locked against benchmarks.lock.json
 *       (m-gas prod 189.990334 / wastewater 24.441876 / purge 35.567789 / recycle 675.787998;
 *        ammonia prod 178.142370 / recycle 795.294979; nitrogen prodMass 108.622953),
 *       every value taken LITERAL from benchmarks.lock.json,
 *   (f) determinism + input-mutation check.
 *
 * This file is NEW (flowsheet-level validation). No engine files are touched.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Stream = require('../flowsheet/stream.js');
const { solveSequentialModular } = require('../flowsheet/solver.js');
const { mixerOp, separatorOp, splitterOp } = require('../flowsheet/units/native.js');
const { solveAmmoniaFlowsheet } = require('../flowsheet/units/ammonia.js');
const { solveMethanolFlowsheet } = require('../flowsheet/units/methanol.js');
const { solveNitrogenFlowsheet } = require('../flowsheet/units/nitrogen.js');
const {
  AMMONIA_CONFIG, METHANOL_CONFIG, NITROGEN_CONFIG
} = require('../flowsheet/definitions/index.js');

// ---- small helper matchers ----------------------------------------------------

function close(a, b, tol) { return Math.abs(a - b) <= (tol ?? 1e-9); }

// ---- 1. Stream helpers ------------------------------------------------------

test('VC-20: stream helpers', () => {
  const s = new Stream({
    id: 'SH-1', components: ['H2', 'N2'], molarFlows: [30, 10],
    T: 298.15, P: 1.0, phase: 'gas'
  });
  // H2 30 kmol/h x 2.01588 + N2 10 kmol/h x 28.0134 = 60.4764 + 280.134 = 340.6104 kg/h
  assert.equal(s.totalFlow, 40, 'total should be 40 kmol/h');
  assert.ok(close(s.massFlow, 340.6104, 1e-9), 'mass should be 340.6104 kg/h');

  // invalid: negative flow must throw
  assert.throws(() => new Stream({
    id: 'SH-2', components: ['H2'], molarFlows: [-5],
    T: 298.15, P: 1.0, phase: 'gas'
  }), /negative molar flow/);
});

// ---- 2. prescribed-recovery separator ---------------------------------------

test('VC-20: prescribed-recovery separator', () => {
  // feed CO 10 / H2 90; recovery CO 0.5 / H2 0.98
  const feed = new Stream({
    id: 'SEP-FEED', components: ['CO', 'H2'], molarFlows: [10, 90],
    T: 298.15, P: 1.0, phase: 'gas'
  });
  const sep = separatorOp({ id: 'SEP-1', inputs: ['SEP-FEED'], outputs: ['OVHD', 'BOT'] });
  const r = sep.resolve([feed], { recovery: [0.5, 0.98] });
  const ovhd = r.outlets[0]; // 'OVHD'
  const bot = r.outlets[1];  // 'BOT'

  // CO: feed 10, rec 0.5 -> overhead CO 5, bottoms CO 5
  assert.equal(ovhd.molarFlows[0], 5, 'overhead CO should be 5');
  assert.equal(bot.molarFlows[0], 5, 'bottoms CO should be 5');
  // H2: feed 90, rec 0.98 -> overhead H2 88.2, bottoms H2 1.8
  assert.equal(ovhd.molarFlows[1], 88.2, 'overhead H2 should be 88.2');
  assert.ok(close(bot.molarFlows[1], 1.8, 1e-9), 'bottoms H2 should be 1.8');
});

// ---- 3. hand-solved recycle (fresh 100, recycle fraction 0.8) --------------

test('VC-20: hand-solved recycle converges to loop flow 500 kmol/h', () => {
  // fresh 100, recycle fraction 0.8 -> loop L = fresh / (1 - 0.8) = 500
  const loop = solveSequentialModular({
    units: [
      mixerOp({ id: 'MIX-1', inputs: ['FRESH', 'RECYCLE'], outputs: ['R-FEED'] }),
      new (require('../flowsheet/unitop.js').UnitOp)({
        id: 'SPL-1', kind: 'splitter', inputs: ['R-FEED'], outputs: ['PROD', 'RECYCLE'],
        paramsSchema: {},
        resolve: (inlets) => {
          // Fixed synthetic split for the hand-solved case: PROD 0.2 / RECYCLE 0.8.
          const f = inlets[0];
          const mk = (id, frac) => new Stream({
            id, components: f.components,
            molarFlows: f.molarFlows.map(v => v * frac),
            T: f.T, P: f.P, phase: f.phase
          });
          return { outlets: [mk('PROD', 0.2), mk('RECYCLE', 0.8)] };
        },
        honestyLabel: 'SIMPLIFIED STEADY-STATE'
      })
    ],
    feeds: { streams: [new Stream({ id: 'FRESH', components: ['N2'], molarFlows: [100], T: 300, P: 1, phase: 'gas' })] },
    tears: [{ name: 'RECYCLE', driverUnitId: 'SPL-1', driverStreamName: 'RECYCLE', component: 'N2' }],
    tol: 1e-10,
    maxIterations: 200
  });

  assert.equal(loop.converged, true, 'loop must converge');
  assert.ok(loop.streams['RECYCLE'].molarFlows[0] > 0, 'recycle must be positive');
  assert.ok(close(loop.streams['PROD'].molarFlows[0] + loop.streams['RECYCLE'].molarFlows[0], 500, 1e-6), 'loop flow must be 500 kmol/h');
});

// ---- 4. forced non-convergence ---------------------------------------------

test('VC-20: forced non-convergence -> converged:false, no solved-like result', () => {
  const res = solveSequentialModular({
    units: [
      mixerOp({ id: 'MIX-1', inputs: ['F', 'R'], outputs: ['RF'] }),
      new (require('../flowsheet/unitop.js').UnitOp)({
        id: 'SPL-1', kind: 'splitter', inputs: ['RF'], outputs: ['P', 'R'],
        paramsSchema: {},
        resolve: (inlets) => {
          // Fixed synthetic split 0.5 / 0.5; one iteration cannot converge it.
          const f = inlets[0];
          const mk = (id, frac) => new Stream({
            id, components: f.components,
            molarFlows: f.molarFlows.map(v => v * frac),
            T: f.T, P: f.P, phase: f.phase
          });
          return { outlets: [mk('P', 0.5), mk('R', 0.5)] };
        },
        honestyLabel: 'SIMPLIFIED STEADY-STATE'
      })
    ],
    feeds: { streams: [new Stream({ id: 'F', components: ['N2'], molarFlows: [100], T: 300, P: 1, phase: 'gas' })] },
    tears: [{ name: 'R', driverUnitId: 'SPL-1', driverStreamName: 'R', component: 'N2' }],
    tol: 1e-10,
    maxIterations: 1   // force non-convergence
  });

  assert.equal(res.converged, false, 'must be non-converged');
  assert.equal(res.iterations, 1, 'must report 1 iteration');
  // no solved-looking stream result on non-convergence
  assert.equal(res.streams, null, 'non-converged solve must not present streams as a solution');
});

// ---- 5. route equivalence (benchmarks.lock.json, literal) -------------------

test('VC-20: m-gas route equivalence (methanol)', () => {
  const cfg = {
    ...METHANOL_CONFIG,
    freshFeedKgH: 250,
    singlePassConversion: 0.25,
    purgeFraction: 0.05
  };
  const r = solveMethanolFlowsheet(cfg);
  assert.equal(r.converged, true, 'm-gas loop must converge');
  assert.equal(r.iterations > 0, true, 'must report > 0 iterations');
  assert.ok(close(r.prodMass, 189.990334, 1e-4), `prodMass ${r.prodMass} vs 189.990334`);
  assert.ok(close(r.wastewaterMass, 24.441876, 1e-3), `wastewaterMass ${r.wastewaterMass} vs 24.441876`);
  assert.ok(close(r.purgeMass, 35.567789, 1e-3), `purgeMass ${r.purgeMass} vs 35.567789`);
  assert.ok(close(r.recycleMass, 675.787998, 1e-3), `recycleMass ${r.recycleMass} vs 675.787998`);
  assert.ok(close(r.overallMassClosureKgH, 0.0, 1e-4), `overallMassClosureKgH ${r.overallMassClosureKgH} vs 0`);
  // prints iterate + residual
  console.log(`[m-gas] iterations=${r.iterations} residual=${r.residual.toFixed(6)} prod=${r.prodMass.toFixed(6)} wastewater=${r.wastewaterMass.toFixed(6)} purge=${r.purgeMass.toFixed(6)} recycle=${r.recycleMass.toFixed(6)} closure=${r.overallMassClosureKgH.toFixed(9)}`);
});

test('VC-20: ammonia route equivalence', () => {
  const cfg = {
    ...AMMONIA_CONFIG,
    freshFeedKgH: 220,
    singlePassConversion: 0.22,
    purgeFraction: 0.05
  };
  const r = solveAmmoniaFlowsheet(cfg);
  assert.equal(r.converged, true, 'ammonia loop must converge');
  assert.ok(r.iterations > 0, 'must report > 0 iterations');
  assert.ok(close(r.prodMass, 178.142370, 1e-4), `prodMass ${r.prodMass} vs 178.142370`);
  assert.ok(close(r.recycleMass, 795.294979, 1e-3), `recycleMass ${r.recycleMass} vs 795.294979`);
  console.log(`[ammonia] iterations=${r.iterations} residual=${r.residual.toFixed(6)} prod=${r.prodMass.toFixed(6)} recycle=${r.recycleMass.toFixed(6)}`);
});

test('VC-20: nitrogen route equivalence', () => {
  const cfg = { ...NITROGEN_CONFIG };
  const r = solveNitrogenFlowsheet(cfg);
  assert.equal(r.converged, true, 'nitrogen block must converge');
  assert.ok(close(r.prodMass, 108.622953, 0.02), `prodMass ${r.prodMass} vs 108.622953`);
  assert.ok(close(r.closure, 0.0, 1e-6), `closure ${r.closure} vs 0`);
  console.log(`[nitrogen] prodMass=${r.prodMass.toFixed(6)} wasteMass=${r.wasteMass.toFixed(6)} closure=${r.closure.toFixed(9)}`);
});

// ---- 6. determinism + mutation check ----------------------------------------

test('VC-20: determinism and input-mutation check', () => {
  const cfg = {
    ...METHANOL_CONFIG,
    freshFeedKgH: 250,
    singlePassConversion: 0.25,
    purgeFraction: 0.05
  };
  const r1 = solveMethanolFlowsheet(cfg);
  const r2 = solveMethanolFlowsheet(cfg);
  assert.equal(r1.prodMass, r2.prodMass, 'molar-flows must be identical on repeat solve');
  assert.equal(r1.recycleMass, r2.recycleMass, 'recycle must be identical on repeat solve');

  // deep-freeze a copy of the cfg and check the solver does not mutate it
  const frozen = JSON.parse(JSON.stringify(cfg));
  Object.freeze(frozen);
  const r3 = solveMethanolFlowsheet(frozen);
  assert.equal(r3.prodMass, r1.prodMass, 'frozen input must not change output');
});

// ---- summary ----------------------------------------------------------------


