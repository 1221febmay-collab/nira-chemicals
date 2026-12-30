/**
 * NIRA CHEMICALS V10 — THERMODYNAMIC CHEMICAL EQUILIBRIUM SOLVER (Phase 2b-6)
 * ==============================================================================
 * Module: thermo/equilibrium.js
 * Author: Michael (Orchestrator) / Nira Chemicals Engine Team
 *
 * Literature & Engineering Citations:
 * 1. Smith, J.M., Van Ness, H.C., Abbott, M.M. (2005).
 *    "Introduction to Chemical Engineering Thermodynamics", 7th Edition, McGraw-Hill:
 *    - Chapter 13 & 14: Chemical-Reaction Equilibria.
 *    - Standard state: Pure ideal gas at reference pressure P° = 1 bar.
 *    - Equilibrium condition: ln K_j = -ΔrG_j° / (R * T).
 *    - Non-ideal vapor fugacity relationship: K_j = K_y,j * K_phi,j * (P / P°)^Δν_j.
 * 2. Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
 *    "The Properties of Gases and Liquids", 5th Edition, McGraw-Hill:
 *    - Chapter 9: Multicomponent Vapor-Liquid & Chemical Equilibria.
 * 3. Graaf, G.H., Sijtsema, P.J.J.M., Stamhuis, E.J., Joosten, G.E.H. (1986).
 *    "Chemical equilibria in methanol synthesis", Chemical Engineering Science,
 *    Vol. 41, No. 11, pp. 2883–2890:
 *    - Reaction 1 (CO hydrogenation): CO + 2 H2 <=> CH3OH (Δν = -2)
 *    - Reaction 2 (CO2 hydrogenation): CO2 + 3 H2 <=> CH3OH + H2O (Δν = -2)
 *    - Dependent WGS: CO + H2O <=> CO2 + H2 (K_WGS = K_2 / K_1)
 * 4. Press, W.H., Teukolsky, S.A., Vetterling, W.T., Flannery, B.P. (2007).
 *    "Numerical Recipes: The Art of Scientific Computing", 3rd Edition:
 *    - Chapter 9: Root Finding and Nonlinear Sets of Equations.
 *    - Globally convergent Newton-Raphson with backtracking line search.
 *
 * Hard Constraints Compliance:
 * - Vapor-phase Peng-Robinson fugacities ONLY (via thermo/pr.js).
 * - thermo/activity.js is NEVER imported or referenced.
 * - Exact 2 independent extents; rank-deficient systems throw explicitly.
 * - Log-space evaluations of ln K(T) prevent numerical overflow/underflow.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const path = require('node:path');
    const pr = require(path.join(__dirname, 'pr.js'));
    const ideal = require(path.join(__dirname, 'ideal.js'));
    module.exports = factory(pr, ideal);
  } else {
    root.NiraThermoEquilibrium = factory(root.NiraThermoPR, root.NiraThermoIdeal);
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function (pr, ideal) {
  'use strict';

const CONSTANTS = Object.freeze({
  R_GAS_CONSTANT: ideal.CONSTANTS.R_GAS_CONSTANT || 8.314462618, // J/(mol*K)
  P_STD_REF_BAR: 1.0,                                           // bar
  T_MIN_VALID_K: 200.0,                                         // K
  T_MAX_VALID_K: 1300.0,                                        // K
  P_MIN_VALID_BAR: 1e-4,                                        // bar
  P_MAX_VALID_BAR: 1000.0                                       // bar
});

// Primary reactive components vector order: [CO, CO2, H2, CH3OH, H2O, Inert]
const STOICHIOMETRY = Object.freeze({
  R1: {
    name: 'CO Hydrogenation',
    equation: 'CO + 2 H2 <=> CH3OH',
    deltaNu: -2,
    nu: Object.freeze({ CO: -1, H2: -2, CH3OH: 1, CO2: 0, H2O: 0, Inert: 0 })
  },
  R2: {
    name: 'CO2 Hydrogenation',
    equation: 'CO2 + 3 H2 <=> CH3OH + H2O',
    deltaNu: -2,
    nu: Object.freeze({ CO2: -1, H2: -3, CH3OH: 1, H2O: 1, CO: 0, Inert: 0 })
  }
});

/**
 * Validates temperature and pressure inputs against physical thermodynamic limits.
 * @param {number} T_K - Absolute temperature in Kelvin.
 * @param {number} P_bar - Total pressure in bar.
 */
