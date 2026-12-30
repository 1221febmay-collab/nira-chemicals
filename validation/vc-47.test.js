/* NIRA Chemicals V10 — Free builder engine expansion: heater/cooler + valve.
 * validation/vc-47.test.js — node:test + assert/strict, BACKEND only.
 *
 * Verifies: heater duty from ideal-gas Cp sensible-enthalpy integrals
 * (hand-computed case below), cooler negative duty, Cp-range refusal
 * (no extrapolation), valve let-down + invalid outlet pressure errors,
 * topology validation for the two new kinds, palette counts
 * (6 available / 10 refused), DoF checklist rules, solveBuilder
 * end-to-end with heater+valve (mass closure + honest disclaimer),
 * and that the remaining refusals are unchanged (reactor sentence
 * verbatim).
 *
 * Hand arithmetic (heater case): feed H2 10 kmol/h + N2 5 kmol/h at
 * 300 K, outletT_K = 400 K. Sensible enthalpies from thermo/ideal.js
 * enthalpyIG (NIST Shomate): H2 H_sens(300)=0.053360, H_sens(400)=
 * 2.959000 kJ/mol -> dH=2.905640; N2 H_sens(300)=0.053880,
 * H_sens(400)=2.971302 -> dH=2.917422 kJ/mol.
 * dutyKw = (10*2.905640 + 5*2.917422) / 3.6 = 43.64351 / 3.6
 *        = 12.1232 kW. Sanity: Cp ~ 29 J/(mol K) * 100 K = 2.9 kJ/mol.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Stream = require('../flowsheet/stream.js');
const { nativeUnits } = require('../flowsheet/unitop.js');
const { heaterOp, valveOp } = require('../flowsheet/units/native.js');
const { validateTopology } = require('../flowsheet/builder-topology.js');
const palette = require('../flowsheet/builder-palette.js');
const { specificationChecklist } = require('../flowsheet/builder-dof.js');
const { solveBuilder } = require('../flowsheet/builder-solve.js');


const feedStream = (over) => new Stream(Object.assign({
  id: 'F1', components: ['H2', 'N2'], molarFlows: [10, 5],
  T: 300, P: 10, phase: 'gas'
}, over || {}));

test('VC-47 (i): heater duty matches hand-computed Cp integral', () => {
  const r = nativeUnits.heater([feedStream()], { outletT_K: 400 });
  assert.equal(r.outlets.length, 1);
  assert.equal(r.outlets[0].T, 400);
  assert.equal(r.outlets[0].P, 10, 'heater claims no pressure drop');
  assert.deepEqual(r.outlets[0].components, ['H2', 'N2']);
  assert.deepEqual(r.outlets[0].molarFlows, [10, 5], 'composition/flows unchanged');
  assert.equal(r.meta.solverSignature, 'heater_cp');
  assert.ok(Math.abs(r.meta.dutyKw - 12.123197273032416) < 1e-9,
    'dutyKw hand case: got ' + r.meta.dutyKw);
});

test('VC-47 (ii): cooler duty is negative, same magnitude reversed', () => {
  const r = nativeUnits.heater([feedStream({ T: 400 })], { outletT_K: 300 });
  assert.equal(r.outlets[0].T, 300);
  assert.ok(Math.abs(r.meta.dutyKw - (-12.123197273032416)) < 1e-9,
    'cooler dutyKw: got ' + r.meta.dutyKw);
});

test('VC-47 (iii): heater refuses missing/invalid outletT_K and Cp extrapolation', () => {
  assert.throws(() => nativeUnits.heater([feedStream()], {}), /outletT_K.*required/);
  assert.throws(() => nativeUnits.heater([feedStream()], { outletT_K: 0 }), /> 0/);
  assert.throws(() => nativeUnits.heater([feedStream()], { outletT_K: NaN }), /> 0/);
  // N2 Cp data range is 100-500 K (thermo/components.json): 600 K refused.
  assert.throws(() => nativeUnits.heater([feedStream()], { outletT_K: 600 }),
    /above the Cp data range for "N2" \(100-500 K\)/);
  assert.throws(() => nativeUnits.heater([feedStream({ T: 600 })], { outletT_K: 400 }),
    /above the Cp data range for "N2"/);
});

test('VC-47 (iv): valve let-down, JT note, invalid outlet pressure errors', () => {
  const r = nativeUnits.valve([feedStream()], { outletP_bar: 4 });
  assert.equal(r.outlets[0].P, 4);
  assert.equal(r.outlets[0].T, 300, 'valve outlet T equals inlet T (JT not modeled)');
  assert.deepEqual(r.outlets[0].molarFlows, [10, 5]);
  assert.equal(r.meta.solverSignature, 'valve_dp');
  assert.equal(r.meta.deltaP_bar, 6);
  assert.ok(r.meta.note.includes('Joule-Thomson'), 'JT not-modeled note present');
  assert.throws(() => nativeUnits.valve([feedStream()], {}), /outletP_bar.*required/);
  assert.throws(() => nativeUnits.valve([feedStream()], { outletP_bar: 0 }), /> 0/);
  assert.throws(() => nativeUnits.valve([feedStream()], { outletP_bar: 10 }),
    /must be below inlet pressure/);
  assert.throws(() => nativeUnits.valve([feedStream()], { outletP_bar: 12 }),
    /must be below inlet pressure/);
});

test('VC-47 (v): factories carry SIMPLIFIED STEADY-STATE label + required params', () => {
  assert.equal(heaterOp({}).honestyLabel, 'SIMPLIFIED STEADY-STATE');
  assert.equal(valveOp({}).honestyLabel, 'SIMPLIFIED STEADY-STATE');
  assert.equal(heaterOp({}).kind, 'heater');
  assert.equal(valveOp({}).kind, 'valve');
});

const topoWith = (unit) => ({
  units: [unit],
  streams: [],
  feeds: [{ id: 'F1', components: ['H2', 'N2'], molarFlows: [10, 5], T: 300, P: 10, phase: 'gas' }],
  tears: []
});

test('VC-47 (vi): topology validation accepts heater/valve, rejects bad params/arity', () => {
  const okH = validateTopology(topoWith(
    { id: 'HX-1', kind: 'heater', inputs: ['F1'], outputs: ['HOUT'], params: { outletT_K: 400 } }));
  assert.equal(okH.valid, true, okH.errors.join(' '));
  const okV = validateTopology(topoWith(
    { id: 'V-1', kind: 'valve', inputs: ['F1'], outputs: ['VOUT'], params: { outletP_bar: 4 } }));
  assert.equal(okV.valid, true, okV.errors.join(' '));
  const badH = validateTopology(topoWith(
    { id: 'HX-1', kind: 'heater', inputs: ['F1'], outputs: ['HOUT'], params: {} }));
  assert.equal(badH.valid, false);
  assert.ok(badH.errors.some((e) => e.includes('outletT_K')), badH.errors.join(' '));
  const badV = validateTopology(topoWith(
    { id: 'V-1', kind: 'valve', inputs: ['F1'], outputs: ['VOUT'], params: { outletP_bar: -1 } }));
  assert.equal(badV.valid, false);
  assert.ok(badV.errors.some((e) => e.includes('outletP_bar')), badV.errors.join(' '));
  const badArity = validateTopology(topoWith(
    { id: 'HX-1', kind: 'heater', inputs: ['F1'], outputs: ['A', 'B'], params: { outletT_K: 400 } }));
  assert.equal(badArity.valid, false);
  assert.ok(badArity.errors.some((e) => e.includes('exactly 1 output')), badArity.errors.join(' '));
});

test('VC-47 (vii): palette counts 10 available / 7 refused (vc-60), entries honest', () => {
  assert.deepEqual(palette.SOLVER_KINDS,
    ['mixer', 'splitter', 'separator', 'flash', 'reactor', 'compressor', 'pump', 'valve', 'heater', 'exchanger']);
  assert.deepEqual(palette.REFUSAL_KINDS,
    ['column', 'tank', 'psa', 'membrane', 'filter', 'dryer', 'crystallizer']);
  const heater = palette.getPaletteEntry('heater');
  assert.equal(heater.available, true);
  assert.equal(heater.honestyLabel, 'SIMPLIFIED STEADY-STATE');
  assert.ok(heater.note.includes('LMTD sizing are NOT modeled'));
  const valve = palette.getPaletteEntry('valve');
  assert.equal(valve.available, true);
  assert.ok(valve.note.includes('Joule-Thomson'));
  assert.equal(palette.getPaletteEntry('exchanger').available, true,
    'exchanger unlocked by vc-55 as its own kind (heater remains utility-only)');
});

test('VC-47 (viii): DoF checklist flags missing heater/valve params + valve P order', () => {
  const missing = specificationChecklist(topoWith(
    { id: 'HX-1', kind: 'heater', inputs: ['F1'], outputs: ['HOUT'], params: {} }));
  assert.equal(missing.ready, false);
  assert.ok(missing.items.some((i) => i.level === 'error' && i.text.includes('outletT_K')));
  const badValve = specificationChecklist(topoWith(
    { id: 'V-1', kind: 'valve', inputs: ['F1'], outputs: ['VOUT'], params: { outletP_bar: 12 } }));
  assert.equal(badValve.ready, false);
  assert.ok(badValve.items.some((i) => i.text.includes('must be below inlet feed pressure')));
  const ok = specificationChecklist(topoWith(
    { id: 'V-1', kind: 'valve', inputs: ['F1'], outputs: ['VOUT'], params: { outletP_bar: 4 } }));
  assert.equal(ok.ready, true, ok.items.map((i) => i.text).join(' '));
});

test('VC-47 (ix): solveBuilder end-to-end heater+valve, closure + disclaimer', () => {
  const topo = {
    units: [
      { id: 'HX-1', kind: 'heater', inputs: ['F1'], outputs: ['HOUT'], params: { outletT_K: 400 } },
      { id: 'V-1', kind: 'valve', inputs: ['HOUT'], outputs: ['VOUT'], params: { outletP_bar: 4 } }
    ],
    streams: [],
    feeds: [{ id: 'F1', components: ['H2', 'N2'], molarFlows: [10, 5], T: 300, P: 10, phase: 'gas' }],
    tears: [],
    designations: { product: 'VOUT' }
  };
  const r = solveBuilder(topo);
  assert.equal(r.converged, true);
  const hout = r.streams.find((s) => s.id === 'HOUT');
  const vout = r.streams.find((s) => s.id === 'VOUT');
  assert.equal(hout.T, 400);
  assert.equal(hout.P, 10);
  assert.equal(vout.T, 400);
  assert.equal(vout.P, 4);
  // Mass: 10*2.01588 + 5*28.0134 = 20.1588 + 140.067 = 160.2258 kg/h.
  assert.ok(Math.abs(r.prodMass - 160.2258) < 1e-9, 'prodMass ' + r.prodMass);
  assert.ok(r.overallClosureKgH < 1e-9, 'overall closure ' + r.overallClosureKgH);
  assert.ok(r.unitClosures.every((c) => c.closureKgH < 1e-9));
  assert.ok(r.disclaimer.includes('heater, valve'), r.disclaimer);
  assert.ok(r.disclaimer.includes('ideal-gas Cp'), r.disclaimer);
  assert.ok(r.disclaimer.includes('Joule-Thomson NOT modeled'), r.disclaimer);
});

test('VC-47 (x): remaining refusals unchanged; reactor unlocked (vc-60)', () => {
  const v = validateTopology(topoWith(
    { id: 'R-1', kind: 'reactor', inputs: ['F1'], outputs: ['ROUT'], params: {} }));
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes('"stoichiometry"')), v.errors.join(' '));
  assert.equal(palette.getPaletteEntry('reactor').available, true);
  const chk = specificationChecklist(topoWith(
    { id: 'C-1', kind: 'column', inputs: ['F1'], outputs: ['COUT'], params: {} }));
  assert.equal(chk.ready, false);
  assert.ok(chk.items.some((i) => i.text.includes(
    'No validated distillation-column model in the free builder v1 — stage-by-stage equilibrium is not modeled.')));
});

/* --- Append marker: parent panel-wiring static assertions go below. --- */

/* --- Panel wiring section (parent, heater/valve wiring step): the
 * builder panel is palette-driven, so heater/valve appear with param
 * inputs automatically; static assertions lock that contract plus
 * the truthful panel intro. --- */
const fs = require('node:fs');
const path = require('node:path');

test('VC-47 (xi): builder panel is palette-driven for new kinds (static)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(html.includes('function renderParams()'),
    'panel renders param inputs from palette entries');
  assert.ok(html.includes('function readParams(entry)'),
    'panel reads params generically from palette entries');
  assert.ok(html.includes('mixer, splitter, separator, flash, heater/cooler, valve'),
    'panel intro names the six solver ops truthfully');
  assert.ok(!html.includes('no results table in this slice'),
    'stale slice-3 intro text removed');
});
