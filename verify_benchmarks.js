#!/usr/bin/env node
'use strict';

/**
 * NIRA Chemicals V10 — Authoritative Benchmark Verification & Drift Detection Suite
 *
 * Verifies calculation engines against frozen Tier 3 benchmarks in `benchmarks.lock.json`
 * and strictly verifies `index.html` UI defaults to prevent silent parameter/model drift.
 *
 * Exit codes:
 *   0 = All benchmarks and UI defaults match locked anchors within tolerance.
 *   1 = Drift detected (fails loudly with expected vs actual, delta, and tolerance).
 */

const fs = require('fs');
const path = require('path');

const LOCKFILE_PATH = path.join(__dirname, 'benchmarks.lock.json');
const INDEX_HTML_PATH = path.join(__dirname, 'index.html');

// 1. Load Lockfile
if (!fs.existsSync(LOCKFILE_PATH)) {
  console.error(`\x1b[31m[FATAL] Lockfile not found: ${LOCKFILE_PATH}\x1b[0m`);
  process.exit(1);
}

const lock = JSON.parse(fs.readFileSync(LOCKFILE_PATH, 'utf8'));
const failures = [];
let totalChecks = 0;

function assertClose(benchmarkId, prop, actual, expected, tolerance, unit = '') {
  totalChecks++;
  const a = Number(actual);
  const e = Number(expected);
  const tol = Number(tolerance);

  if (!Number.isFinite(a) || !Number.isFinite(e)) {
    failures.push({
      benchmarkId,
      prop,
      actual,
      expected,
      delta: 'NaN',
      tolerance: tol,
      message: `Value is non-finite: actual=${actual}, expected=${expected}`
    });
    console.error(`  \x1b[31m✖ [FAIL]\x1b[0m ${benchmarkId} -> ${prop}: actual=${actual}, expected=${expected}`);
    return;
  }

  const delta = Math.abs(a - e);
  if (delta > tol) {
    failures.push({
      benchmarkId,
      prop,
      actual: a,
      expected: e,
      delta,
      tolerance: tol,
      message: `Drift exceeded tolerance: |${a} - ${e}| = ${delta} > ${tol}`
    });
    console.error(`  \x1b[31m✖ [DRIFT DETECTED]\x1b[0m ${benchmarkId} -> ${prop}:`);
    console.error(`      Expected:  ${e} ${unit}`);
    console.error(`      Actual:    ${a} ${unit}`);
    console.error(`      Delta:     ${delta.toExponential(4)} (Allowed tolerance: ${tol})`);
  } else {
    console.log(`  \x1b[32m✔ [OK]\x1b[0m ${benchmarkId} -> ${prop} = ${a.toFixed(6)} ${unit} (delta ${delta.toExponential(2)} <= ${tol})`);
  }
}

function assertStrictEqual(benchmarkId, prop, actual, expected) {
  totalChecks++;
  if (actual !== expected) {
    failures.push({
      benchmarkId,
      prop,
      actual,
      expected,
      delta: 'mismatch',
      tolerance: 0,
      message: `Strict mismatch: actual=${actual}, expected=${expected}`
    });
    console.error(`  \x1b[31m✖ [MISMATCH]\x1b[0m ${benchmarkId} -> ${prop}: expected ${expected}, got ${actual}`);
  } else {
    console.log(`  \x1b[32m✔ [OK]\x1b[0m ${benchmarkId} -> ${prop} === ${expected}`);
  }
}

console.log('================================================================================');
console.log(' NIRA CHEMICALS V10 — BENCHMARK VERIFICATION & DRIFT DETECTION');
console.log(' Lockfile: ' + path.basename(LOCKFILE_PATH));
console.log(' Generated: ' + lock.generated + ' (Owner: ' + lock.owner + ')');
console.log('================================================================================\n');

// -----------------------------------------------------------------------------
// SECTION 1: UI State & Configuration Defaults in index.html
// -----------------------------------------------------------------------------
console.log('\x1b[1m[1/5] Verifying UI State & Parameter Defaults (index.html)...\x1b[0m');
if (!fs.existsSync(INDEX_HTML_PATH)) {
  console.error(`\x1b[31m[FATAL] index.html not found: ${INDEX_HTML_PATH}\x1b[0m`);
  process.exit(1);
}

const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
const uiExp = lock.uiDefaults.expected;

// Regex extractions from index.html
const extractNumber = (pattern, desc) => {
  const m = html.match(pattern);
  return m ? Number(m[1]) : null;
};

