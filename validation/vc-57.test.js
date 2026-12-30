/* VC-57: sensitivity sweep backend (flowsheet/sensitivity.js).
 * Every number asserted here was EXECUTED through the real guided
 * solvers on 24 Dec 2026 before writing:
 *   methanol purgeFraction 0.025/0.05/0.075/0.10 -> prodMass
 *   196.437468 / 189.990334 (anchor) / 184.436252 / 179.565729
 *   ammonia loopPressureBar 100/150/200 -> prodMass identical
 *   178.142370 (dead parameter, prescribed-conversion wrapper)
 *   methanol purgeFraction 0 throws in the solver (null streams). */
const test = require('node:test');
const assert = require('node:assert/strict');

const { runSensitivity, sensitivityCatalog, MAX_POINTS } =
  require('../flowsheet/sensitivity.js');
const { METHANOL_CONFIG } = require('../flowsheet/definitions/methanol.js');

test('VC-57 (i): methanol purge sweep hits anchor, monotonic decreasing, converged', () => {
  const r = runSensitivity({
    route: 'methanol', parameter: 'purgeFraction',
    values: [0.025, 0.05, 0.075, 0.10], metric: 'prodMass'
  });
  assert.equal(r.route, 'methanol');
  assert.equal(r.baseValue, 0.05);
  assert.equal(r.label, 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED');
  assert.equal(r.points.length, 4);
  for (const p of r.points) {
    assert.ok(!p.error, 'no error point: ' + JSON.stringify(p));
    assert.equal(p.converged, true);
    assert.equal(p.label, r.label);
  }
  assert.ok(Math.abs(r.points[1].metricValue - 189.990334) < 1e-6,
    'base point equals locked anchor 189.990334, got ' + r.points[1].metricValue);
  for (let i = 1; i < r.points.length; i++) {
    assert.ok(r.points[i].metricValue < r.points[i - 1].metricValue,
      'prodMass decreases as purge rises');
  }
  assert.deepEqual(r.warnings, []);
});

test('VC-57 (ii): ammonia loopPressureBar is dead — warning fires, values identical', () => {
  const r = runSensitivity({
    route: 'ammonia-a-gas', parameter: 'loopPressureBar',
    values: [100, 150, 200], metric: 'prodMass'
  });
  assert.equal(r.route, 'ammonia', 'scenario route id alias accepted');
  for (const p of r.points) assert.ok(!p.error);
  assert.ok(r.points.every(p => p.metricValue === r.points[0].metricValue),
    'identical metric across varying parameter');
  assert.ok(r.warnings.some(w => w.includes('no effect on this metric')),
    'dead-parameter warning present: ' + JSON.stringify(r.warnings));
});

test('VC-57 (iii): unknown route/parameter/metric and bad values throw with options', () => {
  assert.throws(() => runSensitivity({ route: 'urea', parameter: 'x', values: [1], metric: 'y' }),
    /Valid routes: methanol, ammonia, nitrogen/);
  assert.throws(() => runSensitivity({ route: 'methanol', parameter: 'nope', values: [1], metric: 'prodMass' }),
    /Valid parameters:.*purgeFraction/);
  assert.throws(() => runSensitivity({ route: 'methanol', parameter: 'purgeFraction', values: [0.05], metric: 'nope' }),
    /Valid metrics:.*prodMass/);
  assert.throws(() => runSensitivity({ route: 'methanol', parameter: 'purgeFraction', values: [], metric: 'prodMass' }),
    /non-empty/);
  assert.throws(() => runSensitivity({ route: 'methanol', parameter: 'purgeFraction', values: [NaN], metric: 'prodMass' }),
    /finite number/);
  const tooMany = Array.from({ length: MAX_POINTS + 1 }, (_, i) => 0.01 * (i + 1));
  assert.throws(() => runSensitivity({ route: 'methanol', parameter: 'purgeFraction', values: tooMany, metric: 'prodMass' }),
    /cap is 25/);
});

test('VC-57 (iv): solver-throwing value recorded as error point, others return', () => {
  const r = runSensitivity({
    route: 'methanol', parameter: 'purgeFraction',
    values: [0, 0.05], metric: 'prodMass'
  });
  assert.ok(typeof r.points[0].error === 'string' && r.points[0].error.length > 0,
    'purge 0 recorded as error, got ' + JSON.stringify(r.points[0]));
  assert.ok(!r.points[1].error);
  assert.ok(Math.abs(r.points[1].metricValue - 189.990334) < 1e-6);
});

test('VC-57 (v): locked base config not mutated by a sweep', () => {
  const before = JSON.stringify(METHANOL_CONFIG);
  runSensitivity({ route: 'methanol', parameter: 'freshFeedKgH', values: [200, 300], metric: 'prodMass' });
  assert.equal(JSON.stringify(METHANOL_CONFIG), before);
});

test('VC-57 (vi): catalog derived live — 3 routes, real parameters/metrics/labels', () => {
  const cat = sensitivityCatalog();
  assert.deepEqual(cat.routes.map(r => r.route), ['methanol', 'ammonia', 'nitrogen']);
  const meoh = cat.routes[0];
  assert.ok(meoh.parameters.some(p => p.name === 'purgeFraction' && p.baseValue === 0.05));
  assert.ok(meoh.metrics.includes('prodMass'));
  assert.equal(meoh.label, 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED');
  assert.ok(cat.routes[1].parameters.some(p => p.name === 'loopPressureBar' && p.baseValue === 150));
  assert.ok(cat.routes[2].metrics.includes('workShaftKw'));
  assert.equal(cat.routes[2].label, 'SIMPLIFIED STEADY-STATE');
});

/* --- append marker: parent panel-wiring static tests go below --- */

/* --- Panel wiring section (parent, sensitivity step): static
 * assertions lock the card, loader and honesty copy. --- */
const fs = require('node:fs');
const path = require('node:path');

test('VC-57 (panel): sensitivity card + loader + honesty copy (static)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(html.includes('id="sensitivityPanel"'), 'sensitivity card exists');
  assert.ok(html.includes('src="flowsheet/sensitivity.js"'), 'sensitivity loader present');
  assert.ok(html.includes('never interpolated'), 'honesty copy present');
  assert.ok(html.includes('id="sensRun"'), 'run button present');
});
