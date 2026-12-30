/* NIRA Chemicals V10 — Stage 2B-3 Acetic Acid (Methanol Carbonylation) Engine Tests
 * Run: node --test acetic-engine.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ACETIC_CONSTANTS,
  MODEL_META,
  solveAceticCarbonylation
} = require('./acetic-engine.js');
const componentsDb = require('./thermo/components.json');

test('1. Stoichiometric mass conservation matches thermo/components.json exactly', () => {
  const mwMeoh = componentsDb.components.CH3OH.mw;
  const mwCo = componentsDb.components.CO.mw;
  const mwAc = componentsDb.components.CH3COOH.mw;
  assert.equal(ACETIC_CONSTANTS.MW.CH3OH, mwMeoh);
  assert.equal(ACETIC_CONSTANTS.MW.CO, mwCo);
  assert.equal(ACETIC_CONSTANTS.MW.CH3COOH, mwAc);
  assert.ok(Math.abs((mwMeoh + mwCo) - mwAc) < 1e-6);
});

test('2. Standard gas-phase dH_rxn_298 matches NIST SRD 69 dHf values in components.json', () => {
  const dHfMeoh = componentsDb.components.CH3OH.delta_hf_298_15_kj_mol;
  const dHfCo = componentsDb.components.CO.delta_hf_298_15_kj_mol;
  const dHfAc = componentsDb.components.CH3COOH.delta_hf_298_15_kj_mol;
  const expectedKjKmol = (dHfAc - dHfMeoh - dHfCo) * 1000;
  assert.ok(Math.abs(ACETIC_CONSTANTS.DH_RXN_298_KJ_KMOL - expectedKjKmol) < 1e-6);

  const res = solveAceticCarbonylation({ ch3ohKmolH: 10, coKmolH: 10, conversion: 0.9 });
  assert.ok(Math.abs(res.reaction.dHRxn298KjH - (9 * expectedKjKmol)) < 1e-6);
  assert.ok(res.reaction.dHRxn298Kw < 0, 'Carbonylation must be exothermic');
});

test('3. Exact overall mass and elemental (C, H, O) balance closure with water present', () => {
  const res = solveAceticCarbonylation({
    ch3ohKmolH: 100,
    coKmolH: 110,
    h2oKmolH: 5,
    conversion: 0.95
  });
  assert.ok(Math.abs(res.summary.massClosureKgH) < 1e-9);
  assert.ok(Math.abs(res.summary.elementalClosure.C) < 1e-9);
  assert.ok(Math.abs(res.summary.elementalClosure.H) < 1e-9);
  assert.ok(Math.abs(res.summary.elementalClosure.O) < 1e-9);
});

test('4. Limiting reactant identification: CH3OH-lean, CO-lean, and stoichiometric', () => {
  const r1 = solveAceticCarbonylation({ ch3ohKmolH: 80, coKmolH: 100, conversion: 0.9 });
  assert.equal(r1.reaction.limitingReactant, 'CH3OH');
  assert.ok(Math.abs(r1.reaction.extentKmolH - 72) < 1e-9);

  const r2 = solveAceticCarbonylation({ ch3ohKmolH: 100, coKmolH: 60, conversion: 0.5 });
  assert.equal(r2.reaction.limitingReactant, 'CO');
  assert.ok(Math.abs(r2.reaction.extentKmolH - 30) < 1e-9);

  const r3 = solveAceticCarbonylation({ ch3ohKmolH: 50, coKmolH: 50, conversion: 1.0 });
  assert.equal(r3.reaction.limitingReactant, 'stoichiometric');
  assert.ok(Math.abs(r3.reaction.extentKmolH - 50) < 1e-9);
});

test('5. Boundary conversions X = 0, 0.5, 1.0 behave cleanly and conserve mass', () => {
  for (const X of [0, 0.5, 1.0]) {
    const res = solveAceticCarbonylation({ ch3ohKmolH: 100, coKmolH: 100, conversion: X });
    assert.ok(Math.abs(res.reaction.extentKmolH - 100 * X) < 1e-9);
    assert.ok(Math.abs(res.summary.massClosureKgH) < 1e-9);
  }
  const zero = solveAceticCarbonylation({ ch3ohKmolH: 100, coKmolH: 100, conversion: 0 });
  assert.equal(zero.summary.productAceticKmolH, 0);
});

test('6. Unit-by-unit mass balance across R-101, V-101, C-101, C-102', () => {
  const res = solveAceticCarbonylation({ ch3ohKmolH: 100, coKmolH: 105, h2oKmolH: 2, conversion: 0.92 });
  const byId = Object.fromEntries(res.streams.map(s => [s.id, s]));

  // R-101: S-101 + S-102 = S-103
  assert.ok(Math.abs((byId['S-101'].totalKgH + byId['S-102'].totalKgH) - byId['S-103'].totalKgH) < 1e-9);
  // V-101: S-103 = S-104 + S-105
  assert.ok(Math.abs(byId['S-103'].totalKgH - (byId['S-104'].totalKgH + byId['S-105'].totalKgH)) < 1e-9);
  // C-101: S-105 = S-106 + S-107
  assert.ok(Math.abs(byId['S-105'].totalKgH - (byId['S-106'].totalKgH + byId['S-107'].totalKgH)) < 1e-9);
  // C-102: S-107 = S-108 + S-109
  assert.ok(Math.abs(byId['S-107'].totalKgH - (byId['S-108'].totalKgH + byId['S-109'].totalKgH)) < 1e-9);
});

test('7. Invalid inputs throw explicit errors', () => {
  assert.throws(() => solveAceticCarbonylation({ ch3ohKmolH: -1, coKmolH: 10 }));
  assert.throws(() => solveAceticCarbonylation({ ch3ohKmolH: 10, coKmolH: NaN }));
  assert.throws(() => solveAceticCarbonylation({ ch3ohKmolH: 0, coKmolH: 0 }));
  assert.throws(() => solveAceticCarbonylation({ ch3ohKmolH: 10, coKmolH: 10, conversion: -0.1 }));
  assert.throws(() => solveAceticCarbonylation({ ch3ohKmolH: 10, coKmolH: 10, conversion: 1.01 }));
  assert.throws(() => solveAceticCarbonylation({ ch3ohKmolH: 10, coKmolH: 10, flashAceticToLiquid: 1.2 }));
});

test('8. Honest model disclosure labels are present and explicit', () => {
  assert.equal(MODEL_META.routeId, 'ac-m');
  assert.match(MODEL_META.modelLabel, /PRESCRIBED CONVERSION/);
  assert.equal(MODEL_META.kineticsModeled, false);
  assert.equal(MODEL_META.vleModeled, false);
  assert.match(MODEL_META.honestyNote, /NOT modeled/);
});