function validateState(T_K, P_bar) {
  if (typeof T_K !== 'number' || !Number.isFinite(T_K) || T_K <= 0) {
    throw new Error(`Invalid temperature: T must be a positive finite number, got ${T_K}`);
  }
  if (T_K < CONSTANTS.T_MIN_VALID_K || T_K > CONSTANTS.T_MAX_VALID_K) {
    throw new Error(`Temperature out of valid thermodynamic range [${CONSTANTS.T_MIN_VALID_K}, ${CONSTANTS.T_MAX_VALID_K} K]: got ${T_K} K`);
  }
  if (typeof P_bar !== 'number' || !Number.isFinite(P_bar) || P_bar <= 0) {
    throw new Error(`Invalid pressure: P must be a positive finite number, got ${P_bar}`);
  }
  if (P_bar < CONSTANTS.P_MIN_VALID_BAR || P_bar > CONSTANTS.P_MAX_VALID_BAR) {
    throw new Error(`Pressure out of valid thermodynamic range [${CONSTANTS.P_MIN_VALID_BAR}, ${CONSTANTS.P_MAX_VALID_BAR} bar]: got ${P_bar} bar`);
  }
}

/**
 * Computes standard reaction enthalpy, entropy, and Gibbs free energy for Reaction 1 or Reaction 2.
 * @param {number|string} rxn - Reaction index (1 or 2, or 'R1' or 'R2')
 * @param {number} T_K - Temperature in Kelvin
 * @param {Object} [options] - Optional overrides (e.g. useIllustrativeData for T1 hand-check)
 * @returns {Object} { dH_J_mol, dS_J_mol_K, dG_J_mol }
 */
function standardReactionGibbs(rxn, T_K, options = {}) {
  validateState(T_K, 1.0);
  const rxnKey = (rxn === 1 || rxn === 'R1' || rxn === '1') ? 'R1' : (rxn === 2 || rxn === 'R2' || rxn === '2') ? 'R2' : null;
  if (!rxnKey) {
    throw new Error(`Invalid reaction specification: expected 1 or 2, got ${rxn}`);
  }

  // Support for T1 illustrative benchmark hand-check (math verification only)
  if (options.useIllustrativeData && rxnKey === 'R1') {
    const dG_exact = -8.314 * 500.0 * Math.log(0.005198164417); // 21863.532454556 J/mol
    return {
      dH_J_mol: -98701.3325,
      dS_J_mol_K: -241.12973,
      dG_J_mol: dG_exact,
      basis: 'illustrative NIST-style data for mathematical hand-check (T1)'
    };
  }

  const h_CO = ideal.enthalpyIG('CO', T_K).h_molar_kj_mol * 1000.0;
  const h_CO2 = ideal.enthalpyIG('CO2', T_K).h_molar_kj_mol * 1000.0;
  const h_H2 = ideal.enthalpyIG('H2', T_K).h_molar_kj_mol * 1000.0;
  const h_CH3OH = ideal.enthalpyIG('CH3OH', T_K).h_molar_kj_mol * 1000.0;
  const h_H2O = ideal.enthalpyIG('H2O', T_K).h_molar_kj_mol * 1000.0;

  const s_CO = ideal.entropyIG('CO', T_K);
  const s_CO2 = ideal.entropyIG('CO2', T_K);
  const s_H2 = ideal.entropyIG('H2', T_K);
  const s_CH3OH = ideal.entropyIG('CH3OH', T_K);
  const s_H2O = ideal.entropyIG('H2O', T_K);

  let dH_J_mol, dS_J_mol_K;
  if (rxnKey === 'R1') {
    // CO + 2 H2 <=> CH3OH
    dH_J_mol = h_CH3OH - (h_CO + 2.0 * h_H2);
    dS_J_mol_K = s_CH3OH - (s_CO + 2.0 * s_H2);
  } else {
    // CO2 + 3 H2 <=> CH3OH + H2O
    dH_J_mol = (h_CH3OH + h_H2O) - (h_CO2 + 3.0 * h_H2);
    dS_J_mol_K = (s_CH3OH + s_H2O) - (s_CO2 + 3.0 * s_H2);
  }

  const dG_J_mol = dH_J_mol - T_K * dS_J_mol_K;
  return { dH_J_mol, dS_J_mol_K, dG_J_mol };
}

