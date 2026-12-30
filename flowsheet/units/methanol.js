/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/units/methanol.js
 *
 * Methanol synthesis (Route m-gas) flowsheet wrapper (D3: Adopt). The engine file
 * methanol-engine.js is READ-ONLY; this wrapper re-uses its equilibrium-limit
 * solveMethanolReactorSinglePass (the engine's own m-gas benchmark path)
 * inside a structural recycle loop:
 *
 *   Mixer (topo only) -> R-201 reactor (prescribed X_sp) -> V-201 separator
 *   (prescribed cond recovery) -> purge splitter -> Recycle -> Mixer
 *
 * The recycle is iterated by the flowsheet solver (Wegstein, tol 1e-10 kmol/h).
 * Loop-side product/wastewater are deterministic sub-splits of the separator
 * condensed liquid (C-301/C-302 sub-block), computed here as prescribed splits
 * (distMeohRecovery), not modeled as trays.
 *
 * Result mirrors solveMethanolSynthesis (locked): prodMass 189.990334 (tol 1e-4),
 * wastewaterMass 24.441876, purgeMass 35.567789, recycleMass 675.787998 (tol 1e-3),
 * massClosure 0, iterations + residual reported.
 */
(function () {
'use strict';


const path = require('path');
const fs = require('fs');

const Stream = require('../stream.js');
const { flowOf } = require('../stream.js');
const { solveSequentialModular } = require('../solver.js');
const { UnitOp } = require('../unitop.js');
const { mixerOp, separatorOp, splitterOp } = require('./native.js');
const engine = require('../../methanol-engine.js');

const { METHANOL_CONFIG } = require('../definitions/methanol.js');

// Engine MW array (vocal-methanol-engine.js), not components.json (which differs on
// CO/CO2/CH3OH/H2O). The flowsheet reproduces the locked route numbers with this
// array because solveMethanolReactorSinglePass uses it internally.
const MW_ARRAY = Object.freeze([28.01000, 44.00900, 2.01588, 32.04176, 18.01488, 28.01340]);
const COMP = Object.freeze(['CO', 'CO2', 'H2', 'CH3OH', 'H2O', 'Inert']);
const DEFAULT_FRESH = Object.freeze([0.22, 0.08, 0.68, 0.0, 0.0, 0.02]);

// Fresh-feed composition: cfg.freshComposition, when provided, is an
// object keyed by component name (same shape as ammonia's
// freshComposition); omitted components are 0. Fractions must be finite,
// >= 0 and sum to 1 (tolerance 1e-6); unknown components throw — a
// supplied composition is never silently ignored (audit fix, vc-58).
// Absent cfg.freshComposition keeps the locked DEFAULT_FRESH exactly.
function resolveFreshComp(cfg) {
  if (cfg.freshComposition === undefined || cfg.freshComposition === null) {
    return [...DEFAULT_FRESH];
  }
  const fc = cfg.freshComposition;
  if (typeof fc !== 'object' || Array.isArray(fc)) {
    throw new TypeError('[methanol] freshComposition must be an object keyed by component name (' + COMP.join(', ') + ').');
  }
  for (const k of Object.keys(fc)) {
    if (!COMP.includes(k)) {
      throw new TypeError('[methanol] freshComposition has unknown component "' + k + '" (valid: ' + COMP.join(', ') + ').');
    }
  }
  const comp = COMP.map(c => {
    const v = fc[c] === undefined ? 0 : fc[c];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      throw new TypeError('[methanol] freshComposition.' + c + ' must be a finite number >= 0.');
    }
    return v;
  });
  const sum = comp.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 1e-6) {
    throw new TypeError('[methanol] freshComposition fractions must sum to 1 (got ' + sum + ').');
  }
  return comp;
}

function solveMethanolFlowsheet(cfg) {
  const routeId = cfg.routeId || METHANOL_CONFIG.routeId;
  const freshFeedKgH = cfg.freshFeedKgH ?? METHANOL_CONFIG.freshFeedKgH;
  const singlePassConversion = cfg.singlePassConversion ?? 0.25;
  const sepMeohRecovery = cfg.sepMeohRecovery ?? 0.96;
  const sepWaterRecovery = cfg.sepWaterRecovery ?? 0.98;
  const distMeohRecovery = cfg.distMeohRecovery ?? 0.995;
  const purgeFraction = cfg.purgeFraction ?? 0.05;
  const pLoopBar = cfg.pLoopBar ?? 50;
  const tReactorOutC = cfg.tReactorOutC ?? 226.85;
  const valvePct = cfg.valvePct ?? 100;

  // Fresh components / molecular weight (engine array).
  const freshComp = resolveFreshComp(cfg);
  const freshMW = freshComp.reduce((a, v, i) => a + v * MW_ARRAY[i], 0);
  const freshKmol = freshFeedKgH / freshMW;
  const freshMoles = freshComp.map(y => y * freshKmol);

  // Reactor conversion spec, exactly as the engine's own m-gas benchmark
  // (validateMethanolBenchmark Case A) drives solveMethanolSynthesis: routeId
  // 'm-gas' with NO conversionMode 'prescribed' and NO singlePassConversion
  // selects the equilibrium path; T and P are explicit (the engine throws
  // without them). cfg.singlePassConversion is a reporting field only here.
  const convSpec = {
    routeId,
    tReactorOutC,
    pLoopBar
  };

  // The unit-op stream recipes for the recycle loop.
  const units = [
    mixerOp({ id: 'MIX-1', inputs: ['FRESH', 'RECYCLE'], outputs: ['R-FEED'] }),
    new UnitOp({
      id: 'R-201', kind: 'reactor',
      inputs: ['R-FEED'], outputs: ['R-OUT'],
      paramsSchema: {
        routeId: { required: true, type: 'string' },
        tReactorOutC: { required: true, type: 'number' },
        pLoopBar: { required: true, type: 'number' }
      },
      resolve: (inlets, params) => {
        // The engine consumes a plain mole array in COMP order; flowsheet
        // streams may carry any component order (the mixer sorts), so the
        // inlet is re-assembled BY NAME.
        const inletMoles = COMP.map(c => flowOf(inlets[0], c));
        const r = engine.solveMethanolReactorSinglePass(inletMoles, params);
        return {
          outlets: [new Stream({
            id: 'R-OUT', components: COMP, molarFlows: r.outletMoles, T: params.tReactorOutC + 273.15, P: params.pLoopBar, phase: 'gas'
          })],
          meta: { solverSignature: 'solveMethanolReactorSinglePass', isEquilibrium: r.isEquilibrium === true }
        };
      },
      honestyLabel: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED'
    }),
    separatorOp({ id: 'SEP-1', inputs: ['R-OUT'], outputs: ['OVHD', 'BOT'], paramsSchema: { recovery: { required: true } } }),
    splitterOp({ id: 'SPL-1', inputs: ['OVHD'], outputs: ['PURGE', 'RECYCLE'], paramsSchema: { fractions: { required: true } } })
  ];

  const sepR = [1, 1, 1, 1 - sepMeohRecovery, 1 - sepWaterRecovery, 1];
  const splitF = [purgeFraction, 1 - purgeFraction];

  // Declared params, attached openly (no defaults, no fallbacks).
  for (const u of units) {
    if (u.id === 'R-201') {
      u.params = { ...convSpec };
    } else if (u.id === 'SEP-1') {
      u.params = { recovery: sepR };
    } else if (u.id === 'SPL-1') {
      u.params = { fractions: splitF };
    }
  }

  const results = solveSequentialModular({
    units,
    feeds: { streams: [new Stream({
      id: 'FRESH', components: COMP, molarFlows: freshMoles, T: 308.15, P: pLoopBar, phase: 'gas'
    })] },
    tears: [{ name: 'RECYCLE', driverUnitId: 'SPL-1', driverStreamName: 'RECYCLE', component: 'Inert' }],
    driverMap: { RECYCLE: 'SPL-1' },
    component: 'Inert',
    tol: 1e-10,
    maxIterations: 800 // engine loop cap parity (solveMethanolRecycleLoop)
  });

  // Honest non-convergence (audit fix, vc-58): the solver returns
  // streams:null when the recycle does not converge (e.g. purgeFraction
  // 0 — inerts accumulate without bound, no steady state exists).
  // Report converged:false with null product numbers; never dereference
  // null streams and never invent a number. Sensitivity/scenario
  // consumers already treat a non-finite metric as an error point.
  if (!results.converged || !results.streams) {
    return {
      modelType: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED',
      disclaimer: 'Equilibrium-limit reactor conversion (Phase 2b-6 model), prescribed separator cond recovery, and distillation split. KINETICS NOT MODELED.',
      routeId,
      converged: false,
      iterations: results.iterations,
      residual: results.residual,
      streams: null,
      message: purgeFraction === 0
        ? 'No steady state: purgeFraction is 0, so inerts entering with the fresh feed accumulate in the recycle loop without bound. Open the purge (purgeFraction > 0).'
        : 'Recycle loop did not converge within ' + results.iterations + ' iterations (residual ' + results.residual + ' kmol/h); no stream or product numbers are reported for a non-converged run.',
      freshKmol,
      freshMass: freshFeedKgH,
      freshMassKgH: freshFeedKgH,
      freshComp,
      prodMass: null,
      wastewaterMass: null,
      purgeMass: null,
      recycleMass: null
    };
  }

  // Interprete converged streams into locked route numbers.
  const ovhd = results.streams['OVHD'];
  const bot = results.streams['BOT'];
  const purge = results.streams['PURGE'];
  const recycle = results.streams['RECYCLE'];
  const reactorOut = results.streams['R-OUT'];
  const reactorFeed = results.streams['R-FEED'];

  // Mass by component NAME: separator bottoms carry only the condensed
  // species ([CH3OH, H2O]), so index-based MW lookup would be wrong.
  const MW_BY_NAME = { CO: MW_ARRAY[0], CO2: MW_ARRAY[1], H2: MW_ARRAY[2], CH3OH: MW_ARRAY[3], H2O: MW_ARRAY[4], Inert: MW_ARRAY[5] };
  const massOf = v => {
    let s = 0;
    for (let i = 0; i < v.components.length; i++) s += v.molarFlows[i] * MW_BY_NAME[v.components[i]];
    return s;
  };

  // Purge (loop offgas) and recycle splits of the separator overhead.
  const purgeMass = massOf(purge);
  const recycleMass = massOf(recycle);

  // Separator condensed liquid (crude methanol + water) -> distillation splits.
  // The bottoms stream carries only [CH3OH, H2O]; read BY NAME, never by index.
  const condMeoh = flowOf(bot, 'CH3OH');
  const condH2O = flowOf(bot, 'H2O');
  const prodMass = condMeoh * distMeohRecovery * MW_ARRAY[3];
  const wastewaterMass = condMeoh * (1 - distMeohRecovery) * MW_ARRAY[3] + condH2O * MW_ARRAY[4];

  const freshMassKgH = freshFeedKgH;
  const overallMassClosureKgH = Math.abs(freshMassKgH - (prodMass + purgeMass + wastewaterMass));

  // closure intermediates (computed from converged flowsheet streams)
  const rfMass = reactorFeed ? massOf(reactorFeed) : 0;
  const roMass = reactorOut ? massOf(reactorOut) : 0;
  const ovhdM = massOf(ovhd);
  const botM = massOf(bot);
  const pM = massOf(purge);
  const rM = massOf(recycle);

  // Closures as locals first (an object literal cannot reference its own
  // properties); each is computed from the actual converged streams.
  const mixerMassClosureKgH = Math.abs(freshMassKgH + rM - rfMass);
  const reactorMassClosureKgH = Math.abs(rfMass - roMass);
  const separatorMassClosureKgH = Math.abs(roMass - (ovhdM + botM));
  const splitterMassClosureKgH = Math.abs(ovhdM - (pM + rM));
  const distillationMassClosureKgH = Math.abs(botM - (prodMass + wastewaterMass));
  const massClosureKgH = Math.max(mixerMassClosureKgH, reactorMassClosureKgH, separatorMassClosureKgH, splitterMassClosureKgH, distillationMassClosureKgH);

  return {
    modelType: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED',
    disclaimer: 'Equilibrium-limit reactor conversion (Phase 2b-6 model), prescribed separator cond recovery, and distillation split. KINETICS NOT MODELED.',
    routeId,
    converged: results.converged,
    iterations: results.iterations,
    residual: results.residual,
    freshKmol,
    freshMass: freshMassKgH,
    freshMassKgH,
    freshComp,
    recycleEnabled: METHANOL_CONFIG.recycleEnabled,
    purgeFraction: METHANOL_CONFIG.purgeFraction,
    singlePassConversion,
    sepMeohRecovery,
    sepWaterRecovery,
    distMeohRecovery,
    valvePct,

    recycleKmol: recycle.molarFlows.reduce((a, b) => a + b, 0),
    recycleMass,

    ovhdKmol: ovhd.molarFlows.reduce((a, b) => a + b, 0),
    ovhdMass: massOf(ovhd),

    prodKmol: prodMass / MW_ARRAY[3],
    prodMass,
    prodComp: [0, 0, 0, 1, 0, 0],

    wastewaterKmol: (condMeoh * (1 - distMeohRecovery)) / MW_ARRAY[3] + condH2O / MW_ARRAY[4],
    wastewaterMass,

    purgeKmol: purge.molarFlows.reduce((a, b) => a + b, 0),
    purgeMass,

    // closures (each unit is mass-conservative by construction; computed from the
    // actual converged flowsheet streams — they round to ~0 since the unit models
    // conserve mass and the prescribed splits conserve element/mass by design).
    mixerMassClosureKgH,
    reactorMassClosureKgH,
    separatorMassClosureKgH,
    splitterMassClosureKgH,
    distillationMassClosureKgH,
    overallMassClosureKgH,
    massClosureKgH,
    pFeed: pLoopBar,
    pLoop: pLoopBar,
    tReactorOutC,
    tSepC: 40.0
  }
}

module.exports = { solveMethanolFlowsheet, METHANOL_CONFIG, MW_ARRAY, COMP };
})();
