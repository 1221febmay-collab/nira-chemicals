/* VC-44 — Builder slice 9: Degree-of-Freedom / specification checklist
 * (flowsheet/builder-dof.js, backend tests).
 *
 * The checklist is a pre-flight aid mirroring builder-topology.js +
 * builder-palette.js rules; validateTopology + Run remain the authority.
 * Panel static assertions are appended by the parent wiring step.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { specificationChecklist } = require('../flowsheet/builder-dof.js');

function validTopo() {
  return {
    units: [
      { id: 'MIX-1', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MOUT'], params: {} },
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
const errorsOf = (r) => r.items.filter((i) => i.level === 'error');
const textsOf = (r) => r.items.map((i) => i.text).join('\n');

test('VC-44 (i): valid hand topology -> ready with ok summary item', () => {
  const r = specificationChecklist(validTopo());
  assert.equal(r.ready, true);
  assert.equal(errorsOf(r).length, 0);
  const ok = r.items.filter((i) => i.level === 'ok');
  assert.equal(ok.length, 1);
  assert.ok(ok[0].text.includes('Ready to run: 2 unit(s), 2 feed(s), 0 tear(s)'));
});

test('VC-44 (ii): splitter fractions summing to 0.85 -> error naming unit and sum', () => {
  const topo = validTopo();
  topo.units[1].params.fractions = [0.5, 0.35];
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes('Splitter SPL-1: fractions sum to 0.85 (must equal 1).'));
});

test('VC-44 (iii): refused kind (column) -> error with exact refusal sentence', () => {
  // vc-60: reactor unlocked; column carries the refusal-sentence check.
  const topo = validTopo();
  topo.units.push({ id: 'C-1', kind: 'column', inputs: ['P2'], outputs: ['COUT'], params: {} });
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes(
    'Unit C-1 (column): No validated distillation-column model in the free builder v1 — '
    + 'stage-by-stage equilibrium is not modeled.'));
});

test('VC-44 (iv): dangling input -> error naming unit and stream', () => {
  const topo = validTopo();
  topo.units[0].inputs = ['F1', 'GHOST'];
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes('Unit MIX-1: input "GHOST" is not connected'));
});

test('VC-44 (v): feed components/flows length mismatch -> error with counts', () => {
  const topo = validTopo();
  topo.feeds[0].molarFlows = [10];
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes('Feed F1: 2 component(s) but 1 molar flow value(s)'));
});

test('VC-44 (vi): flash missing T_K -> error; missing P_bar -> error', () => {
  const topo = {
    units: [{ id: 'FL-1', kind: 'flash', inputs: ['F1'], outputs: ['VAP', 'LIQ'], params: { P_bar: 2 } }],
    streams: [],
    feeds: [{ id: 'F1', components: ['H2O'], molarFlows: [10], T: 350, P: 2, phase: 'liquid' }],
    tears: []
  };
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes('Flash FL-1: T_K is required and must be > 0 K (not set).'));
  topo.units[0].params = { T_K: 350 };
  const r2 = specificationChecklist(topo);
  assert.equal(r2.ready, false);
  assert.ok(textsOf(r2).includes('Flash FL-1: P_bar is required and must be > 0 bar (not set).'));
});

test('VC-44 (vii): tear referencing unknown stream -> error', () => {
  const topo = validTopo();
  topo.tears = [{ stream: 'NOPE', component: 'H2' }];
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes('Tear "NOPE" is produced by no unit'));
});

test('VC-44 (viii): malformed topologies -> error items, never throw', () => {
  for (const bad of [null, undefined, 42, 'x', [], {}, { units: [] }, { units: [], feeds: [] },
    { units: 'x', feeds: [] }, { units: [], feeds: [], tears: 'x' }]) {
    const r = specificationChecklist(bad);
    assert.equal(r.ready, false, 'ready false for ' + JSON.stringify(bad));
    assert.ok(errorsOf(r).length >= 1, 'error item for ' + JSON.stringify(bad));
  }
});

test('VC-44 (ix): ready is false whenever any error exists (mixed warn + error)', () => {
  const topo = {
    units: [
      { id: 'SEP-1', kind: 'separator', inputs: ['F1'], outputs: ['TOP', 'BOT'], params: { recovery: [0.9, 0.1] } },
      { id: 'SPL-1', kind: 'splitter', inputs: ['TOP'], outputs: ['P1', 'P2'], params: { fractions: [0.5, 0.4] } }
    ],
    streams: [],
    feeds: [{ id: 'F1', components: ['H2', 'N2'], molarFlows: [10, 5], T: 300, P: 1, phase: 'gas' }],
    tears: []
  };
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(r.items.some((i) => i.level === 'warn'
    && i.text.includes('Separator SEP-1: 2 recovery value(s) given')));
  assert.ok(errorsOf(r).some((i) => i.text.includes('fractions sum to 0.9')));
});

test('VC-44 (x): separator recovery present -> warn only, ready stays true', () => {
  const topo = {
    units: [{ id: 'SEP-1', kind: 'separator', inputs: ['F1'], outputs: ['TOP', 'BOT'], params: { recovery: [0.9, 0.1, 0.5] } }],
    streams: [],
    feeds: [{ id: 'F1', components: ['H2', 'N2', 'CH4'], molarFlows: [10, 5, 2], T: 300, P: 1, phase: 'gas' }],
    tears: []
  };
  const r = specificationChecklist(topo);
  assert.equal(r.ready, true);
  assert.ok(r.items.some((i) => i.level === 'warn'
    && i.text.includes('Separator SEP-1: 3 recovery value(s) given')));
});

test('VC-44 (xi): mixer inlet feed pressures differ -> equal-P error with values', () => {
  const topo = validTopo();
  topo.feeds[0].P = 5;
  topo.feeds[1].P = 8;
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes(
    'Mixer MIX-1: inlet feed pressures differ (F1 at 5 bar, F2 at 8 bar) — equal P required.'));
});

test('VC-44 (xii): designation referencing unknown stream -> error', () => {
  const topo = validTopo();
  topo.designations = { product: 'MISSING' };
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes('Designation "product" references unknown stream "MISSING"'));
});

test('VC-44 (xiii): recycle loop without tear -> error; with tear -> ready', () => {
  const topo = {
    units: [
      { id: 'MIX-1', kind: 'mixer', inputs: ['F1', 'REC'], outputs: ['MOUT'], params: {} },
      { id: 'SPL-1', kind: 'splitter', inputs: ['MOUT'], outputs: ['PROD', 'REC'], params: { fractions: [0.7, 0.3] } }
    ],
    streams: [],
    feeds: [{ id: 'F1', components: ['H2'], molarFlows: [10], T: 300, P: 1, phase: 'gas' }],
    tears: []
  };
  const r = specificationChecklist(topo);
  assert.equal(r.ready, false);
  assert.ok(textsOf(r).includes('has no designated tear stream'));
  topo.tears = [{ stream: 'REC', component: 'H2' }];
  const r2 = specificationChecklist(topo);
  assert.equal(r2.ready, true);
  assert.equal(errorsOf(r2).length, 0);
});

test('VC-44 (xiv): input topology is never mutated', () => {
  const topo = validTopo();
  const before = JSON.stringify(topo);
  specificationChecklist(topo);
  assert.equal(JSON.stringify(topo), before);
});

/* --- Panel wiring section (parent, slice 9 wiring step): static
 * assertions appended below this marker. --- */

