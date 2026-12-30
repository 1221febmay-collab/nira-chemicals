/* NIRA Chemicals V10 — Micas Organics 3,3'-DCB Educational Engine (ONCB Hydrogenation)
 * Pure UMD/CommonJS + browser module (`NiraMicasEngine`) with zero global S dependencies.
 *
 * SCIENTIFIC SCOPE & HONESTY DISCLOSURE:
 * - Implements an EDUCATIONAL — PRESCRIBED CONVERSION stoichiometric material balance for the
 *   net catalytic hydrogenation of o-nitrochlorobenzene (ONCB) to 3,3'-dichlorobenzidine (3,3'-DCB):
 *     2 C6H4ClNO2 (ONCB) + 5 H2 -> C12H10Cl2N2 (3,3'-DCB) + 4 H2O
 * - The user supplies a prescribed conversion X of the limiting reactant (ONCB or H2). This is
 *   NOT a catalyst kinetics model and NOT an equilibrium model.
 * - NOT modeled: platinum/catalyst chemistry, nitroso / hydrazobenzene / azoxy intermediates,
 *   acid rearrangement, caustic/DBSA/dichlone additives, toluene distillation, filtration,
 *   drying, VLE, and plant operating data from the Micas report.
 * - Reaction enthalpy is NOT reported: the standard enthalpy of formation of 3,3'-DCB is not
 *   available in thermo/components.json (left null on purpose), so no heat of reaction is invented.
 *
 * MOLECULAR WEIGHTS (thermo/components.json):
 * - ONCB:     MW = 157.554 kg/kmol  (NIST SRD 69, CAS 88-73-3)
 * - H2:       MW = 2.01588 kg/kmol  (IUPAC / NIST SRD 69)
 * - H2O:      MW = 18.0153 kg/kmol  (CODATA / NIST SRD 69)
 * - Toluene:  MW = 92.1384 kg/kmol  (IUPAC / NIST SRD 69, inert solvent)
 * - 3,3'-DCB: components.json lists the PubChem value 253.13 kg/kmol (rounded to 2 decimals).
 *   For exact stoichiometric mass closure this engine uses MW = 253.1262 kg/kmol, which equals
 *   2*MW(ONCB) + 5*MW(H2) - 4*MW(H2O) and the IUPAC formula weight of C12H10Cl2N2
 *   (12*12.011 + 10*1.008 + 2*35.45 + 2*14.007 = 253.126). The difference from 253.13 is 0.0038 kg/kmol.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NiraMicasEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MICAS_CONSTANTS = Object.freeze({
    SPECIES: Object.freeze(['ONCB', 'H2', '3,3-DCB', 'H2O', 'C7H8']),
    // Molar masses (kg/kmol) from thermo/components.json; 3,3-DCB consistent with the reaction stoichiometry
    MW: Object.freeze({
      ONCB: 157.554,
      H2: 2.01588,
      '3,3-DCB': 253.1262,
      H2O: 18.0153,
      C7H8: 92.1384
    }),
    // Stoichiometric coefficients nu_i for 2 ONCB + 5 H2 -> 3,3-DCB + 4 H2O
    NU: Object.freeze({
      ONCB: -2,
      H2: -5,
      '3,3-DCB': 1,
      H2O: 4,
      C7H8: 0
    }),
    // Elemental composition matrix (atoms per molecule)
    ATOMS: Object.freeze({
      ONCB: Object.freeze({ C: 6, H: 4, Cl: 1, N: 1, O: 2 }),
      H2: Object.freeze({ C: 0, H: 2, Cl: 0, N: 0, O: 0 }),
      '3,3-DCB': Object.freeze({ C: 12, H: 10, Cl: 2, N: 2, O: 0 }),
      H2O: Object.freeze({ C: 0, H: 2, Cl: 0, N: 0, O: 1 }),
      C7H8: Object.freeze({ C: 7, H: 8, Cl: 0, N: 0, O: 0 })
    }),
    SOURCE: 'thermo/components.json (ONCB, H2, H2O, C7H8 from NIST SRD 69 / IUPAC; 3,3-DCB PubChem CID 7070)'
  });

  const MODEL_META = Object.freeze({
    routeId: 'micas-educational',
    modelTier: 'Educational',
    modelLabel: 'EDUCATIONAL — PRESCRIBED CONVERSION',
    shortBadge: 'EDUCATIONAL — PRESCRIBED CONVERSION',
    kineticsModeled: false,
    vleModeled: false,
    enthalpyModeled: false,
    honestyNote:
      'Educational prescribed-conversion balance for 2 ONCB + 5 H2 -> 3,3\'-DCB + 4 H2O with MW from thermo/components.json. ' +
      'Catalyst kinetics, Pt catalyst chemistry, nitroso/hydrazobenzene intermediates, acid rearrangement, ' +
      'VLE, filtration, drying, and plant operating data are NOT modeled. Reaction enthalpy is NOT reported ' +
      'because dHf,298 for 3,3\'-DCB is not available in thermo/components.json.'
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
    for (const sp of MICAS_CONSTANTS.SPECIES) {
      const m = (moles[sp] || 0) * MICAS_CONSTANTS.MW[sp];
      mass[sp] = m;
      total += m;
    }
    return { mass, totalKgH: total };
  }

  function elementalTotals(moles) {
    const el = { C: 0, H: 0, Cl: 0, N: 0, O: 0 };
    for (const sp of MICAS_CONSTANTS.SPECIES) {
      const n = moles[sp] || 0;
      const a = MICAS_CONSTANTS.ATOMS[sp];
      el.C += n * a.C;
      el.H += n * a.H;
      el.Cl += n * a.Cl;
      el.N += n * a.N;
      el.O += n * a.O;
    }
    return el;
  }

  function addStreams(a, b) {
    const out = {};
    for (const sp of MICAS_CONSTANTS.SPECIES) out[sp] = (a[sp] || 0) + (b[sp] || 0);
    return out;
  }

  function totalMoles(moles) {
    let s = 0;
    for (const sp of MICAS_CONSTANTS.SPECIES) s += (moles[sp] || 0);
    return s;
  }

  function makeStreamRecord(id, from, to, service, moles, quality) {
    const { mass, totalKgH } = molarToMass(moles);
    const totalKmolH = totalMoles(moles);
    const moleFrac = {};
    for (const sp of MICAS_CONSTANTS.SPECIES) {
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
   * Solve the educational steady-state ONCB hydrogenation balance (Micas 3,3-DCB).
   *
   * @param {Object} input
   * @param {number} input.oncbKmolH      - Fresh ONCB feed (kmol/h, >= 0)
   * @param {number} input.h2KmolH        - Fresh hydrogen feed (kmol/h, >= 0)
   * @param {number} [input.tolueneKmolH=0] - Optional toluene solvent feed (kmol/h, inert, >= 0)
   * @param {number} [input.conversion=0.95] - Prescribed limiting-reactant conversion in [0, 1]
   * @param {number} [input.h2ToOffgas=1.0]  - Prescribed V-101 split of unreacted H2 to offgas in [0, 1]
   * @returns {Object} Stream table, mass/elemental balances, and honesty metadata
   */
  function solveMicasHydrogenation(input = {}) {
    if (!input || typeof input !== 'object') {
      throw new Error('Input must be an object');
    }

    const oncbIn = assertFiniteNonNeg(input.oncbKmolH, 'oncbKmolH');
    const h2In = assertFiniteNonNeg(input.h2KmolH, 'h2KmolH');
    const tolueneIn = assertFiniteNonNeg(input.tolueneKmolH === undefined ? 0 : input.tolueneKmolH, 'tolueneKmolH');
    const conversion = assertFraction(input.conversion === undefined ? 0.95 : input.conversion, 'conversion');
    const h2ToOffgas = assertFraction(input.h2ToOffgas === undefined ? 1.0 : input.h2ToOffgas, 'h2ToOffgas');

    if (oncbIn + h2In + tolueneIn <= 0) {
      throw new Error('Total feed flow must be > 0 kmol/h');
    }

    // Feed streams into R-101
    const feedOncb = { ONCB: oncbIn, H2: 0, '3,3-DCB': 0, H2O: 0, C7H8: tolueneIn };
    const feedH2 = { ONCB: 0, H2: h2In, '3,3-DCB': 0, H2O: 0, C7H8: 0 };
    const reactorIn = addStreams(feedOncb, feedH2);

    // Limiting reactant and reaction extent xi (kmol/h). 2 ONCB per 1 extent, 5 H2 per 1 extent.
    let limitingReactant;
    let maxExtent;
    if (oncbIn / 2 < h2In / 5) {
      limitingReactant = 'ONCB';
      maxExtent = oncbIn / 2;
    } else if (h2In / 5 < oncbIn / 2) {
      limitingReactant = 'H2';
      maxExtent = h2In / 5;
    } else {
      limitingReactant = 'stoichiometric';
      maxExtent = oncbIn / 2;
    }
    if (oncbIn <= 0) {
      limitingReactant = 'ONCB';
      maxExtent = 0;
    } else if (h2In <= 0) {
      limitingReactant = 'H2';
      maxExtent = 0;
    }
    const extentKmolH = maxExtent * conversion;

    // Reactor effluent: n_out = n_in + nu_i * xi
    const reactorOut = {};
    for (const sp of MICAS_CONSTANTS.SPECIES) {
      reactorOut[sp] = reactorIn[sp] + MICAS_CONSTANTS.NU[sp] * extentKmolH;
    }

    // V-101 Holding Tank: prescribed split of unreacted H2 to offgas, everything else to crude liquid product
    const offgas = {
      ONCB: 0, H2: reactorOut.H2 * h2ToOffgas, '3,3-DCB': 0, H2O: 0, C7H8: 0
    };
    const crudeProduct = {};
    for (const sp of MICAS_CONSTANTS.SPECIES) {
      crudeProduct[sp] = reactorOut[sp] - offgas[sp];
    }

    // Boundary closure: feed = crude product + offgas
    const feedMass = molarToMass(reactorIn).totalKgH;
    const outlets = addStreams(crudeProduct, offgas);
    const outletMass = molarToMass(outlets).totalKgH;
    const massClosureKgH = feedMass - outletMass;

    const elemIn = elementalTotals(reactorIn);
    const elemOut = elementalTotals(outlets);
    const elementalClosure = {
      C: elemIn.C - elemOut.C,
      H: elemIn.H - elemOut.H,
      Cl: elemIn.Cl - elemOut.Cl,
      N: elemIn.N - elemOut.N,
      O: elemIn.O - elemOut.O
    };

    const q = 'EDUCATIONAL — PRESCRIBED CONVERSION';
    const streams = [
      makeStreamRecord('S-101', 'RM-B', 'R-101', 'ONCB + toluene feed', feedOncb, q),
      makeStreamRecord('S-102', 'H2', 'R-101', 'Hydrogen feed', feedH2, q),
      makeStreamRecord('S-103', 'R-101', 'V-101', 'Hydrogenation reactor effluent', reactorOut, q),
      makeStreamRecord('S-104', 'V-101', 'F-101', 'Crude 3,3\'-DCB product to filtration / isolation (prescribed split)', crudeProduct, q + ' (prescribed split)'),
      makeStreamRecord('S-105', 'V-101', 'VENT', 'Unreacted hydrogen offgas (prescribed split)', offgas, q + ' (prescribed split)')
    ];

    const crudeMass = molarToMass(crudeProduct);
    const dcbMass = molarToMass({ ONCB: 0, H2: 0, '3,3-DCB': crudeProduct['3,3-DCB'], H2O: 0, C7H8: 0 });
    const waterMass = molarToMass({ ONCB: 0, H2: 0, '3,3-DCB': 0, H2O: crudeProduct.H2O, C7H8: 0 });

    return {
      meta: MODEL_META,
      inputs: {
        oncbKmolH: oncbIn,
        h2KmolH: h2In,
        tolueneKmolH: tolueneIn,
        conversion,
        splits: { h2ToOffgas }
      },
      reaction: {
        equation: '2 ONCB + 5 H2 -> 3,3\'-DCB + 4 H2O',
        limitingReactant,
        maxExtentKmolH: maxExtent,
        extentKmolH,
        oncbConsumedKmolH: 2 * extentKmolH,
        h2ConsumedKmolH: 5 * extentKmolH,
        dcbFormedKmolH: extentKmolH,
        waterFormedKmolH: 4 * extentKmolH,
        oncbConversion: oncbIn > 0 ? (2 * extentKmolH) / oncbIn : 0,
        dHRxn298KjKmol: null,
        dHRxn298Kw: null,
        enthalpyModeled: false,
        enthalpyNote: 'NOT reported: dHf,298 for 3,3\'-DCB is not available in thermo/components.json.'
      },
      summary: {
        feedMassKgH: feedMass,
        outletMassKgH: outletMass,
        productMassKgH: dcbMass.totalKgH,
        productDcbKmolH: crudeProduct['3,3-DCB'],
        productDcbPurityMassFrac: crudeMass.totalKgH > 0 ? dcbMass.totalKgH / crudeMass.totalKgH : 0,
        unreactedOncbKmolH: crudeProduct.ONCB,
        unreactedH2KmolH: offgas.H2,
        tolueneMassKgH: molarToMass({ ONCB: 0, H2: 0, '3,3-DCB': 0, H2O: 0, C7H8: crudeProduct.C7H8 }).totalKgH,
        waterByproductKgH: waterMass.totalKgH,
        crudeProductMassKgH: crudeMass.totalKgH,
        offgasMassKgH: molarToMass(offgas).totalKgH,
        massClosureKgH,
        elementalClosure
      },
      streams
    };
  }

  return {
    MICAS_CONSTANTS,
    MODEL_META,
    solveMicasHydrogenation
  };
});
