/* NIRA Chemicals V10 — Stage 2B-3 Standalone Acetic Acid (Methanol Carbonylation) Engine
 * Pure UMD/CommonJS + browser module (`NiraAceticEngine`) with zero global S dependencies.
 *
 * SCIENTIFIC SCOPE & HONESTY DISCLOSURE:
 * - Implements a SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION stoichiometric material,
 *   elemental (C, H, O), and standard gas-phase reaction enthalpy balance for Methanol Carbonylation:
 *     CH3OH + CO -> CH3COOH
 * - Clearly labeled as PRESCRIBED CONVERSION (user-supplied limiting-reactant conversion X),
 *   NOT a catalyst kinetics model (Rh/Ir Monsanto or Cativa), NOT HI promoter chemistry,
 *   NOT water-gas shift side-reaction modeling, and NOT non-ideal acetic-acid/water VLE or
 *   distillation column hydraulics.
 * - Flash (V-101) and column (C-101, C-102) separations use explicitly supplied prescribed
 *   split fractions (default clearly flagged as illustrative assumed splits, NOT VLE predictions).
 *
 * THERMOCHEMICAL & PHYSICAL PROPERTY SOURCES (thermo/components.json):
 * - CH3OH:   MW = 32.0419 kg/kmol, dHf_298(g) = -200.94 kJ/mol  (NIST SRD 69, Pedley 1986 / Chase 1998)
 * - CO:      MW = 28.0101 kg/kmol, dHf_298(g) = -110.53 kJ/mol  (NIST SRD 69, Chase 1998 / Cox 1989)
 * - CH3COOH: MW = 60.0520 kg/kmol, dHf_298(g) = -432.20 kJ/mol  (NIST SRD 69, Pedley 1986 / Chase 1998)
 * - H2O:     MW = 18.0153 kg/kmol, dHf_298(g) = -241.826 kJ/mol (CODATA / NIST SRD 69, Chase 1998)
 * - Standard gas-phase reaction enthalpy at 298.15 K (1 bar, ideal gas):
 *     dH_rxn_298(g) = (-432.20) - (-200.94) - (-110.53) = -120.73 kJ/mol = -120,730 kJ/kmol CH3COOH
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NiraAceticEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ACETIC_CONSTANTS = Object.freeze({
    SPECIES: Object.freeze(['CH3OH', 'CO', 'CH3COOH', 'H2O']),
    // IUPAC / NIST SRD 69 molar masses (kg/kmol) from thermo/components.json
    MW: Object.freeze({
      CH3OH: 32.0419,
      CO: 28.0101,
      CH3COOH: 60.052,
      H2O: 18.0153
    }),
    // Stoichiometric coefficients nu_i for CH3OH + CO -> CH3COOH
    NU: Object.freeze({
      CH3OH: -1,
      CO: -1,
      CH3COOH: 1,
      H2O: 0
    }),
    // Elemental composition matrix (atoms per molecule)
    ATOMS: Object.freeze({
      CH3OH:   Object.freeze({ C: 1, H: 4, O: 1 }),
      CO:      Object.freeze({ C: 1, H: 0, O: 1 }),
      CH3COOH: Object.freeze({ C: 2, H: 4, O: 2 }),
      H2O:     Object.freeze({ C: 0, H: 2, O: 1 })
    }),
    // Standard gas-phase enthalpy of formation at 298.15 K (kJ/kmol) from thermo/components.json
    DHF_298_KJ_KMOL: Object.freeze({
      CH3OH: -200940,
      CO: -110530,
      CH3COOH: -432200,
      H2O: -241826
    }),
    // Derived standard gas-phase reaction enthalpy (kJ/kmol extent xi)
    DH_RXN_298_KJ_KMOL: -120730,
    SOURCE: 'NIST Chemistry WebBook SRD 69 (via thermo/components.json)'
  });

  const MODEL_META = Object.freeze({
    routeId: 'ac-m',
    modelTier: 'Stage 2B-3',
    modelLabel: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION',
    shortBadge: 'PRESCRIBED CONVERSION',
    kineticsModeled: false,
    vleModeled: false,
    honestyNote:
      'Prescribed limiting-reactant conversion on CH3OH + CO -> CH3COOH with gas-phase NIST SRD 69 standard reaction enthalpy (298.15 K). ' +
      'Catalyst kinetics (Rh/Ir Monsanto/Cativa), HI promoter chemistry, water-gas shift side reaction, liquid-phase dimerization, ' +
      'non-ideal acetic-acid/water VLE, and distillation column hydraulics are NOT modeled.'
  });

  function assertFiniteNonNeg(val, name) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
      throw new Error(`Invalid ${name}: expected finite number >= 0, got ${val}`);
    }
    return val;
  }

  function assertFraction(val, name) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) {
      throw new Error(`Invalid ${name}: expected finite fraction in [0, 1], got ${val}`);
    }
    return val;
  }

  function molarToMass(moles) {
    const mass = {};
    let total = 0;
    for (const sp of ACETIC_CONSTANTS.SPECIES) {
      const m = (moles[sp] || 0) * ACETIC_CONSTANTS.MW[sp];
      mass[sp] = m;
      total += m;
    }
    return { mass, totalKgH: total };
  }

  function elementalTotals(moles) {
    let C = 0, H = 0, O = 0;
    for (const sp of ACETIC_CONSTANTS.SPECIES) {
      const n = moles[sp] || 0;
      const a = ACETIC_CONSTANTS.ATOMS[sp];
      C += n * a.C;
      H += n * a.H;
      O += n * a.O;
    }
    return { C, H, O };
  }

  function addStreams(a, b) {
    const out = {};
    for (const sp of ACETIC_CONSTANTS.SPECIES) {
      out[sp] = (a[sp] || 0) + (b[sp] || 0);
    }
    return out;
  }

  function totalMoles(moles) {
    let s = 0;
    for (const sp of ACETIC_CONSTANTS.SPECIES) s += (moles[sp] || 0);
    return s;
  }

  function makeStreamRecord(id, from, to, service, moles, quality) {
    const { mass, totalKgH } = molarToMass(moles);
    const totalKmolH = totalMoles(moles);
    const moleFrac = {};
    for (const sp of ACETIC_CONSTANTS.SPECIES) {
      moleFrac[sp] = totalKmolH > 0 ? (moles[sp] || 0) / totalKmolH : 0;
    }
    return {
      id, from, to, service,
      moles: { ...moles },
      mass,
      moleFrac,
      totalKmolH,
      totalKgH,
      quality
    };
  }

  /**
   * Solve steady-state prescribed-conversion methanol carbonylation (ac-m route).
   *
   * @param {Object} input
   * @param {number} input.ch3ohKmolH - Fresh methanol feed (kmol/h, >= 0)
   * @param {number} input.coKmolH    - Fresh CO feed (kmol/h, >= 0)
   * @param {number} [input.h2oKmolH=0] - Optional inert water feed (kmol/h, >= 0)
   * @param {number} [input.conversion=0.95] - Prescribed limiting-reactant conversion in [0, 1]
   * @param {number} [input.flashAceticToLiquid=0.98] - Prescribed V-101 split of CH3COOH to liquid
   * @param {number} [input.flashMeohToLiquid=0.90]   - Prescribed V-101 split of unreacted CH3OH to liquid
   * @param {number} [input.flashCoToGas=0.99]        - Prescribed V-101 split of unreacted CO to offgas
   * @param {number} [input.lightEndsAceticRecovery=0.99] - Prescribed C-101 split of CH3COOH to bottoms
   * @param {number} [input.productPurityRecovery=0.995]  - Prescribed C-102 split of CH3COOH to product
   * @returns {Object} Full stream table, balances, enthalpy, and honesty metadata
   */
  function solveAceticCarbonylation(input = {}) {
    if (!input || typeof input !== 'object') {
      throw new Error('Input must be an object');
    }

    const ch3ohIn = assertFiniteNonNeg(input.ch3ohKmolH, 'ch3ohKmolH');
    const coIn = assertFiniteNonNeg(input.coKmolH, 'coKmolH');
    const h2oIn = assertFiniteNonNeg(input.h2oKmolH === undefined ? 0 : input.h2oKmolH, 'h2oKmolH');
    const conversion = assertFraction(input.conversion === undefined ? 0.95 : input.conversion, 'conversion');

    if (ch3ohIn + coIn + h2oIn <= 0) {
      throw new Error('Total feed flow must be > 0 kmol/h');
    }

    // Prescribed separator split fractions (NOT VLE predictions)
    const fAcLiq = assertFraction(input.flashAceticToLiquid === undefined ? 0.98 : input.flashAceticToLiquid, 'flashAceticToLiquid');
    const fMeohLiq = assertFraction(input.flashMeohToLiquid === undefined ? 0.90 : input.flashMeohToLiquid, 'flashMeohToLiquid');
    const fCoGas = assertFraction(input.flashCoToGas === undefined ? 0.99 : input.flashCoToGas, 'flashCoToGas');
    const fC101AcBot = assertFraction(input.lightEndsAceticRecovery === undefined ? 0.99 : input.lightEndsAceticRecovery, 'lightEndsAceticRecovery');
    const fC102AcProd = assertFraction(input.productPurityRecovery === undefined ? 0.995 : input.productPurityRecovery, 'productPurityRecovery');

    // Feed streams into R-101
    const feedMeoh = { CH3OH: ch3ohIn, CO: 0, CH3COOH: 0, H2O: h2oIn };
    const feedCo = { CH3OH: 0, CO: coIn, CH3COOH: 0, H2O: 0 };
    const reactorIn = addStreams(feedMeoh, feedCo);

    // Limiting reactant & reaction extent xi (kmol/h)
    let limitingReactant;
    let maxExtent;
    if (ch3ohIn < coIn) {
      limitingReactant = 'CH3OH';
      maxExtent = ch3ohIn;
    } else if (coIn < ch3ohIn) {
      limitingReactant = 'CO';
      maxExtent = coIn;
    } else {
      limitingReactant = 'stoichiometric';
      maxExtent = ch3ohIn;
    }
    const extentKmolH = maxExtent * conversion;

    // Reactor effluent: n_out = n_in + nu_i * xi
    const reactorOut = {};
    for (const sp of ACETIC_CONSTANTS.SPECIES) {
      reactorOut[sp] = reactorIn[sp] + ACETIC_CONSTANTS.NU[sp] * extentKmolH;
    }

    // Standard gas-phase reaction heat (kW = kJ/s = kJ/h / 3600)
    const dHRxnKjH = extentKmolH * ACETIC_CONSTANTS.DH_RXN_298_KJ_KMOL;
    const dHRxnKw = dHRxnKjH / 3600; // negative => exothermic heat release

    // V-101 Flash Separator (prescribed splits — NOT VLE)
    const v101Liq = {
      CH3OH: reactorOut.CH3OH * fMeohLiq,
      CO: reactorOut.CO * (1 - fCoGas),
      CH3COOH: reactorOut.CH3COOH * fAcLiq,
      H2O: reactorOut.H2O * 0.98
    };
    const v101Gas = {
      CH3OH: reactorOut.CH3OH - v101Liq.CH3OH,
      CO: reactorOut.CO - v101Liq.CO,
      CH3COOH: reactorOut.CH3COOH - v101Liq.CH3COOH,
      H2O: reactorOut.H2O - v101Liq.H2O
    };

    // C-101 Light Ends Column (prescribed splits — NOT VLE)
    const c101Bottoms = {
      CH3OH: v101Liq.CH3OH * 0.05,
      CO: 0,
      CH3COOH: v101Liq.CH3COOH * fC101AcBot,
      H2O: v101Liq.H2O * 0.95
    };
    const c101Overhead = {
      CH3OH: v101Liq.CH3OH - c101Bottoms.CH3OH,
      CO: v101Liq.CO - c101Bottoms.CO,
      CH3COOH: v101Liq.CH3COOH - c101Bottoms.CH3COOH,
      H2O: v101Liq.H2O - c101Bottoms.H2O
    };

    // C-102 Acid Purification Column (prescribed splits — NOT VLE)
    const product = {
      CH3OH: 0,
      CO: 0,
      CH3COOH: c101Bottoms.CH3COOH * fC102AcProd,
      H2O: c101Bottoms.H2O * 0.01
    };
    const aqueousWaste = {
      CH3OH: c101Bottoms.CH3OH - product.CH3OH,
      CO: c101Bottoms.CO - product.CO,
      CH3COOH: c101Bottoms.CH3COOH - product.CH3COOH,
      H2O: c101Bottoms.H2O - product.H2O
    };

    // Overall boundary balance: feed = product + offgas + lightEnds + aqueousWaste
    const feedMass = molarToMass(reactorIn).totalKgH;
    const outletMoles = addStreams(addStreams(product, v101Gas), addStreams(c101Overhead, aqueousWaste));
    const outletMass = molarToMass(outletMoles).totalKgH;
    const massClosureKgH = feedMass - outletMass;

    const elemIn = elementalTotals(reactorIn);
    const elemOut = elementalTotals(outletMoles);
    const elementalClosure = {
      C: elemIn.C - elemOut.C,
      H: elemIn.H - elemOut.H,
      O: elemIn.O - elemOut.O
    };

    const q = 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION';
    const streams = [
      makeStreamRecord('S-101', 'TK-101', 'R-101', 'Methanol liquid feed (+ optional H2O)', feedMeoh, q),
      makeStreamRecord('S-102', 'K-101', 'R-101', 'Compressed CO feed', feedCo, q),
      makeStreamRecord('S-103', 'R-101', 'V-101', 'Carbonylation reactor effluent', reactorOut, q),
      makeStreamRecord('S-104', 'V-101', 'VENT', 'Flash offgas (prescribed split)', v101Gas, q + ' (prescribed split)'),
      makeStreamRecord('S-105', 'V-101', 'C-101', 'Flash liquid to light ends column', v101Liq, q + ' (prescribed split)'),
      makeStreamRecord('S-106', 'C-101', 'VENT-LE', 'Light ends overhead (prescribed split)', c101Overhead, q + ' (prescribed split)'),
      makeStreamRecord('S-107', 'C-101', 'C-102', 'Crude acetic acid to purification', c101Bottoms, q + ' (prescribed split)'),
      makeStreamRecord('S-108', 'C-102', 'TK-201', 'Acetic acid product', product, q + ' (prescribed split)'),
      makeStreamRecord('S-109', 'C-102', 'W-AQ', 'Heavy/aqueous residue (prescribed split)', aqueousWaste, q + ' (prescribed split)')
    ];

    const prodTotals = molarToMass(product);
    const productPurityMol = totalMoles(product) > 0 ? product.CH3COOH / totalMoles(product) : 0;

    return {
      meta: MODEL_META,
      inputs: {
        ch3ohKmolH: ch3ohIn,
        coKmolH: coIn,
        h2oKmolH: h2oIn,
        conversion,
        splits: {
          flashAceticToLiquid: fAcLiq,
          flashMeohToLiquid: fMeohLiq,
          flashCoToGas: fCoGas,
          lightEndsAceticRecovery: fC101AcBot,
          productPurityRecovery: fC102AcProd
        }
      },
      reaction: {
        equation: 'CH3OH + CO -> CH3COOH',
        limitingReactant,
        maxExtentKmolH: maxExtent,
        extentKmolH,
        dHRxn298KjKmol: ACETIC_CONSTANTS.DH_RXN_298_KJ_KMOL,
        dHRxn298KjH: dHRxnKjH,
        dHRxn298Kw: dHRxnKw,
        enthalpyBasis: 'Standard gas-phase dHf_298 from NIST SRD 69 (liquid-phase heat of vaporization/mixing NOT modeled)'
      },
      summary: {
        feedMassKgH: feedMass,
        outletMassKgH: outletMass,
        productMassKgH: prodTotals.totalKgH,
        productAceticKmolH: product.CH3COOH,
        productPurityMolFrac: productPurityMol,
        offgasMassKgH: molarToMass(v101Gas).totalKgH,
        lightEndsMassKgH: molarToMass(c101Overhead).totalKgH,
        aqueousWasteMassKgH: molarToMass(aqueousWaste).totalKgH,
        massClosureKgH,
        elementalClosure
      },
      streams
    };
  }

  return {
    ACETIC_CONSTANTS,
    MODEL_META,
    solveAceticCarbonylation
  };
});
