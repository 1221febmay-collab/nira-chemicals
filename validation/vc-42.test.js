/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER GRAPH BRIDGE
 * (slice 7, backend) — validation/vc-42.test.js, node:test +
 * assert/strict.
 *
 * BACKEND tests only: graphToTopology from
 * flowsheet/builder-graph.js. Panel static assertions are appended by
 * the parent during index.html wiring — append them AFTER the backend
 * section marker at the end of this file.
 *
 * Fixture node/edge fields use the real display-graph shapes read
 * from index.html: nodes {id, tag, name, type, x, y}; edges
 * {id, from, to, kind, label, spec}. Current index.html sets spec to
 * null (or, after stream-inspector entry, an engineer-data object),
 * never a stream-name string; named fixture edges therefore carry
 * the explicit string-spec naming contract, while the null/object
 * cases prove that current display edges remain unnamed rather than
 * receiving an invented name.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { graphToTopology } = require('../flowsheet/builder-graph.js');
const { validateTopology } = require('../flowsheet/builder-topology.js');

const node = (id, tag, name, type, x, y) => ({ id, tag, name, type, x, y });
const edge = (id, from, to, kind, label, spec) => ({ id, from, to, kind, label, spec });

function fixtureGraph() {
  return {
    nodes: [
      node('SRC', 'FEED', 'Raw material feed', 'source', 125, 298),
      node('N1', 'MIX-101', 'Mixer', 'mixer', 340, 298),
      node('N2', 'V-201', 'Phase separator', 'separator', 555, 298),
      node('N3', 'V-202', 'Second phase separator', 'separator', 770, 298),
      node('N4', 'R-201', 'Chemical reactor', 'reactor', 985, 298),
      node('N5', 'K-201', 'Gas compressor', 'compressor', 1200, 298),
      node('OUT', 'PRODUCT', 'Product', 'product', 1415, 298)
    ],
    edges: [
      // Converted mapped cycle. Feeds/tears/recovery are absent, so
      // validation must honestly flag recovery + tear only.
      edge('S-001', 'N1', 'N2', 'process', 'Mixed stream', 'MIXOUT'),
      edge('S-002', 'N2', 'N1', 'recycle', 'Separator recycle', 'RECYCLE-A'),
      edge('S-003', 'N2', 'N3', 'process', 'Separator liquid', 'LIQUID-A'),
      edge('S-004', 'N3', 'N1', 'recycle', 'Second recycle', 'RECYCLE-B'),
      edge('S-005', 'N3', 'N1', 'process', 'Second liquid', 'LIQUID-B'),
      // Current display-graph shape: spec null => unnamed.
      edge('S-006', 'N3', 'N1', 'process', 'Engineer-added stream', null),
      // Duplicate explicit names: neither edge is converted/merged.
      edge('S-007', 'N2', 'N1', 'process', 'Duplicate one', 'DUP'),
      edge('S-008', 'N3', 'N1', 'process', 'Duplicate two', ' DUP '),
      // Edges touching refused boundary/equipment nodes.
      edge('S-009', 'SRC', 'N1', 'feed', 'Feed', 'FEED-A'),
      edge('S-010', 'N4', 'N5', 'process', 'Reactor outlet', 'REACTOR-OUT'),
      edge('S-011', 'N5', 'N1', 'recycle', 'Compressor outlet', 'COMP-OUT'),
      edge('S-012', 'N3', 'OUT', 'product', 'Product', 'PRODUCT-A')
    ],
    width: 1600,
    height: 800,
    routeId: 'fixture',
    modified: true
  };
}

test('VC-42 (i): mixer/separator nodes map with edge-derived inputs and outputs', () => {
  const r = graphToTopology(fixtureGraph());
  assert.deepEqual(r.topology.units, [
    {
      id: 'N1', kind: 'mixer',
      inputs: ['RECYCLE-A', 'RECYCLE-B', 'LIQUID-B'],
      outputs: ['MIXOUT'], params: {}
    },
    {
      id: 'N2', kind: 'separator',
      inputs: ['MIXOUT'],
      outputs: ['RECYCLE-A', 'LIQUID-A'], params: {}
    },
    {
      id: 'N3', kind: 'separator',
      inputs: ['LIQUID-A'],
      outputs: ['RECYCLE-B', 'LIQUID-B'], params: {}
    }
  ]);
  assert.deepEqual(r.topology.streams, []);
  assert.deepEqual(r.topology.feeds, []);
  assert.deepEqual(r.topology.tears, []);
  assert.equal(Object.prototype.hasOwnProperty.call(r.topology, 'designations'), false);
  for (const unit of r.topology.units.filter((u) => u.kind === 'separator')) {
    assert.equal(Object.prototype.hasOwnProperty.call(unit.params, 'recovery'), false,
      'separator recovery must not be invented');
  }
});

