/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/units/nitrogen.js
 *
 * Nitrogen (PSA / membrane) flowsheet wrapper (D3: Adopt). The engine file
 * calc-engine.js is READ-ONLY; this wrapper re-uses its monolithic
 * solveNitrogenCore as a single composite block:
 *
 *   Feed (air) in -> K-101 compressor (isentropic + mechanicalEfficiency) ->
 *   aftercooler/dryer -> PSA/Membrane separator (purity x recovery) ->
 *   Product N2 out + Waste stream out.
 *
 * Feed in -> product + waste out, duties pass-through (K-101 work, aftercooler
 * /intercooler duty, cooling-water flow). Model classification: SIMPLIFIED
 * STEADY-STATE (Stage 2A conservative): prescribed purity/recovery split; no
 * kinetic or equilibrium prediction.
 *
 * The composite block reproduces the locked benchmark (nitrogen: prodMass
 * 108.622953, wasteMass 111.3776, closure ~0) by delegating to
 * calc-engine.solveNitrogenCore (fixed cfg). No engine code is touched.
 */
(function () {
'use strict';


const engine = require('../../calc-engine.js');

// Locked nitrogen (n-psa / n-mem, 'assumed_N2_split' route) configuration.
// Matches the N2 benchmark audit (feedMassOverride 220, mode 'feed',
// target 100, purity 99.5, recovery 0.65, pressure 8.0, valve 100, 1 stage).
const { NITROGEN_CONFIG } = require('../definitions/nitrogen.js');

function solveNitrogenFlowsheet(cfg) {
  const c = cfg;
  const res = engine.solveNitrogenCore(c);

  // Distilled ledger mirrors Stage 2A structure.
  const ledger = {
    routeId: c.route?.id || c.routeId,
    compressor: { isenEff: c.isenEff, mechEff: c.mechEff, compStages: c.compStages },
    pressures: { pSuction: res.pSuction, pDisch: res.pDisch, pProduct: res.pProduct },
    temperatures: { tFeedC: res.tFeedC, tDischC: res.tDischC, tCooledC: res.tCooledC },
    duties: { workShaftKw: res.workShaftKw, coolerDutyKw: res.coolerDutyKw, cwFlowKgH: res.cwFlowKgH },
    dp: { dpFilter: res.dpFilter, dpCooler: res.dpCooler, dpSep: res.dpSep, dpValve: res.dpValve, dpTotal: res.dpTotal },
    rangeWarnings: res.rangeWarnings || []
  };

  return {
    routeId: c.route?.id || c.routeId,
    modelType: 'SIMPLIFIED STEADY-STATE',
    disclaimer:
      'Prescribed purity/recovery PSA/membrane split model (Stage 2A). No kinetics or equilibrium prediction.',
    converged: true,
    iterations: 1,
    residual: 0,

    freshKmol: res.feedKmol,
    freshComp: res.feedComp,
    freshMass: res.feedMass,
    airMW: res.airMW,

    prodKmol: res.prodKmol,
    prodComp: res.prodComp,
    prodMass: res.prodMass,
    prodMW: res.prodMW,

    wasteKmol: res.wasteKmol,
    wasteComp: res.wasteComp,
    wasteMass: res.wasteMass,

    closure: res.closure,
    molarClosure: res.molarClosure,

    limitingReactant: 'N2 (air)',

    // pass-through duties / ledger
    workShaftKw: res.workShaftKw,
    coolerDutyKw: res.coolerDutyKw,
    intercoolerDutyKw: res.intercoolerDutyKw,
    aftercoolerDutyKw: res.aftercoolerDutyKw,
    cwFlowKgH: res.cwFlowKgH,
    workIsenKw: res.workIsenKw,
    workGasKw: res.workGasKw,
    netStreamEnthalpyKw: res.netStreamEnthalpyKw,
    energyClosureKw: res.energyClosureKw,

    // Stage 2A ledger
    pFeed: res.pSuction,
    pLoop: res.pDisch,
    pProduct: res.pProduct,
    pWaste: res.pWaste,
    temperatureC: res.tFeedC,
    dischargeTemperatureC: res.tDischC,
    compStages: res.compStages,
    isenEfficiency: res.isenEff,
    mechEfficiency: res.mechEff,
    purgeFraction: 1 - res.effRecovery / c.recovery,

    // closures
    overallMassClosureKgH: Math.abs(res.feedMass - (res.prodMass + res.wasteMass)),
    mixerMassClosureKgH: 0, // single composite block — feed in, products out
    reactorMassClosureKgH: 0,
    separatorMassClosureKgH: 0,
    splitterMassClosureKgH: 0,
    distillationMassClosureKgH: 0,
    massClosureKgH: res.closure
  };
}

module.exports = { solveNitrogenFlowsheet, NITROGEN_CONFIG };
})();
