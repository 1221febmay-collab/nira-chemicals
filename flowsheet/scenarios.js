/* NIRA Chemicals V10 — Guided troubleshooting scenarios (backend)
 * flowsheet/scenarios.js
 *
 * Plant-style exercises built STRICTLY on the existing validated guided
 * solvers (methanol / ammonia / nitrogen). ZERO new physics: this module
 * only defines scenario data and pure comparison/formatting helpers. It
 * never runs a solver itself and never contains a hard-coded solver
 * result — every number a student sees must come from running the real
 * solver (window.solveMethanolFlowsheet / solveAmmoniaFlowsheet /
 * solveNitrogenFlowsheet in the browser, flowsheet/units/*.js in Node)
 * on baseConfig and variantConfig at exercise time.
 *
 * Contracts:
 *   SCENARIOS: array of scenario definitions:
 *     { id, title, route, problem,
 *       predict: { question, unit, field },
 *       changedParameter, baseConfig, variantConfig,
 *       explanation, label }
 *     - route is an existing guided route id (same ids explain.js uses).
 *     - predict.field names a numeric field of that route solver's
 *       result object; the student's numeric prediction is compared
 *       against variantConfig's solver result for that field.
 *     - baseConfig is the route's locked definition config, copied
 *       verbatim (vc-45 asserts deep equality with
 *       flowsheet/definitions/*.js so the copy can never drift).
 *     - variantConfig differs from baseConfig ONLY in
 *       changedParameter (vc-45 asserts this).
 *     - explanation is a template whose {base.<field>} /
 *       {variant.<field>} placeholders are filled ONLY from solver
 *       outputs via fillExplanation(); it contains no result numbers.
 *     - label is the route solver's own modelType honesty label.
 *   comparePrediction(scenario, prediction, solverResult)
 *     -> { actual, predicted, absError, pctError, verdict }
 *     or an honest error object { error, actual: null, ... } when the
 *     prediction is not a finite number or the result field is missing /
 *     non-finite. Never guesses a number.
 *   fillExplanation(scenario, baseResult, variantResult) -> string
 *     Replaces {base.<field>} / {variant.<field>} with formatted solver
 *     values; a missing/non-finite field becomes '[not reported]'.
 *
 * Design notes (verified by executing the real solvers in Node,
 * 24 Dec 2026):
 *   - Ammonia purgeFraction 0 (fully closed purge) is deliberately NOT
 *     a scenario: the current wrapper throws on the non-converged null
 *     streams instead of returning an honest non-converged result. The
 *     near-zero purge scenario (0.01) teaches the same inert-
 *     accumulation lesson with a converged, reportable result.
 *   - Methanol singlePassConversion is deliberately NOT exercised: the
 *     equilibrium-limit wrapper ignores it (verified identical output),
 *     so a scenario on it would teach a false cause-and-effect.
 *   - Ammonia loopPressureBar is deliberately NOT exercised: verified
 *     identical output at reduced loop pressure (prescribed-conversion
 *     wrapper ignores it), so a scenario on it would teach a false
 *     cause-and-effect. Nitrogen has no inlet-pressure parameter; the
 *     suction-filter fouling scenario (dpFilter) is the honest
 *     suction-pressure-drop exercise.
 *   - Dynamics/PID is deliberately NOT a scenario here: the tank/PID
 *     modules are not routed flowsheet solvers and have no route id or
 *     result-field contract in explain.js yet.
 * IIFE-wrapped, ZERO requires: Node tests require it directly; the
 * panel loads it like the other flowsheet modules.
 */
