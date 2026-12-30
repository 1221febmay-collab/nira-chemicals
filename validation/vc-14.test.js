const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const pr = require(path.join(__dirname, '..', 'thermo', 'pr.js'));

/**
 * VC-14: PENG-ROBINSON (PR-76) PURE COMPONENT EQUATION OF STATE VALIDATION
 * =========================================================================
 * Reference Literature:
 * 1. Peng, D.-Y.; Robinson, D.B. (1976). "A New Two-Constant Equation of State".
 *    Industrial & Engineering Chemistry Fundamentals, 15(1), 59–64.
 * 2. Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
 *    "The Properties of Gases and Liquids", 5th Edition, McGraw-Hill.
 *
 * Validated Capabilities:
 * - Pure-component EOS parameter evaluation (kappa, alpha, A, B, a, b).
 * - Poling/Prausnitz hand-checkable reference cases (Methane, Carbon Dioxide).
 * - Exact cubic root satisfaction |f(Z)| < 1e-10.
 * - Three-root ordering and physical bounds: B < Z_liquid < Z_middle < Z_vapor.
 * - Near-critical and supercritical single-phase stability.
 * - Thermodynamic round-trip: P(T, v(Z)) == P_specified.
 * - Strict rejection of invalid physical inputs (T <= 0, P <= 0, v <= b, missing omega).
 */

