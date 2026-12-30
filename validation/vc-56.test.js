/* VC-56 — Troubleshooting scenarios extension (4 new scenarios).
 * Every new base/variant config is EXECUTED through the real route
 * solver here; direction assertions encode the physics each exercise
 * teaches. Values were first executed in Node on 24 Dec 2026 before
 * the scenarios were written — nothing is guessed.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { SCENARIOS, comparePrediction, fillExplanation } =
  require('../flowsheet/scenarios.js');
const { METHANOL_CONFIG } = require('../flowsheet/definitions/methanol.js');
const { AMMONIA_CONFIG } = require('../flowsheet/definitions/ammonia.js');
const { NITROGEN_CONFIG } = require('../flowsheet/definitions/nitrogen.js');
const { solveMethanolFlowsheet } = require('../flowsheet/units/methanol.js');
const { solveAmmoniaFlowsheet } = require('../flowsheet/units/ammonia.js');
const { solveNitrogenFlowsheet } = require('../flowsheet/units/nitrogen.js');

const LOCKED_CONFIG = {
  'methanol-m-gas': METHANOL_CONFIG,
  'ammonia-a-gas': AMMONIA_CONFIG,
  'nitrogen-n-gas': NITROGEN_CONFIG
};
const SOLVER = {
  'methanol-m-gas': solveMethanolFlowsheet,
  'ammonia-a-gas': solveAmmoniaFlowsheet,
  'nitrogen-n-gas': solveNitrogenFlowsheet
};
const NEW_IDS = [
  'nitrogen-suction-filter-fouling',
  'ammonia-feed-rate-increase',
  'methanol-purge-decrease',
  'methanol-separator-recovery-drop'
];

function byId(id) {
  const s = SCENARIOS.find(x => x.id === id);
  assert.ok(s, 'scenario exists: ' + id);
  return s;
}
function run(s, cfg) {
  return SOLVER[s.route](JSON.parse(JSON.stringify(cfg)));
}

test('VC-56 (i): scenario count is 10, new ids present, ids unique', () => {
  assert.equal(SCENARIOS.length, 10, 'scenario count 10');
  const ids = SCENARIOS.map(s => s.id);
  assert.equal(new Set(ids).size, 10, 'ids unique');
  for (const id of NEW_IDS) assert.ok(ids.includes(id), 'has ' + id);
});

test('VC-56 (ii): new bases deep-equal locked configs, variants differ only in changedParameter', () => {
  for (const id of NEW_IDS) {
    const s = byId(id);
    assert.deepEqual(s.baseConfig,
      JSON.parse(JSON.stringify(LOCKED_CONFIG[s.route])),
      id + ' baseConfig matches locked definition');
    const baseKeys = Object.keys(s.baseConfig).sort();
    assert.deepEqual(Object.keys(s.variantConfig).sort(), baseKeys,
      id + ' same config keys');
    const diffs = baseKeys.filter(k =>
      JSON.stringify(s.baseConfig[k]) !== JSON.stringify(s.variantConfig[k]));
    assert.deepEqual(diffs, [s.changedParameter],
      id + ' only ' + s.changedParameter + ' changes');
  }
});

test('VC-56 (iii): new scenarios execute converged, finite predict field, label matches solver', () => {
  for (const id of NEW_IDS) {
    const s = byId(id);
    for (const [name, cfg] of [['base', s.baseConfig], ['variant', s.variantConfig]]) {
      const r = run(s, cfg);
      assert.equal(r.converged, true, id + ' ' + name + ' converged');
      assert.ok(Number.isFinite(r[s.predict.field]),
        id + ' ' + name + ' ' + s.predict.field + ' finite');
      assert.equal(s.label, r.modelType, id + ' label matches solver modelType');
    }
  }
});

test('VC-56 (iv): executed direction matches the physics each exercise teaches', () => {
  // Fouled suction filter: more shaft work, hotter discharge.
  let s = byId('nitrogen-suction-filter-fouling');
  let base = run(s, s.baseConfig);
  let variant = run(s, s.variantConfig);
  assert.ok(variant.workShaftKw > base.workShaftKw,
    'fouled filter raises shaft work');
  assert.ok(variant.dischargeTemperatureC > base.dischargeTemperatureC,
    'fouled filter raises discharge temperature');

  // Ammonia feed up by a quarter: product and recycle both rise.
  s = byId('ammonia-feed-rate-increase');
  base = run(s, s.baseConfig);
  variant = run(s, s.variantConfig);
  assert.ok(variant.prodMass > base.prodMass, 'more feed makes more product');
  assert.ok(variant.recycleMass > base.recycleMass, 'more feed loads recycle');

  // Methanol purge halved: product rises modestly, recycle climbs hard.
  s = byId('methanol-purge-decrease');
  base = run(s, s.baseConfig);
  variant = run(s, s.variantConfig);
  assert.ok(variant.prodMass > base.prodMass, 'purge cut raises product');
  assert.ok(variant.recycleMass > base.recycleMass, 'purge cut loads recycle');
  assert.ok(variant.purgeMass < base.purgeMass, 'purge flow falls');

  // Separator recovery drop: recycle loads up, product eases.
  s = byId('methanol-separator-recovery-drop');
  base = run(s, s.baseConfig);
  variant = run(s, s.variantConfig);
  assert.ok(variant.recycleMass > base.recycleMass,
    'separator slip loads recycle');
  assert.ok(variant.prodMass < base.prodMass,
    'separator slip eases product');
});

test('VC-56 (v): explanation digit rule + comparePrediction on a new scenario', () => {
  for (const id of NEW_IDS) {
    const s = byId(id);
    assert.ok(s.explanation.includes('{base.'), id + ' has {base.*}');
    assert.ok(s.explanation.includes('{variant.'), id + ' has {variant.*}');
    const stripped = s.explanation.replace(/\{(base|variant)\.[A-Za-z0-9_]+\}/g, '');
    assert.ok(!/\d/.test(stripped),
      id + ' explanation has no digits outside placeholders');
    const filled = fillExplanation(s, run(s, s.baseConfig), run(s, s.variantConfig));
    assert.ok(!/\{(base|variant)\./.test(filled), id + ' placeholders all filled');
    assert.ok(!filled.includes('[not reported]'),
      id + ' every placeholder field is reported by the solver');
  }
  const s = byId('ammonia-feed-rate-increase');
  const variant = run(s, s.variantConfig);
  const c = comparePrediction(s, variant.prodMass, variant);
  assert.equal(c.absError, 0, 'exact prediction compares clean');
  assert.equal(c.pctError, 0);
});

/* --- APPEND MARKER: parent panel-wiring static assertions go below --- */
