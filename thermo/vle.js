/**
 * NIRA Chemicals V10 — Binary VLE Diagram Generator (CH3OH–H2O)
 * File: thermo/vle.js
 *
 * WHAT THIS IS
 *   Bubble-temperature / equilibrium-curve backend for the binary
 *   methanol–water system at a specified pressure: T-xy and xy
 *   points via the gamma-phi approach with an IDEAL vapor phase:
 *       y_i * P = x_i * gamma_i(x, T) * P_sat,i(T)
 *   Bubble T solves sum_i x_i*gamma_i*P_sat,i(T) = P by bisection.
 *
 * LABEL (exported verbatim, shown wherever results are displayed)
 *   'GAMMA-PHI (IDEAL VAPOR) — VALIDATED RANGE ONLY'
 *
 * PARAMETER PROVENANCE (exactly as stored on disk, verified 24 Dec 2026)
 *   Activity coefficients — thermo/activity.js, both models exist
 *   for CH3OH–H2O with regressed range T in [337.8, 373.2] K:
 *     NRTL:   b_12=-109.91 K, b_21=479.26 K, alpha=0.2994.
 *             Source: 'Kurihara, K. et al., J. Chem. Eng. Data 1995,
 *             40(3), 679–684; DECHEMA VLE Vol. I, Part 1a'.
 *             Note on disk: 'Regressed from isobaric VLE at 101.3 kPa'.
 *     Wilson: delta_lambda_12=1923.4 J/mol, delta_lambda_21=532.6
 *             J/mol, V1=4.073e-5, V2=1.807e-5 m3/mol.
 *             Source: 'Gmehling, J. et al., Vapor-Liquid Equilibrium
 *             Data Collection, DECHEMA, Vol. I, Part 1a (1977)'.
 *             Wilson limitation (activity.js, Michelsen): Wilson
 *             cannot represent liquid-liquid splitting; single
 *             liquid phase VLE only. CH3OH–H2O is fully miscible,
 *             but the limitation is disclosed in every Wilson result.
 *   Vapor pressures — thermo/ideal.js psatAntoine() reading
 *   thermo/components.json (log10(P_bar) = A - B/(T_K + C)):
 *     CH3OH: A=5.20409, B=1581.341, C=-33.5, stated range
 *            [288.1, 356.83] K (Ambrose & Sprake 1970 / NIST SRD 69).
 *     H2O:   A=5.40221, B=1838.675, C=-31.737, stated range
 *            [273.15, 303.15] K (Bridgeman & Aldrich 1964 / NIST
 *            SRD 69) — an AMBIENT-temperature fit.
 *
 * HONESTY BOUNDARY — READ BEFORE WIRING ANY UI
 *   Interior (mixture) bubble points are solved ONLY inside the
 *   activity models' regressed window [337.8, 373.2] K. If the
 *   bubble temperature would fall outside that window, bubbleT
 *   throws a RangeError naming the limit — no extrapolated mixture
 *   numbers are ever returned.
 *   PROCESS-RANGE ANTOINE (added 24 Dec 2026, sourced): H2O now
 *   also carries Bridgeman & Aldrich 1964 / NIST SRD 69 sets for
 *   304-333, 334-363 and 344-373 K, and CH3OH an Ambrose, Sprake
 *   et al. 1975 set for 353.5-512.63 K, in components.json
 *   `antoine_process`; ideal.selectAntoine picks the set covering
 *   T. The ambient H2O fit (273.15-303.15 K) is preserved for
 *   ambient evaluations. Pure water now boils at 373.15 K at
 *   1.01325 bar (was 372.45 K from ambient extrapolation, ~2.7%
 *   P_sat bias). Warnings still fire for any evaluation truly
 *   outside every stored set's stated range.
 *   Pure endpoints (x=0 or x=1) are Antoine inversions only
 *   (gamma = 1 exactly; no activity model is invoked, so the
 *   activity window does not apply) and carry the same warnings.
 *
 * API
 *   bubbleT(xMeoh, P_bar, model='nrtl')
 *     -> { xMeoh, P_bar, model, T_K, yMeoh, gammaMeoh, gammaWater,
 *          residual_bar, label, warnings[] }
 *     gamma of the ABSENT component at a pure endpoint is null
 *     (not applicable — never a fabricated number).
 *     Throws TypeError on invalid x/P/model; RangeError when the
 *     mixture bubble T lies outside [337.8, 373.2] K.
 *   vleCurve(P_bar, model='nrtl', points=21)
 *     -> { P_bar, model, label, points: [{x, T_K, y}...],
 *          azeotrope: x|null, warnings[] }
 *     x spans [0,1] inclusive; endpoints are the pure Antoine
 *     boiling points at P. Azeotrope is DETECTED from the computed
 *     sign of (y - x) on interior points (linear interpolation on
 *     a sign change), never hard-coded; null when no sign change.
 *     A RangeError from any interior point propagates with its x.
 *   boilingTAntoine(comp, P_bar) -> pure boiling T_K by Antoine
 *     inversion (comp 'CH3OH' | 'H2O'), with warnings via
 *     antoineWarnings(comp, T_K).
 *
 * Loading: house UMD pattern (cf. thermo/flash.js). Node requires
 * ./ideal.js + ./activity.js; browser expects window.NiraThermoIdeal
 * and window.NiraThermoActivity loaded BEFORE this file, exposes
 * window.NiraThermoVLE. NOTE: index.html does not load activity.js
 * yet — panel wiring must add it (and this file) after ideal.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./ideal.js'), require('./activity.js'));
  } else {
    root.NiraThermoVLE = factory(root.NiraThermoIdeal, root.NiraThermoActivity);
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this,
function (ideal, activity) {
  'use strict';

  if (!ideal || typeof ideal.psatAntoine !== 'function') {
    throw new Error('[thermo/vle] thermo/ideal.js (NiraThermoIdeal) must be loaded before thermo/vle.js.');
  }
  if (!activity || typeof activity.activityNRTL !== 'function'
      || typeof activity.activityWilson !== 'function') {
    throw new Error('[thermo/vle] thermo/activity.js (NiraThermoActivity) must be loaded before thermo/vle.js.');
  }

  const LABEL = 'GAMMA-PHI (IDEAL VAPOR) — VALIDATED RANGE ONLY';
  const MODELS = ['nrtl', 'wilson'];
  // Binary systems on disk. Default CH3OH-H2O is unchanged (vc-48).
  // C2H5OH-H2O (added 24 Dec 2026): NRTL only — no Wilson record
  // exists for ethanol-water, so model 'wilson' is refused for it
  // rather than substituted. Ethanol Antoine (Ambrose & Sprake 1970
  // / NIST SRD 69) stated range [292.77, 366.63] K covers the
  // azeotrope and pure-ethanol boiling point at 1 atm.
  const SYSTEMS = {
    'CH3OH-H2O': { light: 'CH3OH', heavy: 'H2O', models: ['nrtl', 'wilson'] },
    'C2H5OH-H2O': { light: 'C2H5OH', heavy: 'H2O', models: ['nrtl'] }
  };
  function checkSystem(system) {
    const key = String(system === undefined ? 'CH3OH-H2O' : system).trim().toUpperCase();
    if (!SYSTEMS[key]) {
      throw new TypeError('[thermo/vle] system must be one of '
        + Object.keys(SYSTEMS).join(', ') + ', got ' + JSON.stringify(system) + '.');
    }
    return key;
  }

  function checkModel(model, system) {
    const m = String(model === undefined ? 'nrtl' : model).trim().toLowerCase();
    if (MODELS.indexOf(m) === -1) {
      throw new TypeError('[thermo/vle] model must be "nrtl" or "wilson" '
        + '(both exist on disk for CH3OH-H2O), got ' + JSON.stringify(model) + '.');
    }
    const sys = SYSTEMS[system || 'CH3OH-H2O'];
    if (sys.models.indexOf(m) === -1) {
      throw new TypeError('[thermo/vle] model "' + m + '" has no parameter record on disk for '
        + (system || 'CH3OH-H2O') + ' (available: ' + sys.models.join(', ')
        + '); refusing to substitute another model.');
    }
    return m;
  }
  function checkX(xMeoh) {
    if (!Number.isFinite(+xMeoh) || +xMeoh < 0 || +xMeoh > 1) {
      throw new TypeError('[thermo/vle] xMeoh must be a finite mole fraction in [0, 1], got '
        + JSON.stringify(xMeoh) + '.');
    }
    return +xMeoh;
  }
  function checkP(P_bar) {
    if (!Number.isFinite(+P_bar) || +P_bar <= 0) {
      throw new TypeError('[thermo/vle] P_bar must be a positive finite pressure in bar, got '
        + JSON.stringify(P_bar) + '.');
    }
    return +P_bar;
  }

  // Regressed activity window, read from the parameter record itself
  // (never hard-coded here): get*Params without T returns the record.
  function activityRecord(model, system) {
    const sys = SYSTEMS[system || 'CH3OH-H2O'];
    return model === 'nrtl'
      ? activity.getNRTLParams(sys.light, sys.heavy)
      : activity.getWilsonParams(sys.light, sys.heavy);
  }

  function gammas(x, T_K, model, system) {
    const sys = SYSTEMS[system || 'CH3OH-H2O'];
    const g = model === 'nrtl'
      ? activity.activityNRTL([x, 1 - x], activity.getNRTLParams(sys.light, sys.heavy, T_K))
      : activity.activityWilson([x, 1 - x], activity.getWilsonParams(sys.light, sys.heavy, T_K));
    return g.gamma; // [gammaLight, gammaWater]
  }

  // Disclose every Antoine evaluation outside its stated range in
  // components.json. Returns [] when T is inside the stated range.
  function antoineWarnings(comp, T_K) {
    const rec = ideal.getComponent(comp);
    const ant = (typeof ideal.selectAntoine === 'function')
      ? ideal.selectAntoine(rec, T_K) : (rec && rec.antoine);
    if (!ant || !Number.isFinite(+ant.T_min_K) || !Number.isFinite(+ant.T_max_K)) return [];
    if (T_K >= +ant.T_min_K && T_K <= +ant.T_max_K) return [];
    const side = T_K > +ant.T_max_K
      ? 'above its stated T_max_K ' + ant.T_max_K + ' K'
      : 'below its stated T_min_K ' + ant.T_min_K + ' K';
    return [comp + ' Antoine P_sat evaluated at ' + T_K.toFixed(2) + ' K, ' + side
      + ' in thermo/components.json (extrapolation of the stored correlation; '
      + 'source: ' + ant.source + ').'];
  }

  function modelWarnings(model) {
    if (model !== 'wilson') return [];
    const lim = activity.LIMITATIONS && activity.LIMITATIONS.WILSON_LLE;
    return lim ? ['Wilson model limitation: ' + lim] : [];
  }

  // Pure boiling point by Antoine inversion: log10(P_bar) = A - B/(T+C)
  // => T = B/(A - log10(P_bar)) - C. Constants read from components.json
  // via ideal.getComponent; nothing hard-coded.
  function boilingTAntoine(comp, P_bar) {
    const P = checkP(P_bar);
    const key = String(comp).trim().toUpperCase();
    if (key !== 'CH3OH' && key !== 'H2O' && key !== 'C2H5OH') {
      throw new TypeError('[thermo/vle] boilingTAntoine supports CH3OH, C2H5OH and H2O only, got '
        + JSON.stringify(comp) + '.');
    }
    const rec = ideal.getComponent(key);
    const sets = (typeof ideal.antoineSets === 'function')
      ? ideal.antoineSets(rec) : [rec.antoine];
    let best = null; let bestDist = Infinity;
    sets.forEach((ant) => {
      const denom = ant.A - Math.log10(P);
      if (!(denom > 0)) return;
      const T = ant.B / denom - ant.C;
      const dist = T > +ant.T_max_K ? T - +ant.T_max_K
        : (T < +ant.T_min_K ? +ant.T_min_K - T : 0);
      if (dist < bestDist) { bestDist = dist; best = T; }
    });
    if (best === null) {
      throw new RangeError('[thermo/vle] No Antoine boiling point for ' + key
        + ' at ' + P + ' bar (A - log10(P) <= 0 for every stored set); '
        + 'pressure is outside the correlations\' reach.');
    }
    return best;
  }

  function bubbleT(xMeoh, P_bar, model, system) {
    const x = checkX(xMeoh);
    const P = checkP(P_bar);
    const sysKey = checkSystem(system);
    const sys = SYSTEMS[sysKey];
    const m = checkModel(model, sysKey);

    // Pure endpoints: Antoine inversion, gamma = 1 exactly, absent
    // component gamma is null (not applicable).
    if (x === 0 || x === 1) {
      const comp = x === 1 ? sys.light : sys.heavy;
      const T = boilingTAntoine(comp, P);
      const out = {
        system: sysKey, x: x, P_bar: P, model: m, T_K: T, y: x,
        gammaLight: x === 1 ? 1 : null,
        gammaWater: x === 0 ? 1 : null,
        residual_bar: ideal.psatAntoine(comp, T, 'bar') - P,
        label: LABEL,
        warnings: antoineWarnings(comp, T).concat(modelWarnings(m))
      };
      if (sysKey === 'CH3OH-H2O') {
        out.xMeoh = x; out.yMeoh = x;
        out.gammaMeoh = out.gammaLight;
      }
      return out;
    }

    const rec = activityRecord(m, sysKey);
    const Tlo = rec.T_min_K;
    const Thi = rec.T_max_K;
    const f = (T) => {
      const g = gammas(x, T, m, sysKey);
      return x * g[0] * ideal.psatAntoine(sys.light, T, 'bar')
        + (1 - x) * g[1] * ideal.psatAntoine(sys.heavy, T, 'bar') - P;
    };
    const flo = f(Tlo);
    const fhi = f(Thi);
    if (flo > 0) {
      throw new RangeError('[thermo/vle] Bubble temperature for x=' + x
        + ' at ' + P + ' bar (' + m + ') lies BELOW the validated activity range ['
        + Tlo + ', ' + Thi + '] K (sum x*gamma*P_sat already exceeds P at '
        + Tlo + ' K). Extrapolation refused — no number returned.');
    }
    if (fhi < 0) {
      throw new RangeError('[thermo/vle] Bubble temperature for x=' + x
        + ' at ' + P + ' bar (' + m + ') lies ABOVE the validated activity range ['
        + Tlo + ', ' + Thi + '] K (sum x*gamma*P_sat still below P at '
        + Thi + ' K). Extrapolation refused — no number returned.');
    }
    let lo = Tlo;
    let hi = Thi;
    for (let i = 0; i < 200 && hi - lo > 1e-10; i++) {
      const mid = 0.5 * (lo + hi);
      if (f(mid) > 0) hi = mid; else lo = mid;
    }
    const T = 0.5 * (lo + hi);
    const g = gammas(x, T, m, sysKey);
    const pLight = ideal.psatAntoine(sys.light, T, 'bar');
    const pWater = ideal.psatAntoine(sys.heavy, T, 'bar');
    const out = {
      system: sysKey, x: x, P_bar: P, model: m, T_K: T,
      y: x * g[0] * pLight / P,
      gammaLight: g[0], gammaWater: g[1],
      residual_bar: x * g[0] * pLight + (1 - x) * g[1] * pWater - P,
      label: LABEL,
      warnings: antoineWarnings(sys.light, T)
        .concat(antoineWarnings(sys.heavy, T))
        .concat(modelWarnings(m))
    };
    if (sysKey === 'CH3OH-H2O') {
      out.xMeoh = x; out.yMeoh = out.y; out.gammaMeoh = g[0];
    }
    return out;
  }

  function vleCurve(P_bar, model, points, system) {
    const P = checkP(P_bar);
    const sysKey = checkSystem(system);
    const m = checkModel(model, sysKey);
    const n = points === undefined ? 21 : points;
    if (!Number.isInteger(n) || n < 2 || n > 1001) {
      throw new TypeError('[thermo/vle] points must be an integer in [2, 1001], got '
        + JSON.stringify(points) + '.');
    }
    const pts = [];
    const warnSet = [];
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1);
      let r;
      try {
        r = bubbleT(x, P, m, sysKey);
      } catch (e) {
        if (e instanceof RangeError) {
          throw new RangeError(e.message + ' (curve point x=' + x + ' of ' + n
            + '; whole curve refused rather than returning a partial curve.)');
        }
        throw e;
      }
      pts.push({ x: x, T_K: r.T_K, y: r.y });
      // Dedupe warnings by kind (Antoine warnings embed each point's T,
      // so exact-string dedupe would list one per curve point).
      r.warnings.forEach((w) => {
        const key = w.indexOf(' evaluated at ') !== -1
          ? w.slice(0, w.indexOf(' evaluated at ')) : w;
        if (!warnSet.some((s) => s.key === key)) warnSet.push({ key: key, text: w });
      });
    }
    // Azeotrope detection from computed interior sign of (y - x).
    let azeotrope = null;
    for (let i = 1; i < n - 1; i++) {
      const d = pts[i].y - pts[i].x;
      if (d === 0) { azeotrope = pts[i].x; break; }
      if (i > 1) {
        const dPrev = pts[i - 1].y - pts[i - 1].x;
        if ((dPrev > 0 && d < 0) || (dPrev < 0 && d > 0)) {
          azeotrope = pts[i - 1].x
            + (pts[i].x - pts[i - 1].x) * (dPrev / (dPrev - d));
          break;
        }
      }
    }
    return {
      system: sysKey, P_bar: P, model: m, label: LABEL,
      points: pts, azeotrope: azeotrope,
      warnings: warnSet.map((s) => s.text)
    };
  }

  const nrtlRec = activityRecord('nrtl');
  return Object.freeze({
    LABEL: LABEL,
    MODELS: Object.freeze(MODELS.slice()),
    SYSTEMS: Object.freeze(Object.keys(SYSTEMS)),
    VALIDATED_RANGE_K: Object.freeze([nrtlRec.T_min_K, nrtlRec.T_max_K]),
    bubbleT: bubbleT,
    vleCurve: vleCurve,
    boilingTAntoine: boilingTAntoine,
    antoineWarnings: antoineWarnings
  });
});
