/**
 * NIRA Chemicals V10 — Stage 2B-2 Standalone Methanol Synthesis Calculation Engine
 *
 * MODEL CLASSIFICATION: SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION
 *
 * Implements a scientifically grounded, deterministic steady-state methanol synthesis
 * calculation engine covering both industrial reactions:
 *   Reaction 1 (CO Hydrogenation):   CO(g)  + 2 H2(g) ⇌ CH3OH(g)
 *   Reaction 2 (CO2 Hydrogenation):  CO2(g) + 3 H2(g) ⇌ CH3OH(g) + H2O(g)
 *
 * Scope & Capabilities:
 *   1. Dual-reaction stoichiometry (CO + 2H2 -> CH3OH and CO2 + 3H2 -> CH3OH + H2O).
 *   2. Feed composition normalization, stoichiometric module (SN = (y_H2 - y_CO2)/(y_CO + y_CO2)),
 *      and molar/mass flow conversions for conventional syngas (m-gas), e-methanol CO2+H2 (m-e),
 *      and biomass syngas (m-bio) routes.
 *   3. Limiting reactant identification (H2, CO, CO2, CARBON OXIDES (CO + CO2), or STOICHIOMETRIC).
 *   4. User-prescribed single-pass conversions (overall X_sp or independent X_CO and X_CO2)
 *      with automatic H2-availability bounding when H2 is limiting.
 *   5. Reactor outlet molar/mass composition and exact elemental (C, H, O, Inert) conservation.
 *   6. High-pressure separator (V-201) condensation split, recycle/purge tear-stream convergence
 *      with explicit zero-purge + inert rejection (never clamping 0% purge to 0.2%), and
 *      crude methanol distillation (C-301/C-302) methanol/water separation.
 *   7. NIST Chemistry WebBook (SRD 69) standard reaction enthalpy at 298.15 K (1 bar, ideal gas)
 *      strictly distinguished from prescribed-temperature sensible cooling duty.
 *   8. Strict input validation rejecting negative flows, invalid mole fractions, missing reactants,
 *      out-of-bounds conversions, and non-convergent zero-purge recycle states.
 *
 * Scientific & Engineering Limitations (Explicitly NOT MODELED):
 *   - Does NOT predict chemical equilibrium conversion K_eq(T, P) or Reverse Water-Gas Shift (RWGS) equilibrium.
 *   - Does NOT model Cu/ZnO/Al2O3 catalyst kinetics, LHHW rate laws, pore diffusion, or deactivation.
 *   - Does NOT model real-gas fugacity/compressibility (Soave-Redlich-Kwong / Peng-Robinson EOS).
 *   - Does NOT model tray-by-tray VLE distillation hydraulics, reflux ratio, or reboiler/condenser duties.
 *   - Does NOT model syngas/recycle compressor (K-101 / K-201) shaft work or upstream reformer/electrolyzer/gasifier kinetics.
 *
 * Pure UMD / CommonJS module — zero DOM or global S state dependencies.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NiraMethanolEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Load chemical reaction equilibrium module (Phase 2b-6)
  let eqModule = null;
  if (typeof require === 'function') {
    try {
      const path = require('path');
      eqModule = require(path.join(__dirname, 'thermo', 'equilibrium.js'));
    } catch (_) {
      try {
        eqModule = require('./thermo/equilibrium.js');
      } catch (__) {}
    }
  } else if (typeof globalThis !== 'undefined' && globalThis.NiraThermoEquilibrium) {
    eqModule = globalThis.NiraThermoEquilibrium;
  }

  /**
   * Thermochemical, stoichiometric, and operating-range constants for Stage 2B-2 Methanol Synthesis.
   *
   * Species index order in 6-element arrays:
   *   [0]: CO     (Carbon monoxide)
   *   [1]: CO2    (Carbon dioxide)
   *   [2]: H2     (Hydrogen)
   *   [3]: CH3OH  (Methanol)
   *   [4]: H2O    (Water)
   *   [5]: Inert  (Inert gas, e.g. N2/CH4 represented on N2 molecular weight basis)
   *
   * Reference sources:
   *   - Molecular weights: IUPAC Standard Atomic Weights (C = 12.011, H = 1.00794, O = 15.999, N = 14.0067)
   *     Chosen so exact atomic conservation holds:
   *       MW_CO    = 12.011 + 15.999           = 28.01000 kg/kmol
   *       MW_CO2   = 12.011 + 2 * 15.999       = 44.00900 kg/kmol
   *       MW_H2    = 2 * 1.00794               =  2.01588 kg/kmol
   *       MW_CH3OH = 12.011 + 4*1.00794+15.999 = 32.04176 kg/kmol
   *       MW_H2O   = 2 * 1.00794 + 15.999      = 18.01488 kg/kmol
   *       MW_Inert = 2 * 14.0067               = 28.01340 kg/kmol
   *     Exact stoichiometric mass check:
   *       Rxn 1: -28.01000 - 2*(2.01588) + 32.04176 = 0.000000 kg/kmol
   *       Rxn 2: -44.00900 - 3*(2.01588) + 32.04176 + 18.01488 = 0.000000 kg/kmol
   *   - Standard enthalpies of formation at 298.15 K, 1 bar (Ideal Gas):
   *       NIST Chemistry WebBook (SRD 69):
   *         dHf_298(CO, g)    = -110.53  kJ/mol = -110,530 kJ/kmol
   *         dHf_298(CO2, g)   = -393.51  kJ/mol = -393,510 kJ/kmol
   *         dHf_298(H2, g)    =    0.0   kJ/mol =        0 kJ/kmol
   *         dHf_298(CH3OH, g) = -200.94  kJ/mol = -200,940 kJ/kmol
   *         dHf_298(H2O, g)   = -241.826 kJ/mol = -241,826 kJ/kmol
   *       Reaction 1: CO(g) + 2 H2(g) -> CH3OH(g)
   *         dH_rxn1_298 = -200,940 - (-110,530) = -90,410 kJ/kmol CO (-90.41 kJ/mol)
   *       Reaction 2: CO2(g) + 3 H2(g) -> CH3OH(g) + H2O(g)
   *         dH_rxn2_298 = -200,940 + (-241,826) - (-393,510) = -49,256 kJ/kmol CO2 (-49.256 kJ/mol)
   */
  const METHANOL_CONSTANTS = Object.freeze({
    MODEL_TYPE: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION',
    MODEL_DISCLAIMER:
      'Simplified steady-state stoichiometric material and enthalpy balance using user-prescribed single-pass CO and CO2 conversions, separator condensation recovery, distillation methanol/water split, and recycle/purge ratio. Does NOT predict chemical equilibrium (K_eq), Reverse Water-Gas Shift (RWGS) equilibrium, Cu/ZnO/Al2O3 catalyst kinetics, real-gas fugacity, VLE tray hydraulics, or compressor shaft work.',
    MODEL_TYPE_EQUILIBRIUM: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED',
    MODEL_DISCLAIMER_EQUILIBRIUM:
      'Steady-state chemical reaction equilibrium limit modeled via Peng-Robinson fugacities (thermo/equilibrium.js). Cu/ZnO/Al2O3 catalyst kinetics, rate laws, pore diffusion, deactivation, and distillation tray VLE hydraulics remain unmodeled.',
    SPECIES: Object.freeze(['CO', 'CO2', 'H2', 'CH3OH', 'H2O', 'Inert']),
    MW: Object.freeze({
      CO: 28.01000,
      CO2: 44.00900,
      H2: 2.01588,
      CH3OH: 32.04176,
      H2O: 18.01488,
      Inert: 28.01340
    }),
    MW_ARRAY: Object.freeze([28.01000, 44.00900, 2.01588, 32.04176, 18.01488, 28.01340]),
    // Stoichiometric coefficients [CO, CO2, H2, CH3OH, H2O, Inert]
    NU_RXN1_CO: Object.freeze([-1, 0, -2, +1, 0, 0]),
    NU_RXN2_CO2: Object.freeze([0, -1, -3, +1, +1, 0]),
    // Standard Reference State: T_ref = 298.15 K (25.0 °C), P_ref = 1.0 bar (ideal gas)
    T_REF_K: 298.15,
    T_REF_C: 25.0,
    P_REF_BAR: 1.0,
    // Standard enthalpies of formation at 298.15 K (kJ/kmol)
    DHF_298_KJ_KMOL: Object.freeze({
      CO: -110530.0,
      CO2: -393510.0,
      H2: 0.0,
      CH3OH: -200940.0,
      H2O: -241826.0,
      Inert: 0.0
    }),
    DHF_298_ARRAY: Object.freeze([-110530.0, -393510.0, 0.0, -200940.0, -241826.0, 0.0]),
    // Standard enthalpies of reaction at 298.15 K (kJ/kmol of carbon oxide reacted, negative = exothermic)
    DH_RXN1_CO_298_KJ_KMOL: -90410.0,
    DH_RXN2_CO2_298_KJ_KMOL: -49256.0,
    // Mean ideal-gas molar heat capacities Cp over 25-300 °C synthesis range (kJ/(kmol·K))
    CP_GAS_KJ_KMOL_K: Object.freeze({
      CO: 29.30,
      CO2: 41.30,
      H2: 29.00,
      CH3OH: 52.50,
      H2O: 34.50,
      Inert: 29.20
    }),
    CP_ARRAY: Object.freeze([29.30, 41.30, 29.00, 52.50, 34.50, 29.20]),
    CP_WATER_KJ_KG_K: 4.184,
    // Default route-specific fresh feed mole fractions [CO, CO2, H2, CH3OH, H2O, Inert]
    DEFAULT_FEED_COMPOSITIONS: Object.freeze({
      // Conventional reformed syngas (SN = (0.68 - 0.08)/(0.22 + 0.08) = 2.00)
      'm-gas': Object.freeze([0.22, 0.08, 0.68, 0.0, 0.0, 0.02]),
      // Captured CO2 + green H2 e-methanol (CO2 + 3H2 = 1:3 stoichiometric, 1% inert)
      'm-e': Object.freeze([0.0, 0.2475, 0.7425, 0.0, 0.0, 0.01]),
      // Biomass gasification clean syngas
      'm-bio': Object.freeze([0.24, 0.06, 0.68, 0.0, 0.0, 0.02])
    }),
    DEFAULT_ROUTE_COMPOSITIONS: Object.freeze({
      'm-gas': Object.freeze({ CO: 0.22, CO2: 0.08, H2: 0.68, CH3OH: 0.0, H2O: 0.0, Inert: 0.02 }),
      'm-e': Object.freeze({ CO: 0.0, CO2: 0.2475, H2: 0.7425, CH3OH: 0.0, H2O: 0.0, Inert: 0.01 }),
      'm-bio': Object.freeze({ CO: 0.24, CO2: 0.06, H2: 0.68, CH3OH: 0.0, H2O: 0.0, Inert: 0.02 })
    }),
    // Default operating parameters
    DEFAULTS: Object.freeze({
      routeId: 'm-gas',
      feedMode: 'feed',
      freshFeedKgH: 250.0,
      targetProdKgH: 100.0,
      singlePassConversion: 0.25,     // 25% single-pass conversion
      coConversion: null,             // Optional explicit CO single-pass conversion
      co2Conversion: null,            // Optional explicit CO2 single-pass conversion
      sepMeohRecovery: 0.96,          // 96% of reactor-outlet CH3OH condensed in V-201
      sepWaterRecovery: 0.98,         // 98% of reactor-outlet H2O condensed in V-201
      distMeohRecovery: 0.995,        // 99.5% of condensed CH3OH recovered in C-301/C-302 tops
      recycleEnabled: true,
      purgeFraction: 0.05,            // 5% of V-201 overhead gas purged
      pFeedBar: 25.0,
      pLoopBar: 75.0,                 // Cu/ZnO/Al2O3 low-pressure methanol loop (50-100 bar(a))
      dpReactorBar: 1.8,
      dpCoolerBar: 0.7,
      dpSeparatorBar: 0.5,
      pDistillationBar: 1.5,
      tFeedC: 35.0,
      tReactorInC: 210.0,
      tReactorOutC: 255.0,
      tSeparatorC: 40.0,
      tProductC: 35.0,
      cwDeltaTC: 10.0,
      valvePct: 100.0
    }),
    // Physically meaningful operating bounds for Cu/ZnO/Al2O3 catalytic methanol synthesis
    OPERATING_BOUNDS: Object.freeze({
      singlePassConversion: { min: 0.0, max: 1.0, typicalMin: 0.10, typicalMax: 0.50 },
      sepMeohRecovery: { min: 0.0, max: 1.0, typicalMin: 0.80, typicalMax: 0.995 },
      sepWaterRecovery: { min: 0.0, max: 1.0, typicalMin: 0.85, typicalMax: 0.999 },
      distMeohRecovery: { min: 0.0, max: 1.0, typicalMin: 0.95, typicalMax: 1.0 },
      purgeFraction: { min: 0.0, max: 1.0, typicalMin: 0.01, typicalMax: 0.25 },
      pLoopBar: { min: 10.0, max: 300.0, typicalMin: 50.0, typicalMax: 110.0 },
      tReactorOutC: { min: 150.0, max: 400.0, typicalMin: 220.0, typicalMax: 280.0 }
    })
  });

  function num(v, d = 2) {
    if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return '—';
    const x = Number(v);
    return Math.abs(x) >= 1e5 ? x.toExponential(2) : x.toFixed(d);
  }

  function clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
  }

  function canSolveMethanolRoute(arg1, arg2) {
    if (arg1 && typeof arg1 === 'object') {
      const routeId = arg1.id;
      const isModified = Boolean(arg2);
      return ['m-gas', 'm-e', 'm-bio'].includes(routeId) && !isModified;
    }
    return arg1 === 'methanol' && ['m-gas', 'm-e', 'm-bio'].includes(arg2);
  }

  /**
   * Formats a 6-component methanol mole fraction array [CO, CO2, H2, CH3OH, H2O, Inert].
   */
  function compositionTextMethanol(c) {
    if (!Array.isArray(c) || c.length < 6) return 'NOT MODELED';
    return `CO ${num(c[0] * 100, 1)}% · CO₂ ${num(c[1] * 100, 1)}% · H₂ ${num(c[2] * 100, 1)}% · CH₃OH ${num(c[3] * 100, 1)}% · H₂O ${num(c[4] * 100, 1)}% · Inert ${num(c[5] * 100, 1)}% (mol)`;
  }

  /**
   * Validates raw user/caller inputs before running the Methanol synthesis solver.
   * Rejects negative flows, non-finite numbers, negative mole fractions, missing reactants,
   * and out-of-range conversions.
   *
   * @param {Object} raw - Input parameters
   * @returns {Object} { valid: boolean, errors: string[] }
   */
  function validateMethanolInputs(raw = {}) {
    const errors = [];
    const feedMode = raw.feedMode === 'target' ? 'target' : 'feed';

    if (feedMode === 'feed' && raw.freshFeedKgH !== undefined) {
      const f = Number(raw.freshFeedKgH);
      if (!Number.isFinite(f) || f <= 0) {
        errors.push('freshFeedKgH must be a finite positive number (> 0 kg/h).');
      }
    }
    const targetRaw = raw.targetProdKgH ?? raw.targetKgH;
    if (feedMode === 'target' && targetRaw !== undefined) {
      const t = Number(targetRaw);
      if (!Number.isFinite(t) || t <= 0) {
        errors.push('targetProdKgH must be a finite positive number (> 0 kg/h).');
      }
    }

    // Conversion checks
    for (const key of ['singlePassConversion', 'coConversion', 'co2Conversion']) {
      if (raw[key] !== undefined && raw[key] !== null) {
        const x = Number(raw[key]);
        if (!Number.isFinite(x) || x < 0 || x > 1) {
          errors.push(`${key} must be in the interval [0, 1] (got ${raw[key]}).`);
        }
      }
    }

    // Recovery and purge checks
    for (const key of ['sepMeohRecovery', 'sepWaterRecovery', 'distMeohRecovery', 'purgeFraction']) {
      if (raw[key] !== undefined && raw[key] !== null) {
        const v = Number(raw[key]);
        if (!Number.isFinite(v) || v < 0 || v > 1) {
          errors.push(`${key} must be in the interval [0, 1] (got ${raw[key]}).`);
        }
      }
    }

    // Feed mole fraction checks
    if (raw.feedMoleFractions !== undefined && raw.feedMoleFractions !== null) {
      if (!Array.isArray(raw.feedMoleFractions) || raw.feedMoleFractions.length < 3) {
        errors.push('feedMoleFractions must be an array of at least 3 species [CO, CO2, H2, ...].');
      } else {
        const nums = raw.feedMoleFractions.slice(0, 6).map(Number);
        if (nums.some(v => !Number.isFinite(v) || v < 0)) {
          errors.push('feedMoleFractions cannot contain negative or non-finite values.');
        } else {
          const sumAll = nums.reduce((a, b) => a + b, 0);
          if (sumAll <= 0) {
            errors.push('feedMoleFractions sum must be positive (> 0).');
          }
          const yCO = nums[0] || 0;
          const yCO2 = nums[1] || 0;
          const yH2 = nums[2] || 0;
          if (yCO + yCO2 <= 0) {
            errors.push('Feed must contain at least one carbon oxide reactant (CO > 0 or CO2 > 0).');
          }
          if (yH2 <= 0) {
            errors.push('Feed must contain hydrogen reactant (H2 > 0).');
          }
        }
      }
    } else if (raw.freshComposition && typeof raw.freshComposition === 'object') {
      const fc = raw.freshComposition;
      const vals = [fc.CO ?? 0, fc.CO2 ?? 0, fc.H2 ?? 0, fc.CH3OH ?? 0, fc.H2O ?? 0, fc.Inert ?? 0].map(Number);
      if (vals.some(v => !Number.isFinite(v) || v < 0)) {
        errors.push('freshComposition cannot contain negative or non-finite values.');
      } else {
        if ((vals[0] || 0) + (vals[1] || 0) <= 0) {
          errors.push('Feed must contain at least one carbon oxide reactant (CO + CO2 > 0).');
        }
        if ((vals[2] || 0) <= 0) {
          errors.push('Feed must contain hydrogen reactant (H2 > 0).');
        }
      }
    } else {
      for (const k of ['yCO', 'yCO2', 'yH2', 'yCH3OH', 'yH2O', 'yInert']) {
        if (raw[k] !== undefined && raw[k] !== null) {
          const val = Number(raw[k]);
          if (!Number.isFinite(val) || val < 0) {
            errors.push(`${k} must be a non-negative finite number (got ${raw[k]}).`);
          }
        }
      }
      if (raw.yCO !== undefined || raw.yCO2 !== undefined || raw.yH2 !== undefined) {
        const yCO = Number(raw.yCO ?? 0);
        const yCO2 = Number(raw.yCO2 ?? 0);
        const yH2 = Number(raw.yH2 ?? 0);
        if (Number.isFinite(yCO) && Number.isFinite(yCO2) && yCO + yCO2 <= 0) {
          errors.push('Feed must contain at least one carbon oxide reactant (yCO + yCO2 > 0).');
        }
        if (Number.isFinite(yH2) && yH2 <= 0) {
          errors.push('Feed must contain hydrogen reactant (yH2 > 0).');
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Normalizes feed composition into a 6-element mole fraction array [y_CO, y_CO2, y_H2, y_CH3OH, y_H2O, y_Inert]
   * and computes mixture molecular weight and stoichiometric ratios.
   */
  function normalizeMethanolFeedComposition(params = {}) {
    const D = METHANOL_CONSTANTS.DEFAULTS;
    const MW = METHANOL_CONSTANTS.MW_ARRAY;
    const routeId = params.routeId || params.route ||
      (params.freshComposition && Number(params.freshComposition.CO) === 0 && Number(params.freshComposition.CO2) > 0 ? 'm-e' : D.routeId);

    let rawComp;
    if (Array.isArray(params.feedMoleFractions) && params.feedMoleFractions.length >= 3) {
      rawComp = [
        Math.max(0, Number(params.feedMoleFractions[0]) || 0),
        Math.max(0, Number(params.feedMoleFractions[1]) || 0),
        Math.max(0, Number(params.feedMoleFractions[2]) || 0),
        Math.max(0, Number(params.feedMoleFractions[3]) || 0),
        Math.max(0, Number(params.feedMoleFractions[4]) || 0),
        Math.max(0, Number(params.feedMoleFractions[5]) || 0)
      ];
    } else if (params.freshComposition && typeof params.freshComposition === 'object') {
      const fc = params.freshComposition;
      rawComp = [
        Math.max(0, Number(fc.CO ?? 0) || 0),
        Math.max(0, Number(fc.CO2 ?? 0) || 0),
        Math.max(0, Number(fc.H2 ?? 0) || 0),
        Math.max(0, Number(fc.CH3OH ?? 0) || 0),
        Math.max(0, Number(fc.H2O ?? 0) || 0),
        Math.max(0, Number(fc.Inert ?? 0) || 0)
      ];
    } else if (
      params.yCO !== undefined ||
      params.yCO2 !== undefined ||
      params.yH2 !== undefined ||
      params.yInert !== undefined
    ) {
      rawComp = [
        Math.max(0, Number(params.yCO ?? 0) || 0),
        Math.max(0, Number(params.yCO2 ?? 0) || 0),
        Math.max(0, Number(params.yH2 ?? 0) || 0),
        Math.max(0, Number(params.yCH3OH ?? 0) || 0),
        Math.max(0, Number(params.yH2O ?? 0) || 0),
        Math.max(0, Number(params.yInert ?? 0) || 0)
      ];
    } else {
      const def = METHANOL_CONSTANTS.DEFAULT_FEED_COMPOSITIONS[routeId] ||
                  METHANOL_CONSTANTS.DEFAULT_FEED_COMPOSITIONS['m-gas'];
      rawComp = [...def];
    }

    const sum = rawComp.reduce((a, b) => a + b, 0);
    const comp = sum > 1e-15 ? rawComp.map(x => x / sum) : [...METHANOL_CONSTANTS.DEFAULT_FEED_COMPOSITIONS['m-gas']];

    let mixMW = 0;
    for (let i = 0; i < 6; i++) mixMW += comp[i] * MW[i];

    const massFractions = comp.map((y, i) => (y * MW[i]) / mixMW);
    const h2StoichDemand = 2 * comp[0] + 3 * comp[1];
    const stoichRatioH2 = h2StoichDemand > 1e-15 ? comp[2] / h2StoichDemand : Infinity;
    const carbonOxidesSum = comp[0] + comp[1];
    const stoichModuleSN = carbonOxidesSum > 1e-15 ? (comp[2] - comp[1]) / carbonOxidesSum : Infinity;

    return {
      moleFractions: comp,
      massFractions,
      mixMW,
      stoichRatioH2,
      stoichModuleSN
    };
  }

  /**
   * Identifies the limiting reactant and computes single-pass reactor conversion across:
   *   Reaction 1: CO + 2 H2 -> CH3OH
   *   Reaction 2: CO2 + 3 H2 -> CH3OH + H2O
   *
   * @param {number[]} inletMoles - [F_CO, F_CO2, F_H2, F_CH3OH, F_H2O, F_Inert] in kmol/h
   * @param {Object} convSpec - { singlePassConversion, coConversion, co2Conversion }
   */
  function solveMethanolReactorSinglePass(inletMoles, convSpec = {}) {
    const MW = METHANOL_CONSTANTS.MW_ARRAY;
    const fCO = Math.max(0, Number(inletMoles[0]) || 0);
    const fCO2 = Math.max(0, Number(inletMoles[1]) || 0);
    const fH2 = Math.max(0, Number(inletMoles[2]) || 0);
    const fMeOH = Math.max(0, Number(inletMoles[3]) || 0);
    const fH2O = Math.max(0, Number(inletMoles[4]) || 0);
    const fInert = Math.max(0, Number(inletMoles[5]) || 0);

    const h2StoichReq = 2 * fCO + 3 * fCO2;
    const carbonOxides = fCO + fCO2;
    const stoichRatioH2 = h2StoichReq > 1e-15 ? fH2 / h2StoichReq : 0;
    const stoichModuleSN = carbonOxides > 1e-15 ? (fH2 - fCO2) / carbonOxides : 0;

    let limitingReactant = 'NONE';
    if (fH2 <= 1e-15 || h2StoichReq <= 1e-15) {
      limitingReactant = 'NONE';
    } else if (Math.abs(stoichRatioH2 - 1.0) <= 1e-4) {
      limitingReactant = 'STOICHIOMETRIC (H2 = 2·CO + 3·CO2)';
    } else if (stoichRatioH2 < 1.0) {
      limitingReactant = 'H2';
    } else if (fCO > 1e-15 && fCO2 <= 1e-15) {
      limitingReactant = 'CO';
    } else if (fCO2 > 1e-15 && fCO <= 1e-15) {
      limitingReactant = 'CO2';
    } else {
      limitingReactant = 'CARBON OXIDES (CO + CO2)';
    }

    const conversionMode = convSpec.conversionMode;
    const routeId = convSpec.routeId;
    const isEquilibrium = (conversionMode === 'equilibrium' || (routeId === 'm-gas' && conversionMode !== 'prescribed')) &&
      convSpec.singlePassConversion !== 0.0 && fCO > 1e-12;

    if (isEquilibrium && eqModule) {
      let T_K = null;
      if (convSpec.T_K !== undefined && convSpec.T_K !== null && !Number.isNaN(Number(convSpec.T_K))) {
        T_K = Number(convSpec.T_K);
      } else if (convSpec.tReactorOutC !== undefined && convSpec.tReactorOutC !== null && !Number.isNaN(Number(convSpec.tReactorOutC))) {
        T_K = Number(convSpec.tReactorOutC) + 273.15;
      } else {
        throw new Error('solveMethanolReactorSinglePass: Equilibrium calculation requires explicit temperature (convSpec.tReactorOutC or convSpec.T_K); silent fallback is suppressed.');
      }

      let P_bar = null;
      if (convSpec.P_bar !== undefined && convSpec.P_bar !== null && !Number.isNaN(Number(convSpec.P_bar))) {
        P_bar = Number(convSpec.P_bar);
      } else if (convSpec.pLoopBar !== undefined && convSpec.pLoopBar !== null && !Number.isNaN(Number(convSpec.pLoopBar))) {
        P_bar = Number(convSpec.pLoopBar);
      } else {
        throw new Error('solveMethanolReactorSinglePass: Equilibrium calculation requires explicit pressure (convSpec.pLoopBar or convSpec.P_bar); silent fallback is suppressed.');
      }

      const eqSol = eqModule.solveEquilibrium(
        [fCO, fCO2, fH2, fMeOH, fH2O, fInert],
        T_K,
        P_bar
      );

      const xi1 = eqSol.xi1;
      const xi2 = eqSol.xi2;

      const outletMoles = [
        eqSol.molesOut.CO,
        eqSol.molesOut.CO2,
        eqSol.molesOut.H2,
        eqSol.molesOut.CH3OH,
        eqSol.molesOut.H2O,
        eqSol.molesOut.Inert
      ];

      const inletTotalMoles = fCO + fCO2 + fH2 + fMeOH + fH2O + fInert;
      const outletTotalMoles = outletMoles.reduce((a, b) => a + b, 0);
      const inletComp = inletTotalMoles > 1e-15 ? [fCO, fCO2, fH2, fMeOH, fH2O, fInert].map(x => x / inletTotalMoles) : [0, 0, 0, 0, 0, 0];
      const outletComp = outletTotalMoles > 1e-15 ? outletMoles.map(x => x / outletTotalMoles) : [0, 0, 0, 0, 0, 0];

      let inletMassKgH = 0;
      let outletMassKgH = 0;
      for (let i = 0; i < 6; i++) {
        inletMassKgH += (Number(inletMoles[i]) || 0) * MW[i];
        outletMassKgH += outletMoles[i] * MW[i];
      }

      return {
        inletMoles: [fCO, fCO2, fH2, fMeOH, fH2O, fInert],
        outletMoles,
        inletComp,
        outletComp,
        inletTotalMoles,
        outletTotalMoles,
        inletMassKgH,
        outletMassKgH,
        reactorMassClosureKgH: Math.abs(inletMassKgH - outletMassKgH),
        limitingReactant: eqSol.limitingReactant,
        stoichRatioH2,
        stoichModuleSN,
        xiCO_KmolH: xi1,
        xiCO2_KmolH: xi2,
        totalMeohFormedKmolH: xi1 + xi2,
        waterFormedKmolH: xi2,
        actualX_CO: eqSol.coConversion,
        actualX_CO2: eqSol.co2Conversion,
        actualX_H2: fH2 > 1e-15 ? (2 * xi1 + 3 * xi2) / fH2 : 0,
        actualX_Carbon: eqSol.carbonConversion,
        h2Limited: Boolean(eqSol.limitingReactant && eqSol.limitingReactant.includes('H2')),
        isEquilibrium: true,
        equilibriumConversionPredicted: eqSol.carbonConversion,
        equilibriumResult: eqSol
      };
    }

    const baseX = clamp(Number(convSpec.singlePassConversion ?? 0.25), 0.0, 1.0);
    const hasExplicitCO = convSpec.coConversion !== undefined && convSpec.coConversion !== null;
    const hasExplicitCO2 = convSpec.co2Conversion !== undefined && convSpec.co2Conversion !== null;
    const xCO_req = hasExplicitCO ? clamp(Number(convSpec.coConversion), 0.0, 1.0) : baseX;
    const xCO2_req = hasExplicitCO2 ? clamp(Number(convSpec.co2Conversion), 0.0, 1.0) : baseX;

    let xi1 = 0; // kmol/h CO reacted
    let xi2 = 0; // kmol/h CO2 reacted
    let h2Limited = false;

    if (fH2 > 1e-15 && h2StoichReq > 1e-15) {
      const xi1_des = xCO_req * fCO;
      const xi2_des = xCO2_req * fCO2;
      const h2Desired = 2 * xi1_des + 3 * xi2_des;

      if (!hasExplicitCO && !hasExplicitCO2 && stoichRatioH2 < 1.0 - 1e-4) {
        // Single prescribed conversion X_sp applies to the limiting reactant (H2),
        // distributed between CO and CO2 in proportion to their stoichiometric H2 demand.
        const h2TargetReacted = baseX * fH2;
        const scale = h2Desired > 1e-15 ? (h2TargetReacted / h2Desired) : 0;
        xi1 = xi1_des * scale;
        xi2 = xi2_des * scale;
        h2Limited = true;
      } else {
        // Explicit per-reaction conversions X_CO and X_CO2 (or stoichiometric/H2-rich feed):
        // cap total H2 consumption at 100% of available H2
        const maxH2Available = fH2;
        if (h2Desired > maxH2Available) {
          const scale = maxH2Available / h2Desired;
          xi1 = xi1_des * scale;
          xi2 = xi2_des * scale;
          if (h2Desired > maxH2Available * (1 + 1e-12) || stoichRatioH2 < 1.0 - 1e-4) {
            h2Limited = true;
          }
        } else {
          xi1 = xi1_des;
          xi2 = xi2_des;
        }
      }
    }

    const outletMoles = [
      Math.max(0, fCO - xi1),
      Math.max(0, fCO2 - xi2),
      Math.max(0, fH2 - 2 * xi1 - 3 * xi2),
      fMeOH + xi1 + xi2,
      fH2O + xi2,
      fInert
    ];

    const inletTotalMoles = fCO + fCO2 + fH2 + fMeOH + fH2O + fInert;
    const outletTotalMoles = outletMoles.reduce((a, b) => a + b, 0);
    const inletComp = inletTotalMoles > 1e-15 ? [fCO, fCO2, fH2, fMeOH, fH2O, fInert].map(x => x / inletTotalMoles) : [0, 0, 0, 0, 0, 0];
    const outletComp = outletTotalMoles > 1e-15 ? outletMoles.map(x => x / outletTotalMoles) : [0, 0, 0, 0, 0, 0];

    let inletMassKgH = 0;
    let outletMassKgH = 0;
    for (let i = 0; i < 6; i++) {
      inletMassKgH += (Number(inletMoles[i]) || 0) * MW[i];
      outletMassKgH += outletMoles[i] * MW[i];
    }

    const actualX_CO = fCO > 1e-15 ? xi1 / fCO : 0;
    const actualX_CO2 = fCO2 > 1e-15 ? xi2 / fCO2 : 0;
    const actualX_H2 = fH2 > 1e-15 ? (2 * xi1 + 3 * xi2) / fH2 : 0;
    const actualX_Carbon = carbonOxides > 1e-15 ? (xi1 + xi2) / carbonOxides : 0;

    return {
      inletMoles: [fCO, fCO2, fH2, fMeOH, fH2O, fInert],
      outletMoles,
      inletComp,
      outletComp,
      inletTotalMoles,
      outletTotalMoles,
      inletMassKgH,
      outletMassKgH,
      reactorMassClosureKgH: Math.abs(inletMassKgH - outletMassKgH),
      limitingReactant,
      stoichRatioH2,
      stoichModuleSN,
      xiCO_KmolH: xi1,
      xiCO2_KmolH: xi2,
      totalMeohFormedKmolH: xi1 + xi2,
      waterFormedKmolH: xi2,
      actualX_CO,
      actualX_CO2,
      actualX_H2,
      actualX_Carbon,
      h2Limited,
      isEquilibrium: false,
      equilibriumConversionPredicted: (function() {
        if (!eqModule || carbonOxides <= 1e-15 || fH2 <= 1e-15) return null;
        try {
          const hasT = (convSpec.T_K !== undefined && convSpec.T_K !== null) || (convSpec.tReactorOutC !== undefined && convSpec.tReactorOutC !== null);
          const hasP = (convSpec.P_bar !== undefined && convSpec.P_bar !== null) || (convSpec.pLoopBar !== undefined && convSpec.pLoopBar !== null);
          if (!hasT || !hasP) return null;
          const T_K = convSpec.T_K !== undefined && convSpec.T_K !== null ? Number(convSpec.T_K) : Number(convSpec.tReactorOutC) + 273.15;
          const P_bar = convSpec.P_bar !== undefined && convSpec.P_bar !== null ? Number(convSpec.P_bar) : Number(convSpec.pLoopBar);
          const pred = eqModule.solveEquilibrium([fCO, fCO2, fH2, fMeOH, fH2O, fInert], T_K, P_bar);
          return pred.carbonConversion;
        } catch (_) { return null; }
      })()
    };
  }

  /**
   * Solves the steady-state methanol synthesis loop (Reactor R-201 + HP Separator V-201 + Recycle/Purge + Distillation C-301)
   * for a given fresh makeup molar vector [F_CO,0, F_CO2,0, F_H2,0, F_CH3OH,0, F_H2O,0, F_Inert,0].
   */
  function solveMethanolRecycleLoop(freshMoles, opts = {}) {
    const routeId = opts.routeId || 'm-gas';
    const conversionMode = opts.conversionMode;
    const isEquilibrium = (conversionMode === 'equilibrium' || (routeId === 'm-gas' && conversionMode !== 'prescribed')) &&
      opts.singlePassConversion !== 0.0;
    const convSpec = {
      routeId,
      conversionMode,
      singlePassConversion: opts.singlePassConversion ?? (isEquilibrium ? null : 0.25),
      coConversion: opts.coConversion ?? null,
      co2Conversion: opts.co2Conversion ?? null,
      tReactorOutC: opts.tReactorOutC,
      pLoopBar: opts.pLoopBar
    };
    const sepMeohRec = clamp(Number(opts.sepMeohRecovery ?? 0.96), 0.0, 1.0);
    const sepWaterRec = clamp(Number(opts.sepWaterRecovery ?? 0.98), 0.0, 1.0);
    const distMeohRec = clamp(Number(opts.distMeohRecovery ?? 0.995), 0.0, 1.0);
    const recycleEnabled = Boolean(opts.recycleEnabled ?? true);
    const purgeFrac = clamp(Number(opts.purgeFraction ?? 0.05), 0.0, 1.0);
    const tol = Number(opts.tol ?? 1e-10);
    const maxIter = Number(opts.maxIter ?? 800);

    // Single-pass mode (Recycle OFF or Purge = 100%)
    if (!recycleEnabled || purgeFrac >= 0.999999) {
      const rxn = solveMethanolReactorSinglePass(freshMoles, convSpec);
      const out = rxn.outletMoles;
      const condMeOH = out[3] * sepMeohRec;
      const condH2O = out[4] * sepWaterRec;
      const crudeLiqMoles = [0, 0, 0, condMeOH, condH2O, 0];
      const ovhdMoles = [out[0], out[1], out[2], out[3] - condMeOH, out[4] - condH2O, out[5]];
      const prodMoles = [0, 0, 0, condMeOH * distMeohRec, 0, 0];
      const wastewaterMoles = [0, 0, 0, condMeOH * (1 - distMeohRec), condH2O, 0];
      return {
        rxn,
        crudeLiqMoles,
        ovhdMoles,
        prodMoles,
        wastewaterMoles,
        purgeMoles: [...ovhdMoles],
        recycleMoles: [0, 0, 0, 0, 0, 0],
        iterations: 1,
        converged: true,
        invalidZeroPurgeWithInerts: false,
        effectivePurgeFrac: 1.0,
        residual: 0
      };
    }

    // Zero-purge + inert check: if Recycle = ON, fresh inert > 0, and purge <= 0, no steady state exists.
    // Never clamp 0% purge to 0.2%.
    const freshInert = Math.max(0, Number(freshMoles[5]) || 0);
    if (freshInert > 1e-12 && purgeFrac <= 0) {
      return {
        rxn: null,
        crudeLiqMoles: [0, 0, 0, 0, 0, 0],
        ovhdMoles: [0, 0, 0, 0, 0, 0],
        prodMoles: [0, 0, 0, 0, 0, 0],
        wastewaterMoles: [0, 0, 0, 0, 0, 0],
        purgeMoles: [0, 0, 0, 0, 0, 0],
        recycleMoles: [0, 0, 0, 0, 0, 0],
        iterations: 0,
        converged: false,
        invalidZeroPurgeWithInerts: true,
        effectivePurgeFrac: 0.0,
        residual: Infinity
      };
    }

    // Also check if conversion = 0 and purge = 0 (unreacted CO/CO2/H2 accumulate infinitely when recycle = ON and purge = 0)
    const testZero = solveMethanolReactorSinglePass(freshMoles, convSpec);
    if ((testZero.xiCO_KmolH + testZero.xiCO2_KmolH) <= 1e-12 && purgeFrac <= 0) {
      return {
        rxn: null,
        crudeLiqMoles: [0, 0, 0, 0, 0, 0],
        ovhdMoles: [0, 0, 0, 0, 0, 0],
        prodMoles: [0, 0, 0, 0, 0, 0],
        wastewaterMoles: [0, 0, 0, 0, 0, 0],
        purgeMoles: [0, 0, 0, 0, 0, 0],
        recycleMoles: [0, 0, 0, 0, 0, 0],
        iterations: 0,
        converged: false,
        invalidZeroPurgeWithInerts: true,
        effectivePurgeFrac: 0.0,
        residual: Infinity
      };
    }

    const effPurge = purgeFrac;
    let recycleMoles = [
      0,
      0,
      0,
      0,
      0,
      effPurge > 0 ? freshInert * (1 - effPurge) / effPurge : 0
    ];

    let rxn = null;
    let crudeLiqMoles = [0, 0, 0, 0, 0, 0];
    let ovhdMoles = [0, 0, 0, 0, 0, 0];
    let purgeMoles = [0, 0, 0, 0, 0, 0];
    let prodMoles = [0, 0, 0, 0, 0, 0];
    let wastewaterMoles = [0, 0, 0, 0, 0, 0];
    let converged = false;
    let residual = Infinity;
    let iter = 0;

    for (iter = 1; iter <= maxIter; iter++) {
      const mixedIn = [
        freshMoles[0] + recycleMoles[0],
        freshMoles[1] + recycleMoles[1],
        freshMoles[2] + recycleMoles[2],
        freshMoles[3] + recycleMoles[3],
        freshMoles[4] + recycleMoles[4],
        freshMoles[5] + recycleMoles[5]
      ];
      rxn = solveMethanolReactorSinglePass(mixedIn, convSpec);
      const out = rxn.outletMoles;
      const condMeOH = out[3] * sepMeohRec;
      const condH2O = out[4] * sepWaterRec;

      crudeLiqMoles = [0, 0, 0, condMeOH, condH2O, 0];
      ovhdMoles = [out[0], out[1], out[2], out[3] - condMeOH, out[4] - condH2O, out[5]];
      purgeMoles = ovhdMoles.map(v => v * effPurge);
      const nextRecycle = ovhdMoles.map(v => v * (1 - effPurge));

      residual = 0;
      for (let i = 0; i < 6; i++) {
        residual = Math.max(residual, Math.abs(nextRecycle[i] - recycleMoles[i]));
      }
      recycleMoles = nextRecycle;
      if (residual <= tol) {
        converged = true;
        break;
      }
    }

    prodMoles = [0, 0, 0, crudeLiqMoles[3] * distMeohRec, 0, 0];
    wastewaterMoles = [0, 0, 0, crudeLiqMoles[3] * (1 - distMeohRec), crudeLiqMoles[4], 0];

    return {
      rxn,
      crudeLiqMoles,
      ovhdMoles,
      prodMoles,
      wastewaterMoles,
      purgeMoles,
      recycleMoles,
      iterations: iter,
      converged,
      invalidZeroPurgeWithInerts: false,
      effectivePurgeFrac: effPurge,
      residual
    };
  }

  /**
   * Computes standard reaction enthalpy release (298.15 K, 1 bar ideal gas) and
   * prescribed-temperature sensible heat duties for the methanol converter (R-201)
   * and effluent cooler/condenser (E-201).
   */
  function solveMethanolReactionEnergetics(rxn, ovhdMoles, crudeLiqMoles, thermalParams = {}) {
    const C = METHANOL_CONSTANTS;
    const CP = C.CP_ARRAY;

    const tInC = clamp(Number(thermalParams.tReactorInC ?? C.DEFAULTS.tReactorInC), -50, 700);
    const tOutC = clamp(Number(thermalParams.tReactorOutC ?? C.DEFAULTS.tReactorOutC), -50, 700);
    const tSepC = clamp(Number(thermalParams.tSeparatorC ?? C.DEFAULTS.tSeparatorC), -50, 250);
    const cwDt = clamp(Number(thermalParams.cwDeltaTC ?? C.DEFAULTS.cwDeltaTC), 1, 80);

    const xiCO = rxn.xiCO_KmolH;
    const xiCO2 = rxn.xiCO2_KmolH;

    // 1. Standard Reaction Enthalpy Release at 298.15 K (1 bar, ideal gas)
    const qRxn1StdKjH = xiCO * (-C.DH_RXN1_CO_298_KJ_KMOL);
    const qRxn2StdKjH = xiCO2 * (-C.DH_RXN2_CO2_298_KJ_KMOL);
    const reactionHeatStdKjH = qRxn1StdKjH + qRxn2StdKjH;
    const reactionHeatReleaseStdKw = reactionHeatStdKjH / 3600.0;
    const rxn1HeatStdKw = qRxn1StdKjH / 3600.0;
    const rxn2HeatStdKw = qRxn2StdKjH / 3600.0;

    // 2. Sensible enthalpy change across R-201 relative to T_ref = 25 °C
    let hSensInKjH = 0;
    let hSensOutKjH = 0;
    // Also compute independent total enthalpy (formation at 298.15 K + sensible) of inlet and outlet streams
    const DHF = C.DHF_298_ARRAY;
    let hTotInKjH = 0;
    let hTotOutKjH = 0;
    for (let i = 0; i < 6; i++) {
      const dhSensIn = CP[i] * (tInC - C.T_REF_C);
      const dhSensOut = CP[i] * (tOutC - C.T_REF_C);
      hSensInKjH += rxn.inletMoles[i] * dhSensIn;
      hSensOutKjH += rxn.outletMoles[i] * dhSensOut;
      hTotInKjH += rxn.inletMoles[i] * (DHF[i] + dhSensIn);
      hTotOutKjH += rxn.outletMoles[i] * (DHF[i] + dhSensOut);
    }
    const deltaHSensReactorKw = (hSensOutKjH - hSensInKjH) / 3600.0;
    const reactorNetHeatRemovalKw = reactionHeatReleaseStdKw - deltaHSensReactorKw;
    const reactorCoolingDutyKw = Math.max(0, reactorNetHeatRemovalKw);
    const reactorHeatingDutyKw = Math.max(0, -reactorNetHeatRemovalKw);
    // Independent First-Law energy balance check across R-201:
    // (H_tot,in - H_tot,out)/3600 must equal net heat removed (Q_cool - Q_heat)
    const independentNetHeatRemovalKw = (hTotInKjH - hTotOutKjH) / 3600.0;
    const reactorEnergyClosureKw = Math.abs(
      independentNetHeatRemovalKw - (reactorCoolingDutyKw - reactorHeatingDutyKw)
    );

    // 3. Effluent cooler E-201 sensible cooling from tOutC to tSepC
    let cTotOut = 0;
    for (let i = 0; i < 6; i++) cTotOut += rxn.outletMoles[i] * CP[i];
    const effluentCoolerDutyKw = Math.max(0, (cTotOut * Math.max(0, tOutC - tSepC)) / 3600.0);
    const totalCoolingDutyKw = reactorCoolingDutyKw + effluentCoolerDutyKw;
    const cwFlowKgH = (totalCoolingDutyKw * 3600.0) / (C.CP_WATER_KJ_KG_K * cwDt);

    return {
      tReactorInC: tInC,
      tReactorOutC: tOutC,
      tSeparatorC: tSepC,
      rxn1HeatStdKw,
      rxn2HeatStdKw,
      reactionHeatStdKjH,
      reactionHeatReleaseStdKw,
      deltaHSensReactorKw,
      hTotInKw: hTotInKjH / 3600.0,
      hTotOutKw: hTotOutKjH / 3600.0,
      reactorCoolingDutyKw,
      reactorHeatingDutyKw,
      effluentCoolerDutyKw,
      totalCoolingDutyKw,
      cwFlowKgH,
      reactorEnergyClosureKw
    };
  }

  /**
   * Master Stage 2B-2 Methanol Synthesis solver.
   *
   * @param {Object} params - User/operating parameters
   * @returns {Object} Complete steady-state calculation result
   */
  function solveMethanolSynthesis(params = {}) {
    const C = METHANOL_CONSTANTS;
    const D = C.DEFAULTS;
    const MW = C.MW_ARRAY;

    const validation = validateMethanolInputs(params);
    const routeId = params.routeId || D.routeId;
    const feedMode = params.feedMode === 'target' ? 'target' : 'feed';
    const conversionMode = params.conversionMode;
    const isEquilibrium = (conversionMode === 'equilibrium' || (routeId === 'm-gas' && conversionMode !== 'prescribed')) &&
      params.singlePassConversion !== 0.0;

    const feedInfo = normalizeMethanolFeedComposition(params);
    const freshComp = feedInfo.moleFractions;
    const freshMW = feedInfo.mixMW;

    const singlePassConversion = clamp(Number(params.singlePassConversion ?? D.singlePassConversion), 0.0, 1.0);
    const coConversion = params.coConversion !== undefined && params.coConversion !== null
      ? clamp(Number(params.coConversion), 0.0, 1.0)
      : null;
    const co2Conversion = params.co2Conversion !== undefined && params.co2Conversion !== null
      ? clamp(Number(params.co2Conversion), 0.0, 1.0)
      : null;
    const sepMeohRecovery = clamp(Number(params.sepMeohRecovery ?? D.sepMeohRecovery), 0.0, 1.0);
    const sepWaterRecovery = clamp(Number(params.sepWaterRecovery ?? D.sepWaterRecovery), 0.0, 1.0);
    const distMeohRecovery = clamp(Number(params.distMeohRecovery ?? D.distMeohRecovery), 0.0, 1.0);
    const recycleEnabled = params.recycleEnabled === undefined ? D.recycleEnabled : Boolean(params.recycleEnabled);
    const rawPurge = clamp(Number(params.purgeFraction ?? D.purgeFraction), 0.0, 1.0);
    const valvePct = clamp(Number(params.valvePct ?? D.valvePct), 0.0, 100.0);
    const valveFactor = valvePct / 100.0;

    // Pressure profile (prescribed / algebraic stage ΔP)
    const pFeed = clamp(Number(params.pFeedBar ?? D.pFeedBar), 1.0, 400.0);
    const pLoop = clamp(Number(params.pLoopBar ?? D.pLoopBar), Math.max(10.0, pFeed), 300.0);
    const dpReactor = clamp(Number(params.dpReactorBar ?? D.dpReactorBar), 0.0, 20.0);
    const dpCooler = clamp(Number(params.dpCoolerBar ?? D.dpCoolerBar), 0.0, 15.0);
    const dpSep = clamp(Number(params.dpSeparatorBar ?? D.dpSeparatorBar), 0.0, 10.0);
    const pReactorOut = Math.max(1.013, pLoop - dpReactor);
    const pCoolerOut = Math.max(1.013, pReactorOut - dpCooler);
    const pSepOut = Math.max(1.013, pCoolerOut - dpSep);
    const pDistillation = clamp(Number(params.pDistillationBar ?? D.pDistillationBar), 1.013, pSepOut);
    const dpTotalLoop = pLoop - pSepOut;

    const tFeedC = clamp(Number(params.tFeedC ?? D.tFeedC), -40.0, 300.0);
    const tProductC = clamp(Number(params.tProductC ?? D.tProductC), -20.0, 120.0);

    // If input validation failed (e.g. negative flow, zero reactants, invalid conversion), return rejected result
    if (!validation.valid) {
      const rejectionReason = `INVALID INPUT REJECTED: ${validation.errors.join(' ')}`;
      return {
        modelType: C.MODEL_TYPE,
        disclaimer: C.MODEL_DISCLAIMER,
        routeId,
        feedMode,
        validInputs: false,
        validationErrors: validation.errors,
        converged: false,
        invalidOperatingCondition: true,
        rejectionReason,
        iterations: 0,
        residualKmolH: Infinity,
        singlePassConversion,
        coConversion: coConversion ?? singlePassConversion,
        co2Conversion: co2Conversion ?? singlePassConversion,
        sepMeohRecovery,
        sepWaterRecovery,
        distMeohRecovery,
        recycleEnabled,
        purgeFraction: rawPurge,
        valvePct,
        freshMass: null,
        freshKmol: null,
        freshMW,
        freshComp,
        freshMoles: null,
        stoichRatioH2Fresh: feedInfo.stoichRatioH2,
        stoichModuleSNFresh: feedInfo.stoichModuleSN,
        limitingReactant: 'INVALID',
        reactorInMass: null,
        reactorInKmol: null,
        reactorInMoles: null,
        reactorInComp: null,
        reactorOutMass: null,
        reactorOutKmol: null,
        reactorOutMoles: null,
        reactorOutComp: null,
        xiCO_KmolH: null,
        xiCO2_KmolH: null,
        totalMeohFormedKmolH: null,
        waterFormedKmolH: null,
        actualX_CO: null,
        actualX_CO2: null,
        actualX_H2: null,
        overallCarbonConversion: null,
        crudeMeohCarbonYield: null,
        refinedMeohCarbonYield: null,
        crudeLiqMass: null,
        crudeLiqKmol: null,
        crudeLiqMoles: null,
        crudeLiqComp: null,
        prodMass: null,
        prodKmol: null,
        prodMoles: null,
        prodComp: null,
        wastewaterMass: null,
        wastewaterKmol: null,
        wastewaterMoles: null,
        wastewaterComp: null,
        purgeMass: null,
        purgeKmol: null,
        purgeMoles: null,
        purgeComp: null,
        recycleMass: null,
        recycleKmol: null,
        recycleMoles: null,
        recycleComp: null,
        overallMassClosureKgH: null,
        mixerMassClosureKgH: null,
        reactorMassClosureKgH: null,
        separatorMassClosureKgH: null,
        splitterMassClosureKgH: null,
        distillationMassClosureKgH: null,
        massClosureKgH: null,
        atomicClosure: null,
        atomicClosureKmolH: null,
        tFeedC,
        tReactorInC: params.tReactorInC ?? D.tReactorInC,
        tReactorOutC: params.tReactorOutC ?? D.tReactorOutC,
        tSeparatorC: params.tSeparatorC ?? D.tSeparatorC,
        tProductC,
        pFeed,
        pLoop,
        pReactorOut,
        pCoolerOut,
        pSepOut,
        pDistillation,
        dpTotalLoop,
        rxn1HeatStdKw: null,
        rxn2HeatStdKw: null,
        reactionHeatStdKjH: null,
        reactionHeatReleaseStdKw: null,
        reactorCoolingDutyKw: null,
        reactorHeatingDutyKw: null,
        effluentCoolerDutyKw: null,
        totalCoolingDutyKw: null,
        cwFlowKgH: null,
        reactorEnergyClosureKw: null,
        compressorWorkKw: null,
        distillationReboilerDutyKw: null,
        rangeWarnings: [rejectionReason]
      };
    }

    // Solve unit basis (100 kmol/h fresh syngas) to determine loop behavior and yield per kmol fresh feed
    const unitFreshKmol = 100.0;
    const unitFreshMoles = freshComp.map(y => y * unitFreshKmol);
    const unitLoop = solveMethanolRecycleLoop(unitFreshMoles, {
      routeId,
      conversionMode,
      singlePassConversion,
      coConversion,
      co2Conversion,
      sepMeohRecovery,
      sepWaterRecovery,
      distMeohRecovery,
      recycleEnabled,
      purgeFraction: rawPurge,
      tReactorOutC: params.tReactorOutC ?? D.tReactorOutC,
      pLoopBar: pLoop
    });

    if (!unitLoop.converged || unitLoop.invalidZeroPurgeWithInerts || !unitLoop.rxn) {
      const rejectionReason = unitLoop.invalidZeroPurgeWithInerts
        ? `INVALID OPERATING CONDITION REJECTED: Recycle = ON with non-condensable inerts/unreacted gas and Purge = 0% has no physical steady-state solution (inerts accumulate without bound: F_Inert,in > 0 while F_Inert,out = 0). Specify a positive purge fraction (e.g. 1–15%) or switch Recycle OFF.`
        : `NON-CONVERGENT OPERATING CONDITION REJECTED: Recycle tear stream did not converge within ${unitLoop.iterations} iterations (residual = ${num(unitLoop.residual, 4)} kmol/h). Increase purge fraction or single-pass conversion.`;
      return {
        modelType: C.MODEL_TYPE,
        disclaimer: C.MODEL_DISCLAIMER,
        routeId,
        feedMode,
        validInputs: true,
        validationErrors: [],
        converged: false,
        invalidOperatingCondition: true,
        rejectionReason,
        iterations: unitLoop.iterations,
        residualKmolH: unitLoop.residual,
        singlePassConversion,
        coConversion: coConversion ?? singlePassConversion,
        co2Conversion: co2Conversion ?? singlePassConversion,
        sepMeohRecovery,
        sepWaterRecovery,
        distMeohRecovery,
        recycleEnabled,
        purgeFraction: rawPurge,
        valvePct,
        freshMass: null,
        freshKmol: null,
        freshMW,
        freshComp,
        freshMoles: null,
        stoichRatioH2Fresh: feedInfo.stoichRatioH2,
        stoichModuleSNFresh: feedInfo.stoichModuleSN,
        limitingReactant: 'NON-CONVERGENT',
        reactorInMass: null,
        reactorInKmol: null,
        reactorInMoles: null,
        reactorInComp: null,
        reactorOutMass: null,
        reactorOutKmol: null,
        reactorOutMoles: null,
        reactorOutComp: null,
        xiCO_KmolH: null,
        xiCO2_KmolH: null,
        totalMeohFormedKmolH: null,
        waterFormedKmolH: null,
        actualX_CO: null,
        actualX_CO2: null,
        actualX_H2: null,
        overallCarbonConversion: null,
        crudeMeohCarbonYield: null,
        refinedMeohCarbonYield: null,
        crudeLiqMass: null,
        crudeLiqKmol: null,
        crudeLiqMoles: null,
        crudeLiqComp: null,
        prodMass: null,
        prodKmol: null,
        prodMoles: null,
        prodComp: null,
        wastewaterMass: null,
        wastewaterKmol: null,
        wastewaterMoles: null,
        wastewaterComp: null,
        purgeMass: null,
        purgeKmol: null,
        purgeMoles: null,
        purgeComp: null,
        recycleMass: null,
        recycleKmol: null,
        recycleMoles: null,
        recycleComp: null,
        overallMassClosureKgH: null,
        mixerMassClosureKgH: null,
        reactorMassClosureKgH: null,
        separatorMassClosureKgH: null,
        splitterMassClosureKgH: null,
        distillationMassClosureKgH: null,
        massClosureKgH: null,
        atomicClosure: null,
        atomicClosureKmolH: null,
        tFeedC,
        tReactorInC: params.tReactorInC ?? D.tReactorInC,
        tReactorOutC: params.tReactorOutC ?? D.tReactorOutC,
        tSeparatorC: params.tSeparatorC ?? D.tSeparatorC,
        tProductC,
        pFeed,
        pLoop,
        pReactorOut,
        pCoolerOut,
        pSepOut,
        pDistillation,
        dpTotalLoop,
        rxn1HeatStdKw: null,
        rxn2HeatStdKw: null,
        reactionHeatStdKjH: null,
        reactionHeatReleaseStdKw: null,
        reactorCoolingDutyKw: null,
        reactorHeatingDutyKw: null,
        effluentCoolerDutyKw: null,
        totalCoolingDutyKw: null,
        cwFlowKgH: null,
        reactorEnergyClosureKw: null,
        compressorWorkKw: null,
        distillationReboilerDutyKw: null,
        rangeWarnings: [rejectionReason]
      };
    }

    const unitProdMass = unitLoop.prodMoles[3] * MW[3];
    let freshKmol = 0;
    let freshMass = 0;

    if (feedMode === 'target') {
      const targetProdKgH = Math.max(0.01, Number(params.targetProdKgH ?? params.targetKgH ?? D.targetProdKgH));
      if (unitProdMass > 1e-12) {
        const scale = targetProdKgH / unitProdMass;
        freshKmol = unitFreshKmol * scale;
        freshMass = freshKmol * freshMW;
      } else {
        freshMass = Math.max(0.01, Number(params.freshFeedKgH ?? D.freshFeedKgH));
        freshKmol = freshMass / freshMW;
      }
    } else {
      freshMass = Math.max(0.01, Number(params.freshFeedKgH ?? D.freshFeedKgH));
      freshKmol = freshMass / freshMW;
    }

    const scaleFactor = freshKmol / unitFreshKmol;
    const scaleVec = v => v.map(x => x * scaleFactor);

    const freshMoles = scaleVec(unitFreshMoles);
    const reactorInMoles = scaleVec(unitLoop.rxn.inletMoles);
    const reactorOutMoles = scaleVec(unitLoop.rxn.outletMoles);
    const crudeLiqMolesRaw = scaleVec(unitLoop.crudeLiqMoles);
    const ovhdMoles = scaleVec(unitLoop.ovhdMoles);
    const prodMolesUnthrottled = scaleVec(unitLoop.prodMoles);
    const wastewaterMoles = scaleVec(unitLoop.wastewaterMoles);
    const purgeMoles = scaleVec(unitLoop.purgeMoles);
    const recycleMoles = scaleVec(unitLoop.recycleMoles);

    // Valve throttling (XV-301): throttled refined methanol remains in internal buffer/recycle without violating mass conservation
    const prodMoles = prodMolesUnthrottled.map(x => x * valveFactor);
    const throttledMoles = prodMolesUnthrottled.map(x => x * (1 - valveFactor));

    const massOf = v => v.reduce((acc, m, i) => acc + m * MW[i], 0);
    const sumOf = v => v.reduce((a, b) => a + b, 0);
    const compOf = v => {
      const s = sumOf(v);
      return s > 1e-15 ? v.map(x => x / s) : [0, 0, 0, 0, 0, 0];
    };

    const reactorInMass = massOf(reactorInMoles);
    const reactorOutMass = massOf(reactorOutMoles);
    const crudeLiqMass = massOf(crudeLiqMolesRaw);
    const ovhdMass = massOf(ovhdMoles);
    const prodMassUnthrottled = massOf(prodMolesUnthrottled);
    const prodMass = massOf(prodMoles);
    const throttledMass = massOf(throttledMoles);
    const wastewaterMass = massOf(wastewaterMoles);
    const purgeMass = massOf(purgeMoles);
    const recycleMass = massOf(recycleMoles);

    const xiCO_KmolH = unitLoop.rxn.xiCO_KmolH * scaleFactor;
    const xiCO2_KmolH = unitLoop.rxn.xiCO2_KmolH * scaleFactor;
    const totalMeohFormedKmolH = xiCO_KmolH + xiCO2_KmolH;
    const waterFormedKmolH = xiCO2_KmolH;

    // Mass balance closures across each unit and overall plant boundary:
    // 1. Overall External Plant Boundary: Fresh Feed == Delivered Product + Throttled Product + Wastewater + Purge
    //    (Internal recycle is an internal tear stream and is strictly excluded from the external boundary)
    // 2. Recycle Mixer Tear Boundary: Fresh Feed + Converged Recycle == Reactor Inlet
    // 3. Reactor R-201 Boundary: Reactor Inlet == Reactor Outlet
    // 4. HP Separator V-201 Boundary: Reactor Outlet == Crude Liquid + Overhead Gas
    // 5. Purge/Recycle Splitter Boundary: Overhead Gas == Purge Gas + Recycle Gas
    // 6. Distillation C-301/C-302 Boundary: Crude Liquid == Unthrottled Refined Product + Wastewater Bottoms
    const mixerMassClosureKgH = Math.abs((freshMass + recycleMass) - reactorInMass);
    const reactorMassClosureKgH = Math.abs(reactorInMass - reactorOutMass);
    const separatorMassClosureKgH = Math.abs(reactorOutMass - (crudeLiqMass + ovhdMass));
    const splitterMassClosureKgH = Math.abs(ovhdMass - (purgeMass + recycleMass));
    const distillationMassClosureKgH = Math.abs(crudeLiqMass - (prodMassUnthrottled + wastewaterMass));
    const overallMassClosureKgH = Math.abs(freshMass - (prodMass + throttledMass + wastewaterMass + purgeMass));
    const massClosureKgH = Math.max(
      mixerMassClosureKgH,
      reactorMassClosureKgH,
      separatorMassClosureKgH,
      splitterMassClosureKgH,
      distillationMassClosureKgH,
      overallMassClosureKgH
    );

    // Exact Elemental / Atomic Conservation (C, H, O, Inert) between Fresh Feed and (Product + Throttled + Wastewater + Purge)
    const outTotalMoles = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6; i++) {
      outTotalMoles[i] = prodMoles[i] + throttledMoles[i] + wastewaterMoles[i] + purgeMoles[i];
    }
    const cAtomIn = freshMoles[0] + freshMoles[1] + freshMoles[3];
    const cAtomOut = outTotalMoles[0] + outTotalMoles[1] + outTotalMoles[3];
    const hAtomIn = 2 * freshMoles[2] + 4 * freshMoles[3] + 2 * freshMoles[4];
    const hAtomOut = 2 * outTotalMoles[2] + 4 * outTotalMoles[3] + 2 * outTotalMoles[4];
    const oAtomIn = freshMoles[0] + 2 * freshMoles[1] + freshMoles[3] + freshMoles[4];
    const oAtomOut = outTotalMoles[0] + 2 * outTotalMoles[1] + outTotalMoles[3] + outTotalMoles[4];
    const inertIn = freshMoles[5];
    const inertOut = outTotalMoles[5];

    const atomicClosure = {
      C_kmolH: Math.abs(cAtomIn - cAtomOut),
      H_kmolH: Math.abs(hAtomIn - hAtomOut),
      O_kmolH: Math.abs(oAtomIn - oAtomOut),
      Inert_kmolH: Math.abs(inertIn - inertOut),
      C: Math.abs(cAtomIn - cAtomOut),
      H: Math.abs(hAtomIn - hAtomOut),
      O: Math.abs(oAtomIn - oAtomOut),
      Inert: Math.abs(inertIn - inertOut)
    };
    const atomicClosureKmolH = Math.max(
      atomicClosure.C_kmolH,
      atomicClosure.H_kmolH,
      atomicClosure.O_kmolH,
      atomicClosure.Inert_kmolH
    );

    // Distinct Carbon Conversion and Carbon Yield Metrics:
    // - overallCarbonConversion: fraction of fresh carbon oxides (CO + CO2) chemically converted in R-201
    //   = (xi_CO + xi_CO2) / (F_CO,fresh + F_CO2,fresh)
    // - crudeMeohCarbonYield: fraction of fresh carbon oxides recovered as condensed crude liquid CH3OH in V-201
    //   (differs from overallCarbonConversion by uncondensed CH3OH vapor lost in the purge stream)
    // - refinedMeohCarbonYield: fraction of fresh carbon oxides recovered as refined top product CH3OH in C-301/C-302
    //   (differs from crudeMeohCarbonYield by the 1 - distMeohRecovery fraction lost in wastewater bottoms)
    const freshCarbonKmol = freshMoles[0] + freshMoles[1];
    const overallCarbonConversion = freshCarbonKmol > 1e-15
      ? clamp((xiCO_KmolH + xiCO2_KmolH) / freshCarbonKmol, 0, 1)
      : 0;
    const crudeMeohCarbonYield = freshCarbonKmol > 1e-15
      ? clamp((crudeLiqMolesRaw[3] - freshMoles[3]) / freshCarbonKmol, 0, 1)
      : 0;
    const refinedMeohCarbonYield = freshCarbonKmol > 1e-15
      ? clamp((prodMolesUnthrottled[3] - freshMoles[3]) / freshCarbonKmol, 0, 1)
      : 0;

    // Reaction enthalpy & cooling energetics
    const scaledRxn = {
      ...unitLoop.rxn,
      inletMoles: reactorInMoles,
      outletMoles: reactorOutMoles,
      xiCO_KmolH,
      xiCO2_KmolH
    };
    const energetics = solveMethanolReactionEnergetics(scaledRxn, ovhdMoles, crudeLiqMolesRaw, params);

    // Operating-range advisories
    const rangeWarnings = [];
    if (singlePassConversion < C.OPERATING_BOUNDS.singlePassConversion.typicalMin ||
        singlePassConversion > C.OPERATING_BOUNDS.singlePassConversion.typicalMax) {
      rangeWarnings.push(
        `Prescribed single-pass conversion (${num(singlePassConversion * 100, 1)}%) is outside typical Cu/ZnO/Al₂O₃ industrial range (10–50% per pass).`
      );
    }
    if (unitLoop.rxn.h2Limited) {
      rangeWarnings.push(
        `Reactor feed is H₂-deficient (stoichiometric ratio H₂/(2·CO+3·CO₂) = ${num(unitLoop.rxn.stoichRatioH2, 2)} < 1.0); CO/CO₂ conversion is bounded by available H₂.`
      );
    }
    if (pLoop < C.OPERATING_BOUNDS.pLoopBar.typicalMin || pLoop > C.OPERATING_BOUNDS.pLoopBar.typicalMax) {
      rangeWarnings.push(
        `Synthesis loop pressure (${num(pLoop, 1)} bar(a)) is outside typical low-pressure methanol synthesis range (50–110 bar(a)).`
      );
    }
    if (energetics.tReactorOutC < C.OPERATING_BOUNDS.tReactorOutC.typicalMin ||
        energetics.tReactorOutC > C.OPERATING_BOUNDS.tReactorOutC.typicalMax) {
      rangeWarnings.push(
        `Converter outlet temperature (${num(energetics.tReactorOutC, 1)} °C) is outside typical Cu/ZnO/Al₂O₃ window (220–280 °C; sintering risk > 300 °C).`
      );
    }
    if (valvePct < 100) {
      rangeWarnings.push(
        `Product valve throttled to ${num(valvePct, 0)}%; ${num(throttledMass, 2)} kg/h methanol retained in internal tank recycle.`
      );
    }

    return {
      modelType: isEquilibrium ? METHANOL_CONSTANTS.MODEL_TYPE_EQUILIBRIUM : C.MODEL_TYPE,
      disclaimer: isEquilibrium ? METHANOL_CONSTANTS.MODEL_DISCLAIMER_EQUILIBRIUM : C.MODEL_DISCLAIMER,
      routeId,
      feedMode,
      validInputs: true,
      validationErrors: [],
      converged: true,
      invalidOperatingCondition: false,
      rejectionReason: null,
      iterations: unitLoop.iterations,
      residualKmolH: unitLoop.residual * scaleFactor,
      singlePassConversion: isEquilibrium ? unitLoop.rxn.actualX_Carbon : singlePassConversion,
      isEquilibrium,
      conversionMode: isEquilibrium ? 'equilibrium' : 'prescribed',
      coConversion: coConversion ?? singlePassConversion,
      co2Conversion: co2Conversion ?? singlePassConversion,
      sepMeohRecovery,
      sepWaterRecovery,
      sepLiquidRecovery: sepMeohRecovery,
      distMeohRecovery,
      recycleEnabled,
      purgeFraction: unitLoop.effectivePurgeFrac,
      valvePct,
      valveFactor,
      freshMass,
      freshKmol,
      freshMW,
      freshComp,
      freshMoles,
      stoichRatioH2Fresh: feedInfo.stoichRatioH2,
      stoichModuleSNFresh: feedInfo.stoichModuleSN,
      snFresh: feedInfo.stoichModuleSN,
      limitingReactant: unitLoop.rxn.limitingReactant,
      stoichRatioH2ReactorIn: unitLoop.rxn.stoichRatioH2,
      stoichModuleSNReactorIn: unitLoop.rxn.stoichModuleSN,
      snReactorIn: unitLoop.rxn.stoichModuleSN,
      h2Limited: unitLoop.rxn.h2Limited,
      reactorInMass,
      reactorInKmol: sumOf(reactorInMoles),
      reactorInMoles,
      reactorInComp: compOf(reactorInMoles),
      reactorOutMass,
      reactorOutKmol: sumOf(reactorOutMoles),
      reactorOutMoles,
      reactorOutComp: compOf(reactorOutMoles),
      xiCO_KmolH,
      xiCO2_KmolH,
      extentCOKmolH: xiCO_KmolH,
      extentCO2KmolH: xiCO2_KmolH,
      totalMeohFormedKmolH,
      extentTotalMeOHKmolH: totalMeohFormedKmolH,
      waterFormedKmolH,
      actualX_CO: unitLoop.rxn.actualX_CO,
      actualX_CO2: unitLoop.rxn.actualX_CO2,
      actualX_H2: unitLoop.rxn.actualX_H2,
      actualX_Carbon: unitLoop.rxn.actualX_Carbon,
      overallCarbonConversion,
      crudeMeohCarbonYield,
      refinedMeohCarbonYield,
      crudeLiqMass,
      crudeLiquidMass: crudeLiqMass,
      crudeLiqKmol: sumOf(crudeLiqMolesRaw),
      crudeLiquidKmol: sumOf(crudeLiqMolesRaw),
      crudeLiqMoles: crudeLiqMolesRaw,
      crudeLiqComp: compOf(crudeLiqMolesRaw),
      ovhdMass,
      overheadMass: ovhdMass,
      ovhdKmol: sumOf(ovhdMoles),
      ovhdMoles,
      ovhdComp: compOf(ovhdMoles),
      prodMass,
      prodMassUnthrottled,
      throttledMass,
      prodKmol: sumOf(prodMoles),
      prodMoles,
      prodComp: compOf(prodMoles),
      wastewaterMass,
      wastewaterKmol: sumOf(wastewaterMoles),
      wastewaterMoles,
      wastewaterComp: compOf(wastewaterMoles),
      purgeMass,
      purgeKmol: sumOf(purgeMoles),
      purgeMoles,
      purgeComp: compOf(purgeMoles),
      recycleMass,
      recycleKmol: sumOf(recycleMoles),
      recycleMoles,
      recycleComp: compOf(recycleMoles),
      overallMassClosureKgH,
      mixerMassClosureKgH,
      reactorMassClosureKgH,
      separatorMassClosureKgH,
      splitterMassClosureKgH,
      distillationMassClosureKgH,
      massClosureKgH,
      atomicClosure,
      atomicClosureKmolH,
      tFeedC,
      tReactorInC: energetics.tReactorInC,
      tReactorOutC: energetics.tReactorOutC,
      tSeparatorC: energetics.tSeparatorC,
      tSepC: energetics.tSeparatorC,
      tProductC,
      pFeed,
      pLoop,
      pReactorOut,
      pCoolerOut,
      pSepOut,
      pDistillation,
      pProduct: pDistillation,
      dpTotalLoop,
      rxn1HeatStdKw: energetics.rxn1HeatStdKw,
      rxn2HeatStdKw: energetics.rxn2HeatStdKw,
      reactionHeatStdKjH: energetics.reactionHeatStdKjH,
      reactionHeatReleaseStdKw: energetics.reactionHeatReleaseStdKw,
      deltaHSensReactorKw: energetics.deltaHSensReactorKw,
      hTotInKw: energetics.hTotInKw,
      hTotOutKw: energetics.hTotOutKw,
      reactorCoolingDutyKw: energetics.reactorCoolingDutyKw,
      reactorHeatingDutyKw: energetics.reactorHeatingDutyKw,
      effluentCoolerDutyKw: energetics.effluentCoolerDutyKw,
      condenserSensibleDutyKw: energetics.effluentCoolerDutyKw,
      totalCoolingDutyKw: energetics.totalCoolingDutyKw,
      cwFlowKgH: energetics.cwFlowKgH,
      reactorEnergyClosureKw: energetics.reactorEnergyClosureKw,
      // Explicitly NOT MODELED quantities
      compressorWorkKw: null,
      distillationReboilerDutyKw: null,
      equilibriumConversionPredicted: isEquilibrium
        ? unitLoop.rxn.actualX_Carbon
        : (unitLoop.rxn.equilibriumConversionPredicted ?? null),
      rangeWarnings
    };
  }

  /**
   * Validates two independent reference benchmark cases for Stage 2B-2 Methanol Synthesis:
   *   - Case A (Conventional Syngas m-gas, Recycle ON, X_sp = 25%, Purge = 5%)
   *   - Case B (e-Methanol CO2 + 3H2 m-e, Single-Pass, X_sp = 30%)
   */
  function validateMethanolBenchmark() {
    const caseA = solveMethanolSynthesis({
      routeId: 'm-gas',
      feedMode: 'feed',
      freshFeedKgH: 250.0,
      sepMeohRecovery: 0.96,
      sepWaterRecovery: 0.98,
      distMeohRecovery: 0.995,
      recycleEnabled: true,
      purgeFraction: 0.05,
      pLoopBar: 50.0,
      tReactorInC: 200.0,
      tReactorOutC: 226.85
    });
    const caseB = solveMethanolSynthesis({
      routeId: 'm-e',
      feedMode: 'feed',
      freshFeedKgH: 250.0,
      singlePassConversion: 0.30,
      recycleEnabled: false
    });
    const pass =
      caseA.converged &&
      caseA.massClosureKgH < 1e-8 &&
      caseA.atomicClosureKmolH < 1e-8 &&
      caseA.reactorEnergyClosureKw < 1e-9 &&
      Math.abs(caseA.prodMass - 189.990334) < 1e-4 &&
      caseB.converged &&
      caseB.massClosureKgH < 1e-9 &&
      caseB.atomicClosureKmolH < 1e-9 &&
      Math.abs(caseB.prodMass - 44.843508) < 1e-4;
    return { pass, caseA, caseB };
  }

  /**
   * Resolves stream flow, temperature, pressure, composition, and scientific provenance
   * for any PFD edge on a Methanol route (m-gas, m-e, m-bio), guaranteeing exact node-by-node
   * mass and species conservation across all equipment units.
   */
  function resolveMethanolStreamValues(e, context) {
    const nodes = (context && context.nodes) || [];
    const meoh = (context && context.meohResult) || null;
    const spec = e && e.spec;
    const hasSpec =
      spec &&
      (spec.flow !== null ||
        spec.temperature !== null ||
        spec.pressure !== null ||
        Boolean(spec.composition));

    if (hasSpec) {
      return {
        flow: spec.flow,
        temperature: spec.temperature,
        pressure: spec.pressure,
        comp: null,
        compText: spec.composition || 'Unspecified',
        quality: 'USER SPECIFIED',
        source: spec.source || 'Entered manually by engineer'
      };
    }

    if (!meoh) {
      return {
        flow: null,
        temperature: null,
        pressure: null,
        comp: null,
        compText: 'UNSOLVED — NO METHANOL SOLVER RESULT',
        quality: 'UNSOLVED · NO ACTIVE MODEL',
        source: 'Methanol solver not active'
      };
    }

    if (!meoh.converged || meoh.invalidOperatingCondition) {
      const reason =
        meoh.rejectionReason ||
        (meoh.rangeWarnings && meoh.rangeWarnings[0]) ||
        'Recycle loop did not converge; no physical steady-state solution exists for these inputs.';
      return {
        flow: null,
        temperature: null,
        pressure: null,
        comp: null,
        compText: 'INVALID / NON-CONVERGENT OPERATING CONDITION',
        quality: 'INVALID / NON-CONVERGENT · NO STEADY-STATE SOLUTION',
        source: reason
      };
    }

    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
    const src = byId[e.from];
    const dst = byId[e.to];
    const srcTag = src?.tag || '';
    const dstTag = dst?.tag || '';
    const kind = e.kind || 'process';

    let flow = meoh.freshMass;
    let comp = meoh.freshComp;
    let temperature = meoh.tFeedC;
    let pressure = meoh.pFeed;
    let quality = 'STAGE 2B-2 • SIMPLIFIED STEADY-STATE (PRESCRIBED CONVERSION)';

    if (kind === 'recycle') {
      // Unreacted overhead syngas recycle from V-201 to loop compressor (K-201 / K-101)
      flow = meoh.recycleMass;
      comp = meoh.recycleComp;
      temperature = meoh.tSeparatorC;
      pressure = meoh.pSepOut;
    } else if (
      srcTag === 'V-201' &&
      (kind === 'waste' || e.to === 'B0' || /PURGE|WASTE-1/i.test(dstTag + ' ' + (e.label || '')))
    ) {
      // Synthesis loop purge gas from V-201 overhead splitter
      flow = meoh.purgeMass;
      comp = meoh.purgeComp;
      temperature = meoh.tSeparatorC;
      pressure = 1.013;
    } else if (
      (srcTag === 'C-301' || srcTag === 'C-302') &&
      (kind === 'waste' || kind === 'byproduct' || e.to === 'B1' || /WASTE|WATER|BOTTOMS|OVERHEAD/i.test(dstTag + ' ' + (e.label || '')))
    ) {
      // Distillation wastewater / unrecovered bottoms branch leaving refining column (C-302 on m-gas, C-301 on m-e/m-bio).
      // Includes any throttled product mass when XV-201 < 100% so all downstream nodes conserve mass exactly.
      const combinedMoles = meoh.crudeLiqMoles.map((m, idx) => Math.max(0, m - meoh.prodMoles[idx]));
      const combinedSum = combinedMoles.reduce((a, b) => a + b, 0);
      flow = meoh.wastewaterMass + (meoh.throttledMass || 0);
      comp = combinedSum > 1e-15 ? combinedMoles.map(x => x / combinedSum) : meoh.wastewaterComp;
      temperature = meoh.tProductC;
      pressure = meoh.pDistillation;
      quality = 'STAGE 2B-2 • FIXED COMPONENT SPLIT (VLE & REBOILER DUTY NOT MODELED)';
    } else if ((srcTag === 'K-201' || srcTag === 'K-101') && dstTag === 'R-201') {
      // Mixed synthesis feed entering Methanol converter R-201 (Fresh Makeup + Recycle)
      flow = meoh.reactorInMass;
      comp = meoh.reactorInComp;
      temperature = meoh.tReactorInC;
      pressure = meoh.pLoop;
    } else if (srcTag === 'R-201') {
      // Converter R-201 hot effluent (to E-201 on m-gas/m-e, or directly to V-201 on m-bio)
      flow = meoh.reactorOutMass;
      comp = meoh.reactorOutComp;
      temperature = meoh.tReactorOutC;
      pressure = meoh.pReactorOut;
    } else if (srcTag === 'E-201' || dstTag === 'V-201') {
      // Chilled reactor effluent entering HP separator V-201
      flow = meoh.reactorOutMass;
      comp = meoh.reactorOutComp;
      temperature = meoh.tSeparatorC;
      pressure = meoh.pCoolerOut;
    } else if (
      (srcTag === 'V-201' && dstTag === 'C-301') ||
      (srcTag === 'C-301' && dstTag === 'C-302')
    ) {
      // Condensed crude liquid methanol + water feed to distillation section
      flow = meoh.crudeLiqMass;
      comp = meoh.crudeLiqComp;
      temperature = meoh.tSeparatorC;
      pressure = meoh.pDistillation;
      quality = 'STAGE 2B-2 • CRUDE LIQUID SPLIT (FLASH VLE & COLUMN STAGES NOT MODELED)';
    } else if (
      srcTag === 'C-302' ||
      (srcTag === 'C-301' && dstTag === 'TK-301') ||
      srcTag === 'TK-301' ||
      srcTag === 'XV-201' ||
      dst?.id === 'OUT' ||
      dst?.type === 'product'
    ) {
      // Refined methanol product stream to storage TK-301, valve XV-201, and PRODUCT boundary
      flow = meoh.prodMass;
      comp = meoh.prodComp;
      temperature = meoh.tProductC;
      pressure = meoh.pDistillation;
    } else {
      // Upstream fresh syngas preparation chain (SRC -> F-101 -> R-101 -> K-201 on m-gas, SRC -> E-101 -> K-101 on m-e, SRC -> H-101 -> G-101 -> F-101 -> K-101 on m-bio)
      flow = meoh.freshMass;
      comp = meoh.freshComp;
      temperature = meoh.tFeedC;
      pressure = meoh.pFeed;
      quality = 'STAGE 2B-2 • MAKEUP SYNGAS BASIS (UPSTREAM PREP KINETICS NOT MODELED)';
    }

    return {
      flow,
      temperature,
      pressure,
      comp,
      compText: compositionTextMethanol(comp),
      quality,
      source: `${meoh.modelType} (${meoh.routeId}): X_sp=${num(meoh.singlePassConversion * 100, 1)}% (Prescribed), Sep MeOH Rec=${num(meoh.sepMeohRecovery * 100, 1)}%, Dist Rec=${num(meoh.distMeohRecovery * 100, 2)}%, ${
        meoh.recycleEnabled
          ? `Recycle ON (Purge=${num(meoh.purgeFraction * 100, 1)}%, Overall Carbon Conv=${num(meoh.overallCarbonConversion * 100, 1)}%)`
          : 'Single-Pass (Recycle OFF)'
      }`
    };
  }

  return Object.freeze({
    METHANOL_CONSTANTS,
    num,
    clamp,
    canSolveMethanolRoute,
    compositionTextMethanol,
    validateMethanolInputs,
    normalizeMethanolFeedComposition,
    solveMethanolReactorSinglePass,
    solveMethanolRecycleLoop,
    solveMethanolReactionEnergetics,
    solveMethanolSynthesis,
    validateMethanolBenchmark,
    resolveMethanolStreamValues
  });
});
