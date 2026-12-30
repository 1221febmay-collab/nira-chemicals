/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER RESULTS DISPLAY DATA
 * (slice 6, backend) — validation/vc-41.test.js, node:test + assert/strict.
 *
 * BACKEND tests only: streamTableRows / closureSummary / streamTableCsv
 * from flowsheet/builder-results.js. Panel static assertions are appended
 * by the parent during index.html wiring — append them AFTER the backend
 * section marker at the end of this file.
 *
 * HAND-COMPUTED case (worked out before running; MW from stream.js:
 * H2 2.01588, N2 28.0134 — no other MW source is used anywhere):
 *   F1: H2 10, N2 5 kmol/h @ 300 K, 1 bar, gas
 *       mass flows 10*2.01588 = 20.1588, 5*28.0134 = 140.067 kg/h.
 *   F2: H2 3 kmol/h @ 300 K, 1 bar, gas
 *       mass flow 3*2.01588 = 6.04764 kg/h.
 *   MIX-1 mixer [F1, F2] -> MIXOUT: H2 10+3 = 13, N2 5 (sorted H2 < N2);
 *       mass flows 13*2.01588 = 26.20644, 5*28.0134 = 140.067 kg/h;
 *       T is the adiabatic Cp-weighted mean of 300 K and 300 K (= 300 K
 *       up to float dust in the weighted-mean division, so the exact CSV
 *       below renders it via String(T) of the converged row rather than
 *       assuming the literal 300); P 1 bar; phase gas.
 *   SPL-1 splitter [MIXOUT] -> P1 (0.6) / P2 (0.4):
 *       P1: H2 13*0.6 = 7.8, N2 5*0.6 = 3;
 *           mass flows 7.8*2.01588 = 15.723864, 3*28.0134 = 84.0402 kg/h.
 *       P2: H2 13*0.4 = 5.2, N2 5*0.4 = 2;
 *           mass flows 5.2*2.01588 = 10.482576, 2*28.0134 = 56.0268 kg/h.
 *       Splitter preserves T, P, phase from MIXOUT.
 *   freshMassKgH = 20.1588 + 140.067 + 6.04764 = 166.27344 kg/h.
 *   product designated P1 -> prodMass = 15.723864 + 84.0402 = 99.764064 kg/h.
 *   Closures: mixer |166.27344 - (26.20644+140.067)| = 0; splitter
 *   |(26.20644+140.067) - (99.764064 + (10.482576+56.0268))| = 0; overall
 *   |166.27344 - (99.764064 + 66.509376)| = 0 (terminal = P1, P2). Asserted
 *   within 1e-9 kg/h (float summation order dust only).
 *   Stream order in the result: feeds first (F1, F2), then unit outputs
 *   in solve order (MIXOUT, P1, P2).
 *
 * Exact CSV (long format, String(v) rendering, trailing newline):
 *   stream,component,molarFlow_kmol_h,massFlow_kg_h,T_K,P_bar,phase
 *   F1,H2,10,20.1588,300,1,gas
 *   F1,N2,5,140.067,300,1,gas
 *   F2,H2,3,6.04764,300,1,gas
 *   MIXOUT,H2,13,26.20644,<String(MIXOUT T)>,1,gas
 *   MIXOUT,N2,5,140.067,<String(MIXOUT T)>,1,gas
 *   P1,H2,7.8,15.723864,<String(MIXOUT T)>,1,gas
 *   P1,N2,3,84.0402,<String(MIXOUT T)>,1,gas
 *   P2,H2,5.2,10.482576,<String(MIXOUT T)>,1,gas
 *   P2,N2,2,56.0268,<String(MIXOUT T)>,1,gas
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { solveBuilder } = require('../flowsheet/builder-solve.js');
const { streamTableRows, closureSummary, streamTableCsv } =
  require('../flowsheet/builder-results.js');

const HEADER = 'stream,component,molarFlow_kmol_h,massFlow_kg_h,T_K,P_bar,phase';
const close = (a, b, tol) => Math.abs(a - b) <= tol;