test('VC-14: Pure-Component Peng–Robinson (PR-76) Equation of State', async (t) => {

  await t.test('1. Poling/Prausnitz Hand-Checkable Case: Methane (CH4) at 200 K, 10 bar', () => {
    // CH4: Tc = 190.56 K, Pc = 45.99 bar, omega = 0.01142
    const params = pr.prPureParams('CH4', 200.0, 10.0);
    const result = pr.solvePRPure('CH4', 200.0, 10.0);

    // Hand calculations:
    // Tr = 200 / 190.56 = 1.049538
    // Pr = 10 / 45.99 = 0.217439
    // kappa = 0.37464 + 1.54226(0.01142) - 0.26992(0.01142)^2 = 0.392218
    // alpha = [1 + 0.392218*(1 - sqrt(1.049538))]^2 = 0.980894
    // A = 0.45724 * 0.217439 * 0.980894 / (1.049538)^2 = 0.088534
    // B = 0.07780 * 0.217439 / 1.049538 = 0.016118

    assert.ok(Math.abs(params.kappa - 0.3922) < 0.001, `Expected kappa ~ 0.3922, got ${params.kappa}`);
    assert.ok(Math.abs(params.alpha - 0.9809) < 0.001, `Expected alpha ~ 0.9809, got ${params.alpha}`);
    assert.ok(Math.abs(params.A - 0.088534) < 0.0001, `Expected A ~ 0.088534, got ${params.A}`);
    assert.ok(Math.abs(params.B - 0.016118) < 0.0001, `Expected B ~ 0.016118, got ${params.B}`);

    // Cubic solution: single vapor root Z ≈ 0.92524, fugacity coefficient phi ≈ 0.92909
    assert.equal(result.isTwoPhase, false, 'Superheated methane at 200 K, 10 bar must be single-phase');
    assert.equal(result.phase, 'vapor', 'Methane at 200 K, 10 bar must be vapor phase');
    assert.ok(Math.abs(result.Z - 0.92524) < 0.0005, `Expected Z ≈ 0.92524, got ${result.Z}`);
    assert.ok(Math.abs(result.phi - 0.92909) < 0.0005, `Expected phi ≈ 0.92909, got ${result.phi}`);
    assert.ok(result.Z > params.B, 'Physical compressibility factor Z must exceed B');
  });

  await t.test('2. Poling/Prausnitz Hand-Checkable Case: Carbon Dioxide (CO2) at 300 K, 20 bar', () => {
    // CO2: Tc = 304.13 K, Pc = 73.77 bar, omega = 0.22394
    const params = pr.prPureParams('CO2', 300.0, 20.0);
    const result = pr.solvePRPure('CO2', 300.0, 20.0);

    // Hand calculations:
    // Tr = 300 / 304.13 = 0.986420
    // Pr = 20 / 73.77 = 0.271113
    // kappa = 0.37464 + 1.54226(0.22394) - 0.26992(0.22394)^2 = 0.706488
    // alpha = [1 + 0.706488*(1 - sqrt(0.986420))]^2 = 1.009668
    // A = 0.45724 * 0.271113 * 1.009668 / (0.986420)^2 = 0.12863
    // B = 0.07780 * 0.271113 / 0.986420 = 0.021383

    assert.ok(Math.abs(params.kappa - 0.7065) < 0.001, `Expected kappa ~ 0.7065, got ${params.kappa}`);
    assert.ok(Math.abs(params.alpha - 1.0097) < 0.001, `Expected alpha ~ 1.0097, got ${params.alpha}`);
    assert.ok(Math.abs(params.A - 0.12863) < 0.0005, `Expected A ~ 0.12863, got ${params.A}`);
    assert.ok(Math.abs(params.B - 0.021383) < 0.0001, `Expected B ~ 0.021383, got ${params.B}`);

    assert.equal(result.isTwoPhase, false, 'CO2 at 300 K, 20 bar must be single-phase');
    assert.ok(Math.abs(result.Z - 0.8862) < 0.001, `Expected Z ≈ 0.8862, got ${result.Z}`);
    assert.ok(Math.abs(result.phi - 0.8955) < 0.001, `Expected phi ≈ 0.8955, got ${result.phi}`);
  });

  await t.test('3. Exact Cubic Root Satisfaction: |f(Z)| < 1e-10 across vapor, liquid, and two-phase regimes', () => {
    // Check multiple species across diverse conditions
    const cases = [
      { comp: 'CH4', T: 200, P: 10 },
      { comp: 'CO2', T: 300, P: 20 },
      { comp: 'H2O', T: 300, P: 1 },
      { comp: 'CH3OH', T: 300, P: 1 },
      { comp: 'C3H8', T: 300, P: 9.9 },
      { comp: 'N2', T: 100, P: 5 }
    ];

    for (const c of cases) {
      const params = pr.prPureParams(c.comp, c.T, c.P);
      const cubic = pr.solvePRCubic(params.A, params.B);

      const c2 = -(1.0 - params.B);
      const c1 = params.A - 3.0 * params.B * params.B - 2.0 * params.B;
      const c0 = -(params.A * params.B - params.B * params.B - params.B * params.B * params.B);

      assert.ok(cubic.physicalRoots.length >= 1, `Must find at least 1 physical root for ${c.comp}`);

      for (const Z of cubic.physicalRoots) {
        const f_Z = Z * Z * Z + c2 * Z * Z + c1 * Z + c0;
        assert.ok(
          Math.abs(f_Z) < 1e-10,
          `Root satisfaction failure for ${c.comp}: |f(${Z})| = ${Math.abs(f_Z)} (expected < 1e-10)`
        );
      }
    }
  });

  await t.test('4. Root Ordering & Physical Bounds in 3-Root Region: B < Z_liquid < Z_middle < Z_vapor', () => {
    // Subcritical Methanol at 300 K, 1 bar exhibits 3 real roots:
    // Z_1 (liquid), Z_2 (unstable inflection), Z_3 (vapor)
    const params = pr.prPureParams('CH3OH', 300.0, 1.0);
    const cubic = pr.solvePRCubic(params.A, params.B);

    assert.equal(cubic.isTwoPhase, true, 'Subcritical Methanol at 300 K, 1 bar must yield 3 real roots');
    assert.equal(cubic.allRoots.length, 3, 'Must have exactly 3 roots');
    assert.equal(cubic.physicalRoots.length, 3, 'All 3 roots must be physical (Z > B)');

    const [z1, z2, z3] = cubic.allRoots;

    // Strict physical conditions
    assert.ok(z1 > params.B, `Liquid root ${z1} must exceed co-volume B ${params.B}`);
    assert.ok(z1 < z2, `Liquid root ${z1} must be strictly less than middle root ${z2}`);
    assert.ok(z2 < z3, `Middle root ${z2} must be strictly less than vapor root ${z3}`);

    assert.equal(cubic.liquidZ, z1, 'liquidZ must correspond to smallest physical root');
    assert.equal(cubic.vaporZ, z3, 'vaporZ must correspond to largest physical root');
    assert.equal(cubic.middleZ, z2, 'middleZ must correspond to intermediate inflection root');

    // Thermodynamic phase stability: at 300 K (26.85 °C), Methanol normal boiling point is 64.7 °C.
    // Liquid phase must have lower chemical potential / lower fugacity.
    const resLiquid = pr.solvePRPure('CH3OH', 300.0, 1.0, 'liquid');
    const resVapor = pr.solvePRPure('CH3OH', 300.0, 1.0, 'vapor');
    const resAuto = pr.solvePRPure('CH3OH', 300.0, 1.0, 'auto');

    assert.ok(resLiquid.phi < resVapor.phi, `Liquid fugacity coefficient (${resLiquid.phi}) must be less than vapor (${resVapor.phi})`);
    assert.equal(resAuto.phase, 'liquid', 'Automatic phase selection must select stable liquid phase');
    assert.equal(resAuto.Z, resLiquid.Z, 'Auto selected Z must equal liquid Z');
  });

  await t.test('5. Near-Critical and Supercritical Behavior: Single Root Stability', () => {
    // 5a. Critical point of Methane: Tc = 190.56 K, Pc = 45.99 bar
    const cCH4 = pr.resolveComponent('CH4');
    const critRes = pr.solvePRPure('CH4', cCH4.critical_properties.Tc_K, cCH4.critical_properties.Pc_bar);

    assert.equal(critRes.isTwoPhase, false, 'Critical point must be treated as single-phase');
    assert.equal(critRes.physicalRoots.length, 1, 'Only 1 physical root at critical point');
    assert.ok(Math.abs(critRes.Z - 0.32138) < 0.001, `Theoretical PR-76 critical compressibility Zc ≈ 0.32138, got ${critRes.Z}`);
    assert.ok(Number.isFinite(critRes.phi), 'Critical fugacity coefficient must be finite number');

    // 5b. Supercritical fluid: Methane at 300 K (Tr = 1.57), 100 bar (Pr = 2.17)
    const superRes = pr.solvePRPure('CH4', 300.0, 100.0);
    assert.equal(superRes.isTwoPhase, false, 'Supercritical fluid must be single-phase');
    assert.equal(superRes.physicalRoots.length, 1, 'Supercritical fluid must have exactly 1 physical root');
    assert.ok(superRes.Z > superRes.B, 'Supercritical Z must exceed B');
    assert.ok(Number.isFinite(superRes.density_kg_m3) && superRes.density_kg_m3 > 0, 'Supercritical density must be positive');
  });

  await t.test('6. Thermodynamic Round-Trip: P(T, v(Z)) == P_specified', () => {
    // Evaluating v = Z*R*T/P and re-evaluating P through PR equation of state must return original P
    const testCases = [
      { comp: 'CH4', T: 200.0, P: 10.0, phase: 'vapor' },
      { comp: 'CO2', T: 300.0, P: 20.0, phase: 'vapor' },
      { comp: 'CH3OH', T: 300.0, P: 1.0, phase: 'liquid' },
      { comp: 'CH3OH', T: 300.0, P: 1.0, phase: 'vapor' },
      { comp: 'H2O', T: 373.15, P: 1.01325, phase: 'liquid' },
      { comp: 'H2O', T: 373.15, P: 1.01325, phase: 'vapor' }
    ];

    for (const item of testCases) {
      const res = pr.solvePRPure(item.comp, item.T, item.P, item.phase);
      const P_recalc = pr.evalPREquation(item.comp, item.T, res.v_m3_mol);
      const diff = Math.abs(P_recalc - item.P);

      assert.ok(
        diff < 1e-6,
        `Round-trip failure for ${item.comp} (${item.phase}): target ${item.P} bar, calculated ${P_recalc} bar (diff ${diff})`
      );
    }
  });

  await t.test('7. Strict Physical Validation: Invalid inputs throw explicit descriptive errors', () => {
    // 7a. Non-positive temperature
    assert.throws(
      () => pr.prPureParams('CH4', 0, 10),
      /Temperature T_K must be positive/,
      'Must reject T = 0 K'
    );
    assert.throws(
      () => pr.solvePRPure('CH4', -50, 10),
      /Temperature T_K must be positive/,
      'Must reject T < 0 K'
    );

    // 7b. Non-positive pressure
    assert.throws(
      () => pr.prPureParams('CH4', 300, 0),
      /Pressure P_bar must be positive/,
      'Must reject P = 0 bar'
    );
    assert.throws(
      () => pr.solvePRPure('CH4', 300, -1),
      /Pressure P_bar must be positive/,
      'Must reject P < 0 bar'
    );

    // 7c. Unknown or uncharacterized component
    assert.throws(
      () => pr.solvePRPure('UNOBTANIUM', 300, 1),
      /resolveComponent|not found|critical_properties/i,
      'Must reject uncharacterized component'
    );

    // 7d. Missing omega or critical properties
    const fakeCompNoOmega = {
      formula: 'FAKE',
      name: 'Fake Component',
      critical_properties: { Tc_K: 300, Pc_bar: 50 } // missing omega
    };
    assert.throws(
      () => pr.prPureParams(fakeCompNoOmega, 300, 1),
      /Missing acentric factor omega/i,
      'Must reject component without acentric factor omega'
    );

    // 7e. Molar volume v <= b in evalPREquation
    const paramsCH4 = pr.prPureParams('CH4', 200, 10);
    assert.throws(
      () => pr.evalPREquation('CH4', 200, paramsCH4.b),
      /greater than co-volume b/,
      'Must reject v <= b in evalPREquation'
    );
    assert.throws(
      () => pr.evalPREquation('CH4', 200, -0.001),
      /Molar volume v must be positive/,
      'Must reject negative molar volume in evalPREquation'
    );

    // 7f. Invalid phase preference
    assert.throws(
      () => pr.solvePRPure('CH4', 200, 10, 'plasma'),
      /Unrecognized phase option/i,
      'Must reject invalid preferredPhase'
    );
  });

});
