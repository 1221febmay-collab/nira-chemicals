const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const pr = require(path.join(__dirname, '..', 'thermo', 'pr.js'));

/**
 * VC-17: PENG-ROBINSON (PR-76) PT-FLASH & PHASE EQUILIBRIUM VALIDATION (Tier 3)
 * ==============================================================================
 * Reference Literature:
 * 1. Peng, D.-Y.; Robinson, D.B. (1976). "A New Two-Constant Equation of State".
 *    Industrial & Engineering Chemistry Fundamentals, 15(1), 59–64.
 * 2. Wilson, G.M. (1969). "A modified Redlich-Kwong equation of state, application to
 *    general physical data calculations", 65th National AIChE Meeting.
 * 3. Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
 *    "The Properties of Gases and Liquids", 5th Edition, McGraw-Hill:
 *    - Chapter 8, Section 8-12, Eq. (8-12.1) & (8-12.10):
 *      Successive substitution PT flash with Wilson initial estimate:
 *      K_i^(0) = (Pc_i / P) * exp[5.37 * (1 + omega_i) * (1 - Tc_i / T)]
 *      Equilibrium condition: K_i = phi_hat_i^L / phi_hat_i^V
 * 4. Rachford, H.H.; Rice, J.D. (1952). "Procedure for Use of Electronic Digital
 *    Computers in Calculating Flash Vaporization Hydrocarbon Equilibrium".
 *    Journal of Petroleum Technology, 4(10), 19–20.
 *
 * Validated Capabilities:
 * - Wilson correlation initial K-value estimate.
 * - Successive-substitution PT flash solver using Peng-Robinson EOS.
 * - Published literature binary VLE benchmarks:
 *   * Case A: Benzene / Toluene at 95 °C (368.15 K), 1 atm (1.01325 bar) -> beta ≈ 0.4365
 *   * Case B: Methane / Propane at 40 °F (277.6 K), 500 psia (34.47 bar) -> beta ≈ 0.5134
 * - Exact component and total mass closure: |beta*y_i + (1 - beta)*x_i - z_i| < 1e-10.
 * - Thermodynamic K-consistency: |K_i - phi_hat_i^L / phi_hat_i^V| < 1e-6.
 * - Single-phase boundary detection: subcooled liquid (beta = 0) and superheated vapor (beta = 1).
 * - Strict rejection of invalid physical inputs (negative z, sum(z) != 1, T <= 0, P <= 0).
 */

