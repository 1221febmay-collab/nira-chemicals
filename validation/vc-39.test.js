/* NIRA Chemicals V10 — Free builder slice 4: guided-template bridge.
 * validation/vc-39.test.js — node:test + assert/strict.
 *
 * Verifies: both withReactor bridge topologies validate with EXACTLY
 * ONE error (the reactor refusal sentence, nothing else); both
 * withoutReactor topologies validate clean AND solve to convergence
 * with the tear path actually iterating; the bridge imports nothing
 * from the routed wrapper or config files (source-text check).
 *
 * Closure tolerances: the solver tolerance is in kmol/h (tol 1e-10),
 * so MOLAR closures are asserted < 1e-9. Mass closures scale by
 * molecular weight (up to ~44 kg/kmol), so the solver's reported kg/h
 * closures are asserted < 1e-6 — the honest mass bound at default tol.
 * Routed anchors are covered by the full regression (vc-20 still green).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { validateTopology } = require(path.join(__dirname, '..', 'flowsheet', 'builder-topology.js'));
const { solveBuilder } = require(path.join(__dirname, '..', 'flowsheet', 'builder-solve.js'));
const { methanolTemplate, ammoniaTemplate } = require(path.join(__dirname, '..', 'flowsheet', 'builder-templates.js'));

const ROUTES = [
  { name: 'methanol', fn: methanolTemplate, mixerOut: 'R-FEED', reactorOut: 'R-OUT' },
  { name: 'ammonia', fn: ammoniaTemplate, mixerOut: 'REACTOR-FEED', reactorOut: 'REACTOR-OUT' }
];

function allStreamIds(topo) {
  const ids = [];
  topo.units.forEach((u) => { u.inputs.forEach((i) => ids.push(i)); u.outputs.forEach((o) => ids.push(o)); });
  return ids;
}

// Molar closure per unit from the solved streams (kmol/h).
function molarClosures(topo, result) {
  const byId = new Map(result.streams.map((s) => [s.id, s]));
  const sum = (ids) => ids.reduce((a, id) => a + byId.get(id).molarFlows.reduce((x, y) => x + y, 0), 0);
  return topo.units.map((u) => ({ unit: u.id, closure: Math.abs(sum(u.inputs) - sum(u.outputs)) }));
}

for (const r of ROUTES) {
  test('VC-39: ' + r.name + ' withReactor validates with exactly the missing reactor spec', () => {
    // vc-60: reactor is now a prescribed-conversion op and the bridge
    // invents no reaction spec, so the marker reports exactly the
    // three missing params (stoichiometry/limiting/conversion).
    const def = r.fn();
    const exp = r.fn({ withReactor: true });
    assert.deepEqual(def, exp, 'default must equal explicit withReactor: true');
    const v = validateTopology(def);
    assert.equal(v.valid, false, 'withReactor topology must not validate');
    assert.equal(v.errors.length, 3, 'exactly THREE missing-spec errors expected, got: ' + v.errors.join(' | '));
    assert.ok(v.errors.every((e) => e.includes('R-201')), 'every error must name the reactor unit R-201');
    assert.ok(v.errors.some((e) => e.includes('"stoichiometry"')), v.errors.join(' | '));
    assert.ok(v.errors.some((e) => e.includes('"limitingComponent"')), v.errors.join(' | '));
    assert.ok(v.errors.some((e) => e.includes('"conversion"')), v.errors.join(' | '));
  });
}

for (const r of ROUTES) {
  test('VC-39: ' + r.name + ' withoutReactor validates clean and solves to convergence', () => {
    const topo = r.fn({ withReactor: false });
    assert.ok(!topo.units.some((u) => u.kind === 'reactor'), 'withoutReactor topology must contain no reactor unit');
    assert.ok(!allStreamIds(topo).includes(r.reactorOut), 'reactor stream ' + r.reactorOut + ' must be gone, not bypassed');
    const sep = topo.units.find((u) => u.kind === 'separator');
    assert.ok(sep.inputs.includes(r.mixerOut), 'separator must take the mixer output ' + r.mixerOut + ' directly');

    const v = validateTopology(topo);
    assert.equal(v.valid, true, 'withoutReactor topology must validate clean: ' + v.errors.join(' | '));
    assert.deepEqual(v.errors, []);

    const res = solveBuilder(topo);
    assert.equal(res.converged, true, 'withoutReactor solve must converge');
    assert.ok(res.residual <= 1e-10, 'residual must meet default tol 1e-10, got ' + res.residual);
    assert.ok(res.iterations >= 1, 'solve must report iterations');
    const mClos = molarClosures(topo, res);
    for (const c of mClos) {
      assert.ok(c.closure < 1e-9, 'molar closure for ' + c.unit + ' must be < 1e-9 kmol/h, got ' + c.closure);
    }
    for (const c of res.unitClosures) {
      assert.ok(c.closureKgH < 1e-6, 'mass closure for ' + c.unit + ' must be < 1e-6 kg/h, got ' + c.closureKgH);
    }
    assert.ok(res.overallClosureKgH < 1e-6, 'overall mass closure must be < 1e-6 kg/h, got ' + res.overallClosureKgH);
    console.log('VC-39 ' + r.name + ': iterations=' + res.iterations
      + ' maxMolarClosure=' + Math.max(...mClos.map((c) => c.closure))
      + ' maxMassClosure=' + Math.max(...res.unitClosures.map((c) => c.closureKgH)));
    r.iterations = res.iterations;
  });
}

test('VC-39: recycle loop actually iterates (iterations > 1 for at least one route)', () => {
  assert.ok(ROUTES.some((r) => r.iterations > 1),
    'at least one withoutReactor solve must iterate more than once (tear path runs), got: '
    + ROUTES.map((r) => r.name + '=' + r.iterations).join(', '));
});

test('VC-39: bridge imports nothing from routed wrapper or config files', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'flowsheet', 'builder-templates.js'), 'utf8');
  assert.ok(!src.includes('require('), 'bridge must contain no require( call (ZERO requires)');
  assert.ok(!src.includes('units/'), 'bridge source must not reference a units/ path');
  assert.ok(!src.includes('definitions/'), 'bridge source must not reference a definitions/ path');
  const noBlockComments = src.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(noBlockComments.trimStart().startsWith('(function'), 'bridge must be IIFE-wrapped (after its header comment)');
  assert.ok(noBlockComments.trimEnd().endsWith('})();'), 'bridge IIFE must close');
  assert.equal(typeof methanolTemplate, 'function', 'bridge must export methanolTemplate');
  assert.equal(typeof ammoniaTemplate, 'function', 'bridge must export ammoniaTemplate');
});
