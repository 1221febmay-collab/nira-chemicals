/* NIRA Chemicals V10 — Free builder engine expansion: heat exchanger.
 * validation/vc-55.test.js — node:test + assert/strict, BACKEND only.
 *
 * Verifies: two-stream exchanger (inputs [hot, cold], outputs
 * [hotOut, coldOut]) specified by hotOutletT_K, duty + cold outlet
 * from ideal-gas Cp sensible-enthalpy integrals (hand case below),
 * countercurrent LMTD, area only with user-supplied U_W_m2K,
 * temperature-cross and Cp-range refusals, topology/palette/DoF
 * registration (9 available / 8 refused, palette 17 entries — the
 * exchanger is a NEW entry; heater had replaced the old refused
 * exchanger entry in vc-47, so no refusal text was removed),
 * solveBuilder end-to-end closure + disclaimer, and remaining
 * refusals unchanged (reactor sentence verbatim).
 *
 * Hand arithmetic: hot N2 10 kmol/h, 400 -> 350 K; cold H2
 * 10 kmol/h at 300 K (enthalpyIG sensible enthalpies, kJ/mol):
 *   hN2(400) = 2.971302, hN2(350) = 1.511054
 *   duty = 10 * (2.971302 - 1.511054) / 3.6 = 4.056244 kW
 *   hH2(300) = 0.053360; target hH2 = 0.053360 + 1.460248
 *            = 1.513608 kJ/mol  ->  cold outlet T = 350.392 K
 *   approaches: hot end 400 - 350.392 = 49.608 K,
 *               cold end 350 - 300 = 50 K
 *   LMTD = (49.608 - 50) / ln(49.608 / 50) = 49.804 K
 *   area at U = 500 W/m2/K: A = 4056.244 / (500 * 49.804)
 *            = 0.162889 m2
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Stream = require('../flowsheet/stream.js');
const { nativeUnits } = require('../flowsheet/unitop.js');
const { exchangerOp } = require('../flowsheet/units/native.js');
const { validateTopology } = require('../flowsheet/builder-topology.js');
const palette = require('../flowsheet/builder-palette.js');
const { specificationChecklist } = require('../flowsheet/builder-dof.js');
const { solveBuilder } = require('../flowsheet/builder-solve.js');
const { graphToTopology } = require('../flowsheet/builder-graph.js');


const hotFeed = (over) => new Stream(Object.assign({
  id: 'H1', components: ['N2'], molarFlows: [10],
  T: 400, P: 5, phase: 'gas'
}, over || {}));
const coldFeed = (over) => new Stream(Object.assign({
  id: 'C1', components: ['H2'], molarFlows: [10],
  T: 300, P: 2, phase: 'gas'
}, over || {}));

const topoWith = (unit) => ({
  units: [unit],
  streams: [],
  feeds: [
    { id: 'H1', components: ['N2'], molarFlows: [10], T: 400, P: 5, phase: 'gas' },
    { id: 'C1', components: ['H2'], molarFlows: [10], T: 300, P: 2, phase: 'gas' }
  ],
  tears: []
});
const hxUnit = (params) => ({
  id: 'E-1', kind: 'exchanger', inputs: ['H1', 'C1'],
  outputs: ['HOUT', 'COUT'], params: params || { hotOutletT_K: 350 }
});

test('VC-55 (i): exchanger hand case — duty, cold outlet, LMTD, no-U area', () => {
  const r = nativeUnits.exchanger([hotFeed(), coldFeed()], { hotOutletT_K: 350 });
  assert.equal(r.outlets.length, 2);
  assert.equal(r.outlets[0].T, 350, 'hot outlet is the specification');
  assert.equal(r.outlets[0].P, 5, 'no hot-side pressure drop claimed');
  assert.equal(r.outlets[1].P, 2, 'no cold-side pressure drop claimed');
  assert.deepEqual(r.outlets[0].molarFlows, [10]);
  assert.deepEqual(r.outlets[1].molarFlows, [10]);
  assert.ok(Math.abs(r.meta.dutyKw - 4.056244) < 1e-6, 'dutyKw ' + r.meta.dutyKw);
  assert.ok(Math.abs(r.outlets[1].T - 350.392) < 1e-3, 'cold outlet T ' + r.outlets[1].T);
  assert.ok(Math.abs(r.meta.coldOutletT_K - 350.392) < 1e-3);
  assert.ok(Math.abs(r.meta.lmtd_K - 49.804) < 1e-3, 'LMTD ' + r.meta.lmtd_K);
  assert.ok(Math.abs(r.meta.approachColdEnd_K - 50) < 1e-9);
  assert.equal(r.meta.solverSignature, 'exchanger_cp_lmtd');
  assert.equal(r.meta.area_m2, null, 'no area invented without U');
  assert.ok(r.meta.areaNote.includes('U_W_m2K'), r.meta.areaNote);
  assert.ok(r.meta.note.includes('fouling NOT modeled'), r.meta.note);
});

test('VC-55 (ii): area computed only with user-supplied U', () => {
  const r = nativeUnits.exchanger([hotFeed(), coldFeed()],
    { hotOutletT_K: 350, U_W_m2K: 500 });
  assert.ok(Math.abs(r.meta.area_m2 - 0.162889) < 1e-6, 'area ' + r.meta.area_m2);
  assert.equal(r.meta.U_W_m2K, 500);
  assert.throws(() => nativeUnits.exchanger([hotFeed(), coldFeed()],
    { hotOutletT_K: 350, U_W_m2K: 0 }), /U_W_m2K/);
  assert.throws(() => nativeUnits.exchanger([hotFeed(), coldFeed()],
    { hotOutletT_K: 350, U_W_m2K: NaN }), /U_W_m2K/);
});

test('VC-55 (iii): invalid spec and temperature cross refused plainly', () => {
  assert.throws(() => nativeUnits.exchanger([hotFeed(), coldFeed()], {}),
    /hotOutletT_K.*required/);
  assert.throws(() => nativeUnits.exchanger([hotFeed(), coldFeed()],
    { hotOutletT_K: 0 }), /> 0/);
  assert.throws(() => nativeUnits.exchanger([hotFeed()],
    { hotOutletT_K: 350 }), /exactly 2 inlets/);
  // Hot side must cool.
  assert.throws(() => nativeUnits.exchanger([hotFeed(), coldFeed()],
    { hotOutletT_K: 400 }), /must be below hot inlet/);
  assert.throws(() => nativeUnits.exchanger([hotFeed(), coldFeed()],
    { hotOutletT_K: 420 }), /must be below hot inlet/);
  // Cold-end cross: hot outlet at/below cold inlet.
  assert.throws(() => nativeUnits.exchanger([hotFeed(), coldFeed()],
    { hotOutletT_K: 300 }), /temperature cross/);
  assert.throws(() => nativeUnits.exchanger([hotFeed(), coldFeed()],
    { hotOutletT_K: 290 }), /temperature cross/);
  // Swapped inlets: first inlet is not hotter.
  assert.throws(() => nativeUnits.exchanger([coldFeed(), hotFeed()],
    { hotOutletT_K: 350 }), /\[hot, cold\]/);
  // Hot-end cross: tiny cold flow cannot absorb the duty below ThIn.
  assert.throws(() => nativeUnits.exchanger(
    [hotFeed(), coldFeed({ molarFlows: [1] })], { hotOutletT_K: 350 }),
    /temperature cross/);
});

test('VC-55 (iv): Cp-range extrapolation refused on both sides', () => {
  // N2 Cp range is 100-500 K: hot inlet 600 K refused naming N2 + range.
  assert.throws(() => nativeUnits.exchanger(
    [hotFeed({ T: 600 }), coldFeed()], { hotOutletT_K: 500 }),
    /Cp data range for "N2" \(100-500 K\) on the hot side/);
  // Cold outlet would exceed N2 Cp max on cold side: cold N2 small
  // flow, hot H2 large duty — Cp refusal, not a silent extrapolation.
  assert.throws(() => nativeUnits.exchanger(
    [new Stream({ id: 'H1', components: ['H2'], molarFlows: [100], T: 900, P: 5, phase: 'gas' }),
     new Stream({ id: 'C1', components: ['N2'], molarFlows: [10], T: 300, P: 2, phase: 'gas' })],
    { hotOutletT_K: 800 }),
    /Cp data range for "N2" \(100-500 K\) on the cold side/);
});

test('VC-55 (v): native factory contract', () => {
  const op = exchangerOp({});
  assert.equal(op.kind, 'exchanger');
  assert.equal(op.honestyLabel, 'SIMPLIFIED STEADY-STATE');
  assert.deepEqual(op.inputs, ['HOT-IN', 'COLD-IN']);
  assert.deepEqual(op.outputs, ['HOT-OUT', 'COLD-OUT']);
  const r = op.run([hotFeed(), coldFeed()], { hotOutletT_K: 350 });
  assert.equal(r.outlets.length, 2);
  assert.throws(() => op.run([hotFeed(), coldFeed()], {}), /hotOutletT_K/);
  assert.throws(() => op.run([hotFeed(), coldFeed()],
    { hotOutletT_K: 350, bogus: 1 }), /Unexpected parameter/);
});

test('VC-55 (vi): topology accepts exchanger, rejects bad params/arity', () => {
  const ok = validateTopology(topoWith(hxUnit()));
  assert.equal(ok.valid, true, ok.errors.join(' '));
  const okU = validateTopology(topoWith(hxUnit({ hotOutletT_K: 350, U_W_m2K: 500 })));
  assert.equal(okU.valid, true, okU.errors.join(' '));
  const missing = validateTopology(topoWith(hxUnit({})));
  assert.equal(missing.valid, false);
  assert.ok(missing.errors.some((e) => e.includes('hotOutletT_K')), missing.errors.join(' '));
  const badU = validateTopology(topoWith(hxUnit({ hotOutletT_K: 350, U_W_m2K: -1 })));
  assert.equal(badU.valid, false);
  assert.ok(badU.errors.some((e) => e.includes('U_W_m2K')), badU.errors.join(' '));
  const oneIn = validateTopology(topoWith(
    { id: 'E-1', kind: 'exchanger', inputs: ['H1'], outputs: ['HOUT', 'COUT'],
      params: { hotOutletT_K: 350 } }));
  assert.equal(oneIn.valid, false);
  assert.ok(oneIn.errors.some((e) => e.includes('exactly 2 inputs')), oneIn.errors.join(' '));
  const oneOut = validateTopology(topoWith(
    { id: 'E-1', kind: 'exchanger', inputs: ['H1', 'C1'], outputs: ['HOUT'],
      params: { hotOutletT_K: 350 } }));
  assert.equal(oneOut.valid, false);
  assert.ok(oneOut.errors.some((e) => e.includes('exactly 2 outputs')), oneOut.errors.join(' '));
});

test('VC-55 (vii): palette 10 available / 7 refused (vc-60), entries honest', () => {
  assert.deepEqual(palette.SOLVER_KINDS,
    ['mixer', 'splitter', 'separator', 'flash', 'reactor', 'compressor', 'pump', 'valve', 'heater', 'exchanger']);
  assert.deepEqual(palette.REFUSAL_KINDS,
    ['column', 'tank', 'psa', 'membrane', 'filter', 'dryer', 'crystallizer']);
  assert.equal(palette.PALETTE.length, 17);
  const hx = palette.getPaletteEntry('exchanger');
  assert.equal(hx.available, true);
  assert.equal(hx.minInputs, 2);
  assert.equal(hx.maxInputs, 2);
  assert.equal(hx.minOutputs, 2);
  assert.equal(hx.maxOutputs, 2);
  assert.equal(hx.honestyLabel, 'SIMPLIFIED STEADY-STATE');
  assert.ok(hx.note.includes('fouling are NOT modeled'), hx.note);
  assert.ok(hx.params.some((x) => x.name === 'hotOutletT_K' && x.required));
  assert.ok(hx.params.some((x) => x.name === 'U_W_m2K' && !x.required));
});

test('VC-55 (viii): DoF checklist flags missing/cross params, passes good spec', () => {
  const missing = specificationChecklist(topoWith(hxUnit({})));
  assert.equal(missing.ready, false);
  assert.ok(missing.items.some((i) => i.level === 'error' && i.text.includes('hotOutletT_K')));
  const cross = specificationChecklist(topoWith(hxUnit({ hotOutletT_K: 290 })));
  assert.equal(cross.ready, false);
  assert.ok(cross.items.some((i) => i.text.includes('temperature cross')),
    cross.items.map((i) => i.text).join(' '));
  const badU = specificationChecklist(topoWith(hxUnit({ hotOutletT_K: 350, U_W_m2K: 0 })));
  assert.equal(badU.ready, false);
  assert.ok(badU.items.some((i) => i.text.includes('U_W_m2K')));
  const ok = specificationChecklist(topoWith(hxUnit()));
  assert.equal(ok.ready, true, ok.items.map((i) => i.text).join(' '));
});

test('VC-55 (ix): solveBuilder end-to-end exchanger, closure + disclaimer', () => {
  const topo = topoWith(hxUnit({ hotOutletT_K: 350, U_W_m2K: 500 }));
  topo.designations = { product: 'COUT' };
  const r = solveBuilder(topo);
  assert.equal(r.converged, true);
  const hout = r.streams.find((s) => s.id === 'HOUT');
  const cout = r.streams.find((s) => s.id === 'COUT');
  assert.equal(hout.T, 350);
  assert.equal(hout.P, 5);
  assert.ok(Math.abs(cout.T - 350.392) < 1e-3, 'COUT T ' + cout.T);
  assert.equal(cout.P, 2);
  assert.ok(r.overallClosureKgH < 1e-9, 'overall closure ' + r.overallClosureKgH);
  assert.ok(r.unitClosures.every((c) => c.closureKgH < 1e-9));
  assert.ok(r.disclaimer.includes('exchanger'), r.disclaimer);
  assert.ok(r.disclaimer.includes('countercurrent LMTD'), r.disclaimer);
  assert.ok(r.disclaimer.includes('fouling NOT modeled'), r.disclaimer);
});

test('VC-55 (x): graph reason updated; remaining refusals unchanged', () => {
  const g = graphToTopology({
    nodes: [{ id: 'E1', type: 'exchanger' }],
    edges: []
  });
  assert.equal(g.topology.units.length, 0);
  assert.ok(g.refusals[0].reason.includes('exists in the free builder'),
    g.refusals[0].reason);
  assert.ok(g.refusals[0].reason.includes('[hot, cold]'), g.refusals[0].reason);
  const v = validateTopology(topoWith(
    { id: 'R-1', kind: 'reactor', inputs: ['H1'], outputs: ['ROUT'], params: {} }));
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes('"stoichiometry"')), v.errors.join(' '));
  assert.equal(palette.getPaletteEntry('reactor').available, true);
});

/* --- Append marker: parent panel-wiring static assertions go below. --- */

/* --- Panel wiring section (parent, exchanger step): palette-driven
 * panel; static assertion locks the truthful intro. --- */
const fs = require('node:fs');
const path = require('node:path');

test('VC-55 (xi): builder intro names nine solver ops (static)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(html.includes('heater/cooler, valve, compressor, pump, heat exchanger'),
    'panel intro names the nine solver ops truthfully');
});
