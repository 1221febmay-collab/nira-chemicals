'use strict';
/* VC-53: audit fixes — MW single source of truth + builder closure
 * in Explain/Report.
 *
 * FIX 1: thermo/components.json is the canonical MW record.
 * flowsheet/stream.js COMPONENT_MW must match it exactly for every
 * shared component (H2 was 2.016 vs canonical 2.01588; aligned).
 * Guided solvers keep ENGINE MWs (anchor lock: methanol prod
 * 189.990334, ammonia 178.142370 kg/h; benchmarks 60/60). Their
 * deliberate differences from components.json are allowlisted
 * below with reasons — any NEW difference fails this test.
 *
 * FIX 2: builder results report overallClosureKgH + unitClosures[]
 * while explain/report read guided field names, so builder closure
 * was silently dropped. Aliases added; guided behavior unchanged.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const db = JSON.parse(fs.readFileSync(path.join(root, 'thermo', 'components.json'), 'utf8'));
const canonical = {};
for (const [k, v] of Object.entries(db.components)) canonical[k] = v.mw;

const stream = require(path.join(root, 'flowsheet', 'stream.js'));

test('VC-53 (i): stream.js COMPONENT_MW == components.json for all shared components', () => {
  for (const [comp, mw] of Object.entries(canonical)) {
    assert.equal(stream.COMPONENT_MW[comp], mw,
      comp + ' MW must match canonical components.json');
  }
  assert.equal(stream.COMPONENT_MW.H2, 2.01588, 'H2 aligned to canonical');
  assert.equal(stream.COMPONENT_MW.Inert, canonical.N2,
    'Inert is the N2-basis lump');
});

/* Deliberate guided-solver MW differences (anchor lock). Values are
 * the ENGINE constants the locked benchmarks were generated with;
 * changing them would move methanol/ammonia anchors. */
const GUIDED_ALLOWLIST = {
  // flowsheet/units/methanol.js MW_ARRAY [CO, CO2, H2, CH3OH, H2O, Inert]
  methanol: { CO: 28.01000, CO2: 44.00900, CH3OH: 32.04176, H2O: 18.01488 },
  // flowsheet/units/ammonia.js MW (reaction-engine HABER_BOSCH_CONSTANTS)
  ammonia: { NH3: 17.03052 }
};

test('VC-53 (ii): guided MW differences are exactly the documented allowlist', () => {
  const meohSrc = fs.readFileSync(path.join(root, 'flowsheet', 'units', 'methanol.js'), 'utf8');
  const m = meohSrc.match(/MW_ARRAY = Object\.freeze\(\[([^\]]+)\]\)/);
  assert.ok(m, 'methanol MW_ARRAY found');
  const meohVals = m[1].split(',').map((x) => Number(x.trim()));
  const meohComps = ['CO', 'CO2', 'H2', 'CH3OH', 'H2O', 'Inert'];
  meohComps.forEach((comp, i) => {
    const canon = comp === 'Inert' ? canonical.N2 : canonical[comp];
    if (meohVals[i] !== canon) {
      assert.equal(GUIDED_ALLOWLIST.methanol[comp], meohVals[i],
        'methanol ' + comp + ' difference must be allowlisted');
    }
  });

  const ammSrc = fs.readFileSync(path.join(root, 'flowsheet', 'units', 'ammonia.js'), 'utf8');
  const a = ammSrc.match(/const MW = Object\.freeze\(\{([^}]+)\}\)/);
  assert.ok(a, 'ammonia MW found');
  for (const pair of a[1].split(',')) {
    const [comp, val] = pair.split(':').map((x) => x.trim());
    const canon = canonical[comp];
    if (Number(val) !== canon) {
      assert.equal(GUIDED_ALLOWLIST.ammonia[comp], Number(val),
        'ammonia ' + comp + ' difference must be allowlisted');
    }
  }
});

test('VC-53 (iii): explain/report show closure for a real builder run', () => {
  const { solveBuilder } = require(path.join(root, 'flowsheet', 'builder-solve.js'));
  const topo = {
    units: [
      { id: 'U1', kind: 'mixer', inputs: ['F1', 'F2'], outputs: ['S1'], params: {} },
      { id: 'U2', kind: 'heater', inputs: ['S1'], outputs: ['S2'], params: { outletT_K: 400 } }
    ],
    streams: [],
    feeds: [
      { id: 'F1', components: ['H2'], molarFlows: [10], T: 300, P: 1, phase: 'gas' },
      { id: 'F2', components: ['N2'], molarFlows: [5], T: 300, P: 1, phase: 'gas' }
    ],
    tears: []
  };
  const result = solveBuilder(topo);
  assert.equal(result.converged, true, 'builder run converged');
  assert.equal(typeof result.overallClosureKgH, 'number', 'builder emits overallClosureKgH');

  const { explainFlowsheetRun } = require(path.join(root, 'flowsheet', 'explain.js'));
  const explained = explainFlowsheetRun('builder-custom', result);
  const text = explained.lines.join('\n');
  assert.ok(text.includes('Overall mass closure:'), 'explain shows overall closure');
  assert.ok(text.includes('Unit mass closure (max):'), 'explain shows unit closure');

  const { buildReport } = require(path.join(root, 'flowsheet', 'report.js'));
  const report = buildReport({ route: 'builder-custom', title: 'Free builder (custom flowsheet)', result });
  assert.ok(report.text.includes('Overall mass closure:'), 'report shows overall closure');
  assert.ok(report.text.includes('Unit mass closure (max):'), 'report shows unit closure');
});

test('VC-53 (iv): closure warning fires for builder-shaped result above 0.01 kg/h', () => {
  const { explainFlowsheetRun } = require(path.join(root, 'flowsheet', 'explain.js'));
  const fake = {
    converged: true, iterations: 3, residual: 0,
    overallClosureKgH: 0.5,
    unitClosures: [{ unit: 'U1', kind: 'mixer', closureKgH: 0.25 }],
    modelType: 'SIMPLIFIED STEADY-STATE'
  };
  const explained = explainFlowsheetRun('builder-custom', fake);
  assert.ok(explained.warnings.some((w) => w.includes('Overall mass closure is 0.5')),
    'overall closure warning fires');
  assert.ok(explained.warnings.some((w) => w.includes('Unit mass closure is 0.25')),
    'unit closure warning fires');

  const { buildReport } = require(path.join(root, 'flowsheet', 'report.js'));
  const report = buildReport({ route: 'builder-custom', title: 'Free builder (custom flowsheet)', result: fake });
  assert.ok(report.text.includes('Overall mass closure exceeds 0.01 kg/h: 0.5'),
    'report overall warning fires');
});

/* --- Append marker: parent panel statics may be added below. --- */
