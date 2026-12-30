/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER PERSISTENCE (slice 8)
 * validation/vc-43.test.js
 *
 * Backend tests for flowsheet/builder-store.js: versioned-envelope
 * serialize/parse, save/load/clear through an injected localStorage-shaped
 * adapter, and the honesty contracts — corrupt or malformed stored /
 * imported data throws a clear error (never silently discarded, never
 * partially applied), nothing is defaulted on load, and the builder
 * storage key can never collide with routed-plant/project keys.
 *
 * Structural checks only: full validateTopology is the caller's job (the
 * panel validates before applying); these tests do not assert semantic
 * validity of the hand topology beyond its shape.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../flowsheet/builder-store.js');

// Hand topology: mixer -> splitter, two feeds, product designation.
function handTopology() {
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

function memoryStorage(seed) {
  const data = Object.assign({}, seed || {});
  return {
    data: data,
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem: function (key, value) { data[key] = String(value); },
    removeItem: function (key) { delete data[key]; }
  };
}

test('vc-43: serialize -> parse round-trips the hand topology deep-equal', () => {
  const topo = handTopology();
  const back = store.parseTopology(store.serializeTopology(topo));
  assert.deepEqual(back, topo);
  assert.deepEqual(back.designations, { product: 'P1' });
});

test('vc-43: save -> load round-trips deep-equal and save returns the JSON written', () => {
  const storage = memoryStorage();
  const topo = handTopology();
  const json = store.saveTopology(storage, topo);
  assert.equal(typeof json, 'string');
  assert.equal(storage.data[store.STORAGE_KEY], json);
  assert.deepEqual(store.loadTopology(storage), topo);
});

test('vc-43: serialized envelope carries version 1 and the topology', () => {
  const envelope = JSON.parse(store.serializeTopology(handTopology()));
  assert.equal(envelope.version, 1);
  assert.deepEqual(envelope.topology, handTopology());
});

test('vc-43: malformed JSON throws a clear error', () => {
  assert.throws(() => store.parseTopology('{not json'), /malformed JSON/);
  assert.throws(() => store.parseTopology(''), /malformed JSON/);
});

test('vc-43: wrong or missing envelope throws', () => {
  assert.throws(() => store.parseTopology('[]'), /wrong envelope/);
  assert.throws(() => store.parseTopology('{}'), /wrong envelope/);
  assert.throws(() => store.parseTopology(JSON.stringify({ version: 1 })), /wrong envelope/);
  assert.throws(
    () => store.parseTopology(JSON.stringify({ topology: handTopology() })),
    /wrong envelope/);
  // A bare topology (no envelope) is refused, never guessed at.
  assert.throws(() => store.parseTopology(JSON.stringify(handTopology())), /wrong envelope/);
});

test('vc-43: unsupported envelope version throws and is not applied', () => {
  assert.throws(
    () => store.parseTopology(JSON.stringify({ version: 2, topology: handTopology() })),
    /unsupported envelope version/);
  assert.throws(
    () => store.parseTopology(JSON.stringify({ version: '1', topology: handTopology() })),
    /unsupported envelope version/);
});

test('vc-43: topology missing required arrays throws (nothing defaulted)', () => {
  for (const key of ['units', 'streams', 'feeds', 'tears']) {
    const topo = handTopology();
    delete topo[key];
    assert.throws(
      () => store.parseTopology(JSON.stringify({ version: 1, topology: topo })),
      new RegExp('missing required array.*' + key),
      'missing ' + key + ' must throw');
    assert.throws(() => store.serializeTopology(topo), /missing required array/);
  }
  const bad = handTopology();
  bad.units = 'MIX-1';
  assert.throws(
    () => store.parseTopology(JSON.stringify({ version: 1, topology: bad })),
    /missing required array.*units/);
  assert.throws(
    () => store.parseTopology(JSON.stringify({ version: 1, topology: null })),
    /must be a plain object/);
});

test('vc-43: absent key loads as null', () => {
  assert.equal(store.loadTopology(memoryStorage()), null);
});

test('vc-43: corrupt stored value throws, never silently null', () => {
  const malformed = memoryStorage({ [store.STORAGE_KEY]: '{corrupt' });
  assert.throws(() => store.loadTopology(malformed), /malformed JSON/);
  const wrongVersion = memoryStorage({
    [store.STORAGE_KEY]: JSON.stringify({ version: 99, topology: handTopology() })
  });
  assert.throws(() => store.loadTopology(wrongVersion), /unsupported envelope version/);
  const nonString = memoryStorage({ [store.STORAGE_KEY]: 42 });
  assert.throws(() => store.loadTopology(nonString), /corrupt/);
});

test('vc-43: clear removes only the builder key', () => {
  const storage = memoryStorage({ 'nira-chemicals-v8-project-index': '{"projects":[]}' });
  store.saveTopology(storage, handTopology());
  store.clearTopology(storage);
  assert.equal(store.loadTopology(storage), null);
  assert.equal(storage.data['nira-chemicals-v8-project-index'], '{"projects":[]}');
});

test('vc-43: STORAGE_KEY is the builder-only key, distinct from routed keys on disk', () => {
  // Existing index.html localStorage keys (grepped 24 Dec 2026):
  // storeKey = 'nira-chemicals-v8-project-index', plus 'nc-local-profile'.
  assert.equal(store.STORAGE_KEY, 'nira-builder-topology-v1');
  assert.notEqual(store.STORAGE_KEY, 'nira-chemicals-v8-project-index');
  assert.notEqual(store.STORAGE_KEY, 'nc-local-profile');
  const storage = memoryStorage({
    'nira-chemicals-v8-project-index': '{"projects":[],"recent":[]}',
    'nc-local-profile': 'Bhavesh'
  });
  store.saveTopology(storage, handTopology());
  assert.deepEqual(
    Object.keys(storage.data).sort(),
    ['nc-local-profile', 'nira-builder-topology-v1', 'nira-chemicals-v8-project-index']);
  assert.equal(storage.data['nira-chemicals-v8-project-index'], '{"projects":[],"recent":[]}');
  assert.equal(storage.data['nc-local-profile'], 'Bhavesh');
});

test('vc-43: invalid storage adapter throws TypeError for save/load/clear', () => {
  const topo = handTopology();
  for (const bad of [null, undefined, {}, { getItem: function () { return null; } }, 'localStorage']) {
    assert.throws(() => store.saveTopology(bad, topo), TypeError);
    assert.throws(() => store.loadTopology(bad), TypeError);
    assert.throws(() => store.clearTopology(bad), TypeError);
  }
});

test('vc-43: serialize of a non-object topology throws TypeError', () => {
  for (const bad of [null, undefined, [], 'topology', 42]) {
    assert.throws(() => store.serializeTopology(bad), TypeError);
  }
});

test('vc-43: parse of non-string input throws TypeError', () => {
  for (const bad of [null, undefined, {}, 42]) {
    assert.throws(() => store.parseTopology(bad), TypeError);
  }
});

// === PARENT PANEL STATIC ASSERTIONS APPENDED BELOW (slice 8 wiring) ===

/* --- Panel wiring section (parent, slice 8 wiring step): static
 * assertions that index.html loads builder-store.js, exposes it, and
 * wires Save/Load/Export/Import with validation gating (import
 * refused when invalid; saved work-in-progress loads with errors
 * shown). Runtime behavior is covered by the slice-8 harness. --- */
const fs = require('node:fs');
const path = require('node:path');

function indexHtml43() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
}
function builderPanelBlock43(html) {
  const start = html.indexOf('/* Free builder panel handler.');
  assert.notEqual(start, -1, 'index.html must contain the builder panel handler');
  const end = html.indexOf('</script>', start);
  assert.notEqual(end, -1, 'builder panel handler must close');
  return html.slice(start, end);
}

