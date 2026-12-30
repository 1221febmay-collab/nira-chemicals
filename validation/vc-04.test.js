const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const thermo = require(path.join(__dirname, '..', 'thermo', 'ideal.js'));

test('VC-04: Stoichiometric & Thermochemical Closure — Haber-Bosch Ammonia Synthesis', async (t) => {
  // Reaction: N2(g) + 3 H2(g) <=> 2 NH3(g)
  const compN2 = thermo.getComponent('N2');
  const compH2 = thermo.getComponent('H2');
  const compNH3 = thermo.getComponent('NH3');

  await t.test('Molecular weight atomic closure: MW_N2 + 3 * MW_H2 = 2 * MW_NH3', () => {
    const reactantsMass = compN2.mw + 3.0 * compH2.mw;
    const productsMass = 2.0 * compNH3.mw;
    const deltaMass = Math.abs(reactantsMass - productsMass);

    assert.ok(
      deltaMass < 1e-4,
      `Stoichiometric mass balance error = ${deltaMass} kg/kmol (Reactants: ${reactantsMass}, Products: ${productsMass})`
    );
  });

  await t.test('Standard reaction enthalpy at 298.15 K: ΔH_rxn° = -91.88 kJ/mol N2 reacted', () => {
    const stoich = {
      N2: -1.0,
      H2: -3.0,
      NH3: +2.0
    };
    const dH_rxn = thermo.standardReactionEnthalpy(stoich);
    // NIST SRD 69: ΔHf°(NH3, g) = -45.94 kJ/mol -> 2 * (-45.94) = -91.88 kJ/mol N2
    assert.ok(
      Math.abs(dH_rxn - (-91.88)) < 0.05,
      `Expected Haber-Bosch dH_rxn° to be -91.88 ± 0.05 kJ/mol N2, got ${dH_rxn.toFixed(4)} kJ/mol`
    );
  });

  await t.test('Per-mole-product basis: ΔH_rxn° per mol NH3 formed = -45.94 kJ/mol', () => {
    const stoich = {
      N2: -0.5,
      H2: -1.5,
      NH3: +1.0
    };
    const dH_per_nh3 = thermo.standardReactionEnthalpy(stoich);
    assert.ok(
      Math.abs(dH_per_nh3 - (-45.94)) < 0.05,
      `Expected dH_rxn° per mol NH3 to be -45.94 kJ/mol, got ${dH_per_nh3.toFixed(4)}`
    );
  });
});
