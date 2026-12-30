/* NIRA Chemicals V10 — Sourced formation enthalpies wired to reactor.
 * validation/vc-61.test.js — node:test + assert/strict, BACKEND only.
 *
 * Finding (24 Dec 2026): thermo/components.json ALREADY carried
 * delta_hf_298_15_kj_mol + delta_hf_source for all 22 components
 * (gas phase, 298.15 K, NIST SRD 69; reference elements 0 by
 * definition), but the vc-60 reactor looked up other field names
 * and reported the data missing. This slice wires the real field,
 * computes isothermal duty, and solves adiabatic outlet T.
 * Spot-verified against NIST WebBook pages fetched 24 Dec 2026:
 * CO -110.53 (Cox/Wagman CODATA), NH3 -45.94 (CODATA); CH3OH
 * -200.94 sits inside NIST AVG -205 +/- 10 and near ATcT -200.71.
 *
 * Hand arithmetic, CO + 2 H2 -> CH3OH:
 *   dHf: CH3OH -200.94, CO -110.53, H2 0 (kJ/mol)
 *   dHrxn = -200.94 - (-110.53) = -90.41 kJ per mol extent
 *   extent 5 kmol/h -> duty = 5 * -90.41 / 3.6 = -125.569444 kW
 *   (negative = exothermic, heat to remove isothermally)
 *   Adiabatic conversion 0.1 (extent 1): Tout = 598.801 K executed;
 *   sensible-enthalpy rise of outlet = 90.41 MJ/h exactly.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Stream = require('../flowsheet/stream.js');
const { nativeUnits } = require('../flowsheet/unitop.js');
const { enthalpyIG } = require('../thermo/ideal.js');

const PARAMS = {
  stoichiometry: { CO: -1, H2: -2, CH3OH: 1 },
  limitingComponent: 'CO',
  conversion: 0.5
};
const feed = () => new Stream({
  id: 'F1', components: ['CO', 'H2'], molarFlows: [10, 25],
  T: 500, P: 50, phase: 'gas'
});

test('VC-61 (i): dHf coverage — all 22 components sourced, elements zero', () => {
  const db = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', 'thermo', 'components.json'), 'utf8'));
  const keys = Object.keys(db.components);
  assert.equal(keys.length, 22);
  keys.forEach((k) => {
    const rec = db.components[k];
    assert.ok(Number.isFinite(rec.delta_hf_298_15_kj_mol), k + ' dHf finite');
    assert.ok(typeof rec.delta_hf_source === 'string'
      && rec.delta_hf_source.includes('NIST'), k + ' source cites NIST');
  });
  ['H2', 'N2', 'O2', 'Ar', 'Cl2'].forEach((k) =>
    assert.equal(db.components[k].delta_hf_298_15_kj_mol, 0, k + ' reference element'));
  assert.equal(db.components.CO.delta_hf_298_15_kj_mol, -110.53);
  assert.equal(db.components.NH3.delta_hf_298_15_kj_mol, -45.94);
  assert.equal(db.components.CH3OH.delta_hf_298_15_kj_mol, -200.94);
});

test('VC-61 (ii): isothermal duty hand case, sign convention', () => {
  const r = nativeUnits.reactor([feed()], PARAMS);
  assert.ok(Math.abs(r.meta.dutyKw - (-125.56944444444443)) < 1e-9);
  assert.equal(r.meta.reactionDutyKw, r.meta.dutyKw);
  assert.equal(r.outlets[0].T, 500);
  assert.ok(r.meta.dutyNote.includes('heat to remove'), r.meta.dutyNote);
});

test('VC-61 (iii): adiabatic Tout + energy-balance closure', () => {
  const r = nativeUnits.reactor([feed()],
    Object.assign({}, PARAMS, { conversion: 0.1, mode: 'adiabatic' }));
  const T = r.outlets[0].T;
  assert.ok(Math.abs(T - 598.8006329448197) < 1e-6, 'Tout ' + T);
  assert.equal(r.meta.dutyKw, 0);
  assert.ok(Math.abs(r.meta.reactionDutyKw - (-25.113888888888887)) < 1e-9);
  // Independent closure: outlet sensible rise = -extent*dHrxn (MJ/h).
  const hin = 10 * enthalpyIG('CO', 500).h_sensible_kj_mol
    + 25 * enthalpyIG('H2', 500).h_sensible_kj_mol;
  const hout = 9 * enthalpyIG('CO', T).h_sensible_kj_mol
    + 23 * enthalpyIG('H2', T).h_sensible_kj_mol
    + 1 * enthalpyIG('CH3OH', T).h_sensible_kj_mol;
  assert.ok(Math.abs((hout - hin) - 90.41) < 1e-6,
    'closure residual ' + ((hout - hin) - 90.41));
});

test('VC-61 (iv): adiabatic beyond Cp range refuses, endothermic duty positive', () => {
  assert.throws(() => nativeUnits.reactor([feed()],
    Object.assign({}, PARAMS, { mode: 'adiabatic' })),
    /outside the Cp data ranges.*H2/);
  // Steam reforming CH4 + H2O -> CO + 3 H2 is endothermic:
  // dHrxn = -110.53 - (-74.87 - 241.826) = +206.166 kJ/mol.
  const rf = new Stream({
    id: 'F2', components: ['CH4', 'H2O'], molarFlows: [10, 10],
    T: 800, P: 20, phase: 'gas'
  });
  const r = nativeUnits.reactor([rf], {
    stoichiometry: { CH4: -1, H2O: -1, CO: 1, H2: 3 },
    limitingComponent: 'CH4', conversion: 0.5
  });
  assert.ok(Math.abs(r.meta.dutyKw - (5 * 206.166 / 3.6)) < 1e-9,
    'endothermic duty ' + r.meta.dutyKw);
  assert.ok(r.meta.dutyNote.includes('heat to add'), r.meta.dutyNote);
});

/* --- Append marker: panel static tests may be appended below. --- */
