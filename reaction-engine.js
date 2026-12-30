/* NIRA Chemicals V10 — Stage 2B-1 Standalone Reaction & Ammonia (Haber-Bosch) Calculation Engine
 * Pure UMD/CommonJS + browser module (`NiraReactionEngine`) with zero global S dependencies.
 *
 * SCIENTIFIC SCOPE & HONESTY DISCLOSURE:
 * - Implements a prescribed-conversion steady-state stoichiometric material, component, recycle-purge,
 *   and standard reaction enthalpy balance for Ammonia Synthesis: N2(g) + 3 H2(g) <-> 2 NH3(g) (+ inerts Ar/CH4).
 * - Clearly labeled as a SIMPLIFIED STEADY-STATE ENGINEERING MODEL (prescribed single-pass conversion X_sp
 *   and separator NH3 recovery fraction), NOT a predictive catalyst kinetics, chemical equilibrium, or
 *   real-gas EOS plant digital twin.
 *
 * THERMOCHEMICAL & PHYSICAL PROPERTY SOURCES:
 * - IUPAC Atomic Weights (2021) / NIST Chemistry WebBook (SRD 69):
 *   MW_N2  = 28.0134 kg/kmol, Cp_ig(298-700K avg) = 29.5 kJ/(kmol·K), dHf_298 = 0.0 kJ/mol
 *   MW_H2  =  2.01588 kg/kmol, Cp_ig(298-700K avg) = 29.1 kJ/(kmol·K), dHf_298 = 0.0 kJ/mol
 *   MW_NH3 = 17.03052 kg/kmol, Cp_ig(298-700K avg) = 42.0 kJ/(kmol·K), dHf_298(g) = -45.94 kJ/mol (-45,940 kJ/kmol)
 *   MW_Ar  = 39.9480 kg/kmol, Cp_ig(298-700K avg) = 20.786 kJ/(kmol·K), dHf_298 = 0.0 kJ/mol
 * - Standard reaction enthalpy at 298.15 K (1 bar, ideal gas) per kmol of N2 reacted (extent xi):
 *   N2(g) + 3 H2(g) -> 2 NH3(g):  dH_rxn_298 = 2 * (-45,940) = -91,880 kJ/kmol_N2 (-45,940 kJ/kmol_NH3 formed).
 */