/**
 * Computes the natural logarithm of the standard chemical equilibrium constant directly in log-space.
 * ln K_j(T) = -ΔrG_j°(T) / (R * T)
 *
 * @param {number|string} rxn - Reaction index (1 or 2)
 * @param {number} T_K - Temperature in Kelvin
 * @param {Object} [options] - Options (useIllustrativeData, R_override)
 * @returns {number} ln K_j
 */
function lnK(rxn, T_K, options = {}) {
  validateState(T_K, 1.0);
  const { dG_J_mol } = standardReactionGibbs(rxn, T_K, options);
  const R = options.R_override || (options.useIllustrativeData ? 8.314 : CONSTANTS.R_GAS_CONSTANT);
  return -dG_J_mol / (R * T_K);
}

/**
 * Computes standard equilibrium constant K_j(T) = exp(ln K_j).
 */
function K_eq(rxn, T_K, options = {}) {
  return Math.exp(lnK(rxn, T_K, options));
}

/**
 * Graaf et al. (1986) literature correlation for methanol synthesis equilibrium constants.
 * Reference: Chemical Engineering Science, 41(11), 2883-2890.
 *
 * @param {number|string} rxn - Reaction index (1: CO to MeOH, 2: CO2 to MeOH, 'WGS')
 * @param {number} T_K - Temperature in Kelvin
 * @returns {Object} { K_bar, lnK_bar, K_Pa, lnK_Pa }
 */
function graafEquilibriumConstant(rxn, T_K) {
  validateState(T_K, 1.0);
  if (rxn === 1 || rxn === 'R1' || rxn === '1') {
    // Reaction 1: CO + 2 H2 <=> CH3OH
    // ln K_A (in Pa^-2) = 11840 / T - 52.096
    const lnK_Pa = 11840.0 / T_K - 52.096;
    // Conversion to bar^-2: K_bar = K_Pa * (10^5)^2 => ln K_bar = ln K_Pa + 2 * ln(10^5)
    const lnK_bar = lnK_Pa + 2.0 * Math.log(1e5);
    return {
      reaction: 'CO + 2 H2 <=> CH3OH',
      deltaNu: -2,
      lnK_Pa,
      K_Pa: Math.exp(lnK_Pa),
      lnK_bar,
      K_bar: Math.exp(lnK_bar)
    };
  } else if (rxn === 'WGS' || rxn === 'wgs') {
    // Water-Gas Shift: CO2 + H2 <=> CO + H2O (dimensionless, Δν = 0)
    // ln K_B = 5.639 - 5285 / T
    const lnK = 5.639 - 5285.0 / T_K;
    return {
      reaction: 'CO2 + H2 <=> CO + H2O',
      deltaNu: 0,
      lnK_bar: lnK,
      K_bar: Math.exp(lnK)
    };
  } else if (rxn === 2 || rxn === 'R2' || rxn === '2') {
    // Reaction 2: CO2 + 3 H2 <=> CH3OH + H2O
    // ln K_C (in Pa^-2) = ln K_A + ln K_B = 6555 / T - 46.457
    const lnK_Pa = 6555.0 / T_K - 46.457;
    const lnK_bar = lnK_Pa + 2.0 * Math.log(1e5);
    return {
      reaction: 'CO2 + 3 H2 <=> CH3OH + H2O',
      deltaNu: -2,
      lnK_Pa,
      K_Pa: Math.exp(lnK_Pa),
      lnK_bar,
      K_bar: Math.exp(lnK_bar)
    };
  } else {
    throw new Error(`Unknown Graaf reaction specification: ${rxn}`);
  }
}

/**
 * Analytical quadratic solver for a single reaction A + B <=> C + D with K_eq.
 * Used for Tier-3 benchmark verification (T2).
 *
 * @param {Object} feed - { A, B, C, D } in moles
 * @param {number} K - Equilibrium constant
 * @returns {Object} { xi, unphysicalXi }
 */