/* --- Panel wiring section (parent, slice 9 wiring step): static
 * assertions that index.html loads builder-dof.js, exposes it, and
 * renders the specification checklist live from the form topology.
 * Runtime behavior is covered by the slice-9 harness. --- */
const fs = require('node:fs');
const path = require('node:path');

function indexHtml44() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
}
function builderPanelBlock44(html) {
  const start = html.indexOf('/* Free builder panel handler.');
  assert.notEqual(start, -1, 'index.html must contain the builder panel handler');
  const end = html.indexOf('</script>', start);
  assert.notEqual(end, -1, 'builder panel handler must close');
  return html.slice(start, end);
}

test('VC-44 (xv): builder-dof loader triple + expose present', () => {
  const html = indexHtml44();
  assert.ok(html.includes('<script src="flowsheet/builder-dof.js"></script>'),
    'index.html loads flowsheet/builder-dof.js');
  assert.ok(html.includes("window.__niraModules['flowsheet/builder-dof.js'] = module.exports;"),
    'builder-dof registered in the module table');
  assert.ok(html.includes('window.NiraBuilderDof = bdof;'),
    'builder-dof exposed as window.NiraBuilderDof');
});

test('VC-44 (xvi): live specification checklist wiring (static)', () => {
  const html = indexHtml44();
  assert.ok(html.includes('<div id="builderChecklist"'),
    'checklist container present in the builder panel');
  const block = builderPanelBlock44(html);
  assert.ok(block.includes('var dofMod = window.NiraBuilderDof;'),
    'panel captures the DoF module');
  assert.ok(block.includes('dofMod.specificationChecklist(buildTopology())'),
    'checklist runs on the live form topology');
  assert.ok(block.includes('Specification checklist'),
    'checklist heading rendered');
  assert.ok(block.includes('renderChecklist();'),
    'checklist re-renders with the form lists');
});
