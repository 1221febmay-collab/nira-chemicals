/* VC-45 — Guided troubleshooting scenarios backend (flowsheet/scenarios.js)
 * Backend tests only. Panel wiring statics are appended by the parent.
 *
 * Honesty guards: base configs must deep-equal the locked definition
 * configs, variants may differ only in the exercised parameter, every
 * base/variant config is EXECUTED through the real route solver here
 * (converged + finite predict field + label matches solver modelType),
 * and explanation templates may contain no result numbers — only
 * {base.<field>} / {variant.<field>} placeholders.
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

// Route ids verified on disk in flowsheet/explain.js + presets.js TITLES.
const KNOWN_ROUTES = ['methanol-m-gas', 'ammonia-a-gas', 'nitrogen-n-gas'];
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

test('VC-45 (i): 10 scenarios, unique ids, all required fields + label', () => {
  assert.ok(Array.isArray(SCENARIOS), 'SCENARIOS is an array');
  // Count legitimately grew 6 -> 10 (vc-56 scenario extension);
  // every other assertion in this file is unchanged.
  assert.equal(SCENARIOS.length, 10,
    'scenario count 10 (got ' + SCENARIOS.length + ')');
  const ids = new Set();
  for (const s of SCENARIOS) {
    for (const key of ['id', 'title', 'route', 'problem', 'predict',
      'changedParameter', 'baseConfig', 'variantConfig', 'explanation', 'label']) {
      assert.ok(s[key] !== undefined && s[key] !== null && s[key] !== '',
        s.id + ' has ' + key);
    }
    assert.ok(!ids.has(s.id), 'unique id ' + s.id);
    ids.add(s.id);
    assert.equal(typeof s.predict.question, 'string', s.id + ' predict.question');
    assert.equal(typeof s.predict.unit, 'string', s.id + ' predict.unit');
    assert.equal(typeof s.predict.field, 'string', s.id + ' predict.field');
    assert.ok(s.problem.length > 40, s.id + ' problem is a real statement');
  }
});

test('VC-45 (ii): routes are existing guided route ids', () => {
  for (const s of SCENARIOS) {
    assert.ok(KNOWN_ROUTES.includes(s.route),
      s.id + ' route ' + s.route + ' is a known guided route');
  }
});

test('VC-45 (iii): baseConfig deep-equals the locked definition config', () => {
  for (const s of SCENARIOS) {
    assert.deepEqual(s.baseConfig, JSON.parse(JSON.stringify(LOCKED_CONFIG[s.route])),
      s.id + ' baseConfig matches locked definition (no drift, no invention)');
  }
});

test('VC-45 (iv): variant differs from base ONLY in changedParameter', () => {
  for (const s of SCENARIOS) {
    const baseKeys = Object.keys(s.baseConfig).sort();
    const variantKeys = Object.keys(s.variantConfig).sort();
    assert.deepEqual(variantKeys, baseKeys, s.id + ' same config keys');
    const diffs = baseKeys.filter(k =>
      JSON.stringify(s.baseConfig[k]) !== JSON.stringify(s.variantConfig[k]));
    assert.deepEqual(diffs, [s.changedParameter],
      s.id + ' only ' + s.changedParameter + ' changes');
  }
});

test('VC-45 (v): every base/variant config runs the REAL solver, converged, finite predict field, label matches', () => {
  for (const s of SCENARIOS) {
    const solve = SOLVER[s.route];
    for (const [name, cfg] of [['base', s.baseConfig], ['variant', s.variantConfig]]) {
      const r = solve(JSON.parse(JSON.stringify(cfg)));
      assert.equal(r.converged, true, s.id + ' ' + name + ' converged');
      assert.equal(typeof r[s.predict.field], 'number',
        s.id + ' ' + name + ' result has numeric ' + s.predict.field);
      assert.ok(Number.isFinite(r[s.predict.field]),
        s.id + ' ' + name + ' ' + s.predict.field + ' is finite');
      assert.equal(s.label, r.modelType,
        s.id + ' label matches solver modelType');
    }
  }
});

test('VC-45 (vi): explanation templates carry placeholders only, no hard-coded result numbers', () => {
  for (const s of SCENARIOS) {
    assert.ok(s.explanation.includes('{base.'), s.id + ' has {base.*} placeholder');
    assert.ok(s.explanation.includes('{variant.'), s.id + ' has {variant.*} placeholder');
    const stripped = s.explanation.replace(/\{(base|variant)\.[A-Za-z0-9_]+\}/g, '');
    assert.ok(!/\d/.test(stripped),
      s.id + ' explanation has no digits outside placeholders: ' + stripped);
  }
});

test('VC-45 (vii): comparePrediction math + verdict bands (hand-computed)', () => {
  const s = SCENARIOS[0];
  const field = s.predict.field;
  // actual 200, predicted 210 -> absError 10, pctError 5 -> close (boundary)
  let c = comparePrediction(s, 210, { [field]: 200 });
  assert.equal(c.actual, 200);
  assert.equal(c.predicted, 210);
  assert.equal(c.absError, 10);
  assert.equal(c.pctError, 5);
  assert.ok(c.verdict.includes('within 5%'), 'boundary 5% is close: ' + c.verdict);
  // actual 200, predicted 240 -> pctError 20 -> right range (boundary)
  c = comparePrediction(s, 240, { [field]: 200 });
  assert.equal(c.pctError, 20);
  assert.ok(c.verdict.includes('within 20%'), 'boundary 20% is right range: ' + c.verdict);
  // actual 200, predicted 300 -> pctError 50 -> far
  c = comparePrediction(s, 300, { [field]: 200 });
  assert.equal(c.pctError, 50);
  assert.ok(c.verdict.includes('far'), '50% is far: ' + c.verdict);
  // exact prediction
  c = comparePrediction(s, 200, { [field]: 200 });
  assert.equal(c.absError, 0);
  assert.equal(c.pctError, 0);
});

test('VC-45 (viii): comparePrediction honesty — missing field / bad prediction never guesses', () => {
  const s = SCENARIOS[0];
  let c = comparePrediction(s, 100, {});
  assert.ok(c.error, 'missing field returns error object');
  assert.equal(c.actual, null);
  assert.equal(c.absError, null);
  assert.equal(c.pctError, null);
  assert.equal(c.verdict, 'cannot compare');
  c = comparePrediction(s, 100, null);
  assert.ok(c.error, 'null result returns error object');
  assert.equal(c.actual, null);
  c = comparePrediction(s, NaN, { [s.predict.field]: 200 });
  assert.ok(c.error, 'NaN prediction returns error object');
  assert.equal(c.predicted, null);
  c = comparePrediction(s, 'hot', { [s.predict.field]: 200 });
  assert.ok(c.error, 'non-numeric prediction returns error object');
  // actual zero: pctError is null (not Infinity, not invented), verdict far
  c = comparePrediction(s, 10, { [s.predict.field]: 0 });
  assert.equal(c.absError, 10);
  assert.equal(c.pctError, null);
  assert.ok(c.verdict.includes('far'));
  // actual zero + prediction zero: exact
  c = comparePrediction(s, 0, { [s.predict.field]: 0 });
  assert.equal(c.pctError, 0);
});

test('VC-45 (ix): fillExplanation fills only from solver outputs, missing field is honest', () => {
  const s = SCENARIOS[0];
  const filled = fillExplanation(s,
    { dischargeTemperatureC: 351.1137, workShaftKw: 21.0771, prodMass: 108.6229 },
    { dischargeTemperatureC: 178.475, workShaftKw: 18.245, prodMass: 108.6229 });
  assert.ok(filled.includes('351.114'), 'base value filled + rounded: ' + filled);
  assert.ok(filled.includes('178.475'), 'variant value filled: ' + filled);
  assert.ok(!/\{(base|variant)\./.test(filled), 'no placeholder left unfilled');
  const missing = fillExplanation(s, {}, {});
  assert.ok(missing.includes('[not reported]'),
    'missing solver field is [not reported], never invented');
  assert.throws(() => fillExplanation(null, {}, {}), TypeError);
});

/* --- APPEND MARKER: parent panel-wiring static assertions go below --- */

