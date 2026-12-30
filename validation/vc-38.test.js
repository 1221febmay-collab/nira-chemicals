/* NIRA Chemicals V10 — Free builder slice 3: palette + feed editor + panel wiring.
 * validation/vc-38.test.js — node:test + assert/strict, STATIC checks only.
 *
 * Verifies: the Free builder panel elements; the palette kinds (exactly
 * the 8 solver ops + 8 refusal entries, no 'custom', reactor refusal
 * (heater/cooler + valve unlocked by vc-47, compressor + pump by
 * vc-54; counts updated 6+10 -> 8+8, palette total still 16)
 * sentence exact); the feed component list is derived from stream.js
 * COMPONENT_KEYS minus Inert (not a hard-coded list); the palette
 * triple + expose lines; the routed-panel ids undisturbed at their
 * measured baselines; the builder script writes no results table
 * (run registration for Explain/Report landed in slice 5 — vc-40).
 * Runtime form->topology
 * behavior is covered by the vm harness.
 *
 * Baselines measured on the fresh master download before cutting:
 * flowsheetRunPanel 1, dynamicsPanel 1, flowsheetExplain 4,
 * flowsheetReport 4, flowsheetTemplate 4, dynamicsExport 4.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const palette = require(path.join(__dirname, '..', 'flowsheet', 'builder-palette.js'));


function builderBlock() {
  const start = html.indexOf('/* Free builder panel handler.');
  assert.notEqual(start, -1, 'index.html must contain the builder panel handler');
  const end = html.indexOf('</script>', start);
  assert.notEqual(end, -1, 'builder panel handler must close');
  return html.slice(start, end);
}

function countOf(needle) {
  return html.split(needle).length - 1;
}

test('VC-38: Free builder panel elements present exactly once', () => {
  for (const id of ['builderPanel', 'builderUnitKind', 'builderUnitId',
    'builderUnitInputs', 'builderUnitOutputs', 'builderParams', 'builderAddUnitBtn',
    'builderUnitsList', 'builderFeedId', 'builderFeedComponent', 'builderFeedFlow',
    'builderAddComponentBtn', 'builderFeedComponents', 'builderFeedT', 'builderFeedP',
    'builderFeedPhase', 'builderAddFeedBtn', 'builderFeedsList', 'builderTopoView',
    'builderRunBtn', 'builderErrors', 'builderStatus']) {
    assert.equal(countOf('id="' + id + '"'), 1, 'panel element ' + id + ' must appear exactly once');
  }
  const panelPos = html.indexOf('id="builderPanel"');
  const runPos = html.indexOf('id="flowsheetRunPanel"');
  const dynPos = html.indexOf('id="dynamicsPanel"');
  assert.ok(runPos < panelPos && panelPos < dynPos, 'builder panel must sit after the Flowsheet Run panel and before the Dynamics panel');
});

test('VC-38: palette kinds exactly 10 solver ops + 7 refusals, no custom (vc-60)', () => {
  assert.deepEqual(palette.SOLVER_KINDS, ['mixer', 'splitter', 'separator', 'flash', 'reactor', 'compressor', 'pump', 'valve', 'heater', 'exchanger']);
  assert.deepEqual(palette.REFUSAL_KINDS, ['column', 'tank', 'psa', 'membrane', 'filter', 'dryer', 'crystallizer']);
  assert.equal(palette.PALETTE.length, 17, 'palette must hold exactly 17 entries (reactor unlocked in place by vc-60; 7 refusals unchanged)');
  assert.equal(palette.getPaletteEntry('custom'), null, 'palette must not contain a custom entry');
  assert.equal(palette.getPaletteEntry('reactor').available, true, 'reactor unlocked by vc-60 as prescribed-conversion op');
  for (const e of palette.PALETTE.filter((x) => !x.available)) {
    assert.equal(typeof e.refusal, 'string', 'refusal entry ' + e.kind + ' must carry a refusal note');
    assert.ok(e.refusal.length > 0, 'refusal entry ' + e.kind + ' must name why it is unavailable');
  }
});

test('VC-38: solver op arity + param schemas match the native ops', () => {
  const mixer = palette.getPaletteEntry('mixer');
  assert.equal(mixer.minInputs, 2, 'mixer needs >= 2 inputs');
  assert.equal(mixer.minOutputs, 1, 'mixer has 1 output');
  assert.deepEqual(mixer.params, [], 'mixer takes no params');
  const splitter = palette.getPaletteEntry('splitter');
  assert.equal(splitter.minOutputs, 2, 'splitter needs >= 2 outputs');
  assert.equal(splitter.params.length, 1, 'splitter has exactly one param');
  assert.equal(splitter.params[0].name, 'fractions', 'splitter param is fractions');
  assert.equal(splitter.params[0].required, true, 'splitter fractions are required');
  assert.equal(splitter.params[0].min, 0, 'splitter fractions min 0');
  assert.equal(splitter.params[0].max, 1, 'splitter fractions max 1');
  const separator = palette.getPaletteEntry('separator');
  assert.equal(separator.minOutputs, 2, 'separator has exactly 2 outputs');
  assert.equal(separator.maxOutputs, 2, 'separator has exactly 2 outputs');
  assert.equal(separator.params[0].name, 'recovery', 'separator param is recovery');
  assert.equal(separator.params[0].required, true, 'separator recovery is required');
  const flash = palette.getPaletteEntry('flash');
  assert.deepEqual(flash.params.map((p) => p.name), ['T_K', 'P_bar'], 'flash params are T_K and P_bar');
  for (const p of flash.params) {
    assert.equal(p.required, true, 'flash param ' + p.name + ' is required');
    assert.equal(p.exclusiveMin, 0, 'flash param ' + p.name + ' must be > 0');
  }
});

test('VC-38: feed component list derived from COMPONENT_KEYS minus Inert', () => {
  const block = builderBlock();
  assert.ok(block.includes("window.__niraModules['flowsheet/stream.js']"), 'panel script must read the stream module from the registry');
  assert.ok(block.includes('COMPONENT_KEYS'), 'panel script must derive the feed list from COMPONENT_KEYS');
  assert.ok(block.includes("c !== 'Inert'"), 'panel script must exclude Inert from the feed list');
  assert.ok(!block.includes('C6H6'), 'panel script must not hard-code a component list (C6H6 probe)');
  assert.ok(!block.includes('CH3COOH'), 'panel script must not hard-code a component list (CH3COOH probe)');
  assert.ok(block.includes('window.__niraBuilderForm'), 'panel script must expose the form namespace');
  assert.ok(block.includes('form.buildTopology = buildTopology'), 'panel script must expose buildTopology');
});

test('VC-38: palette triple after presets triple + expose lines present', () => {
  const presetsTriple = '<script src="flowsheet/presets.js"></script>';
  const paletteTriple = '<script src="flowsheet/builder-palette.js"></script>';
  assert.equal(countOf(paletteTriple), 1, 'palette triple must appear exactly once');
  assert.ok(html.indexOf(presetsTriple) < html.indexOf(paletteTriple), 'palette triple must sit after the presets triple');
  assert.equal(countOf('window.NiraBuilderPalette = bp'), 1, 'expose line NiraBuilderPalette must appear once');
  assert.equal(countOf('window.NiraBuilderTopology = bt'), 1, 'expose line NiraBuilderTopology must appear once');
  assert.equal(countOf('window.NiraBuilderSolve = bs'), 1, 'expose line NiraBuilderSolve must appear once');
});

test('VC-38: routed-panel ids undisturbed at measured baselines', () => {
  assert.equal(countOf('flowsheetRunPanel'), 1, 'Flowsheet Run panel id baseline 1');
  assert.equal(countOf('dynamicsPanel'), 1, 'Dynamics panel id baseline 1');
  assert.equal(countOf('flowsheetExplain'), 4, 'Explain id baseline 4');
  assert.equal(countOf('flowsheetReport'), 4, 'Report id baseline 4');
  assert.equal(countOf('flowsheetTemplate'), 4, 'Template id baseline 4');
  assert.equal(countOf('dynamicsExport'), 4, 'Export id baseline 4');
});

test('VC-38: builder script shows status only — no results table (registration is vc-40)', () => {
  const block = builderBlock();
  assert.ok(!block.includes('flowsheetResults'), 'builder script must not write to the routed results div');
  assert.ok(!block.includes('flowsheetStreams'), 'builder script must not write to the routed streams div');
  assert.ok(block.includes('Converged: true'), 'builder status line must report convergence');
  assert.ok(block.includes('iterations: '), 'builder status line must report iterations');
  assert.ok(block.includes('residual: '), 'builder status line must report residual');
});

test('VC-38: palette honesty labels match the native op labels', () => {
  assert.equal(palette.getPaletteEntry('mixer').honestyLabel, 'TOPOLOGY ONLY', 'mixer palette label must match its native op label');
  assert.equal(palette.getPaletteEntry('splitter').honestyLabel, 'NOT MODELED', 'splitter palette label must match its native op label');
  assert.equal(palette.getPaletteEntry('separator').honestyLabel, 'NOT MODELED', 'separator palette label must match its native op label');
  assert.equal(palette.getPaletteEntry('flash').honestyLabel, 'SIMPLIFIED STEADY-STATE', 'flash palette label must match its native op label');
});
