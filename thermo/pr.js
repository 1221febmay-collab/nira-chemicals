/**
 * NIRA Chemicals V10 — Pure-Component Peng–Robinson (PR-76) Equation of State
 * File: thermo/pr.js
 *
 * SCIENTIFIC ARCHITECTURE & GOVERNING EQUATIONS:
 * - Peng, D.-Y.; Robinson, D.B. (1976). "A New Two-Constant Equation of State".
 *   Industrial & Engineering Chemistry Fundamentals, 15(1), 59–64.
 * - Pure-component cubic solver with explicit analytical root determination (Cardano/trigonometric).
 * - Physical root validation (Z > B, v > b) and explicit phase selection (liquid, vapor, or stable-minimum-Gibbs).
 * - Fully pure mathematical functions — zero DOM, UI, or global state dependencies.
 * - Compatible with Node.js (CommonJS) and browser environments.
 *
 * GOVERNING EQUATIONS:
 *   P = R*T / (v - b) - a(T) / [v*(v + b) + b*(v - b)]
 *
 * Pure Component Parameters:
 *   Tr = T / Tc,   Pr = P / Pc
 *   kappa = 0.37464 + 1.54226*omega - 0.26992*omega^2
 *   alpha(T) = [1 + kappa*(1 - sqrt(Tr))]^2
 *   a(T) = 0.45724 * (R^2 * Tc^2 / Pc) * alpha(T)
 *   b = 0.07780 * (R * Tc / Pc)
 *
 * Dimensionless Cubic in Compressibility Factor Z = P*v / (R*T):
 *   A = a(T) * P / (R * T)^2 = 0.45724 * Pr * alpha(Tr) / Tr^2
 *   B = b * P / (R * T)      = 0.07780 * Pr / Tr
 *   Z^3 - (1 - B)*Z^2 + (A - 3*B^2 - 2*B)*Z - (A*B - B^2 - B^3) = 0
 *
 * Pure Fugacity Coefficient phi(T, P):
 *   ln(phi) = Z - 1 - ln(Z - B) - [A / (2*sqrt(2)*B)] * ln[(Z + (1+sqrt(2))*B) / (Z + (1-sqrt(2))*B)]
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NiraThermoPR = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Load component database if running in Node.js
  let componentsDb = null;
  let idealEngine = null;
  let flashEngine = null;

  if (typeof require === 'function') {
    try {
      const path = require('path');
      const fs = require('fs');
      const dbPath = path.join(__dirname, 'components.json');
      if (fs.existsSync(dbPath)) {
        componentsDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      }
    } catch (_) {
      componentsDb = null;
    }
    try {
      idealEngine = require('./ideal.js');
    } catch (_) {
      idealEngine = null;
    }
    try {
      flashEngine = require('./flash.js');
    } catch (_) {
      flashEngine = null;
    }
  }

  // Browser fallback (P3-3): the dashboard embeds thermo/components.json
  // verbatim in a <script id="componentsData" type="application/json"> block
  // (same precedent as the catalogData block). Node never reaches this
  // branch (document is undefined there), so Node behaviour is unchanged.
  // Without this, resolveComponent throws in every browser because the
  // require() branch above cannot run there.
  if (!componentsDb && typeof document !== 'undefined' && document.getElementById) {
    try {
      const el = document.getElementById('componentsData');
      if (el && el.textContent) {
        const parsed = JSON.parse(el.textContent);
        if (parsed && parsed.components) componentsDb = parsed;
      }
    } catch (_) { /* keep componentsDb unset; resolveComponent will throw */ }
  }

  // Universal Constants (CODATA 2018)
  const R_GAS_CONSTANT = 8.314462618; // J/(mol·K) = Pa·m³/(mol·K)
  const R_BAR_M3_MOL_K = 8.314462618e-5; // bar·m³/(mol·K)
  const R_BAR_L_MOL_K = 0.08314462618; // bar·L/(mol·K)
  const SQRT2 = Math.SQRT2;

  // PR-76 Dimensionless Coefficients
  const OMEGA_A = 0.45724;
  const OMEGA_B = 0.07780;

  /**
   * Resolve component record
   * @param {string|object} compInput
   * @returns {object} component record
   */
  function resolveComponent(compInput) {
    if (!compInput) {
      throw new Error('resolveComponent: component input must not be null or undefined');
    }
    if (typeof compInput === 'object' && compInput.critical_properties) {
      return compInput;
    }
    if (idealEngine && typeof idealEngine.resolveComponent === 'function') {
      try {
        return idealEngine.resolveComponent(compInput);
      } catch (_) {}
    }
    if (!componentsDb || !componentsDb.components) {
      throw new Error('resolveComponent: components database is not loaded');
    }
    const comps = componentsDb.components;
    if (comps[compInput]) return comps[compInput];
    const inputUpper = String(compInput).trim().toUpperCase();
    for (const key of Object.keys(comps)) {
      if (
        key.toUpperCase() === inputUpper ||
        comps[key].formula.toUpperCase() === inputUpper ||
        comps[key].name.toUpperCase() === inputUpper
      ) {
        return comps[key];
      }
    }
    throw new Error(`resolveComponent: Unknown component "${compInput}". Not found in database.`);
  }

  /**
   * 1. calculateKappa
   * Standard PR-76 acentric factor correlation kappa(omega)
   *   kappa = 0.37464 + 1.54226*omega - 0.26992*omega^2
   *
   * @param {number} omega - Pitzer acentric factor
   * @returns {number} kappa
   */
  function calculateKappa(omega) {
    if (!Number.isFinite(+omega)) {
      throw new Error(`calculateKappa: Invalid acentric factor omega = ${omega}. Must be finite number.`);
    }
    const w = +omega;
    return 0.37464 + (1.54226 * w) - (0.26992 * w * w);
  }

  /**
   * 2. calculateAlpha
   * Standard PR-76 temperature-dependent alpha function
   *   Tr = T / Tc
   *   alpha = [1 + kappa * (1 - sqrt(Tr))]^2
   *
   * @param {number} Tr - Reduced temperature (must be > 0)
   * @param {number} kappa - PR kappa parameter
   * @returns {number} alpha
   */
  function calculateAlpha(Tr, kappa) {
    if (!Number.isFinite(+Tr) || +Tr <= 0) {
      throw new Error(`calculateAlpha: Reduced temperature Tr must be positive finite, got ${Tr}`);
    }
    const sqrtTr = Math.sqrt(+Tr);
    const term = 1.0 + (+kappa) * (1.0 - sqrtTr);
    return term * term;
  }

  /**
   * 3. prPureParams
   * Computes dimensional and dimensionless pure PR-76 EOS parameters
   *
   * @param {string|object} comp - Component key, formula, or record
   * @param {number} T_K - Temperature in Kelvin (> 0)
   * @param {number} P_bar - Pressure in bar (> 0)
   * @returns {object} PR parameters { Tc_K, Pc_bar, omega, Tr, Pr, kappa, alpha, a, b, A, B }
   */
  function prPureParams(comp, T_K, P_bar) {
    if (!Number.isFinite(+T_K) || +T_K <= 0) {
      throw new Error(`prPureParams: Temperature T_K must be positive finite number, got ${T_K}`);
    }
    if (!Number.isFinite(+P_bar) || +P_bar <= 0) {
      throw new Error(`prPureParams: Pressure P_bar must be positive finite number, got ${P_bar}`);
    }
    const c = resolveComponent(comp);
    const crit = c.critical_properties;
    if (!crit || !Number.isFinite(+crit.Tc_K) || !Number.isFinite(+crit.Pc_bar)) {
      throw new Error(`prPureParams: Missing critical properties (Tc, Pc) for ${c.formula} (${c.name}).`);
    }
    if (!Number.isFinite(+crit.omega)) {
      throw new Error(`prPureParams: Missing acentric factor omega for ${c.formula} (${c.name}).`);
    }

    const Tc = +crit.Tc_K;
    const Pc = +crit.Pc_bar;
    const omega = +crit.omega;
    const T = +T_K;
    const P = +P_bar;

    const Tr = T / Tc;
    const Pr = P / Pc;

    const kappa = calculateKappa(omega);
    const alpha = calculateAlpha(Tr, kappa);

    // Dimensional parameters in bar, m³, mol, K
    // a_c = 0.45724 * R^2 * Tc^2 / Pc  [bar·(m³/mol)²]
    // b   = 0.07780 * R * Tc / Pc      [m³/mol]
    const a_c = OMEGA_A * (R_BAR_M3_MOL_K * R_BAR_M3_MOL_K) * (Tc * Tc) / Pc;
    const a = a_c * alpha;
    const b = OMEGA_B * R_BAR_M3_MOL_K * Tc / Pc;

    // Dimensionless parameters for compressibility cubic
    const A = OMEGA_A * Pr * alpha / (Tr * Tr);
    const B = OMEGA_B * Pr / Tr;

    return {
      component: c.formula,
      name: c.name,
      mw: c.mw,
      Tc_K: Tc,
      Pc_bar: Pc,
      omega,
      T_K: T,
      P_bar: P,
      Tr,
      Pr,
      kappa,
      alpha,
      a,
      b,
      A,
      B
    };
  }

  /**
   * 4. solvePRCubic
   * Solves the PR-76 cubic equation for compressibility factor Z:
   *   Z^3 + c2*Z^2 + c1*Z + c0 = 0
   *   c2 = -(1 - B)
   *   c1 = A - 3*B^2 - 2*B
   *   c0 = -(A*B - B^2 - B^3)
   *
   * @param {number} A - Dimensionless PR attraction parameter (> 0)
   * @param {number} B - Dimensionless PR repulsion parameter (> 0)
   * @returns {object} { allRoots, physicalRoots, vaporZ, liquidZ, isTwoPhase, discriminant }
   */
  function solvePRCubic(A, B) {
    if (!Number.isFinite(+A) || +A <= 0) {
      throw new Error(`solvePRCubic: A must be positive finite number, got ${A}`);
    }
    if (!Number.isFinite(+B) || +B <= 0) {
      throw new Error(`solvePRCubic: B must be positive finite number, got ${B}`);
    }

    const c2 = -(1.0 - B);
    const c1 = A - (3.0 * B * B) - (2.0 * B);
    const c0 = -(A * B - B * B - B * B * B);

    // Depressed cubic: y^3 + p*y + q = 0, where Z = y - c2/3
    const p = c1 - (c2 * c2) / 3.0;
    const q = ((2.0 * c2 * c2 * c2) / 27.0) - (c1 * c2 / 3.0) + c0;
    const D = (q * q / 4.0) + (p * p * p / 27.0);

    let allRoots = [];

    if (D > 1e-15) {
      // 1 real root, 2 complex conjugate roots
      const sqrtD = Math.sqrt(D);
      const u = Math.cbrt(-q / 2.0 + sqrtD);
      const v = Math.cbrt(-q / 2.0 - sqrtD);
      allRoots = [u + v - c2 / 3.0];
    } else {
      // 3 real roots (D <= 0 or numerically zero)
      const pOver3 = p / 3.0;
      if (pOver3 >= 0) {
        // Triple real root
        const rootVal = -c2 / 3.0;
        allRoots = [rootVal, rootVal, rootVal];
      } else {
        const r = 2.0 * Math.sqrt(-pOver3);
        const cosArg = (-q / 2.0) / Math.sqrt(-Math.pow(pOver3, 3));
        const clampedCos = Math.max(-1.0, Math.min(1.0, cosArg));
        const theta = Math.acos(clampedCos) / 3.0;
        const TWO_PI_3 = (2.0 * Math.PI) / 3.0;
        const FOUR_PI_3 = (4.0 * Math.PI) / 3.0;

        const r1 = r * Math.cos(theta) - c2 / 3.0;
        const r2 = r * Math.cos(theta + TWO_PI_3) - c2 / 3.0;
        const r3 = r * Math.cos(theta + FOUR_PI_3) - c2 / 3.0;

        allRoots = [r1, r2, r3].sort((a, b) => a - b);
      }
    }

    // Physical roots must satisfy molar volume v > b, meaning Z > B
    const physicalRoots = allRoots.filter(z => Number.isFinite(z) && z > B);

    if (physicalRoots.length === 0) {
      throw new Error(`solvePRCubic: No physical roots found with Z > B (B = ${B}). All roots: [${allRoots.join(', ')}]`);
    }

    // Explicit root assignment
    const liquidZ = physicalRoots[0]; // Smallest physical root (high density / liquid-like)
    const vaporZ = physicalRoots[physicalRoots.length - 1]; // Largest physical root (low density / vapor-like)
    const isTwoPhase = physicalRoots.length === 3;

    // Check residual for numerical sanity: f(Z) = Z^3 + c2*Z^2 + c1*Z + c0
    const residuals = physicalRoots.map(Z => {
      return (Z * Z * Z) + (c2 * Z * Z) + (c1 * Z) + c0;
    });

    return {
      allRoots,
      physicalRoots,
      vaporZ,
      liquidZ,
      middleZ: isTwoPhase ? physicalRoots[1] : null,
      isTwoPhase,
      discriminant: D,
      residuals
    };
  }

  /**
   * 5. fugacityCoefficientPure
   * Computes the pure-component fugacity coefficient phi from PR-76 analytical expression:
   *   ln(phi) = Z - 1 - ln(Z - B) - [A / (2*sqrt(2)*B)] * ln[(Z + (1+sqrt(2))*B) / (Z + (1-sqrt(2))*B)]
   *
   * @param {number} A - Dimensionless PR parameter
   * @param {number} B - Dimensionless PR parameter
   * @param {number} Z - Compressibility factor (must be > B)
   * @returns {number} Fugacity coefficient phi
   */
  function fugacityCoefficientPure(A, B, Z) {
    if (!Number.isFinite(+Z) || +Z <= +B) {
      throw new Error(`fugacityCoefficientPure: Z (${Z}) must be strictly greater than B (${B}).`);
    }
    const z = +Z;
    const a = +A;
    const b = +B;

    const term1 = z - 1.0 - Math.log(z - b);
    const denom = 2.0 * SQRT2 * b;
    const numArg = (z + (1.0 + SQRT2) * b) / (z + (1.0 - SQRT2) * b);
    if (numArg <= 0) {
      throw new Error(`fugacityCoefficientPure: Log argument is non-positive (${numArg}).`);
    }
    const term2 = (a / denom) * Math.log(numArg);
    const lnPhi = term1 - term2;
    return Math.exp(lnPhi);
  }

  /**
   * 6. solvePRPure
   * High-level pure component Peng–Robinson evaluation
   *
   * @param {string|object} comp - Component
   * @param {number} T_K - Temperature in Kelvin
   * @param {number} P_bar - Pressure in bar
   * @param {'auto'|'vapor'|'liquid'} [phase='auto'] - Desired phase branch
   * @returns {object} Pure PR thermodynamic state
   */
  function solvePRPure(comp, T_K, P_bar, phase = 'auto') {
    const pLower = String(phase).toLowerCase();
    if (pLower !== 'auto' && pLower !== 'vapor' && pLower !== 'liquid') {
      throw new Error(`solvePRPure: Unrecognized phase option "${phase}". Supported: 'auto', 'vapor', 'liquid'.`);
    }

    const params = prPureParams(comp, T_K, P_bar);
    const cubic = solvePRCubic(params.A, params.B);

    let selectedZ;
    let selectedPhase;

    if (!cubic.isTwoPhase) {
      // Single physical root (supercritical or single-phase)
      selectedZ = cubic.vaporZ;
      if (params.Tr > 1.0 && params.Pr > 1.0) {
        selectedPhase = 'supercritical';
      } else if (params.Tr > 1.0) {
        selectedPhase = 'vapor';
      } else {
        selectedPhase = selectedZ < 0.2 ? 'liquid' : 'vapor';
      }
    } else {
      // Two-phase envelope: evaluate fugacities of both roots
      const phiL = fugacityCoefficientPure(params.A, params.B, cubic.liquidZ);
      const phiV = fugacityCoefficientPure(params.A, params.B, cubic.vaporZ);

      if (pLower === 'vapor') {
        selectedZ = cubic.vaporZ;
        selectedPhase = 'vapor';
      } else if (pLower === 'liquid') {
        selectedZ = cubic.liquidZ;
        selectedPhase = 'liquid';
      } else if (pLower === 'auto') {
        // Stable phase has minimum molar Gibbs free energy G = G_ig + RT*ln(phi)
        // Hence the phase with smaller fugacity coefficient phi is thermodynamically stable
        if (phiL < phiV) {
          selectedZ = cubic.liquidZ;
          selectedPhase = 'liquid';
        } else {
          selectedZ = cubic.vaporZ;
          selectedPhase = 'vapor';
        }
      }
    }

    const phi = fugacityCoefficientPure(params.A, params.B, selectedZ);
    const fugacity_bar = phi * params.P_bar;

    // Molar volume v = Z * R * T / P
    // Using R_BAR_M3_MOL_K yields m³/mol; * 1000 yields L/mol
    const v_m3_mol = selectedZ * R_BAR_M3_MOL_K * params.T_K / params.P_bar;
    const v_L_mol = v_m3_mol * 1000.0;

    // Mass density rho = MW / v [kg/m³] (MW in g/mol = kg/kmol -> kg/mol = MW / 1000)
    const density_kg_m3 = (params.mw / 1000.0) / v_m3_mol;

    return {
      component: params.component,
      name: params.name,
      mw: params.mw,
      T_K: params.T_K,
      P_bar: params.P_bar,
      Tr: params.Tr,
      Pr: params.Pr,
      A: params.A,
      B: params.B,
      kappa: params.kappa,
      alpha: params.alpha,
      a_m3_bar: params.a,
      b_m3: params.b,
      Z: selectedZ,
      phase: selectedPhase,
      isTwoPhase: cubic.isTwoPhase,
      roots: cubic.allRoots,
      physicalRoots: cubic.physicalRoots,
      liquidZ: cubic.liquidZ,
      vaporZ: cubic.vaporZ,
      phi,
      fugacity_bar,
      v_m3_mol,
      v_L_mol,
      density_kg_m3
    };
  }

  /**
   * 7. evalPREquation
   * Evaluates pressure P directly from the PR-76 equation of state given T and molar volume v:
   *   P(T, v) = R*T / (v - b) - a(T) / [v*(v + b) + b*(v - b)]
   *
   * @param {string|object} comp - Component
   * @param {number} T_K - Temperature in Kelvin
   * @param {number} v_m3_mol - Molar volume in m³/mol (must be > b)
   * @returns {number} Pressure in bar
   */
  function evalPREquation(comp, T_K, v_m3_mol) {
    if (!Number.isFinite(+v_m3_mol) || +v_m3_mol <= 0) {
      throw new Error(`evalPREquation: Molar volume v must be positive, got ${v_m3_mol}`);
    }
    // We compute a(T) and b using reference pressure P=1 bar since a(T) and b depend only on T and Tc/Pc
    const params = prPureParams(comp, T_K, 1.0);
    const b = params.b;
    const a = params.a;
    const v = +v_m3_mol;

    if (v <= b) {
      throw new Error(`evalPREquation: Volume v (${v}) must be greater than co-volume b (${b}).`);
    }

    const termRepulsive = (R_BAR_M3_MOL_K * params.T_K) / (v - b);
    const termAttractive = a / (v * (v + b) + b * (v - b));
    return termRepulsive - termAttractive; // bar
  }

  function resolveTPComp(arg1, arg2, arg3, arg4) {
    let T_K, P_bar, comp, phase;
    if (typeof arg1 === 'string' || (typeof arg1 === 'object' && arg1 !== null && !Number.isFinite(+arg1))) {
      comp = arg1;
      T_K = +arg2;
      P_bar = +arg3;
      phase = arg4 || 'vapor';
    } else {
      T_K = +arg1;
      P_bar = +arg2;
      comp = arg3;
      phase = arg4 || 'vapor';
    }

    if (!Number.isFinite(T_K) || T_K <= 0) {
      throw new Error(`PR departure calculation: Temperature T_K must be positive and finite, got ${T_K}.`);
    }
    if (!Number.isFinite(P_bar) || P_bar <= 0) {
      throw new Error(`PR departure calculation: Pressure P_bar must be positive and finite, got ${P_bar}.`);
    }
    if (!comp) {
      throw new Error(`PR departure calculation: Component must be specified.`);
    }

    return { T_K, P_bar, comp, phase };
  }

  /**
   * 8. fugacityCoeff
   * Computes the pure-component fugacity coefficient phi and ln(phi) from the PR-76 EOS.
   *
   * Governing Equation:
   *   ln(phi) = Z - 1 - ln(Z - B) - [A / (2*sqrt(2)*B)] * ln[(Z + (1+sqrt(2))*B) / (Z + (1-sqrt(2))*B)]
   *
   * Citation:
   *   Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
   *   The Properties of Gases and Liquids, 5th Ed., McGraw-Hill,
   *   Chapter 4, Table 4-1 / Eq. (4-5.3) & (4-5.4), p. 4.14–4.15.
   *
   * @param {number|string|object} arg1 - Temperature T_K or Component
   * @param {number} arg2 - Pressure P_bar or Temperature T_K
   * @param {string|object|number} arg3 - Component or Pressure P_bar
   * @param {'vapor'|'liquid'|'auto'} [arg4='vapor'] - Phase root selection
   * @returns {object} { phi, lnPhi, fugacity_bar, Z, A, B, phase }
   */
  function fugacityCoeff(arg1, arg2, arg3, arg4) {
    const { T_K, P_bar, comp, phase } = resolveTPComp(arg1, arg2, arg3, arg4);
    const params = prPureParams(comp, T_K, P_bar);
    const cubic = solvePRCubic(params.A, params.B);

    let Z;
    const pLower = String(phase).toLowerCase();
    if (pLower === 'liquid') {
      Z = cubic.liquidZ;
    } else if (pLower === 'auto') {
      const phiL = fugacityCoefficientPure(params.A, params.B, cubic.liquidZ);
      const phiV = fugacityCoefficientPure(params.A, params.B, cubic.vaporZ);
      Z = phiL < phiV ? cubic.liquidZ : cubic.vaporZ;
    } else {
      Z = cubic.vaporZ;
    }

    const A = params.A;
    const B = params.B;
    const term1 = Z - 1.0 - Math.log(Z - B);
    const denom = 2.0 * SQRT2 * B;
    const numArg = (Z + (1.0 + SQRT2) * B) / (Z + (1.0 - SQRT2) * B);
    if (numArg <= 0) {
      throw new Error(`fugacityCoeff: Log argument non-positive (${numArg}).`);
    }
    const term2 = (A / denom) * Math.log(numArg);
    const lnPhi = term1 - term2;
    const phi = Math.exp(lnPhi);
    const fugacity_bar = phi * P_bar;

    return Object.freeze({
      phi,
      lnPhi,
      fugacity_bar,
      Z,
      A,
      B,
      phase: pLower,
      valueOf() { return phi; },
      [Symbol.toPrimitive](hint) {
        if (hint === 'string') return String(phi);
        return phi;
      }
    });
  }

  /**
   * 9. enthalpyDeparture
   * Computes pure-component enthalpy departure (H - H^ig) and (H - H^ig)/(R*T) from PR-76 EOS.
   *
   * Governing Equation:
   *   (H - H^ig)/(R*T) = Z - 1 - [A / (2*sqrt(2)*B)] * [(1 + kappa)/sqrt(alpha)] * ln[(Z + (1+sqrt(2))*B) / (Z + (1-sqrt(2))*B)]
   *
   * Citation:
   *   Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
   *   The Properties of Gases and Liquids, 5th Ed., McGraw-Hill,
   *   Chapter 6, Table 6-1 / Eq. (6-5.1), p. 6.10–6.12.
   *
   * @param {number|string|object} arg1 - Temperature T_K or Component
   * @param {number} arg2 - Pressure P_bar or Temperature T_K
   * @param {string|object|number} arg3 - Component or Pressure P_bar
   * @param {'vapor'|'liquid'|'auto'} [arg4='vapor'] - Phase root selection
   * @returns {object} { h_dep_over_rt, h_dep_j_mol, h_dep_kj_mol, Z, A, B, phase }
   */
  function enthalpyDeparture(arg1, arg2, arg3, arg4) {
    const { T_K, P_bar, comp, phase } = resolveTPComp(arg1, arg2, arg3, arg4);
    const params = prPureParams(comp, T_K, P_bar);
    const cubic = solvePRCubic(params.A, params.B);

    let Z;
    const pLower = String(phase).toLowerCase();
    if (pLower === 'liquid') {
      Z = cubic.liquidZ;
    } else if (pLower === 'auto') {
      const phiL = fugacityCoefficientPure(params.A, params.B, cubic.liquidZ);
      const phiV = fugacityCoefficientPure(params.A, params.B, cubic.vaporZ);
      Z = phiL < phiV ? cubic.liquidZ : cubic.vaporZ;
    } else {
      Z = cubic.vaporZ;
    }

    const A = params.A;
    const B = params.B;
    const kappa = params.kappa;
    const alpha = params.alpha;

    const denom = 2.0 * SQRT2 * B;
    const numArg = (Z + (1.0 + SQRT2) * B) / (Z + (1.0 - SQRT2) * B);
    if (numArg <= 0) {
      throw new Error(`enthalpyDeparture: Log argument non-positive (${numArg}).`);
    }
    const termLog = Math.log(numArg);
    const factor = (1.0 + kappa) / Math.sqrt(alpha);
    const h_dep_over_rt = Z - 1.0 - (A / denom) * factor * termLog;
    const h_dep_j_mol = h_dep_over_rt * R_GAS_CONSTANT * T_K;
    const h_dep_kj_mol = h_dep_j_mol / 1000.0;

    return Object.freeze({
      h_dep_over_rt,
      h_dep_j_mol,
      h_dep_kj_mol,
      dimensionless: h_dep_over_rt,
      Z,
      A,
      B,
      phase: pLower,
      valueOf() { return h_dep_over_rt; },
      [Symbol.toPrimitive](hint) {
        if (hint === 'string') return String(h_dep_over_rt);
        return h_dep_over_rt;
      }
    });
  }

  /**
   * 10. entropyDeparture
   * Computes pure-component entropy departure (S - S^ig) and (S - S^ig)/R from PR-76 EOS.
   *
   * Governing Equation:
   *   (S - S^ig)/R = ln(Z - B) - [A / (2*sqrt(2)*B)] * [kappa*sqrt(Tr)/sqrt(alpha)] * ln[(Z + (1+sqrt(2))*B) / (Z + (1-sqrt(2))*B)]
   *
   * Thermodynamic Residual Identity:
   *   (H - H^ig)/(R*T) - (S - S^ig)/R = ln(phi)
   *   (H - H^ig) - T*(S - S^ig) = R*T*ln(phi)
   *
   * Citation:
   *   Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
   *   The Properties of Gases and Liquids, 5th Ed., McGraw-Hill,
   *   Chapter 6, Table 6-1 / Eq. (6-5.2), p. 6.10–6.12.
   *
   * @param {number|string|object} arg1 - Temperature T_K or Component
   * @param {number} arg2 - Pressure P_bar or Temperature T_K
   * @param {string|object|number} arg3 - Component or Pressure P_bar
   * @param {'vapor'|'liquid'|'auto'} [arg4='vapor'] - Phase root selection
   * @returns {object} { s_dep_over_r, s_dep_j_mol_k, Z, A, B, phase }
   */
  function entropyDeparture(arg1, arg2, arg3, arg4) {
    const { T_K, P_bar, comp, phase } = resolveTPComp(arg1, arg2, arg3, arg4);
    const params = prPureParams(comp, T_K, P_bar);
    const cubic = solvePRCubic(params.A, params.B);

    let Z;
    const pLower = String(phase).toLowerCase();
    if (pLower === 'liquid') {
      Z = cubic.liquidZ;
    } else if (pLower === 'auto') {
      const phiL = fugacityCoefficientPure(params.A, params.B, cubic.liquidZ);
      const phiV = fugacityCoefficientPure(params.A, params.B, cubic.vaporZ);
      Z = phiL < phiV ? cubic.liquidZ : cubic.vaporZ;
    } else {
      Z = cubic.vaporZ;
    }

    const A = params.A;
    const B = params.B;
    const kappa = params.kappa;
    const alpha = params.alpha;
    const Tr = params.Tr;

    const denom = 2.0 * SQRT2 * B;
    const numArg = (Z + (1.0 + SQRT2) * B) / (Z + (1.0 - SQRT2) * B);
    if (numArg <= 0) {
      throw new Error(`entropyDeparture: Log argument non-positive (${numArg}).`);
    }
    const termLog = Math.log(numArg);
    const factor = (kappa * Math.sqrt(Tr)) / Math.sqrt(alpha);
    const s_dep_over_r = Math.log(Z - B) - (A / denom) * factor * termLog;
    const s_dep_j_mol_k = s_dep_over_r * R_GAS_CONSTANT;

    return Object.freeze({
      s_dep_over_r,
      s_dep_j_mol_k,
      dimensionless: s_dep_over_r,
      Z,
      A,
      B,
      phase: pLower,
      valueOf() { return s_dep_over_r; },
      [Symbol.toPrimitive](hint) {
        if (hint === 'string') return String(s_dep_over_r);
        return s_dep_over_r;
      }
    });
  }

  /**
   * 11. mixtureParams
   * Computes van der Waals one-fluid mixing rule parameters for a multicomponent mixture:
   *   a_i = 0.45724 * R^2 * Tc_i^2 / Pc_i * alpha_i(T)
   *   b_i = 0.07780 * R * Tc_i / Pc_i
   *   a_ij = sqrt(a_i * a_j) * (1 - k_ij)  [k_ij = 0 DEFAULT]
   *   a_m = sum_i sum_j x_i * x_j * a_ij
   *   b_m = sum_i x_i * b_i
   *   A_m = a_m * P / (R * T)^2
   *   B_m = b_m * P / (R * T)
   *
   * Honesty Rule:
   *   k_ij defaults to 0.0. No invented binary interaction parameters.
   *   Literature parameters will be database-driven when introduced.
   *
   * Citation:
   *   Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
   *   The Properties of Gases and Liquids, 5th Ed., McGraw-Hill,
   *   Chapter 5, Section 5-4, Eq. (5-4.1) & (5-4.2), p. 5.10–5.12.
   *
   * @param {Array<string|object>} comps - Component identifiers
   * @param {Array<number>} x - Mole fractions (must sum to 1.0)
   * @param {number} T_K - Temperature in Kelvin (T > 0)
   * @param {number} P_bar - Pressure in bar (P > 0)
   * @param {Array<Array<number>>|object|null} [kijMatrix=null] - Binary interaction parameters
   * @returns {object} Mixture parameters { a_m, b_m, A_m, B_m, a_i, b_i, A_i, B_i, a_ij, kij, comps, x }
   */
  function mixtureParams(comps, x, T_K, P_bar, kijMatrix = null) {
    if (!Array.isArray(comps) || comps.length === 0) {
      throw new Error(`mixtureParams: comps must be a non-empty array, got ${comps}.`);
    }
    if (!Array.isArray(x) || x.length !== comps.length) {
      throw new Error(`mixtureParams: x array length (${x ? x.length : 0}) must match comps length (${comps.length}).`);
    }
    if (!Number.isFinite(+T_K) || +T_K <= 0) {
      throw new Error(`mixtureParams: Temperature T_K must be a positive finite number, got ${T_K}.`);
    }
    if (!Number.isFinite(+P_bar) || +P_bar <= 0) {
      throw new Error(`mixtureParams: Pressure P_bar must be a positive finite number, got ${P_bar}.`);
    }

    let sumX = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = +x[i];
      if (!Number.isFinite(xi)) {
        throw new Error(`mixtureParams: Mole fraction x[${i}] must be a finite number, got ${x[i]}.`);
      }
      if (xi < 0) {
        throw new Error(`mixtureParams: Negative mole fraction not allowed: x[${i}] = ${xi}.`);
      }
      sumX += xi;
    }

    if (Math.abs(sumX - 1.0) > 1e-4) {
      throw new Error(`mixtureParams: Mole fractions must sum to 1.0 (within 1e-4 tolerance), got sum = ${sumX}.`);
    }
    if (sumX <= 0) {
      throw new Error(`mixtureParams: Sum of mole fractions must be greater than zero.`);
    }

    const normX = x.map(xi => (+xi) / sumX);
    const n = comps.length;

    // k_ij matrix: default to 0.0 (no invented parameters)
    const kij = [];
    for (let i = 0; i < n; i++) {
      kij[i] = [];
      for (let j = 0; j < n; j++) {
        kij[i][j] = 0.0;
        if (i === j) {
          kij[i][j] = 0.0;
        } else if (kijMatrix) {
          if (Array.isArray(kijMatrix) && Array.isArray(kijMatrix[i]) && Number.isFinite(+kijMatrix[i][j])) {
            kij[i][j] = +kijMatrix[i][j];
          } else if (typeof kijMatrix === 'object') {
            const compI = typeof comps[i] === 'object' ? (comps[i].formula || comps[i].name) : comps[i];
            const compJ = typeof comps[j] === 'object' ? (comps[j].formula || comps[j].name) : comps[j];
            const key1 = `${compI}:${compJ}`;
            const key2 = `${compJ}:${compI}`;
            if (Number.isFinite(+kijMatrix[key1])) {
              kij[i][j] = +kijMatrix[key1];
            } else if (Number.isFinite(+kijMatrix[key2])) {
              kij[i][j] = +kijMatrix[key2];
            }
          }
        }
      }
    }

    const pure = comps.map(c => prPureParams(c, +T_K, +P_bar));
    const a_i = pure.map(p => p.a);
    const b_i = pure.map(p => p.b);
    const A_i = pure.map(p => p.A);
    const B_i = pure.map(p => p.B);

    let a_m = 0.0;
    let b_m = 0.0;
    const a_ij = [];

    for (let i = 0; i < n; i++) {
      a_ij[i] = [];
      b_m += normX[i] * b_i[i];
      for (let j = 0; j < n; j++) {
        const aVal = Math.sqrt(a_i[i] * a_i[j]) * (1.0 - kij[i][j]);
        a_ij[i][j] = aVal;
        a_m += normX[i] * normX[j] * aVal;
      }
    }

    if (b_m <= 0) {
      throw new Error(`mixtureParams: Co-volume parameter b_m must be positive, got ${b_m}.`);
    }

    const RT = R_BAR_M3_MOL_K * (+T_K);
    const A_m = (a_m * (+P_bar)) / (RT * RT);
    const B_m = (b_m * (+P_bar)) / RT;

    return Object.freeze({
      comps,
      x: normX,
      T_K: +T_K,
      P_bar: +P_bar,
      a_m,
      b_m,
      A_m,
      B_m,
      A: A_m,
      B: B_m,
      pureParams: pure,
      a_i,
      b_i,
      A_i,
      B_i,
      a_ij,
      kij
    });
  }

  /**
   * 12. mixtureFugacityCoeff
   * Computes the fugacity coefficients phi_hat_i of each component in a multicomponent mixture
   * using the Peng-Robinson (PR-76) equation of state with van der Waals one-fluid mixing rules.
   *
   * Governing Equation:
   *   ln(phi_hat_i) = (b_i / b_m) * (Z - 1) - ln(Z - B_m)
   *                   - [A_m / (2 * sqrt(2) * B_m)] * [2 * sum_j(x_j * a_ij) / a_m - b_i / b_m]
   *                   * ln[(Z + (1 + sqrt(2)) * B_m) / (Z + (1 - sqrt(2)) * B_m)]
   *
   * Citation:
   *   Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
   *   The Properties of Gases and Liquids, 5th Ed., McGraw-Hill,
   *   Chapter 8, Section 8-12, Eq. (8-12.10) & Table 8-3, p. 8.44–8.46.
   *   Peng, D.-Y.; Robinson, D.B. (1976). Ind. Eng. Chem. Fundam., 15(1), 59–64.
   *
   * @param {Array<string|object>} comps - Component identifiers
   * @param {Array<number>} x - Mole fractions
   * @param {number} T_K - Temperature in Kelvin
   * @param {number} P_bar - Pressure in bar
   * @param {'vapor'|'liquid'|'auto'} [phase='vapor'] - Phase root selection
   * @param {Array<Array<number>>|object|null} [kijMatrix=null] - Optional binary interaction parameters
   * @returns {object} { phi, lnPhi, fugacity_bar, Z, A, B, a_m, b_m, cubic, phase, comps, x, byComponent, phi_m, lnPhi_m }
   */
  function mixtureFugacityCoeff(comps, x, T_K, P_bar, phase = 'vapor', kijMatrix = null) {
    let selectedPhase = phase;
    let selectedKij = kijMatrix;
    if (typeof selectedPhase === 'object' && selectedPhase !== null) {
      selectedKij = selectedPhase;
      selectedPhase = 'vapor';
    }

    const params = mixtureParams(comps, x, T_K, P_bar, selectedKij);
    const cubic = solvePRCubic(params.A_m, params.B_m);

    let Z;
    const pLower = String(selectedPhase || 'vapor').toLowerCase();
    if (pLower === 'liquid') {
      Z = cubic.liquidZ;
    } else if (pLower === 'auto') {
      const factor = params.A_m / (2.0 * SQRT2 * params.B_m);
      const logTermL = Math.log((cubic.liquidZ + (1.0 + SQRT2) * params.B_m) / (cubic.liquidZ + (1.0 - SQRT2) * params.B_m));
      const lnPhiL = (cubic.liquidZ - 1.0) - Math.log(cubic.liquidZ - params.B_m) - factor * logTermL;

      const logTermV = Math.log((cubic.vaporZ + (1.0 + SQRT2) * params.B_m) / (cubic.vaporZ + (1.0 - SQRT2) * params.B_m));
      const lnPhiV = (cubic.vaporZ - 1.0) - Math.log(cubic.vaporZ - params.B_m) - factor * logTermV;

      Z = lnPhiL < lnPhiV ? cubic.liquidZ : cubic.vaporZ;
    } else {
      Z = cubic.vaporZ;
    }

    if (Z <= params.B_m) {
      throw new Error(`mixtureFugacityCoeff: Selected compressibility factor Z (${Z}) must exceed B_m (${params.B_m}).`);
    }

    const denom = 2.0 * SQRT2 * params.B_m;
    const numArg = (Z + (1.0 + SQRT2) * params.B_m) / (Z + (1.0 - SQRT2) * params.B_m);
    if (numArg <= 0) {
      throw new Error(`mixtureFugacityCoeff: Log argument non-positive (${numArg}).`);
    }
    const logRatio = Math.log(numArg);
    const factor = params.A_m / denom;

    const n = comps.length;
    const phi = [];
    const lnPhi = [];
    const fugacity_bar = [];
    const byComponent = {};

    for (let i = 0; i < n; i++) {
      const b_ratio = params.b_i[i] / params.b_m;
      let sumA = 0.0;
      for (let j = 0; j < n; j++) {
        sumA += params.x[j] * params.a_ij[i][j];
      }
      const a_bracket = (2.0 * sumA / params.a_m) - b_ratio;
      const term1 = b_ratio * (Z - 1.0);
      const term2 = Math.log(Z - params.B_m);
      const term3 = factor * a_bracket * logRatio;

      const valLnPhi = term1 - term2 - term3;
      const valPhi = Math.exp(valLnPhi);
      const valFug = params.x[i] * valPhi * (+P_bar);

      phi.push(valPhi);
      lnPhi.push(valLnPhi);
      fugacity_bar.push(valFug);

      const compName = typeof comps[i] === 'object' ? (comps[i].formula || comps[i].name || `comp_${i}`) : String(comps[i]);
      byComponent[compName] = Object.freeze({
        formula: compName,
        x: params.x[i],
        phi: valPhi,
        lnPhi: valLnPhi,
        fugacity_bar: valFug
      });
    }

    const lnPhi_m = (Z - 1.0) - Math.log(Z - params.B_m) - factor * logRatio;
    const phi_m = Math.exp(lnPhi_m);

    return Object.freeze({
      phi,
      lnPhi,
      fugacity_bar,
      Z,
      A: params.A_m,
      B: params.B_m,
      A_m: params.A_m,
      B_m: params.B_m,
      a_m: params.a_m,
      b_m: params.b_m,
      cubic,
      phase: pLower,
      comps,
      x: params.x,
      phi_m,
      lnPhi_m,
      byComponent,
      params
    });
  }

  /**
   * 13. wilsonK
   * Computes initial equilibrium K-value estimate from the Wilson (1969) correlation:
   *   K_i = (Pc_i / P) * exp[ 5.37 * (1 + omega_i) * (1 - Tc_i / T) ]
   *
   * Citation:
   *   Wilson, G.M. (1969). "A modified Redlich-Kwong equation of state, application to
   *   general physical data calculations", 65th National AIChE Meeting.
   *   Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
   *   The Properties of Gases and Liquids, 5th Ed., McGraw-Hill,
   *   Chapter 8, Section 8-12, Eq. (8-12.1), p. 8.42.
   *
   * @param {string|object} comp - Component identifier
   * @param {number} T_K - Temperature in Kelvin
   * @param {number} P_bar - Pressure in bar
   * @returns {number} Estimated K_i
   */
  function wilsonK(comp, T_K, P_bar) {
    const c = resolveComponent(comp);
    const crit = c.critical_properties;
    if (!crit || !Number.isFinite(+crit.Tc_K) || !Number.isFinite(+crit.Pc_bar)) {
      throw new Error(`wilsonK: Missing critical properties (Tc, Pc) for ${c.formula || comp}.`);
    }
    if (!Number.isFinite(+crit.omega)) {
      throw new Error(`wilsonK: Missing acentric factor omega for ${c.formula || comp}.`);
    }
    const Tc = +crit.Tc_K;
    const Pc = +crit.Pc_bar;
    const omega = +crit.omega;
    const P = +P_bar;
    const T = +T_K;

    const Tr = T / Tc;
    const exponent = 5.37 * (1.0 + omega) * (1.0 - 1.0 / Tr);
    return (Pc / P) * Math.exp(exponent);
  }

  /**
   * 14. flashPT_PR
   * Solves isothermal-isobaric (PT) vapor-liquid equilibrium (VLE) flash using
   * the Peng-Robinson (PR-76) equation of state with successive-substitution iteration.
   *
   * Algorithm:
   *   1. Initial K_i from Wilson correlation:
   *      K_i^(0) = (Pc_i / P) * exp[ 5.37 * (1 + omega_i) * (1 - Tc_i / T) ]
   *   2. Rachford-Rice solver for vapor fraction beta:
   *      sum_i [ z_i * (K_i - 1) / (1 + beta * (K_i - 1)) ] = 0
   *   3. Evaluate phase boundaries:
   *      - beta <= 0 -> all liquid (x = z, phase = 'liquid')
   *      - beta >= 1 -> all vapor (y = z, phase = 'vapor')
   *   4. In two-phase region (0 < beta < 1):
   *      x_i = z_i / [1 + beta * (K_i - 1)]
   *      y_i = K_i * x_i
   *      Normalize x_i, y_i
   *   5. Update K-values from PR mixture fugacity coefficients:
   *      K_i^(new) = phi_L,i / phi_V,i
   *   6. Check convergence:
   *      max_i |(K_i^(new) - K_i) / K_i| < tolerance (default 1e-8)
   *
   * Citations:
   *   - Peng, D.-Y.; Robinson, D.B. (1976). Ind. Eng. Chem. Fundam., 15(1), 59–64.
   *   - Wilson, G.M. (1969). 65th National AIChE Meeting.
   *   - Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
   *     The Properties of Gases and Liquids, 5th Ed., McGraw-Hill,
   *     Chapter 8, Section 8-12, Eq. (8-12.1) & (8-12.10).
   *   - Rachford, H.H.; Rice, J.D. (1952). J. Pet. Technol., 4(10), 19–20.
   *
   * @param {Array<string|object>} comps - Component identifiers
   * @param {Array<number>} z - Feed mole fractions (must sum to 1.0)
   * @param {number} T_K - Temperature in Kelvin (T > 0)
   * @param {number} P_bar - Pressure in bar (P > 0)
   * @param {object} [options={}] - Options { tolerance: 1e-8, maxIterations: 100, kijMatrix: null }
   * @returns {object} { beta, x, y, K, iterations, converged, phase, state, phi_L, phi_V, byComponent }
   */
  function flashPT_PR(comps, z, T_K, P_bar, options = {}) {
    const tol = options.tolerance || 1e-8;
    const maxIter = options.maxIterations || 100;
    const kij = options.kijMatrix || null;

    if (!Array.isArray(comps) || comps.length === 0) {
      throw new Error('flashPT_PR: comps must be a non-empty array.');
    }
    if (!Array.isArray(z) || z.length !== comps.length) {
      throw new Error(`flashPT_PR: z array length (${z ? z.length : 0}) must match comps length (${comps.length}).`);
    }
    if (!Number.isFinite(+T_K) || +T_K <= 0) {
      throw new Error(`flashPT_PR: Temperature T_K must be a positive finite number, got ${T_K}.`);
    }
    if (!Number.isFinite(+P_bar) || +P_bar <= 0) {
      throw new Error(`flashPT_PR: Pressure P_bar must be a positive finite number, got ${P_bar}.`);
    }

    let sumZ = 0;
    for (let i = 0; i < z.length; i++) {
      const zi = +z[i];
      if (!Number.isFinite(zi)) {
        throw new Error(`flashPT_PR: Feed mole fraction z[${i}] must be a finite number, got ${z[i]}.`);
      }
      if (zi < 0) {
        throw new Error(`flashPT_PR: Negative mole fraction not allowed: z[${i}] = ${zi}.`);
      }
      sumZ += zi;
    }
    if (Math.abs(sumZ - 1.0) > 1e-4) {
      throw new Error(`flashPT_PR: Feed mole fractions must sum to 1.0 (within 1e-4 tolerance), got sum = ${sumZ}.`);
    }
    if (sumZ <= 0) {
      throw new Error(`flashPT_PR: Sum of feed mole fractions must be greater than zero.`);
    }

    const normZ = z.map(zi => (+zi) / sumZ);

    // Resolve Rachford-Rice solver: reuse thermo/flash.js rachfordRice
    const flash = flashEngine || (typeof globalThis !== 'undefined' ? globalThis.NiraThermoFlash : null);
    const rrSolver = (flash && typeof flash.rachfordRice === 'function')
      ? flash.rachfordRice
      : function fallbackRachfordRice(zVec, kVec) {
          let f0 = 0, f1 = 0;
          for (let i = 0; i < zVec.length; i++) {
            f0 += zVec[i] * (kVec[i] - 1.0);
            f1 += zVec[i] * (kVec[i] - 1.0) / kVec[i];
          }
          if (f0 <= 0) {
            return { beta: 0.0, state: 'subcooled-liquid', x: zVec.slice(), y: zVec.map((zi, i) => zi * kVec[i]) };
          }
          if (f1 >= 0) {
            return { beta: 1.0, state: 'superheated-vapor', y: zVec.slice(), x: zVec.map((zi, i) => zi / kVec[i]) };
          }
          let b = 0.5;
          for (let it = 0; it < 50; it++) {
            let f = 0, df = 0;
            for (let i = 0; i < zVec.length; i++) {
              const d = 1.0 + b * (kVec[i] - 1.0);
              f += zVec[i] * (kVec[i] - 1.0) / d;
              df -= zVec[i] * Math.pow(kVec[i] - 1.0, 2) / (d * d);
            }
            if (Math.abs(f) < 1e-12) break;
            const step = df !== 0 ? f / df : 0;
            b = Math.max(1e-8, Math.min(1.0 - 1e-8, b - step));
          }
          const xV = zVec.map((zi, i) => zi / (1.0 + b * (kVec[i] - 1.0)));
          const yV = xV.map((xi, i) => xi * kVec[i]);
          return { beta: b, state: 'two-phase', x: xV, y: yV };
        };

    let K = comps.map(c => wilsonK(c, +T_K, +P_bar));
    let beta = 0.0;
    let x = normZ.slice();
    let y = normZ.slice();
    let converged = false;
    let iterations = 0;
    let phase = 'two-phase';
    let phi_L = null;
    let phi_V = null;

    for (let iter = 1; iter <= maxIter; iter++) {
      iterations = iter;
      const rr = rrSolver(normZ, K, { tolerance: 1e-12 });
      beta = rr.beta;

      if (rr.state === 'subcooled-liquid' || beta <= 0.0) {
        beta = 0.0;
        x = normZ.slice();
        const rawY = normZ.map((zi, i) => zi * K[i]);
        const sumY = rawY.reduce((a, b) => a + b, 0);
        y = sumY > 0 ? rawY.map(yi => yi / sumY) : rawY;
        phase = 'liquid';
        converged = true;
        break;
      }
      if (rr.state === 'superheated-vapor' || beta >= 1.0) {
        beta = 1.0;
        y = normZ.slice();
        const rawX = normZ.map((zi, i) => zi / K[i]);
        const sumX = rawX.reduce((a, b) => a + b, 0);
        x = sumX > 0 ? rawX.map(xi => xi / sumX) : rawX;
        phase = 'vapor';
        converged = true;
        break;
      }

      // In two-phase region: normalize x and y
      const sumX = rr.x.reduce((a, b) => a + b, 0);
      const sumY = rr.y.reduce((a, b) => a + b, 0);
      x = rr.x.map(xi => xi / sumX);
      y = rr.y.map(yi => yi / sumY);

      const liqRes = mixtureFugacityCoeff(comps, x, +T_K, +P_bar, 'liquid', kij);
      const vapRes = mixtureFugacityCoeff(comps, y, +T_K, +P_bar, 'vapor', kij);
      phi_L = liqRes.phi;
      phi_V = vapRes.phi;

      const K_new = comps.map((_, i) => phi_L[i] / phi_V[i]);
      let maxRelErr = 0.0;
      for (let i = 0; i < comps.length; i++) {
        const relErr = Math.abs(K_new[i] - K[i]) / K[i];
        if (relErr > maxRelErr) {
          maxRelErr = relErr;
        }
      }

      K = K_new;
      if (maxRelErr < tol) {
        converged = true;
        phase = 'two-phase';
        break;
      }
    }

    if (!converged) {
      throw new Error(`flashPT_PR: Failed to converge within ${maxIter} iterations.`);
    }

    const byComponent = {};
    for (let i = 0; i < comps.length; i++) {
      const compName = typeof comps[i] === 'object' ? (comps[i].formula || comps[i].name || `comp_${i}`) : String(comps[i]);
      byComponent[compName] = Object.freeze({
        z: normZ[i],
        x: x[i],
        y: y[i],
        K: K[i],
        phi_L: phi_L ? phi_L[i] : null,
        phi_V: phi_V ? phi_V[i] : null
      });
    }

    return Object.freeze({
      beta,
      x,
      y,
      K,
      iterations,
      converged,
      phase,
      state: phase === 'liquid' ? 'subcooled-liquid' : phase === 'vapor' ? 'superheated-vapor' : 'two-phase',
      phi_L,
      phi_V,
      comps,
      z: normZ,
      byComponent
    });
  }

  return Object.freeze({
    OMEGA_A,
    OMEGA_B,
    R_GAS_CONSTANT,
    R_BAR_M3_MOL_K,
    R_BAR_L_MOL_K,
    calculateKappa,
    calculateAlpha,
    prPureParams,
    solvePRCubic,
    fugacityCoefficientPure,
    solvePRPure,
    evalPREquation,
    fugacityCoeff,
    enthalpyDeparture,
    entropyDeparture,
    mixtureParams,
    mixtureFugacityCoeff,
    wilsonK,
    flashPT_PR,
    resolveComponent
  });
});
