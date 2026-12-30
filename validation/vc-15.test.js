const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const pr = require(path.join(__dirname, '..', 'thermo', 'pr.js'));

/**
 * VC-15: PENG-ROBINSON (PR-76) FUGACITY & H/S DEPARTURE VALIDATION (Tier 3)
 * =========================================================================
 * Reference Literature:
 * 1. Peng, D.-Y.; Robinson, D.B. (1976). "A New Two-Constant Equation of State".
 *    Industrial & Engineering Chemistry Fundamentals, 15(1), 59–64.
 * 2. Poling, B.E., Prausnitz, J.M., O'Connell, J.P. (2001).
 *    "The Properties of Gases and Liquids", 5th Edition, McGraw-Hill:
 *    - Table 4-1 / Eq. (4-5.3) & (4-5.4), p. 4.14–4.15 (Pure fugacity coefficient ln phi)
 *    - Table 6-1 / Eq. (6-5.1), p. 6.10–6.12 (Enthalpy departure (H - H^ig)/(R*T))
 *    - Table 6-1 / Eq. (6-5.2), p. 6.10–6.12 (Entropy departure (S - S^ig)/R)
 * 3. Smith, J.M., Van Ness, H.C., Abbott, M.M. (2005).
 *    "Introduction to Chemical Engineering Thermodynamics", 7th Edition:
 *    - Fundamental thermodynamic residual closure:
 *      (H - H^ig)/(R*T) - (S - S^ig)/R = ln(phi)
 *      (H - H^ig) - T*(S - S^ig) = R*T*ln(phi)
 *
 * Validated Capabilities:
 * - Pure-component fugacity coefficient ln(phi) and phi from PR-76.
 * - Pure-component enthalpy departure (H - H^ig) and (H - H^ig)/(R*T).
 * - Pure-component entropy departure (S - S^ig) and (S - S^ig)/R.
 * - Exact thermodynamic consistency: (H - H^ig) - T*(S - S^ig) = R*T*ln(phi) (< 1e-8).
 * - Ideal-gas limiting behavior: P -> 0 => phi -> 1, dH -> 0, dS -> 0.
 * - Monotonic pressure trends for subcritical vapor.
 * - Strict rejection of invalid physical inputs (T <= 0, P <= 0, missing comp).
 * - Flexible signature support ((T, P, comp) and (comp, T, P)).
 */