const handTopo = () => ({
  units: [
    { id: 'MIX-1', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MIXOUT'], params: {} },
    { id: 'SPL-1', kind: 'splitter', inputs: ['MIXOUT'], outputs: ['P1', 'P2'], params: { fractions: [0.6, 0.4] } }
  ],
  streams: [],
  feeds: [
    { id: 'F1', components: ['H2', 'N2'], molarFlows: [10, 5], T: 300, P: 1, phase: 'gas' },
    { id: 'F2', components: ['H2'], molarFlows: [3], T: 300, P: 1, phase: 'gas' }
  ],
  tears: [],
  designations: { product: 'P1' }
});

test('VC-41 (i): streamTableRows matches the converged streams exactly', () => {
  const r = solveBuilder(handTopo());
  assert.equal(r.converged, true, 'hand case must converge');
  assert.ok(close(r.freshMassKgH, 166.27344, 1e-9), 'freshMassKgH must be 166.27344');
  assert.ok(close(r.prodMass, 99.764064, 1e-9), 'prodMass (P1) must be 99.764064');

  const rows = streamTableRows(r);
  assert.deepEqual(rows.map((row) => row.id), ['F1', 'F2', 'MIXOUT', 'P1', 'P2'],
    'row order must be feeds, then unit outputs in solve order');

  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.deepEqual(byId.F1.components, ['H2', 'N2']);
  assert.deepEqual(byId.F1.molarFlows, [10, 5]);
  assert.deepEqual(byId.F1.massFlows, [10 * 2.01588, 5 * 28.0134]);
  assert.deepEqual(byId.F2.components, ['H2']);
  assert.deepEqual(byId.F2.molarFlows, [3]);
  assert.deepEqual(byId.F2.massFlows, [3 * 2.01588]);
  assert.deepEqual(byId.MIXOUT.components, ['H2', 'N2']);
  assert.deepEqual(byId.MIXOUT.molarFlows, [13, 5], 'MIXOUT must be H2 13 / N2 5');
  assert.deepEqual(byId.MIXOUT.massFlows, [13 * 2.01588, 5 * 28.0134]);
  assert.deepEqual(byId.P1.molarFlows, [13 * 0.6, 5 * 0.6], 'P1 must be H2 7.8 / N2 3');
  assert.deepEqual(byId.P1.massFlows, [(13 * 0.6) * 2.01588, (5 * 0.6) * 28.0134]);
  assert.deepEqual(byId.P2.molarFlows, [13 * 0.4, 5 * 0.4], 'P2 must be H2 5.2 / N2 2');
  assert.deepEqual(byId.P2.massFlows, [(13 * 0.4) * 2.01588, (5 * 0.4) * 28.0134]);
  assert.ok(close(byId.P1.massFlow, 99.764064, 1e-9), 'P1 total mass must be 99.764064 kg/h');
  for (const row of rows) {
    assert.ok(close(row.T, 300, 1e-9), row.id + ' T must be 300 K');
    assert.equal(row.P, 1, row.id + ' P must be 1 bar');
    assert.equal(row.phase, 'gas', row.id + ' phase must be gas');
  }

  // Copied, not aliased: mutating returned arrays must not touch the result.
  rows[2].components[0] = 'MUTATED';
  rows[2].molarFlows[0] = -999;
  rows[2].massFlows[0] = -999;
  const solvedMix = r.streams.find((s) => s.id === 'MIXOUT');
  assert.equal(solvedMix.components[0], 'H2', 'result components must not be aliased');
  assert.equal(solvedMix.molarFlows[0], 13, 'result molarFlows must not be aliased');
  assert.equal(solvedMix.massFlows[0], 13 * 2.01588, 'result massFlows must not be aliased');
});

test('VC-41 (ii): streamTableCsv exact string for the hand case', () => {
  const r = solveBuilder(handTopo());
  const mixT = String(r.streams.find((s) => s.id === 'MIXOUT').T);
  const expected = [
    HEADER,
    'F1,H2,10,' + String(10 * 2.01588) + ',300,1,gas',
    'F1,N2,5,' + String(5 * 28.0134) + ',300,1,gas',
    'F2,H2,3,' + String(3 * 2.01588) + ',300,1,gas',
    'MIXOUT,H2,13,' + String(13 * 2.01588) + ',' + mixT + ',1,gas',
    'MIXOUT,N2,5,' + String(5 * 28.0134) + ',' + mixT + ',1,gas',
    'P1,H2,' + String(13 * 0.6) + ',' + String((13 * 0.6) * 2.01588) + ',' + mixT + ',1,gas',
    'P1,N2,' + String(5 * 0.6) + ',' + String((5 * 0.6) * 28.0134) + ',' + mixT + ',1,gas',
    'P2,H2,' + String(13 * 0.4) + ',' + String((13 * 0.4) * 2.01588) + ',' + mixT + ',1,gas',
    'P2,N2,' + String(5 * 0.4) + ',' + String((5 * 0.4) * 28.0134) + ',' + mixT + ',1,gas'
  ].join('\n') + '\n';
  assert.equal(streamTableCsv(r), expected, 'CSV must match the hand-worked string exactly');
});

test('VC-41 (iii): closureSummary values for the hand case', () => {
  const r = solveBuilder(handTopo());
  const s = closureSummary(r);
  assert.deepEqual(s.unitClosures.map((c) => c.unit), ['MIX-1', 'SPL-1']);
  assert.deepEqual(s.unitClosures.map((c) => c.kind), ['mixer', 'splitter']);
  for (const c of s.unitClosures) {
    assert.ok(close(c.closureKgH, 0, 1e-9), c.unit + ' closure must be ~0 kg/h');
  }
  assert.ok(close(s.overallClosureKgH, 0, 1e-9), 'overall closure must be ~0 kg/h');
  assert.deepEqual(s.terminalStreamIds, ['P1', 'P2'], 'terminal streams must be P1, P2');

  // Copied, not aliased.
  s.unitClosures[0].closureKgH = -999;
  s.terminalStreamIds[0] = 'MUTATED';
  assert.ok(close(r.unitClosures[0].closureKgH, 0, 1e-9), 'result unitClosures must not be aliased');
  assert.equal(r.terminalStreamIds[0], 'P1', 'result terminalStreamIds must not be aliased');
});

test('VC-41 (iv): non-convergence -> zero rows, header-only CSV, null closures', () => {
  // Solver-shaped non-convergence: streams null, no closure keys at all.
  const nonConverged = {
    converged: false, iterations: 200, residual: 0.5, streams: null,
    tearValues: {}, diagnostics: {}, message: 'did not converge'
  };
  assert.deepEqual(streamTableRows(nonConverged), [], 'non-converged must yield zero rows');
  assert.equal(streamTableCsv(nonConverged), HEADER + '\n',
    'non-converged CSV must be header only');
  assert.deepEqual(closureSummary(nonConverged),
    { unitClosures: null, overallClosureKgH: null, terminalStreamIds: null },
    'non-converged closures must be all null');

  // Even a present (partial) streams array is never shown when the solve
  // did not converge — no partial table, ever.
  const partial = {
    converged: false,
    streams: [{ id: 'X', components: ['H2'], molarFlows: [1], massFlows: [2.01588], massFlow: 2.01588, T: 300, P: 1, phase: 'gas' }],
    unitClosures: [{ unit: 'U1', kind: 'mixer', closureKgH: 0 }],
    overallClosureKgH: 0,
    terminalStreamIds: ['X']
  };
  assert.deepEqual(streamTableRows(partial), [], 'partial streams must not be shown');
  assert.equal(streamTableCsv(partial), HEADER + '\n', 'partial CSV must be header only');
  assert.deepEqual(closureSummary(partial),
    { unitClosures: null, overallClosureKgH: null, terminalStreamIds: null },
    'partial closures must be all null');

  // Missing / malformed results behave the same honest way.
  for (const bad of [null, undefined, {}, { converged: true }, { converged: true, streams: null }]) {
    assert.deepEqual(streamTableRows(bad), [], 'missing streams must yield zero rows');
    assert.equal(streamTableCsv(bad), HEADER + '\n', 'missing streams CSV must be header only');
  }
});

test('VC-41 (v): absent-field honesty — nulls and empty fields, never zeros', () => {
  // Converged but carrying no closure/designation fields at all.
  const bare = { converged: true, streams: [] };
  assert.deepEqual(closureSummary(bare),
    { unitClosures: null, overallClosureKgH: null, terminalStreamIds: null },
    'absent closure fields must be null, not invented zeros');
  assert.deepEqual(streamTableRows(bare), [], 'empty streams must yield zero rows');
  assert.equal(streamTableCsv(bare), HEADER + '\n', 'empty streams CSV must be header only');

  // A stream row with absent display fields: nulls in rows, empty CSV fields.
  const sparse = {
    converged: true,
    streams: [{ id: 'S1', components: ['H2'], molarFlows: [2] }]
  };
  const rows = streamTableRows(sparse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].massFlows, null, 'absent massFlows must be null');
  assert.equal(rows[0].massFlow, null, 'absent massFlow must be null');
  assert.equal(rows[0].T, null, 'absent T must be null');
  assert.equal(rows[0].P, null, 'absent P must be null');
  assert.equal(rows[0].phase, null, 'absent phase must be null');
  assert.equal(streamTableCsv(sparse), HEADER + '\nS1,H2,2,,,,\n',
    'absent CSV fields must be empty, never zero-filled');
});

