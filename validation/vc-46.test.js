/* VC-46: print/PDF process datasheet backend (flowsheet/print-report.js).
 * Backend tests only; panel static assertions are appended by the parent
 * at the marker at the end of this file.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPrintHtml, escapeHtml } = require('../flowsheet/print-report.js');

function convergedInput() {
  return {
    route: 'builder-custom',
    title: 'Free builder (custom flowsheet)',
    result: {
      converged: true,
      iterations: 1,
      residual: 0,
      prodMass: 99.765,
      freshMassKgH: 166.275,
      modelType: 'SIMPLIFIED STEADY-STATE',
      disclaimer: 'Simplified steady-state model.'
    },
    streamRows: [
      {
        id: 'MOUT', components: ['H2', 'N2'], molarFlows: [13, 5],
        massFlows: [26.208, 140.07], massFlow: 166.278, T: 300, P: 1, phase: 'gas'
      },
      {
        id: 'P1', components: ['H2'], molarFlows: [7.8],
        massFlows: [15.7248], massFlow: 15.7248, T: 300, P: 1, phase: 'gas'
      }
    ],
    closures: {
      unitClosures: [
        { unit: 'MIX-1', kind: 'mixer', closureKgH: 0 },
        { unit: 'SPL-1', kind: 'splitter', closureKgH: 0 }
      ],
      overallClosureKgH: 0,
      terminalStreamIds: ['P1', 'P2']
    },
    generatedAt: '2026-12-24 13:00 IST'
  };
}

test('VC-46 (i): converged datasheet has banner, label, rows, closures', () => {
  const html = buildPrintHtml(convergedInput());
  assert.ok(html.startsWith('<!doctype html>'), 'complete standalone document');
  assert.ok(html.includes('PRELIMINARY - NOT VALIDATED FOR PLANT OPERATION'),
    'prominent preliminary banner');
  assert.ok(html.includes('PRELIMINARY / NOT FOR PLANT OPERATION'),
    'footer disclaimer repeats');
  assert.ok(html.includes('SIMPLIFIED STEADY-STATE'), 'model label verbatim');
  assert.ok(html.includes('Simplified steady-state model.'), 'disclaimer verbatim');
  assert.ok(html.includes('Free builder (custom flowsheet)'), 'title verbatim');
  assert.ok(html.includes('builder-custom'), 'route verbatim');
  assert.ok(html.includes('Generated: 2026-12-24 13:00 IST'),
    'caller-supplied generatedAt shown');
  assert.ok(html.includes('@media print'), 'print rules present');
  assert.ok(html.includes('tabular-nums'), 'tabular numbers');
  // Stream table: hand values verbatim.
  assert.ok(html.includes('MOUT') && html.includes('H2') && html.includes('N2'));
  assert.ok(html.includes('>13<') || html.includes('13</td>'), 'molar flow verbatim');
  assert.ok(html.includes('26.208'), 'mass flow verbatim, no rounding');
  assert.ok(html.includes('140.07'), 'mass flow verbatim');
  assert.ok(html.includes('15.7248'), 'product stream mass verbatim');
  // Closures.
  assert.ok(html.includes('MIX-1') && html.includes('mixer'));
  assert.ok(html.includes('Overall closure: 0 kg/h'));
  assert.ok(html.includes('Terminal streams: P1, P2'));
  // Summary verbatim.
  assert.ok(html.includes('99.765 kg/h'), 'product mass verbatim');
  assert.ok(html.includes('166.275 kg/h'), 'fresh feed verbatim');
});

test('VC-46 (ii): non-converged shows NO stream numbers even if rows passed', () => {
  const input = convergedInput();
  input.result = {
    converged: false, iterations: 200, residual: 0.5,
    prodMass: 12345.678, modelType: 'SIMPLIFIED STEADY-STATE'
  };
  const html = buildPrintHtml(input);
  assert.ok(html.includes('Solver did not converge'),
    'non-convergence stated plainly');
  assert.ok(html.includes('No stream numbers are shown'),
    'honesty gate stated');
  assert.ok(!html.includes('26.208'), 'stream mass NOT shown');
  assert.ok(!html.includes('140.07'), 'stream mass NOT shown');
  assert.ok(!html.includes('MOUT'), 'stream ids NOT shown');
  assert.ok(!html.includes('12345.678'),
    'unconverged product number NOT printed as a result');
  assert.ok(!html.includes('Terminal streams: P1'),
    'closure numbers NOT shown');
  assert.ok(html.includes('PRELIMINARY - NOT VALIDATED FOR PLANT OPERATION'),
    'banner still present');
  assert.ok(html.includes('SIMPLIFIED STEADY-STATE'), 'label still verbatim');
});

test('VC-46 (iii): missing fields render as not reported, never invented', () => {
  const html = buildPrintHtml({ result: { converged: true } });
  assert.ok(html.includes('Route: not reported'));
  assert.ok(html.includes('Title: not reported'));
  assert.ok(html.includes('Model: not reported'));
  assert.ok(html.includes('Product mass</td><td class="num">not reported</td>'));
  assert.ok(html.includes('Stream table: not reported'));
  assert.ok(html.includes('Closures: not reported'));
  assert.ok(!html.includes('Generated:'), 'no date line when generatedAt absent');
});

test('VC-46 (iv): convergence not reported gates stream numbers', () => {
  const input = convergedInput();
  delete input.result.converged;
  const html = buildPrintHtml(input);
  assert.ok(html.includes('Convergence was not reported'));
  assert.ok(!html.includes('26.208'), 'stream numbers gated');
  assert.ok(html.includes('Converged</td><td class="num">not reported</td>'));
});

test('VC-46 (v): user text is HTML-escaped everywhere', () => {
  const input = convergedInput();
  input.title = '<script>alert(1)</script>';
  input.streamRows[0].id = '"><img src=x onerror=alert(2)>';
  input.result.disclaimer = 'a & b < c';
  const html = buildPrintHtml(input);
  assert.ok(!html.includes('<script>alert(1)</script>'), 'title script neutralized');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<img src=x'), 'stream name img neutralized');
  assert.ok(html.includes('a &amp; b &lt; c'), 'disclaimer escaped');
  assert.equal(escapeHtml('<a href="x">\'&\'</a>'),
    '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('VC-46 (vi): strictness — bad input throws, never silently hides', () => {
  assert.throws(() => buildPrintHtml(null), TypeError);
  assert.throws(() => buildPrintHtml({}), TypeError);
  assert.throws(() => buildPrintHtml({ result: { prodMass: 'lots' } }), TypeError);
  assert.throws(() => buildPrintHtml({ result: { converged: 'yes' } }), TypeError);
  assert.throws(() => buildPrintHtml({ result: {}, title: 42 }), TypeError);
  assert.throws(() => buildPrintHtml({ result: {}, generatedAt: 123 }), TypeError);
  assert.throws(() => buildPrintHtml({ result: {}, streamRows: {} }), TypeError);
  assert.throws(() => buildPrintHtml({ result: {}, closures: [] }), TypeError);
});

test('VC-46 (vii): deterministic — same input, identical output', () => {
  const a = buildPrintHtml(convergedInput());
  const b = buildPrintHtml(convergedInput());
  assert.equal(a, b);
});

/* --- Append marker: parent panel static assertions go below this line. --- */

