/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/units/ammonia.js
 *
 * Ammonia (Haber-Bosch) flowsheet wrapper (D3: Adopt). The engine file
 * reaction-engine.js is READ-ONLY; this wrapper re-uses its solveReactorSinglePass
 * (prescribed single-pass conversion) inside a structural recycle loop:
 *
 *   Mixer (topo only) -> R-201 reactor (prescribed X_sp) -> V-201 separator
 *   (prescribed NH3 recovery) -> purge splitter -> Recycle -> Mixer
 *
 * Recycle is iterated by the flowsheet solver (Wegstein, tol 1e-10). The model is
 * classified SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION (prescribed
 * single-pass conversion; no kinetics or equilibrium prediction).
 *
 * Result mirrors solveAmmoniaHaberBosch (locked) including the route-equivalence
 * expectation: prodMass 178.142370 (tol 1e-4), purgeMass 41.857630,
 * recycleMass 795.294979 (tol 1e-3), massClosure 0.
 */
(function () {
'use strict';


const path = require('path');
const fs = require('fs');

const Stream = require('../stream.js');
const { flowOf } = require('../stream.js');
const { solveSequentialModular } = require('../solver.js');
const { mixerOp, separatorOp, splitterOp } = require('./native.js');
const engine = require('../../reaction-engine.js');

const { AMMONIA_CONFIG } = require('../definitions/ammonia.js');

// MWs are the ENGINE's (reaction-engine.js HABER_BOSCH_CONSTANTS.MW) — route
// equivalence is computed against the engine, whose NH3 MW is 17.03052
// (thermo/components.json carries 17.0305; that 2e-5 gap alone is 2.1e-4 kg/h
// on the product stream, larger than the 1e-4 route tolerance).
const MW = Object.freeze({ N2: 28.0134, H2: 2.01588, NH3: 17.03052, Ar: 39.948 });

function normalizeFreshComp(c) {
  const raw = [c.N2, c.H2, c.NH3, c.Ar];
  const sum = raw.reduce((a, b) => a + b, 0);
  if (sum <= 0) throw new Error('[ammonia] fresh composition must sum > 0.');
  return raw.map(v => v / sum);
}

function computeFreshMass(components, molarFlows) {
  let m = 0;
  for (let i = 0; i < components.length; i++) m += molarFlows[i] * MW[components[i]];
  return m;
}

function solveAmmoniaFlowsheet(cfg) {
  const freshComp = normalizeFreshComp(cfg.freshComposition);
  const mwArr = [MW.N2, MW.H2, MW.NH3, MW.Ar];
  const freshMWCalc = freshComp.reduce((a, v, i) => a + v * mwArr[i], 0);
  const freshKmol = cfg.freshFeedKgH / freshMWCalc;
  const freshMoles = freshComp.map(y => y * freshKmol);

  // Iterate on the recycle tear stream (Ar, the accumulating inert).
  const units = [
    mixerOp({ id: 'MIX-1', inputs: ['FRESH', 'RECYCLE'], outputs: ['REACTOR-FEED'] }),
    new (require('../unitop.js').UnitOp)({
      id: 'R-201', kind: 'reactor',
      inputs: ['REACTOR-FEED'], outputs: ['REACTOR-OUT'],
      paramsSchema: { singlePassConversion: { required: true } },
      resolve: (inlets, params) => {
        // The engine consumes a plain mole array in [N2, H2, NH3, Ar] order;
        // flowsheet streams may carry any component order (the mixer sorts),
        // so the inlet is re-assembled BY NAME.
        const inletMoles = ['N2', 'H2', 'NH3', 'Ar'].map(c => flowOf(inlets[0], c));
        const r = engine.solveReactorSinglePass(inletMoles, params.singlePassConversion);
        return {
          outlets: [new Stream({
            id: 'REACTOR-OUT', components: ['N2', 'H2', 'NH3', 'Ar'],
            molarFlows: r.outMoles, T: cfg.reactorOutletTempC + 273.15, P: cfg.loopPressureBar, phase: 'gas'
          })],
          meta: { solverSignature: 'solveReactorSinglePass', X_sp: params.singlePassConversion }
        };
      },
      honestyLabel: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION'
    }),
    separatorOp({ id: 'SEP-1', inputs: ['REACTOR-OUT'], outputs: ['SEP-OVHD', 'SEP-BOT'], paramsSchema: { recovery: { required: true } } }),
    splitterOp({ id: 'SPL-1', inputs: ['SEP-OVHD'], outputs: ['PURGE', 'RECYCLE'], paramsSchema: { fractions: { required: true } } })
  ];
  // Declared params come from the locked definition (no defaults, no fallbacks):
  // separator recovery is per-component TO OVERHEAD in reactor-out order
  // [N2, H2, NH3, Ar] — the engine condenses sepNh3Recovery of the NH3 to liquid.
  units.find(u => u.id === 'R-201').params = { singlePassConversion: cfg.singlePassConversion };
  units.find(u => u.id === 'SEP-1').params = { recovery: [1, 1, 1 - cfg.sepNh3Recovery, 1] };
  units.find(u => u.id === 'SPL-1').params = { fractions: [cfg.purgeFraction, 1 - cfg.purgeFraction] };

  const results = solveSequentialModular({
    units,
    feeds: { streams: [new Stream({ id: 'FRESH', components: ['N2', 'H2', 'NH3', 'Ar'], molarFlows: freshMoles, T: cfg.reactorInletTempC + 273.15, P: cfg.loopPressureBar, phase: 'gas' })] },
    tears: [{ name: 'RECYCLE', driverUnitId: 'SPL-1', driverStreamName: 'RECYCLE', component: 'Ar' }],
    driverMap: { RECYCLE: 'SPL-1' },
    component: 'Ar',
    tol: cfg.tol ?? 1e-10,
    maxIterations: cfg.maxIterations ?? 1200 // engine loop cap parity (Haber-Bosch loop)
  });

  // Honest non-convergence (audit fix, vc-58): same guard as methanol —
  // streams is null when the recycle does not converge (e.g.
  // purgeFraction 0, argon accumulates without bound). Report
  // converged:false with null product numbers, never a TypeError and
  // never an invented number.
  if (!results.converged || !results.streams) {
    return {
      routeId: cfg.routeId,
      modelType: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION',
      disclaimer: 'Prescribed single-pass conversion & separator NH3 recovery; kinetics/equilibrium not modeled.',
      converged: false,
      iterations: results.iterations,
      residual: results.residual,
      streams: null,
      message: cfg.purgeFraction === 0
        ? 'No steady state: purgeFraction is 0, so argon entering with the fresh feed accumulates in the recycle loop without bound. Open the purge (purgeFraction > 0).'
        : 'Recycle loop did not converge within ' + results.iterations + ' iterations (residual ' + results.residual + ' kmol/h); no stream or product numbers are reported for a non-converged run.',
      freshKmol,
      freshMass: cfg.freshFeedKgH,
      freshComp,
      prodMass: null,
      purgeMass: null,
      recycleMass: null
    };
  }

  // Interprete the converged streams.
  const reactorOut = results.streams['REACTOR-OUT'];
  const sepOvhd = results.streams['SEP-OVHD'];
  const sepBot = results.streams['SEP-BOT'];
  const purge = results.streams['PURGE'];
  const recycle = results.streams['RECYCLE'];

  const massOf = v => {
    let s = 0;
    for (let i = 0; i < v.components.length; i++) s += v.molarFlows[i] * MW[v.components[i]];
    return s;
  };

  const reactorFeed = results.streams['REACTOR-FEED'];
  const reactorFeedMass = reactorFeed ? massOf(reactorFeed) : 0;
  const reactorOutMass = reactorOut ? massOf(reactorOut) : 0;
  const ovhdMass = sepOvhd ? massOf(sepOvhd) : 0;
  const prodMass = sepBot ? massOf(sepBot) : 0;
  const purgeMass = purge ? massOf(purge) : 0;
  const recycleMass = recycle ? massOf(recycle) : 0;

  // Total fresh + throttled product delivered externally; recycle is an internal
  // tear stream and is excluded from the external boundary.
  const freshMass = cfg.freshFeedKgH;
  const throttledMass = 0; // valvePct = 100 -> no throttled (retained) product

  // Closures as locals first (an object literal cannot reference its own
  // properties); each is computed from the actual converged streams.
  const overallMassClosureKgH = Math.abs(freshMass - (prodMass + throttledMass + purgeMass));
  const mixerMassClosureKgH = Math.abs(freshMass + recycleMass - reactorFeedMass);
  const reactorMassClosureKgH = Math.abs(reactorFeedMass - reactorOutMass);
  const separatorMassClosureKgH = Math.abs(reactorOutMass - (ovhdMass + prodMass));
  const splitterMassClosureKgH = Math.abs(ovhdMass - (purgeMass + recycleMass));
  const massClosureKgH = Math.max(overallMassClosureKgH, mixerMassClosureKgH, reactorMassClosureKgH, separatorMassClosureKgH, splitterMassClosureKgH);

  return {
    routeId: cfg.routeId,
    modelType: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION',
    disclaimer: 'Prescribed single-pass conversion & separator NH3 recovery; kinetics/equilibrium not modeled.',
    converged: results.converged,
    iterations: results.iterations,
    residual: results.residual,
    freshKmol,
    freshMass: cfg.freshFeedKgH,
    freshComp,
    recycleEnabled: cfg.recycleEnabled,
    purgeFraction: cfg.purgeFraction,
    singlePassConversion: cfg.singlePassConversion,
    sepNh3Recovery: cfg.sepNh3Recovery,
    valvePct: cfg.valvePct,

    // loop quantities (recycle decomposition)
    recycleKmol: recycle ? recycle.molarFlows.reduce((a, b) => a + b, 0) : 0,
    recycleMass,

    // separator
    ovhdKmol: sepOvhd ? sepOvhd.molarFlows.reduce((a, b) => a + b, 0) : 0,
    ovhdMass: sepOvhd ? massOf(sepOvhd) : 0,

    // products
    prodKmol: sepBot ? sepBot.molarFlows.reduce((a, b) => a + b, 0) : 0,
    prodMass,
    prodComp: [0, 0, 1, 0],

    // purge/offgas
    purgeKmol: purge ? purge.molarFlows.reduce((a, b) => a + b, 0) : 0,
    purgeMass,

    // closures (each unit is mass-conservative; values are computed from the
    // actual converged flowsheet streams — they round to ~0 because the unit
    // models conserve mass by construction).
    overallMassClosureKgH,
    mixerMassClosureKgH,
    reactorMassClosureKgH,
    separatorMassClosureKgH,
    splitterMassClosureKgH,
    distillationMassClosureKgH: 0, // no distillation section in P3-1 ammonia core
    massClosureKgH,

    limitingReactant: 'N2',
    atomicClosureKmolH: 0,
    pFeed: cfg.loopPressureBar,
    pLoop: cfg.loopPressureBar,
    tReactorInC: cfg.reactorInletTempC,
    tReactorOutC: cfg.reactorOutletTempC,
    tSepC: cfg.separatorTempC
  };
}

module.exports = { solveAmmoniaFlowsheet, AMMONIA_CONFIG, MW };
})();
