/* NIRA Chemicals V10 — Free builder engine expansion: compressor + pump.
 * validation/vc-54.test.js — node:test + assert/strict, BACKEND only.
 *
 * Verifies: compressor ideal-gas isentropic model (hand case below),
 * discharge-T warning, Cp-range refusal, pump incompressible model
 * (hand case below, user-supplied density), invalid params refused,
 * topology/palette/DoF registration (8 available / 8 refused),
 * solveBuilder end-to-end compressor+pump (closure + disclaimer),
 * and remaining refusals unchanged (reactor sentence verbatim).
 *
 * Hand arithmetic (compressor): pure N2 10 kmol/h, 300 K, 1 -> 4 bar,
 * eta = 0.75. Cp(N2, 300 K) = 29.124787 J/(mol K) (thermo/ideal.js
 * NIST Shomate). gamma = 29.124787 / (29.124787 - 8.314463) = 1.399535.
 * T2s = 300 * 4^((gamma-1)/gamma) = 300 * 4^0.285489 = 445.652 K.
 * T2  = 300 + (445.652 - 300) / 0.75 = 494.202 K (> 473.15 K warn).
 * dH(N2, 300 -> 494.202 K) = 5.685423 kJ/mol (enthalpyIG integral).
 * workKw = 10 * 5.685423 / 3.6 = 15.7928 kW.
 *
 * Hand arithmetic (pump): H2O 10 kmol/h = 10 * 18.0153 = 180.153 kg/h,
 * 1 -> 5 bar (dP = 4e5 Pa), rho = 1000 kg/m3, eta = 0.70.
 * workKw = (180.153/3600) * 4e5 / (1000 * 0.70) / 1000 = 0.028596 kW.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Stream = require('../flowsheet/stream.js');
const { nativeUnits } = require('../flowsheet/unitop.js');
const { compressorOp, pumpOp } = require('../flowsheet/units/native.js');
const { validateTopology } = require('../flowsheet/builder-topology.js');
const palette = require('../flowsheet/builder-palette.js');
const { specificationChecklist } = require('../flowsheet/builder-dof.js');
const { solveBuilder } = require('../flowsheet/builder-solve.js');


const gasFeed = (over) => new Stream(Object.assign({
  id: 'F1', components: ['N2'], molarFlows: [10],
  T: 300, P: 1, phase: 'gas'
}, over || {}));
const liquidFeed = (over) => new Stream(Object.assign({
  id: 'F2', components: ['H2O'], molarFlows: [10],
  T: 300, P: 1, phase: 'liquid'
}, over || {}));

test('VC-54 (i): compressor hand case — T2, work, discharge warning', () => {
  const r = nativeUnits.compressor([gasFeed()], { outletP_bar: 4, efficiency: 0.75 });
  assert.equal(r.outlets.length, 1);
  assert.equal(r.outlets[0].P, 4);
  assert.ok(Math.abs(r.meta.gamma - 1.399535) < 1e-6, 'gamma ' + r.meta.gamma);
  assert.ok(Math.abs(r.meta.outletTIsentropic_K - 445.652) < 1e-3,
    'T2s ' + r.meta.outletTIsentropic_K);
  assert.ok(Math.abs(r.outlets[0].T - 494.202) < 1e-3, 'T2 ' + r.outlets[0].T);
  assert.ok(Math.abs(r.meta.workKw - 15.7928) < 1e-3, 'workKw ' + r.meta.workKw);
  assert.equal(r.meta.solverSignature, 'compressor_isentropic_ig');
  assert.ok(r.meta.note.includes('Real-gas Z'), r.meta.note);
  assert.ok(r.meta.warnings.some((w) => w.includes('473.15')),
    'discharge-T warning above 200 C');
  assert.deepEqual(r.outlets[0].molarFlows, [10], 'composition/flows unchanged');
});

test('VC-54 (ii): compressor refuses invalid params and Cp extrapolation', () => {
  assert.throws(() => nativeUnits.compressor([gasFeed()], { efficiency: 0.75 }),
    /outletP_bar.*required/);
  assert.throws(() => nativeUnits.compressor([gasFeed()], { outletP_bar: 4 }),
    /efficiency.*required/);
  assert.throws(() => nativeUnits.compressor([gasFeed()], { outletP_bar: 1, efficiency: 0.75 }),
    /must be above inlet pressure/);
  assert.throws(() => nativeUnits.compressor([gasFeed()], { outletP_bar: 0.5, efficiency: 0.75 }),
    /must be above inlet pressure/);
  assert.throws(() => nativeUnits.compressor([gasFeed()], { outletP_bar: 4, efficiency: 0 }),
    /\(0, 1\]/);
  assert.throws(() => nativeUnits.compressor([gasFeed()], { outletP_bar: 4, efficiency: 1.2 }),
    /\(0, 1\]/);
  // N2 Cp range is 100-500 K: ratio 8 at eta 0.7 -> T2 far above 500 K.
  assert.throws(() => nativeUnits.compressor([gasFeed()], { outletP_bar: 8, efficiency: 0.7 }),
    /above the Cp data range for "N2" \(100-500 K\)/);
});

test('VC-54 (iii): pump hand case — work, T unchanged, density note', () => {
  const r = nativeUnits.pump([liquidFeed()],
    { outletP_bar: 5, efficiency: 0.7, density_kg_m3: 1000 });
  assert.equal(r.outlets[0].P, 5);
  assert.equal(r.outlets[0].T, 300, 'temperature rise NOT modeled');
  assert.ok(Math.abs(r.meta.workKw - 0.028596) < 1e-6, 'workKw ' + r.meta.workKw);
  assert.equal(r.meta.solverSignature, 'pump_incompressible');
  assert.ok(r.meta.note.includes('user-supplied density'), r.meta.note);
  assert.deepEqual(r.outlets[0].molarFlows, [10]);
});

test('VC-54 (iv): pump refuses invalid params (density never defaulted)', () => {
  assert.throws(() => nativeUnits.pump([liquidFeed()], { outletP_bar: 5, efficiency: 0.7 }),
    /density_kg_m3.*required/);
  assert.throws(() => nativeUnits.pump([liquidFeed()],
    { outletP_bar: 5, efficiency: 0.7, density_kg_m3: 0 }), /> 0/);
  assert.throws(() => nativeUnits.pump([liquidFeed()],
    { outletP_bar: 1, efficiency: 0.7, density_kg_m3: 1000 }),
    /must be above inlet pressure/);
  assert.throws(() => nativeUnits.pump([liquidFeed()],
    { outletP_bar: 5, efficiency: 1.5, density_kg_m3: 1000 }), /\(0, 1\]/);
});

test('VC-54 (v): factories carry SIMPLIFIED STEADY-STATE label + kinds', () => {
  assert.equal(compressorOp({}).honestyLabel, 'SIMPLIFIED STEADY-STATE');
  assert.equal(pumpOp({}).honestyLabel, 'SIMPLIFIED STEADY-STATE');
  assert.equal(compressorOp({}).kind, 'compressor');
  assert.equal(pumpOp({}).kind, 'pump');
});

const topoWith = (unit) => ({
  units: [unit],
  streams: [],
  feeds: [{ id: 'F1', components: ['N2'], molarFlows: [10], T: 300, P: 1, phase: 'gas' }],
  tears: []
});

test('VC-54 (vi): topology accepts compressor/pump, rejects bad params/arity', () => {
  const okC = validateTopology(topoWith(
    { id: 'K-1', kind: 'compressor', inputs: ['F1'], outputs: ['COUT'],
      params: { outletP_bar: 4, efficiency: 0.75 } }));
  assert.equal(okC.valid, true, okC.errors.join(' '));
  const okP = validateTopology(topoWith(
    { id: 'P-1', kind: 'pump', inputs: ['F1'], outputs: ['POUT'],
      params: { outletP_bar: 5, efficiency: 0.7, density_kg_m3: 1000 } }));
  assert.equal(okP.valid, true, okP.errors.join(' '));
  const badEta = validateTopology(topoWith(
    { id: 'K-1', kind: 'compressor', inputs: ['F1'], outputs: ['COUT'],
      params: { outletP_bar: 4, efficiency: 2 } }));
  assert.equal(badEta.valid, false);
  assert.ok(badEta.errors.some((e) => e.includes('efficiency')), badEta.errors.join(' '));
  const badRho = validateTopology(topoWith(
    { id: 'P-1', kind: 'pump', inputs: ['F1'], outputs: ['POUT'],
      params: { outletP_bar: 5, efficiency: 0.7 } }));
  assert.equal(badRho.valid, false);
  assert.ok(badRho.errors.some((e) => e.includes('density_kg_m3')), badRho.errors.join(' '));
  const badArity = validateTopology(topoWith(
    { id: 'K-1', kind: 'compressor', inputs: ['F1'], outputs: ['A', 'B'],
      params: { outletP_bar: 4, efficiency: 0.75 } }));
  assert.equal(badArity.valid, false);
  assert.ok(badArity.errors.some((e) => e.includes('exactly 1 output')), badArity.errors.join(' '));
});

test('VC-54 (vii): palette 10 available / 7 refused (vc-60), entries honest', () => {
  assert.deepEqual(palette.SOLVER_KINDS,
    ['mixer', 'splitter', 'separator', 'flash', 'reactor', 'compressor', 'pump', 'valve', 'heater', 'exchanger']);
  assert.deepEqual(palette.REFUSAL_KINDS,
    ['column', 'tank', 'psa', 'membrane', 'filter', 'dryer', 'crystallizer']);
  assert.equal(palette.PALETTE.length, 17);
  const comp = palette.getPaletteEntry('compressor');
  assert.equal(comp.available, true);
  assert.equal(comp.honestyLabel, 'SIMPLIFIED STEADY-STATE');
  assert.ok(comp.note.includes('Real-gas compressibility'), comp.note);
  const pump = palette.getPaletteEntry('pump');
  assert.equal(pump.available, true);
  assert.ok(pump.note.includes('NPSH'), pump.note);
  assert.ok(pump.params.some((x) => x.name === 'density_kg_m3' && x.required));
});

test('VC-54 (viii): DoF checklist flags missing params + P order', () => {
  const missing = specificationChecklist(topoWith(
    { id: 'K-1', kind: 'compressor', inputs: ['F1'], outputs: ['COUT'], params: {} }));
  assert.equal(missing.ready, false);
  assert.ok(missing.items.some((i) => i.level === 'error' && i.text.includes('outletP_bar')));
  assert.ok(missing.items.some((i) => i.level === 'error' && i.text.includes('efficiency')));
  const badOrder = specificationChecklist(topoWith(
    { id: 'P-1', kind: 'pump', inputs: ['F1'], outputs: ['POUT'],
      params: { outletP_bar: 0.5, efficiency: 0.7, density_kg_m3: 1000 } }));
  assert.equal(badOrder.ready, false);
  assert.ok(badOrder.items.some((i) => i.text.includes('must be above inlet feed pressure')));
  const ok = specificationChecklist(topoWith(
    { id: 'K-1', kind: 'compressor', inputs: ['F1'], outputs: ['COUT'],
      params: { outletP_bar: 4, efficiency: 0.75 } }));
  assert.equal(ok.ready, true, ok.items.map((i) => i.text).join(' '));
});

test('VC-54 (ix): solveBuilder end-to-end compressor+pump, closure + disclaimer', () => {
  const topo = {
    units: [
      { id: 'K-1', kind: 'compressor', inputs: ['F1'], outputs: ['COUT'],
        params: { outletP_bar: 4, efficiency: 0.75 } },
      { id: 'P-1', kind: 'pump', inputs: ['F2'], outputs: ['POUT'],
        params: { outletP_bar: 5, efficiency: 0.7, density_kg_m3: 1000 } }
    ],
    streams: [],
    feeds: [
      { id: 'F1', components: ['N2'], molarFlows: [10], T: 300, P: 1, phase: 'gas' },
      { id: 'F2', components: ['H2O'], molarFlows: [10], T: 300, P: 1, phase: 'liquid' }
    ],
    tears: [],
    designations: { product: 'COUT' }
  };
  const r = solveBuilder(topo);
  assert.equal(r.converged, true);
  const cout = r.streams.find((s) => s.id === 'COUT');
  const pout = r.streams.find((s) => s.id === 'POUT');
  assert.equal(cout.P, 4);
  assert.ok(Math.abs(cout.T - 494.202) < 1e-3, 'COUT T ' + cout.T);
  assert.equal(pout.P, 5);
  assert.equal(pout.T, 300);
  assert.ok(r.overallClosureKgH < 1e-9, 'overall closure ' + r.overallClosureKgH);
  assert.ok(r.unitClosures.every((c) => c.closureKgH < 1e-9));
  assert.ok(r.disclaimer.includes('compressor, pump'), r.disclaimer);
  assert.ok(r.disclaimer.includes('real-gas Z'), r.disclaimer);
  assert.ok(r.disclaimer.includes('user-supplied density'), r.disclaimer);
});

test('VC-54 (x): remaining refusals unchanged; reactor unlocked (vc-60)', () => {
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

/* --- Panel wiring section (parent, compressor/pump step): panel is
 * palette-driven; static assertion locks the truthful intro. --- */
const fs = require('node:fs');
const path = require('node:path');

test('VC-54 (xi): builder intro names eight solver ops (static)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(html.includes('mixer, splitter, separator, flash, heater/cooler, valve, compressor, pump'),
    'panel intro names the eight solver ops truthfully');
});
