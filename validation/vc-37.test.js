/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER SOLVE ADAPTER (slice 2)
 * validation/vc-37.test.js — node:test + assert/strict.
 *
 * HAND-COMPUTED cases (worked out before running; MW from stream.js:
 * H2 2.01588, N2 28.0134 — no other MW source is used anywhere):
 *
 * (i) Acyclic mixer -> splitter.
 *   F1: H2 100, N2 100 kmol/h @ 300 K, 10 bar -> mass 100*2.01588 +
 *       100*28.0134 = 201.588 + 2801.34 = 3002.928 kg/h.
 *   F2: H2 50, N2 0 @ 300 K, 10 bar -> mass 50*2.01588 = 100.794 kg/h.
 *   MIXOUT: H2 150, N2 100 (mixer sums by component, sorted H2 < N2);
 *       T_out = 300 K exactly (both inlets at 300 K, so the adiabatic
 *       Cp-weighted mean is 300 regardless of Cp values); P 10 bar;
 *       mass 150*2.01588 + 100*28.0134 = 302.382 + 2801.34 = 3103.722 kg/h.
 *   OUT-A (0.4): H2 60, N2 40 -> mass 120.96 + 1120.536 = 1241.4888.
 *   OUT-B (0.6): H2 90, N2 60 -> mass 181.44 + 1680.804 = 1862.2332.
 *   freshMassKgH = 3002.928 + 100.794 = 3103.722. Mixer closure
 *   |3103.722 - 3103.722| = 0; splitter closure |3103.722 -
 *   (1241.4888 + 1862.2332)| = 0; overall closure |3103.722 -
 *   (1241.4888 + 1862.2332)| = 0 (terminal = OUT-A, OUT-B).
 *   No designations -> prodMass / recycleMass / purgeMass all ABSENT.
 *   Acyclic -> converged true, iterations 1, residual 0, singlePass true.
 *
 * (ii) vc-20's recycle loop re-expressed through solveBuilder.
 *   Fresh N2 100 kmol/h @ 300 K, 1 bar; mixer [FRESH, RECYCLE] ->
 *   R-FEED; splitter [R-FEED] -> PROD 0.2 / RECYCLE 0.8; tear RECYCLE,
 *   component N2, driver SPL-1. Steady state: loop L satisfies
 *   L = 100 + 0.8*L -> L = 100 / 0.2 = 500 kmol/h; PROD = 0.2*500 =
 *   100, RECYCLE = 0.8*500 = 400. Masses (N2 28.0134): prodMass =
 *   100*28.0134 = 2801.34; recycleMass = 400*28.0134 = 11205.36;
 *   freshMassKgH = 2801.34; R-FEED mass = 500*28.0134 = 14006.7.
 *   Mixer closure |2801.34 + 11205.36 - 14006.7| = 0; splitter
 *   closure |14006.7 - (2801.34 + 11205.36)| = 0; overall closure
 *   |2801.34 - 2801.34| = 0 (terminal = PROD only: RECYCLE is
 *   consumed by the mixer, R-FEED by the splitter).
 *
 * (iii) Forced non-convergence: case (ii) with maxIterations 1 ->
 *   converged false, iterations 1, streams null, NO product/closure
 *   numbers at all (keys absent, not zero).
 *
 * (iv) Unequal-P mixer: feeds at 10 bar and 20 bar -> the native
 *   mixer throw surfaces verbatim ('inlet pressures differ').
 *
 * (v) Unknown-component feed (C10H22, not a components.json key and
 *   not Inert) -> the stream throw surfaces verbatim
 *   ('Unknown component ID'). (Example was C3H6O until 24 Dec 2026;
 *   acetone IS a components.json key and became a valid builder
 *   component in vc-52, so the unknown example moved to C10H22 —
 *   assertion strength unchanged.)
 *
 * (vi) Invalid topology (mixer with 1 input AND an unknown-kind unit)
 *   -> ONE thrown error whose message lists BOTH violations.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { solveBuilder } = require('../flowsheet/builder-solve.js');

const close = (a, b, tol) => Math.abs(a - b) <= tol;

const rowById = (result, id) => {
  const row = result.streams.find((r) => r.id === id);
  assert.ok(row, 'result must contain stream row ' + id);
  return row;
};

