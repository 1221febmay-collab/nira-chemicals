/**
 * NIRA Chemicals V10 — Binary Shortcut Distillation (FUG)
 * File: thermo/fug.js
 *
 * WHAT THIS IS
 *   Fenske-Underwood-Gilliland shortcut sizing for a BINARY column
 *   separating a light key (LK) from a heavy key (HK):
 *     - distillate/bottoms flows D, B from overall + LK balances
 *     - N_min  (Fenske, total reflux)
 *     - R_min  (Underwood, binary form, general q in [0, 1])
 *     - N      (Gilliland via the Eduljee correlation) at a chosen
 *              actual reflux ratio R or factor R/R_min
 *     - feed stage (Kirkbride correlation)
 *
 * LABEL (exported verbatim, shown wherever results are displayed)
 *   'SHORTCUT (FUG) — CONSTANT alpha & CMO; RIGOROUS MESH NOT MODELED'
 *
 * ASSUMPTIONS — THE WHOLE MODEL, NOTHING HIDDEN
 *   - Constant relative volatility alpha (LK/HK) through the column.
 *     Alpha is USER-SUPPLIED, or derived at one bubble point from
 *     on-disk CH3OH-H2O VLE via alphaFromVle() below. It is never
 *     invented and never fitted here.
 *   - Constant molal overflow (CMO): equal molar latent heats,
 *     adiabatic column, negligible sensible-heat effects.
 *   - Theoretical stages; tray efficiency is NOT modeled.
 *   - Rigorous MESH (material/equilibrium/summation/heat) stage-by-
 *     stage calculation is NOT modeled. No temperature/composition
 *     profile is returned because this method does not compute one.
 *
 * CONVENTIONS (fixed here, stated in every result)
 *   - Stage count N INCLUDES the reboiler as one theoretical stage
 *     and EXCLUDES a total condenser (standard Fenske convention).
 *   - Feed stage is numbered FROM THE TOP (stage 1 = top tray
 *     below the total condenser). Kirkbride splits N into N_R
 *     stages above the feed stage and N_S stages at/below it
 *     (reboiler included in N_S), N_R + N_S = N; the reported
 *     integer feed stage is round(N_R) + 1, clamped to [1, ceil(N)].
 *   - Compositions zF, xD, xB are LIGHT-KEY mole fractions in feed,
 *     distillate and bottoms. Flows are molar (any consistent
 *     mol/time unit; D and B come back in the same unit).
 *   - q = liquid fraction of feed after flashing to column
 *     conditions, restricted to [0, 1] (0 = saturated vapor feed,
 *     1 = saturated liquid feed). Subcooled-liquid (q > 1) and
 *     superheated-vapor (q < 0) feeds are REFUSED, not extrapolated.
 *
 * EQUATIONS
 *   D = F (zF - xB)/(xD - xB);            B = F - D
 *   N_min = ln[(xD/(1-xD)) ((1-xB)/xB)] / ln(alpha)          (Fenske)
 *   Underwood theta: alpha zF/(alpha - theta) + (1-zF)/(1 - theta)
 *                    = 1 - q,  theta bracketed in (1, alpha), bisection
 *   R_min + 1 = alpha xD/(alpha - theta) + (1-xD)/(1 - theta)
 *   Gilliland/Eduljee: X = (R - R_min)/(R + 1);
 *     Y = (N - N_min)/(N + 1) = 0.75 [1 - X^0.5668]
 *   Kirkbride: N_R/N_S = [(B/D) ((1-zF)/zF) (xB/(1-xD))^2]^0.206
 *
 * DUTIES — ONLY WITH SOURCED LATENT HEATS
 *   Pass components: { light: 'CH3OH', heavy: 'H2O' } and, when
 *   BOTH records carry sourced delta_hvap at their normal boiling
 *   points in thermo/components.json (added 24 Dec 2026: CH3OH
 *   35.21 kJ/mol at 337.7 K, Majer & Svoboda 1985 / NIST SRD 69;
 *   H2O 40.65 kJ/mol at 373.15 K, IAPWS-95 / NISTIR 5078), duties
 *   are reported under CMO: Q_cond = (R+1) D lambda_D and
 *   Q_reb = [(R+1) D - (1-q) F] lambda_B, lambda composition-
 *   weighted at distillate/bottoms, dHvap at Tb, NO sensible-heat
 *   correction — SHORTCUT estimate, labelled as such. Without
 *   components, or if either latent heat is missing, duties stay
 *   omitted with the omission disclosed; lambda is never invented.
 *
 * API
 *   shortcutDistillation({ feedFlow, zF, xD, xB, alpha,
 *                          refluxRatio | refluxFactor, q = 1 })
 *     Exactly ONE of refluxRatio (actual R) / refluxFactor (R/R_min)
 *     must be given. R <= R_min is refused with a plain error (the
 *     separation is infeasible at or below minimum reflux).
 *     -> { label, feedFlow, distillateFlow, bottomsFlow, zF, xD, xB,
 *          alpha, q, theta, Nmin, Rmin, refluxRatio, refluxFactor,
 *          N, stagesCeil, feedStageFromTop, rectifyingStages,
 *          strippingStages, conventions, warnings[] }
 *     Throws TypeError on malformed/invalid specification.
 *   alphaFromVle(xMeoh, P_bar, model = 'nrtl')
 *     Relative volatility of CH3OH over H2O at the bubble point of
 *     liquid composition xMeoh, from thermo/vle.js bubbleT():
 *       alpha = (gammaMeoh P_sat,MeOH)/(gammaWater P_sat,H2O) at T_bub
 *     Interior compositions only (0 < xMeoh < 1): at a pure endpoint
 *     the absent component's gamma is null in vle.js and alpha is
 *     undefined, so endpoints are refused. VLE warnings (Antoine
 *     extrapolation disclosure etc.) are carried through verbatim.
 *     -> { alpha, xMeoh, P_bar, model, T_K, label, vleLabel, warnings[] }
 *
 * Loading: house UMD pattern (cf. thermo/vle.js). Node requires
 * ./vle.js + ./ideal.js; browser exposes window.NiraThermoFUG and
 * reads window.NiraThermoVLE / window.NiraThermoIdeal lazily, so
 * the pure FUG calculation works even if loaded before vle.js —
 * only alphaFromVle() needs them, and it says so plainly if absent.
 * Panel wiring should load this file after thermo/vle.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./vle.js'), require('./ideal.js'));
  } else {
    root.NiraThermoFUG = factory(root.NiraThermoVLE, root.NiraThermoIdeal, root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this,
function (vle, ideal, root) {
  'use strict';

  const LABEL = 'SHORTCUT (FUG) — CONSTANT alpha & CMO; RIGOROUS MESH NOT MODELED';
  const CONVENTIONS = 'Stages include reboiler, exclude total condenser; '
    + 'feed stage numbered from top; compositions are light-key mole fractions.';

  function finite(name, v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new TypeError('[thermo/fug] ' + name + ' must be a finite number, got '
        + JSON.stringify(v) + '.');
    }
    return v;
  }

  function shortcutDistillation(input) {
    if (!input || typeof input !== 'object') {
      throw new TypeError('[thermo/fug] shortcutDistillation requires an input object '
        + '{feedFlow, zF, xD, xB, alpha, refluxRatio|refluxFactor, q}.');
    }
    const F = finite('feedFlow', input.feedFlow);
    const zF = finite('zF', input.zF);
    const xD = finite('xD', input.xD);
    const xB = finite('xB', input.xB);
    const alpha = finite('alpha', input.alpha);
    const q = input.q === undefined ? 1 : finite('q', input.q);
    const hasR = input.refluxRatio !== undefined;
    const hasFactor = input.refluxFactor !== undefined;
    if (hasR === hasFactor) {
      throw new TypeError('[thermo/fug] Give exactly one of refluxRatio (actual R) '
        + 'or refluxFactor (R/R_min).');
    }
    if (!(F > 0)) {
      throw new TypeError('[thermo/fug] feedFlow must be > 0, got ' + F + '.');
    }
    if (!(xB > 0 && xB < zF && zF < xD && xD < 1)) {
      throw new TypeError('[thermo/fug] Compositions must satisfy 0 < xB < zF < xD < 1 '
        + '(light-key mole fractions), got xB=' + xB + ', zF=' + zF + ', xD=' + xD + '.');
    }
    if (!(alpha > 1)) {
      throw new TypeError('[thermo/fug] alpha (relative volatility, light/heavy) must be > 1, got '
        + alpha + '. At alpha <= 1 the light key is not more volatile and this '
        + 'separation cannot be sized by FUG.');
    }
    if (!(q >= 0 && q <= 1)) {
      throw new TypeError('[thermo/fug] q must lie in [0, 1] (0 = saturated vapor feed, '
        + '1 = saturated liquid feed), got ' + q + '. Subcooled/superheated feeds '
        + '(q outside [0, 1]) are not modeled.');
    }

    // Overall + light-key balances.
    const D = F * (zF - xB) / (xD - xB);
    const B = F - D;

    // Fenske minimum stages (total reflux).
    const Nmin = Math.log((xD / (1 - xD)) * ((1 - xB) / xB)) / Math.log(alpha);

    // Underwood theta, bracketed in (1, alpha). f(theta) is strictly
    // decreasing on the bracket (both terms fall as theta rises),
    // f -> +inf at theta -> 1+ ... sign check: term (1-zF)/(1-theta)
    // -> -inf at 1+, alpha zF/(alpha-theta) -> +inf at alpha-.
    // So f(1+) = -inf, f(alpha-) = +inf: increasing overall; bisect
    // on sign directly with interior epsilon offsets.
    const f = (th) => alpha * zF / (alpha - th) + (1 - zF) / (1 - th) - (1 - q);
    let lo = 1 + 1e-12;
    let hi = alpha - 1e-12;
    if (!(f(lo) < 0 && f(hi) > 0)) {
      throw new RangeError('[thermo/fug] Underwood theta root is not bracketed in (1, alpha) '
        + 'for alpha=' + alpha + ', zF=' + zF + ', q=' + q + '; refusing rather than guessing.');
    }
    for (let i = 0; i < 200 && hi - lo > 1e-13; i++) {
      const mid = 0.5 * (lo + hi);
      if (f(mid) > 0) hi = mid; else lo = mid;
    }
    const theta = 0.5 * (lo + hi);
    const Rmin = alpha * xD / (alpha - theta) + (1 - xD) / (1 - theta) - 1;
    if (!(Rmin > 0)) {
      throw new RangeError('[thermo/fug] Underwood R_min computed as ' + Rmin
        + ' (not positive) for this specification; refusing rather than returning it.');
    }

    // Actual reflux: user R or factor, feasibility enforced.
    let R;
    let factor;
    if (hasFactor) {
      factor = finite('refluxFactor', input.refluxFactor);
      if (!(factor > 1)) {
        throw new TypeError('[thermo/fug] refluxFactor (R/R_min) must be > 1, got ' + factor
          + '. At or below minimum reflux the specified separation needs infinite stages.');
      }
      R = factor * Rmin;
    } else {
      R = finite('refluxRatio', input.refluxRatio);
      if (!(R > Rmin)) {
        throw new TypeError('[thermo/fug] refluxRatio R=' + R + ' must exceed R_min=' + Rmin
          + ' for this specification. At or below minimum reflux the specified '
          + 'separation needs infinite stages.');
      }
      factor = R / Rmin;
    }

    // Gilliland via Eduljee correlation.
    const X = (R - Rmin) / (R + 1);
    const Y = 0.75 * (1 - Math.pow(X, 0.5668));
    const N = (Nmin + Y) / (1 - Y);

    // Kirkbride feed-stage split.
    const ratio = Math.pow((B / D) * ((1 - zF) / zF) * Math.pow(xB / (1 - xD), 2), 0.206);
    const Nr = N * ratio / (1 + ratio);
    const Ns = N - Nr;
    const stagesCeil = Math.ceil(N);
    const feedStage = Math.min(stagesCeil, Math.max(1, Math.round(Nr) + 1));

    // Duties only when caller names the components AND both carry
    // sourced delta_hvap (see header). Flows are molar per unit
    // time, so duties are kJ per same unit time.
    let duties = null;
    let dutyWarning = 'Condenser/reboiler duties are not reported: no latent-heat data '
      + 'exists in thermo/components.json and none was invented.';
    if (input.components !== undefined) {
      const lk = input.components && input.components.light;
      const hk = input.components && input.components.heavy;
      if (!lk || !hk) {
        throw new TypeError('[thermo/fug] components must be {light, heavy} component keys.');
      }
      const idealMod = ideal || (root && root.NiraThermoIdeal);
      const recL = idealMod && idealMod.getComponent(lk);
      const recH = idealMod && idealMod.getComponent(hk);
      const lamL = recL && recL.delta_hvap && +recL.delta_hvap.value_kj_mol;
      const lamH = recH && recH.delta_hvap && +recH.delta_hvap.value_kj_mol;
      if (Number.isFinite(lamL) && lamL > 0 && Number.isFinite(lamH) && lamH > 0) {
        const lambdaD = xD * lamL + (1 - xD) * lamH;
        const lambdaB = xB * lamL + (1 - xB) * lamH;
        const vaporTop = (R + 1) * D;
        const vaporBottom = vaporTop - (1 - q) * F;
        duties = {
          condenserDuty: vaporTop * lambdaD,
          reboilerDuty: vaporBottom * lambdaB,
          units: 'kJ per unit time (feedFlow molar unit per unit time)',
          lambdaDistillate_kj_mol: lambdaD,
          lambdaBottoms_kj_mol: lambdaB,
          basis: 'SHORTCUT: CMO, dHvap at normal boiling point, composition-weighted, '
            + 'no sensible-heat correction; ' + lk + ' ' + lamL + ' kJ/mol, '
            + hk + ' ' + lamH + ' kJ/mol (sourced in thermo/components.json).'
        };
        dutyWarning = 'Duties are SHORTCUT estimates: CMO with dHvap at the normal '
          + 'boiling points, no sensible-heat correction.';
      } else {
        dutyWarning = 'Condenser/reboiler duties are not reported: sourced latent-heat '
          + 'data is missing for ' + (!Number.isFinite(lamL) ? lk : hk)
          + ' in thermo/components.json and none was invented.';
      }
    }

    return {
      label: LABEL,
      feedFlow: F,
      distillateFlow: D,
      bottomsFlow: B,
      zF: zF, xD: xD, xB: xB,
      alpha: alpha,
      q: q,
      theta: theta,
      Nmin: Nmin,
      Rmin: Rmin,
      refluxRatio: R,
      refluxFactor: factor,
      N: N,
      stagesCeil: stagesCeil,
      feedStageFromTop: feedStage,
      rectifyingStages: Nr,
      strippingStages: Ns,
      conventions: CONVENTIONS,
      duties: duties,
      warnings: [
        'Constant relative volatility and constant molal overflow assumed; '
          + 'alpha and compositions do not vary stage to stage in this method.',
        'Theoretical stages only — tray efficiency, pressure drop, hydraulics '
          + 'and rigorous MESH calculation are not modeled.',
        dutyWarning
      ]
    };
  }

  function alphaFromVle(xMeoh, P_bar, model, system) {
    const vleMod = vle || (root && root.NiraThermoVLE);
    const idealMod = ideal || (root && root.NiraThermoIdeal);
    if (!vleMod || typeof vleMod.bubbleT !== 'function'
        || !idealMod || typeof idealMod.psatAntoine !== 'function') {
      throw new Error('[thermo/fug] alphaFromVle needs thermo/vle.js (NiraThermoVLE) and '
        + 'thermo/ideal.js (NiraThermoIdeal) loaded before it.');
    }
    if (typeof xMeoh !== 'number' || !Number.isFinite(xMeoh) || xMeoh <= 0 || xMeoh >= 1) {
      throw new TypeError('[thermo/fug] alphaFromVle xMeoh must lie strictly inside (0, 1), got '
        + JSON.stringify(xMeoh) + '. At a pure endpoint relative volatility is '
        + 'undefined (absent-component gamma is null in thermo/vle.js).');
    }
    const bub = vleMod.bubbleT(xMeoh, P_bar, model, system);
    const light = bub.system === 'C2H5OH-H2O' ? 'C2H5OH' : 'CH3OH';
    const alpha = ((bub.gammaLight !== undefined ? bub.gammaLight : bub.gammaMeoh)
        * idealMod.psatAntoine(light, bub.T_K, 'bar'))
      / (bub.gammaWater * idealMod.psatAntoine('H2O', bub.T_K, 'bar'));
    return {
      alpha: alpha,
      system: bub.system || 'CH3OH-H2O',
      x: bub.x !== undefined ? bub.x : bub.xMeoh,
      xMeoh: bub.xMeoh,
      P_bar: bub.P_bar,
      model: bub.model,
      T_K: bub.T_K,
      label: LABEL,
      vleLabel: bub.label,
      warnings: bub.warnings.concat([
        'Alpha is the value at this single bubble point; FUG then holds it '
          + 'constant through the whole column (shortcut assumption).'
      ])
    };
  }

  return Object.freeze({
    LABEL: LABEL,
    CONVENTIONS: CONVENTIONS,
    shortcutDistillation: shortcutDistillation,
    alphaFromVle: alphaFromVle
  });
});
