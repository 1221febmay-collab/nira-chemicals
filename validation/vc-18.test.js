const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const act = require(path.join(__dirname, '..', 'thermo', 'activity.js'));

/**
 * VC-18: LIQUID-PHASE ACTIVITY COEFFICIENT MODELS (NRTL & WILSON) (Tier 3)
 * =========================================================================
 * Reference Literature:
 * 1. Renon, H.; Prausnitz, J.M. (1968). "Local Compositions in Thermodynamic Excess
 *    Functions for Liquid Mixtures", AIChE Journal, 14(1), 135–144.
 * 2. Wilson, G.M. (1964). "Vapor-Liquid Equilibrium. XI. A New Expression for the Excess
 *    Free Energy of Mixing", Journal of the American Chemical Society, 86(2), 127–130.
 * 3. Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
 *    "The Properties of Gases and Liquids", 5th Edition, McGraw-Hill, Chapter 8:
 *    - Wilson equation: Eq. (8-10.1) & (8-10.2), p. 8.24–8.25.
 *    - NRTL equation: Eq. (8-10.15) & (8-10.16), p. 8.27–8.28.
 *
 * Test Plan & Expected Values Provenance:
 * - Every expected value is derived independently from the cited governing equations.
 * - Test cases T1 through T12 systematically cover:
 *   * T1: Wilson hand-check (exact analytical evaluation)
 *   * T2: NRTL hand-check (exact analytical evaluation)
 *   * T3/T4: Numerical Gibbs–Duhem thermodynamic consistency (sum x_i * d(ln gamma_i)/dx_1 = 0)
 *   * T5: Pure-component limit (gamma_i -> 1.0, ln gamma_i -> 0 as x_i -> 1.0)
 *   * T6: Wilson infinite dilution analytical closed-form limits
 *   * T7: NRTL infinite dilution analytical closed-form limits
 *   * T8: NRTL alpha -> 0 reduction to two-suffix Margules equation
 *   * T9: Component index swap symmetry
 *   * T10: Strict parameter plumbing & honesty assertions (missing/invalid params throw)
 *   * T11: Thermodynamic excess Gibbs energy consistency (G^E / RT = sum x_i * ln gamma_i)
 *   * T12: Temperature-dependence helpers and extrapolation safeguards
 */

