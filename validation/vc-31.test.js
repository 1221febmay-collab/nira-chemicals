/* NIRA Chemicals V10 — Phase 5, P5-2 wiring: template display panel.
 * validation/vc-31.test.js — node:test + assert/strict.
 *
 * STATIC wiring checks only: the template button/div in the Flowsheet Run
 * panel, the presets.js triple after the report.js triple, the
 * window.NiraPresets expose, and the template handler's describeTemplate
 * call + route-select read. No browser run, no presets execution here
 * (the vm harness covers runtime behavior).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function tripleFor(file) {
  return '<script>var module = {exports:{}};</script>'
    + '<script src="' + file + '"></script>'
    + '<script>window.__niraModules[\'' + file + '\'] = module.exports;</script>';
}

function handlerBlock() {
  const start = html.indexOf('Template display handler');
  const end = html.indexOf('P3-3 Flowsheet Run panel handler');
  assert.notEqual(start, -1, 'index.html must contain the template handler');
  assert.notEqual(end, -1, 'index.html must contain the flowsheet handler');
  assert.ok(start < end, 'template handler must come before the flowsheet handler');
  return html.slice(start, end);
}

test('VC-31: template button/div present and ordered after the Report div', () => {
  const reportPos = html.indexOf('id="flowsheetReport"');
  const btnPos = html.indexOf('id="flowsheetTemplateBtn"');
  const divPos = html.indexOf('id="flowsheetTemplate"');
  assert.notEqual(reportPos, -1, 'index.html must contain flowsheetReport');
  assert.notEqual(btnPos, -1, 'index.html must contain flowsheetTemplateBtn');
  assert.notEqual(divPos, -1, 'index.html must contain flowsheetTemplate');
  assert.ok(reportPos < btnPos, 'template button must come after the Report div');
  assert.ok(btnPos < divPos, 'template div must come after the template button');
  assert.ok(html.includes('>Show template</button>'), 'template button must read "Show template"');
});

test('VC-31: presets triple present after the report triple', () => {
  const reportTriple = tripleFor('flowsheet/report.js');
  const presetsTriple = tripleFor('flowsheet/presets.js');
  const reportPos = html.indexOf(reportTriple);
  const presetsPos = html.indexOf(presetsTriple);
  assert.notEqual(reportPos, -1, 'index.html must contain the report.js triple');
  assert.notEqual(presetsPos, -1, 'index.html must contain the presets.js triple');
  assert.ok(reportPos < presetsPos, 'presets triple must come after the report triple');
});

test('VC-31: window.NiraPresets exposed', () => {
  assert.ok(html.includes("window.__niraModules['flowsheet/presets.js']"), 'index.html must read the presets registry entry');
  assert.ok(html.includes('window.NiraPresets'), 'index.html must expose window.NiraPresets');
});

test('VC-31: template handler calls describeTemplate and reads the route select', () => {
  const block = handlerBlock();
  assert.ok(block.includes('describeTemplate'), 'handler must call describeTemplate');
  assert.ok(block.includes('flowsheetRoute'), 'handler must read the route select');
  assert.ok(block.includes('flowsheetTemplateBtn'), 'handler must wire the template button');
  assert.ok(block.includes('NiraPresets'), 'handler must use window.NiraPresets');
  assert.ok(block.includes('is not loaded'), 'handler must show a load error when presets is missing');
  assert.ok(block.includes('unknown route'), 'handler must show an error for an unknown route');
});
