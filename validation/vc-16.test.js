const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const pr = require(path.join(__dirname, '..', 'thermo', 'pr.js'));

/**
 * VC-16: PENG-ROBINSON (PR-76) MIXTURE RULES & FUGACITY COEFFICIENTS (Tier 3)
 * ===========================================================================
 * Reference Literature:
 * 1. Peng, D.-Y.; Robinson, D.B. (1976). "A New Two-Constant Equation of State".
 *    Industrial & Engineering Chemistry Fundamentals, 15(1), 59–64.
 * 2. Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
 *    "The Properties of Gases and Liquids", 5th Edition, McGraw-Hill:
 *    - Chapter 5, Section 5-4, Eq. (5-4.1) & (5-4.2), p. 5.10–5.12:
 *      van der Waals one-fluid mixing rules:
 *      b_m = sum_i(x_i * b_i)
 *      a_m = sum_i sum_j(x_i * x_j * a_ij) where a_ij = sqrt(a_i * a_j) * (1 - k_ij)
 *    - Chapter 8, Section 8-12, Eq. (8-12.10) & Table 8-3, p. 8.44–8.46:
 *      Component fugacity coefficient in a mixture:
 *      ln(phi_hat_i) = (b_i / b_m) * (Z - 1) - ln(Z - B_m)
 *                      - [A_m / (2*sqrt(2)*B_m)] * [2*sum_j(x_j*a_ij)/a_m - b_i/b_m]
 *                      * ln[(Z + (1+sqrt(2))*B_m) / (Z + (1-sqrt(2))*B_m)]
 * 3. Smith, J.M., Van Ness, H.C., Abbott, M.M. (2005).
 *    "Introduction to Chemical Engineering Thermodynamics", 7th Edition:
 *    - Gibbs-Duhem / residual summation identity:
 *      sum_i(x_i * ln(phi_hat_i)) = ln(phi_mixture)
 *
 * Validated Capabilities:
 * - van der Waals one-fluid mixing rules (k_ij = 0 DEFAULT per honesty protocol).
 * - Exact reduction to pure-component fugacity in the limit x_i -> 1 (tolerance < 1e-10).
 * - Poling/Prausnitz hand-checkable binary reference cases (CH4/CO2, CH4/C3H8).
 * - Multicomponent m-gas mixture closure: sum_i(x_i * ln(phi_hat_i)) == ln(phi_m) (< 1e-12).
 * - Composition boundary handling: zero-fraction components x_i = 0 yield valid infinite-dilution phi_hat_i.
 * - Strict rejection of invalid physical inputs (negative x, sum(x) != 1, T <= 0, P <= 0).
 */

