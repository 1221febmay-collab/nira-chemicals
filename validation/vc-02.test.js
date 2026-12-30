const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const thermo = require(path.join(__dirname, '..', 'thermo', 'ideal.js'));

test('VC-02: Pure Component Vapor Pressure — Methanol Antoine at 25 °C', async (t) => {
  await t.test('Methanol saturation pressure at 298.15 K (25.0 °C) matches NIST benchmark (127.1 mmHg)', () => {
    const P_mmHg = thermo.psatAntoine('CH3OH', 298.15, 'mmHg');
    // NIST Ambrose & Sprake (1970) evaluates to 127.05 mmHg ~ 127.1 mmHg
    assert.ok(
      Math.abs(P_mmHg - 127.1) < 0.20,
      `Expected Methanol Psat at 25°C to be 127.1 ± 0.2 mmHg, got ${P_mmHg.toFixed(4)} mmHg`
    );
  });

  await t.test('Multi-unit consistency: bar, kPa, and mmHg conversions for methanol', () => {
    const P_bar = thermo.psatAntoine('CH3OH', 298.15, 'bar');
    const P_kPa = thermo.psatAntoine('CH3OH', 298.15, 'kPa');
    const P_mmHg = thermo.psatAntoine('CH3OH', 298.15, 'mmHg');

    assert.ok(Math.abs(P_bar - 0.16938) < 0.0005, `Expected P_bar ~ 0.16938 bar, got ${P_bar}`);
    assert.ok(Math.abs(P_kPa - P_bar * 100.0) < 1e-10, 'kPa must equal bar * 100');
    assert.ok(Math.abs(P_mmHg - P_bar * (760.0 / 1.01325)) < 1e-10, 'mmHg must equal bar * (760/1.01325)');
  });

  await t.test('Volatility ranking: Methanol vapor pressure is higher than water at 25 °C', () => {
    const P_meoh = thermo.psatAntoine('CH3OH', 298.15, 'mmHg');
    const P_water = thermo.psatAntoine('H2O', 298.15, 'mmHg');
    assert.ok(
      P_meoh > P_water * 5.0,
      `Methanol should be significantly more volatile than water: ${P_meoh} vs ${P_water}`
    );
  });
});
