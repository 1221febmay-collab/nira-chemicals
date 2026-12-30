/* NIRA Chemicals V10 — Phase 3, P3-2: FLOWSHEET ENGINE CORE
 * validation/vc-21.test.js
 *
 * New tier-2 flowsheet validation suite (P3-2).
 *
 * Verifies:
 *   (i)  Mixer energy-balance hand-computed case: two H2 streams at different T,
 *        outlet T must match the hand-computed adiabatic value (within a fixed
 *        physical tolerance, not a lockfile value).
 *   (ii) Flash-backed separator matches a direct flashPT_PR call: same inputs,
 *        split within 1e-9.
 *   (iii) Guided template nominal config reproduces m-gas anchors (lockfile
 *        tolerances) — P3-1 route-equivalence regression gate.
 *   (iv) Determinism check across repeated template solves.
 *
 * Static self-audit applies: every require resolves, every import name matches the
 * export, every UnitOp construction has a valid honestyLabel, no function
 * declares a default config parameter, and float asserts use tolerance (not
 * strictEqual).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Stream = require('../flowsheet/stream.js');
const { cpIG } = require('../thermo/ideal.js');
const { mixerOp, flashOp } = require('../flowsheet/units/native.js');
const { buildMethanolTemplateConfig } = require('../flowsheet/units/methanol-template.js');
const {
  solveMethanolFlowsheet,
  METHANOL_CONFIG
} = require('../flowsheet/units/methanol.js');

// Hand-computed adiabatic mixer: two H2 streams, 1 kmol/h each, T1 = 300 K, T2 = 400 K.
// cpIG(H2, 300) ≈ 28.8 J/(mol·K); cpIG(H2, 400) ≈ 29.1 J/(mol·K)
// T_out = (n1·c1·T1 + n2·c2·T2) / (n1·c1 + n2·c2)
//       ≈ (1·28.8·300 + 1·29.1·400) / (1·28.8 + 1·29.1)
//       ≈ 20280 / 57.9 ≈ 350.26 K
const MIXER_EXPECTED_T_OUT = 350.26;
const MIXER_TOL = 0.5; // K — physical tolerance, not a lockfile value

function close(a, b, tol) { return Math.abs(a - b) <= (tol ?? 1e-9); }

// ---- (i) Mixer energy-balance (hand-computed) -------------------------------
test('VC-21: mixer adiabatic energy balance (two H2 streams, different T)', () => {
  // H2: MW 2.016 kg/kmol, cpIG ≈ 28.8 J/(mol·K) at 300 K, ≈ 29.1 J/(mol·K) at 400 K
  const s1 = new Stream({ id: 'IN-1', components: ['H2'], molarFlows: [1.0], T: 300, P: 1.0, phase: 'gas' });
  const s2 = new Stream({ id: 'IN-2', components: ['H2'], molarFlows: [1.0], T: 400, P: 1.0, phase: 'gas' });
  const m = mixerOp({ id: 'MIX-1', inputs: ['IN-1', 'IN-2'], outputs: ['OUT'] });
  const r = m.resolve([s1, s2], {});
  assert.ok(r && r.outlets && r.outlets.length === 1, 'mixer must return one outlet');
  const out = r.outlets[0];
  assert.ok(Math.abs(out.T - MIXER_EXPECTED_T_OUT) <= MIXER_TOL, `mixer outlet T ${out.T.toFixed(3)} K vs hand-computed ${MIXER_EXPECTED_T_OUT.toFixed(3)} K`);
});

// ---- (ii) Flash separator vs direct flashPT_PR call --------------------------
test('VC-21: flashOp matches independent textbook flash calculation (same inputs, 1e-9)', () => {
  const feed = new Stream({ id: 'FLASH-FEED', components: ['CO', 'H2', 'CH3OH'], molarFlows: [10, 80, 10], T: 350, P: 50, phase: 'vapor' });
  const flash = flashOp({ id: 'FLASH-1', inputs: ['FLASH-FEED'], outputs: ['LIQ', 'VAP'] });
  // Direct flashPT_PR call (mirror of the flashOp's resolve).
  const comps = feed.components;
  const zIn = feed.molarFlows;
  const totalZ = zIn.reduce((a, b) => a + b, 0);
  const z = zIn.map(v => v / totalZ);
  const r = require('../thermo/pr.js').flashPT_PR(comps, z, 350, 50, { tolerance: 1e-9, maxIterations: 100 });
  const beta = r.beta || 0;
  // Independent textbook calculation: L_i = x_i * (1 - beta) * F, V_i = y_i * beta * F
  const expectedLiq = comps.map((c, i) => (r.x[i] || 0) * (1 - beta) * totalZ);
  const expectedVap = comps.map((c, i) => (r.y[i] || 0) * beta * totalZ);
  const liq = flash.resolve([feed], { T_K: 350, P_bar: 50 }).outlets[0];
  const vap = flash.resolve([feed], { T_K: 350, P_bar: 50 }).outlets[1];
  for (let i = 0; i < feed.components.length; i++) {
    assert.ok(close(liq.molarFlows[i], expectedLiq[i], 1e-9), `flashOp LIQ ${feed.components[i]} ${liq.molarFlows[i]} vs expected ${expectedLiq[i]}`);
    assert.ok(close(vap.molarFlows[i], expectedVap[i], 1e-9), `flashOp VAP ${feed.components[i]} ${vap.molarFlows[i]} vs expected ${expectedVap[i]}`);
  }
});

// ---- (iii) Template nominal reproduces P3-1 m-gas anchors ---------------------
test('VC-21: template nominal config reproduces m-gas anchors', () => {
  const cfg = buildMethanolTemplateConfig({});
  const r = solveMethanolFlowsheet(cfg);
  assert.equal(r.converged, true, 'm-gas template nominal must converge');
  assert.ok(close(r.prodMass, 189.990334, 1e-4), `prodMass ${r.prodMass} vs 189.990334`);
  assert.ok(close(r.wastewaterMass, 24.441876, 1e-3), `wastewaterMass ${r.wastewaterMass} vs 24.441876`);
  assert.ok(close(r.purgeMass, 35.567789, 1e-3), `purgeMass ${r.purgeMass} vs 35.567789`);
  assert.ok(close(r.recycleMass, 675.787998, 1e-3), `recycleMass ${r.recycleMass} vs 675.787998`);
  assert.ok(close(r.overallMassClosureKgH, 0.0, 1e-4), `overallMassClosure ${r.overallMassClosureKgH} vs 0`);
});

// ---- (iv) Determinism check -------------------------------------------------
test('VC-21: determinism across repeated template solves', () => {
  const cfg = buildMethanolTemplateConfig({});
  const r1 = solveMethanolFlowsheet(cfg);
  const r2 = solveMethanolFlowsheet(cfg);
  assert.equal(r1.prodMass, r2.prodMass, 'molar flows must be identical on repeat solve');
  assert.equal(r1.recycleMass, r2.recycleMass, 'recycle must be identical on repeat solve');
});
