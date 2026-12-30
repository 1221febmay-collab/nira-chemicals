const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const thermo = require(path.join(__dirname, '..', 'thermo', 'ideal.js'));

test('VC-05: Stoichiometric & Thermochemical Closure — Methanol Synthesis Reactions', async (t) => {
  const compCO = thermo.getComponent('CO');
  const compCO2 = thermo.getComponent('CO2');
  const compH2 = thermo.getComponent('H2');
  const compCH3OH = thermo.getComponent('CH3OH');
  const compH2O = thermo.getComponent('H2O');

  await t.test('Reaction 1 (CO Hydrogenation): CO + 2 H2 <=> CH3OH molecular weight closure', () => {
    // CO(g) + 2 H2(g) -> CH3OH(g)
    const reactantsMass = compCO.mw + 2.0 * compH2.mw;
    const productsMass = compCH3OH.mw;
    const deltaMass = Math.abs(reactantsMass - productsMass);

    assert.ok(
      deltaMass < 1e-3,
      `Rxn 1 mass closure error = ${deltaMass} kg/kmol (Reactants: ${reactantsMass}, Products: ${productsMass})`
    );
  });

  await t.test('Reaction 1 Standard reaction enthalpy at 298.15 K: ΔH_rxn1° = -90.41 kJ/mol CO', () => {
    const stoich1 = {
      CO: -1.0,
      H2: -2.0,
      CH3OH: +1.0
    };
    const dH_rxn1 = thermo.standardReactionEnthalpy(stoich1);
    // NIST SRD 69: ΔHf°(CH3OH) - ΔHf°(CO) = -200.94 - (-110.53) = -90.41 kJ/mol
    assert.ok(
      Math.abs(dH_rxn1 - (-90.41)) < 0.05,
      `Expected Methanol Rxn 1 dH_rxn° to be -90.41 ± 0.05 kJ/mol, got ${dH_rxn1.toFixed(4)} kJ/mol`
    );
  });

  await t.test('Reaction 2 (CO2 Hydrogenation): CO2 + 3 H2 <=> CH3OH + H2O molecular weight closure', () => {
    // CO2(g) + 3 H2(g) -> CH3OH(g) + H2O(g)
    const reactantsMass = compCO2.mw + 3.0 * compH2.mw;
    const productsMass = compCH3OH.mw + compH2O.mw;
    const deltaMass = Math.abs(reactantsMass - productsMass);

    assert.ok(
      deltaMass < 1e-3,
      `Rxn 2 mass closure error = ${deltaMass} kg/kmol (Reactants: ${reactantsMass}, Products: ${productsMass})`
    );
  });

  await t.test('Reaction 2 Standard reaction enthalpy at 298.15 K: ΔH_rxn2° = -49.26 kJ/mol CO2', () => {
    const stoich2 = {
      CO2: -1.0,
      H2: -3.0,
      CH3OH: +1.0,
      H2O: +1.0
    };
    const dH_rxn2 = thermo.standardReactionEnthalpy(stoich2);
    // NIST SRD 69: ΔHf°(CH3OH) + ΔHf°(H2O) - ΔHf°(CO2) = -200.94 + (-241.826) - (-393.51) = -49.256 kJ/mol
    assert.ok(
      Math.abs(dH_rxn2 - (-49.26)) < 0.05,
      `Expected Methanol Rxn 2 dH_rxn° to be -49.26 ± 0.05 kJ/mol, got ${dH_rxn2.toFixed(4)} kJ/mol`
    );
  });
});
