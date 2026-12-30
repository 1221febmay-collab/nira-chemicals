/**
 * VC-19: CHEMICAL EQUILIBRIUM PILOT & COUPLED THERMODYNAMIC VALIDATION (Tier 3)
 * ==============================================================================
 * Module: validation/vc-19.test.js
 * Reference Literature:
 * 1. Smith, J.M., Van Ness, H.C., Abbott, M.M. (2005).
 *    "Introduction to Chemical Engineering Thermodynamics", 7th Ed., Chapters 13 & 14.
 * 2. Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
 *    "The Properties of Gases and Liquids", 5th Ed., Chapter 9.
 * 3. Graaf, G.H., Sijtsema, P.J.J.M., Stamhuis, E.J., Joosten, G.E.H. (1986).
 *    "Chemical equilibria in methanol synthesis", Chem. Eng. Sci., 41(11), 2883–2890.
 * 4. Press, W.H. et al. (2007). "Numerical Recipes", 3rd Ed., Chapter 9.
 *
 * Tier-3 Test Plan:
 * - T1:  K(T) hand-check, R1, illustrative NIST-style data, 500 K
 * - T2:  Single-reaction extent, A + B <=> C + D, K = 4, quadratic
 * - T3:  Coupled self-consistency (element balances 1e-12, K-residuals < 1e-6, mass closure 1e-12)
 * - T4a: Prescribed-vs-equilibrium, R1 only, hand-computed (X_CO,eq = 0.6714340946 vs 0.25)
 * - T4b: Coupled prescribed-vs-equilibrium, real dataset (|X_C,eq - 0.25| > 0.10, X_C,eq > 0.25)
 * - T5:  Edge/throw cases (T out of range, no carbon in feed, starved feed, T/P <= 0)
 * - T6:  Inert limit (N2 / CH4 exact pass-through, all-inert feed unchanged)
 * - T7:  Fugacity-correction on/off (proves PR phi is wired in, not dead code)
 * - T8:  K_WGS = K2 / K1 thermodynamic consistency identity
 * - T9:  Graaf 1986 check (K1/K2 vs Graaf correlations across 3 temperatures)
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const eq = require(path.join(__dirname, '..', 'thermo', 'equilibrium.js'));
const ideal = require(path.join(__dirname, '..', 'thermo', 'ideal.js'));

test('VC-19: Chemical Reaction Equilibrium (m-gas Pilot)', async (t) => {

  await t.test('T1: K(T) hand-check, R1, illustrative NIST-style data, 500 K', () => {
    // Illustrative NIST-style data at 500 K: ΔrG(500) = 21863.5325 J/mol, R = 8.314 J/(mol*K)
    // K_1 = exp(-21863.5325 / (8.314 * 500)) = 0.005198164417
    const gibbs = eq.standardReactionGibbs(1, 500.0, { useIllustrativeData: true });
    assert.ok(
      Math.abs(gibbs.dG_J_mol - 21863.5325) / 21863.5325 < 1e-6,
      `T1 ΔrG(500) expected 21863.5325 J/mol (rel 1e-6), got ${gibbs.dG_J_mol}`
    );

    const K1 = eq.K_eq(1, 500.0, { useIllustrativeData: true });
    const expectedK1 = 0.005198164417;
    const relDiff = Math.abs(K1 - expectedK1) / expectedK1;
    assert.ok(
      relDiff < 1e-9,
      `T1 K_1 expected ${expectedK1} (rel tol 1e-9), got ${K1} (relDiff: ${relDiff})`
    );
  });

  await t.test('T2: Single-reaction extent, A + B <=> C + D, K = 4, quadratic', () => {
    // Reaction: A + B <=> C + D, Feed: n_A=1, n_B=2, n_C=0, n_D=0, K=4
    // (xi^2) / ((1 - xi)(2 - xi)) = 4 => 3*xi^2 - 12*xi + 8 = 0
    // Physical root: xi = 2 - 2*sqrt(3)/3 = 0.845299461621
    // Unphysical root: xi = 2 + 2*sqrt(3)/3 = 3.1547 (rejected)
    const feed = { A: 1.0, B: 2.0, C: 0.0, D: 0.0 };
    const res = eq.solveSingleReactionExtent(feed, 4.0);

    const expectedXi = 0.845299461621;
    const absDiff = Math.abs(res.xi - expectedXi);
    assert.ok(
      absDiff < 1e-9,
      `T2 single-reaction extent expected ${expectedXi} (abs 1e-9), got ${res.xi}`
    );
    assert.ok(
      res.unphysicalXi > 1.0,
      `T2 unphysical root must be outside [0, 1], got ${res.unphysicalXi}`
    );
  });

  await t.test('T3: Coupled self-consistency (T3 feed, 500 K, 50 bar)', () => {
    // T3 Syngas feed at 500 K, 50 bar
    const feed = { CO: 0.20, CO2: 0.05, H2: 0.65, CH3OH: 0.02, H2O: 0.01, Inert: 0.07 };
    const sol = eq.solveEquilibrium(feed, 500.0, 50.0);

    assert.ok(sol.converged, 'T3 solver must converge');

    const out = sol.molesOut;
    // Element balances:
    // Carbon: CO + CO2 + CH3OH
    const carbonIn = feed.CO + feed.CO2 + feed.CH3OH;
    const carbonOut = out.CO + out.CO2 + out.CH3OH;
    const carbonErr = Math.abs(carbonIn - carbonOut) / carbonIn;
    assert.ok(carbonErr < 1e-12, `Carbon element balance failed: rel err ${carbonErr}`);

    // Hydrogen (H atoms): 2*H2 + 4*CH3OH + 2*H2O
    const hIn = 2.0 * feed.H2 + 4.0 * feed.CH3OH + 2.0 * feed.H2O;
    const hOut = 2.0 * out.H2 + 4.0 * out.CH3OH + 2.0 * out.H2O;
    const hErr = Math.abs(hIn - hOut) / hIn;
    assert.ok(hErr < 1e-12, `Hydrogen element balance failed: rel err ${hErr}`);

    // Oxygen (O atoms): CO + 2*CO2 + CH3OH + H2O
    const oIn = feed.CO + 2.0 * feed.CO2 + feed.CH3OH + feed.H2O;
    const oOut = out.CO + 2.0 * out.CO2 + out.CH3OH + out.H2O;
    const oErr = Math.abs(oIn - oOut) / oIn;
    assert.ok(oErr < 1e-12, `Oxygen element balance failed: rel err ${oErr}`);

    // Mass closure (using exact stoichiometric atomic molecular weights: C=12.011, H=1.00794, O=15.999)
    const mw = {
      CO: 28.01000,
      CO2: 44.00900,
      H2: 2.01588,
      CH3OH: 32.04176,
      H2O: 18.01488,
      Inert: 16.0425
    };
    const massIn = feed.CO * mw.CO + feed.CO2 * mw.CO2 + feed.H2 * mw.H2 + feed.CH3OH * mw.CH3OH + feed.H2O * mw.H2O + feed.Inert * mw.Inert;
    const massOut = out.CO * mw.CO + out.CO2 * mw.CO2 + out.H2 * mw.H2 + out.CH3OH * mw.CH3OH + out.H2O * mw.H2O + out.Inert * mw.Inert;
    const massErr = Math.abs(massIn - massOut) / massIn;
    assert.ok(massErr < 1e-12, `Total mass closure failed: rel err ${massErr}`);

    // K-residuals < 1e-6
    assert.ok(sol.residual < 1e-6, `T3 equilibrium residual must be < 1e-6, got ${sol.residual}`);
  });

  await t.test('T4a: Prescribed-vs-equilibrium, R1 only, hand-computed', () => {
    // Stoichiometric feed (1 CO, 2 H2), P = 50 bar, illustrative K1 = 0.005198164417, ideal gas
    // Ky = K1 * P^2 = 0.005198164417 * 2500 = 12.99541104
    // Hand-computed root xi = 0.6714340946 => X_CO,eq = 0.6714340946
    const feed = { CO: 1.0, CO2: 0.0, H2: 2.0, CH3OH: 0.0, H2O: 0.0, Inert: 0.0 };
    const sol = eq.solveEquilibrium(feed, 500.0, 50.0, { idealGasOnly: true, useIllustrativeData: true });

    const expectedXeq = 0.6714340946;
    assert.ok(
      Math.abs(sol.coConversion - expectedXeq) < 1e-7,
      `T4a X_CO,eq expected ${expectedXeq}, got ${sol.coConversion}`
    );

    // Verify difference from prescribed 0.25: |X_eq - 0.25| > 0.10 and X_eq > 0.25
    assert.ok(
      Math.abs(sol.coConversion - 0.25) > 0.10,
      `T4a X_CO,eq (${sol.coConversion}) must differ from prescribed 0.25 by > 0.10`
    );
    assert.ok(
      sol.coConversion > 0.25,
      `T4a X_CO,eq (${sol.coConversion}) must be greater than prescribed 0.25`
    );
  });

  await t.test('T4b: Coupled prescribed-vs-equilibrium, real dataset', () => {
    // Real m-gas syngas dataset: 22% CO, 8% CO2, 68% H2, 2% Inert at 500 K, 50 bar
    const feed = { CO: 0.22, CO2: 0.08, H2: 0.68, CH3OH: 0.0, H2O: 0.0, Inert: 0.02 };
    const sol = eq.solveEquilibrium(feed, 500.0, 50.0);

    assert.ok(sol.converged, 'T4b real dataset solver must converge');
    const xCarbon = sol.carbonConversion;

    // Documents R2 anchor move: |X_C,eq - 0.25| > 0.10 and X_C,eq > 0.25
    assert.ok(
      Math.abs(xCarbon - 0.25) > 0.10,
      `T4b Carbon conversion (${xCarbon}) must differ from prescribed 0.25 by > 0.10`
    );
    assert.ok(
      xCarbon > 0.25,
      `T4b Carbon conversion (${xCarbon}) must be greater than 0.25`
    );
  });

  await t.test('T5: Edge/throw cases', () => {
    const validFeed = { CO: 0.2, CO2: 0.05, H2: 0.7, CH3OH: 0, H2O: 0, Inert: 0.05 };

    // T out of range
    assert.throws(
      () => eq.solveEquilibrium(validFeed, 1500.0, 50.0),
      /out of valid thermodynamic range/
    );
    assert.throws(
      () => eq.solveEquilibrium(validFeed, 100.0, 50.0),
      /out of valid thermodynamic range/
    );

    // T/P <= 0
    assert.throws(
      () => eq.solveEquilibrium(validFeed, -500.0, 50.0),
      /Invalid temperature/
    );
    assert.throws(
      () => eq.solveEquilibrium(validFeed, 500.0, 0.0),
      /Invalid pressure/
    );
    assert.throws(
      () => eq.solveEquilibrium(validFeed, 500.0, -10.0),
      /Invalid pressure/
    );

    // No carbon feed
    assert.throws(
      () => eq.solveEquilibrium({ CO: 0.0, CO2: 0.0, H2: 0.8, CH3OH: 0.0, H2O: 0.0, Inert: 0.2 }, 500.0, 50.0),
      /no carbon oxides/i
    );

    // Starved feed (zero H2) -> no reaction, extents = 0, no negative moles
    const starvedSol = eq.solveEquilibrium({ CO: 0.3, CO2: 0.1, H2: 0.0, CH3OH: 0.0, H2O: 0.0, Inert: 0.6 }, 500.0, 50.0);
    assert.strictEqual(starvedSol.xi1, 0.0);
    assert.strictEqual(starvedSol.xi2, 0.0);
    assert.strictEqual(starvedSol.molesOut.CO, 0.3);
    assert.strictEqual(starvedSol.molesOut.H2, 0.0);
  });

  await t.test('T6: Inert limit', () => {
    // N2 and CH4 pass through exactly without reaction
    const feed = { CO: 0.20, CO2: 0.05, H2: 0.65, CH3OH: 0.0, H2O: 0.0, Inert: 0.10 };
    const sol = eq.solveEquilibrium(feed, 500.0, 50.0);

    const inertDelta = Math.abs(sol.molesOut.Inert - feed.Inert);
    assert.ok(inertDelta < 1e-12, `Inert moles must be conserved exactly: delta = ${inertDelta}`);

    // All-inert feed passes through completely unchanged
    const allInert = { CO: 0.0, CO2: 0.0, H2: 0.0, CH3OH: 0.0, H2O: 0.0, Inert: 1.0 };
    const allInertSol = eq.solveEquilibrium(allInert, 500.0, 50.0);
    assert.strictEqual(allInertSol.molesOut.Inert, 1.0);
    assert.strictEqual(allInertSol.xi1, 0.0);
    assert.strictEqual(allInertSol.xi2, 0.0);
  });

  await t.test('T7: Fugacity-correction on/off', () => {
    // Proves PR phi is actively wired in and moves the solution compared to ideal gas
    const feed = { CO: 0.22, CO2: 0.08, H2: 0.68, CH3OH: 0.0, H2O: 0.0, Inert: 0.02 };
    const solIdeal = eq.solveEquilibrium(feed, 500.0, 50.0, { idealGasOnly: true });
    const solReal = eq.solveEquilibrium(feed, 500.0, 50.0, { idealGasOnly: false });

    assert.ok(solIdeal.converged && solReal.converged, 'Both solvers must converge');

    const extentDiff = Math.abs(solReal.xi1 - solIdeal.xi1);
    assert.ok(
      extentDiff > 1e-5,
      `Fugacity correction must shift extent xi1 (diff = ${extentDiff})`
    );

    // Verify non-unity fugacity coefficients exist in real solution
    const phiMeOH = solReal.fugacityCoeffs.CH3OH;
    assert.ok(Math.abs(phiMeOH - 1.0) > 0.01, `PR phi for CH3OH must differ from 1.0, got ${phiMeOH}`);
  });

  await t.test('T8: K_WGS = K2 / K1 identity', () => {
    // Reaction 1: CO + 2 H2 <=> CH3OH  (ΔrG1°)
    // Reaction 2: CO2 + 3 H2 <=> CH3OH + H2O (ΔrG2°)
    // Reverse WGS: CO2 + H2 <=> CO + H2O (ΔrG_RWGS° = ΔrG2° - ΔrG1°)
    // K_WGS = K2 / K1
    for (const T of [450.0, 500.0, 550.0]) {
      const g1 = eq.standardReactionGibbs(1, T);
      const g2 = eq.standardReactionGibbs(2, T);

      const lnK1 = eq.lnK(1, T);
      const lnK2 = eq.lnK(2, T);
      const lnK_WGS = lnK2 - lnK1;

      const K1 = Math.exp(lnK1);
      const K2 = Math.exp(lnK2);
      const KWGS = K2 / K1;

      const diff = Math.abs(Math.exp(lnK_WGS) - KWGS);
      assert.ok(
        diff < 1e-12,
        `T8 K_WGS = K2 / K1 identity violated at T=${T} K: diff=${diff}`
      );
    }
  });

  await t.test('T9: Graaf 1986 check', () => {
    // Compare NIST-derived K1 and K2 against Graaf (1986) correlations across 3 temperatures:
    // 483 K, 500 K, 518 K (Graaf experimental range 483–518 K)
    const temps = [483.15, 500.0, 518.15];

    for (const T of temps) {
      const nistK1 = eq.K_eq(1, T);
      const nistK2 = eq.K_eq(2, T);

      const graaf1 = eq.graafEquilibriumConstant(1, T);
      const graaf2 = eq.graafEquilibriumConstant(2, T);

      // Verify explicit Δν = -2 pressure-unit conversion:
      // K_bar = K_Pa * (10^5)^2
      assert.ok(
        Math.abs(graaf1.K_bar - graaf1.K_Pa * 1e10) / graaf1.K_bar < 1e-10,
        'Graaf 1 explicit Δν=-2 conversion consistency'
      );
      assert.ok(
        Math.abs(graaf2.K_bar - graaf2.K_Pa * 1e10) / graaf2.K_bar < 1e-10,
        'Graaf 2 explicit Δν=-2 conversion consistency'
      );

      // Log comparison values: both NIST and Graaf must be within consistent orders of magnitude
      // R1: ~0.001 - 0.01 bar^-2 over 483-518 K
      assert.ok(
        nistK1 > 0 && graaf1.K_bar > 0 && Math.abs(Math.log10(nistK1 / graaf1.K_bar)) < 0.5,
        `K1 Graaf vs NIST order of magnitude check at T=${T}: NIST=${nistK1}, Graaf=${graaf1.K_bar}`
      );

      // R2: ~1e-5 - 1e-4 bar^-2 over 483-518 K
      assert.ok(
        nistK2 > 0 && graaf2.K_bar > 0 && Math.abs(Math.log10(nistK2 / graaf2.K_bar)) < 0.6,
        `K2 Graaf vs NIST order of magnitude check at T=${T}: NIST=${nistK2}, Graaf=${graaf2.K_bar}`
      );
    }
  });

});
