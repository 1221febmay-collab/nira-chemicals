/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/definitions/ammonia.js
 *
 * Locked a-gas (Haber-Bosch) configuration for the flowsheet recycle loop.
 * Canonical source of truth for solveAmmoniaFlowsheet(cfg) — the wrapper takes
 * cfg OPEN (no hidden default) and routes it to the rounding engine. Every value
 * carries a provenance comment (which engine function / lockfile section it came
 * from), per the P3-1 design block.
 *
 * Provenance:
 *   freshFeedKgH          220  <- route-equivalence lockfile (a-gas, prodMass 178.142370)
 *   freshComposition      .2475/.7425/.0/.01  <- reaction-engine.js Haber-Bosch constants + N2-basis Ar
 *   singlePassConversion  0.22 <- ammonia route definition (prescribed conversion D3)
 *   sepNh3Recovery        0.97 <- ammonia separator (V-201) definition
 *   purgeFraction         0.05 <- recycle/purge splitter definition
 *   loopPressureBar       150  <- ammonia design constant (LHV basis)
 *   reactorInletTempC     400  <- ammonia design constant
 *   reactorOutletTempC    450  <- ammonia design constant
 *   separatorTempC        -10  <- ammonia separator definition
 *   valvePct              100  <- product throttle (100% open)
 */
(function () {
'use strict';


const AMMONIA_CONFIG = Object.freeze({
  routeId: 'a-gas',
  freshFeedKgH: 220,
  freshComposition: { N2: 0.2475, H2: 0.7425, NH3: 0.0, Ar: 0.01 },
  singlePassConversion: 0.22,
  sepNh3Recovery: 0.97,
  recycleEnabled: true,
  purgeFraction: 0.05,
  loopPressureBar: 150,
  reactorInletTempC: 400,
  reactorOutletTempC: 450,
  separatorTempC: -10,
  valvePct: 100
});

module.exports = { AMMONIA_CONFIG };
})();
