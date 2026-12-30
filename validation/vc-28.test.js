/* NIRA Chemicals V10 — Phase 5, P5-2: guided template describer.
 * validation/vc-28.test.js — node:test + assert/strict.
 *
 * Covers: one realistic-config test per route (methanol, ammonia,
 * nitrogen), minimal-config tolerance (empty object + unknown fields),
 * throw cases (unknown route, non-object config), and determinism /
 * returned-array isolation.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const presets = require('../flowsheet/presets.js');

test('VC-28: methanol template with a realistic config', () => {
  const d = presets.describeTemplate('methanol-m-gas', {
    routeId: 'm-gas',
    freshFeedKgH: 1000,
    recycleEnabled: true,
    purgeFraction: 0.05,
    tReactorOutC: 250,
    pLoopBar: 75
  });
  assert.equal(d.route, 'methanol-m-gas');
  assert.equal(d.title, 'Methanol (m-gas)');
  assert.equal(d.model, 'Flowsheet template (guided)');
  assert.equal(d.assumptions.length, 4);
  assert.ok(d.assumptions.some((a) => a.includes('Steady-state only')), 'assumptions must state steady-state only');
  assert.ok(d.assumptions.some((a) => a.includes('Dynamics not included')), 'assumptions must state dynamics not included');
  assert.deepEqual(d.configLines, [
    'Route ID: m-gas',
    'Fresh feed: 1000 kg/h',
    'Recycle: enabled',
    'Purge fraction: 0.05',
    'Reactor outlet temperature: 250 °C',
    'Loop pressure: 75 bar'
  ]);
});

test('VC-28: ammonia template with a partial config', () => {
  const d = presets.describeTemplate('ammonia-a-gas', {
    routeId: 'a-gas',
    tReactorOutC: 450,
    pLoopBar: 200,
    recycleEnabled: false
  });
  assert.equal(d.title, 'Ammonia (a-gas)');
  assert.deepEqual(d.configLines, [
    'Route ID: a-gas',
    'Recycle: disabled',
    'Reactor outlet temperature: 450 °C',
    'Loop pressure: 200 bar'
  ]);
  assert.ok(!d.configLines.some((l) => l.includes('Fresh feed')), 'absent fields must not produce lines');
});

test('VC-28: nitrogen template with a minimal config', () => {
  const d = presets.describeTemplate('nitrogen-n-gas', {
    routeId: 'n-gas',
    pLoopBar: 150
  });
  assert.equal(d.title, 'Nitrogen (n-gas)');
  assert.deepEqual(d.configLines, ['Route ID: n-gas', 'Loop pressure: 150 bar']);
});

test('VC-28: minimal-config tolerance (empty object, unknown fields)', () => {
  const empty = presets.describeTemplate('methanol-m-gas', {});
  assert.equal(empty.title, 'Methanol (m-gas)');
  assert.equal(empty.model, 'Flowsheet template (guided)');
  assert.deepEqual(empty.configLines, []);
  assert.equal(empty.assumptions.length, 4);
  const extra = presets.describeTemplate('ammonia-a-gas', { customNote: 'demo', valvePct: 65 });
  assert.deepEqual(extra.configLines, ['customNote: demo', 'valvePct: 65']);
  const undef = presets.describeTemplate('nitrogen-n-gas', { routeId: undefined, pLoopBar: 150 });
  assert.deepEqual(undef.configLines, ['Loop pressure: 150 bar']);
});

test('VC-28: unknown route and non-object config throw', () => {
  assert.throws(() => presets.describeTemplate('foo', {}), /unknown route/);
  assert.throws(() => presets.describeTemplate(42, {}), /unknown route/);
  assert.throws(() => presets.describeTemplate(null, {}), /unknown route/);
  assert.throws(() => presets.describeTemplate('methanol-m-gas', null), /plain object/);
  assert.throws(() => presets.describeTemplate('methanol-m-gas', 'm-gas'), /plain object/);
  assert.throws(() => presets.describeTemplate('methanol-m-gas', 42), /plain object/);
  assert.throws(() => presets.describeTemplate('methanol-m-gas', undefined), /plain object/);
  assert.throws(() => presets.describeTemplate('methanol-m-gas', []), /not an array/);
});

test('VC-28: deterministic output and returned-array isolation', () => {
  const cfg = { routeId: 'm-gas', pLoopBar: 75 };
  const first = presets.describeTemplate('methanol-m-gas', cfg);
  const second = presets.describeTemplate('methanol-m-gas', cfg);
  assert.deepEqual(first, second);
  first.assumptions.push('MUTATED');
  first.configLines.push('MUTATED');
  const third = presets.describeTemplate('methanol-m-gas', cfg);
  assert.equal(third.assumptions.length, 4, 'mutating a returned array must not affect later calls');
  assert.equal(third.configLines.length, 2);
});
