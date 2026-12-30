/* VC-59 — Sourced process-range Antoine sets + latent heats
 * (24 Dec 2026). Sources, all fetched and verified that day:
 *   H2O Antoine 304-333 / 334-363 / 344-373 K: Bridgeman &
 *     Aldrich, J. Heat Transfer 1964, 86, 279-286, coefficients
 *     calculated by NIST (Chemistry WebBook SRD 69, water phase
 *     change page). log10(P/bar) = A - B/(T_K + C) — same form
 *     and units as the repo, no conversion needed.
 *   CH3OH Antoine 353.5-512.63 K: Ambrose, Sprake et al. 1975 /
 *     NIST SRD 69 (methanol phase change page).
 *   dHvap CH3OH 35.21 kJ/mol at 337.7 K: Majer & Svoboda 1985 /
 *     NIST SRD 69. dHvap H2O 40.65 kJ/mol at 373.15 K: IAPWS-95
 *     saturation (2256.4 kJ/kg at 100 C x 18.0153/1000 = 40.65),
 *     Harvey NISTIR 5078 tabulation.
 * Hand checks:
 *   H2O Tb: 1663.125/(5.08354-log10(1.01325))+45.622 = 373.149 K
 *   FUG hand case (F=100,D=50,R=1.65,q=1): V=(R+1)D=132.5;
 *     lambdaD=0.95*35.21+0.05*40.65=35.482 -> Qc=4701.365
 *     lambdaB=0.05*35.21+0.95*40.65=40.378 -> Qr=5350.085
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ideal = require('../thermo/ideal.js');
const vle = require('../thermo/vle.js');
const fug = require('../thermo/fug.js');

test('VC-59 (i): process Antoine sets stored with sources, ambient preserved', () => {
  const h2o = ideal.getComponent('H2O');
  assert.equal(h2o.antoine.T_max_K, 303.15, 'ambient fit preserved');
  assert.equal(h2o.antoine_process.length, 3);
  assert.ok(h2o.antoine_process.every((a) => a.source.includes('Bridgeman')
    && a.source.includes('NIST')), 'water sets sourced');
  const meoh = ideal.getComponent('CH3OH');
  assert.equal(meoh.antoine_process.length, 1);
  assert.ok(meoh.antoine_process[0].source.includes('Ambrose'));
  assert.equal(h2o.delta_hvap.value_kj_mol, 40.65);
  assert.equal(meoh.delta_hvap.value_kj_mol, 35.21);
});

test('VC-59 (ii): pure endpoints at 1 atm now physical', () => {
  assert.ok(Math.abs(vle.boilingTAntoine('H2O', 1.01325) - 373.15) < 0.1,
    'water Tb within 0.1 K of 373.15');
  assert.ok(Math.abs(vle.boilingTAntoine('CH3OH', 1.01325) - 337.70) < 0.05,
    'methanol Tb ~337.7 K');
  // Ambient evaluation unchanged (ambient set still selected).
  assert.ok(Math.abs(ideal.psatAntoine('H2O', 298.15, 'bar') - 0.031667) < 1e-5);
  assert.ok(Math.abs(ideal.psatAntoine('H2O', 373.15, 'bar') - 1.01325) < 0.001);
});

test('VC-59 (iii): x=0.5 bubble recomputed, no extrapolation warning', () => {
  const b = vle.bubbleT(0.5, 1.01325, 'nrtl');
  assert.ok(Math.abs(b.T_K - 345.6786713157) < 1e-6, 'T ' + b.T_K);
  assert.ok(Math.abs(b.yMeoh - 0.7809623359) < 1e-6, 'y ' + b.yMeoh);
  assert.deepEqual(b.warnings, []);
  // Truly outside every set still warns.
  assert.ok(vle.antoineWarnings('H2O', 500).length === 1);
  assert.deepEqual(vle.antoineWarnings('H2O', 350), []);
  assert.deepEqual(vle.antoineWarnings('CH3OH', 370), [],
    'methanol high-T set covers 370 K');
});

test('VC-59 (iv): FUG duties with sourced latent heats match hand-check', () => {
  const hand = { feedFlow: 100, zF: 0.5, xD: 0.95, xB: 0.05, alpha: 2.5, refluxFactor: 1.5, q: 1 };
  const r = fug.shortcutDistillation({ ...hand, components: { light: 'CH3OH', heavy: 'H2O' } });
  assert.ok(Math.abs(r.duties.condenserDuty - 4701.365) < 1e-6, 'Qc ' + r.duties.condenserDuty);
  assert.ok(Math.abs(r.duties.reboilerDuty - 5350.085) < 1e-6, 'Qr ' + r.duties.reboilerDuty);
  assert.ok(r.duties.basis.includes('SHORTCUT'));
  assert.ok(r.warnings.some((w) => w.includes('SHORTCUT estimates')));
});

test('VC-59 (v): duties honestly omitted without data', () => {
  const hand = { feedFlow: 100, zF: 0.5, xD: 0.95, xB: 0.05, alpha: 2.5, refluxFactor: 1.5, q: 1 };
  assert.equal(fug.shortcutDistillation(hand).duties, null);
  const miss = fug.shortcutDistillation({ ...hand, components: { light: 'CH3OH', heavy: 'N2' } });
  assert.equal(miss.duties, null);
  assert.ok(miss.warnings.some((w) => w.includes('missing for N2')));
});

/* --- APPEND MARKER: parent panel-wiring static assertions go below --- */