(function () {
'use strict';

const PREFIX = '[flowsheet/scenarios]';

// Locked definition configs, copied verbatim from
// flowsheet/definitions/{methanol,ammonia,nitrogen}.js.
// vc-45 deep-equality-checks these copies against the definitions.
function methanolBase() {
  return {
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
  };
}
function ammoniaBase() {
  return {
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
  };
}
function nitrogenBase() {
  return {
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
  };
}

function variant(base, changedParameter, value) {
  const cfg = JSON.parse(JSON.stringify(base));
  cfg[changedParameter] = value;
  return cfg;
}

const SCENARIOS = [
  {
    id: 'nitrogen-two-stage-intercooling',
    title: 'Nitrogen compressor runs hot — add a second stage?',
    route: 'nitrogen-n-gas',
    problem: 'The nitrogen PSA feed compressor K-101 is a single-stage machine and its discharge temperature is uncomfortably high for the aftercooler and dryer. Maintenance proposes a two-stage machine with intercooling, at the same delivery pressure and the same feed rate. Before anyone orders steel, estimate what the discharge temperature will become.',
    predict: {
      question: 'Predict the compressor discharge temperature with two intercooled stages (base case: one stage).',
      unit: 'degC',
      field: 'dischargeTemperatureC'
    },
    changedParameter: 'compStages',
    baseConfig: nitrogenBase(),
    variantConfig: variant(nitrogenBase(), 'compStages', 2),
    explanation: 'The solver reports a discharge temperature of {base.dischargeTemperatureC} degC for the single-stage base case and {variant.dischargeTemperatureC} degC for the two-stage intercooled case, while shaft work moves from {base.workShaftKw} kW to {variant.workShaftKw} kW and product stays at {variant.prodMass} kg/h. Splitting the pressure ratio across two stages with cooling between them cuts the temperature rise per stage, so the discharge runs far cooler and the machine also draws less shaft work for the same duty.',
    label: 'SIMPLIFIED STEADY-STATE'
  },
  {
    id: 'nitrogen-pressure-rise',
    title: 'PSA asks for higher feed pressure — what does compression cost?',
    route: 'nitrogen-n-gas',
    problem: 'Operations wants to raise the nitrogen PSA feed pressure from the design value to a higher setting to help the adsorption beds, keeping the same air feed rate and the same single-stage compressor. The utility engineer asks what this will do to compressor shaft work. Estimate the new shaft work before the trial.',
    predict: {
      question: 'Predict the compressor shaft work at the higher delivery pressure (base case: design pressure).',
      unit: 'kW',
      field: 'workShaftKw'
    },
    changedParameter: 'pressure',
    baseConfig: nitrogenBase(),
    variantConfig: variant(nitrogenBase(), 'pressure', 10),
    explanation: 'The solver reports shaft work of {base.workShaftKw} kW at the design pressure and {variant.workShaftKw} kW at the higher pressure, with discharge temperature moving from {base.dischargeTemperatureC} degC to {variant.dischargeTemperatureC} degC while product stays at {variant.prodMass} kg/h in this prescribed-split model. A higher pressure ratio means more compression work per kilogram of air and a hotter discharge, so the pressure trial is paid for in power and cooling duty.',
    label: 'SIMPLIFIED STEADY-STATE'
  },
  {
    id: 'ammonia-purge-cut',
    title: 'Ammonia loop purge is cut to save hydrogen — where does the gas go?',
    route: 'ammonia-a-gas',
    problem: 'To save hydrogen, the ammonia loop purge fraction is cut to half its design value, with fresh feed unchanged. The loop contains argon inert entering with the fresh feed, and the purge is its only exit. Estimate what happens to the recycle gas flow around the loop.',
    predict: {
      question: 'Predict the recycle mass flow after the purge fraction is halved (base case: design purge).',
      unit: 'kg/h',
      field: 'recycleMass'
    },
    changedParameter: 'purgeFraction',
    baseConfig: ammoniaBase(),
    variantConfig: variant(ammoniaBase(), 'purgeFraction', 0.025),
    explanation: 'The solver reports recycle of {base.recycleMass} kg/h at the design purge and {variant.recycleMass} kg/h after the cut, while product moves from {base.prodMass} kg/h to {variant.prodMass} kg/h and purge flow falls from {base.purgeMass} kg/h to {variant.purgeMass} kg/h. Less purge keeps more hydrogen in the loop so product rises, but the argon inert can only leave through the purge, so inert and unreacted gas accumulate and the recycle compressor must circulate a much larger flow.',
    label: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION'
  },
  {
    id: 'ammonia-near-zero-purge',
    title: 'Why can the ammonia purge never be closed completely?',
    route: 'ammonia-a-gas',
    problem: 'A trainee asks why the plant throws away purge gas at all: why not close the purge almost completely and keep every kilogram of hydrogen? The purge fraction is reduced to a small fraction of its design value, fresh feed unchanged. Estimate the recycle flow the loop would have to circulate.',
    predict: {
      question: 'Predict the recycle mass flow at the near-zero purge setting (base case: design purge).',
      unit: 'kg/h',
      field: 'recycleMass'
    },
    changedParameter: 'purgeFraction',
    baseConfig: ammoniaBase(),
    variantConfig: variant(ammoniaBase(), 'purgeFraction', 0.01),
    explanation: 'The solver reports recycle of {base.recycleMass} kg/h at the design purge and {variant.recycleMass} kg/h at the near-zero purge, while product moves from {base.prodMass} kg/h to {variant.prodMass} kg/h. Product gains flatten out, but the recycle flow balloons because argon inert entering with the fresh feed has almost no exit and accumulates in the loop. That is why a synthesis loop always needs a purge: it is the inert vent, not simply wasted hydrogen.',
    label: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION'
  },
  {
    id: 'ammonia-conversion-drop',
    title: 'Ammonia catalyst is ageing — single-pass conversion falls',
    route: 'ammonia-a-gas',
    problem: 'After years on stream the ammonia synthesis catalyst is losing activity and the single-pass conversion through the converter has fallen well below its design value, at unchanged fresh feed and purge setting. Estimate what happens to ammonia product rate.',
    predict: {
      question: 'Predict the ammonia product mass flow at the reduced single-pass conversion (base case: design conversion).',
      unit: 'kg/h',
      field: 'prodMass'
    },
    changedParameter: 'singlePassConversion',
    baseConfig: ammoniaBase(),
    variantConfig: variant(ammoniaBase(), 'singlePassConversion', 0.15),
    explanation: 'The solver reports product of {base.prodMass} kg/h at design conversion and {variant.prodMass} kg/h at the reduced conversion, while recycle climbs from {base.recycleMass} kg/h to {variant.recycleMass} kg/h. With less conversion per pass, more unreacted hydrogen and nitrogen survive the converter and must be recycled, so the loop circulates more gas to make less product — the classic signature of an ageing synthesis catalyst.',
    label: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION'
  },
  {
    id: 'methanol-purge-increase',
    title: 'Methanol loop purge is opened up — what happens to product?',
    route: 'methanol-m-gas',
    problem: 'The methanol loop is opened up to twice its design purge fraction to clear inerts faster after a feed-gas upset, with fresh feed unchanged. Estimate the methanol product rate at the higher purge.',
    predict: {
      question: 'Predict the methanol product mass flow after the purge fraction is doubled (base case: design purge).',
      unit: 'kg/h',
      field: 'prodMass'
    },
    changedParameter: 'purgeFraction',
    baseConfig: methanolBase(),
    variantConfig: variant(methanolBase(), 'purgeFraction', 0.10),
    explanation: 'The solver reports product of {base.prodMass} kg/h at the design purge and {variant.prodMass} kg/h at the doubled purge, while recycle falls from {base.recycleMass} kg/h to {variant.recycleMass} kg/h and purge flow rises from {base.purgeMass} kg/h to {variant.purgeMass} kg/h. A bigger purge vents inerts faster and unloads the recycle compressor, but it also throws away unreacted synthesis gas, so product rate falls. Purge setting is always this trade-off between loop cleanliness and raw-material loss.',
    label: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED'
  },
  {
    id: 'nitrogen-suction-filter-fouling',
    title: 'Nitrogen compressor suction filter is fouling — what does it cost?',
    route: 'nitrogen-n-gas',
    problem: 'The suction filter on nitrogen compressor K-101 has been fouling for weeks and its pressure drop has climbed far above the clean-filter design value, while delivery pressure and air feed rate are held unchanged. The compressor must now pull from a lower suction pressure to reach the same delivery. Estimate the new shaft work before the filter change-out is approved.',
    predict: {
      question: 'Predict the compressor shaft work with the fouled suction filter (base case: clean filter).',
      unit: 'kW',
      field: 'workShaftKw'
    },
    changedParameter: 'dpFilter',
    baseConfig: nitrogenBase(),
    variantConfig: variant(nitrogenBase(), 'dpFilter', 0.30),
    explanation: 'The solver reports shaft work of {base.workShaftKw} kW with the clean filter and {variant.workShaftKw} kW with the fouled filter, with discharge temperature climbing from {base.dischargeTemperatureC} degC to {variant.dischargeTemperatureC} degC while product stays at {variant.prodMass} kg/h in this prescribed-split model. A fouled suction filter lowers the pressure at the compressor inlet, so the machine must work across a larger pressure ratio for the same delivery pressure and the same feed — filter pressure drop is paid for directly in power and discharge heat.',
    label: 'SIMPLIFIED STEADY-STATE'
  },
  {
    id: 'ammonia-feed-rate-increase',
    title: 'Ammonia plant pushes fresh feed up — what happens to product?',
    route: 'ammonia-a-gas',
    problem: 'Management wants more ammonia and the fresh synthesis-gas feed to the loop is raised by a quarter above its design rate, with conversion, separator recovery and purge fraction all held at design. Estimate the new ammonia product rate, and think about what the recycle compressor will feel.',
    predict: {
      question: 'Predict the ammonia product mass flow at the higher fresh feed rate (base case: design feed).',
      unit: 'kg/h',
      field: 'prodMass'
    },
    changedParameter: 'freshFeedKgH',
    baseConfig: ammoniaBase(),
    variantConfig: variant(ammoniaBase(), 'freshFeedKgH', 275),
    explanation: 'The solver reports product of {base.prodMass} kg/h at design feed and {variant.prodMass} kg/h at the higher feed, while recycle climbs from {base.recycleMass} kg/h to {variant.recycleMass} kg/h and purge rises from {base.purgeMass} kg/h to {variant.purgeMass} kg/h. In this prescribed-conversion model the whole loop scales in proportion to fresh feed, so product grows with feed — but so does every internal flow, and in a real plant the recycle compressor, converter pressure drop and refrigeration load are what limit how far feed can be pushed.',
    label: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION'
  },
  {
    id: 'methanol-purge-decrease',
    title: 'Methanol loop purge is cut to save synthesis gas — where does it go?',
    route: 'methanol-m-gas',
    problem: 'To save synthesis gas, the methanol loop purge fraction is cut to half its design value, with fresh feed unchanged. The purge is the loop inert vent, so less purge means inerts and unreacted gas stay in circulation longer. Estimate the methanol product rate at the reduced purge.',
    predict: {
      question: 'Predict the methanol product mass flow after the purge fraction is halved (base case: design purge).',
      unit: 'kg/h',
      field: 'prodMass'
    },
    changedParameter: 'purgeFraction',
    baseConfig: methanolBase(),
    variantConfig: variant(methanolBase(), 'purgeFraction', 0.025),
    explanation: 'The solver reports product of {base.prodMass} kg/h at the design purge and {variant.prodMass} kg/h after the cut, while recycle climbs from {base.recycleMass} kg/h to {variant.recycleMass} kg/h and purge flow falls from {base.purgeMass} kg/h to {variant.purgeMass} kg/h. Keeping more synthesis gas in the loop does raise product, but the gain is modest next to the much larger recycle flow the compressor must circulate as inerts accumulate — the same purge trade-off seen from the other direction.',
    label: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED'
  },
  {
    id: 'methanol-separator-recovery-drop',
    title: 'Methanol separator is slipping product overhead — what loads up?',
    route: 'methanol-m-gas',
    problem: 'The methanol loop separator is performing below design: a noticeably smaller share of the methanol formed is recovered to the liquid product stream, and the rest slips overhead with the recycle gas. Fresh feed and purge setting are unchanged. Estimate what happens to the recycle gas flow.',
    predict: {
      question: 'Predict the recycle mass flow at the reduced separator methanol recovery (base case: design recovery).',
      unit: 'kg/h',
      field: 'recycleMass'
    },
    changedParameter: 'sepMeohRecovery',
    baseConfig: methanolBase(),
    variantConfig: variant(methanolBase(), 'sepMeohRecovery', 0.85),
    explanation: 'The solver reports recycle of {base.recycleMass} kg/h at design separator recovery and {variant.recycleMass} kg/h at the reduced recovery, while product eases from {base.prodMass} kg/h to {variant.prodMass} kg/h and purge rises from {base.purgeMass} kg/h to {variant.purgeMass} kg/h. Methanol that slips overhead is not lost at once — it recirculates, dilutes the reactor feed and loads the recycle compressor, and a share of it eventually leaves through the purge, which is why separator performance quietly taxes the whole loop.',
    label: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED'
  }
];

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function comparePrediction(scenario, prediction, solverResult) {
  if (!scenario || typeof scenario !== 'object'
      || !scenario.predict || typeof scenario.predict.field !== 'string') {
    return {
      error: PREFIX + ' scenario with predict.field is required.',
      actual: null, predicted: null, absError: null, pctError: null,
      verdict: 'cannot compare'
    };
  }
  if (!isFiniteNumber(prediction)) {
    return {
      error: PREFIX + ' prediction must be a finite number (got ' + String(prediction) + ').',
      actual: null, predicted: null, absError: null, pctError: null,
      verdict: 'cannot compare'
    };
  }
  const field = scenario.predict.field;
  const actual = solverResult && typeof solverResult === 'object'
    ? solverResult[field] : undefined;
  if (!isFiniteNumber(actual)) {
    return {
      error: PREFIX + ' solver result field "' + field
        + '" is missing or not a finite number; no comparison is possible.',
      actual: null, predicted: prediction, absError: null, pctError: null,
      verdict: 'cannot compare'
    };
  }
  const absError = Math.abs(prediction - actual);
  const pctError = actual !== 0
    ? (absError / Math.abs(actual)) * 100
    : (absError === 0 ? 0 : null);
  let verdict;
  if (pctError === null) {
    verdict = 'far from the solver result';
  } else if (pctError <= 5) {
    verdict = 'close — within 5% of the solver result';
  } else if (pctError <= 20) {
    verdict = 'in the right range — within 20% of the solver result';
  } else {
    verdict = 'far from the solver result';
  }
  return {
    actual: actual,
    predicted: prediction,
    absError: absError,
    pctError: pctError,
    verdict: verdict
  };
}

function formatSolverValue(v) {
  if (!isFiniteNumber(v)) return '[not reported]';
  return String(Math.round(v * 1000) / 1000);
}

function fillExplanation(scenario, baseResult, variantResult) {
  if (!scenario || typeof scenario.explanation !== 'string') {
    throw new TypeError(PREFIX + ' scenario with an explanation template is required.');
  }
  return scenario.explanation.replace(/\{(base|variant)\.([A-Za-z0-9_]+)\}/g,
    function (match, which, field) {
      const result = which === 'base' ? baseResult : variantResult;
      const value = result && typeof result === 'object' ? result[field] : undefined;
      return formatSolverValue(value);
    });
}

module.exports = {
  SCENARIOS: SCENARIOS,
  comparePrediction: comparePrediction,
  fillExplanation: fillExplanation
};
})();
