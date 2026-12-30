/* NIRA Chemicals V10 — Free builder slice 1: topology data model + validator.
 * validation/vc-36.test.js — node:test + assert/strict.
 *
 * Covers: a valid mixer→splitter topology; EACH violation class with its
 * expected error string (duplicate unit id, duplicate stream id, dangling
 * input, mixer/splitter/separator/flash arity, missing separator recovery,
 * cycle with no tear, tear with no component, reactor refusal, unknown
 * kind, tear producer uniqueness, feed value checks); the separator
 * recovery-length deferral; topoSort chain order + recycle-edge flagging;
 * TWO duplicate names listing BOTH; validateTopology never throwing on
 * malformed input; topoSort throwing on structural failures.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { validateTopology, topoSort } = require(path.join(__dirname, '..', 'flowsheet', 'builder-topology.js'));


const feed = (id, comps, flows) => ({
  id, components: comps, molarFlows: flows, T: 300, P: 50, phase: 'gas'
});

// Valid mixer→splitter base topology.
const base = () => ({
  units: [
    { id: 'MIX', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MIXED'], params: {} },
    { id: 'SPLIT', kind: 'splitter', inputs: ['MIXED'], outputs: ['P1', 'P2'], params: { fractions: [0.7, 0.3] } }
  ],
  streams: [],
  feeds: [feed('F1', ['H2', 'CO'], [10, 5]), feed('F2', ['H2', 'CO'], [2, 1])],
  tears: []
});

// Cyclic mixer→splitter topology with a recycle tear (valid).
const cyclic = () => {
  const t = base();
  t.units[0].inputs = ['F1', 'REC'];
  t.units[1].outputs = ['P1', 'REC'];
  t.tears = [{ stream: 'REC', component: 'H2', driverUnitId: 'SPLIT' }];
  return t;
};

const hasError = (errors, needle) => errors.some((e) => e.includes(needle));

test('VC-36: valid mixer→splitter topology passes with zero errors', () => {
  const { valid, errors } = validateTopology(base());
  assert.equal(valid, true);
  assert.deepEqual(errors, []);
});

test('VC-36: valid cyclic topology with a recycle tear passes', () => {
  const { valid, errors } = validateTopology(cyclic());
  assert.equal(valid, true);
  assert.deepEqual(errors, []);
});

test('VC-36: duplicate unit id', () => {
  const t = base();
  t.units.push({ id: 'MIX', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MIXED2'], params: {} });
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'duplicate unit id "MIX"'), JSON.stringify(errors));
});

test('VC-36: duplicate stream id across feed and unit output', () => {
  const t = base();
  t.feeds.push(feed('MIXED', ['H2'], [1]));
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'duplicate stream id "MIXED"'), JSON.stringify(errors));
});

test('VC-36: duplicate stream id across two unit outputs', () => {
  const t = base();
  t.units[1].outputs = ['P1', 'MIXED'];
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'duplicate stream id "MIXED"'), JSON.stringify(errors));
});

test('VC-36: dangling input', () => {
  const t = base();
  t.units[1].inputs = ['NOPE'];
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'not a feed, a produced stream, or a declared tear stream'), JSON.stringify(errors));
});

test('VC-36: mixer with 1 inlet', () => {
  const t = base();
  t.units[0].inputs = ['F1'];
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, '(mixer) requires >= 2 inputs'), JSON.stringify(errors));
});

test('VC-36: splitter with 1 outlet', () => {
  const t = base();
  t.units[1].outputs = ['P1'];
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, '(splitter) requires >= 2 outputs'), JSON.stringify(errors));
});

test('VC-36: separator with wrong output count', () => {
  const sep = (outs) => ({
    units: [{ id: 'SEP', kind: 'separator', inputs: ['F1'], outputs: outs, params: { recovery: [0.5] } }],
    streams: [],
    feeds: [feed('F1', ['H2', 'CO'], [10, 5])],
    tears: []
  });
  for (const outs of [['S1'], ['S1', 'S2', 'S3']]) {
    const { valid, errors } = validateTopology(sep(outs));
    assert.equal(valid, false);
    assert.ok(hasError(errors, '(separator) requires exactly 2 outputs'), JSON.stringify(errors));
  }
});

test('VC-36: flash with wrong output count', () => {
  const t = {
    units: [{ id: 'FL', kind: 'flash', inputs: ['F1'], outputs: ['V'], params: {} }],
    streams: [],
    feeds: [feed('F1', ['H2', 'CO'], [10, 5])],
    tears: []
  };
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, '(flash) requires exactly 2 outputs'), JSON.stringify(errors));
});

test('VC-36: missing separator recovery', () => {
  const t = {
    units: [{ id: 'SEP', kind: 'separator', inputs: ['F1'], outputs: ['S1', 'S2'], params: {} }],
    streams: [],
    feeds: [feed('F1', ['H2', 'CO'], [10, 5])],
    tears: []
  };
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'requires param "recovery"'), JSON.stringify(errors));
});

test('VC-36: non-numeric separator recovery', () => {
  const t = {
    units: [{ id: 'SEP', kind: 'separator', inputs: ['F1'], outputs: ['S1', 'S2'], params: { recovery: [0.5, 'x'] } }],
    streams: [],
    feeds: [feed('F1', ['H2', 'CO'], [10, 5])],
    tears: []
  };
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'must be a numeric array'), JSON.stringify(errors));
});

test('VC-36: separator recovery length is deferred to solve time', () => {
  // Recovery has 1 entry while the inlet will carry 2 components — the
  // validator must NOT flag length here (solve time owns that check).
  const t = {
    units: [{ id: 'SEP', kind: 'separator', inputs: ['F1'], outputs: ['S1', 'S2'], params: { recovery: [0.5] } }],
    streams: [],
    feeds: [feed('F1', ['H2', 'CO'], [10, 5])],
    tears: []
  };
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, true);
  assert.deepEqual(errors, []);
});

test('VC-36: cycle with no tear', () => {
  const t = base();
  t.units[0].inputs = ['F1', 'REC'];
  t.units[1].outputs = ['P1', 'REC'];
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'has no designated tear stream'), JSON.stringify(errors));
});

test('VC-36: tear with no component (missing and empty)', () => {
  for (const tear of [{ stream: 'REC' }, { stream: 'REC', component: '' }]) {
    const t = cyclic();
    t.tears = [tear];
    const { valid, errors } = validateTopology(t);
    assert.equal(valid, false);
    assert.ok(hasError(errors, 'has no convergence component'), JSON.stringify(errors));
  }
});

test('VC-36: reactor without params -> missing-spec errors (vc-60: kind now modeled)', () => {
  // vc-60: reactor became a prescribed-conversion op; the old refusal
  // sentence is gone and a param-less reactor now reports exactly
  // which specification is missing.
  const t = base();
  t.units.push({ id: 'RX', kind: 'reactor', inputs: ['MIXED'], outputs: ['RXOUT'], params: {} });
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, '"stoichiometry"'), JSON.stringify(errors));
  assert.ok(hasError(errors, '"limitingComponent"'), JSON.stringify(errors));
  assert.ok(hasError(errors, '"conversion"'), JSON.stringify(errors));
});

test('VC-36: unknown kind', () => {
  const t = base();
  t.units.push({ id: 'D', kind: 'distiller', inputs: ['MIXED'], outputs: ['DOUT'], params: {} });
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'has unknown kind "distiller"'), JSON.stringify(errors));
});

test('VC-36: tear producer uniqueness (none, multiple, driver mismatch)', () => {
  const ghost = cyclic();
  ghost.tears = [{ stream: 'GHOST', component: 'H2' }];
  assert.ok(hasError(validateTopology(ghost).errors, 'is produced by no unit'));

  const multi = base();
  multi.units[1].outputs = ['P1', 'REC'];
  multi.units.push({ id: 'SPLIT2', kind: 'splitter', inputs: ['MIXED'], outputs: ['REC', 'P3'], params: { fractions: [0.5, 0.5] } });
  multi.tears = [{ stream: 'REC', component: 'H2' }];
  assert.ok(hasError(validateTopology(multi).errors, 'is produced by 2 units'));

  const mismatch = cyclic();
  mismatch.tears = [{ stream: 'REC', component: 'H2', driverUnitId: 'MIX' }];
  assert.ok(hasError(validateTopology(mismatch).errors, 'does not match its producer'));
});

test('VC-36: feed value checks (T, P, flows, length)', () => {
  const badT = base();
  badT.feeds[0].T = 0;
  assert.ok(hasError(validateTopology(badT).errors, 'T must be > 0'));

  const badP = base();
  badP.feeds[0].P = -1;
  assert.ok(hasError(validateTopology(badP).errors, 'P must be > 0'));

  const negFlow = base();
  negFlow.feeds[0].molarFlows = [10, -5];
  assert.ok(hasError(validateTopology(negFlow).errors, 'must be finite and >= 0'));

  const nanFlow = base();
  nanFlow.feeds[0].molarFlows = [10, NaN];
  assert.ok(hasError(validateTopology(nanFlow).errors, 'must be finite and >= 0'));

  const badLen = base();
  badLen.feeds[0].molarFlows = [10];
  assert.ok(hasError(validateTopology(badLen).errors, 'must have equal length'));

  const badArr = base();
  badArr.feeds[0].molarFlows = 'not-an-array';
  assert.ok(hasError(validateTopology(badArr).errors, 'must be arrays'));
});

test('VC-36: TWO duplicate names list BOTH duplicates', () => {
  const t = base();
  t.units.push({ id: 'MIX', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MIXED2'], params: {} });
  t.units.push({ id: 'SPLIT', kind: 'splitter', inputs: ['MIXED'], outputs: ['P3', 'P4'], params: { fractions: [0.5, 0.5] } });
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'duplicate unit id "MIX"'), JSON.stringify(errors));
  assert.ok(hasError(errors, 'duplicate unit id "SPLIT"'), JSON.stringify(errors));
});

test('VC-36: TWO duplicate stream ids list BOTH duplicates', () => {
  const t = base();
  t.feeds.push(feed('MIXED', ['H2'], [1]));
  t.feeds.push(feed('P1', ['H2'], [1]));
  const { valid, errors } = validateTopology(t);
  assert.equal(valid, false);
  assert.ok(hasError(errors, 'duplicate stream id "MIXED"'), JSON.stringify(errors));
  assert.ok(hasError(errors, 'duplicate stream id "P1"'), JSON.stringify(errors));
});

test('VC-36: validateTopology never throws on malformed input', () => {
  for (const bad of [null, undefined, 42, 'x', { units: 'x' }, { units: [null] }, { units: [], feeds: [null], tears: [null] }]) {
    let out;
    assert.doesNotThrow(() => { out = validateTopology(bad); });
    assert.equal(out.valid, false);
    assert.ok(out.errors.length > 0);
  }
  // An empty topology is vacuously valid (no units, no cycles, no
  // violations) — missing sections default to empty; only present-but-
  // malformed sections are errors. The solver, not the validator, owns
  // the >= 1 unit/feed/tear requirement.
  assert.deepEqual(validateTopology({}), { valid: true, errors: [] });
});

test('VC-36: topoSort orders a 3-unit chain correctly', () => {
  const t = {
    units: [
      { id: 'MIX', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['M'], params: {} },
      { id: 'SEP', kind: 'separator', inputs: ['M'], outputs: ['S1', 'S2'], params: { recovery: [0.9] } },
      { id: 'SPLIT', kind: 'splitter', inputs: ['S1'], outputs: ['P1', 'P2'], params: { fractions: [0.8, 0.2] } }
    ],
    streams: [],
    feeds: [feed('F1', ['H2', 'CO'], [10, 5]), feed('F2', ['H2', 'CO'], [2, 1])],
    tears: []
  };
  const { order, cycleEdges } = topoSort(t);
  assert.deepEqual(order, ['MIX', 'SEP', 'SPLIT']);
  assert.deepEqual(cycleEdges, []);
});

test('VC-36: topoSort flags the recycle edge on a cyclic topology', () => {
  const { order, cycleEdges } = topoSort(cyclic());
  assert.deepEqual(order, ['MIX', 'SPLIT']);
  assert.ok(cycleEdges.includes('REC'), JSON.stringify(cycleEdges));
});

test('VC-36: topoSort still returns an order for a cycle with no tear', () => {
  const t = base();
  t.units[0].inputs = ['F1', 'REC'];
  t.units[1].outputs = ['P1', 'REC'];
  const { order, cycleEdges } = topoSort(t);
  assert.deepEqual([...order].sort(), ['MIX', 'SPLIT']);
  assert.ok(cycleEdges.includes('REC'), JSON.stringify(cycleEdges));
});

test('VC-36: topoSort throws on structural failures', () => {
  const dup = base();
  dup.units.push({ id: 'MIX', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['MIXED2'], params: {} });
  assert.throws(() => topoSort(dup), /duplicate unit id/);

  const unk = base();
  unk.units.push({ id: 'D', kind: 'distiller', inputs: ['MIXED'], outputs: ['DOUT'], params: {} });
  assert.throws(() => topoSort(unk), /unknown kind/);

  // vc-60: reactor is a known kind now — topoSort orders it normally
  // (missing params are a validateTopology matter, not ordering).
  const rx = base();
  rx.units.push({ id: 'RX', kind: 'reactor', inputs: ['MIXED'], outputs: ['RXOUT'], params: {} });
  assert.ok(topoSort(rx).order.includes('RX'));

  const dang = base();
  dang.units[1].inputs = ['NOPE'];
  assert.throws(() => topoSort(dang), /not a feed, a produced stream, or a declared tear stream/);

  const dupStream = base();
  dupStream.feeds.push(feed('MIXED', ['H2'], [1]));
  assert.throws(() => topoSort(dupStream), /duplicate stream id/);
});
