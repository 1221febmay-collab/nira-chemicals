/* NIRA Chemicals V10 — Phase 5, P5-4: run report builder.
 * validation/vc-27.test.js — node:test + assert/strict.
 *
 * Covers: full-shape report (text + html, no warnings when clean),
 * minimal-result tolerance (absent fields omitted, never invented),
 * alternate field names (freshMass / wasteMass / honestyLabel),
 * warning cases (non-convergence, closures over 0.01, boundary 0.01),
 * throw cases (unknown route, non-object input, wrong-typed fields),
 * HTML escaping, and determinism.
 * All test numbers are synthetic inputs; no benchmark anchors are used.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const report = require('../flowsheet/report.js');

function fullResult() {
  return {
    prodMass: 190.5,
    prodKmol: 5.9375,
    freshMassKgH: 1000,
    recycleMass: 675.25,
    purgeMass: 35.5,
    wastewaterMass: 24.25,
    converged: true,
    iterations: 84,
    residual: 0.000000001,
    massClosureKgH: 0.0000001,
    overallMassClosureKgH: 0.0000002,
    modelType: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED',
    disclaimer: 'Equilibrium-limit reactor conversion. KINETICS NOT MODELED.'
  };
}

test('VC-27: full-shape report renders every present field, no warnings when clean', () => {
  const out = report.buildReport({ route: 'methanol-m-gas', title: 'Methanol (m-gas) results', result: fullResult() });
  for (const line of [
    'NIRA Chemicals - Run Report',
    'Route: Methanol (m-gas)',
    'Title: Methanol (m-gas) results',
    'Product mass: 190.5 kg/h',
    'Product molar flow: 5.9375 kmol/h',
    'Fresh feed mass: 1000 kg/h',
    'Recycle mass: 675.25 kg/h',
    'Purge mass: 35.5 kg/h',
    'Wastewater/waste mass: 24.25 kg/h',
    'Converged: yes',
    'Iterations: 84',
    'Residual: 1e-9 kmol/h',
    'Unit mass closure (max): 1e-7 kg/h',
    'Overall mass closure: 2e-7 kg/h',
    'Model: EQUILIBRIUM LIMIT',
    'Note: Equilibrium-limit reactor conversion.'
  ]) {
    assert.ok(out.text.includes(line), 'text must contain: ' + line);
    assert.ok(out.html.includes(line.replace(/&/g, '&amp;')), 'html must contain: ' + line);
  }
  assert.ok(!out.text.includes('Warnings:'), 'clean run must have no warnings section in text');
  assert.ok(!out.html.includes('Warnings:'), 'clean run must have no warnings section in html');
  assert.ok(out.html.startsWith('<div class="nira-run-report">'), 'html must be a fragment starting with the report div');
});

test('VC-27: determinism — same input, identical output', () => {
  const input = { route: 'ammonia-a-gas', title: 'Ammonia run', result: fullResult() };
  assert.deepEqual(report.buildReport(input), report.buildReport(input));
});

test('VC-27: minimal-result tolerance — absent fields omitted, never invented', () => {
  const only = report.buildReport({ route: 'nitrogen-n-gas', title: 'Nitrogen run', result: { prodMass: 108.5 } });
  assert.ok(only.text.includes('Product mass: 108.5 kg/h'));
  assert.ok(!only.text.includes('Recycle mass:'), 'absent recycle must be omitted');
  assert.ok(!only.text.includes('Converged:'), 'absent converged must be omitted');
  assert.ok(!only.text.includes('Warnings:'), 'minimal clean run must have no warnings');
  const empty = report.buildReport({ route: 'm-gas', result: {} });
  assert.ok(empty.text.includes('Route: Methanol (m-gas)'));
  assert.ok(empty.text.includes('Title: Methanol (m-gas)'), 'absent title falls back to the route display name');
  assert.ok(!empty.text.includes('Product mass:'), 'empty result must report no product line');
});

test('VC-27: alternate field names resolve (freshMass, wasteMass, honestyLabel)', () => {
  const out = report.buildReport({
    route: 'nitrogen-n-gas',
    title: 'Nitrogen run',
    result: { freshMass: 500, wasteMass: 40, honestyLabel: 'SIMPLIFIED STEADY-STATE', prodMass: 108.5 }
  });
  assert.ok(out.text.includes('Fresh feed mass: 500 kg/h'), 'freshMass must be reported');
  assert.ok(out.text.includes('Wastewater/waste mass: 40 kg/h'), 'wasteMass must be reported');
  assert.ok(out.text.includes('Model: SIMPLIFIED STEADY-STATE'), 'honestyLabel must be reported when modelType is absent');
});

test('VC-27: warnings — non-convergence and closures over 0.01, in text and html', () => {
  const nonConv = report.buildReport({ route: 'methanol-m-gas', title: 'Bad run', result: { prodMass: 10, converged: false } });
  assert.ok(nonConv.text.includes('Warnings:'), 'non-converged run must warn in text');
  assert.ok(nonConv.text.includes('- Solver did not converge.'), 'non-convergence warning line in text');
  assert.ok(nonConv.html.includes('Solver did not converge.'), 'non-convergence warning line in html');
  const closure = report.buildReport({
    route: 'methanol-m-gas', title: 'Closure run',
    result: { prodMass: 10, converged: true, massClosureKgH: 0.05, overallMassClosureKgH: 0.02 }
  });
  assert.ok(closure.text.includes('Unit mass closure (max) exceeds 0.01 kg/h: 0.05 kg/h.'), 'unit closure warning in text');
  assert.ok(closure.text.includes('Overall mass closure exceeds 0.01 kg/h: 0.02 kg/h.'), 'overall closure warning in text');
  assert.ok(closure.html.includes('exceeds 0.01 kg/h'), 'closure warnings in html');
  const boundary = report.buildReport({
    route: 'methanol-m-gas', title: 'Boundary run',
    result: { prodMass: 10, converged: true, massClosureKgH: 0.01, overallMassClosureKgH: 0.01 }
  });
  assert.ok(!boundary.text.includes('Warnings:'), 'closures of exactly 0.01 must NOT warn (strictly exceeds)');
});

test('VC-27: throw cases — unknown route, non-object input, wrong-typed fields', () => {
  assert.throws(() => report.buildReport({ route: 'banana', title: 'X', result: {} }), /unknown route/);
  assert.throws(() => report.buildReport({ title: 'X', result: {} }), /unknown route/);
  assert.throws(() => report.buildReport({ route: 'methanol-m-gas', title: 'X' }), /result object/);
  assert.throws(() => report.buildReport({ route: 'methanol-m-gas', title: 'X', result: null }), /result object/);
  assert.throws(() => report.buildReport({ route: 'methanol-m-gas', title: 'X', result: 42 }), /result object/);
  assert.throws(() => report.buildReport({ route: 'methanol-m-gas', title: 'X', result: 'x' }), /result object/);
  assert.throws(() => report.buildReport(null), /lastRun object/);
  assert.throws(() => report.buildReport({ route: 'methanol-m-gas', title: 'X', result: { prodMass: 'abc' } }), /Product mass/);
  assert.throws(() => report.buildReport({ route: 'methanol-m-gas', title: 'X', result: { prodMass: NaN } }), /Product mass/);
  assert.throws(() => report.buildReport({ route: 'methanol-m-gas', title: 'X', result: { converged: 'yes' } }), /Converged/);
  assert.throws(() => report.buildReport({ route: 'methanol-m-gas', title: 42, result: {} }), /title/);
});

test('VC-27: HTML escaping — markup in title/disclaimer is escaped in html, raw in text', () => {
  const out = report.buildReport({
    route: 'methanol-m-gas',
    title: 'Run <script>alert(1)</script>',
    result: { prodMass: 10, disclaimer: 'A < B & C > D' }
  });
  assert.ok(out.text.includes('Run <script>alert(1)</script>'), 'text keeps the raw title');
  assert.ok(out.html.includes('Run &lt;script&gt;alert(1)&lt;/script&gt;'), 'html must escape the title');
  assert.ok(!out.html.includes('<script>alert(1)</script>'), 'html must not contain raw markup');
  assert.ok(out.html.includes('A &lt; B &amp; C &gt; D'), 'html must escape the disclaimer');
});