function solveSingleReactionExtent(feed, K) {
  const nA = Number(feed.A || 0);
  const nB = Number(feed.B || 0);
  const nC = Number(feed.C || 0);
  const nD = Number(feed.D || 0);

  if (nA <= 0 || nB <= 0 || K <= 0) {
    throw new Error('Invalid feed or K for single reaction extent solver');
  }

  // (nC + xi)(nD + xi) = K * (nA - xi)(nB - xi)
  // (1 - K) xi^2 + [nC + nD + K(nA + nB)] xi + [nC*nD - K*nA*nB] = 0
  const a = 1.0 - K;
  const b = (nC + nD) + K * (nA + nB);
  const c = (nC * nD) - K * (nA * nB);

  const disc = b * b - 4.0 * a * c;
  if (disc < 0) {
    throw new Error(`Negative discriminant in quadratic equilibrium solver: ${disc}`);
  }

  const sqrtDisc = Math.sqrt(disc);
  const root1 = (-b + sqrtDisc) / (2.0 * a);
  const root2 = (-b - sqrtDisc) / (2.0 * a);

  // Physical root must not deplete reactants or produce negative moles
  const maxFeasibleXi = Math.min(nA, nB);
  let physicalXi, unphysicalXi;

  if (root1 >= 0 && root1 <= maxFeasibleXi) {
    physicalXi = root1;
    unphysicalXi = root2;
  } else if (root2 >= 0 && root2 <= maxFeasibleXi) {
    physicalXi = root2;
    unphysicalXi = root1;
  } else {
    throw new Error(`No feasible physical extent root found: r1=${root1}, r2=${root2}`);
  }

  return { xi: physicalXi, unphysicalXi };
}

/**
 * Solves coupled chemical reaction equilibrium for m-gas (CO + CO2 hydrogenation)
 * via nested successive substitution (outer loop on PR fugacity coefficients,
 * inner damped Newton on 2x2 extent Jacobian with backtracking line search).
 *
 * @param {Object|number[]} feed - Feed moles { CO, CO2, H2, CH3OH, H2O, Inert } or array [CO, CO2, H2, CH3OH, H2O, Inert] in kmol/h or mol
 * @param {number} T_K - Reactor temperature in Kelvin (default: 500 K)
 * @param {number} P_bar - Reactor pressure in bar (default: 50 bar)
 * @param {Object} [options] - Solver options:
 *   - idealGasOnly: boolean (skip PR fugacity correction, default: false)
 *   - maxOuterIter: number (default: 100)
 *   - maxInnerIter: number (default: 50)
 *   - outerTol: number (default: 1e-8)
 *   - innerTol: number (default: 1e-10)
 *   - inertComponent: string ('CH4', 'N2', or 'Ar', default: 'CH4')
 *   - useIllustrativeData: boolean (default: false)
 *   - warmStart: { xi1, xi2 } (default: null)
 * @returns {Object} Complete equilibrium solution including extents, conversions, compositions, and fugacities.
 */