test('VC-42 (ii): every unmapped node is an explicit refusal; no node is dropped', () => {
  const graph = fixtureGraph();
  const r = graphToTopology(graph);
  assert.equal(r.topology.units.length + r.refusals.length, graph.nodes.length);
  assert.deepEqual(r.refusals.map((x) => [x.nodeId, x.type]), [
    ['SRC', 'source'],
    ['N4', 'reactor'],
    ['N5', 'compressor'],
    ['OUT', 'product']
  ]);
  assert.match(r.refusals.find((x) => x.nodeId === 'N4').reason,
    /canvas graph carries no reaction stoichiometry/);
  assert.match(r.refusals.find((x) => x.nodeId === 'N5').reason,
    /canvas graph carries no outlet pressure or efficiency/);
  for (const refusal of r.refusals) {
    assert.equal(typeof refusal.reason, 'string');
    assert.ok(refusal.reason.length > 20, 'refusal reason must be plain and specific');
  }
});

test('VC-42 (iii): null-spec, duplicate-spec, and refused-endpoint edges are explicit', () => {
  const r = graphToTopology(fixtureGraph());
  assert.deepEqual(r.unnamed.map((x) => [x.edgeId, x.from, x.to]), [['S-006', 'N3', 'N1']]);
  assert.match(r.unnamed[0].reason, /no user-supplied name/);
  assert.match(r.unnamed[0].reason, /no name was invented/);

  assert.equal(r.duplicates.length, 1);
  assert.equal(r.duplicates[0].streamId, 'DUP');
  assert.deepEqual(r.duplicates[0].edgeIds, ['S-007', 'S-008']);
  assert.match(r.duplicates[0].reason, /none was merged or converted/);
  assert.equal(r.topology.units.some((u) => u.inputs.includes('DUP') || u.outputs.includes('DUP')), false);

  assert.deepEqual(r.blockedEdges.map((x) => x.edgeId), ['S-009', 'S-010', 'S-011', 'S-012']);
  assert.match(r.blockedEdges.find((x) => x.edgeId === 'S-010').reason, /reactor.*refused/);
  assert.match(r.blockedEdges.find((x) => x.edgeId === 'S-011').reason, /compressor.*refused/);

  // Every fixture edge is converted (5), unnamed (1), duplicate (2),
  // or blocked (4): 12 total, nothing silently dropped.
  const converted = r.topology.units.reduce((n, u) => n + u.outputs.length, 0);
  assert.equal(converted, 5);
  assert.equal(converted + r.unnamed.length + 2 + r.blockedEdges.length, fixtureGraph().edges.length);
});

test('VC-42 (iv): validateTopology flags only absent recovery/tear data', () => {
  const r = graphToTopology(fixtureGraph());
  const v = validateTopology(r.topology);
  assert.equal(v.valid, false, 'absent recovery/tear data must remain invalid');
  assert.equal(v.errors.length, 3, 'expected two recovery errors and one tear error: ' + v.errors.join(' | '));
  assert.equal(v.errors.filter((e) => /separator.*recovery/.test(e)).length, 2);
  assert.equal(v.errors.filter((e) => /cycle.*no designated tear/.test(e)).length, 1);
  assert.equal(v.errors.some((e) => /duplicate|unknown kind|not a feed/.test(e)), false,
    'bridge must not introduce duplicate/unknown/dangling-input errors');
});

test('VC-42 (v): input graph is never mutated, including a deeply frozen graph', () => {
  const graph = fixtureGraph();
  const before = JSON.parse(JSON.stringify(graph));
  graphToTopology(graph);
  assert.deepEqual(graph, before);

  const frozen = fixtureGraph();
  const freezeDeep = (value) => {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freezeDeep);
      Object.freeze(value);
    }
    return value;
  };
  assert.doesNotThrow(() => graphToTopology(freezeDeep(frozen)));
});

test('VC-42 (vi): current object spec is engineer data, not a stream name', () => {
  const graph = {
    nodes: [
      node('N1', 'MIX-101', 'Mixer', 'mixer', 340, 298),
      node('N2', 'V-201', 'Phase separator', 'separator', 555, 298)
    ],
    edges: [
      edge('S-001', 'N1', 'N2', 'process', 'Engineer-added stream', {
        flow: 100, temperature: 25, pressure: 1,
        composition: 'H2 100 mol%', source: 'entered basis'
      }),
      edge('S-002', 'N2', 'N1', 'recycle', 'Blank name', '   ')
    ],
    width: 1200, height: 650, routeId: 'custom', modified: true
  };
  const r = graphToTopology(graph);
  assert.deepEqual(r.unnamed.map((x) => x.edgeId), ['S-001', 'S-002']);
  assert.deepEqual(r.topology.units.map((u) => [u.inputs, u.outputs]), [[[], []], [[], []]]);
});

