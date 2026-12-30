/* VC-48 — CH3OH-H2O binary VLE backend (thermo/vle.js).
 * Backend tests only; panel static assertions are appended by the
 * parent in the wiring step (marker at end of file).
 *
 * Hand-check arithmetic (Antoine inversion, constants from
 * thermo/components.json, log10(P_bar) = A - B/(T_K + C),
 * T = B/(A - log10(P)) - C, P = 1.01325 bar, log10(P) = 0.005717):
 *   CH3OH: A=5.20409, B=1581.341, C=-33.5
 *          T = 1581.341/(5.20409-0.005717) + 33.5
 *            = 1581.341/5.198373 + 33.5 = 304.199 + 33.5 = 337.70 K
 *   H2O:   process set 344-373 K (Bridgeman & Aldrich 1964 / NIST
 *          SRD 69, added 24 Dec 2026): A=5.08354, B=1663.125,
 *          C=-45.622; T = 1663.125/(5.08354-0.005717) + 45.622
 *            = 1663.125/5.077823 + 45.622 = 327.527 + 45.622
 *            = 373.15 K (true normal boiling point; the preserved
 *          ambient fit extrapolated gave 372.45 K before).
 * No published VLE point values are asserted: none exist in repo
 * files, so interior checks are internal-consistency + physics
 * direction (y > x for the more volatile methanol, T falling as
 * xMeoh rises, residual ~ 0 recomputed independently).
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vle = require('../thermo/vle.js');
const ideal = require('../thermo/ideal.js');
const activity = require('../thermo/activity.js');

const P_ATM = 1.01325;

test('VC-48 (i): label + validated range constants', () => {
  assert.equal(vle.LABEL, 'GAMMA-PHI (IDEAL VAPOR) — VALIDATED RANGE ONLY');
  assert.deepEqual([...vle.VALIDATED_RANGE_K], [337.8, 373.2]);
  assert.deepEqual([...vle.MODELS], ['nrtl', 'wilson']);
});

test('VC-48 (ii): pure endpoints match Antoine hand-check', () => {
  const tMeoh = vle.boilingTAntoine('CH3OH', P_ATM);
  const tWater = vle.boilingTAntoine('H2O', P_ATM);
  assert.ok(Math.abs(tMeoh - 337.70) < 0.01, 'MeOH bp ' + tMeoh);
  assert.ok(Math.abs(tWater - 373.15) < 0.01, 'H2O bp ' + tWater);
  // Exact inversion identity against the selected stored set.
  for (const comp of ['CH3OH', 'H2O']) {
    const T = vle.boilingTAntoine(comp, P_ATM);
    const ant = ideal.selectAntoine(ideal.getComponent(comp), T);
    const expect = ant.B / (ant.A - Math.log10(P_ATM)) - ant.C;
    assert.ok(Math.abs(T - expect) < 1e-9);
    assert.ok(Math.abs(ideal.psatAntoine(comp, expect, 'bar') - P_ATM) < 1e-9);
  }
  const e1 = vle.bubbleT(1, P_ATM, 'nrtl');
  assert.equal(e1.yMeoh, 1);
  assert.equal(e1.gammaMeoh, 1);
  assert.equal(e1.gammaWater, null, 'absent-component gamma is null, never fabricated');
  const e0 = vle.bubbleT(0, P_ATM, 'wilson');
  assert.equal(e0.yMeoh, 0);
  assert.equal(e0.gammaWater, 1);
  assert.equal(e0.gammaMeoh, null);
});

test('VC-48 (iii): interior bubble point residual + physics direction (both models)', () => {
  for (const model of ['nrtl', 'wilson']) {
    const r = vle.bubbleT(0.5, P_ATM, model);
    assert.ok(r.T_K > 337.8 && r.T_K < 373.2, model + ' T in validated window');
    assert.ok(r.yMeoh > 0.5 && r.yMeoh < 1, model + ' y enriched in methanol');
    assert.ok(Math.abs(r.residual_bar) < 1e-9, model + ' residual ' + r.residual_bar);
    // Independent recomputation of sum x*gamma*Psat at returned T.
    const g = model === 'nrtl'
      ? activity.activityNRTL([0.5, 0.5], activity.getNRTLParams('CH3OH', 'H2O', r.T_K)).gamma
      : activity.activityWilson([0.5, 0.5], activity.getWilsonParams('CH3OH', 'H2O', r.T_K)).gamma;
    const sum = 0.5 * g[0] * ideal.psatAntoine('CH3OH', r.T_K, 'bar')
      + 0.5 * g[1] * ideal.psatAntoine('H2O', r.T_K, 'bar');
    assert.ok(Math.abs(sum - P_ATM) < 1e-9, model + ' independent residual');
    assert.ok(Math.abs(g[0] - r.gammaMeoh) < 1e-12 && Math.abs(g[1] - r.gammaWater) < 1e-12);
    assert.equal(r.label, vle.LABEL);
  }
});

test('VC-48 (iv): curve shape — length, endpoints, monotonic T, y>x interior', () => {
  for (const model of ['nrtl', 'wilson']) {
    const c = vle.vleCurve(P_ATM, model, 21);
    assert.equal(c.points.length, 21);
    assert.equal(c.points[0].x, 0);
    assert.equal(c.points[20].x, 1);
    assert.ok(Math.abs(c.points[0].T_K - vle.boilingTAntoine('H2O', P_ATM)) < 1e-9);
    assert.ok(Math.abs(c.points[20].T_K - vle.boilingTAntoine('CH3OH', P_ATM)) < 1e-9);
    for (let i = 1; i < 21; i++) {
      assert.ok(c.points[i].T_K < c.points[i - 1].T_K,
        model + ' T strictly falling at i=' + i);
    }
    for (let i = 1; i < 20; i++) {
      assert.ok(c.points[i].y > c.points[i].x && c.points[i].y < 1,
        model + ' y>x interior at i=' + i);
      assert.ok(c.points[i].T_K >= 337.8 && c.points[i].T_K <= 373.2);
    }
  }
});

test('VC-48 (v): azeotrope detection is computed — none for CH3OH-H2O at 1 atm', () => {
  for (const model of ['nrtl', 'wilson']) {
    const c = vle.vleCurve(P_ATM, model, 41);
    // Sign consistency: every interior (y-x) has the same sign,
    // so a null azeotrope is the only consistent report.
    const signs = c.points.slice(1, -1).map((p) => Math.sign(p.y - p.x));
    assert.ok(signs.every((s) => s === signs[0] && s !== 0));
    assert.equal(c.azeotrope, null);
  }
});

test('VC-48 (vi): out-of-validated-range refusal (RangeError, no numbers)', () => {
  // x=0.999 at 1 atm: bubble T below 337.8 K.
  assert.throws(() => vle.bubbleT(0.999, P_ATM, 'nrtl'), RangeError);
  assert.throws(() => vle.bubbleT(0.999, P_ATM, 'nrtl'), /BELOW the validated activity range/);
  // 5 bar: bubble T above 373.2 K.
  assert.throws(() => vle.bubbleT(0.5, 5, 'nrtl'), RangeError);
  assert.throws(() => vle.bubbleT(0.5, 5, 'wilson'), /ABOVE the validated activity range/);
  // 0.2 bar: bubble T below 337.8 K.
  assert.throws(() => vle.bubbleT(0.5, 0.2, 'nrtl'), RangeError);
  // Whole curve refused rather than partial.
  assert.throws(() => vle.vleCurve(5, 'nrtl', 21), RangeError);
});

test('VC-48 (vii): invalid inputs throw TypeError', () => {
  assert.throws(() => vle.bubbleT(-0.1, P_ATM, 'nrtl'), TypeError);
  assert.throws(() => vle.bubbleT(1.1, P_ATM, 'nrtl'), TypeError);
  assert.throws(() => vle.bubbleT(NaN, P_ATM, 'nrtl'), TypeError);
  assert.throws(() => vle.bubbleT(0.5, 0, 'nrtl'), TypeError);
  assert.throws(() => vle.bubbleT(0.5, -1, 'nrtl'), TypeError);
  assert.throws(() => vle.bubbleT(0.5, P_ATM, 'uniquac'), TypeError);
  assert.throws(() => vle.vleCurve(P_ATM, 'nrtl', 1), TypeError);
  assert.throws(() => vle.vleCurve(P_ATM, 'nrtl', 2.5), TypeError);
  assert.throws(() => vle.boilingTAntoine('C6H6', P_ATM), TypeError);
});

test('VC-48 (viii): process-range Antoine removes extrapolation; Wilson disclosed', () => {
  const r = vle.bubbleT(0.5, P_ATM, 'nrtl');
  assert.deepEqual(r.warnings, [],
    'x=0.5 bubble point inside stored Antoine ranges, no warning: '
    + JSON.stringify(r.warnings));
  const w = vle.bubbleT(0.5, P_ATM, 'wilson');
  assert.ok(w.warnings.some((s) => s.includes('Wilson') && s.includes('liquid-liquid')),
    'Wilson LLE limitation disclosed');
  const c = vle.vleCurve(P_ATM, 'nrtl', 21);
  // Only the pure-water endpoint (373.149 K) sits a hair above the
  // 344-373 K set's stated T_max; that disclosure must remain.
  assert.ok(c.warnings.some((s) => s.includes('H2O Antoine') && s.includes('373 K')));
  // Inside stated range -> no warning (MeOH at 340 K is inside [288.1, 356.83]).
  assert.deepEqual(vle.antoineWarnings('CH3OH', 340), []);
});

/* --- APPEND MARKER: parent panel-wiring static assertions go below --- */

/* --- Panel wiring section (parent, VLE wiring step): static
 * assertions that index.html loads activity.js + vle.js in order
 * and wires the VLE panel with warnings surfaced. Runtime behavior
 * is covered by the VLE harness. --- */
const fs = require('node:fs');
const path = require('node:path');

test('VC-48 (ix): thermo script load order + VLE panel wiring (static)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const ideal = html.indexOf('<script src="thermo/ideal.js"></script>');
  const activity = html.indexOf('<script src="thermo/activity.js"></script>');
  const vle = html.indexOf('<script src="thermo/vle.js"></script>');
  assert.ok(ideal !== -1 && activity !== -1 && vle !== -1,
    'ideal/activity/vle scripts all loaded');
  assert.ok(ideal < activity && activity < vle,
    'load order ideal -> activity -> vle');
  assert.ok(html.includes('<div class="panel" id="vlePanel">'), 'VLE panel present');
  assert.ok(html.includes('mod.vleCurve(Number(pEl.value), modelEl.value, 21)'),
    'panel computes curve via thermo/vle.js');
  assert.ok(html.includes('curve.warnings'),
    'panel surfaces module warnings verbatim');
  assert.ok(html.includes('esc(curve.label)'),
    'panel shows the honesty label');
});