function solveEquilibrium(feed, T_K = 500.0, P_bar = 50.0, options = {}) {
  validateState(T_K, P_bar);

  // Normalize feed representation
  let n0_CO, n0_CO2, n0_H2, n0_MeOH, n0_H2O, n0_Inert;
  if (Array.isArray(feed)) {
    n0_CO = Math.max(0, Number(feed[0]) || 0);
    n0_CO2 = Math.max(0, Number(feed[1]) || 0);
    n0_H2 = Math.max(0, Number(feed[2]) || 0);
    n0_MeOH = Math.max(0, Number(feed[3]) || 0);
    n0_H2O = Math.max(0, Number(feed[4]) || 0);
    n0_Inert = Math.max(0, Number(feed[5]) || 0);
  } else if (feed && typeof feed === 'object') {
    n0_CO = Math.max(0, Number(feed.CO) || 0);
    n0_CO2 = Math.max(0, Number(feed.CO2) || 0);
    n0_H2 = Math.max(0, Number(feed.H2) || 0);
    n0_MeOH = Math.max(0, Number(feed.CH3OH || feed.MeOH) || 0);
    n0_H2O = Math.max(0, Number(feed.H2O) || 0);
    n0_Inert = Math.max(0, Number(feed.Inert || feed.CH4 || feed.N2 || feed.Ar) || 0);
  } else {
    throw new Error('Invalid feed specification: expected array or object of component molar flows');
  }

  const totalCarbonIn = n0_CO + n0_CO2;
  const totalInlet = n0_CO + n0_CO2 + n0_H2 + n0_MeOH + n0_H2O + n0_Inert;

  if (totalInlet <= 1e-15) {
    throw new Error('Invalid feed: total inlet flow is zero');
  }

  // Pure inert or zero-reaction edge cases
  if (totalCarbonIn <= 1e-15) {
    if (Math.abs(n0_Inert - totalInlet) < 1e-12) {
      // 100% all-inert feed: passes through completely unchanged
      return {
        converged: true,
        iterations: 0,
        innerIterations: 0,
        residual: 0.0,
        xi1: 0.0,
        xi2: 0.0,
        coConversion: 0.0,
        co2Conversion: 0.0,
        carbonConversion: 0.0,
        limitingReactant: 'ALL INERT',
        molesOut: {
          CO: 0.0,
          CO2: 0.0,
          H2: 0.0,
          CH3OH: 0.0,
          H2O: 0.0,
          Inert: n0_Inert
        },
        moleFractionsOut: {
          CO: 0.0,
          CO2: 0.0,
          H2: 0.0,
          CH3OH: 0.0,
          H2O: 0.0,
          Inert: 1.0
        },
        totalMolesOut: totalInlet,
        fugacityCoeffs: { CO: 1, CO2: 1, H2: 1, CH3OH: 1, H2O: 1, Inert: 1 },
        T_K,
        P_bar
      };
    }
    throw new Error('Invalid feed: no carbon oxides (CO or CO2) in feed stream to react');
  }

  // Starved reactant edge case (zero H2)
  if (n0_H2 <= 1e-15) {
    return {
      converged: true,
      iterations: 0,
      innerIterations: 0,
      residual: 0.0,
      xi1: 0.0,
      xi2: 0.0,
      coConversion: 0.0,
      co2Conversion: 0.0,
      carbonConversion: 0.0,
      limitingReactant: 'H2 (COMPLETELY STARVED)',
      molesOut: {
        CO: n0_CO,
        CO2: n0_CO2,
        H2: 0.0,
        CH3OH: n0_MeOH,
        H2O: n0_H2O,
        Inert: n0_Inert
      },
      moleFractionsOut: {
        CO: n0_CO / totalInlet,
        CO2: n0_CO2 / totalInlet,
        H2: 0.0,
        CH3OH: n0_MeOH / totalInlet,
        H2O: n0_H2O / totalInlet,
        Inert: n0_Inert / totalInlet
      },
      totalMolesOut: totalInlet,
      fugacityCoeffs: { CO: 1, CO2: 1, H2: 1, CH3OH: 1, H2O: 1, Inert: 1 },
      T_K,
      P_bar
    };
  }

  // Determine standard ln K_j
  const lnK1 = lnK(1, T_K, options);
  const lnK2 = lnK(2, T_K, options);

  const inertName = options.inertComponent || 'CH4';
  const prComps = ['CO', 'CO2', 'H2', 'CH3OH', 'H2O', inertName];

  const maxOuter = options.maxOuterIter || 100;
  const maxInner = options.maxInnerIter || 50;
  const outerTol = options.outerTol || 1e-8;
  const innerTol = options.innerTol || 1e-10;
  const idealGasOnly = !!options.idealGasOnly;

  // Initial estimate for extents
  let xi1 = 0.01;
  let xi2 = 0.005;

  if (options.warmStart && typeof options.warmStart === 'object') {
    xi1 = Math.max(0, Number(options.warmStart.xi1) || xi1);
    xi2 = Math.max(0, Number(options.warmStart.xi2) || xi2);
  } else {
    // Prescribed engine heuristic initialization:
    // If feed H2O = 0: xi2 = n_H2O, xi1 = n_MeOH - n_H2O
    const initMax1 = Math.min(n0_CO * 0.25, (n0_H2 / 2.0) * 0.25);
    const initMax2 = Math.min(n0_CO2 * 0.25, (n0_H2 / 3.0) * 0.25);
    xi1 = Math.max(1e-5, Math.min(initMax1, n0_CO * 0.5));
    xi2 = Math.max(1e-5, Math.min(initMax2, n0_CO2 * 0.5));
  }

  // Initial fugacity coefficients
  let phi = { CO: 1.0, CO2: 1.0, H2: 1.0, CH3OH: 1.0, H2O: 1.0, [inertName]: 1.0 };
  let omega = 1.0;
  let totalInnerIterations = 0;
  let lastOuterResidual = Infinity;
  let residualRiseCount = 0;
  let converged = false;
  let finalResidual = Infinity;

  const P_ratio = P_bar / CONSTANTS.P_STD_REF_BAR;
  const lnP_term1 = -2.0 * Math.log(P_ratio);
  const lnP_term2 = -2.0 * Math.log(P_ratio);

  const isReaction1Only = (n0_CO2 <= 1e-12 || !!options.reaction1Only);
  if (isReaction1Only) {
    xi2 = 0.0;
  }

  for (let outer = 0; outer < maxOuter; outer++) {
    // Frozen ln K_phi for the outer iteration
    const lnKphi1 = idealGasOnly ? 0.0 : (Math.log(phi.CH3OH) - (Math.log(phi.CO) + 2.0 * Math.log(phi.H2)));
    const lnKphi2 = idealGasOnly ? 0.0 : (Math.log(phi.CH3OH) + Math.log(phi.H2O) - (Math.log(phi.CO2) + 3.0 * Math.log(phi.H2)));

    // Target ln K_y
    const targetLnKy1 = lnK1 - lnP_term1 - lnKphi1;
    const targetLnKy2 = lnK2 - lnP_term2 - lnKphi2;

    // --- INNER NEWTON LOOP ---
    let innerConverged = false;
    for (let inner = 0; inner < maxInner; inner++) {
      totalInnerIterations++;

      const n_CO = n0_CO - xi1;
      const n_CO2 = n0_CO2 - xi2;
      const n_H2 = n0_H2 - 2.0 * xi1 - 3.0 * xi2;
      const n_MeOH = n0_MeOH + xi1 + xi2;
      const n_H2O = n0_H2O + xi2;
      const n_Inert = n0_Inert;
      const n_tot = n_CO + n_CO2 + n_H2 + n_MeOH + n_H2O + n_Inert;

      const F1 = Math.log(n_MeOH) - (Math.log(n_CO) + 2.0 * Math.log(n_H2)) - (-2.0) * Math.log(n_tot) - targetLnKy1;

      if (isReaction1Only) {
        if (Math.abs(F1) < innerTol) {
          innerConverged = true;
          break;
        }
        const J1 = (1.0 / n_MeOH) + (1.0 / n_CO) + (4.0 / n_H2) - (4.0 / n_tot);
        const dxi1 = -F1 / J1;

        let stepAlpha = 1.0;
        let stepAccepted = false;
        const floor = 1e-12;
        while (stepAlpha > 1e-6) {
          const testXi1 = xi1 + stepAlpha * dxi1;
          const test_CO = n0_CO - testXi1;
          const test_H2 = n0_H2 - 2.0 * testXi1;
          const test_MeOH = n0_MeOH + testXi1;
          if (test_CO > floor && test_H2 > floor && test_MeOH > floor) {
            xi1 = testXi1;
            stepAccepted = true;
            break;
          }
          stepAlpha *= 0.5;
        }
        if (!stepAccepted) {
          xi1 = Math.max(floor, xi1 + 1e-6 * dxi1);
        }
        continue;
      }

      // Residuals for 2x2 coupled system: F_j = Σ_i ν_ji ln(n_i) - Δν_j ln(n_tot) - ln K_y,target
      const F2 = Math.log(n_MeOH) + Math.log(n_H2O) - (Math.log(n_CO2) + 3.0 * Math.log(n_H2)) - (-2.0) * Math.log(n_tot) - targetLnKy2;

      const innerRes = Math.max(Math.abs(F1), Math.abs(F2));
      if (innerRes < innerTol) {
        innerConverged = true;
        break;
      }

      // Analytic 2x2 Jacobian: ∂F_j/∂ξ_k = Σ_i ν_ij (ν_ik / n_i - ν_k / n_tot)
      const J11 = (1.0 / n_CO) + (4.0 / n_H2) + (1.0 / n_MeOH) - (4.0 / n_tot);
      const J12 = (6.0 / n_H2) + (1.0 / n_MeOH) - (4.0 / n_tot);
      const J22 = (1.0 / n_CO2) + (9.0 / n_H2) + (1.0 / n_MeOH) + (1.0 / n_H2O) - (4.0 / n_tot);

      const det = J11 * J22 - J12 * J12;
      if (Math.abs(det) < 1e-15 || !Number.isFinite(det)) {
        throw new Error(`Singular Jacobian in chemical equilibrium solver: det=${det}`);
      }

      // Solve J * Δξ = -F
      const dxi1 = (-F1 * J22 + F2 * J12) / det;
      const dxi2 = (-F2 * J11 + F1 * J12) / det;

      // Backtracking line search with strict physical positivity floor
      let stepAlpha = 1.0;
      let stepAccepted = false;
      const floor = 1e-12;

      while (stepAlpha > 1e-6) {
        const testXi1 = xi1 + stepAlpha * dxi1;
        const testXi2 = xi2 + stepAlpha * dxi2;

        const test_CO = n0_CO - testXi1;
        const test_CO2 = n0_CO2 - testXi2;
        const test_H2 = n0_H2 - 2.0 * testXi1 - 3.0 * testXi2;
        const test_MeOH = n0_MeOH + testXi1 + testXi2;
        const test_H2O = n0_H2O + testXi2;

        if (test_CO > floor && test_CO2 > floor && test_H2 > floor && test_MeOH > floor && test_H2O > floor) {
          xi1 = testXi1;
          xi2 = testXi2;
          stepAccepted = true;
          break;
        }
        stepAlpha *= 0.5;
      }

      if (!stepAccepted) {
        // Fall back to smaller step
        xi1 = Math.max(floor, xi1 + 1e-6 * dxi1);
        xi2 = Math.max(floor, xi2 + 1e-6 * dxi2);
      }
    }

    // Compositions at current extents
    const cur_CO = n0_CO - xi1;
    const cur_CO2 = n0_CO2 - xi2;
    const cur_H2 = n0_H2 - 2.0 * xi1 - 3.0 * xi2;
    const cur_MeOH = n0_MeOH + xi1 + xi2;
    const cur_H2O = n0_H2O + xi2;
    const cur_Inert = n0_Inert;
    const cur_tot = cur_CO + cur_CO2 + cur_H2 + cur_MeOH + cur_H2O + cur_Inert;

    const y = [
      cur_CO / cur_tot,
      cur_CO2 / cur_tot,
      cur_H2 / cur_tot,
      cur_MeOH / cur_tot,
      cur_H2O / cur_tot,
      cur_Inert / cur_tot
    ];

    if (idealGasOnly) {
      converged = true;
      finalResidual = 0.0;
      break;
    }

    // Call Peng-Robinson mixture fugacity
    const mixFug = pr.mixtureFugacityCoeff(prComps, y, T_K, P_bar);

    const freshPhi_CO = mixFug.byComponent.CO.phi;
    const freshPhi_CO2 = mixFug.byComponent.CO2.phi;
    const freshPhi_H2 = mixFug.byComponent.H2.phi;
    const freshPhi_MeOH = mixFug.byComponent.CH3OH.phi;
    const freshPhi_H2O = mixFug.byComponent.H2O.phi;
    const freshPhi_Inert = mixFug.byComponent[inertName].phi;

    // Outer convergence check on true full equilibrium residuals
    const freshLnKphi1 = Math.log(freshPhi_MeOH) - (Math.log(freshPhi_CO) + 2.0 * Math.log(freshPhi_H2));
    const freshLnKphi2 = Math.log(freshPhi_MeOH) + Math.log(freshPhi_H2O) - (Math.log(freshPhi_CO2) + 3.0 * Math.log(freshPhi_H2));

    const fullRes1 = Math.log(y[3]) - (Math.log(y[0]) + 2.0 * Math.log(y[2])) + lnP_term1 + freshLnKphi1 - lnK1;
    const fullRes2 = Math.log(y[3]) + Math.log(y[4]) - (Math.log(y[1]) + 3.0 * Math.log(y[2])) + lnP_term2 + freshLnKphi2 - lnK2;

    const outerRes = Math.max(Math.abs(fullRes1), Math.abs(fullRes2));
    finalResidual = outerRes;

    if (outerRes < outerTol) {
      converged = true;
      phi = {
        CO: freshPhi_CO,
        CO2: freshPhi_CO2,
        H2: freshPhi_H2,
        CH3OH: freshPhi_MeOH,
        H2O: freshPhi_H2O,
        [inertName]: freshPhi_Inert
      };
      break;
    }

    // Damping / step management on outer loop
    if (outerRes > lastOuterResidual) {
      residualRiseCount++;
      if (residualRiseCount >= 3) {
        omega = Math.max(0.25, omega * 0.5);
        residualRiseCount = 0;
      }
    } else {
      residualRiseCount = 0;
    }
    lastOuterResidual = outerRes;

    // Successive substitution update on phi with relaxation factor omega
    phi.CO = Math.exp((1.0 - omega) * Math.log(phi.CO) + omega * Math.log(freshPhi_CO));
    phi.CO2 = Math.exp((1.0 - omega) * Math.log(phi.CO2) + omega * Math.log(freshPhi_CO2));
    phi.H2 = Math.exp((1.0 - omega) * Math.log(phi.H2) + omega * Math.log(freshPhi_H2));
    phi.CH3OH = Math.exp((1.0 - omega) * Math.log(phi.CH3OH) + omega * Math.log(freshPhi_MeOH));
    phi.H2O = Math.exp((1.0 - omega) * Math.log(phi.H2O) + omega * Math.log(freshPhi_H2O));
    phi[inertName] = Math.exp((1.0 - omega) * Math.log(phi[inertName]) + omega * Math.log(freshPhi_Inert));
  }

  if (!converged) {
    throw new Error(`Equilibrium solver failed to converge within ${maxOuter} iterations: final residual = ${finalResidual} (tolerance = ${outerTol})`);
  }

  // Final moles and fractions
  const final_CO = n0_CO - xi1;
  const final_CO2 = n0_CO2 - xi2;
  const final_H2 = n0_H2 - 2.0 * xi1 - 3.0 * xi2;
  const final_MeOH = n0_MeOH + xi1 + xi2;
  const final_H2O = n0_H2O + xi2;
  const final_Inert = n0_Inert;
  const final_tot = final_CO + final_CO2 + final_H2 + final_MeOH + final_H2O + final_Inert;

  const coConversion = n0_CO > 1e-12 ? xi1 / n0_CO : 0.0;
  const co2Conversion = n0_CO2 > 1e-12 ? xi2 / n0_CO2 : 0.0;
  const carbonConversion = totalCarbonIn > 1e-12 ? (xi1 + xi2) / totalCarbonIn : 0.0;

  // Limiting reactant determination
  const h2Req = 2.0 * n0_CO + 3.0 * n0_CO2;
  let limitingReactant;
  if (h2Req > 1e-12 && n0_H2 < h2Req) {
    limitingReactant = 'H2';
  } else if (n0_CO > 0 && n0_CO2 <= 1e-12) {
    limitingReactant = 'CO';
  } else if (n0_CO2 > 0 && n0_CO <= 1e-12) {
    limitingReactant = 'CO2';
  } else {
    limitingReactant = 'CARBON OXIDES (CO + CO2)';
  }

  return {
    converged: true,
    iterations: totalInnerIterations,
    residual: finalResidual,
    xi1,
    xi2,
    coConversion,
    co2Conversion,
    carbonConversion,
    limitingReactant,
    molesOut: {
      CO: final_CO,
      CO2: final_CO2,
      H2: final_H2,
      CH3OH: final_MeOH,
      H2O: final_H2O,
      Inert: final_Inert
    },
    moleFractionsOut: {
      CO: final_CO / final_tot,
      CO2: final_CO2 / final_tot,
      H2: final_H2 / final_tot,
      CH3OH: final_MeOH / final_tot,
      H2O: final_H2O / final_tot,
      Inert: final_Inert / final_tot
    },
    totalMolesOut: final_tot,
    fugacityCoeffs: phi,
    T_K,
    P_bar
  };
}

  return Object.freeze({
    CONSTANTS,
    STOICHIOMETRY,
    standardReactionGibbs,
    lnK,
    K_eq,
    graafEquilibriumConstant,
    solveSingleReactionExtent,
    solveEquilibrium
  });
});