test('VC-16: Peng–Robinson Mixture Rules and Mixture Fugacity Coefficients', async (t) => {

  await t.test('1. Exact Reduction to Pure-Component Fugacity Limit (x_i -> 1.0)', () => {
    // In the limit x_i -> 1.0, the mixture fugacity coefficient phi_hat_i must
    // converge bit-for-bit to the pure-component fugacity coefficient phi_i (Phase 2b-2).
    const testCases = [
      { comp: 'CH4', other: 'CO2', T: 200.0, P: 10.0 },
      { comp: 'CO2', other: 'CH4', T: 300.0, P: 20.0 },
      { comp: 'N2', other: 'H2', T: 150.0, P: 5.0 },
      { comp: 'CH3OH', other: 'H2O', T: 400.0, P: 10.0 }
    ];

    for (const tc of testCases) {
      const pure = pr.fugacityCoeff(tc.T, tc.P, tc.comp);

      // Mixture with x = [1.0, 0.0]
      const mix1 = pr.mixtureFugacityCoeff([tc.comp, tc.other], [1.0, 0.0], tc.T, tc.P);
      const phi1 = mix1.phi[0];
      const lnPhi1 = mix1.lnPhi[0];
      const diff1 = Math.abs(phi1 - pure.phi);
      assert.ok(diff1 < 1e-10,
        `Pure limit failed for ${tc.comp} (x=[1,0]): mix phi=${phi1}, pure phi=${pure.phi}, diff=${diff1}`);
      assert.ok(Math.abs(lnPhi1 - pure.lnPhi) < 1e-10,
        `Pure limit lnPhi failed for ${tc.comp}: mix lnPhi=${lnPhi1}, pure lnPhi=${pure.lnPhi}`);

      // Mixture with reversed order x = [0.0, 1.0]
      const mix2 = pr.mixtureFugacityCoeff([tc.other, tc.comp], [0.0, 1.0], tc.T, tc.P);
      const phi2 = mix2.phi[1];
      const diff2 = Math.abs(phi2 - pure.phi);
      assert.ok(diff2 < 1e-10,
        `Pure limit failed for ${tc.comp} (x=[0,1]): mix phi=${phi2}, pure phi=${pure.phi}, diff=${diff2}`);
    }
  });

  await t.test('2. Poling/Prausnitz Hand-Checkable Binary Case: Equimolar CH4/CO2 at 300 K, 20 bar', () => {
    // Equimolar binary mixture: CH4 (1) / CO2 (2) at 300 K, 20 bar, kij = 0.0
    // Tc,1 = 190.56 K, Pc,1 = 45.99 bar, omega,1 = 0.01142
    // Tc,2 = 304.13 K, Pc,2 = 73.77 bar, omega,2 = 0.22394
    const comps = ['CH4', 'CO2'];
    const x = [0.5, 0.5];
    const T = 300.0;
    const P = 20.0;

    const params = pr.mixtureParams(comps, x, T, P);
    const result = pr.mixtureFugacityCoeff(comps, x, T, P);

    // Analytical hand-checkable numbers:
    // a1 = 2.022046e-6 bar*(m3/mol)^2, b1 = 2.680292e-5 m3/mol, A1 = 0.065000, B1 = 0.021491
    // a2 = 4.001493e-6 bar*(m3/mol)^2, b2 = 2.666817e-5 m3/mol, A2 = 0.128630, B2 = 0.021383
    // a12 = sqrt(a1*a2) = 2.844513e-6
    // am = 0.25*a1 + 0.5*a12 + 0.25*a2 = 2.928137e-6
    // bm = 0.5*b1 + 0.5*b2 = 2.673555e-5
    // Am = am * P / (R*T)^2 = 0.094126
    // Bm = bm * P / (R*T) = 0.021437
    // PR cubic: Z = 0.926539
    // CH4: ln(phi_hat_1) = -0.039441 => phi_hat_1 = 0.961326, f_hat_1 = 9.6133 bar
    // CO2: ln(phi_hat_2) = -0.106717 => phi_hat_2 = 0.898780, f_hat_2 = 8.9878 bar

    assert.ok(Math.abs(params.A_m - 0.094126) < 0.0001, `Expected Am ~ 0.094126, got ${params.A_m}`);
    assert.ok(Math.abs(params.B_m - 0.021437) < 0.0001, `Expected Bm ~ 0.021437, got ${params.B_m}`);
    assert.ok(Math.abs(result.Z - 0.926539) < 0.0005, `Expected Z ~ 0.926539, got ${result.Z}`);

    // Component 1 (CH4)
    assert.ok(Math.abs(result.phi[0] - 0.961326) < 0.0005, `Expected phi_hat_CH4 ~ 0.961326, got ${result.phi[0]}`);
    assert.ok(Math.abs(result.lnPhi[0] - (-0.039441)) < 0.0005, `Expected lnPhi_CH4 ~ -0.039441, got ${result.lnPhi[0]}`);
    assert.ok(Math.abs(result.fugacity_bar[0] - 9.6133) < 0.005, `Expected f_hat_CH4 ~ 9.6133 bar, got ${result.fugacity_bar[0]}`);

    // Component 2 (CO2)
    assert.ok(Math.abs(result.phi[1] - 0.898780) < 0.0005, `Expected phi_hat_CO2 ~ 0.898780, got ${result.phi[1]}`);
    assert.ok(Math.abs(result.lnPhi[1] - (-0.106717)) < 0.0005, `Expected lnPhi_CO2 ~ -0.106717, got ${result.lnPhi[1]}`);
    assert.ok(Math.abs(result.fugacity_bar[1] - 8.9878) < 0.005, `Expected f_hat_CO2 ~ 8.9878 bar, got ${result.fugacity_bar[1]}`);

    // Named dictionary lookup
    assert.equal(result.byComponent.CH4.phi, result.phi[0]);
    assert.equal(result.byComponent.CO2.phi, result.phi[1]);
  });

  await t.test('3. Hand-Checkable Binary Case: CH4 (0.70) / C3H8 (0.30) at 350 K, 15 bar', () => {
    // Binary mixture: CH4 (1) / C3H8 (2) at 350 K, 15 bar, kij = 0.0
    const comps = ['CH4', 'C3H8'];
    const x = [0.70, 0.30];
    const T = 350.0;
    const P = 15.0;

    const result = pr.mixtureFugacityCoeff(comps, x, T, P);

    // Analytical hand-checkable numbers:
    // Z = 0.953379
    // ln(phi_hat_1) = -0.012495 => phi_hat_1 = 0.987583, f_hat_1 = 10.3696 bar
    // ln(phi_hat_2) = -0.127297 => phi_hat_2 = 0.880472, f_hat_2 = 3.9621 bar

    assert.ok(Math.abs(result.Z - 0.953379) < 0.0005, `Expected Z ~ 0.953379, got ${result.Z}`);
    assert.ok(Math.abs(result.phi[0] - 0.987583) < 0.0005, `Expected phi_hat_CH4 ~ 0.987583, got ${result.phi[0]}`);
    assert.ok(Math.abs(result.phi[1] - 0.880472) < 0.0005, `Expected phi_hat_C3H8 ~ 0.880472, got ${result.phi[1]}`);
    assert.ok(Math.abs(result.fugacity_bar[0] - 10.3696) < 0.01, `Expected f_hat_CH4 ~ 10.3696 bar, got ${result.fugacity_bar[0]}`);
    assert.ok(Math.abs(result.fugacity_bar[1] - 3.9621) < 0.01, `Expected f_hat_C3H8 ~ 3.9621 bar, got ${result.fugacity_bar[1]}`);
  });

  await t.test('4. Multicomponent Thermodynamic Summation Closure (m-gas: H2 + CO + CO2 + CH3OH + H2O)', () => {
    // 5-component methanol synthesis gas at reactor conditions: 500 K, 50 bar
    // Identity: sum_i(x_i * ln(phi_hat_i)) = ln(phi_mixture)
    const comps = ['H2', 'CO', 'CO2', 'CH3OH', 'H2O'];
    const x = [0.65, 0.20, 0.05, 0.08, 0.02];
    const T = 500.0;
    const P = 50.0;

    const res = pr.mixtureFugacityCoeff(comps, x, T, P);

    assert.ok(res.Z > 0.95, `M-gas at 500 K, 50 bar must have physical gas Z, got ${res.Z}`);

    // Summation of partial molar property: sum(x_i * ln(phi_hat_i))
    let sumXlnPhi = 0.0;
    for (let i = 0; i < comps.length; i++) {
      sumXlnPhi += x[i] * res.lnPhi[i];
    }

    const residual = Math.abs(sumXlnPhi - res.lnPhi_m);
    assert.ok(residual < 1e-12,
      `Thermodynamic summation identity violated: sum(x*lnPhi)=${sumXlnPhi}, direct lnPhi_m=${res.lnPhi_m}, residual=${residual}`);
  });

  await t.test('5. Composition Boundary Handling: Zero-Fraction Component (Infinite Dilution)', () => {
    // When a component has x_i = 0, it must evaluate cleanly to its infinite-dilution
    // fugacity coefficient phi_hat_i_inf without NaN or Infinity, and fugacity f_hat_i = 0.
    const comps = ['CH4', 'CO2', 'H2O'];
    const x = [0.80, 0.20, 0.0]; // H2O at infinite dilution in dry gas
    const res = pr.mixtureFugacityCoeff(comps, x, 350.0, 30.0);

    const phiH2O = res.byComponent.H2O.phi;
    const fugH2O = res.byComponent.H2O.fugacity_bar;

    assert.ok(Number.isFinite(phiH2O) && phiH2O > 0,
      `Infinite dilution phi_hat must be finite positive number, got ${phiH2O}`);
    assert.equal(fugH2O, 0.0,
      `Component with x=0 must have zero fugacity, got ${fugH2O}`);
  });

  await t.test('6. Strict Input Validation and Error Handling', () => {
    // Negative mole fraction
    assert.throws(() => pr.mixtureParams(['CH4', 'CO2'], [-0.1, 1.1], 300, 10),
      /Negative mole fraction not allowed/);

    // Sum of mole fractions != 1.0 (outside 1e-4 tolerance)
    assert.throws(() => pr.mixtureParams(['CH4', 'CO2'], [0.5, 0.4], 300, 10),
      /Mole fractions must sum to 1.0/);

    // Length mismatch between comps and x
    assert.throws(() => pr.mixtureParams(['CH4', 'CO2'], [1.0], 300, 10),
      /x array length.*must match comps length/);

    // Non-positive temperature or pressure
    assert.throws(() => pr.mixtureParams(['CH4', 'CO2'], [0.5, 0.5], 0, 10),
      /Temperature T_K must be a positive/);
    assert.throws(() => pr.mixtureParams(['CH4', 'CO2'], [0.5, 0.5], 300, -5),
      /Pressure P_bar must be a positive/);

    // Unknown component
    assert.throws(() => pr.mixtureParams(['CH4', 'UNOBTANIUM'], [0.5, 0.5], 300, 10),
      /Not found in database/i);
  });

  await t.test('7. Honesty Rule Protocol: k_ij Defaults to 0.0 (No Invented Binary Parameters)', () => {
    const comps = ['CH4', 'CO2'];
    const x = [0.5, 0.5];
    const T = 300.0;
    const P = 20.0;

    // Default call (no kijMatrix provided)
    const defRes = pr.mixtureFugacityCoeff(comps, x, T, P);

    // Explicit zero matrix
    const zeroRes = pr.mixtureFugacityCoeff(comps, x, T, P, 'vapor', [[0, 0], [0, 0]]);

    assert.equal(defRes.phi[0], zeroRes.phi[0], 'Default k_ij must equal exact zero matrix');
    assert.equal(defRes.phi[1], zeroRes.phi[1], 'Default k_ij must equal exact zero matrix');
    assert.equal(defRes.A, zeroRes.A);
    assert.equal(defRes.B, zeroRes.B);

    // With non-zero k_ij (e.g. 0.09 from literature), interaction parameter shifts A_m and phi
    const litRes = pr.mixtureFugacityCoeff(comps, x, T, P, 'vapor', [[0, 0.09], [0.09, 0]]);
    assert.notEqual(litRes.phi[0], defRes.phi[0], 'Literature k_ij must measurably modulate fugacity coefficient');
    assert.ok(litRes.A < defRes.A, 'Positive k_ij must decrease attractive cross parameter a_12 and A_m');
  });
});
