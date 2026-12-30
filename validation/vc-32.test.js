/* NIRA Chemicals V10 — Dynamics Lab Export CSV wiring.
 * validation/vc-32.test.js — node:test + assert/strict.
 *
 * STATIC wiring checks only: the Export CSV button/div, the export.js
 * triple, the window.NiraExport expose, the export handler's calls, and
 * the single stash line inside the dynamics handler block.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

/* Contract updated 24 Dec 2026 (UI slice 4, approved mockup plan):
 * the Export CSV button moved into the Dynamics Lab action bar above
 * the trend table; wiring is by id, so button order is presentation
 * only. The export status div still follows the trend div. */
test('VC-32: Export button and div present; export div after the dynamicsTrend div', () => {
  const trend = html.indexOf('id="dynamicsTrend"');
  const btn = html.indexOf('id="dynamicsExportBtn"');
  const div = html.indexOf('id="dynamicsExport"');
  assert.notEqual(trend, -1, 'index.html must contain dynamicsTrend');
  assert.notEqual(btn, -1, 'index.html must contain dynamicsExportBtn');
  assert.notEqual(div, -1, 'index.html must contain dynamicsExport');
  assert.ok(trend < div, 'export div must come after the dynamicsTrend div');
});

test('VC-32: export triple present after the presets triple', () => {
  const presets = html.indexOf("window.__niraModules['flowsheet/presets.js'] = module.exports;");
  const exp = html.indexOf("window.__niraModules['flowsheet/export.js'] = module.exports;");
  assert.notEqual(presets, -1, 'index.html must contain the presets triple');
  assert.notEqual(exp, -1, 'index.html must contain the export triple');
  assert.ok(presets < exp, 'export triple must come after the presets triple');
  assert.ok(html.includes('<script src="flowsheet/export.js"></script>'), 'index.html must load flowsheet/export.js');
});

test('VC-32: window.NiraExport exposed', () => {
  assert.ok(html.includes('window.NiraExport = xp'), 'expose script must set window.NiraExport');
});

test('VC-32: export handler calls exportSeries and reads __niraDynamicsSeries', () => {
  assert.ok(html.includes('window.NiraExport.exportSeries'), 'export handler must call NiraExport.exportSeries');
  assert.ok(html.includes('window.__niraDynamicsSeries'), 'export handler must read __niraDynamicsSeries');
  assert.ok(html.includes('nira-dynamics-trend.csv'), 'export handler must use the nira-dynamics-trend.csv download name');
});

test('VC-32: dynamics handler block contains the stash line inside render()', () => {
  const start = html.indexOf('/* P4-3 Dynamics Lab panel handler.');
  assert.notEqual(start, -1, 'index.html must contain the dynamics handler block');
  const end = html.indexOf('})();', start);
  assert.notEqual(end, -1, 'dynamics handler block must close');
  const block = html.slice(start, end);
  const stash = 'window.__niraDynamicsSeries = sim.recorder.getSeries();';
  assert.ok(block.includes(stash), 'dynamics handler block must contain the stash line');
  assert.ok(block.indexOf('function render()') < block.indexOf(stash), 'stash line must sit inside render()');
});
