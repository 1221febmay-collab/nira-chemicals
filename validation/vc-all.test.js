/**
 * NIRA Chemicals V10 — Thermodynamic & Stoichiometric Validation Suite (VC-01 ... VC-19)
 * File: validation/vc-all.test.js
 *
 * Tier 1 Tests (Components & Ideal Gas):
 *   - VC-01: Water Antoine at 25 °C -> 23.66–23.76 mmHg
 *   - VC-02: Methanol Antoine at 25 °C -> 127.1 mmHg
 *   - VC-03: Nitrogen Cp at 300 K -> 1.039 kJ/(kg·K)
 *   - VC-04: Haber-Bosch Ammonia stoichiometry & dH_rxn° (-91.88 kJ/mol N2)
 *   - VC-05: Methanol dual-reaction stoichiometry & dH_rxn° (-90.41 & -49.26 kJ/mol)
 *
 * Tier 2 Tests (VLE Flash, Rachford-Rice, Separation & Recycle):
 *   - VC-10: Benzene/Toluene PT flash at 95 °C, 1 atm -> beta ≈ 0.431, y_b ≈ 0.626, x_b ≈ 0.405
 *   - VC-11: Splitter overall material balance (hand-checkable molar and mass numbers)
 *   - VC-12: Recycle + purge inert steady state -> loop inert 40.0%
 *   - VC-13: Zero-purge + inerts rejection behavioral test (S2B1-FIX rule)
 *
 * Tier 3 Tests (Real-Fluid Equations of State — Peng-Robinson PR-76, Activity Models & Equilibrium):
 *   - VC-14: Pure Peng-Robinson EOS (Cardano cubic solver, root ordering, fugacity, round-trip)
 *   - VC-15: Pure Peng-Robinson fugacity & H/S departure functions (residual closure, limits)
 *   - VC-16: Peng-Robinson mixture rules & mixture fugacity coefficients (vdW mixing, m-gas)
 *   - VC-17: Peng-Robinson PT-flash & VLE phase equilibrium (successive substitution, Wilson K)
 *   - VC-18: Liquid-phase activity coefficient models (Wilson & NRTL, Gibbs-Duhem, infinite dilution)
 *   - VC-19: Chemical reaction equilibrium (m-gas pilot, PR fugacity-corrected nested solver)
 */

// Tier 1
require('./vc-01.test.js');
require('./vc-02.test.js');
require('./vc-03.test.js');
require('./vc-04.test.js');
require('./vc-05.test.js');

// Tier 2
require('./vc-10.test.js');
require('./vc-11.test.js');
require('./vc-12.test.js');
require('./vc-13.test.js');

// Tier 3
require('./vc-14.test.js');
require('./vc-15.test.js');
require('./vc-16.test.js');
require('./vc-17.test.js');
require('./vc-18.test.js');
require('./vc-19.test.js');