/* --- Panel wiring section (parent, print wiring step): static
 * assertions that index.html loads print-report.js, exposes it, and
 * wires the Print datasheet button to the last-run stash. Runtime
 * behavior is covered by the print harness. --- */
const fs = require('node:fs');
const path = require('node:path');

function indexHtml46() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
}

test('VC-46 (viii): print-report loader triple + expose present', () => {
  const html = indexHtml46();
  assert.ok(html.includes('<script src="flowsheet/print-report.js"></script>'),
    'index.html loads flowsheet/print-report.js');
  assert.ok(html.includes("window.__niraModules['flowsheet/print-report.js'] = module.exports;"),
    'print-report registered in the module table');
  assert.ok(html.includes('window.NiraPrintReport = prt;'),
    'print-report exposed as window.NiraPrintReport');
});

test('VC-46 (ix): Print datasheet button wiring (static)', () => {
  const html = indexHtml46();
  assert.ok(html.includes('<button id="printDatasheetBtn"'), 'print button present');
  assert.ok(html.includes('mod.buildPrintHtml({'),
    'handler builds datasheet via print-report module');
  assert.ok(html.includes('window.__niraLastFlowsheet'),
    'handler reads the last-run stash');
  assert.ok(html.includes('No flowsheet run yet'),
    'honest message when no run exists');
});