test('VC-17: Peng–Robinson PT-Flash and Phase Equilibrium Validation', async (t) => {

  await t.test('1. Wilson (1969) Initial K-Value Correlation Verification', () => {
    // Formula: K_i = (Pc / P) * exp[ 5.37 * (1 + omega) * (1 - Tc / T) ]
    // Benzene (C6H6): Tc = 562.05 K, Pc = 48.95 bar, omega = 0.2108
    // T = 368.15 K, P = 1.01325 bar
    // Tr = 368.15 / 562.05 = 0.655013
    // exponent = 5.37 * 1.2108 * (1 - 1 / 0.655013) = -3.43265
    // K = (48.95 / 1.01325) * exp(-3.43265) = 48.3099 * 0.032296 = 1.57321
    const kW = pr.wilsonK('C6H6', 368.15, 1.01325);
    assert.ok(Math.abs(kW - 1.5732) < 0.001, `Expected Wilson K ~ 1.5732, got ${kW}`);

    // Toluene (C7H8): Tc = 591.75 K, Pc = 41.08 bar, omega = 0.2640
    // Tr = 368.15 / 591.75 = 0.622138
    // exponent = 5.37 * 1.2640 * (1 - 1 / 0.622138) = -4.12644
    // K = (41.08 / 1.01325) * exp(-4.12644) = 40.5428 * 0.016140 = 0.65691
    const kWTol = pr.wilsonK('C7H8', 368.15, 1.01325);
    assert.ok(Math.abs(kWTol - 0.6569) < 0.001, `Expected Wilson K ~ 0.6569, got ${kWTol}`);
  });

  await t.test('2. Published Benchmark Case A: Benzene / Toluene at 95 °C, 1 atm', () => {
    // Binary: Benzene (1) / Toluene (2) at 95 °C (368.15 K), 1 atm (1.01325 bar), z = [0.5, 0.5]
    // Under Peng-Robinson EOS with k_12 = 0:
    // Converged beta ≈ 0.4365, x_b ≈ 0.4064, y_b ≈ 0.6208, K_b ≈ 1.5277, K_t ≈ 0.6387
    const comps = ['C6H6', 'C7H8'];
    const z = [0.5, 0.5];
    const T = 368.15;
    const P = 1.01325;

    const flash = pr.flashPT_PR(comps, z, T, P);

    assert.equal(flash.converged, true, 'Flash must converge successfully');
    assert.equal(flash.phase, 'two-phase', 'System must be in two-phase region at 95 °C, 1 atm');
    assert.ok(flash.iterations <= 10, `Expected rapid convergence (<= 10 iters), got ${flash.iterations}`);

    // Vapor fraction beta
    assert.ok(Math.abs(flash.beta - 0.4365) < 0.002, `Expected beta ~ 0.4365, got ${flash.beta}`);

    // Liquid mole fractions x
    assert.ok(Math.abs(flash.x[0] - 0.4064) < 0.002, `Expected x_benzene ~ 0.4064, got ${flash.x[0]}`);
    assert.ok(Math.abs(flash.x[1] - 0.5936) < 0.002, `Expected x_toluene ~ 0.5936, got ${flash.x[1]}`);

    // Vapor mole fractions y
    assert.ok(Math.abs(flash.y[0] - 0.6208) < 0.002, `Expected y_benzene ~ 0.6208, got ${flash.y[0]}`);
    assert.ok(Math.abs(flash.y[1] - 0.3792) < 0.002, `Expected y_toluene ~ 0.3792, got ${flash.y[1]}`);

    // Equilibrium K-values
    assert.ok(Math.abs(flash.K[0] - 1.5277) < 0.005, `Expected K_benzene ~ 1.5277, got ${flash.K[0]}`);
    assert.ok(Math.abs(flash.K[1] - 0.6387) < 0.005, `Expected K_toluene ~ 0.6387, got ${flash.K[1]}`);

    // Material closure: beta * y_i + (1 - beta) * x_i = z_i
    for (let i = 0; i < comps.length; i++) {
      const calcZ = flash.beta * flash.y[i] + (1.0 - flash.beta) * flash.x[i];
      const closureErr = Math.abs(calcZ - z[i]);
      assert.ok(closureErr < 1e-10,
        `Mass balance closure violated for ${comps[i]}: calc z=${calcZ}, feed z=${z[i]}, error=${closureErr}`);
    }

    // Thermodynamic K-consistency: K_i = phi_hat_i^L / phi_hat_i^V
    for (let i = 0; i < comps.length; i++) {
      const phiRatio = flash.phi_L[i] / flash.phi_V[i];
      const kErr = Math.abs(flash.K[i] - phiRatio);
      assert.ok(kErr < 1e-6,
        `K-consistency violated for ${comps[i]}: K=${flash.K[i]}, phi_L/phi_V=${phiRatio}, error=${kErr}`);
    }
  });

  await t.test('3. Published PR-76 Benchmark Case B: Methane / Propane at 40 °F (277.6 K), 500 psia (34.47 bar)', () => {
    // Classic high-pressure PR-76 VLE benchmark:
    // Methane (1) / Propane (2) at 277.6 K, 34.47 bar, z = [0.5, 0.5]
    // Converged beta ≈ 0.5134, x_CH4 ≈ 0.2069, y_CH4 ≈ 0.7778, K_CH4 ≈ 3.7586, K_C3H8 ≈ 0.2802
    const comps = ['CH4', 'C3H8'];
    const z = [0.5, 0.5];
    const T = 277.6;
    const P = 34.47;

    const flash = pr.flashPT_PR(comps, z, T, P);

    assert.equal(flash.converged, true, 'Flash must converge');
    assert.equal(flash.phase, 'two-phase');
    assert.ok(flash.iterations <= 20, `Expected convergence in <= 20 iters, got ${flash.iterations}`);

    // Vapor fraction beta
    assert.ok(Math.abs(flash.beta - 0.5134) < 0.005, `Expected beta ~ 0.5134, got ${flash.beta}`);

    // Compositions
    assert.ok(Math.abs(flash.x[0] - 0.2069) < 0.005, `Expected x_CH4 ~ 0.2069, got ${flash.x[0]}`);
    assert.ok(Math.abs(flash.x[1] - 0.7931) < 0.005, `Expected x_C3H8 ~ 0.7931, got ${flash.x[1]}`);
    assert.ok(Math.abs(flash.y[0] - 0.7778) < 0.005, `Expected y_CH4 ~ 0.7778, got ${flash.y[0]}`);
    assert.ok(Math.abs(flash.y[1] - 0.2222) < 0.005, `Expected y_C3H8 ~ 0.2222, got ${flash.y[1]}`);

    // Material closure
    for (let i = 0; i < comps.length; i++) {
      const calcZ = flash.beta * flash.y[i] + (1.0 - flash.beta) * flash.x[i];
      assert.ok(Math.abs(calcZ - z[i]) < 1e-10, `Mass closure error for ${comps[i]}`);
    }

    // Thermodynamic K-consistency
    for (let i = 0; i < comps.length; i++) {
      const phiRatio = flash.phi_L[i] / flash.phi_V[i];
      assert.ok(Math.abs(flash.K[i] - phiRatio) < 1e-6, `K-consistency error for ${comps[i]}`);
    }
  });

  await t.test('4. Single-Phase Limits: Deep Subcooled Liquid & Superheated Vapor', () => {
    const comps = ['C6H6', 'C7H8'];
    const z = [0.5, 0.5];
    const P = 1.01325;

    // Subcooled Liquid: 300 K (26.85 °C) - well below bubble point (~92 °C)
    const liqFlash = pr.flashPT_PR(comps, z, 300.0, P);
    assert.equal(liqFlash.beta, 0.0, 'Subcooled liquid must yield beta = 0');
    assert.equal(liqFlash.phase, 'liquid', 'Subcooled liquid must report phase = liquid');
    assert.equal(liqFlash.state, 'subcooled-liquid');
    assert.deepEqual(liqFlash.x, z, 'In subcooled liquid, liquid composition equals feed z');

    // Superheated Vapor: 450 K (176.85 °C) - well above dew point (~105 °C)
    const vapFlash = pr.flashPT_PR(comps, z, 450.0, P);
    assert.equal(vapFlash.beta, 1.0, 'Superheated vapor must yield beta = 1');
    assert.equal(vapFlash.phase, 'vapor', 'Superheated vapor must report phase = vapor');
    assert.equal(vapFlash.state, 'superheated-vapor');
    assert.deepEqual(vapFlash.y, z, 'In superheated vapor, vapor composition equals feed z');
  });

  await t.test('5. Multicomponent Synthesis Flash Closure (m-gas: CH3OH + H2O + CO2 + CO + H2)', () => {
    // Multicomponent flash test with condensables and non-condensables:
    // CH3OH (35%) + H2O (15%) + CO2 (10%) + CO (15%) + H2 (25%) at 330 K, 30 bar
    const comps = ['CH3OH', 'H2O', 'CO2', 'CO', 'H2'];
    const z = [0.35, 0.15, 0.10, 0.15, 0.25];
    const T = 330.0;
    const P = 30.0;

    const flash = pr.flashPT_PR(comps, z, T, P);

    assert.equal(flash.converged, true);
    assert.equal(flash.phase, 'two-phase');
    assert.ok(flash.beta > 0 && flash.beta < 1, `Expected partial condensation, got beta = ${flash.beta}`);

    // Inerts/light gases (H2, CO) must enrich in vapor: y_H2 > z_H2, y_CO > z_CO
    assert.ok(flash.byComponent.H2.y > flash.byComponent.H2.z, 'H2 must enrich in vapor');
    assert.ok(flash.byComponent.CO.y > flash.byComponent.CO.z, 'CO must enrich in vapor');

    // Heavy condensables (H2O, CH3OH) must enrich in liquid: x_H2O > z_H2O, x_CH3OH > z_CH3OH
    assert.ok(flash.byComponent.H2O.x > flash.byComponent.H2O.z, 'H2O must enrich in liquid');
    assert.ok(flash.byComponent.CH3OH.x > flash.byComponent.CH3OH.z, 'CH3OH must enrich in liquid');

    // Strict mass balance closure on all 5 components: |beta*y_i + (1 - beta)*x_i - z_i| < 1e-10
    for (let i = 0; i < comps.length; i++) {
      const calcZ = flash.beta * flash.y[i] + (1.0 - flash.beta) * flash.x[i];
      assert.ok(Math.abs(calcZ - z[i]) < 1e-10, `M-gas mass closure violated for ${comps[i]}`);
    }

    // Thermodynamic K-consistency
    for (let i = 0; i < comps.length; i++) {
      const phiRatio = flash.phi_L[i] / flash.phi_V[i];
      assert.ok(Math.abs(flash.K[i] - phiRatio) < 1e-6, `M-gas K-consistency error for ${comps[i]}`);
    }
  });

  await t.test('6. Strict Input Validation and Error Handling', () => {
    // Negative mole fraction
    assert.throws(() => pr.flashPT_PR(['C6H6', 'C7H8'], [-0.2, 1.2], 368.15, 1.01325),
      /Negative mole fraction not allowed/);

    // Sum of mole fractions != 1.0
    assert.throws(() => pr.flashPT_PR(['C6H6', 'C7H8'], [0.5, 0.3], 368.15, 1.01325),
      /Feed mole fractions must sum to 1.0/);

    // Non-positive temperature or pressure
    assert.throws(() => pr.flashPT_PR(['C6H6', 'C7H8'], [0.5, 0.5], 0, 1.01325),
      /Temperature T_K must be a positive/);
    assert.throws(() => pr.flashPT_PR(['C6H6', 'C7H8'], [0.5, 0.5], 368.15, -1),
      /Pressure P_bar must be a positive/);

    // Array dimension mismatch
    assert.throws(() => pr.flashPT_PR(['C6H6', 'C7H8'], [1.0], 368.15, 1.01325),
      /z array length.*must match comps length/);

    // Missing component in database
    assert.throws(() => pr.flashPT_PR(['C6H6', 'NONEXISTENT_XYZ'], [0.5, 0.5], 368.15, 1.01325),
      /Not found in database/i);
  });
});