(function(root, factory){
  const api = factory();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NiraReactionEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const num = (v, d = 2) => Number.isFinite(+v) ? (+v).toFixed(d) : '—';

  const HABER_BOSCH_CONSTANTS = Object.freeze({
    SPECIES: Object.freeze(['N2', 'H2', 'NH3', 'Ar']),
    // IUPAC / NIST molecular weights (kg/kmol)
    MW: Object.freeze({
      N2: 28.0134,
      H2: 2.01588,
      NH3: 17.03052,
      Ar: 39.948
    }),
    // Stoichiometric coefficients nu_i for N2 + 3 H2 -> 2 NH3 (0 for inert Ar)
    NU: Object.freeze({
      N2: -1,
      H2: -3,
      NH3: +2,
      Ar: 0
    }),
    // Mean ideal-gas molar heat capacities Cp_ig [kJ/(kmol·K)] over 300–750 K (NIST SRD 69 engineering approximation)
    CP_MOLAR_KJ_KMOL_K: Object.freeze({
      N2: 29.50,
      H2: 29.10,
      NH3: 42.00,
      Ar: 20.786
    }),
    // Standard enthalpy of reaction at 298.15 K, 1 bar(a) [kJ per kmol of reaction extent xi (1 kmol N2 reacted)]
    // Source: NIST WebBook dHf°(NH3, g, 298.15K) = -45.94 kJ/mol => 2 * (-45,940) = -91,880 kJ/kmol_extent
    DH_RXN_298_KJ_PER_KMOL_EXTENT: -91880.0,
    T_REF_C: 25.0,
    T_REF_K: 298.15,
    MODEL_CLASSIFICATION: 'SIMPLIFIED STEADY-STATE ENGINEERING MODEL (PRESCRIBED CONVERSION)',
    MODEL_DISCLAIMER: 'Prescribed single-pass conversion & separator split model. Does not predict catalyst kinetics, chemical equilibrium conversion, or real-gas fugacity/compressor polytropic behavior.'
  });

  /**
   * Normalize mole fractions for [N2, H2, NH3, Ar] and compute mixture molecular weight & molar Cp.
   */
  function normalizeComposition(compInput){
    const raw = [
      Math.max(0, Number(compInput?.N2 ?? compInput?.[0] ?? 0.2475)),
      Math.max(0, Number(compInput?.H2 ?? compInput?.[1] ?? 0.7425)),
      Math.max(0, Number(compInput?.NH3 ?? compInput?.[2] ?? 0.0)),
      Math.max(0, Number(compInput?.Ar ?? compInput?.[3] ?? 0.0100))
    ];
    const sum = raw.reduce((a, b) => a + b, 0);
    const y = sum > 1e-15 ? raw.map(v => v / sum) : [0.25, 0.75, 0, 0];
    const mwArr = [HABER_BOSCH_CONSTANTS.MW.N2, HABER_BOSCH_CONSTANTS.MW.H2, HABER_BOSCH_CONSTANTS.MW.NH3, HABER_BOSCH_CONSTANTS.MW.Ar];
    const cpArr = [HABER_BOSCH_CONSTANTS.CP_MOLAR_KJ_KMOL_K.N2, HABER_BOSCH_CONSTANTS.CP_MOLAR_KJ_KMOL_K.H2, HABER_BOSCH_CONSTANTS.CP_MOLAR_KJ_KMOL_K.NH3, HABER_BOSCH_CONSTANTS.CP_MOLAR_KJ_KMOL_K.Ar];
    const mixMW = y.reduce((a, v, i) => a + v * mwArr[i], 0);
    const mixCp = y.reduce((a, v, i) => a + v * cpArr[i], 0);
    return { y, mixMW, mixCp };
  }

  /**
   * Identify limiting reactant for N2 + 3 H2 -> 2 NH3 given molar flows [n_N2, n_H2, n_NH3, n_Ar] (kmol/h).
   */
  function identifyLimitingReactant(molarFlows){
    const nN2 = Math.max(0, Number(molarFlows[0]) || 0);
    const nH2 = Math.max(0, Number(molarFlows[1]) || 0);
    const maxExtentFromN2 = nN2 / 1.0;
    const maxExtentFromH2 = nH2 / 3.0;
    const ratioH2toN2 = nN2 > 1e-15 ? (nH2 / nN2) : (nH2 > 0 ? Infinity : 0);
    let limiting = 'STEADY_STOICHIOMETRIC';
    if(Math.abs(maxExtentFromN2 - maxExtentFromH2) <= 1e-9 * Math.max(1, maxExtentFromN2, maxExtentFromH2)){
      limiting = 'STOICHIOMETRIC (H2:N2 = 3:1)';
    }else if(maxExtentFromH2 < maxExtentFromN2){
      limiting = 'H2';
    }else{
      limiting = 'N2';
    }
    const maxExtentKmolH = Math.min(maxExtentFromN2, maxExtentFromH2);
    return {
      limitingReactant: limiting,
      maxExtentKmolH,
      maxExtentFromN2,
      maxExtentFromH2,
      ratioH2toN2
    };
  }

  /**
   * Solve single-pass stoichiometric reactor for N2 + 3 H2 -> 2 NH3 given inlet molar flows [N2, H2, NH3, Ar] (kmol/h)
   * and prescribed single-pass fractional conversion X_sp (0..1) of the limiting reactant.
   */
  function solveReactorSinglePass(inletMoles, singlePassConversion){
    const xSp = clamp(Number(singlePassConversion) || 0, 0, 0.9999);
    const lim = identifyLimitingReactant(inletMoles);
    const extentKmolH = lim.maxExtentKmolH * xSp; // xi [kmol N2 reacted / h]
    const outMoles = [
      Math.max(0, inletMoles[0] - 1.0 * extentKmolH),
      Math.max(0, inletMoles[1] - 3.0 * extentKmolH),
      Math.max(0, inletMoles[2] + 2.0 * extentKmolH),
      Math.max(0, inletMoles[3])
    ];
    const mwArr = [HABER_BOSCH_CONSTANTS.MW.N2, HABER_BOSCH_CONSTANTS.MW.H2, HABER_BOSCH_CONSTANTS.MW.NH3, HABER_BOSCH_CONSTANTS.MW.Ar];
    const inMass = inletMoles.reduce((a, n, i) => a + n * mwArr[i], 0);
    const outMass = outMoles.reduce((a, n, i) => a + n * mwArr[i], 0);
    const inTotalKmol = inletMoles.reduce((a, b) => a + b, 0);
    const outTotalKmol = outMoles.reduce((a, b) => a + b, 0);
    const outComp = outTotalKmol > 1e-15 ? outMoles.map(n => n / outTotalKmol) : [0, 0, 0, 0];
    return {
      inletMoles,
      outMoles,
      outComp,
      inTotalKmol,
      outTotalKmol,
      inMass,
      outMass,
      massClosureKgH: inMass - outMass,
      extentKmolH,
      singlePassConversion: xSp,
      ...lim
    };
  }

  /**
   * Solve steady-state Haber-Bosch Ammonia Synthesis process (single-pass or recycle loop with purge).
   *
   * @param {Object} cfg
   * @param {number} [cfg.freshFeedMassKgH=220] - Fresh makeup syngas mass flow (kg/h) if feedMode !== 'target'
   * @param {string} [cfg.feedMode='feed'] - 'feed' (fixed fresh feed) or 'target' (scale fresh feed to meet targetKgH)
   * @param {number} [cfg.targetKgH=180] - Target NH3 product mass flow (kg/h) when feedMode === 'target'
   * @param {Object|Array} [cfg.freshComp] - Fresh syngas mole fractions {N2, H2, NH3, Ar} (default 24.75% N2, 74.25% H2, 0% NH3, 1.0% Ar)
   * @param {number} [cfg.singlePassConversion=0.22] - Prescribed single-pass fractional conversion (0.02..0.95, typical industrial 15-30%)
   * @param {number} [cfg.sepNh3Recovery=0.97] - Fraction of reactor-outlet NH3 condensed/recovered in V-201 separator (0.10..0.999)
   * @param {boolean} [cfg.recycleEnabled=true] - Whether unreacted overhead gas is recycled to R-201 converter
   * @param {number} [cfg.purgeFraction=0.05] - Fraction of separator overhead gas vented to purge (0.005..1.0 when recycleEnabled)
   * @param {number} [cfg.feedTempC=25] - Fresh makeup gas temperature (°C)
   * @param {number} [cfg.reactorInletTempC=400] - Converter R-201 inlet temperature (°C)
   * @param {number} [cfg.reactorOutletTempC=450] - Converter R-201 outlet temperature (°C)
   * @param {number} [cfg.separatorTempC=-10] - Refrigerated separator V-201 temperature (°C)
   * @param {number} [cfg.loopPressureBar=150] - Synthesis loop operating pressure (bar(a), typical 100-250 bar)
   * @param {number} [cfg.dpReactorBar=2.5] - Converter R-201 pressure drop (bar)
   * @param {number} [cfg.dpCoolerBar=1.0] - WHB/Condenser E-201 pressure drop (bar)
   * @param {number} [cfg.dpSeparatorBar=0.5] - Separator V-201 pressure drop (bar)
   * @param {number} [cfg.valvePct=100] - Product delivery control valve opening % (0..100)
   */
  function solveAmmoniaHaberBosch(cfg = {}){
    const mwArr = [
      HABER_BOSCH_CONSTANTS.MW.N2,
      HABER_BOSCH_CONSTANTS.MW.H2,
      HABER_BOSCH_CONSTANTS.MW.NH3,
      HABER_BOSCH_CONSTANTS.MW.Ar
    ];
    const cpArr = [
      HABER_BOSCH_CONSTANTS.CP_MOLAR_KJ_KMOL_K.N2,
      HABER_BOSCH_CONSTANTS.CP_MOLAR_KJ_KMOL_K.H2,
      HABER_BOSCH_CONSTANTS.CP_MOLAR_KJ_KMOL_K.NH3,
      HABER_BOSCH_CONSTANTS.CP_MOLAR_KJ_KMOL_K.Ar
    ];

    const normFresh = normalizeComposition(cfg.freshComp);
    const yFresh = normFresh.y;
    const freshMW = normFresh.mixMW;

    const xSp = clamp(Number(cfg.singlePassConversion ?? 0.22), 0.01, 0.95);
    const sepRec = clamp(Number(cfg.sepNh3Recovery ?? 0.97), 0.10, 1.0);
    const recycleEnabled = cfg.recycleEnabled !== undefined ? Boolean(cfg.recycleEnabled) : true;
    // If recycle is disabled, 100% of separator overhead goes to offgas/purge (purgeFraction = 1.0).
    // IMPORTANT (S2B1-FIX 1): Never silently clamp 0% purge to 0.2% when inerts are present.
    const rawPurge = Number(cfg.purgeFraction ?? 0.05);
    const purgeFrac = recycleEnabled ? clamp(Number.isFinite(rawPurge) ? rawPurge : 0, 0, 1.0) : 1.0;
    const vOpen = clamp(Number(cfg.valvePct ?? 100) / 100, 0, 1);

    const mode = cfg.feedMode === 'target' ? 'target' : 'feed';
    const targetKgH = clamp(Number(cfg.targetKgH ?? 180), 0, 1e8);
    let freshFeedMassKgH = Math.max(0, Number(cfg.freshFeedMassKgH ?? 220) || 0);
    const hasActiveDemand = mode === 'target' ? (targetKgH > 1e-9 && vOpen > 1e-9) : (freshFeedMassKgH > 1e-9);
    const zeroPurgeWithInerts = Boolean(recycleEnabled && (!Number.isFinite(rawPurge) || rawPurge <= 0) && yFresh[3] > 0 && hasActiveDemand);

    // Operating pressures (bar(a))
    const pAtm = 1.013;
    const pFeed = clamp(Number(cfg.feedPressureBar ?? 30.0), 1.0, 300.0);
    const pLoop = clamp(Number(cfg.loopPressureBar ?? 150.0), Math.max(20.0, pFeed), 350.0);
    const dpReactor = clamp(Number(cfg.dpReactorBar ?? 2.5), 0, 20.0);
    const dpCooler = clamp(Number(cfg.dpCoolerBar ?? 1.0), 0, 15.0);
    const dpSep = clamp(Number(cfg.dpSeparatorBar ?? 0.5), 0, 10.0);
    const dpTotal = dpReactor + dpCooler + dpSep;
    const pReactorOut = Math.max(pAtm, pLoop - dpReactor);
    const pCoolerOut = Math.max(pAtm, pReactorOut - dpCooler);
    const pSepOut = Math.max(pAtm, pCoolerOut - dpSep);

    // Operating temperatures (°C) & Energy Balance (Reference state: elements at 25°C, 1 bar ideal gas)
    const tFeedC = clamp(Number(cfg.feedTempC ?? 25.0), -40, 200);
    const tReactorInC = clamp(Number(cfg.reactorInletTempC ?? 400.0), -40, 600);
    const tReactorOutC = clamp(Number(cfg.reactorOutletTempC ?? 450.0), -40, 650);
    const tSepC = clamp(Number(cfg.separatorTempC ?? -10.0), -50, 60);
    const tRefC = HABER_BOSCH_CONSTANTS.T_REF_C;

    if(zeroPurgeWithInerts){
      const rejectionReason = 'Invalid / non-convergent operating condition: Recycle = ON with non-zero inert Ar and Purge = 0% causes unbounded inert accumulation in the synthesis loop (no physical steady state exists). Increase purge fraction (> 0%), disable recycle, or remove feed inerts.';
      return {
        modelType: HABER_BOSCH_CONSTANTS.MODEL_CLASSIFICATION,
        disclaimer: HABER_BOSCH_CONSTANTS.MODEL_DISCLAIMER,
        species: HABER_BOSCH_CONSTANTS.SPECIES,
        converged: false,
        invalidOperatingCondition: true,
        rejectionReason,
        iterations: 0,
        recycleResidual: Number.POSITIVE_INFINITY,
        recycleEnabled,
        purgeFraction: 0,
        singlePassConversion: xSp,
        overallN2Conversion: null,
        sepNh3Recovery: sepRec,
        sepRecovery: sepRec,
        valvePct: vOpen * 100,
        valveFactor: vOpen,
        valveThrottled: vOpen < 1,
        limitingReactant: yFresh[0] > 1e-15 && (yFresh[1] / yFresh[0]) < 3.0 - 1e-9 ? 'H2' : 'N2',
        ratioH2toN2Fresh: yFresh[0] > 1e-15 ? (yFresh[1] / yFresh[0]) : 0,
        ratioH2toN2ReactorIn: null,
        extentKmolH: null,
        freshKmol: null,
        freshMass: null,
        freshMW,
        freshMoles: null,
        freshComp: yFresh,
        recycleKmol: null,
        recycleMass: null,
        recycleMoles: null,
        recycleComp: null,
        overheadKmol: null,
        overheadMass: null,
        overheadComp: null,
        reactorInKmol: null,
        reactorInMass: null,
        reactorInMoles: null,
        reactorInComp: null,
        reactorOutKmol: null,
        reactorOutMass: null,
        reactorOutMoles: null,
        reactorOutComp: null,
        prodKmol: null,
        prodMass: null,
        prodMW: HABER_BOSCH_CONSTANTS.MW.NH3,
        prodMoles: null,
        prodComp: null,
        purgeKmol: null,
        purgeMass: null,
        purgeMoles: null,
        purgeComp: null,
        overallMassClosureKgH: null,
        massClosureKgH: null,
        reactorMassClosureKgH: null,
        atomicClosureKmolH: null,
        atomicClosure: null,
        pFeed,
        pLoop,
        pReactorOut,
        pCoolerOut,
        pSepOut,
        dpReactor,
        dpCooler,
        dpSep,
        dpTotal,
        tFeedC,
        tReactorInC,
        tReactorOutC,
        tSepC,
        reactionHeatReleaseStdKw: null,
        hSensReactorInKw: null,
        hSensReactorOutKw: null,
        reactorCoolingDutyKw: null,
        reactorNetDutyKw: null,
        whbCondenserDutyKw: null,
        reactorEnergyClosureKw: null,
        energyClosureKw: null,
        cwFlowKgH: null,
        rangeWarnings: [rejectionReason]
      };
    }

    // Solve unit loop for 1 kmol/h of fresh feed first via damped successive substitution + analytical check
    // Because N2/H2 stoichiometry can switch limiting reactant if off-ratio, iterative tear-stream convergence
    // handles arbitrary H2:N2 ratios accurately while guaranteeing non-negative species flows.
    function solveLoopForFreshKmol(freshTotalKmol){
      const freshMoles = yFresh.map(y => freshTotalKmol * y);
      let recycleMoles = [0, 0, 0, 0];
      let converged = true;
      let iterations = 0;
      let maxRelDiff = 0;
      const maxIter = recycleEnabled && purgeFrac < 1.0 ? 1200 : 1;
      const tol = 1e-13;

      let reactorRes = null;
      let sepLiquidMoles = [0, 0, 0, 0];
      let sepVaporMoles = [0, 0, 0, 0];
      let purgeMoles = [0, 0, 0, 0];

      for(let iter = 1; iter <= maxIter; iter++){
        iterations = iter;
        const mixedInlet = freshMoles.map((f, i) => f + recycleMoles[i]);
        reactorRes = solveReactorSinglePass(mixedInlet, xSp);
        const rOut = reactorRes.outMoles;

        // V-201 Separator: condenses sepRec fraction of NH3; N2, H2, Ar remain in vapor phase
        sepLiquidMoles = [0, 0, rOut[2] * sepRec, 0];
        sepVaporMoles = [rOut[0], rOut[1], rOut[2] * (1 - sepRec), rOut[3]];

        purgeMoles = sepVaporMoles.map(n => n * purgeFrac);
        const nextRecycle = sepVaporMoles.map(n => n * (1 - purgeFrac));

        maxRelDiff = 0;
        for(let i = 0; i < 4; i++){
          const scale = Math.max(1e-12, Math.abs(nextRecycle[i]), Math.abs(recycleMoles[i]));
          const diff = Math.abs(nextRecycle[i] - recycleMoles[i]) / scale;
          if(diff > maxRelDiff) maxRelDiff = diff;
        }
        recycleMoles = nextRecycle;
        if(maxRelDiff <= tol) break;
      }
      if(maxIter > 1 && maxRelDiff > 1e-6) converged = false;

      return {
        freshTotalKmol,
        freshMoles,
        recycleMoles,
        reactorRes,
        sepLiquidMoles,
        sepVaporMoles,
        purgeMoles,
        converged,
        iterations,
        recycleResidual: maxRelDiff
      };
    }

    if(mode === 'target'){
      // Probe 1 kmol/h fresh feed to determine yield of liquid NH3 per kmol fresh feed
      const unitRun = solveLoopForFreshKmol(1.0);
      const unitProdKg = unitRun.sepLiquidMoles[2] * HABER_BOSCH_CONSTANTS.MW.NH3;
      if(unitRun.converged && unitProdKg > 1e-12 && vOpen > 1e-9){
        const reqFreshKmol = targetKgH / unitProdKg;
        freshFeedMassKgH = reqFreshKmol * freshMW;
      }else{
        freshFeedMassKgH = 0;
      }
    }

    const freshKmol = freshMW > 1e-15 ? (freshFeedMassKgH / freshMW) : 0;
    const loop = solveLoopForFreshKmol(freshKmol);

    if(!loop.converged){
      const nonConvReason = `Recycle loop did not converge within ${loop.iterations} iterations (residual = ${loop.recycleResidual.toExponential(2)}). Increase purge fraction or single-pass conversion to reach a valid steady state.`;
      return {
        modelType: HABER_BOSCH_CONSTANTS.MODEL_CLASSIFICATION,
        disclaimer: HABER_BOSCH_CONSTANTS.MODEL_DISCLAIMER,
        species: HABER_BOSCH_CONSTANTS.SPECIES,
        converged: false,
        invalidOperatingCondition: true,
        rejectionReason: nonConvReason,
        iterations: loop.iterations,
        recycleResidual: loop.recycleResidual,
        recycleEnabled,
        purgeFraction: purgeFrac,
        singlePassConversion: xSp,
        overallN2Conversion: null,
        sepNh3Recovery: sepRec,
        sepRecovery: sepRec,
        valvePct: vOpen * 100,
        valveFactor: vOpen,
        valveThrottled: vOpen < 1,
        limitingReactant: loop.reactorRes?.limitingReactant || 'N2',
        ratioH2toN2Fresh: yFresh[0] > 1e-15 ? (yFresh[1] / yFresh[0]) : 0,
        ratioH2toN2ReactorIn: null,
        extentKmolH: null,
        freshKmol: null,
        freshMass: null,
        freshMW,
        freshMoles: null,
        freshComp: yFresh,
        recycleKmol: null,
        recycleMass: null,
        recycleMoles: null,
        recycleComp: null,
        overheadKmol: null,
        overheadMass: null,
        overheadComp: null,
        reactorInKmol: null,
        reactorInMass: null,
        reactorInMoles: null,
        reactorInComp: null,
        reactorOutKmol: null,
        reactorOutMass: null,
        reactorOutMoles: null,
        reactorOutComp: null,
        prodKmol: null,
        prodMass: null,
        prodMW: HABER_BOSCH_CONSTANTS.MW.NH3,
        prodMoles: null,
        prodComp: null,
        purgeKmol: null,
        purgeMass: null,
        purgeMoles: null,
        purgeComp: null,
        overallMassClosureKgH: null,
        massClosureKgH: null,
        reactorMassClosureKgH: null,
        atomicClosureKmolH: null,
        atomicClosure: null,
        pFeed,
        pLoop,
        pReactorOut,
        pCoolerOut,
        pSepOut,
        dpReactor,
        dpCooler,
        dpSep,
        dpTotal,
        tFeedC,
        tReactorInC,
        tReactorOutC,
        tSepC,
        reactionHeatReleaseStdKw: null,
        hSensReactorInKw: null,
        hSensReactorOutKw: null,
        reactorCoolingDutyKw: null,
        reactorNetDutyKw: null,
        whbCondenserDutyKw: null,
        reactorEnergyClosureKw: null,
        energyClosureKw: null,
        cwFlowKgH: null,
        rangeWarnings: [nonConvReason]
      };
    }

    // Apply product delivery valve FCV-201 throttling: unthrottled liquid goes to product, throttled excess reports to purge/blowdown
    // so overall plant mass & atomic balance strictly closes at all valve openings (0..100%).
    const unthrottledProdMoles = loop.sepLiquidMoles.slice();
    const prodMoles = unthrottledProdMoles.map(n => n * vOpen);
    const throttledBypassMoles = unthrottledProdMoles.map(n => n * (1 - vOpen));
    const totalPurgeMoles = loop.purgeMoles.map((n, i) => n + throttledBypassMoles[i]);

    const massOf = moles => moles.reduce((a, n, i) => a + n * mwArr[i], 0);
    const kmolOf = moles => moles.reduce((a, b) => a + b, 0);
    const compOf = (moles, fallback) => {
      const tot = kmolOf(moles);
      return tot > 1e-15 ? moles.map(n => n / tot) : fallback;
    };

    const freshMass = massOf(loop.freshMoles);
    const recycleMass = massOf(loop.recycleMoles);
    const reactorInMass = massOf(loop.reactorRes.inletMoles);
    const reactorOutMass = massOf(loop.reactorRes.outMoles);
    const prodMass = massOf(prodMoles);
    const purgeMass = massOf(totalPurgeMoles);

    const overallMassClosureKgH = freshMass - prodMass - purgeMass;
    const reactorMassClosureKgH = reactorInMass - reactorOutMass;

    // Atomic element conservation check (N atoms, H atoms, Ar atoms in kmol-atoms/h)
    // Fresh inlet vs (Product + Total Purge)
    const nAtomsIn = 2 * loop.freshMoles[0] + 1 * loop.freshMoles[2];
    const nAtomsOut = 2 * (prodMoles[0] + totalPurgeMoles[0]) + 1 * (prodMoles[2] + totalPurgeMoles[2]);
    const hAtomsIn = 2 * loop.freshMoles[1] + 3 * loop.freshMoles[2];
    const hAtomsOut = 2 * (prodMoles[1] + totalPurgeMoles[1]) + 3 * (prodMoles[2] + totalPurgeMoles[2]);
    const arAtomsIn = loop.freshMoles[3];
    const arAtomsOut = prodMoles[3] + totalPurgeMoles[3];
    const atomicClosureKmolH = Math.abs(nAtomsIn - nAtomsOut) + Math.abs(hAtomsIn - hAtomsOut) + Math.abs(arAtomsIn - arAtomsOut);

    // Overall N2 conversion across the synthesis plant
    const overallN2Conversion = loop.freshMoles[0] > 1e-15
      ? clamp((loop.freshMoles[0] - totalPurgeMoles[0]) / loop.freshMoles[0], 0, 1)
      : 0;

    // Sensible enthalpy helper H_sens(moles, T_C) = sum(n_i * Cp_i) * (T_C - 25) / 3600 [kW]
    const sensibleKw = (moles, tempC) => {
      const heatCapRateKjPerHK = moles.reduce((a, n, i) => a + n * cpArr[i], 0);
      return heatCapRateKjPerHK * (tempC - tRefC) / 3600.0;
    };

    const extentKmolH = loop.reactorRes.extentKmolH;
    // Exothermic heat released by reaction at 298.15 K (positive = heat released in kW):
    // Q_rxn_std = -xi * dH_rxn_298 / 3600  (since dH_rxn_298 = -91,880 kJ/kmol, Q_rxn_std > 0)
    const reactionHeatReleaseStdKw = -extentKmolH * HABER_BOSCH_CONSTANTS.DH_RXN_298_KJ_PER_KMOL_EXTENT / 3600.0;

    // Converter R-201 First-Law Energy Balance:
    // H_out(T_out) - H_in(T_in) = dH_sens_out - dH_sens_in + xi * dH_rxn_298 = Q_reactor_net (kW added to reactor)
    // Heat removal required from R-201 to maintain prescribed T_reactor_out (positive = cooling duty removed, kW):
    const hSensReactorInKw = sensibleKw(loop.reactorRes.inletMoles, tReactorInC);
    const hSensReactorOutKw = sensibleKw(loop.reactorRes.outMoles, tReactorOutC);
    const reactorNetDutyKw = (hSensReactorOutKw - hSensReactorInKw) - reactionHeatReleaseStdKw;
    const reactorCoolingDutyKw = -reactorNetDutyKw; // positive when exothermic heat is removed

    // WHB & Condenser E-201 cooling duty (cooling reactor effluent from tReactorOutC to tSepC, sensible gas basis):
    const hSensAtSepKw = sensibleKw(loop.reactorRes.outMoles, tSepC);
    const whbCondenserDutyKw = Math.max(0, hSensReactorOutKw - hSensAtSepKw);

    // Reactor energy balance closure residual (kW):
    // (hSensReactorInKw + reactionHeatReleaseStdKw) - (hSensReactorOutKw + reactorCoolingDutyKw) === 0
    const reactorEnergyClosureKw = (hSensReactorInKw + reactionHeatReleaseStdKw) - (hSensReactorOutKw + reactorCoolingDutyKw);

    // Engineering advisories / warnings
    const rangeWarnings = [];
    if(Math.abs(loop.reactorRes.ratioH2toN2 - 3.0) > 0.25 && freshKmol > 1e-9){
      rangeWarnings.push(`Reactor inlet H₂:N₂ molar ratio is ${num(loop.reactorRes.ratioH2toN2, 2)} (stoichiometric optimum is 3.00); ${loop.reactorRes.limitingReactant} is limiting.`);
    }
    if(xSp > 0.35){
      rangeWarnings.push(`Prescribed single-pass conversion (${num(xSp * 100, 1)}%) exceeds typical industrial single-bed/multi-bed iron catalyst pass conversion (15–30%).`);
    }
    if(recycleEnabled && yFresh[3] > 0 && purgeFrac < 0.01){
      rangeWarnings.push(`Low purge fraction (${num(purgeFrac * 100, 2)}%) causes high inert Ar buildup in recycle loop (${num(compOf(loop.recycleMoles, [0,0,0,0])[3] * 100, 1)} mol% Ar).`);
    }
    if(tReactorOutC > 530){
      rangeWarnings.push(`Reactor outlet temperature (${num(tReactorOutC, 0)} °C) exceeds typical magnetite catalyst sintering limit (~530 °C).`);
    }

    const overheadKmol = kmolOf(loop.sepVaporMoles);
    const overheadMass = massOf(loop.sepVaporMoles);
    const overheadComp = compOf(loop.sepVaporMoles, [0, 0, 0, 0]);
    const cwFlowKgH = 3600.0 * Math.max(0, reactorCoolingDutyKw) / (4.184 * 10.0);

    return {
      modelType: HABER_BOSCH_CONSTANTS.MODEL_CLASSIFICATION,
      disclaimer: HABER_BOSCH_CONSTANTS.MODEL_DISCLAIMER,
      species: HABER_BOSCH_CONSTANTS.SPECIES,
      converged: true,
      invalidOperatingCondition: false,
      rejectionReason: null,
      iterations: loop.iterations,
      recycleResidual: loop.recycleResidual,
      recycleEnabled,
      purgeFraction: purgeFrac,
      singlePassConversion: xSp,
      overallN2Conversion,
      sepNh3Recovery: sepRec,
      sepRecovery: sepRec,
      valvePct: vOpen * 100,
      valveFactor: vOpen,
      valveThrottled: vOpen < 1,

      // Limiting reactant & extent
      limitingReactant: loop.reactorRes.limitingReactant,
      ratioH2toN2Fresh: yFresh[0] > 1e-15 ? (yFresh[1] / yFresh[0]) : 0,
      ratioH2toN2ReactorIn: loop.reactorRes.ratioH2toN2,
      extentKmolH,

      // Fresh Makeup Feed
      freshKmol,
      freshMass,
      freshMW,
      freshMoles: loop.freshMoles,
      freshComp: yFresh,

      // Recycle Stream
      recycleKmol: kmolOf(loop.recycleMoles),
      recycleMass,
      recycleMoles: loop.recycleMoles,
      recycleComp: compOf(loop.recycleMoles, [0, 0, 0, 0]),

      // Separator Overhead Stream
      overheadKmol,
      overheadMass,
      overheadComp,

      // Reactor R-201 Inlet & Outlet
      reactorInKmol: loop.reactorRes.inTotalKmol,
      reactorInMass,
      reactorInMoles: loop.reactorRes.inletMoles,
      reactorInComp: compOf(loop.reactorRes.inletMoles, yFresh),
      reactorOutKmol: loop.reactorRes.outTotalKmol,
      reactorOutMass,
      reactorOutMoles: loop.reactorRes.outMoles,
      reactorOutComp: loop.reactorRes.outComp,

      // Product Stream (Liquid NH3 after XV-201)
      prodKmol: kmolOf(prodMoles),
      prodMass,
      prodMW: HABER_BOSCH_CONSTANTS.MW.NH3,
      prodMoles,
      prodComp: compOf(prodMoles, [0, 0, 1, 0]),

      // Purge / Offgas Stream
      purgeKmol: kmolOf(totalPurgeMoles),
      purgeMass,
      purgeMoles: totalPurgeMoles,
      purgeComp: compOf(totalPurgeMoles, [0, 0, 0, 0]),

      // Closures
      overallMassClosureKgH,
      massClosureKgH: overallMassClosureKgH,
      reactorMassClosureKgH,
      atomicClosureKmolH,
      atomicClosure: {
        N: nAtomsIn - nAtomsOut,
        H: hAtomsIn - hAtomsOut,
        Ar: arAtomsIn - arAtomsOut
      },

      // Pressures & Temperatures
      pFeed,
      pLoop,
      pReactorOut,
      pCoolerOut,
      pSepOut,
      dpReactor,
      dpCooler,
      dpSep,
      dpTotal,
      tFeedC,
      tReactorInC,
      tReactorOutC,
      tSepC,

      // Reaction Enthalpy & Energy Balance (kW)
      reactionHeatReleaseStdKw,
      hSensReactorInKw,
      hSensReactorOutKw,
      reactorCoolingDutyKw,
      reactorNetDutyKw,
      whbCondenserDutyKw,
      reactorEnergyClosureKw,
      energyClosureKw: reactorEnergyClosureKw,
      cwFlowKgH,

      rangeWarnings
    };
  }

  let _hbBmCache = null;
  function validateHaberBoschBenchmark(){
    if(_hbBmCache) return _hbBmCache;
    // Reference Case 1: Single-Pass Stoichiometric Feed (100 kmol/h: 25 kmol/h N2, 75 kmol/h H2, 0 NH3, 0 Ar), X_sp = 20%
    // Exact analytical stoichiometry:
    //   xi = 25 * 0.20 = 5.0 kmol/h
    //   Out: N2 = 20.0, H2 = 60.0, NH3 = 10.0 kmol/h (Total = 90.0 kmol/h)
    //   Mass in = 25*28.0134 + 75*2.01588 = 700.335 + 151.191 = 851.526 kg/h
    //   NH3 formed = 10 * 17.03052 = 170.3052 kg/h
    //   Q_rxn_std (298.15K) = 5.0 * 91,880 / 3600 = 127.611111 kW
    const freshMW1 = 0.25 * 28.0134 + 0.75 * 2.01588; // 8.51526 kg/kmol
    const spCase = solveAmmoniaHaberBosch({
      freshFeedMassKgH: 100 * freshMW1,
      freshComp: { N2: 0.25, H2: 0.75, NH3: 0, Ar: 0 },
      singlePassConversion: 0.20,
      sepNh3Recovery: 1.0,
      recycleEnabled: false,
      reactorInletTempC: 25,
      reactorOutletTempC: 25
    });

    // Reference Case 2: Recycle Loop with Inert Argon (220 kg/h fresh feed: 24.75% N2, 74.25% H2, 1.0% Ar), X_sp = 22%, Purge = 5%
    const loopCase = solveAmmoniaHaberBosch({
      freshFeedMassKgH: 220,
      freshComp: { N2: 0.2475, H2: 0.7425, NH3: 0, Ar: 0.0100 },
      singlePassConversion: 0.22,
      sepNh3Recovery: 0.97,
      recycleEnabled: true,
      purgeFraction: 0.05,
      loopPressureBar: 150,
      reactorInletTempC: 400,
      reactorOutletTempC: 450,
      separatorTempC: -10
    });

    const pass =
      Math.abs(spCase.extentKmolH - 5.0) < 1e-9 &&
      Math.abs(spCase.reactorOutKmol - 90.0) < 1e-9 &&
      Math.abs(spCase.prodMass - 170.3052) < 1e-6 &&
      Math.abs(spCase.reactionHeatReleaseStdKw - 127.611111) < 1e-4 &&
      Math.abs(spCase.overallMassClosureKgH) < 1e-9 &&
      Math.abs(spCase.reactorEnergyClosureKw) < 1e-9 &&
      loopCase.converged === true &&
      loopCase.overallN2Conversion > loopCase.singlePassConversion &&
      Math.abs(loopCase.overallMassClosureKgH) < 1e-8 &&
      Math.abs(loopCase.atomicClosureKmolH) < 1e-8 &&
      Math.abs(loopCase.reactorEnergyClosureKw) < 1e-9;

    _hbBmCache = { pass, spCase, loopCase };
    return _hbBmCache;
  }

  const compositionTextNH3 = c => c
    ? `N₂ ${num(c[0]*100,1)}% · H₂ ${num(c[1]*100,1)}% · NH₃ ${num(c[2]*100,1)}% · Ar ${num(c[3]*100,1)}%`
    : '—';

  /**
   * Resolve stream properties for Ammonia Haber-Bosch synthesis loop topology.
   * When secondary feed node FEED-2 (N2+Ar makeup branch entering N2 / R-102) is present in the PFD topology,
   * upstream branch SRC -> N0 -> N1 -> N2 carries the H2 makeup component stream and FEED-2 -> N2 (S-015)
   * carries the N2 + Ar makeup component stream so that mixer/unit N2 (R-102) and all downstream units
   * satisfy exact total and species mass conservation without inventing or discarding material.
   * Upstream unit kinetics (F-101, R-101, R-102, A-101, W-101, E-101) are explicitly labeled NOT MODELED.
   */
  function resolveAmmoniaStreamValues(e, { nodes = [], hbResult = null } = {}){
    const hb = hbResult;
    if(!hb){
      return {
        flow: e.spec?.flow ?? null,
        temperature: e.spec?.temperature ?? null,
        pressure: e.spec?.pressure ?? null,
        comp: null,
        compText: e.spec?.composition || null,
        quality: e.spec ? 'USER SPECIFIED • NOT SOLVED' : 'UNSOLVED',
        source: e.spec?.source || 'No mathematical solver and no supplied stream specification'
      };
    }
    if(!hb.converged || hb.invalidOperatingCondition || !Array.isArray(hb.freshMoles)){
      return {
        flow: null,
        temperature: null,
        pressure: null,
        comp: null,
        compText: 'INVALID / NON-CONVERGENT (NO STEADY STATE)',
        quality: 'INVALID / NON-CONVERGENT • NO STEADY STATE',
        source: hb.rejectionReason || hb.rangeWarnings?.[0] || 'Non-convergent operating condition — steady-state solution does not exist'
      };
    }
    const src = nodes.find(x => x.id === e.from);
    const dst = nodes.find(x => x.id === e.to);
    const srcTag = src?.tag || '';
    const dstTag = dst?.tag || '';
    const kind = e.kind || 'process';
    const hasFeed2 = nodes.some(x => x.id === 'FEED2' || x.tag === 'FEED-2');

    let flow = hb.freshMass;
    let comp = hb.freshComp;
    let temperature = hb.tFeedC;
    let pressure = hb.pFeed;
    let quality = 'STAGE 2B-1 • SIMPLIFIED STEADY-STATE (PRESCRIBED CONVERSION)';

    if(kind === 'recycle'){
      flow = hb.recycleMass;
      comp = hb.recycleComp;
      temperature = hb.tSepC;
      pressure = hb.pSepOut;
    }else if(kind === 'waste' || kind === 'byproduct' || /^WASTE|PURGE|VENT/i.test(dstTag)){
      flow = hb.purgeMass;
      comp = hb.purgeComp;
      temperature = hb.tSepC;
      pressure = 1.013;
    }else if(e.from === 'FEED2' || srcTag === 'FEED-2'){
      // Secondary N2+Ar makeup stream entering node N2 (R-102 on a-gas): carries N2 + Ar portion of fresh makeup syngas
      const n2ArMass = hb.freshMoles[0] * HABER_BOSCH_CONSTANTS.MW.N2 + hb.freshMoles[3] * HABER_BOSCH_CONSTANTS.MW.Ar;
      const n2ArKmol = hb.freshMoles[0] + hb.freshMoles[3];
      flow = n2ArMass;
      comp = n2ArKmol > 1e-12 ? [hb.freshMoles[0]/n2ArKmol, 0, 0, hb.freshMoles[3]/n2ArKmol] : [1, 0, 0, 0];
      temperature = hb.tFeedC;
      pressure = hb.pFeed;
      quality = 'STAGE 2B-1 • N₂ + Ar MAKEUP COMPONENT BASIS (UPSTREAM KINETICS NOT MODELED)';
    }else if(hasFeed2 && ['SRC', 'N0', 'N1'].includes(e.from) && ['N0', 'N1', 'N2'].includes(e.to)){
      // Primary H2 makeup branch upstream of N2 (SRC -> F-101 -> R-101 -> R-102 on a-gas):
      // carries the H2 (+ any fresh NH3) portion of makeup syngas so S-003 + S-015 = S-004 at R-102 with exact mass & species closure.
      const h2Mass = hb.freshMoles[1] * HABER_BOSCH_CONSTANTS.MW.H2 + hb.freshMoles[2] * HABER_BOSCH_CONSTANTS.MW.NH3;
      const h2Kmol = hb.freshMoles[1] + hb.freshMoles[2];
      flow = h2Mass;
      comp = h2Kmol > 1e-12 ? [0, hb.freshMoles[1]/h2Kmol, hb.freshMoles[2]/h2Kmol, 0] : [0, 1, 0, 0];
      temperature = hb.tFeedC;
      pressure = hb.pFeed;
      quality = 'STAGE 2B-1 • H₂ MAKEUP COMPONENT BASIS (UPSTREAM KINETICS NOT MODELED)';
    }else if(srcTag === 'K-101' || dstTag === 'R-201'){
      // Mixed synthesis loop feed entering NH3 converter R-201 (Fresh Makeup + Recycle)
      flow = hb.reactorInMass;
      comp = hb.reactorInComp;
      temperature = hb.tReactorInC;
      pressure = hb.pLoop;
    }else if(srcTag === 'R-201' || dstTag === 'E-201'){
      // Converter R-201 hot effluent to WHB/Condenser E-201
      flow = hb.reactorOutMass;
      comp = hb.reactorOutComp;
      temperature = hb.tReactorOutC;
      pressure = hb.pReactorOut;
    }else if(srcTag === 'E-201' || dstTag === 'V-201'){
      // Chilled two-phase stream entering NH3 separator V-201
      flow = hb.reactorOutMass;
      comp = hb.reactorOutComp;
      temperature = hb.tSepC;
      pressure = hb.pCoolerOut;
    }else if(srcTag === 'V-201' || srcTag === 'TK-201' || srcTag === 'XV-201' || dst?.id === 'OUT' || dst?.type === 'product'){
      // Condensed liquid NH3 product stream
      flow = hb.prodMass;
      comp = hb.prodComp;
      temperature = hb.tSepC;
      pressure = hb.pSepOut;
    }else{
      // Combined makeup syngas stream downstream of N2 mixer and upstream of K-101 (e.g. R-102 -> A-101 -> K-101 on a-gas)
      flow = hb.freshMass;
      comp = hb.freshComp;
      temperature = hb.tFeedC;
      pressure = hb.pFeed;
      quality = 'STAGE 2B-1 • COMBINED MAKEUP SYNGAS BASIS (UPSTREAM KINETICS NOT MODELED)';
    }

    return {
      flow,
      temperature,
      pressure,
      comp,
      compText: compositionTextNH3(comp),
      quality,
      source: `${hb.modelType}: X_sp=${num(hb.singlePassConversion*100,1)}%, Sep Rec=${num(hb.sepNh3Recovery*100,1)}%, ${hb.recycleEnabled?`Recycle ON (Purge=${num(hb.purgeFraction*100,1)}%, Overall X_N2=${num(hb.overallN2Conversion*100,1)}%)`:'Single-Pass (Recycle OFF)'}`
    };
  }

  return Object.freeze({
    HABER_BOSCH_CONSTANTS,
    clamp,
    num,
    compositionTextNH3,
    normalizeComposition,
    identifyLimitingReactant,
    solveReactorSinglePass,
    solveAmmoniaHaberBosch,
    validateHaberBoschBenchmark,
    resolveAmmoniaStreamValues
  });
});