test('VC-41 (vi): CSV quoting for comma / quote / newline fields', () => {
  const tricky = {
    converged: true,
    streams: [{
      id: 'A,"B"\nC', components: ['X,Y'], molarFlows: [1], massFlows: [2],
      massFlow: 2, T: 300, P: 1, phase: 'ga"s'
    }]
  };
  assert.equal(
    streamTableCsv(tricky),
    HEADER + '\n"A,""B""\nC","X,Y",1,2,300,1,"ga""s"\n',
    'fields with comma/quote/newline must be quoted with doubled quotes');
});

/* --- Backend section ends here. Parent appends panel static assertions
 * below this marker during index.html wiring (slice 6). --- */

/* --- Panel wiring section (parent, slice 6 wiring step): static
 * assertions that index.html loads builder-results.js, exposes it,
 * renders the results section from it, and clears that section on
 * every failure path. Runtime rendering behavior is covered by the
 * slice-6 harness. --- */
const fs = require('node:fs');
const path = require('node:path');

function indexHtml() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
}
function builderPanelBlock(html) {
  const start = html.indexOf('/* Free builder panel handler.');
  assert.notEqual(start, -1, 'index.html must contain the builder panel handler');
  const end = html.indexOf('</script>', start);
  assert.notEqual(end, -1, 'builder panel handler must close');
  return html.slice(start, end);
}

