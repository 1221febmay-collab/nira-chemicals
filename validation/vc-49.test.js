/* VC-49 — Binary shortcut distillation backend (thermo/fug.js).
 * Backend tests only; panel static assertions are appended by the
 * parent in the wiring step (marker at end of file).
 *
 * Hand-check arithmetic (round-number textbook case):
 *   F=100, zF=0.5, xD=0.95, xB=0.05 (light-key mole fractions),
 *   alpha=2.5, q=1 (saturated liquid feed), refluxFactor=1.5.
 *   D = F(zF-xB)/(xD-xB) = 100(0.45)/(0.90) = 50;  B = 50.
 *   Fenske: N_min = ln[(0.95/0.05)(0.95/0.05)]/ln(2.5)
 *                 = ln(361)/ln(2.5) = 5.888878/0.916291 = 6.426866.
 *   Underwood theta: 2.5(0.5)/(2.5-th) + 0.5/(1-th) = 1-q = 0
 *     => 1.25(1-th) = -0.5(2.5-th) => 2.5 = 1.75 th
 *     => th = 1.428571 (= 10/7, inside (1, alpha) as required).
 *   R_min + 1 = 2.5(0.95)/(2.5-1.428571) + 0.05/(1-1.428571)
 *             = 2.375/1.071429 - 0.05/0.428571
 *             = 2.216667 - 0.116667 = 2.100000  =>  R_min = 1.10.
 *   R = 1.5 R_min = 1.65.
 *   Gilliland/Eduljee: X = (R-R_min)/(R+1) = 0.55/2.65 = 0.207547;
 *     Y = 0.75[1 - X^0.5668] = 0.442388;
 *     N = (N_min + Y)/(1 - Y) = 6.869254/0.557612 = 12.319061.
 *   Kirkbride: N_R/N_S = [(B/D)((1-zF)/zF)(xB/(1-xD))^2]^0.206
 *     = [(1)(1)(0.05/0.05)^2]^0.206 = 1  (symmetric case),
 *     N_R = N_S = N/2 = 6.159530; feed stage from top
 *     = round(N_R)+1 = 7 of ceil(N) = 13 stages.
 * No published column values are asserted beyond this hand case;
 * remaining checks are balance closure, refusal behavior and
 * physics direction (N falls as R rises; N > N_min always).
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fug = require('../thermo/fug.js');

const HAND = {
  feedFlow: 100, zF: 0.5, xD: 0.95, xB: 0.05,
  alpha: 2.5, refluxFactor: 1.5, q: 1
};

function near(actual, expected, tol, msg) {
  assert.ok(Math.abs(actual - expected) <= tol,
    msg + ': got ' + actual + ', hand value ' + expected);
}

test('VC-49 (i): hand case Fenske/Underwood/Gilliland/Kirkbride', () => {
  const r = fug.shortcutDistillation(HAND);
  near(r.distillateFlow, 50, 1e-9, 'D');
  near(r.bottomsFlow, 50, 1e-9, 'B');
  near(r.Nmin, 6.4268662265, 1e-9, 'Nmin');
  near(r.theta, 10 / 7, 1e-9, 'theta');
  near(r.Rmin, 1.1, 1e-9, 'Rmin');
  near(r.refluxRatio, 1.65, 1e-9, 'R');
  near(r.N, 12.3190607502, 1e-9, 'N');
  assert.equal(r.stagesCeil, 13);
  assert.equal(r.feedStageFromTop, 7);
  near(r.rectifyingStages, r.strippingStages, 1e-9, 'symmetric split');
  assert.equal(r.label,
    'SHORTCUT (FUG) — CONSTANT alpha & CMO; RIGOROUS MESH NOT MODELED');
  assert.ok(r.conventions.includes('include reboiler'),
    'stage convention stated in result');
  assert.ok(r.warnings.some((w) => w.includes('duties are not reported')),
    'duty omission disclosed, not hidden');
});

test('VC-49 (ii): material balances close (overall + light key)', () => {
  const r = fug.shortcutDistillation({
    feedFlow: 250, zF: 0.35, xD: 0.98, xB: 0.02,
    alpha: 3.5, refluxRatio: 2.0, q: 0.8
  });
  near(r.distillateFlow + r.bottomsFlow, 250, 1e-9, 'D+B=F');
  near(r.distillateFlow * 0.98 + r.bottomsFlow * 0.02, 250 * 0.35, 1e-9,
    'light-key balance');
  assert.ok(r.refluxFactor > 1, 'factor derived from R');
});

test('VC-49 (iii): R at/below Rmin and factor <= 1 refused', () => {
  assert.throws(
    () => fug.shortcutDistillation({ ...HAND, refluxFactor: undefined, refluxRatio: 1.1 }),
    /must exceed R_min/);
  assert.throws(
    () => fug.shortcutDistillation({ ...HAND, refluxFactor: undefined, refluxRatio: 0.5 }),
    /must exceed R_min/);
  assert.throws(
    () => fug.shortcutDistillation({ ...HAND, refluxFactor: 1 }),
    /refluxFactor.*must be > 1/);
  assert.throws(
    () => fug.shortcutDistillation({ ...HAND, refluxRatio: 2 }),
    /exactly one of refluxRatio/);
  const noReflux = { ...HAND };
  delete noReflux.refluxFactor;
  assert.throws(() => fug.shortcutDistillation(noReflux),
    /exactly one of refluxRatio/);
});

test('VC-49 (iv): invalid specification refused plainly', () => {
  assert.throws(() => fug.shortcutDistillation({ ...HAND, xB: 0.6 }),
    /0 < xB < zF < xD < 1/);
  assert.throws(() => fug.shortcutDistillation({ ...HAND, xD: 0.4 }),
    /0 < xB < zF < xD < 1/);
  assert.throws(() => fug.shortcutDistillation({ ...HAND, xD: 1 }),
    /0 < xB < zF < xD < 1/);
  assert.throws(() => fug.shortcutDistillation({ ...HAND, alpha: 1 }),
    /alpha.*must be > 1/);
  assert.throws(() => fug.shortcutDistillation({ ...HAND, alpha: 0.8 }),
    /alpha.*must be > 1/);
  assert.throws(() => fug.shortcutDistillation({ ...HAND, q: 1.2 }),
    /q must lie in \[0, 1\]/);
  assert.throws(() => fug.shortcutDistillation({ ...HAND, q: -0.1 }),
    /q must lie in \[0, 1\]/);
  assert.throws(() => fug.shortcutDistillation({ ...HAND, feedFlow: 0 }),
    /feedFlow must be > 0/);
  assert.throws(() => fug.shortcutDistillation({ ...HAND, alpha: 'x' }),
    /alpha must be a finite number/);
});

test('VC-49 (v): physics direction — N > Nmin, N falls as R rises', () => {
  const lo = fug.shortcutDistillation({ ...HAND, refluxFactor: 1.1 });
  const mid = fug.shortcutDistillation(HAND);
  const hi = fug.shortcutDistillation({ ...HAND, refluxFactor: 3 });
  assert.ok(lo.N > mid.N && mid.N > hi.N, 'more reflux, fewer stages');
  assert.ok(hi.N > hi.Nmin, 'finite reflux still above total-reflux minimum');
  // Saturated-vapor feed (q=0) needs more reflux than saturated
  // liquid (q=1) for the same separation (Underwood direction).
  const vapor = fug.shortcutDistillation({ ...HAND, q: 0 });
  assert.ok(vapor.Rmin > mid.Rmin, 'q=0 Rmin above q=1 Rmin');
  assert.ok(vapor.theta > 1 && vapor.theta < HAND.alpha,
    'theta stays in (1, alpha)');
});

test('VC-49 (vi): Kirkbride feed stage inside [1, ceil(N)]', () => {
  const cases = [
    HAND,
    { feedFlow: 80, zF: 0.2, xD: 0.99, xB: 0.01, alpha: 4, refluxFactor: 1.3, q: 1 },
    { feedFlow: 80, zF: 0.8, xD: 0.995, xB: 0.1, alpha: 1.8, refluxFactor: 2, q: 0.5 }
  ];
  cases.forEach((c) => {
    const r = fug.shortcutDistillation(c);
    assert.ok(Number.isInteger(r.feedStageFromTop));
    assert.ok(r.feedStageFromTop >= 1 && r.feedStageFromTop <= r.stagesCeil,
      'feed stage ' + r.feedStageFromTop + ' within [1, ' + r.stagesCeil + ']');
    near(r.rectifyingStages + r.strippingStages, r.N, 1e-9, 'split sums to N');
  });
});

test('VC-49 (vii): alphaFromVle derives alpha from on-disk VLE', () => {
  const a = fug.alphaFromVle(0.5, 1.01325, 'nrtl');
  assert.ok(a.alpha > 1, 'methanol more volatile than water');
  // Executed 24 Dec 2026 after sourced process-range H2O Antoine
  // sets replaced the ambient extrapolation (alpha was 3.5294).
  near(a.alpha, 3.5654248737, 1e-6, 'alpha at x=0.5, 1 atm, NRTL');
  near(a.T_K, 345.6786713157, 1e-6, 'bubble T carried through');
  assert.ok(a.warnings.some((w) => w.includes('constant')),
    'constant-alpha disclosure carried through');
  assert.ok(!a.warnings.some((w) => w.includes('Antoine')),
    'no Antoine extrapolation at x=0.5 with process-range sets');
  // The derived alpha feeds the shortcut directly (end-to-end).
  const r = fug.shortcutDistillation({
    feedFlow: 100, zF: 0.5, xD: 0.95, xB: 0.05,
    alpha: a.alpha, refluxFactor: 1.5, q: 1
  });
  assert.ok(r.N > r.Nmin && r.feedStageFromTop >= 1);
});

test('VC-49 (viii): alphaFromVle refuses pure endpoints', () => {
  assert.throws(() => fug.alphaFromVle(0, 1.01325), /strictly inside \(0, 1\)/);
  assert.throws(() => fug.alphaFromVle(1, 1.01325), /strictly inside \(0, 1\)/);
  assert.throws(() => fug.alphaFromVle(0.5, -1), /P_bar/);
});

/* --- APPEND MARKER: parent panel static assertions go below --- */

/* --- Panel wiring section (parent, FUG wiring step): static
 * assertions that index.html loads fug.js after vle.js and wires
 * the FUG panel with warnings surfaced. Runtime behavior is
 * covered by the FUG harness. --- */
const fs = require('node:fs');
const path = require('node:path');

test('VC-49 (ix): fug script order + FUG panel wiring (static)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const vle = html.indexOf('<script src="thermo/vle.js"></script>');
  const fug = html.indexOf('<script src="thermo/fug.js"></script>');
  assert.ok(vle !== -1 && fug !== -1 && vle < fug,
    'fug.js loaded after vle.js');
  assert.ok(html.includes('<div class="panel" id="fugPanel">'), 'FUG panel present');
  assert.ok(html.includes('mod.shortcutDistillation({'),
    'panel sizes via thermo/fug.js');
  assert.ok(html.includes('mod.alphaFromVle('),
    'panel can derive alpha from VLE');
  assert.ok(html.includes('esc(r.label)'),
    'panel shows the shortcut honesty label');
});
