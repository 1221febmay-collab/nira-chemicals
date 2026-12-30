/* NIRA Chemicals V10 — Phase 3, P3-2: FLOWSHEET ENGINE CORE
 * flowsheet/units/methanol-template.js
 *
 * Guided template v1 — backend only.
 *
 * The template is NOT a separate implementation. It parameterises the P3-1
 * methanol definition (flowsheet/units/methanol.js) by producing a config
 * object that solveMethanolFlowsheet() understands. Nothing in the template
 * duplicates solver or unit-op logic; it is pure metadata + config shaping.
 *
 * Nominal parameters (locks the P3-1 m-gas anchors exactly):
 *   prodMass          189.990334   (tol 1e-4)
 *   wastewaterMass    24.441876
 *   purgeMass         35.567789
 *   recycleMass       675.787998  (tol 1e-3)
 *   massClosure       0
 */
'use strict';

const { METHANOL_CONFIG } = require('./methanol.js');

/** Metadata for the guided template. */
const TEMPLATE_METADATA = {
  name: 'Methanol-01 (Guided)',
  description: 'P3-1 methanol synthesis route (routeId "m-gas"), guided template with open parameters. Not a separate implementation — shapes the P3-1 definition.',
  honestyLabel: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED',
  parameterRanges: {
    freshFeedKgH: { min: 100, max: 1000, unit: 'kg/h', nominal: 250 },
    purgeFraction: { min: 0.01, max: 0.20, unit: 'kmol/kmol', nominal: 0.05 },
    singlePassConversion: { min: 0.10, max: 0.50, unit: 'kmol/kmol', nominal: 0.25, note: 'NOT used by the m-gas equilibrium route (the reactor is equilibrium-limited); retained in the config for parity with METHANOL_CONFIG.' },
    sepMeohRecovery: { min: 0.90, max: 0.99, unit: 'kmol/kmol', nominal: 0.96 },
    sepWaterRecovery: { min: 0.95, max: 0.999, unit: 'kmol/kmol', nominal: 0.98 },
    distMeohRecovery: { min: 0.95, max: 0.9999, unit: 'kmol/kmol', nominal: 0.995 },
    pLoopBar: { min: 10, max: 200, unit: 'bar', nominal: 50 },
    tReactorOutC: { min: 200, max: 300, unit: 'degC', nominal: 226.85 }
  }
};

/** Build the config for the P3-1 methanol definition (guided template). */
function buildMethanolTemplateConfig(cfgOverrides = {}) {
  return {
    routeId: 'm-gas',
    freshFeedKgH: cfgOverrides.freshFeedKgH ?? METHANOL_CONFIG.freshFeedKgH,
    singlePassConversion: cfgOverrides.singlePassConversion ?? 0.25,
    sepMeohRecovery: cfgOverrides.sepMeohRecovery ?? 0.96,
    sepWaterRecovery: cfgOverrides.sepWaterRecovery ?? 0.98,
    distMeohRecovery: cfgOverrides.distMeohRecovery ?? 0.995,
    purgeFraction: cfgOverrides.purgeFraction ?? 0.05,
    pLoopBar: cfgOverrides.pLoopBar ?? 50,
    tReactorOutC: cfgOverrides.tReactorOutC ?? 226.85,
    valvePct: cfgOverrides.valvePct ?? 100,
    tol: 1e-10,
    maxIterations: 200
  };
}

module.exports = {
  TEMPLATE_METADATA,
  buildMethanolTemplateConfig
};