test('VC-41 (vii): builder-results loader triple + expose present', () => {
  const html = indexHtml();
  assert.ok(html.includes('<script src="flowsheet/builder-results.js"></script>'),
    'index.html loads flowsheet/builder-results.js');
  assert.ok(html.includes("window.__niraModules['flowsheet/builder-results.js'] = module.exports;"),
    'builder-results registered in the module table');
  assert.ok(html.includes('window.NiraBuilderResults = br;'),
    'builder-results exposed as window.NiraBuilderResults');
});

test('VC-41 (viii): Free builder panel renders results + CSV, clears on failure (static)', () => {
  const html = indexHtml();
  assert.ok(html.includes('<div id="builderResults"'), 'results section div present in panel HTML');
  const block = builderPanelBlock(html);
  assert.ok(block.includes('var resultsMod = window.NiraBuilderResults;'),
    'panel captures the results module');
  assert.ok(block.includes('resultsMod.streamTableRows(res)'), 'panel renders rows from builder-results');
  assert.ok(block.includes('resultsMod.closureSummary(res)'), 'panel renders closures from builder-results');
  assert.ok(block.includes('resultsMod.streamTableCsv(res)'), 'CSV export uses builder-results (not exportSeries)');
  assert.ok(!block.includes('exportSeries'), 'dynamics exportSeries is not reused for the stream table');
  assert.ok(block.includes('id="builderCsvBtn"'), 'CSV export button rendered with the table');
  assert.ok(block.includes('No stream numbers are shown for an unconverged run.'),
    'non-convergence banner states zero stream numbers');
  assert.equal(block.split('clearResults();').length - 1, 4,
    'results section cleared on all four failure paths');
  assert.equal(block.split('renderResults(res);').length - 1, 1,
    'results rendered exactly once per returned result');
});
