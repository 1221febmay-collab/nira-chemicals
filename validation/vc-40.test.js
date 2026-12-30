/* NIRA Chemicals V10 — Builder slice 5: Explain/Report registration.
 * validation/vc-40.test.js — node:test + assert/strict.
 *
 * Verifies: route id 'builder-custom' is registered in explain.js and
 * report.js (one additive line each) so a free-builder solveBuilder
 * result explains/reports through the existing handlers with NO invented
 * fields; unknown routes still throw; closure + non-convergence warning
 * paths fire (synthetic inputs — the product result shape gains no
 * field in this slice); routed explain/report output is undisturbed;
 * presets.js deliberately does NOT register builder-custom (its model
 * label 'Flowsheet template (guided)' would mislabel a free-builder
 * topology, and no panel consumes it); the Free builder panel script
 * registers a returned result for Explain/Report and clears that
 * registration on invalid topology / solve error (static checks here,
 * runtime behavior in the slice-5 harness).
 *
 * Field-name gap CLOSED by audit fix vc-53: explain/report now alias
 * builder overallClosureKgH + unitClosures[], so builder runs show
 * closure lines/warnings. (Previously documented here as a gap.)
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { solveBuilder } = require(path.join(__dirname, '..', 'flowsheet', 'builder-solve.js'));
const { explainFlowsheetRun } = require(path.join(__dirname, '..', 'flowsheet', 'explain.js'));
const { buildReport } = require(path.join(__dirname, '..', 'flowsheet', 'report.js'));
const { describeTemplate } = require(path.join(__dirname, '..', 'flowsheet', 'presets.js'));

// Hand case (computed by hand before running):
//   F1: H2 10 + N2 5, F2: H2 3 (300 K, 1 bar) -> MIX-1 -> SPL-1
//   fractions [0.6, 0.4] -> P1 (designated product), P2.
//   MIXOUT: H2 13, N2 5. P1: H2 7.8, N2 3. P2: H2 5.2, N2 2.
//   freshMassKgH = 13*2.01588 + 5*28.0134 = 166.27344 kg/h (stream.js MWs)
//   prodMass (P1) = 7.8*2.01588 + 3*28.0134 = 99.764064 kg/h
//   Acyclic single pass: iterations 1, residual 0.
function handTopology() {
  return {
    units: [
      { id: 'MIX-1', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MOUT'] },
      { id: 'SPL-1', kind: 'splitter', inputs: ['MOUT'], outputs: ['P1', 'P2'], params: { fractions: [0.6, 0.4] } }
    ],
    streams: [],
    feeds: [
      { id: 'F1', components: ['H2', 'N2'], molarFlows: [10, 5], T: 300, P: 1, phase: 'gas' },
      { id: 'F2', components: ['H2'], molarFlows: [3], T: 300, P: 1, phase: 'gas' }
    ],
    tears: [],
    designations: { product: 'P1' }
  };
}

function numFromLine(text, prefix) {
  const line = text.split('\n').find((l) => l.startsWith(prefix));
  assert.ok(line, 'report must contain a line starting with "' + prefix + '"');
  const m = line.match(/-?\d+(\.\d+)?([eE][-+]?\d+)?/);
  assert.ok(m, 'line must carry a number: ' + line);
  return Number(m[0]);
}

test('VC-40: builder-custom result explains with hand-computed lines, nothing invented', () => {
  const result = solveBuilder(handTopology());
  assert.equal(result.converged, true, 'hand case must converge');
  assert.equal(result.iterations, 1, 'acyclic hand case is a single pass');
  const ex = explainFlowsheetRun('builder-custom', result);
  assert.equal(ex.route, 'builder-custom');
  assert.equal(ex.title, 'Free builder (custom flowsheet)');
  assert.ok(ex.lines.includes('Product: 99.764 kg/h.'), 'product line hand-computed: ' + ex.lines.join(' | '));
  assert.ok(ex.lines.includes('Fresh feed: 166.273 kg/h.'), 'fresh feed line hand-computed');
  assert.ok(ex.lines.includes('Solver iterations: 1.'), 'iterations line present');
  assert.ok(ex.lines.includes('Solver residual: 0.000000 kmol/h.'), 'residual line present');
  assert.ok(ex.lines.includes('Model: SIMPLIFIED STEADY-STATE.'), 'model line present');
  assert.ok(ex.lines.includes('Note: Units used: mixer, splitter. SIMPLIFIED STEADY-STATE: steady-state only; no reactions; no pressure/heat-transfer models; no dynamics.'),
    'disclaimer line names the ops used');
  assert.ok(!ex.lines.some((l) => l.startsWith('Recycle:')), 'no recycle line (not designated — never invented)');
  assert.ok(!ex.lines.some((l) => l.startsWith('Purge:')), 'no purge line (not designated — never invented)');
  // Closure alias landed in the audit fix (vc-53): builder closure
  // lines now show instead of being silently dropped.
  assert.ok(ex.lines.includes('Unit mass closure (max): 0.000000 kg/h.'), 'unit closure line present (vc-53 alias)');
  assert.ok(ex.lines.includes('Overall mass closure: 0.000000 kg/h.'), 'overall closure line present (vc-53 alias)');
  assert.deepEqual(ex.warnings, [], 'converged hand case carries no warnings');
});

test('VC-40: builder-custom result reports with hand-computed values, title fallback works', () => {
  const result = solveBuilder(handTopology());
  const rep = buildReport({ route: 'builder-custom', result: result });
  assert.ok(rep.text.includes('Route: Free builder (custom flowsheet)'), 'route line present');
  assert.ok(rep.text.includes('Title: Free builder (custom flowsheet)'), 'absent title falls back to route display name');
  assert.ok(Math.abs(numFromLine(rep.text, 'Product mass:') - 99.764064) < 1e-9, 'product mass hand-computed');
  assert.ok(Math.abs(numFromLine(rep.text, 'Fresh feed mass:') - 166.27344) < 1e-9, 'fresh feed mass hand-computed');
  assert.ok(rep.text.includes('Converged: yes'), 'converged line present');
  assert.ok(rep.text.includes('Iterations: 1'), 'iterations line present');
  assert.ok(rep.text.includes('Residual: 0 kmol/h'), 'residual line present');
  assert.ok(rep.text.includes('Model: SIMPLIFIED STEADY-STATE'), 'model line present');
  assert.ok(!rep.text.includes('Warnings:'), 'no warnings section for a clean converged run');
  assert.ok(rep.html.includes('<h3>NIRA Chemicals - Run Report</h3>'), 'html heading present');
  assert.ok(rep.html.includes('Free builder (custom flowsheet)'), 'html carries the builder title');
});

test('VC-40: unknown routes still throw in explain and report', () => {
  assert.throws(() => explainFlowsheetRun('bogus-route', {}), /unknown route/);
  assert.throws(() => buildReport({ route: 'bogus-route', result: {} }), /unknown route/);
});

test('VC-40: closure warnings fire above 0.01 and stay silent at exactly 0.01 (synthetic)', () => {
  const over = {
    converged: true, iterations: 5, residual: 1e-11,
    massClosureKgH: 0.5, overallMassClosureKgH: 0.2,
    modelType: 'SIMPLIFIED STEADY-STATE', disclaimer: 'synthetic warning-path input'
  };
  const ex = explainFlowsheetRun('builder-custom', over);
  assert.equal(ex.warnings.length, 2, 'both closure warnings fire in explain');
  const rep = buildReport({ route: 'builder-custom', result: over });
  assert.ok(rep.text.includes('Warnings:'), 'report warnings section present');
  assert.ok(rep.text.includes('Unit mass closure (max) exceeds 0.01 kg/h: 0.5 kg/h.'), 'unit closure warning present');
  assert.ok(rep.text.includes('Overall mass closure exceeds 0.01 kg/h: 0.2 kg/h.'), 'overall closure warning present');
  const atLimit = {
    converged: true, iterations: 5, residual: 1e-11,
    massClosureKgH: 0.01, overallMassClosureKgH: 0.01,
    modelType: 'SIMPLIFIED STEADY-STATE', disclaimer: 'synthetic warning-path input'
  };
  assert.deepEqual(explainFlowsheetRun('builder-custom', atLimit).warnings, [],
    'exactly 0.01 does not warn in explain');
  assert.ok(!buildReport({ route: 'builder-custom', result: atLimit }).text.includes('Warnings:'),
    'exactly 0.01 does not warn in report (strictly greater rule)');
});

test('VC-40: non-converged builder result warns in explain and report (synthetic)', () => {
  const nc = {
    converged: false, iterations: 200, residual: 0.001, streams: null,
    message: 'synthetic non-convergence input'
  };
  const ex = explainFlowsheetRun('builder-custom', nc);
  assert.ok(ex.warnings.some((w) => /did not converge/.test(w)), 'explain non-convergence warning present');
  assert.ok(!ex.lines.some((l) => l.startsWith('Product:')), 'no product line for a non-converged run');
  const rep = buildReport({ route: 'builder-custom', result: nc });
  assert.ok(rep.text.includes('Converged: no'), 'report shows converged: no');
  assert.ok(rep.text.includes('Solver did not converge.'), 'report non-convergence warning present');
});

test('VC-40: routed explain/report output undisturbed by the new registry line', () => {
  const routed = {
    prodMass: 190, freshMassKgH: 300, recycleMass: 675.788,
    converged: true, iterations: 42, residual: 1e-11,
    modelType: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED',
    disclaimer: 'routed synthetic input'
  };
  const ex = explainFlowsheetRun('methanol-m-gas', routed);
  assert.equal(ex.title, 'Methanol (m-gas)', 'routed title unchanged');
  assert.ok(ex.lines.includes('Product: 190.000 kg/h.'), 'routed product line unchanged');
  assert.ok(ex.lines.some((l) => l.startsWith('Recycle ratio')), 'derived recycle ratio line still present');
  const rep = buildReport({ route: 'methanol-m-gas', result: routed });
  assert.ok(rep.text.includes('Route: Methanol (m-gas)'), 'routed report route line unchanged');
});

test('VC-40: presets deliberately does not register builder-custom', () => {
  // presets MODEL is 'Flowsheet template (guided)' for every route;
  // registering builder-custom would mislabel a free-builder topology
  // as a guided template, and no panel consumes it. Skip is deliberate.
  assert.throws(() => describeTemplate('builder-custom', {}), /unknown route/);
});

test('VC-40: Free builder panel registers returned results and clears on failure (static)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const start = html.indexOf('/* Free builder panel handler.');
  assert.notEqual(start, -1, 'index.html must contain the builder panel handler');
  const end = html.indexOf('</script>', start);
  assert.notEqual(end, -1, 'builder panel handler must close');
  const block = html.slice(start, end);
  const stash = "window.__niraLastFlowsheet = { route: 'builder-custom', title: 'Free builder (custom flowsheet)', result: res };";
  assert.equal(block.split(stash).length - 1, 1, 'panel stashes a returned result exactly once');
  assert.equal(block.split('window.__niraLastFlowsheet = null;').length - 1, 4,
    'panel clears the registration on all four failure paths (module missing x2, invalid, solve error)');
});
