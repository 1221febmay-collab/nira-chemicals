/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/definitions/methanol.js
 *
 * Locked m-gas (methanol) configuration for the flowsheet recycle loop.
 * Canonical source of truth for solveMethanolFlowsheet(cfg) — the wrapper takes
 * cfg OPEN (no hidden default) and routes it to the rounding engine. Every value
 * carries a provenance comment (which engine function / lockfile section it came
 * from), per the P3-1 design block.
 *
 * Provenance:
 *   freshFeedKgH           250  <- route-equivalence lockfile (m-gas case a, prodMass 189.990334)
 *   singlePassConversion   0.25 <- methanol design constant (prescribed CO/CO2 conversion)
 *   sepMeohRecovery        0.96 <- separator (V-201) definition
 *   sepWaterRecovery       0.98 <- separator (V-201) definition
 *   distMeohRecovery       0.995 <- distillation C-301/C-302 definition
 *   purgeFraction          0.05 <- recycle/purge splitter definition
 *   pLoopBar               50   <- loop pressure definition
 *   tReactorOutC           226.85 <- reactor outlet temperature definition
 *   valvePct               100  <- product throttle (100% open)
 */
(function () {
'use strict';


const METHANOL_CONFIG = Object.freeze({
  routeId: 'm-gas',
  freshFeedKgH: 250,
  singlePassConversion: 0.25,
  sepMeohRecovery: 0.96,
  sepWaterRecovery: 0.98,
  distMeohRecovery: 0.995,
  recycleEnabled: true,
  purgeFraction: 0.05,
  pLoopBar: 50,
  tReactorOutC: 226.85,
  valvePct: 100
});

module.exports = { METHANOL_CONFIG };
})();
