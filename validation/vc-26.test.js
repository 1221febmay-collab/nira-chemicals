/* NIRA Chemicals V10 — Phase 5, P5-3: grounded flowsheet explainer.
 * validation/vc-26.test.js — node:test + assert/strict.
 *
 * Covers: full methanol-shaped explanation (only the run's own numbers),
 * non-convergence + closure warnings, minimal-result tolerance, throw
 * cases, and the Explain panel wiring in index.html (static).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const explain = require('../flowsheet/explain.js');

const ROOT = path.join(__dirname, '..');

function methanolResult() {
  return {
    modelType: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED',
    disclaimer: 'Equilibrium-limit reactor conversion, prescribed splits. KINETICS NOT MODELED.',
    converged: true,
    iterations: 84,
    residual: 1e-11,
    freshMassKgH: 1000,
    recycleMass: 675.787998,
    purgeMass: 35.567789,
    prodMass: 189.990334,
    prodKmol: 5.937,
    wastewaterMass: 24.441876,
    singlePassConversion: 0.25,
    purgeFraction: 0.05,
    tReactorOutC: 250,
    pLoopBar: 50,
    massClosureKgH: 0,
    overallMassClosureKgH: 0
  };
}

test('VC-26: full methanol explanation uses only the run numbers', () => {
  const ex = explain.explainFlowsheetRun('methanol-m-gas', methanolResult());
  assert.equal(ex.title, 'Methanol (m-gas)');
  const joined = ex.lines.join('\n');
  assert.ok(joined.includes('Product: 189.990 kg/h.'), 'product line missing: ' + joined);
  assert.ok(joined.includes('Fresh feed: 1000.000 kg/h.'), 'fresh line missing');
  assert.ok(joined.includes('Recycle: 675.788 kg/h.'), 'recycle line missing');
  assert.ok(joined.includes('Purge: 35.568 kg/h.'), 'purge line missing');
  assert.ok(joined.includes('Recycle ratio (recycle / fresh feed, derived from this run): 0.676.'), 'recycle ratio missing');
  assert.ok(joined.includes('Solver iterations: 84.'), 'iterations line missing');
  assert.ok(joined.includes('Model: EQUILIBRIUM LIMIT'), 'model label missing');
  assert.deepEqual(ex.warnings, []);
});

test('VC-26: non-converged run warns, large closure warns', () => {
  const nc = explain.explainFlowsheetRun('ammonia-a-gas', { prodMass: 178.142370, converged: false, iterations: 87 });
  assert.ok(nc.warnings.some((w) => w.includes('did not converge')), 'convergence warning missing');
  const cl = explain.explainFlowsheetRun('nitrogen-n-gas', { prodMass: 108.622953, converged: true, massClosureKgH: 2.5, overallMassClosureKgH: 0 });
  assert.ok(cl.warnings.some((w) => w.includes('Unit mass closure')), 'closure warning missing');
});

test('VC-26: minimal result tolerated, absent fields omitted', () => {
  const ex = explain.explainFlowsheetRun('nitrogen-n-gas', { prodMass: 100, converged: true });
  assert.ok(ex.lines.some((l) => l.includes('Product: 100.000 kg/h.')), 'product line missing');
  assert.ok(!ex.lines.some((l) => l.startsWith('Purge:')), 'purge line must be omitted when absent');
  assert.ok(!ex.lines.some((l) => l.startsWith('Recycle:')), 'recycle line must be omitted when absent');
  assert.deepEqual(ex.warnings, []);
});

test('VC-26: unknown route and bad results throw', () => {
  assert.throws(() => explain.explainFlowsheetRun('unknown-route', { prodMass: 1 }), /unknown route/);
  assert.throws(() => explain.explainFlowsheetRun('methanol-m-gas', null), /result object/);
  assert.throws(() => explain.explainFlowsheetRun('methanol-m-gas', 'not-an-object'), /result object/);
});

test('VC-26: Explain panel wired in index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="flowsheetExplainBtn"'), 'Explain button missing');
  assert.ok(html.includes('id="flowsheetExplain"'), 'Explain output div missing');
  assert.ok(html.includes('window.NiraExplain'), 'expose must set window.NiraExplain');
  assert.ok(html.includes('__niraLastFlowsheet'), 'flowsheet handler must stash the last run');
  assert.ok(html.includes('explainFlowsheetRun'), 'explain handler must call explainFlowsheetRun');
});