/* --- Panel wiring section (parent, scenarios wiring step): static
 * assertions that index.html loads scenarios.js, exposes it, and
 * wires the troubleshooting panel to the existing guided solvers.
 * Runtime behavior is covered by the scenarios harness. --- */
const fs = require('node:fs');
const path = require('node:path');

function indexHtml45() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
}

test('VC-45 (x): scenarios loader triple + expose present', () => {
  const html = indexHtml45();
  assert.ok(html.includes('<script src="flowsheet/scenarios.js"></script>'),
    'index.html loads flowsheet/scenarios.js');
  assert.ok(html.includes("window.__niraModules['flowsheet/scenarios.js'] = module.exports;"),
    'scenarios registered in the module table');
  assert.ok(html.includes('window.NiraScenarios = scen;'),
    'scenarios exposed as window.NiraScenarios');
});

test('VC-45 (xi): troubleshooting panel wiring (static)', () => {
  const html = indexHtml45();
  assert.ok(html.includes('<div id="scenarioPanel"'), 'scenario panel present');
  assert.ok(html.includes('<select id="scenarioSelect">'), 'scenario select present');
  assert.ok(html.includes('<input id="scenarioPrediction"'), 'prediction input present');
  assert.ok(html.includes('<button id="scenarioRunBtn"'), 'run button present');
  assert.ok(html.includes('mod.comparePrediction(sc, prediction, variant)'),
    'panel compares prediction via scenarios module');
  assert.ok(html.includes('mod.fillExplanation(sc, base, variant)'),
    'panel renders explanation from solver outputs only');
  assert.ok(html.includes('solve(Object.assign({}, sc.variantConfig))'),
    'panel runs variant config through the existing guided solver');
});
