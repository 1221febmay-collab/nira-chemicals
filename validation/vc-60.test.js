/* NIRA Chemicals V10 — Free builder engine expansion: stoichiometric reactor.
 * validation/vc-60.test.js — node:test + assert/strict, BACKEND only.
 *
 * Verifies: prescribed-conversion reactor (1 in / 1 out), extent from
 * limiting-component conversion, mass-balance / negative-outlet /
 * unknown-component / bad-conversion / zero-limiting refusals,
 * adiabatic behaviour (formation-enthalpy data delta_hf_298_15_kj_mol
 * wired in vc-61: duty computed, adiabatic Tout solved inside Cp
 * ranges, refused outside — never extrapolated), registration
 * (10 available / 7 refused, palette still 17 entries — reactor
 * unlocked in place), solveBuilder end-to-end closure + disclaimer
 * segment, and the canvas-graph reason.
 *
 * Hand arithmetic: feed CO 10 + H2 25 kmol/h at 500 K,
 * CO + 2 H2 -> CH3OH (stoichiometry CO -1, H2 -2, CH3OH +1),
 * limiting CO, conversion 0.5:
 *   extent = 10 * 0.5 / 1 = 5 kmol/h
 *   outlet CO = 10 - 5 = 5, H2 = 25 - 10 = 15, CH3OH = 0 + 5 = 5 kmol/h
 *   mass in  = 10*28.0101 + 25*2.01588 = 330.498 kg/h
 *   mass out = 5*28.0101 + 15*2.01588 + 5*32.0419 = 330.4982 kg/h
 *   (0.0002 kg/h gap is MW-table rounding, asserted < 1e-3)
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Stream = require('../flowsheet/stream.js');
const { nativeUnits } = require('../flowsheet/unitop.js');
const { reactorOp } = require('../flowsheet/units/native.js');
const { validateTopology } = require('../flowsheet/builder-topology.js');
const palette = require('../flowsheet/builder-palette.js');
const { specificationChecklist } = require('../flowsheet/builder-dof.js');
const { solveBuilder } = require('../flowsheet/builder-solve.js');
const { graphToTopology } = require('../flowsheet/builder-graph.js');

const RX_PARAMS = {
  stoichiometry: { CO: -1, H2: -2, CH3OH: 1 },
  limitingComponent: 'CO',
  conversion: 0.5
};
const feed = (over) => new Stream(Object.assign({
  id: 'F1', components: ['CO', 'H2'], molarFlows: [10, 25],
  T: 500, P: 50, phase: 'gas'
}, over || {}));
const topoWith = (unit) => ({
  units: [unit],
  streams: [],
  feeds: [{ id: 'F1', components: ['CO', 'H2'], molarFlows: [10, 25], T: 500, P: 50, phase: 'gas' }],
  tears: []
});
const flowOf = (stream, comp) => {
  const i = stream.components.indexOf(comp);
  return i < 0 ? 0 : stream.molarFlows[i];
};

test('VC-60 (i): hand case extent + outlet flows + isothermal duty (vc-61 wiring)', () => {
  const r = nativeUnits.reactor([feed()], RX_PARAMS);
  const out = r.outlets[0];
  assert.equal(r.meta.solverSignature, 'reactor_prescribed_conversion');
  assert.equal(r.meta.extentKmolH, 5);
  assert.equal(flowOf(out, 'CO'), 5);
  assert.equal(flowOf(out, 'H2'), 15);
  assert.equal(flowOf(out, 'CH3OH'), 5);
  assert.equal(out.T, 500, 'isothermal: outlet T equals inlet T');
  assert.equal(out.P, 50);
  // vc-61: sourced dHf wired (CH3OH -200.94, CO -110.53, H2 0):
  // dHrxn = -90.41 kJ/mol, duty = 5 * -90.41 / 3.6 = -125.569 kW.
  assert.ok(Math.abs(r.meta.dutyKw - (-125.56944444444443)) < 1e-9, 'duty ' + r.meta.dutyKw);
  assert.ok(r.meta.dutyNote.includes('exothermic'), r.meta.dutyNote);
  assert.ok(r.meta.note.includes('kinetics'), r.meta.note);
  const massIn = Stream.mass([10, 25], ['CO', 'H2']);
  const massOut = Stream.mass(out.molarFlows, out.components);
  assert.ok(Math.abs(massIn - massOut) < 1e-3, 'mass closure ' + Math.abs(massIn - massOut));
});

test('VC-60 (ii): reactorOp label + schema validation', () => {
  const op = reactorOp({ id: 'RX-1', inputs: ['F1'], outputs: ['ROUT'] });
  assert.equal(op.honestyLabel, 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION');
  const r = op.run([feed()], RX_PARAMS);
  assert.equal(flowOf(r.outlets[0], 'CH3OH'), 5);
  assert.throws(() => op.run([feed()], { stoichiometry: RX_PARAMS.stoichiometry, limitingComponent: 'CO' }),
    /conversion/);
  assert.throws(() => op.run([feed()], Object.assign({}, RX_PARAMS, { conversion: 1.5 })),
    /outside declared bounds|conversion/);
});

test('VC-60 (iii): refusals — unbalanced, negative outlet, unknown, bad conversion, zero limiting', () => {
  assert.throws(() => nativeUnits.reactor([feed()],
    { stoichiometry: { CO: -1, CH3OH: 1 }, limitingComponent: 'CO', conversion: 0.5 }),
    /not mass-balanced/);
  // H2 starved: conversion 1 of CO needs 20 H2, feed has 10.
  assert.throws(() => nativeUnits.reactor(
    [feed({ molarFlows: [10, 10] })],
    Object.assign({}, RX_PARAMS, { conversion: 1 })),
    /"H2" would be negative/);
  assert.throws(() => nativeUnits.reactor([feed()],
    { stoichiometry: { CO: -1, H2: -2, CH3OH: 1, Xe: 0.5 }, limitingComponent: 'CO', conversion: 0.5 }),
    /unknown component "Xe"/);
  assert.throws(() => nativeUnits.reactor([feed()],
    Object.assign({}, RX_PARAMS, { conversion: -0.1 })), /conversion/);
  assert.throws(() => nativeUnits.reactor(
    [feed({ components: ['H2'], molarFlows: [25] })], RX_PARAMS),
    /limiting component "CO" is absent or zero/);
  assert.throws(() => nativeUnits.reactor([feed()],
    Object.assign({}, RX_PARAMS, { limitingComponent: 'CH3OH' })),
    /must be a reactant/);
});

test('VC-60 (iv): adiabatic Tout beyond Cp range refuses (vc-61 wiring)', () => {
  // vc-61: dHf wired; conversion 0.5 adiabatic Tout would exceed the
  // H2 Cp range (max 1000 K) — refused, never extrapolated.
  assert.throws(() => nativeUnits.reactor([feed()],
    Object.assign({}, RX_PARAMS, { mode: 'adiabatic' })),
    /adiabatic outlet T would lie outside the Cp data ranges/);
  assert.throws(() => nativeUnits.reactor([feed()],
    Object.assign({}, RX_PARAMS, { mode: 'cooled' })), /"mode" must be/);
});

test('VC-60 (v): topology arity + param validation', () => {
  const good = validateTopology(topoWith(
    { id: 'RX-1', kind: 'reactor', inputs: ['F1'], outputs: ['ROUT'], params: RX_PARAMS }));
  assert.equal(good.valid, true, good.errors.join(' | '));
  const badConv = validateTopology(topoWith(
    { id: 'RX-1', kind: 'reactor', inputs: ['F1'], outputs: ['ROUT'],
      params: Object.assign({}, RX_PARAMS, { conversion: 2 }) }));
  assert.equal(badConv.valid, false);
  assert.ok(badConv.errors.some((e) => e.includes('"conversion"')), badConv.errors.join(' '));
  const badArity = validateTopology(topoWith(
    { id: 'RX-1', kind: 'reactor', inputs: ['F1'], outputs: ['A', 'B'], params: RX_PARAMS }));
  assert.equal(badArity.valid, false);
  assert.ok(badArity.errors.some((e) => e.includes('exactly 1 output')), badArity.errors.join(' '));
});

test('VC-60 (vi): palette 10 available / 7 refused, reactor entry honest', () => {
  assert.deepEqual(palette.SOLVER_KINDS,
    ['mixer', 'splitter', 'separator', 'flash', 'reactor', 'compressor', 'pump', 'valve', 'heater', 'exchanger']);
  assert.deepEqual(palette.REFUSAL_KINDS,
    ['column', 'tank', 'psa', 'membrane', 'filter', 'dryer', 'crystallizer']);
  assert.equal(palette.PALETTE.length, 17);
  const rx = palette.getPaletteEntry('reactor');
  assert.equal(rx.available, true);
  assert.equal(rx.minInputs, 1);
  assert.equal(rx.maxOutputs, 1);
  assert.equal(rx.honestyLabel, 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION');
  assert.ok(rx.note.includes('Kinetics'), rx.note);
  assert.ok(rx.params.some((x) => x.name === 'stoichiometry' && x.required));
  assert.ok(rx.params.some((x) => x.name === 'conversion' && x.required));
  assert.ok(rx.params.some((x) => x.name === 'mode' && !x.required));
});

test('VC-60 (vii): DoF checklist flags missing reactor spec, passes good spec', () => {
  const missing = specificationChecklist(topoWith(
    { id: 'RX-1', kind: 'reactor', inputs: ['F1'], outputs: ['ROUT'], params: {} }));
  assert.equal(missing.ready, false);
  assert.ok(missing.items.some((i) => i.level === 'error' && i.text.includes('stoichiometry')));
  assert.ok(missing.items.some((i) => i.level === 'error' && i.text.includes('conversion')));
  const good = specificationChecklist(topoWith(
    { id: 'RX-1', kind: 'reactor', inputs: ['F1'], outputs: ['ROUT'], params: RX_PARAMS }));
  assert.equal(good.ready, true, good.items.map((i) => i.text).join(' | '));
});

test('VC-60 (viii): solveBuilder end-to-end closure + disclaimer segment', () => {
  const topo = topoWith(
    { id: 'RX-1', kind: 'reactor', inputs: ['F1'], outputs: ['ROUT'], params: RX_PARAMS });
  topo.designations = { product: 'ROUT' };
  const r = solveBuilder(topo);
  assert.equal(r.converged, true);
  const rout = r.streams.find((s) => s.id === 'ROUT');
  assert.equal(flowOf(rout, 'CO'), 5);
  assert.equal(flowOf(rout, 'H2'), 15);
  assert.equal(flowOf(rout, 'CH3OH'), 5);
  assert.ok(r.overallClosureKgH < 1e-3, 'overall closure ' + r.overallClosureKgH);
  assert.ok(r.disclaimer.includes('reactor prescribed conversion only'), r.disclaimer);
  assert.ok(!r.disclaimer.includes('no reactions'), r.disclaimer);
});

test('VC-60 (ix): graph reason names missing reaction spec', () => {
  const g = graphToTopology({ nodes: [{ id: 'R1', type: 'reactor' }], edges: [] });
  assert.equal(g.topology.units.length, 0);
  assert.ok(g.refusals[0].reason.includes('exists in the free builder'), g.refusals[0].reason);
  assert.ok(g.refusals[0].reason.includes('stoichiometry'), g.refusals[0].reason);
});

/* --- Append marker: parent panel-wiring static assertions go below. --- */