const actualUI = {
  S_meohDistRecovery: extractNumber(/S\.meohDistRecovery\s*=\s*([0-9.]+)/, 'S.meohDistRecovery'),
  S_meohSinglePassConv: extractNumber(/S\.meohSinglePassConv\s*=\s*([0-9.]+)/, 'S.meohSinglePassConv'),
  S_meohSepRecovery: extractNumber(/S\.meohSepRecovery\s*=\s*([0-9.]+)/, 'S.meohSepRecovery'),
  S_meohPurgeFrac: extractNumber(/S\.meohPurgeFrac\s*=\s*([0-9.]+)/, 'S.meohPurgeFrac'),
  S_nh3SinglePassConv: extractNumber(/S\.nh3SinglePassConv\s*=\s*([0-9.]+)/, 'S.nh3SinglePassConv'),
  S_nh3SepRecovery: extractNumber(/S\.nh3SepRecovery\s*=\s*([0-9.]+)/, 'S.nh3SepRecovery'),
  S_nh3PurgeFrac: extractNumber(/S\.nh3PurgeFrac\s*=\s*([0-9.]+)/, 'S.nh3PurgeFrac'),
  wfMeohDistRec_value: extractNumber(/id=["']wfMeohDistRec["'][^>]*value=["']([0-9.]+)["']/, 'wfMeohDistRec value'),
  eqMeohDistRec_fallback: extractNumber(/S\.meohDistRecovery\?\?([0-9.]+)/, 'eqMeohDistRec fallback')
};

for (const [key, expVal] of Object.entries(uiExp)) {
  assertStrictEqual('ui_defaults', key, actualUI[key], expVal);
}

// -----------------------------------------------------------------------------
// SECTION 2: Methanol Calculation Engine (Stage 2B-2)
// -----------------------------------------------------------------------------
console.log('\n\x1b[1m[2/5] Verifying Methanol Engine (methanol-engine.js)...\x1b[0m');
const MethanolEngine = require('./methanol-engine.js');

// Benchmark Case A (m-gas)
const mgasEntry = lock.benchmarks.methanol_m_gas_case_a;
const mgasRes = MethanolEngine.solveMethanolSynthesis(mgasEntry.conditions);
for (const [prop, expVal] of Object.entries(mgasEntry.expected)) {
  const tol = mgasEntry.tolerances[prop] ?? 1e-4;
  assertClose('methanol_m_gas_case_a', prop, mgasRes[prop], expVal, tol, 'kg/h');
}

// Benchmark Case B (m-e)
const meEntry = lock.benchmarks.methanol_m_e_case_b;
const meRes = MethanolEngine.solveMethanolSynthesis(meEntry.conditions);
for (const [prop, expVal] of Object.entries(meEntry.expected)) {
  const tol = meEntry.tolerances[prop] ?? 1e-4;
  assertClose('methanol_m_e_case_b', prop, meRes[prop], expVal, tol, 'kg/h');
}

// -----------------------------------------------------------------------------
// SECTION 3: Nitrogen Calculation Engine (Stage 2A)
// -----------------------------------------------------------------------------
console.log('\n\x1b[1m[3/5] Verifying Nitrogen Engine (calc-engine.js)...\x1b[0m');
const NitrogenEngine = require('./calc-engine.js');

// Nitrogen Benchmark A (1-Stage Adiabatic)
const n2AEntry = lock.benchmarks.nitrogen_benchmark_a;
const n2ARes = NitrogenEngine.solveNitrogenCore(n2AEntry.conditions);
for (const [prop, expVal] of Object.entries(n2AEntry.expected)) {
  const tol = n2AEntry.tolerances[prop] ?? 1e-3;
  assertClose('nitrogen_benchmark_a', prop, n2ARes[prop], expVal, tol);
}

// Nitrogen Audit Check B (2-Stage Intercooled)
const n2BEntry = lock.benchmarks.nitrogen_audit_check_b;
const n2BRes = NitrogenEngine.solveNitrogenCore(n2BEntry.conditions);
for (const [prop, expVal] of Object.entries(n2BEntry.expected)) {
  const tol = n2BEntry.tolerances[prop] ?? 1e-3;
  assertClose('nitrogen_audit_check_b', prop, n2BRes[prop], expVal, tol);
}

// -----------------------------------------------------------------------------
// SECTION 4: Ammonia Haber-Bosch Engine (Stage 2B-1)
// -----------------------------------------------------------------------------
console.log('\n\x1b[1m[4/5] Verifying Ammonia Haber-Bosch Engine (reaction-engine.js)...\x1b[0m');
const AmmoniaEngine = require('./reaction-engine.js');

const nh3Entry = lock.benchmarks.ammonia_haber_bosch_loop;
const nh3Res = AmmoniaEngine.solveAmmoniaHaberBosch(nh3Entry.conditions);
for (const [prop, expVal] of Object.entries(nh3Entry.expected)) {
  const tol = nh3Entry.tolerances[prop] ?? 1e-4;
  assertClose('ammonia_haber_bosch_loop', prop, nh3Res[prop], expVal, tol, 'kg/h');
}

// -----------------------------------------------------------------------------
// SECTION 5: Nitrogen Assumption Ledger & Honesty Trace
// -----------------------------------------------------------------------------
console.log('\n\x1b[1m[5/5] Verifying Nitrogen Assumptions & Honesty Trace (assumptions.nitrogen.json & index.html)...\x1b[0m');
const NITROGEN_LEDGER_PATH = path.join(__dirname, 'assumptions.nitrogen.json');

if (!fs.existsSync(NITROGEN_LEDGER_PATH)) {
  totalChecks++;
  failures.push({
    benchmarkId: 'nitrogen_ledger_file',
    prop: 'existence',
    actual: 'missing',
    expected: 'exists',
    delta: 'missing_file',
    tolerance: 0,
    message: `assumptions.nitrogen.json does not exist at ${NITROGEN_LEDGER_PATH}`
  });
  console.error(`  \x1b[31m✖ [FAIL]\x1b[0m assumptions.nitrogen.json not found`);
} else {
  let ledger = null;
  try {
    ledger = JSON.parse(fs.readFileSync(NITROGEN_LEDGER_PATH, 'utf8'));
    assertStrictEqual('nitrogen_ledger', 'schema_version', ledger.schema_version, '1.0');
    assertStrictEqual('nitrogen_ledger', 'route_id', ledger.route_id, 'n-psa');
    assertStrictEqual('nitrogen_ledger', 'model_tier', ledger.model_tier, 'Stage 2A');
    assertStrictEqual('nitrogen_ledger', 'solver_signature', ledger.solver_signature, 'assumed_N2_split');
  } catch (err) {
    totalChecks++;
    failures.push({
      benchmarkId: 'nitrogen_ledger_json',
      prop: 'parse',
      actual: err.message,
      expected: 'valid JSON',
      delta: 'parse_error',
      tolerance: 0,
      message: `Failed to parse assumptions.nitrogen.json: ${err.message}`
    });
    console.error(`  \x1b[31m✖ [FAIL]\x1b[0m Failed to parse assumptions.nitrogen.json: ${err.message}`);
  }

  if (ledger) {
    // 5.1 Constant cross-verification: Ledger vs Engine STAGE2A_CONSTANTS
    assertStrictEqual('nitrogen_constants', 'gamma', ledger.thermodynamic_framework.heat_capacity_ratio_gamma, NitrogenEngine.STAGE2A_CONSTANTS.GAMMA);
    assertStrictEqual('nitrogen_constants', 'p_atm', ledger.thermodynamic_framework.atmospheric_pressure_bar_a, NitrogenEngine.STAGE2A_CONSTANTS.P_ATM);
    assertStrictEqual('nitrogen_constants', 'cooling_water_cp', ledger.thermodynamic_framework.cooling_water_cp_kJ_kg_K, NitrogenEngine.STAGE2A_CONSTANTS.CW_CP);
    assertStrictEqual('nitrogen_constants', 'air_comp_N2', ledger.feed_air_specification.composition_mole_fractions.N2, NitrogenEngine.STAGE2A_CONSTANTS.AIR_COMP[0]);
    assertStrictEqual('nitrogen_constants', 'air_comp_O2', ledger.feed_air_specification.composition_mole_fractions.O2, NitrogenEngine.STAGE2A_CONSTANTS.AIR_COMP[1]);
    assertStrictEqual('nitrogen_constants', 'air_comp_Ar', ledger.feed_air_specification.composition_mole_fractions.Ar, NitrogenEngine.STAGE2A_CONSTANTS.AIR_COMP[2]);
    assertStrictEqual('nitrogen_constants', 'mw_N2', ledger.feed_air_specification.species_molecular_weights_kg_kmol.N2, NitrogenEngine.STAGE2A_CONSTANTS.SPECIES_MW[0]);
    assertStrictEqual('nitrogen_constants', 'mw_O2', ledger.feed_air_specification.species_molecular_weights_kg_kmol.O2, NitrogenEngine.STAGE2A_CONSTANTS.SPECIES_MW[1]);
    assertStrictEqual('nitrogen_constants', 'mw_Ar', ledger.feed_air_specification.species_molecular_weights_kg_kmol.Ar, NitrogenEngine.STAGE2A_CONSTANTS.SPECIES_MW[2]);

    // 5.2 Catalog metadata in index.html
    const catMatch = html.match(/<script id=["']catalogData["'][^>]*>([\s\S]*?)<\/script>/);
    let nPsa = null;
    if (catMatch) {
      try {
        const cat = JSON.parse(catMatch[1]);
        const nProd = (cat.products || []).find(p => p.id === 'nitrogen');
        nPsa = (nProd?.routes || []).find(r => r.id === 'n-psa');
      } catch (e) {}
    }
    assertStrictEqual('nitrogen_catalog', 'confidence', nPsa?.confidence, 'validated Stage 2A solver');
    assertStrictEqual('nitrogen_catalog', 'hasValidatedSolver', nPsa?.hasValidatedSolver, true);
    assertStrictEqual('nitrogen_catalog', 'solver', nPsa?.solver, 'assumed_N2_split');

    // 5.3 Embedded ledger in index.html
    const embMatch = html.match(/<script id=["']assumptionsNitrogen["'][^>]*>([\s\S]*?)<\/script>/);
    let embLedger = null;
    if (embMatch) {
      try {
        embLedger = JSON.parse(embMatch[1]);
      } catch (e) {}
    }
    assertStrictEqual('nitrogen_embedded_ledger', 'route_id', embLedger?.route_id, ledger.route_id);
    assertStrictEqual('nitrogen_embedded_ledger', 'model_scope', embLedger?.honesty_disclaimers?.model_scope, ledger.honesty_disclaimers.model_scope);
    assertStrictEqual('nitrogen_embedded_ledger', 'bed_thermo', embLedger?.honesty_disclaimers?.bed_thermo, ledger.honesty_disclaimers.bed_thermo);
    assertStrictEqual('nitrogen_embedded_ledger', 'buffer_tank', embLedger?.honesty_disclaimers?.buffer_tank, ledger.honesty_disclaimers.buffer_tank);
    assertStrictEqual('nitrogen_embedded_ledger', 'demo_fault', embLedger?.honesty_disclaimers?.demo_fault, ledger.honesty_disclaimers.demo_fault);

    // 5.4 UI Honesty Trace in index.html
    assertStrictEqual('nitrogen_ui_trace', 'reads_model_scope_from_ledger', html.includes('ASSUMPTIONS_NITROGEN.honesty_disclaimers.model_scope'), true);
    assertStrictEqual('nitrogen_ui_trace', 'reads_bed_thermo_from_ledger', html.includes('ASSUMPTIONS_NITROGEN.honesty_disclaimers.bed_thermo'), true);
    assertStrictEqual('nitrogen_ui_trace', 'reads_buffer_tank_from_ledger', html.includes('ASSUMPTIONS_NITROGEN.honesty_disclaimers.buffer_tank'), true);
    assertStrictEqual('nitrogen_ui_trace', 'reads_demo_fault_from_ledger', html.includes('ASSUMPTIONS_NITROGEN.honesty_disclaimers.demo_fault'), true);
    assertStrictEqual('nitrogen_ui_trace', 'no_stale_topology_only_on_n_psa', !html.includes('"id": "n-psa",\n          "name": "Pressure-swing adsorption (PSA)",\n          "feed": "compressed-air",\n          "route": "Conceptual manufacturing path (not a licensed P&ID)",\n          "equip": "compressor, dryer, dual CMS adsorber beds, nitrogen receiver",\n          "benefit": "Modular onsite N₂ at appropriate purity and scale.",\n          "drawback": "Recovery, purity and electricity demand depend on vendor cycle design.",\n          "confidence": "topology only"'), true);
  }
}

// -----------------------------------------------------------------------------
// FINAL SUMMARY & VERDICT
// -----------------------------------------------------------------------------
console.log('\n================================================================================');
if (failures.length === 0) {
  console.log(`\x1b[32m\x1b[1m✔ ALL CHECKS PASSED (${totalChecks}/${totalChecks} assertions satisfied)\x1b[0m`);
  console.log('Zero thermodynamic, stoichiometric, separation, or UI configuration drift detected.');
  console.log('================================================================================');
  process.exit(0);
} else {
  console.error(`\x1b[31m\x1b[1m✖ DRIFT DETECTED: ${failures.length} out of ${totalChecks} assertions failed!\x1b[0m`);
  console.error('The following anchors violated their locked specification:');
  failures.forEach((f, idx) => {
    console.error(`  ${idx + 1}. [${f.benchmarkId}] ${f.prop}: expected ${f.expected}, got ${f.actual} (delta: ${f.delta}, tol: ${f.tolerance})`);
  });
  console.error('================================================================================');
  process.exit(1);
}
