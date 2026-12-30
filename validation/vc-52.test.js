'use strict';
/* VC-52: acetone (C3H6O) as the 22nd free-builder feed component.
 *
 * Root cause (24 Dec 2026): thermo/components.json always had a
 * complete acetone entry (MW 58.0791 IUPAC/NIST, Antoine Ambrose
 * 1974 range 259.16-507.6 K, Cp polynomial TRC/NIST range
 * 273.15-1000 K), but flowsheet/stream.js hard-coded COMPONENT_MW
 * without C3H6O, so every acetone stream threw "Unknown component
 * ID". Fix: one MW entry; feed list derives from COMPONENT_KEYS
 * minus Inert, so the panel picks it up automatically.
 *
 * HAND CHECKS:
 *   Mass: 10 kmol/h x 58.0791 = 580.791 kg/h.
 *   Heater duty, 10 kmol/h acetone 300 -> 400 K, Cp polynomial
 *   A=6.34, B=0.2642, C=-0.000115 J/(mol K):
 *     dH = 6.34*100 + (0.2642/2)*(400^2-300^2)
 *          + (-0.000115/3)*(400^3-300^3)
 *        = 634 + 9247 - 1418.333 = 8462.667 J/mol
 *     duty = 10 kmol/h x 8.462667 kJ/mol / 3.6 = 23.507407 kW.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const Stream = require('../flowsheet/stream.js');
const { solveBuilder } = require('../flowsheet/builder-solve.js');
const { nativeUnits } = require('../flowsheet/unitop.js');

const close = (a, b, tol) => Math.abs(a - b) <= tol;

test('VC-52 (i): C3H6O is a known component, MW from components.json', () => {
  assert.ok(Stream.COMPONENT_KEYS.includes('C3H6O'), 'C3H6O in COMPONENT_KEYS');
  assert.equal(Stream.COMPONENT_MW.C3H6O, 58.0791);
  assert.equal(Stream.COMPONENT_KEYS.length, 23,
    '22 thermo components + engine-internal Inert');
  const feedList = Stream.COMPONENT_KEYS.filter((k) => k !== 'Inert');
  assert.equal(feedList.length, 22, '22 builder feed components');
  assert.ok(feedList.includes('C3H6O'), 'acetone feedable');
  assert.ok(!feedList.includes('Inert'), 'Inert still hidden from feeds');
});

test('VC-52 (ii): acetone stream mass hand check', () => {
  const s = new Stream({
    id: 'F1', components: ['C3H6O'], molarFlows: [10],
    T: 300, P: 1, phase: 'liquid'
  });
  assert.ok(close(s.massFlow, 580.791, 1e-9),
    'massFlow ' + s.massFlow + ' vs hand 580.791 kg/h');
});

test('VC-52 (iii): acetone end-to-end through solveBuilder (mixer + heater)', () => {
  const topo = {
    units: [
      { id: 'MIX-1', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MIXOUT'], params: {} },
      { id: 'H-1', kind: 'heater', inputs: ['MIXOUT'], outputs: ['HOT'], params: { outletT_K: 400 } }
    ],
    streams: [],
    feeds: [
      { id: 'F1', components: ['C3H6O'], molarFlows: [10], T: 300, P: 1, phase: 'liquid' },
      { id: 'F2', components: ['C3H6O'], molarFlows: [0], T: 300, P: 1, phase: 'liquid' }
    ],
    tears: []
  };
  const result = solveBuilder(topo);
  assert.equal(result.converged, true);
  const hot = result.streams.find((r) => r.id === 'HOT');
  assert.ok(hot, 'HOT stream present');
  assert.equal(hot.T, 400);
});

test('VC-52 (iv): acetone heater duty hand case', () => {
  const feed = new Stream({
    id: 'F1', components: ['C3H6O'], molarFlows: [10],
    T: 300, P: 1, phase: 'gas'
  });
  const out = nativeUnits.heater([feed], { outletT_K: 400 });
  const duty = out.meta && out.meta.dutyKw;
  assert.ok(typeof duty === 'number', 'heater reports dutyKw');
  assert.ok(close(duty, 23.507407, 1e-4),
    'duty ' + duty + ' kW vs hand 23.507407 kW');
});

test('VC-52 (v): existing component MWs unchanged (spot checks)', () => {
  assert.equal(Stream.COMPONENT_MW.H2, 2.01588);
  assert.equal(Stream.COMPONENT_MW.N2, 28.0134);
  assert.equal(Stream.COMPONENT_MW.CH3OH, 32.0419);
  assert.equal(Stream.COMPONENT_MW.Inert, 28.0134);
  assert.throws(
    () => new Stream({ id: 'X', components: ['C10H22'], molarFlows: [1], T: 300, P: 1, phase: 'gas' }),
    /Unknown component ID "C10H22"/,
    'truly unknown components still refused');
});

/* --- append marker: parent panel statics go below this line --- */
