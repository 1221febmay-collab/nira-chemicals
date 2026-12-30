const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const thermo = require(path.join(__dirname, '..', 'thermo', 'ideal.js'));

test('VC-01: Pure Component Vapor Pressure — Water Antoine at 25 °C', async (t) => {
  await t.test('Water saturation pressure at 298.15 K (25.0 °C) matches benchmark envelope (23.66–23.76 mmHg)', () => {
    const P_mmHg = thermo.psatAntoine('H2O', 298.15, 'mmHg');
    // NIST Bridgeman & Aldrich (1964) evaluates to 23.75 mmHg; classical Ambrose/TRC gives 23.66 mmHg
    assert.ok(
      P_mmHg >= 23.60 && P_mmHg <= 23.80,
      `Expected water Psat at 25°C to be in [23.60, 23.80] mmHg, got ${P_mmHg.toFixed(4)} mmHg`
    );
    assert.ok(
      Math.abs(P_mmHg - 23.75) < 0.15 || Math.abs(P_mmHg - 23.66) < 0.15,
      `Expected water Psat to closely match NIST 23.66–23.76 mmHg range, got ${P_mmHg.toFixed(4)}`
    );
  });

  await t.test('Multi-unit consistency: bar, kPa, and mmHg conversions are mathematically exact', () => {
    const P_bar = thermo.psatAntoine('H2O', 298.15, 'bar');
    const P_kPa = thermo.psatAntoine('H2O', 298.15, 'kPa');
    const P_mmHg = thermo.psatAntoine('H2O', 298.15, 'mmHg');

    assert.ok(Math.abs(P_kPa - P_bar * 100.0) < 1e-10, 'kPa must equal bar * 100');
    assert.ok(Math.abs(P_mmHg - P_bar * (760.0 / 1.01325)) < 1e-10, 'mmHg must equal bar * (760/1.01325)');
    assert.ok(Math.abs(P_bar - 0.03167) < 0.0005, `Expected P_bar ~ 0.03167 bar, got ${P_bar}`);
  });

  await t.test('Temperature dependence: vapor pressure increases monotonically with temperature', () => {
    const P_20 = thermo.psatAntoine('H2O', 293.15, 'mmHg');
    const P_25 = thermo.psatAntoine('H2O', 298.15, 'mmHg');
    const P_30 = thermo.psatAntoine('H2O', 303.15, 'mmHg');

    assert.ok(P_20 < P_25, `Expected P(20°C) < P(25°C): ${P_20} < ${P_25}`);
    assert.ok(P_25 < P_30, `Expected P(25°C) < P(30°C): ${P_25} < ${P_30}`);
  });
});
