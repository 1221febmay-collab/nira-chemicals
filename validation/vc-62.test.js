'use strict';
/**
 * VC-62 — Ethanol-water binary VLE (second system).
 * Parameters: Aspen Plus V11.0 default NRTL BIPs (Dortmund databank)
 * as published in Ind. Eng. Chem. Res. 2024, 63(24), 10721
 * (a12=-0.80090, a21=3.45780, b12=246.2 K, b21=-586.1 K, alpha=0.3,
 * tau_ij = a_ij + b_ij/T), fetched and verified 24 Dec 2026.
 * Literature azeotrope at 1.01325 bar: ~78.2 C (351.35 K),
 * x_EtOH ~0.894 mol. Computed here: x ~0.896, T ~351.3 K.
 * Default CH3OH-H2O values must not move (vc-48 anchors).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const vle = require('../thermo/vle.js');
const fug = require('../thermo/fug.js');

const P_ATM = 1.01325;
const SYS = 'C2H5OH-H2O';

test('VC-62 (i): ethanol-water endpoints at 1 atm', () => {
  const e1 = vle.bubbleT(1, P_ATM, 'nrtl', SYS);
  const e0 = vle.bubbleT(0, P_ATM, 'nrtl', SYS);
  assert.ok(Math.abs(e1.T_K - 351.453) < 0.05, 'pure EtOH Tb ' + e1.T_K);
  assert.ok(Math.abs(e0.T_K - 373.149) < 0.05, 'pure H2O Tb ' + e0.T_K);
  assert.equal(e1.gammaWater, null);
  assert.equal(e0.gammaLight, null);
});

test('VC-62 (ii): azeotrope reproduced near literature', () => {
  const c = vle.vleCurve(P_ATM, 'nrtl', 41, SYS);
  assert.ok(c.azeotrope !== null, 'azeotrope detected');
  assert.ok(Math.abs(c.azeotrope - 0.894) < 0.01,
    'azeotrope x ' + c.azeotrope + ' vs literature 0.894');
  const az = vle.bubbleT(c.azeotrope, P_ATM, 'nrtl', SYS);
  assert.ok(Math.abs(az.T_K - 351.35) < 0.5,
    'azeotrope T ' + az.T_K + ' vs literature 351.35 K');
  assert.ok(Math.abs(az.y - az.x) < 0.01, 'y=x at azeotrope');
});

test('VC-62 (iii): interior point + alpha for FUG', () => {
  const r = vle.bubbleT(0.1, P_ATM, 'nrtl', SYS);
  assert.ok(Math.abs(r.T_K - 359.412) < 0.05, 'x=0.1 bubble T ' + r.T_K);
  assert.ok(Math.abs(r.y - 0.44628) < 0.001, 'x=0.1 y ' + r.y);
  const a = fug.alphaFromVle(0.5, P_ATM, 'nrtl', SYS);
  assert.ok(Math.abs(a.alpha - 1.92326) < 0.001, 'alpha ' + a.alpha);
  assert.equal(a.system, SYS);
});

test('VC-62 (iv): honest refusals', () => {
  assert.throws(() => vle.bubbleT(0.5, P_ATM, 'wilson', SYS), TypeError);
  assert.throws(() => vle.bubbleT(0.5, P_ATM, 'wilson', SYS), /no parameter record/);
  assert.throws(() => vle.bubbleT(0.5, 5, 'nrtl', SYS), RangeError);
  assert.throws(() => vle.bubbleT(0.5, P_ATM, 'nrtl', 'BENZENE-TOLUENE'), TypeError);
});

test('VC-62 (v): default methanol-water unchanged', () => {
  const r = vle.bubbleT(0.5, P_ATM, 'nrtl');
  assert.ok(Math.abs(r.T_K - 345.679) < 0.01, 'MeOH bubble T ' + r.T_K);
  assert.ok(Math.abs(r.yMeoh - 0.78096) < 0.0005, 'MeOH y ' + r.yMeoh);
  const a = fug.alphaFromVle(0.5, P_ATM, 'nrtl');
  assert.ok(Math.abs(a.alpha - 3.56542) < 0.001, 'MeOH alpha ' + a.alpha);
});

/* --- append marker: panel static tests go below this line --- */