test('VC-42 (vii): unknown/custom/boundary types refuse; duplicate node ids do not merge', () => {
  const graph = {
    nodes: [
      node('N1', 'MIX-101', 'Mixer', 'mixer', 340, 298),
      node('N1', 'V-201', 'Duplicate-id separator', 'separator', 555, 298),
      node('N2', 'EQ-201', 'Other equipment', 'custom', 770, 298),
      node('N3', 'X-201', 'Mystery equipment', 'mystery', 985, 298),
      node('W1', 'WASTE-1', 'Waste / effluent', 'waste', 1200, 515)
    ],
    edges: [
      edge('S-001', 'N1', 'N2', 'process', 'To custom', 'TO-CUSTOM'),
      edge('S-002', 'GHOST', 'N1', 'process', 'Missing endpoint', 'GHOST-IN')
    ],
    width: 1400, height: 800, routeId: 'custom', modified: true
  };
  const r = graphToTopology(graph);
  assert.deepEqual(r.topology.units.map((u) => [u.id, u.kind]), [['N1', 'mixer']]);
  assert.deepEqual(r.refusals.map((x) => [x.nodeId, x.type]), [
    ['N1', 'separator'], ['N2', 'custom'], ['N3', 'mystery'], ['W1', 'waste']
  ]);
  assert.match(r.refusals[0].reason, /Duplicate display node id/);
  assert.match(r.refusals[2].reason, /Unknown display equipment type "mystery"/);
  assert.deepEqual(r.blockedEdges.map((x) => x.edgeId), ['S-001', 'S-002']);
  assert.match(r.blockedEdges[1].reason, /GHOST.*not a display node/);
});

test('VC-42 (viii): empty graph returns an empty, explicit bridge result', () => {
  assert.deepEqual(graphToTopology({ nodes: [], edges: [], width: 1200, height: 650 }), {
    topology: { units: [], streams: [], feeds: [], tears: [] },
    refusals: [],
    unnamed: [],
    duplicates: [],
    blockedEdges: []
  });
});

test('VC-42 (ix): malformed graph structure throws TypeError', () => {
  const malformed = [
    null,
    [],
    {},
    { nodes: {} , edges: [] },
    { nodes: [] },
    { nodes: [null], edges: [] },
    { nodes: [{ tag: 'MIX-101', name: 'Mixer', type: 'mixer', x: 1, y: 2 }], edges: [] },
    { nodes: [], edges: [null] },
    { nodes: [], edges: [{ from: 'N1', to: 'N2', kind: 'process', label: 'x', spec: null }] },
    { nodes: [], edges: [{ id: 'S-001', to: 'N2', kind: 'process', label: 'x', spec: null }] },
    { nodes: [], edges: [{ id: 'S-001', from: 'N1', kind: 'process', label: 'x', spec: null }] }
  ];
  for (const graph of malformed) {
    assert.throws(() => graphToTopology(graph), TypeError);
  }
  assert.throws(() => graphToTopology(null), /graph must be a plain object/);
  assert.throws(() => graphToTopology({ nodes: [] }), /graph\.edges must be an array/);
});

// APPEND MARKER (parent): panel static assertions for builder-graph wiring go below this line.

/* --- Panel wiring section (parent, slice 7 wiring step): static
 * assertions that index.html loads builder-graph.js, exposes it and a
 * read accessor for the live display graph, and wires Import from
 * canvas with refusal/unnamed reporting + user stream naming.
 * Runtime import behavior is covered by the slice-7 harness. --- */
const fs = require('node:fs');
const path = require('node:path');

function indexHtml42() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
}
function builderPanelBlock42(html) {
  const start = html.indexOf('/* Free builder panel handler.');
  assert.notEqual(start, -1, 'index.html must contain the builder panel handler');
  const end = html.indexOf('</script>', start);
  assert.notEqual(end, -1, 'builder panel handler must close');
  return html.slice(start, end);
}

test('VC-42 (x): builder-graph loader triple + expose + graph accessor present', () => {
  const html = indexHtml42();
  assert.ok(html.includes('<script src="flowsheet/builder-graph.js"></script>'),
    'index.html loads flowsheet/builder-graph.js');
  assert.ok(html.includes("window.__niraModules['flowsheet/builder-graph.js'] = module.exports;"),
    'builder-graph registered in the module table');
  assert.ok(html.includes('window.NiraBuilderGraph = bg;'),
    'builder-graph exposed as window.NiraBuilderGraph');
  assert.ok(html.includes('window.__niraGraph=function(){return S.graph;};'),
    'main script exposes a read accessor for the live display graph');
});

test('VC-42 (xi): Import from canvas wiring with refusal/unnamed reporting (static)', () => {
  const html = indexHtml42();
  assert.ok(html.includes('<button id="builderImportBtn"'), 'Import from canvas button present');
  assert.ok(html.includes('<div id="builderImportReport"'), 'import report section present');
  const block = builderPanelBlock42(html);
  assert.ok(block.includes('var graphMod = window.NiraBuilderGraph;'),
    'panel captures the graph bridge module');
  assert.ok(block.includes('graphMod.graphToTopology(graph)'),
    'panel bridges the canvas graph through builder-graph');
  assert.ok(block.includes('form.units = result.topology.units;'),
    'imported units populate the builder form');
  assert.ok(block.includes('Not imported: '), 'refusals are reported, never silently dropped');
  assert.ok(block.includes('builderStreamName'), 'unnamed streams get user name inputs');
  assert.ok(block.includes('names are never invented for you'),
    'naming contract stated in the panel');
  assert.ok(block.includes("on('builderImportBtn', importFromCanvas);"),
    'Import button wired to importFromCanvas');
});
