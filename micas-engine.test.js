/* NIRA Chemicals V10 — Micas Organics 3,3'-DCB Educational Engine Tests
 * Run: node --test micas-engine.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  MICAS_CONSTANTS,
  MODEL_META,
  solveMicasHydrogenation
} = require('./micas-engine.js');
const componentsDb = require('./thermo/components.json');

test('1. Molar masses match thermo/components.json and the reaction stoichiometry', () => {
  const c = componentsDb.components;
  assert.equal(MICAS_CONSTANTS.MW.ONCB, c.ONCB.mw);
  assert.equal(MICAS_CONSTANTS.MW.H2, c.H2.mw);
  assert.equal(MICAS_CONSTANTS.MW.H2O, c.H2O.mw);
  assert.equal(MICAS_CONSTANTS.MW.C7H8, c.C7H8.mw);

  // 3,3'-DCB: components.json rounds PubChem 253.13; engine value is stoichiometrically consistent
  assert.ok(Math.abs(MICAS_CONSTANTS.MW['3,3-DCB'] - c['3,3-DCB'].mw) < 0.01);
  const formulaWeight = 12 * 12.011 + 10 * 1.008 + 2 * 35.45 + 2 * 14.007;
  assert.ok(Math.abs(MICAS_CONSTANTS.MW['3,3-DCB'] - formulaWeight) < 0.001);

  const mw = MICAS_CONSTANTS.MW;
  const lhs = 2 * mw.ONCB + 5 * mw.H2;
  const rhs = mw['3,3-DCB'] + 4 * mw.H2O;
  assert.ok(Math.abs(lhs - rhs) < 1e-9, '2 ONCB + 5 H2 must equal 3,3-DCB + 4 H2O on a mass basis');
});

test('2. Exact overall mass and elemental (C, H, Cl, N, O) balance closure with toluene present', () => {
  const res = solveMicasHydrogenation({
    oncbKmolH: 100,
    h2KmolH: 260,
    tolueneKmolH: 50,
    conversion: 0.95
  });
  for (const k of ['C', 'H', 'Cl', 'N', 'O']) {
    assert.ok(Math.abs(res.summary.elementalClosure[k]) < 1e-9, `${k} closure`);
  }
  // Elemental closure is exact by stoichiometry; outlet mass equals feed mass
  assert.ok(Math.abs(res.summary.massClosureKgH) < 1e-8);
});

test('3. Limiting reactant identification and reaction extent', () => {
  // ONCB lean: 100 ONCB needs 250 H2, feed 300 H2
  const r1 = solveMicasHydrogenation({ oncbKmolH: 100, h2KmolH: 300, conversion: 0.9 });
  assert.equal(r1.reaction.limitingReactant, 'ONCB');
  assert.ok(Math.abs(r1.reaction.maxExtentKmolH - 50) < 1e-9);
  assert.ok(Math.abs(r1.reaction.extentKmolH - 45) < 1e-9);
  assert.ok(Math.abs(r1.reaction.dcbFormedKmolH - 45) < 1e-9);
  assert.ok(Math.abs(r1.reaction.waterFormedKmolH - 180) < 1e-9);
  assert.ok(Math.abs(r1.reaction.h2ConsumedKmolH - 225) < 1e-9);

  // H2 lean: 100 ONCB needs 250 H2, feed 100 H2 -> extent 20 at X=0.5
  const r2 = solveMicasHydrogenation({ oncbKmolH: 100, h2KmolH: 100, conversion: 0.5 });
  assert.equal(r2.reaction.limitingReactant, 'H2');
  assert.ok(Math.abs(r2.reaction.extentKmolH - 10) < 1e-9);
  assert.ok(Math.abs(r2.reaction.oncbConversion - 0.2) < 1e-9);

  // Exact stoichiometric ratio 2:5
  const r3 = solveMicasHydrogenation({ oncbKmolH: 40, h2KmolH: 100, conversion: 1.0 });
  assert.equal(r3.reaction.limitingReactant, 'stoichiometric');
  assert.ok(Math.abs(r3.reaction.extentKmolH - 20) < 1e-9);
  assert.ok(Math.abs(r3.summary.unreactedOncbKmolH) < 1e-9);
  assert.ok(Math.abs(r3.summary.unreactedH2KmolH) < 1e-9);
});

test('4. Boundary conversions X = 0, 0.5, 1.0 behave cleanly and conserve mass', () => {
  for (const X of [0, 0.5, 1.0]) {
    const res = solveMicasHydrogenation({ oncbKmolH: 100, h2KmolH: 260, conversion: X });
    assert.ok(Math.abs(res.reaction.extentKmolH - 50 * X) < 1e-9);
    assert.ok(Math.abs(res.summary.massClosureKgH) < 1e-8);
  }
  const zero = solveMicasHydrogenation({ oncbKmolH: 100, h2KmolH: 260, conversion: 0 });
  assert.equal(zero.summary.productDcbKmolH, 0);
  assert.ok(Math.abs(zero.summary.unreactedOncbKmolH - 100) < 1e-9);
});

test('5. Unit-by-unit mass balance across R-101 and V-101', () => {
  const res = solveMicasHydrogenation({ oncbKmolH: 100, h2KmolH: 260, tolueneKmolH: 20, conversion: 0.92 });
  const byId = Object.fromEntries(res.streams.map(s => [s.id, s]));

  // R-101: S-101 + S-102 = S-103
  assert.ok(Math.abs((byId['S-101'].totalKgH + byId['S-102'].totalKgH) - byId['S-103'].totalKgH) < 1e-8);
  // V-101: S-103 = S-104 + S-105
  assert.ok(Math.abs(byId['S-103'].totalKgH - (byId['S-104'].totalKgH + byId['S-105'].totalKgH)) < 1e-8);
  // Species-level pass-through check
  assert.ok(Math.abs(byId['S-104'].moles['3,3-DCB'] - 46) < 1e-9);
  assert.ok(Math.abs(byId['S-104'].moles.ONCB - 8) < 1e-9);
  assert.ok(Math.abs(byId['S-105'].moles.H2 - 30) < 1e-9, '260 - 5*46 = 30 kmol/h H2 offgas');
});

test('6. Toluene is inert and passes through unchanged; offgas split is prescribed, not VLE', () => {
  const res = solveMicasHydrogenation({ oncbKmolH: 100, h2KmolH: 260, tolueneKmolH: 35, conversion: 0.95, h2ToOffgas: 0.8 });
  const byId = Object.fromEntries(res.streams.map(s => [s.id, s]));
  assert.ok(Math.abs(byId['S-101'].moles.C7H8 - 35) < 1e-9);
  assert.ok(Math.abs(byId['S-104'].moles.C7H8 - 35) < 1e-9);
  assert.ok(Math.abs(byId['S-105'].moles.C7H8) < 1e-9);
  // Unreacted H2 = 260 - 5*47.5 = 22.5; 80% to offgas
  assert.ok(Math.abs(byId['S-105'].moles.H2 - 22.5 * 0.8) < 1e-9);
  assert.ok(Math.abs(byId['S-104'].moles.H2 - 22.5 * 0.2) < 1e-9);
  assert.ok(Math.abs(res.summary.massClosureKgH) < 1e-8);
});

test('7. Invalid inputs throw explicit errors', () => {
  assert.throws(() => solveMicasHydrogenation({ oncbKmolH: -1, h2KmolH: 10 }));
  assert.throws(() => solveMicasHydrogenation({ oncbKmolH: 10, h2KmolH: NaN }));
  assert.throws(() => solveMicasHydrogenation({ oncbKmolH: 0, h2KmolH: 0 }));
  assert.throws(() => solveMicasHydrogenation({ oncbKmolH: 10, h2KmolH: 10, conversion: -0.1 }));
  assert.throws(() => solveMicasHydrogenation({ oncbKmolH: 10, h2KmolH: 10, conversion: 1.01 }));
  assert.throws(() => solveMicasHydrogenation({ oncbKmolH: 10, h2KmolH: 10, h2ToOffgas: 1.2 }));
  assert.throws(() => solveMicasHydrogenation({ oncbKmolH: 10, h2KmolH: 10, tolueneKmolH: -5 }));
});

test('8. Honest model disclosure: educational label, no fake kinetics or enthalpy', () => {
  assert.equal(MODEL_META.routeId, 'micas-educational');
  assert.equal(MODEL_META.modelLabel, 'EDUCATIONAL — PRESCRIBED CONVERSION');
  assert.equal(MODEL_META.kineticsModeled, false);
  assert.equal(MODEL_META.vleModeled, false);
  assert.equal(MODEL_META.enthalpyModeled, false);
  assert.match(MODEL_META.honestyNote, /NOT modeled/);

  const res = solveMicasHydrogenation({ oncbKmolH: 100, h2KmolH: 260, conversion: 0.95 });
  assert.equal(res.reaction.dHRxn298KjKmol, null);
  assert.equal(res.reaction.dHRxn298Kw, null);
  assert.equal(res.reaction.enthalpyModeled, false);
  assert.match(res.reaction.enthalpyNote, /NOT reported/);
  assert.ok(res.streams.every(s => /EDUCATIONAL — PRESCRIBED CONVERSION/.test(s.quality)));
});

test('9. index.html wiring: engine loaded, card says Open & Start, educational run panel present', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(html.includes('<script src="micas-engine.js"></script>'));
  assert.ok(html.includes('EDUCATIONAL — PRESCRIBED CONVERSION'));
  assert.ok(html.includes('id="micasRunPanel"'));
  assert.ok(html.includes('id="micasRunBtn"'));
  assert.ok(html.includes('id="micasOncbIn"'));
  assert.ok(html.includes('id="micasH2In"'));
  assert.ok(html.includes('id="micasConv"'));
  assert.ok(html.includes('id="ncMicas"'));
  assert.ok(html.includes('function hasMicasSolver()'));
  // Existing label test anchors stay present
  assert.ok(html.includes('Micas') && html.includes('TOPOLOGY ONLY'));
});
