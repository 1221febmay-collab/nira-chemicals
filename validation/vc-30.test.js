/* NIRA Chemicals V10 — Phase 5, P5-4: Report button wiring.
 * validation/vc-30.test.js — node:test + assert/strict, STATIC checks only.
 * Verifies the Flowsheet Run panel has the Report button + output div
 * (after the Explain output div), the report.js triple follows the
 * explain.js triple, window.NiraReport is exposed, and the report
 * handler calls buildReport and handles the no-run case.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const EXPLAIN_TRIPLE = `<script>var module = {exports:{}};</script><script src="flowsheet/explain.js"></script><script>window.__niraModules['flowsheet/explain.js'] = module.exports;</script>`;
const REPORT_TRIPLE = `<script>var module = {exports:{}};</script><script src="flowsheet/report.js"></script><script>window.__niraModules['flowsheet/report.js'] = module.exports;</script>`;

test('VC-30: Report button + output div in Flowsheet Run panel, after Explain', () => {
  const explainPos = html.indexOf('id="flowsheetExplain"');
  const btnPos = html.indexOf('id="flowsheetReportBtn"');
  const divPos = html.indexOf('id="flowsheetReport"');
  assert.ok(explainPos !== -1, 'index.html must contain the Explain output div');
  assert.ok(btnPos !== -1, 'index.html must contain element flowsheetReportBtn');
  assert.ok(divPos !== -1, 'index.html must contain element flowsheetReport');
  assert.ok(btnPos > explainPos, 'Report button must come after the Explain output div');
  assert.ok(divPos > btnPos, 'Report output div must come after the Report button');
});

test('VC-30: report.js triple present right after explain.js triple', () => {
  assert.ok(html.includes(EXPLAIN_TRIPLE), 'index.html must contain the explain.js triple');
  assert.ok(html.includes(REPORT_TRIPLE), 'index.html must contain the report.js triple');
  assert.ok(html.indexOf(REPORT_TRIPLE) > html.indexOf(EXPLAIN_TRIPLE), 'report.js triple must come after explain.js triple');
});

test('VC-30: window.NiraReport exposed from the report.js registry entry', () => {
  assert.ok(html.includes("window.__niraModules['flowsheet/report.js']"), 'expose script must read the report.js registry entry');
  assert.ok(html.includes('window.NiraReport'), 'expose script must set window.NiraReport');
});

test('VC-30: report handler calls buildReport and handles no-run', () => {
  assert.ok(html.includes('flowsheetReportBtn'), 'report handler must reference the Report button');
  assert.ok(html.includes('buildReport'), 'report handler must call buildReport');
  assert.ok(html.includes('__niraLastFlowsheet'), 'report handler must read window.__niraLastFlowsheet');
  assert.ok(html.includes('Run a flowsheet first, then ask for a report.'), 'report handler must show the no-run message');
});