const acyclicTopo = () => ({
  units: [
    { id: 'MIX-1', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MIXOUT'], params: {} },
    { id: 'SPL-1', kind: 'splitter', inputs: ['MIXOUT'], outputs: ['OUT-A', 'OUT-B'], params: { fractions: [0.4, 0.6] } }
  ],
  streams: [],
  feeds: [
    { id: 'F1', components: ['H2', 'N2'], molarFlows: [100, 100], T: 300, P: 10, phase: 'gas' },
    { id: 'F2', components: ['H2', 'N2'], molarFlows: [50, 0], T: 300, P: 10, phase: 'gas' }
  ],
  tears: []
});

const loopTopo = () => ({
  units: [
    { id: 'MIX-1', kind: 'mixer', inputs: ['FRESH', 'RECYCLE'], outputs: ['R-FEED'], params: {} },
    { id: 'SPL-1', kind: 'splitter', inputs: ['R-FEED'], outputs: ['PROD', 'RECYCLE'], params: { fractions: [0.2, 0.8] } }
  ],
  streams: [],
  feeds: [
    { id: 'FRESH', components: ['N2'], molarFlows: [100], T: 300, P: 1, phase: 'gas' }
  ],
  tears: [{ stream: 'RECYCLE', component: 'N2', driverUnitId: 'SPL-1' }],
  designations: { product: 'PROD', recycle: 'RECYCLE' }
});

test('VC-37 (i): acyclic mixer->splitter matches hand computation', () => {
  const r = solveBuilder(acyclicTopo());
  assert.equal(r.converged, true, 'must converge');
  assert.equal(r.iterations, 1, 'acyclic solve is a single pass (iterations 1)');
  assert.equal(r.residual, 0, 'acyclic residual is 0');
  assert.equal(r.singlePass, true, 'acyclic solve must be labeled a single pass');
  assert.equal(r.modelType, 'SIMPLIFIED STEADY-STATE', 'modelType must be SIMPLIFIED STEADY-STATE');
  assert.ok(r.disclaimer.includes('mixer, splitter'), 'disclaimer must name the ops used');
  assert.ok(r.disclaimer.includes('no reactions'), 'disclaimer must state no reactions');
  assert.ok(r.disclaimer.includes('no dynamics'), 'disclaimer must state no dynamics');

  const mix = rowById(r, 'MIXOUT');
  assert.deepEqual(mix.components, ['H2', 'N2'], 'mixer sorts components');
  assert.ok(close(mix.molarFlows[0], 150, 1e-9), 'MIXOUT H2 must be 150');
  assert.ok(close(mix.molarFlows[1], 100, 1e-9), 'MIXOUT N2 must be 100');
  assert.ok(close(mix.T, 300, 1e-9), 'MIXOUT T must be 300 K');
  assert.equal(mix.P, 10, 'MIXOUT P must be 10 bar');
  assert.ok(close(mix.massFlow, 3103.722, 1e-6), 'MIXOUT mass must be 3103.722 kg/h');

  const a = rowById(r, 'OUT-A');
  assert.ok(close(a.molarFlows[0], 60, 1e-9), 'OUT-A H2 must be 60');
  assert.ok(close(a.molarFlows[1], 40, 1e-9), 'OUT-A N2 must be 40');
  assert.ok(close(a.massFlow, 1241.4888, 1e-6), 'OUT-A mass must be 1241.4888 kg/h');
  const b = rowById(r, 'OUT-B');
  assert.ok(close(b.molarFlows[0], 90, 1e-9), 'OUT-B H2 must be 90');
  assert.ok(close(b.molarFlows[1], 60, 1e-9), 'OUT-B N2 must be 60');
  assert.ok(close(b.massFlow, 1862.2332, 1e-6), 'OUT-B mass must be 1862.2332 kg/h');

  assert.ok(close(r.freshMassKgH, 3103.722, 1e-6), 'freshMassKgH must be 3103.722');
  assert.ok(!('prodMass' in r), 'prodMass must be OMITTED when not designated');
  assert.ok(!('recycleMass' in r), 'recycleMass must be OMITTED when not designated');
  assert.ok(!('purgeMass' in r), 'purgeMass must be OMITTED when not designated');
  const mixerClosure = r.unitClosures.find((c) => c.unit === 'MIX-1');
  const splitterClosure = r.unitClosures.find((c) => c.unit === 'SPL-1');
  assert.ok(close(mixerClosure.closureKgH, 0, 1e-6), 'mixer closure must be 0');
  assert.ok(close(splitterClosure.closureKgH, 0, 1e-6), 'splitter closure must be 0');
  assert.deepEqual(r.terminalStreamIds, ['OUT-A', 'OUT-B'], 'terminal streams must be OUT-A, OUT-B');
  assert.ok(close(r.overallClosureKgH, 0, 1e-6), 'overall closure must be 0');
});

test('VC-37 (ii): vc-20 recycle loop via solveBuilder -> loop 500 kmol/h', () => {
  const r = solveBuilder(loopTopo());
  assert.equal(r.converged, true, 'loop must converge');
  assert.ok(r.residual <= 1e-10, 'loop residual must meet tol 1e-10');
  const feed = rowById(r, 'R-FEED');
  assert.ok(close(feed.molarFlows[0], 500, 1e-6), 'R-FEED must be 500 kmol/h');
  const prod = rowById(r, 'PROD');
  assert.ok(close(prod.molarFlows[0], 100, 1e-6), 'PROD must be 100 kmol/h');
  const rec = rowById(r, 'RECYCLE');
  assert.ok(close(rec.molarFlows[0], 400, 1e-6), 'RECYCLE must be 400 kmol/h');
  assert.ok(close(r.prodMass, 2801.34, 1e-6), 'prodMass must be 2801.34 kg/h');
  assert.ok(close(r.recycleMass, 11205.36, 1e-6), 'recycleMass must be 11205.36 kg/h');
  assert.ok(close(r.freshMassKgH, 2801.34, 1e-6), 'freshMassKgH must be 2801.34');
  assert.ok(!('purgeMass' in r), 'purgeMass must be OMITTED when not designated');
  assert.ok(close(r.overallClosureKgH, 0, 1e-6), 'overall closure must be 0');
  assert.deepEqual(r.terminalStreamIds, ['PROD'], 'terminal stream must be PROD only');
  for (const c of r.unitClosures) {
    assert.ok(close(c.closureKgH, 0, 1e-6), 'unit ' + c.unit + ' closure must be 0');
  }
});

test('VC-37 (iii): forced non-convergence -> streams null, no numbers', () => {
  const r = solveBuilder(loopTopo(), { maxIterations: 1 });
  assert.equal(r.converged, false, 'must be non-converged');
  assert.equal(r.iterations, 1, 'must report 1 iteration');
  assert.equal(r.streams, null, 'streams must be null on non-convergence');
  assert.ok(!('prodMass' in r), 'no prodMass on non-convergence');
  assert.ok(!('recycleMass' in r), 'no recycleMass on non-convergence');
  assert.ok(!('freshMassKgH' in r), 'no freshMassKgH on non-convergence');
  assert.ok(!('unitClosures' in r), 'no unitClosures on non-convergence');
  assert.ok(!('overallClosureKgH' in r), 'no overallClosureKgH on non-convergence');
  assert.ok(typeof r.message === 'string' && r.message.length > 0, 'non-convergence report must carry a message');
});

test('VC-37 (iv): unequal-P mixer throw surfaces verbatim', () => {
  const topo = acyclicTopo();
  topo.feeds[1].P = 20; // F2 at 20 bar vs F1 at 10 bar
  assert.throws(() => solveBuilder(topo), /inlet pressures differ/,
    'mixer pressure throw must surface verbatim');
});

test('VC-37 (v): unknown-component feed throw surfaces verbatim', () => {
  const topo = acyclicTopo();
  topo.feeds[0].components = ['C10H22', 'N2']; // C10H22 is not a known component
  assert.throws(() => solveBuilder(topo), /Unknown component ID "C10H22"/,
    'stream component throw must surface verbatim');
});

test('VC-37 (vi): invalid topology throws ONE error listing every violation', () => {
  const topo = {
    units: [
      { id: 'M1', kind: 'mixer', inputs: ['F'], outputs: ['X'], params: {} },
      { id: 'U1', kind: 'distiller', inputs: ['X'], outputs: ['Y'], params: {} }
    ],
    streams: [],
    feeds: [{ id: 'F', components: ['N2'], molarFlows: [10], T: 300, P: 1, phase: 'gas' }],
    tears: []
  };
  assert.throws(() => solveBuilder(topo), (err) => {
    assert.ok(err.message.includes('requires >= 2 inputs'), 'error must list the mixer arity violation');
    assert.ok(err.message.includes('unknown kind "distiller"'), 'error must list the unknown-kind violation');
    return true;
  }, 'one error must list every violation');
});