test('VC-18: Liquid-Phase Non-Ideality (NRTL & Wilson Activity Coefficient Models)', async (t) => {

  await t.test('T1. Wilson Hand-Check Case: Lambda_12=0.4, Lambda_21=0.7, x_1=0.3', () => {
    // Binary Wilson equation with Lambda_12 = 0.4, Lambda_21 = 0.7, x = [0.3, 0.7]
    // Expected analytical values:
    // ln gamma_1 = 0.489024257670
    // ln gamma_2 = 0.118183358516
    const res = act.activityWilson([0.3, 0.7], { Lambda12: 0.4, Lambda21: 0.7 });

    assert.ok(Math.abs(res.lnGamma[0] - 0.489024257670) < 1e-9,
      `Expected ln gamma_1 ~ 0.489024257670, got ${res.lnGamma[0]}`);
    assert.ok(Math.abs(res.lnGamma[1] - 0.118183358516) < 1e-9,
      `Expected ln gamma_2 ~ 0.118183358516, got ${res.lnGamma[1]}`);
    assert.ok(Math.abs(res.gamma[0] - Math.exp(0.489024257670)) < 1e-9);
    assert.ok(Math.abs(res.gamma[1] - Math.exp(0.118183358516)) < 1e-9);
  });

  await t.test('T2. NRTL Hand-Check Case: tau_12=1.5, tau_21=-0.5, alpha=0.3, x_1=0.4', () => {
    // Binary NRTL equation with tau_12 = 1.5, tau_21 = -0.5, alpha_12 = 0.3, x = [0.4, 0.6]
    // Expected analytical values:
    // ln gamma_1 = 0.269084083180
    // ln gamma_2 = 0.056241269295
    const res = act.activityNRTL([0.4, 0.6], { tau12: 1.5, tau21: -0.5, alpha12: 0.3 });

    assert.ok(Math.abs(res.lnGamma[0] - 0.269084083180) < 1e-9,
      `Expected ln gamma_1 ~ 0.269084083180, got ${res.lnGamma[0]}`);
    assert.ok(Math.abs(res.lnGamma[1] - 0.056241269295) < 1e-9,
      `Expected ln gamma_2 ~ 0.056241269295, got ${res.lnGamma[1]}`);
    assert.ok(Math.abs(res.gamma[0] - Math.exp(0.269084083180)) < 1e-9);
    assert.ok(Math.abs(res.gamma[1] - Math.exp(0.056241269295)) < 1e-9);
  });

  await t.test('T3. Numerical Gibbs–Duhem Consistency: Wilson Model', () => {
    // Gibbs–Duhem at constant T, P: x_1 * d(ln gamma_1)/dx_1 + x_2 * d(ln gamma_2)/dx_1 = 0
    const params = { Lambda12: 0.4, Lambda21: 0.7 };
    const compositions = [0.2, 0.4, 0.6, 0.8];
    const h = 1e-6;

    for (const x1 of compositions) {
      const x2 = 1.0 - x1;
      const resP = act.activityWilson([x1 + h, x2 - h], params);
      const resM = act.activityWilson([x1 - h, x2 + h], params);

      const dlnG1 = (resP.lnGamma[0] - resM.lnGamma[0]) / (2 * h);
      const dlnG2 = (resP.lnGamma[1] - resM.lnGamma[1]) / (2 * h);
      const gdResidual = x1 * dlnG1 + x2 * dlnG2;

      assert.ok(Math.abs(gdResidual) < 1e-6,
        `Wilson Gibbs–Duhem residual violated at x1=${x1}: residual=${gdResidual}`);
    }
  });

  await t.test('T4. Numerical Gibbs–Duhem Consistency: NRTL Model', () => {
    // Gibbs–Duhem at constant T, P: x_1 * d(ln gamma_1)/dx_1 + x_2 * d(ln gamma_2)/dx_1 = 0
    const params = { tau12: 1.5, tau21: -0.5, alpha12: 0.3 };
    const compositions = [0.15, 0.35, 0.55, 0.75];
    const h = 1e-6;

    for (const x1 of compositions) {
      const x2 = 1.0 - x1;
      const resP = act.activityNRTL([x1 + h, x2 - h], params);
      const resM = act.activityNRTL([x1 - h, x2 + h], params);

      const dlnG1 = (resP.lnGamma[0] - resM.lnGamma[0]) / (2 * h);
      const dlnG2 = (resP.lnGamma[1] - resM.lnGamma[1]) / (2 * h);
      const gdResidual = x1 * dlnG1 + x2 * dlnG2;

      assert.ok(Math.abs(gdResidual) < 1e-6,
        `NRTL Gibbs–Duhem residual violated at x1=${x1}: residual=${gdResidual}`);
    }
  });

  await t.test('T5. Pure-Component Limiting Behavior (x_i -> 1.0)', () => {
    // Pure liquid limit: when x_i = 1.0, gamma_i = 1.0 and ln gamma_i = 0.0
    // Near-pure limit: when x_i = 1 - 1e-9, |ln gamma_i| < 1e-6
    const wParams = { Lambda12: 0.4, Lambda21: 0.7 };
    const nParams = { tau12: 1.5, tau21: -0.5, alpha12: 0.3 };

    // Exact x1 = 1.0
    const wPure = act.activityWilson([1.0, 0.0], wParams);
    const nPure = act.activityNRTL([1.0, 0.0], nParams);
    assert.equal(wPure.lnGamma[0], 0.0);
    assert.equal(wPure.gamma[0], 1.0);
    assert.equal(nPure.lnGamma[0], 0.0);
    assert.equal(nPure.gamma[0], 1.0);

    // Near-pure x1 = 1.0 - 1e-9
    const wNear = act.activityWilson([1.0 - 1e-9, 1e-9], wParams);
    const nNear = act.activityNRTL([1.0 - 1e-9, 1e-9], nParams);
    assert.ok(Math.abs(wNear.lnGamma[0]) < 1e-6, `Wilson near-pure ln gamma_1 must be < 1e-6, got ${wNear.lnGamma[0]}`);
    assert.ok(Math.abs(nNear.lnGamma[0]) < 1e-6, `NRTL near-pure ln gamma_1 must be < 1e-6, got ${nNear.lnGamma[0]}`);
  });

  await t.test('T6. Wilson Infinite Dilution Analytical Limits (Closed Form)', () => {
    // In binary Wilson model:
    // ln gamma_1^inf = 1 - ln(Lambda_12) - Lambda_21
    // ln gamma_2^inf = 1 - ln(Lambda_21) - Lambda_12
    const L12 = 0.4, L21 = 0.7;
    const expInf1 = 1.0 - Math.log(L12) - L21; // 1.216290731874
    const expInf2 = 1.0 - Math.log(L21) - L12; // 0.956674943939

    assert.ok(Math.abs(expInf1 - 1.216290731874) < 1e-9);
    assert.ok(Math.abs(expInf2 - 0.956674943939) < 1e-9);

    // Numerically evaluate at x1 = 1e-9 (infinite dilution of component 1)
    const res1 = act.activityWilson([1e-9, 1.0 - 1e-9], { Lambda12: L12, Lambda21: L21 });
    assert.ok(Math.abs(res1.lnGamma[0] - expInf1) < 1e-6,
      `Wilson numerical infinite dilution ln gamma_1 mismatch: got ${res1.lnGamma[0]}, expected ${expInf1}`);

    // Numerically evaluate at x2 = 1e-9 (infinite dilution of component 2)
    const res2 = act.activityWilson([1.0 - 1e-9, 1e-9], { Lambda12: L12, Lambda21: L21 });
    assert.ok(Math.abs(res2.lnGamma[1] - expInf2) < 1e-6,
      `Wilson numerical infinite dilution ln gamma_2 mismatch: got ${res2.lnGamma[1]}, expected ${expInf2}`);
  });

  await t.test('T7. NRTL Infinite Dilution Analytical Limits (Closed Form)', () => {
    // In binary NRTL model:
    // ln gamma_1^inf = tau_21 + tau_12 * exp(-alpha * tau_12)
    // ln gamma_2^inf = tau_12 + tau_21 * exp(-alpha * tau_21)
    const t12 = 1.5, t21 = -0.5, a = 0.3;
    const expInf1 = t21 + t12 * Math.exp(-a * t12); // 0.456442227433
    const expInf2 = t12 + t21 * Math.exp(-a * t21); // 0.919082878636

    assert.ok(Math.abs(expInf1 - 0.456442227433) < 1e-9);
    assert.ok(Math.abs(expInf2 - 0.919082878636) < 1e-9);

    // Numerically evaluate at x1 = 1e-9
    const res1 = act.activityNRTL([1e-9, 1.0 - 1e-9], { tau12: t12, tau21: t21, alpha12: a });
    assert.ok(Math.abs(res1.lnGamma[0] - expInf1) < 1e-6,
      `NRTL numerical infinite dilution ln gamma_1 mismatch: got ${res1.lnGamma[0]}, expected ${expInf1}`);

    // Numerically evaluate at x2 = 1e-9
    const res2 = act.activityNRTL([1.0 - 1e-9, 1e-9], { tau12: t12, tau21: t21, alpha12: a });
    assert.ok(Math.abs(res2.lnGamma[1] - expInf2) < 1e-6,
      `NRTL numerical infinite dilution ln gamma_2 mismatch: got ${res2.lnGamma[1]}, expected ${expInf2}`);
  });

  await t.test('T8. NRTL Reduction to Two-Suffix Margules as alpha -> 0', () => {
    // When alpha -> 0, G_12 -> 1 and G_21 -> 1.
    // NRTL simplifies to two-suffix Margules: ln gamma_1 = A * x_2^2, ln gamma_2 = A * x_1^2
    // For A = 1.20 (tau12 = 1.0, tau21 = 0.2), x1 = 0.35, x2 = 0.65:
    // ln gamma_1 = 1.20 * 0.65^2 = 0.507
    // ln gamma_2 = 1.20 * 0.35^2 = 0.147
    const res = act.activityNRTL([0.35, 0.65], { tau12: 1.0, tau21: 0.2, alpha12: 0.0 });

    assert.ok(Math.abs(res.lnGamma[0] - 0.507) < 1e-12,
      `Expected ln gamma_1 = 0.507, got ${res.lnGamma[0]}`);
    assert.ok(Math.abs(res.lnGamma[1] - 0.147) < 1e-12,
      `Expected ln gamma_2 = 0.147, got ${res.lnGamma[1]}`);
  });

  await t.test('T9. Component Index Swap Symmetry (Both Models)', () => {
    // Permuting the order of components must permute the resulting activity coefficients identically.
    // NRTL reference state: x = [0.3, 0.7], tau12 = 1.5, tau21 = -0.5, alpha = 0.3
    // ln gamma_1 = 0.323119332044
    const nOrig = act.activityNRTL([0.3, 0.7], { tau12: 1.5, tau21: -0.5, alpha12: 0.3 });
    const nSwap = act.activityNRTL([0.7, 0.3], { tau12: -0.5, tau21: 1.5, alpha12: 0.3 });

    assert.ok(Math.abs(nOrig.lnGamma[0] - 0.323119332044) < 1e-9);
    assert.ok(Math.abs(nOrig.lnGamma[0] - nSwap.lnGamma[1]) < 1e-12, 'NRTL swap symmetry violated');
    assert.ok(Math.abs(nOrig.lnGamma[1] - nSwap.lnGamma[0]) < 1e-12, 'NRTL swap symmetry violated');

    // Wilson swap symmetry
    const wOrig = act.activityWilson([0.3, 0.7], { Lambda12: 0.4, Lambda21: 0.7 });
    const wSwap = act.activityWilson([0.7, 0.3], { Lambda12: 0.7, Lambda21: 0.4 });
    assert.ok(Math.abs(wOrig.lnGamma[0] - wSwap.lnGamma[1]) < 1e-12, 'Wilson swap symmetry violated');
    assert.ok(Math.abs(wOrig.lnGamma[1] - wSwap.lnGamma[0]) < 1e-12, 'Wilson swap symmetry violated');
  });

  await t.test('T10. Strict Parameter Plumbing & Honesty Safeguards (Missing/Invalid Inputs Throw)', () => {
    // Unknown pair lookup throws explicit error naming the pair
    assert.throws(() => act.getNRTLParams('BENZENE', 'TOLUENE'),
      /NRTL parameters missing for pair BENZENE–TOLUENE/);
    assert.throws(() => act.getWilsonParams('BENZENE', 'TOLUENE'),
      /Wilson parameters missing for pair BENZENE–TOLUENE/);

    // Negative mole fraction throws
    assert.throws(() => act.activityNRTL([-0.1, 1.1], { tau12: 1.5, tau21: -0.5, alpha12: 0.3 }),
      /must be in \[0, 1\]/);
    assert.throws(() => act.activityWilson([1.2, -0.2], { Lambda12: 0.4, Lambda21: 0.7 }),
      /must be in \[0, 1\]/);

    // Sum of mole fractions != 1.0 throws
    assert.throws(() => act.activityNRTL([0.5, 0.4], { tau12: 1.5, tau21: -0.5, alpha12: 0.3 }),
      /mole fractions must sum to 1.0/i);

    // Negative non-randomness parameter alpha throws
    assert.throws(() => act.activityNRTL([0.5, 0.5], { tau12: 1.5, tau21: -0.5, alpha12: -0.2 }),
      /alpha.*must be non-negative/i);

    // Non-positive Wilson Lambda throws
    assert.throws(() => act.activityWilson([0.5, 0.5], { Lambda12: -0.4, Lambda21: 0.7 }),
      /must be positive/i);
    assert.throws(() => act.activityWilson([0.5, 0.5], { Lambda12: 0.0, Lambda21: 0.7 }),
      /must be positive/i);
  });

  await t.test('T11. Thermodynamic Consistency: Excess Gibbs Free Energy Identity G^E / RT = sum(x_i * ln gamma_i)', () => {
    // Identity: G^E / (RT) = sum_i(x_i * ln gamma_i) must hold exactly
    const xList = [
      [0.1, 0.9],
      [0.3, 0.7],
      [0.5, 0.5],
      [0.7, 0.3],
      [0.9, 0.1]
    ];

    const nParams = { tau12: 1.5, tau21: -0.5, alpha12: 0.3 };
    const wParams = { Lambda12: 0.4, Lambda21: 0.7 };

    for (const x of xList) {
      // NRTL
      const nRes = act.activityNRTL(x, nParams);
      const nSum = x[0] * nRes.lnGamma[0] + x[1] * nRes.lnGamma[1];
      assert.ok(Math.abs(nRes.g_E_over_rt - nSum) < 1e-12,
        `NRTL G^E / RT consistency violated: res=${nRes.g_E_over_rt}, sum=${nSum}`);

      // Wilson
      const wRes = act.activityWilson(x, wParams);
      const wSum = x[0] * wRes.lnGamma[0] + x[1] * wRes.lnGamma[1];
      assert.ok(Math.abs(wRes.g_E_over_rt - wSum) < 1e-12,
        `Wilson G^E / RT consistency violated: res=${wRes.g_E_over_rt}, sum=${wSum}`);
    }
  });

  await t.test('T12. Temperature-Dependence Helpers & Extrapolation Safeguards', () => {
    // Methanol–Water regressed range: [337.8, 373.2] K (from Kurihara 1995 / DECHEMA)
    // T1 = 345.0 K (in range)
    const nrtlT1 = act.getNRTLParams('CH3OH', 'H2O', 345.0);
    assert.ok(Number.isFinite(nrtlT1.tau12));
    assert.ok(Number.isFinite(nrtlT1.tau21));

    // T2 = 365.0 K (in range)
    const nrtlT2 = act.getNRTLParams('CH3OH', 'H2O', 365.0);
    // tau_ij = a_ij + b_ij / T -> temperature shift must follow 1/T exactly
    assert.notEqual(nrtlT1.tau12, nrtlT2.tau12);
    assert.notEqual(nrtlT1.tau21, nrtlT2.tau21);

    // Wilson at T1 and T2
    const wT1 = act.getWilsonParams('CH3OH', 'H2O', 345.0);
    const wT2 = act.getWilsonParams('CH3OH', 'H2O', 365.0);
    assert.ok(wT1.Lambda12 > 0);
    assert.ok(wT2.Lambda12 > 0);
    assert.notEqual(wT1.Lambda12, wT2.Lambda12);

    // Out-of-range temperatures must explicitly throw (extrapolation safeguard)
    assert.throws(() => act.getNRTLParams('CH3OH', 'H2O', 300.0),
      /outside regressed range.*Extrapolation forbidden/);
    assert.throws(() => act.getNRTLParams('CH3OH', 'H2O', 400.0),
      /outside regressed range.*Extrapolation forbidden/);
    assert.throws(() => act.getWilsonParams('CH3OH', 'H2O', 300.0),
      /outside regressed range.*Extrapolation forbidden/);
    assert.throws(() => act.getWilsonParams('CH3OH', 'H2O', 400.0),
      /outside regressed range.*Extrapolation forbidden/);
  });
});
