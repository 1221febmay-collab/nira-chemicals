const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const thermo = require(path.join(__dirname, '..', 'thermo', 'ideal.js'));

test('VC-03: Ideal-Gas Heat Capacity — Nitrogen Cp at 300 K', async (t) => {
  await t.test('Nitrogen Cp at 300 K on mass basis equals 1.039 kJ/(kg·K)', () => {
    const cp_mass = thermo.cpIG('N2', 300.0, 'mass');
    // NIST Chase (1998) evaluates to 1.0397 kJ/(kg·K) ~ 1.039–1.040 kJ/(kg·K)
    assert.ok(
      Math.abs(cp_mass - 1.039) < 0.005,
      `Expected N2 mass Cp at 300K to be 1.039 ± 0.005 kJ/(kg·K), got ${cp_mass.toFixed(5)}`
    );
  });

  await t.test('Nitrogen Cp at 300 K on molar basis equals 29.10–29.12 J/(mol·K)', () => {
    const cp_molar = thermo.cpIG('N2', 300.0, 'molar');
    assert.ok(
      Math.abs(cp_molar - 29.12) < 0.05,
      `Expected N2 molar Cp at 300K to be 29.12 ± 0.05 J/(mol·K), got ${cp_molar.toFixed(4)}`
    );
  });

  await t.test('Mass and molar consistency: cp_molar / MW_N2 equals cp_mass exactly', () => {
    const comp = thermo.getComponent('N2');
    const cp_molar = thermo.cpIG('N2', 300.0, 'molar');
    const cp_mass = thermo.cpIG('N2', 300.0, 'mass');
    const calculated_mass = cp_molar / comp.mw;

    assert.ok(
      Math.abs(cp_mass - calculated_mass) < 1e-12,
      `cp_mass must equal cp_molar / MW: ${cp_mass} vs ${calculated_mass}`
    );
  });

  await t.test('Temperature dependence: diatomic gas Cp increases moderately with temperature', () => {
    const cp_200 = thermo.cpIG('N2', 200.0, 'molar');
    const cp_300 = thermo.cpIG('N2', 300.0, 'molar');
    const cp_500 = thermo.cpIG('N2', 500.0, 'molar');

    assert.ok(cp_200 < cp_300, `Expected Cp(200K) < Cp(300K): ${cp_200} < ${cp_300}`);
    assert.ok(cp_300 < cp_500, `Expected Cp(300K) < Cp(500K): ${cp_300} < ${cp_500}`);
  });
});