test('VC-43 (xv): builder-store loader triple + expose present', () => {
  const html = indexHtml43();
  assert.ok(html.includes('<script src="flowsheet/builder-store.js"></script>'),
    'index.html loads flowsheet/builder-store.js');
  assert.ok(html.includes("window.__niraModules['flowsheet/builder-store.js'] = module.exports;"),
    'builder-store registered in the module table');
  assert.ok(html.includes('window.NiraBuilderStore = bst;'),
    'builder-store exposed as window.NiraBuilderStore');
});

test('VC-43 (xvi): Save/Load/Export/Import wiring with validation gating (static)', () => {
  const html = indexHtml43();
  assert.ok(html.includes('<button id="builderSaveBtn"'), 'Save plant button present');
  assert.ok(html.includes('<button id="builderLoadBtn"'), 'Load saved button present');
  assert.ok(html.includes('<button id="builderExportBtn"'), 'Export JSON button present');
  assert.ok(html.includes('<input id="builderImportFile" type="file"'), 'Import JSON file input present');
  const block = builderPanelBlock43(html);
  assert.ok(block.includes('var storeMod = window.NiraBuilderStore;'),
    'panel captures the persistence module');
  assert.ok(block.includes('storeMod.saveTopology(window.localStorage, topo)'),
    'Save writes through builder-store to localStorage');
  assert.ok(block.includes('storeMod.loadTopology(window.localStorage)'),
    'Load reads through builder-store from localStorage');
  assert.ok(block.includes('storeMod.parseTopology(text)'),
    'Import parses through builder-store');
  assert.ok(block.includes('Import refused — topology is invalid: '),
    'invalid imported topology is refused with errors shown');
  assert.ok(block.includes('tears: JSON.parse(JSON.stringify(form.tears || []))'),
    'buildTopology carries tears (no silent field drop on save/load)');
  assert.ok(block.includes('topo.designations'),
    'buildTopology carries designations when present');
});
