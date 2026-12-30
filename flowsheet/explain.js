/* NIRA Chemicals V10 — Phase 5, P5-3: GROUNDED FLOWSHEET EXPLAINER
 * flowsheet/explain.js
 *
 * Deterministic, LLM-free copilot v1: explains a flowsheet run using ONLY
 * the wrapper's own return object. No benchmark anchors are duplicated
 * here (single source of truth stays in benchmarks.lock.json); no value
 * is invented — a line is emitted only for a field actually present in
 * the result, and every derived number (recycle ratio) is computed from
 * the result's own flows and labeled as such.
 *
 * explainFlowsheetRun(route, result) -> { route, title, lines, warnings }
 *   route must be one of the known routes (the three guided routes plus
 *   'builder-custom' for free-builder runs), else THROW.
 *   result must be an object, else THROW.
 *   Warnings: non-converged run; mass closure above 0.01 kg/h.
 * IIFE-wrapped so the file is browser-loadable (P3-3 lesson).
 */
(function () {
'use strict';

const TITLES = {
  'methanol-m-gas': 'Methanol (m-gas)',
  'ammonia-a-gas': 'Ammonia (a-gas)',
  'nitrogen-n-gas': 'Nitrogen (n-gas)',
  'builder-custom': 'Free builder (custom flowsheet)'
};

function fmt(v, digits) {
  return (typeof v === 'number' && isFinite(v)) ? v.toFixed(digits) : null;
}

function explainFlowsheetRun(route, result) {
  if (!Object.prototype.hasOwnProperty.call(TITLES, route)) {
    throw new TypeError('[flowsheet/explain] unknown route: ' + String(route));
  }
  if (!result || typeof result !== 'object') {
    throw new TypeError('[flowsheet/explain] result object is required.');
  }
  const lines = [];
  const warnings = [];
  const title = TITLES[route];

  const prod = fmt(result.prodMass, 3);
  if (prod !== null) lines.push('Product: ' + prod + ' kg/h.');
  const prodK = fmt(result.prodKmol, 3);
  if (prodK !== null) lines.push('Product molar flow: ' + prodK + ' kmol/h.');
  const fresh = fmt(result.freshMassKgH !== undefined ? result.freshMassKgH : result.freshMass, 3);
  if (fresh !== null) lines.push('Fresh feed: ' + fresh + ' kg/h.');
  const recycle = fmt(result.recycleMass, 3);
  if (recycle !== null) lines.push('Recycle: ' + recycle + ' kg/h.');
  const purge = fmt(result.purgeMass, 3);
  if (purge !== null) lines.push('Purge: ' + purge + ' kg/h.');
  const waste = fmt(result.wastewaterMass !== undefined ? result.wastewaterMass : result.wasteMass, 3);
  if (waste !== null) lines.push('Waste stream: ' + waste + ' kg/h.');
  if (typeof result.recycleMass === 'number' && typeof (result.freshMassKgH !== undefined ? result.freshMassKgH : result.freshMass) === 'number'
      && (result.freshMassKgH !== undefined ? result.freshMassKgH : result.freshMass) !== 0) {
    const freshV = result.freshMassKgH !== undefined ? result.freshMassKgH : result.freshMass;
    lines.push('Recycle ratio (recycle / fresh feed, derived from this run): ' + (result.recycleMass / freshV).toFixed(3) + '.');
  }
  if (typeof result.singlePassConversion === 'number') {
    lines.push('Single-pass conversion (reporting field): ' + result.singlePassConversion + '.');
  }
  if (typeof result.purgeFraction === 'number') {
    lines.push('Purge fraction: ' + result.purgeFraction + '.');
  }
  if (typeof result.tReactorOutC === 'number') {
    lines.push('Reactor outlet temperature: ' + result.tReactorOutC + ' C.');
  }
  if (typeof result.pLoopBar === 'number') {
    lines.push('Loop pressure: ' + result.pLoopBar + ' bar.');
  }
  if (typeof result.iterations === 'number') {
    lines.push('Solver iterations: ' + result.iterations + '.');
  }
  const residual = fmt(result.residual, 6);
  if (residual !== null) lines.push('Solver residual: ' + residual + ' kmol/h.');
  // Builder runs report overallClosureKgH + unitClosures[] instead of
  // the guided field names; alias them so closure is never silently
  // dropped from a builder explanation (audit fix, vc-53).
  const unitClosureKgH = typeof result.massClosureKgH === 'number'
    ? result.massClosureKgH
    : (Array.isArray(result.unitClosures) && result.unitClosures.length > 0
      ? Math.max.apply(null, result.unitClosures.map(function (u) { return u.closureKgH; }))
      : undefined);
  const overallClosureKgH = typeof result.overallMassClosureKgH === 'number'
    ? result.overallMassClosureKgH
    : result.overallClosureKgH;
  const closure = fmt(unitClosureKgH, 6);
  if (closure !== null) lines.push('Unit mass closure (max): ' + closure + ' kg/h.');
  const overall = fmt(overallClosureKgH, 6);
  if (overall !== null) lines.push('Overall mass closure: ' + overall + ' kg/h.');
  const label = result.modelType || result.honestyLabel;
  if (typeof label === 'string' && label.length > 0) lines.push('Model: ' + label + '.');
  if (typeof result.disclaimer === 'string' && result.disclaimer.length > 0) {
    lines.push('Note: ' + result.disclaimer);
  }

  if (result.converged === false) {
    warnings.push('Solver did not converge. Numbers above are from an unconverged run.');
  }
  if (typeof unitClosureKgH === 'number' && Math.abs(unitClosureKgH) > 0.01) {
    warnings.push('Unit mass closure is ' + unitClosureKgH + ' kg/h, above 0.01 kg/h. Check the run.');
  }
  if (typeof overallClosureKgH === 'number' && Math.abs(overallClosureKgH) > 0.01) {
    warnings.push('Overall mass closure is ' + overallClosureKgH + ' kg/h, above 0.01 kg/h. Check the run.');
  }

  return { route: route, title: title, lines: lines, warnings: warnings };
}

module.exports = { explainFlowsheetRun: explainFlowsheetRun };
})();
