/* VC-58 — audit fixes (24 Dec 2026): honest non-convergence instead of
 * TypeError on purgeFraction 0 (methanol + ammonia), cfg.freshComposition
 * honored + validated in methanol, Wegstein q clamped to [-5, 0].
 * Anchors must not move: methanol 189.990334, ammonia 178.142370. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { solveMethanolFlowsheet, METHANOL_CONFIG } =
  require(path.join(__dirname, '..', 'flowsheet', 'units', 'methanol.js'));
const { solveAmmoniaFlowsheet, AMMONIA_CONFIG } =
  require(path.join(__dirname, '..', 'flowsheet', 'units', 'ammonia.js'));
const { wegsteinStep } = require(path.join(__dirname, '..', 'flowsheet', 'solver.js'));

test('VC-58 (i): methanol purgeFraction 0 -> honest non-convergence, no TypeError', () => {
  const r = solveMethanolFlowsheet({ ...METHANOL_CONFIG, purgeFraction: 0 });
  assert.equal(r.converged, false);
  assert.equal(r.streams, null);
  assert.equal(r.prodMass, null, 'no invented product number');
  assert.ok(/purge/i.test(r.message), 'message names the physical cause: ' + r.message);
  assert.equal(r.modelType, 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED');
});

test('VC-58 (ii): ammonia purgeFraction 0 -> honest non-convergence, no TypeError', () => {
  const r = solveAmmoniaFlowsheet({ ...AMMONIA_CONFIG, purgeFraction: 0 });
  assert.equal(r.converged, false);
  assert.equal(r.streams, null);
  assert.equal(r.prodMass, null);
  assert.ok(/purge/i.test(r.message), r.message);
});

test('VC-58 (iii): methanol freshComposition honored; anchor unchanged without it', () => {
  const base = solveMethanolFlowsheet({ ...METHANOL_CONFIG });
  assert.ok(Math.abs(base.prodMass - 189.990334) < 1e-6, 'anchor ' + base.prodMass);
  assert.equal(base.freshMass, 250, 'freshMass alias matches ammonia/nitrogen wrappers');
  assert.equal(base.freshMassKgH, 250);
  const cust = solveMethanolFlowsheet({ ...METHANOL_CONFIG,
    freshComposition: { CO: 0.05, CO2: 0.25, H2: 0.68, Inert: 0.02 } });
  assert.equal(cust.converged, true);
  assert.ok(Math.abs(cust.prodMass - base.prodMass) > 1,
    'custom composition must change prodMass (was silently ignored): ' + cust.prodMass);
  assert.deepEqual(cust.freshComp, [0.05, 0.25, 0.68, 0, 0, 0.02]);
});

test('VC-58 (iv): freshComposition validation throws', () => {
  assert.throws(() => solveMethanolFlowsheet({ ...METHANOL_CONFIG,
    freshComposition: { CO: 0.5, H2: 0.4 } }), /sum to 1/);
  assert.throws(() => solveMethanolFlowsheet({ ...METHANOL_CONFIG,
    freshComposition: { CO: 0.3, H2: 0.68, Inert: 0.02, N2: 0 } }), /unknown component/);
  assert.throws(() => solveMethanolFlowsheet({ ...METHANOL_CONFIG,
    freshComposition: { CO: -0.1, H2: 1.08, Inert: 0.02 } }), />= 0/);
  assert.throws(() => solveMethanolFlowsheet({ ...METHANOL_CONFIG,
    freshComposition: [0.22, 0.08, 0.68, 0, 0, 0.02] }), /object keyed/);
});

test('VC-58 (v): Wegstein q clamped to [-5, 0]', () => {
  // slope 0.999 -> q ~ -999 unclamped gave xNext ~1000; clamped q=-5:
  // xNext = -5*1.001 + 6*2.0 = 6.995.
  const a = wegsteinStep({ xCurr: 1.001, gCurr: 2.0, xPrev: 1.0, gPrev: 1.999001 });
  assert.ok(Math.abs(a - 6.995) < 1e-9, 'bounded step, got ' + a);
  // slope 2 -> q = 2, clamped to 0 = plain iteration.
  assert.equal(wegsteinStep({ xCurr: 1.1, gCurr: 0.2, xPrev: 1.0, gPrev: 0.0 }), 0.2);
  // slope -3 -> q = 0.75, clamped to 0 = plain iteration.
  assert.equal(wegsteinStep({ xCurr: 1.1, gCurr: 0.7, xPrev: 1.0, gPrev: 1.0 }), 0.7);
  // slope 0.5 -> q = -1 inside bounds: xNext = -1*1.1 + 2*0.55 = 0.
  const d = wegsteinStep({ xCurr: 1.1, gCurr: 0.55, xPrev: 1.0, gPrev: 0.5 });
  assert.ok(Math.abs(d - 0) < 1e-12, 'in-bounds q unchanged, got ' + d);
});

test('VC-58 (vi): ammonia anchor unchanged after q clamp', () => {
  const r = solveAmmoniaFlowsheet({ ...AMMONIA_CONFIG });
  assert.equal(r.converged, true);
  assert.ok(Math.abs(r.prodMass - 178.142370) < 1e-6, 'anchor ' + r.prodMass);
});

/* --- append marker: parent panel/static assertions go below --- */