test('VC-15: Peng–Robinson Pure-Component Fugacity and Departure Functions', async (t) => {

  await t.test('1. Poling/Prausnitz Hand-Checkable Case: Methane (CH4) at 200 K, 10 bar', () => {
    // CH4: Tc = 190.56 K, Pc = 45.99 bar, omega = 0.01142
    // Evaluated at T = 200 K, P = 10 bar (supercritical/gas region, near critical)
    const fug = pr.fugacityCoeff(200.0, 10.0, 'CH4');
    const hDep = pr.enthalpyDeparture(200.0, 10.0, 'CH4');
    const sDep = pr.entropyDeparture(200.0, 10.0, 'CH4');

    // Expected analytical values:
    // Z = 0.925237
    // ln(phi) = -0.073551 => phi = 0.929089
    // (H - H^ig)/(RT) = -0.206995 => (H - H^ig) = -344.21 J/mol
    // (S - S^ig)/R = -0.133444 => (S - S^ig) = -1.1095 J/(mol·K)

    assert.ok(Math.abs(fug.Z - 0.92524) < 0.0005, `Expected Z ≈ 0.92524, got ${fug.Z}`);
    assert.ok(Math.abs(fug.phi - 0.92909) < 0.0005, `Expected phi ≈ 0.92909, got ${fug.phi}`);
    assert.ok(Math.abs(fug.lnPhi - (-0.07355)) < 0.0005, `Expected lnPhi ≈ -0.07355, got ${fug.lnPhi}`);
    assert.ok(Math.abs(fug.fugacity_bar - 9.2909) < 0.005, `Expected f ≈ 9.2909 bar, got ${fug.fugacity_bar}`);

    assert.ok(Math.abs(hDep.h_dep_over_rt - (-0.2070)) < 0.001, `Expected (H-Hig)/RT ≈ -0.2070, got ${hDep.h_dep_over_rt}`);
    assert.ok(Math.abs(hDep.h_dep_j_mol - (-344.21)) < 0.5, `Expected H-Hig ≈ -344.21 J/mol, got ${hDep.h_dep_j_mol}`);

    assert.ok(Math.abs(sDep.s_dep_over_r - (-0.1334)) < 0.001, `Expected (S-Sig)/R ≈ -0.1334, got ${sDep.s_dep_over_r}`);
    assert.ok(Math.abs(sDep.s_dep_j_mol_k - (-1.1095)) < 0.01, `Expected S-Sig ≈ -1.1095 J/(mol·K), got ${sDep.s_dep_j_mol_k}`);
  });

  await t.test('2. Poling/Prausnitz Hand-Checkable Case: Carbon Dioxide (CO2) at 300 K, 20 bar', () => {
    // CO2: Tc = 304.13 K, Pc = 73.77 bar, omega = 0.22394
    // Evaluated at T = 300 K, P = 20 bar (subcritical vapor region)
    const fug = pr.fugacityCoeff('CO2', 300.0, 20.0);
    const hDep = pr.enthalpyDeparture('CO2', 300.0, 20.0);
    const sDep = pr.entropyDeparture('CO2', 300.0, 20.0);

    // Expected analytical values:
    // Z = 0.886181
    // ln(phi) = -0.110343 => phi = 0.895527
    // (H - H^ig)/(RT) = -0.354610 => (H - H^ig) = -884.52 J/mol
    // (S - S^ig)/R = -0.244267 => (S - S^ig) = -2.0310 J/(mol·K)

    assert.ok(Math.abs(fug.Z - 0.88618) < 0.0005, `Expected Z ≈ 0.88618, got ${fug.Z}`);
    assert.ok(Math.abs(fug.phi - 0.89553) < 0.0005, `Expected phi ≈ 0.89553, got ${fug.phi}`);
    assert.ok(Math.abs(fug.lnPhi - (-0.11034)) < 0.0005, `Expected lnPhi ≈ -0.11034, got ${fug.lnPhi}`);
    assert.ok(Math.abs(fug.fugacity_bar - 17.9105) < 0.01, `Expected f ≈ 17.9105 bar, got ${fug.fugacity_bar}`);

    assert.ok(Math.abs(hDep.h_dep_over_rt - (-0.3546)) < 0.001, `Expected (H-Hig)/RT ≈ -0.3546, got ${hDep.h_dep_over_rt}`);
    assert.ok(Math.abs(hDep.h_dep_j_mol - (-884.52)) < 0.5, `Expected H-Hig ≈ -884.52 J/mol, got ${hDep.h_dep_j_mol}`);

    assert.ok(Math.abs(sDep.s_dep_over_r - (-0.2443)) < 0.001, `Expected (S-Sig)/R ≈ -0.2443, got ${sDep.s_dep_over_r}`);
    assert.ok(Math.abs(sDep.s_dep_j_mol_k - (-2.0310)) < 0.01, `Expected S-Sig ≈ -2.0310 J/(mol·K), got ${sDep.s_dep_j_mol_k}`);
  });

  await t.test('3. Fundamental Thermodynamic Consistency Identity across Multiple Components', () => {
    // Identity: (H - H^ig) - T*(S - S^ig) = R*T*ln(phi)
    // Dimensionless equivalent: (H - H^ig)/(RT) - (S - S^ig)/R - ln(phi) = 0
    const cases = [
      { comp: 'CH4', T: 220, P: 15 },
      { comp: 'CO2', T: 320, P: 25 },
      { comp: 'N2', T: 150, P: 5 },
      { comp: 'CH3OH', T: 400, P: 10 },
      { comp: 'H2O', T: 500, P: 10 },
      { comp: 'C2H5OH', T: 450, P: 8 },
      { comp: 'C3H8', T: 350, P: 12 }
    ];

    for (const c of cases) {
      const fug = pr.fugacityCoeff(c.T, c.P, c.comp);
      const hDep = pr.enthalpyDeparture(c.T, c.P, c.comp);
      const sDep = pr.entropyDeparture(c.T, c.P, c.comp);

      // Dimensionless residual
      const dimResidual = Math.abs(hDep.h_dep_over_rt - sDep.s_dep_over_r - fug.lnPhi);
      assert.ok(dimResidual < 1e-12,
        `Dimensionless consistency violated for ${c.comp} at ${c.T} K, ${c.P} bar: residual = ${dimResidual}`);

      // Energy residual in J/mol: (H - H^ig) - T*(S - S^ig) - R*T*ln(phi)
      const RT = 8.31446261815324 * c.T;
      const energyResidual = Math.abs(hDep.h_dep_j_mol - c.T * sDep.s_dep_j_mol_k - RT * fug.lnPhi);
      assert.ok(energyResidual < 1e-8,
        `Molar energy consistency violated for ${c.comp} at ${c.T} K, ${c.P} bar: residual = ${energyResidual} J/mol`);
    }
  });

  await t.test('4. Ideal-Gas Limit as P -> 0 (P = 1e-6 bar)', () => {
    // In the limit as P -> 0, real gas approaches ideal gas:
    // phi -> 1.0 (ln phi -> 0)
    // H - H^ig -> 0
    // S - S^ig -> 0
    const components = ['CH4', 'CO2', 'N2', 'H2O', 'CH3OH'];
    for (const comp of components) {
      const P_low = 1e-6; // 1 µbar
      const T = 300.0;
      const fug = pr.fugacityCoeff(T, P_low, comp);
      const hDep = pr.enthalpyDeparture(T, P_low, comp);
      const sDep = pr.entropyDeparture(T, P_low, comp);

      assert.ok(Math.abs(fug.phi - 1.0) < 1e-6,
        `Expected phi -> 1.0 for ${comp} at P -> 0, got ${fug.phi}`);
      assert.ok(Math.abs(fug.lnPhi) < 1e-6,
        `Expected lnPhi -> 0 for ${comp} at P -> 0, got ${fug.lnPhi}`);
      assert.ok(Math.abs(hDep.h_dep_over_rt) < 1e-6,
        `Expected (H-Hig)/RT -> 0 for ${comp} at P -> 0, got ${hDep.h_dep_over_rt}`);
      assert.ok(Math.abs(hDep.h_dep_j_mol) < 1e-3,
        `Expected H-Hig -> 0 J/mol for ${comp} at P -> 0, got ${hDep.h_dep_j_mol}`);
      assert.ok(Math.abs(sDep.s_dep_over_r) < 1e-6,
        `Expected (S-Sig)/R -> 0 for ${comp} at P -> 0, got ${sDep.s_dep_over_r}`);
      assert.ok(Math.abs(sDep.s_dep_j_mol_k) < 1e-4,
        `Expected S-Sig -> 0 J/(mol·K) for ${comp} at P -> 0, got ${sDep.s_dep_j_mol_k}`);
    }
  });

  await t.test('5. Subcritical Monotonic Pressure Trend for Vapor Phase', () => {
    // For a subcritical vapor (e.g. Methane at 180 K, subcritical since Tc = 190.56 K),
    // increasing pressure increases intermolecular attraction effects:
    // - phi decreases monotonically with P
    // - (H - H^ig) becomes increasingly negative with P (more exothermic condensation potential)
    const T = 180.0;
    const pressures = [0.5, 1.0, 2.0, 4.0, 8.0];
    let prevPhi = Infinity;
    let prevHDep = 0.0;

    for (const P of pressures) {
      const fug = pr.fugacityCoeff(T, P, 'CH4');
      const hDep = pr.enthalpyDeparture(T, P, 'CH4');

      assert.ok(fug.phi < prevPhi,
        `Fugacity coefficient phi must decrease monotonically with P: at P=${P}, got ${fug.phi} >= prev ${prevPhi}`);
      assert.ok(hDep.h_dep_j_mol < prevHDep,
        `Enthalpy departure must decrease (become more negative) with P: at P=${P}, got ${hDep.h_dep_j_mol} >= prev ${prevHDep}`);

      prevPhi = fug.phi;
      prevHDep = hDep.h_dep_j_mol;
    }
  });

  await t.test('6. Strict Input Validation and Error Handling', () => {
    // Non-positive or non-finite temperature
    assert.throws(() => pr.fugacityCoeff(0, 10, 'CH4'), /Temperature T_K must be positive/);
    assert.throws(() => pr.fugacityCoeff(-50, 10, 'CH4'), /Temperature T_K must be positive/);
    assert.throws(() => pr.enthalpyDeparture(NaN, 10, 'CH4'), /Temperature T_K must be positive/);

    // Non-positive or non-finite pressure
    assert.throws(() => pr.fugacityCoeff(300, 0, 'CH4'), /Pressure P_bar must be positive/);
    assert.throws(() => pr.fugacityCoeff(300, -5, 'CH4'), /Pressure P_bar must be positive/);
    assert.throws(() => pr.entropyDeparture(300, Infinity, 'CH4'), /Pressure P_bar must be positive/);

    // Missing or invalid component
    assert.throws(() => pr.fugacityCoeff(300, 10, null), /Component must be specified/);
    assert.throws(() => pr.enthalpyDeparture(300, 10, 'UNOBTANIUM'), /Not found in database/i);

    // Component without omega
    assert.throws(() => pr.fugacityCoeff(300, 10, { formula: 'X', name: 'Unknown', critical_properties: { Tc_K: 300, Pc_bar: 50 } }), /acentric factor/);
  });

  await t.test('7. Flexible Signatures and ValueOf Primitive Coercion', () => {
    // Dual signature support: (T, P, comp) and (comp, T, P)
    const resA = pr.fugacityCoeff(250.0, 5.0, 'N2');
    const resB = pr.fugacityCoeff('N2', 250.0, 5.0);
    assert.equal(resA.phi, resB.phi);
    assert.equal(resA.lnPhi, resB.lnPhi);

    const hA = pr.enthalpyDeparture(250.0, 5.0, 'N2');
    const hB = pr.enthalpyDeparture('N2', 250.0, 5.0);
    assert.equal(hA.h_dep_over_rt, hB.h_dep_over_rt);

    const sA = pr.entropyDeparture(250.0, 5.0, 'N2');
    const sB = pr.entropyDeparture('N2', 250.0, 5.0);
    assert.equal(sA.s_dep_over_r, sB.s_dep_over_r);

    // Numeric primitive coercion: +res or arithmetic
    const numPhi = +resA;
    assert.equal(numPhi, resA.phi);
    assert.equal(typeof numPhi, 'number');

    const numH = +hA;
    assert.equal(numH, hA.h_dep_over_rt);

    const numS = +sA;
    assert.equal(numS, sA.s_dep_over_r);
  });
});
