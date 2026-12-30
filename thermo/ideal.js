/**
 * NIRA Chemicals V10 — Pure Thermodynamic Calculation Engine (Ideal Gas & Pure Component)
 * File: thermo/ideal.js
 *
 * SCIENTIFIC ARCHITECTURE & STANDARDS:
 * - Based strictly on NIST Chemistry WebBook (SRD 69) and CODATA recommended thermochemical data.
 * - Pure mathematical functions — zero DOM, UI, or global state dependencies.
 * - Compatible with Node.js (CommonJS) and browser runtimes.
 *
 * FUNCTIONS IMPLEMENTED:
 *   1. psatAntoine(comp, T_K, unitOut = 'mmHg')
 *      - Computes liquid vapor pressure via the Antoine equation.
 *   2. cpIG(comp, T_K, basis = 'molar')
 *      - Computes ideal-gas isobaric heat capacity Cp via NIST Shomate equation or calibrated polynomial.
 *   3. enthalpyIG(comp, T_K, T_ref_K = 298.15)
 *      - Computes absolute enthalpy H°(T) and sensible enthalpy (H°(T) - H°(T_ref)) [kJ/mol].
 *   4. entropyIG(comp, T_K, P_bar = 1.0, T_ref_K = 298.15, P_ref_bar = 1.0)
 *      - Computes absolute entropy S°(T, P) [J/(mol·K)] including ideal-gas pressure correction.
 *   5. standardReactionEnthalpy(stoichMap)
 *      - Computes standard reaction enthalpy ΔH_rxn°(298.15 K) [kJ/mol] from NIST formation enthalpies.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NiraThermoIdeal = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Load component database
  let componentsDb;
  if (typeof require === 'function') {
    try {
      const path = require('path');
      const fs = require('fs');
      const dbPath = path.join(__dirname, 'components.json');
      componentsDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    } catch (e) {
      // In case of dynamic load or bundle
      componentsDb = null;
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

  // Universal gas constant R [J/(mol·K)] — CODATA 2018 recommended value
  const R_GAS_CONSTANT = 8.314462618;
  const T_STD_REF_K = 298.15;
  const P_STD_REF_BAR = 1.0;

  // Conversion factors
  const BAR_TO_MMHG = 760.0 / 1.01325; // 750.0616827 mmHg per bar
  const BAR_TO_KPA = 100.0;
  const BAR_TO_PA = 100000.0;
  const BAR_TO_ATM = 1.0 / 1.01325;

  /**
   * Resolve component object from key, formula, or object
   * @param {string|object} compInput
   * @returns {object} resolved component record
   */
  function resolveComponent(compInput) {
    if (!compInput) {
      throw new Error('resolveComponent: compInput must not be null or undefined');
    }
    if (typeof compInput === 'object' && compInput.formula && compInput.mw) {
      return compInput;
    }
    if (!componentsDb || !componentsDb.components) {
      throw new Error('resolveComponent: components.json database is not loaded');
    }
    const comps = componentsDb.components;
    if (comps[compInput]) {
      return comps[compInput];
    }
    // Case-insensitive lookup by key, formula, or name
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
    throw new Error(`resolveComponent: Unknown chemical component "${compInput}". Component not found in components.json.`);
  }

  /**
   * Antoine set selection: a component may carry a primary
   * `antoine` set plus sourced `antoine_process` sets (e.g. H2O
   * ambient fit preserved, Bridgeman & Aldrich process-range sets
   * added 24 Dec 2026). The set whose stated range covers T_K is
   * used (narrowest covering range wins); outside every range the
   * nearest set is used and callers disclose the extrapolation.
   */
  function antoineSets(c) {
    const sets = [];
    if (c && c.antoine) sets.push(c.antoine);
    if (c && Array.isArray(c.antoine_process)) {
      c.antoine_process.forEach((a) => sets.push(a));
    }
    return sets.filter((a) => a && a.A !== null && a.B !== null && a.C !== null);
  }
  function selectAntoine(c, T_K) {
    const sets = antoineSets(c);
    if (!sets.length) return c ? c.antoine : null;
    const covering = sets.filter((a) => T_K >= +a.T_min_K && T_K <= +a.T_max_K);
    if (covering.length) {
      covering.sort((x, y) => (x.T_max_K - x.T_min_K) - (y.T_max_K - y.T_min_K));
      return covering[0];
    }
    let best = sets[0]; let bestDist = Infinity;
    sets.forEach((a) => {
      const dist = T_K > +a.T_max_K ? T_K - +a.T_max_K : +a.T_min_K - T_K;
      if (dist < bestDist) { bestDist = dist; best = a; }
    });
    return best;
  }

  /**
   * 1. psatAntoine
   * Computes vapor pressure of pure liquid at temperature T_K using NIST Antoine constants.
   *
   * Standard NIST Antoine Form:
   *   log10(P) = A - (B / (T_eqn + C))
   *
   * @param {string|object} comp - Component key, formula, or record (e.g. 'H2O', 'CH3OH')
   * @param {number} T_K - Temperature in Kelvin (must be finite positive number)
   * @param {string} [unitOut='mmHg'] - Desired output pressure unit: 'mmHg' | 'bar' | 'kPa' | 'Pa' | 'atm'
   * @returns {number} Vapor pressure in unitOut
   */
  function psatAntoine(comp, T_K, unitOut = 'mmHg') {
    if (!Number.isFinite(+T_K) || +T_K <= 0) {
      throw new Error(`psatAntoine: Invalid temperature T_K = ${T_K}. Temperature must be a positive finite number in Kelvin.`);
    }
    const c = resolveComponent(comp);
    const ant = selectAntoine(c, +T_K);

    if (!ant || ant.A === null || ant.B === null || ant.C === null) {
      const reason = ant && ant.note ? ant.note : 'Vapor pressure parameters not available.';
      throw new Error(`psatAntoine: Component ${c.formula} (${c.name}) does not have valid liquid Antoine parameters: ${reason}`);
    }

    // Convert input T_K to the equation's native temperature unit
    let T_eqn;
    if (ant.T_unit === 'K') {
      T_eqn = +T_K;
    } else if (ant.T_unit === 'C') {
      T_eqn = +T_K - 273.15;
    } else {
      throw new Error(`psatAntoine: Unsupported Antoine temperature unit "${ant.T_unit}" for component ${c.formula}.`);
    }

    const denom = T_eqn + ant.C;
    if (Math.abs(denom) < 1e-9) {
      throw new Error(`psatAntoine: Singularity in Antoine equation denominator (T + C = 0) at T_K = ${T_K} for ${c.formula}.`);
    }

    const log10_P = ant.A - (ant.B / denom);
    const P_native = Math.pow(10, log10_P);

    // Convert P_native from ant.P_unit to bar first
    let P_bar;
    if (ant.P_unit === 'bar') {
      P_bar = P_native;
    } else if (ant.P_unit === 'mmHg') {
      P_bar = P_native / BAR_TO_MMHG;
    } else if (ant.P_unit === 'kPa') {
      P_bar = P_native / BAR_TO_KPA;
    } else if (ant.P_unit === 'Pa') {
      P_bar = P_native / BAR_TO_PA;
    } else if (ant.P_unit === 'atm') {
      P_bar = P_native / BAR_TO_ATM;
    } else {
      throw new Error(`psatAntoine: Unsupported native Antoine pressure unit "${ant.P_unit}".`);
    }

    // Convert P_bar to unitOut
    const u = String(unitOut).toLowerCase();
    switch (u) {
      case 'bar':
        return P_bar;
      case 'mmhg':
      case 'torr':
        return P_bar * BAR_TO_MMHG;
      case 'kpa':
        return P_bar * BAR_TO_KPA;
      case 'pa':
        return P_bar * BAR_TO_PA;
      case 'atm':
        return P_bar * BAR_TO_ATM;
      default:
        throw new Error(`psatAntoine: Unrecognized output unit "${unitOut}". Supported units: 'mmHg', 'bar', 'kPa', 'Pa', 'atm'.`);
    }
  }

  /**
   * 2. cpIG
   * Computes ideal-gas isobaric heat capacity Cp at temperature T_K.
   *
   * Evaluated via NIST Shomate Equation:
   *   t = T / 1000 K
   *   Cp° = A + B*t + C*t^2 + D*t^3 + E/t^2  [J/(mol·K)]
   * Or via standard polynomial:
   *   Cp° = A + B*T + C*T^2 + D*T^3          [J/(mol·K)]
   *
   * @param {string|object} comp - Component key, formula, or record
   * @param {number} T_K - Temperature in Kelvin (must be finite positive number)
   * @param {string} [basis='molar'] - 'molar' -> J/(mol·K) | 'mass' -> kJ/(kg·K)
   * @returns {number} Heat capacity in requested basis
   */
  function cpIG(comp, T_K, basis = 'molar') {
    if (!Number.isFinite(+T_K) || +T_K <= 0) {
      throw new Error(`cpIG: Invalid temperature T_K = ${T_K}. Must be positive finite number.`);
    }
    const c = resolveComponent(comp);
    const cpData = c.cp_ideal_gas;
    if (!cpData) {
      throw new Error(`cpIG: No ideal-gas Cp data found for component ${c.formula} (${c.name}).`);
    }

    let cp_molar_J_mol_K;
    if (cpData.type === 'shomate') {
      const p = cpData.parameters;
      const t = +T_K / 1000.0;
      const t2 = t * t;
      const t3 = t2 * t;
      const inv_t2 = 1.0 / t2;
      cp_molar_J_mol_K = p.A + (p.B * t) + (p.C * t2) + (p.D * t3) + (p.E * inv_t2);
    } else if (cpData.type === 'polynomial') {
      const p = cpData.parameters;
      const T = +T_K;
      const T2 = T * T;
      const T3 = T2 * T;
      cp_molar_J_mol_K = p.A + (p.B * T) + (p.C * T2) + ((p.D || 0) * T3);
    } else {
      throw new Error(`cpIG: Unsupported Cp equation type "${cpData.type}" for ${c.formula}.`);
    }

    const b = String(basis).toLowerCase();
    if (b === 'molar') {
      return cp_molar_J_mol_K; // J/(mol·K)
    } else if (b === 'mass') {
      // J/(mol·K) / (g/mol) = J/(g·K) = kJ/(kg·K)
      return cp_molar_J_mol_K / c.mw;
    } else {
      throw new Error(`cpIG: Unrecognized basis "${basis}". Supported: 'molar' (J/mol·K) or 'mass' (kJ/kg·K).`);
    }
  }

  /**
   * 3. enthalpyIG
   * Computes standard enthalpy of ideal gas H°(T_K) [kJ/mol].
   *
   * For Shomate formulation (NIST SRD 69):
   *   t = T / 1000 K
   *   H°(T) = A*t + B*t^2/2 + C*t^3/3 + D*t^4/4 - E/t + F  [kJ/mol]
   *   Sensible enthalpy: H_sens(T) = H°(T) - H°(T_ref)     [kJ/mol]
   *
   * @param {string|object} comp - Component
   * @param {number} T_K - Temperature in Kelvin
   * @param {number} [T_ref_K=298.15] - Reference temperature in Kelvin
   * @returns {{ h_molar_kj_mol: number, h_sensible_kj_mol: number, basis: string }}
   */
  function enthalpyIG(comp, T_K, T_ref_K = T_STD_REF_K) {
    if (!Number.isFinite(+T_K) || +T_K <= 0) {
      throw new Error(`enthalpyIG: Invalid temperature T_K = ${T_K}.`);
    }
    const c = resolveComponent(comp);
    const cpData = c.cp_ideal_gas;
    if (!cpData) {
      throw new Error(`enthalpyIG: No thermochemical data found for component ${c.formula}.`);
    }

    function evalH(T) {
      if (cpData.type === 'shomate') {
        const p = cpData.parameters;
        const t = T / 1000.0;
        const t2 = t * t;
        const t3 = t2 * t;
        const t4 = t3 * t;
        return (p.A * t) + (p.B * t2 / 2.0) + (p.C * t3 / 3.0) + (p.D * t4 / 4.0) - (p.E / t) + p.F;
      } else if (cpData.type === 'polynomial') {
        // Analytical integral of Cp dT from 298.15 K to T
        const p = cpData.parameters;
        const deltaT = T - T_STD_REF_K;
        const deltaT2 = (T * T - T_STD_REF_K * T_STD_REF_K) / 2.0;
        const deltaT3 = (T * T * T - T_STD_REF_K * T_STD_REF_K * T_STD_REF_K) / 3.0;
        const deltaT4 = (Math.pow(T, 4) - Math.pow(T_STD_REF_K, 4)) / 4.0;
        const integral_J_mol = (p.A * deltaT) + (p.B * deltaT2) + (p.C * deltaT3) + ((p.D || 0) * deltaT4);
        return c.delta_hf_298_15_kj_mol + (integral_J_mol / 1000.0);
      }
      throw new Error(`enthalpyIG: Unsupported type ${cpData.type}`);
    }

    const H_T = evalH(+T_K);
    const H_ref = evalH(+T_ref_K);

    return {
      h_molar_kj_mol: H_T,
      h_sensible_kj_mol: H_T - H_ref,
      basis: 'kJ/mol'
    };
  }

  /**
   * 4. entropyIG
   * Computes standard entropy of ideal gas S°(T_K, P_bar) [J/(mol·K)].
   *
   * For Shomate formulation (NIST SRD 69):
   *   t = T / 1000 K
   *   S°(T, 1 bar) = A*ln(t) + B*t + C*t^2/2 + D*t^3/3 - E/(2*t^2) + G  [J/(mol·K)]
   *
   * Ideal Gas Pressure Correction:
   *   S(T, P) = S°(T, P_ref) - R * ln(P / P_ref)
   *
   * @param {string|object} comp - Component
   * @param {number} T_K - Temperature in Kelvin
   * @param {number} [P_bar=1.0] - Pressure in bar
   * @param {number} [T_ref_K=298.15] - Reference temperature
   * @param {number} [P_ref_bar=1.0] - Reference pressure
   * @returns {number} Entropy in J/(mol·K)
   */
  function entropyIG(comp, T_K, P_bar = P_STD_REF_BAR, T_ref_K = T_STD_REF_K, P_ref_bar = P_STD_REF_BAR) {
    if (!Number.isFinite(+T_K) || +T_K <= 0) {
      throw new Error(`entropyIG: Invalid temperature T_K = ${T_K}.`);
    }
    if (!Number.isFinite(+P_bar) || +P_bar <= 0) {
      throw new Error(`entropyIG: Invalid pressure P_bar = ${P_bar}. Must be positive.`);
    }
    const c = resolveComponent(comp);
    const cpData = c.cp_ideal_gas;
    if (!cpData) {
      throw new Error(`entropyIG: No thermochemical data found for component ${c.formula}.`);
    }

    let S_1bar;
    if (cpData.type === 'shomate') {
      const p = cpData.parameters;
      const t = +T_K / 1000.0;
      const t2 = t * t;
      const t3 = t2 * t;
      const inv_2t2 = 1.0 / (2.0 * t2);
      S_1bar = (p.A * Math.log(t)) + (p.B * t) + (p.C * t2 / 2.0) + (p.D * t3 / 3.0) - (p.E * inv_2t2) + p.G;
    } else if (cpData.type === 'polynomial') {
      // Numerical / logarithmic integral of Cp/T dT from 298.15 K
      const p = cpData.parameters;
      const lnRatio = Math.log(+T_K / T_STD_REF_K);
      const deltaT = +T_K - T_STD_REF_K;
      const deltaT2 = (+T_K * +T_K - T_STD_REF_K * T_STD_REF_K) / 2.0;
      const int_Cp_over_T = (p.A * lnRatio) + (p.B * deltaT) + (p.C * deltaT2);
      // S°298 from NIST Chemistry WebBook (strictly required; no silent fallback)
      if (!Number.isFinite(c.entropy_std_298_j_mol_k)) {
        throw new Error(`entropyIG: Missing standard entropy entropy_std_298_j_mol_k in components.json for polynomial component ${c.formula} (${c.name}).`);
      }
      const S_std = c.entropy_std_298_j_mol_k;
      S_1bar = S_std + int_Cp_over_T;
    } else {
      throw new Error(`entropyIG: Unsupported type ${cpData.type}`);
    }

    // Ideal-gas pressure correction: - R * ln(P / P_ref)
    const pressCorrection = -R_GAS_CONSTANT * Math.log(+P_bar / +P_ref_bar);
    return S_1bar + pressCorrection;
  }

  /**
   * 5. standardReactionEnthalpy
   * Computes standard enthalpy of reaction at 298.15 K, 1 bar (ideal gas)
   *   ΔH_rxn°(298.15 K) = Σ [ ν_i * ΔH_f,i°(298.15 K) ]
   *
   * @param {Object.<string, number>} stoichMap - Mapping of component ID to stoichiometric coefficient ν_i
   *        (Reactants negative, Products positive)
   * @returns {number} Standard enthalpy of reaction [kJ/mol of reaction extent]
   */
  function standardReactionEnthalpy(stoichMap) {
    if (!stoichMap || typeof stoichMap !== 'object') {
      throw new Error('standardReactionEnthalpy: stoichMap must be an object { [compId]: nu_i }');
    }
    let dH_rxn = 0.0;
    for (const [compId, nu] of Object.entries(stoichMap)) {
      if (!Number.isFinite(+nu)) {
        throw new Error(`standardReactionEnthalpy: Invalid stoichiometric coefficient for ${compId}: ${nu}`);
      }
      const c = resolveComponent(compId);
      dH_rxn += (+nu) * c.delta_hf_298_15_kj_mol;
    }
    return dH_rxn;
  }

  /**
   * Get all registered component IDs
   * @returns {string[]}
   */
  function listComponents() {
    if (!componentsDb || !componentsDb.components) return [];
    return Object.keys(componentsDb.components);
  }

  /**
   * Get raw component record
   * @param {string} compKey
   * @returns {object}
   */
  function getComponent(compKey) {
    return resolveComponent(compKey);
  }

  return Object.freeze({
    psatAntoine,
    selectAntoine,
    antoineSets,
    cpIG,
    enthalpyIG,
    entropyIG,
    standardReactionEnthalpy,
    listComponents,
    getComponent,
    resolveComponent,
    CONSTANTS: Object.freeze({
      R_GAS_CONSTANT,
      T_STD_REF_K,
      P_STD_REF_BAR,
      BAR_TO_MMHG,
      BAR_TO_KPA,
      BAR_TO_PA,
      BAR_TO_ATM
    })
  });
});
