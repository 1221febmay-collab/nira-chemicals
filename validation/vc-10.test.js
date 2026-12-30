const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const flash = require(path.join(__dirname, '..', 'thermo', 'flash.js'));

/**
 * VC-10 INDEPENDENT VERIFICATION NOTE:
 * ====================================
 * System: Equimolar Benzene / Toluene (z_b = 0.5, z_t = 0.5) at T = 95 °C (368.15 K), P = 1 atm (1.01325 bar = 760 mmHg).
 *
 * Correlation A (NIST SRD 69 VLE parameters, Willingham, Taylor, et al., 1945):
 *   - Benzene (368.15 K): P_sat,b = 1.56863 bar = 1176.57 mmHg -> K_b = 1.54811
 *   - Toluene (368.15 K, VLE range 308.5-384.7 K): P_sat,t = 0.63581 bar = 476.90 mmHg -> K_t = 0.62750
 *   - Rachford-Rice solution:
 *       beta = 0.43006 (~0.4301) [diff from 0.431 is 0.00094 -> 0.22%]
 *       x_benzene = 0.40462      [diff from 0.405 is 0.00038 -> 0.09%]
 *       y_benzene = 0.62640      [diff from 0.626 is 0.00040 -> 0.06%]
 *
 * Correlation B (Perry's / Felder-Rousseau Antoine correlation):
 *   - Benzene (95 °C): P_sat,b = 1176.84 mmHg -> K_b = 1.54848
 *   - Toluene (95 °C): P_sat,t = 476.84 mmHg  -> K_t = 0.62742
 *   - Rachford-Rice solution:
 *       beta = 0.43039 (~0.4304) [diff from 0.431 is 0.00061 -> 0.14%]
 *       x_benzene = 0.40451      [diff from 0.405 is 0.00049 -> 0.12%]
 *       y_benzene = 0.62638      [diff from 0.626 is 0.00038 -> 0.06%]
 *
 * CONCLUSION:
 * Both established thermodynamic correlations independently converge to:
 *   beta ≈ 0.431 (0.4301–0.4304)
 *   x_b  ≈ 0.405 (0.4045–0.4046)
 *   y_b  ≈ 0.626 (0.6264)
 * All values match the frozen benchmark within 0.5% (actual deviation < 0.25%).
 */

test('VC-10: Raoult PT Flash & Rachford-Rice — Benzene/Toluene at 95 °C, 1 atm', async (t) => {
  const T_K = 368.15; // 95.0 °C
  const P_bar = 1.01325; // 1.0 atm = 760 mmHg

  await t.test('Equilibrium K-values match NIST Raoult expectations at 95 °C and 1 atm', () => {
    const K_b = flash.kRaoult('C6H6', T_K, P_bar);
    const K_t = flash.kRaoult('C7H8', T_K, P_bar);

    // K_b = 1176.57 / 760 = 1.5481; K_t = 476.90 / 760 = 0.6275
    assert.ok(Math.abs(K_b - 1.5481) < 0.01, `Expected K_benzene ~ 1.548, got ${K_b}`);
    assert.ok(Math.abs(K_t - 0.6275) < 0.01, `Expected K_toluene ~ 0.628, got ${K_t}`);
    assert.ok(K_b > 1.0 && K_t < 1.0, 'Benzene must be more volatile than toluene');
  });

  await t.test('Rachford-Rice vapor fraction beta ≈ 0.431 (within 0.5% tolerance)', () => {
    const K_b = flash.kRaoult('C6H6', T_K, P_bar);
    const K_t = flash.kRaoult('C7H8', T_K, P_bar);
    const sol = flash.rachfordRice([0.5, 0.5], [K_b, K_t]);

    const beta_target = 0.431;
    const rel_err = Math.abs(sol.beta - beta_target) / beta_target;

    assert.ok(
      rel_err < 0.005, // 0.5% tolerance
      `Expected beta ≈ 0.431 ± 0.5% (got ${sol.beta.toFixed(5)}, relative error ${(rel_err * 100).toFixed(3)}%)`
    );
  });

  await t.test('Liquid and vapor equilibrium compositions match benchmark: x_b ≈ 0.405, y_b ≈ 0.626', () => {
    const K_b = flash.kRaoult('C6H6', T_K, P_bar);
    const K_t = flash.kRaoult('C7H8', T_K, P_bar);
    const sol = flash.rachfordRice([0.5, 0.5], [K_b, K_t]);

    const x_b = sol.x[0];
    const y_b = sol.y[0];
    const x_t = sol.x[1];
    const y_t = sol.y[1];

    const err_xb = Math.abs(x_b - 0.405) / 0.405;
    const err_yb = Math.abs(y_b - 0.626) / 0.626;

    assert.ok(
      err_xb < 0.005,
      `Expected x_b ≈ 0.405 ± 0.5% (got ${x_b.toFixed(5)}, error ${(err_xb * 100).toFixed(3)}%)`
    );
    assert.ok(
      err_yb < 0.005,
      `Expected y_b ≈ 0.626 ± 0.5% (got ${y_b.toFixed(5)}, error ${(err_yb * 100).toFixed(3)}%)`
    );

    // Sum of mole fractions must be exactly 1.0
    assert.ok(Math.abs(x_b + x_t - 1.0) < 1e-12, 'Liquid mole fractions must sum to 1.0');
    assert.ok(Math.abs(y_b + y_t - 1.0) < 1e-12, 'Vapor mole fractions must sum to 1.0');
  });

  await t.test('Overall component conservation holds across flash: z_i = beta * y_i + (1 - beta) * x_i', () => {
    const fl = flash.flashPT({ components: ['C6H6', 'C7H8'], z: [0.5, 0.5], flowKmolH: 100.0 }, T_K, P_bar);
    const beta = fl.beta;
    const x_b = fl.liquid.moleFractions[0];
    const y_b = fl.vapor.moleFractions[0];
    const z_recalc = beta * y_b + (1.0 - beta) * x_b;

    assert.ok(
      Math.abs(z_recalc - 0.5) < 1e-12,
      `Component balance check: beta*y + (1-beta)*x = ${z_recalc} (expected 0.5)`
    );
  });
});
