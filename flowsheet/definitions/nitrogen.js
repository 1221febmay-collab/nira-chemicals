/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/definitions/nitrogen.js
 *
 * Locked n-psa (nitrogen) configuration for the flowsheet PSA/membrane block.
 * Canonical source of truth for solveNitrogenFlowsheet(cfg) — the wrapper takes
 * cfg OPEN (no hidden default) and routes it to the rounding engine. Every value
 * carries a provenance comment (which engine function / lockfile section it came
 * from), per the P3-1 design block and the calc-engine.js N2 benchmark audit.
 *
 * Provenance: (all N2 benchmark values from calc-engine.js validateNitrogenBenchmark
 * and calc-engine.test.js, 'assumed_N2_split' route n-psa/n-mem, 1-stage)
 *   feedMassOverride  220  <- N2 benchmark (prodMass 108.622953, wasteMass 111.3776)
 *   mode              'feed'  <- benchmark
 *   target             100  <- benchmark
 *   purity           99.5  <- benchmark
 *   recovery         0.65  <- benchmark
 *   pressure           8.0  <- benchmark
 *   feedTemp           25  <- benchmark
 *   valve             100  <- benchmark
 *   isenEff           75  <- benchmark
 *   mechEff           95  <- benchmark
 *   compStages         1  <- benchmark (1-stage)
 *   coolerOutTemp     35  <- benchmark
 *   cwDt              10  <- benchmark
 *   dpFilter         0.03  <- benchmark
 *   dpCooler        0.15  <- benchmark
 *   dpSep           0.35  <- benchmark
 *   dpValve         0.25  <- benchmark
 */
(function () {
'use strict';


const NITROGEN_CONFIG = Object.freeze({
  routeId: 'n-gas',
  route: { solver: 'assumed_N2_split', id: 'n-psa' },
  feedMassOverride: 220,
  mode: 'feed',
  target: 100,
  purity: 99.5,
  recovery: 0.65,
  pressure: 8.0,
  feedTemp: 25,
  valve: 100,
  isenEff: 75,
  mechEff: 95,
  compStages: 1,
  coolerOutTemp: 35,
  cwDt: 10,
  dpFilter: 0.03,
  dpCooler: 0.15,
  dpSep: 0.35,
  dpValve: 0.25
});

module.exports = { NITROGEN_CONFIG };
})();
