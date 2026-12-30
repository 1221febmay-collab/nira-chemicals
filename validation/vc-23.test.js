/* NIRA Chemicals V10 — Phase 4, P4-1: dynamic core verification.
 * validation/vc-23.test.js — node:test + assert/strict.
 *
 * Covers: Euler hand-case (nitrogen buffer tank), mass conservation at
 * every step, step-disturbance kink, missing/invalid params throw,
 * determinism, honesty label. No test expectation here may be edited to
 * fit the implementation — a failure means the implementation is wrong.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const dyn = require('../flowsheet/dynamic.js');

const R = dyn.R_GAS;

function close(actual, expected, tol, label) {
  assert.ok(Math.abs(actual - expected) <= tol, label + ': expected ' + expected + ', got ' + actual);
}

// Tank: V = 2 m3, T = 300 K, n0 = 10 kmol, in = 5, out = 2 kmol/h, dt = 0.1 h.
function baseTank() {
  return dyn.createGasBufferTank({ V_m3: 2, T_K: 300, n0_kmol: 10 });
}

test('VC-23: Euler hand-case matches exactly (nitrogen buffer tank)', () => {
  const tank = baseTank();
  const traj = dyn.runTankTrajectory(tank, { inKmolH: 5, outKmolH: 2 }, 0.1, 5);
  assert.equal(traj.length, 6, 'trajectory must include step 0 + 5 steps');
  const expectedN = [10, 10.3, 10.6, 10.9, 11.2, 11.5];
  for (let k = 0; k <= 5; k++) {
    close(traj[k].n_kmol, expectedN[k], 1e-9, 'n at step ' + k);
    close(traj[k].t_h, k * 0.1, 1e-9, 't at step ' + k);
    close(traj[k].P_bar, (expectedN[k] * 1000 * R * 300) / 2 / 1e5, 1e-6, 'P at step ' + k);
  }
  // Pressure/moles round-trip through the same ideal-gas relation.
  close(dyn.molesFromPressureBar(dyn.pressureBarFromMoles(10, 2, 300), 2, 300), 10, 1e-9, 'P/n round-trip');
  // P0_bar construction path agrees with the n0_kmol path.
  const p0 = dyn.pressureBarFromMoles(10, 2, 300);
  const tankP = dyn.createGasBufferTank({ V_m3: 2, T_K: 300, P0_bar: p0 });
  close(tankP.n_kmol, 10, 1e-9, 'n from P0_bar');
});

test('VC-23: mass conserved at every step', () => {
  const tank = baseTank();
  const traj = dyn.runTankTrajectory(tank, { inKmolH: 5, outKmolH: 2 }, 0.1, 20);
  for (let k = 0; k < 20; k++) {
    const dn = traj[k + 1].n_kmol - traj[k].n_kmol;
    close(dn, (5 - 2) * 0.1, 1e-12, 'conservation at step ' + k);
  }
});

test('VC-23: step disturbance kinks correctly', () => {
  const tank = baseTank();
  const profile = (k) => ({ inKmolH: k < 5 ? 5 : 8, outKmolH: 2 });
  const traj = dyn.runTankTrajectory(tank, profile, 0.1, 10);
  close(traj[5].n_kmol, 11.5, 1e-9, 'n at kink step 5');
  close(traj[10].n_kmol, 14.5, 1e-9, 'n at step 10 after disturbance');
  // Before the kink the slope is 0.3/step; after, 0.6/step.
  close(traj[4].n_kmol - traj[3].n_kmol, 0.3, 1e-12, 'pre-kink slope');
  close(traj[9].n_kmol - traj[8].n_kmol, 0.6, 1e-12, 'post-kink slope');
});

test('VC-23: missing/invalid params throw (no silent defaults)', () => {
  assert.throws(() => dyn.createGasBufferTank({ T_K: 300, n0_kmol: 10 }), /V_m3/);
  assert.throws(() => dyn.createGasBufferTank({ V_m3: 2, T_K: 300 }), /exactly one/);
  assert.throws(() => dyn.createGasBufferTank({ V_m3: 2, T_K: 300, n0_kmol: 10, P0_bar: 100 }), /exactly one/);
  assert.throws(() => dyn.createGasBufferTank({ V_m3: -2, T_K: 300, n0_kmol: 10 }), /V_m3/);
  assert.throws(() => dyn.createGasBufferTank({ V_m3: 2, T_K: 300, n0_kmol: -1 }), /n0_kmol/);
  assert.throws(() => dyn.createClock({}), /dt_h/);
  assert.throws(() => dyn.createClock({ dt_h: 0 }), /dt_h/);
  const tank = baseTank();
  assert.throws(() => dyn.stepTank(tank, { inKmolH: NaN, outKmolH: 2 }, 0.1), /inKmolH/);
  assert.throws(() => dyn.stepTank(tank, { inKmolH: 5, outKmolH: -1 }, 0.1), /outKmolH/);
  assert.throws(() => dyn.stepTank(tank, { inKmolH: 5, outKmolH: 2 }, 0), /dt_h/);
  assert.throws(() => dyn.runTankTrajectory(baseTank(), { inKmolH: 5, outKmolH: 2 }, 0.1, -1), /steps/);
  assert.throws(() => dyn.runTankTrajectory(baseTank(), { inKmolH: 5, outKmolH: 2 }, 0.1, 1.5), /steps/);
});

test('VC-23: determinism across repeated runs', () => {
  const run = () => dyn.runTankTrajectory(baseTank(), (k) => ({ inKmolH: k < 5 ? 5 : 8, outKmolH: 2 }), 0.1, 10);
  assert.deepEqual(run(), run(), 'identical inputs must give identical trajectories');
});

test('VC-23: honesty label and disclaimer present', () => {
  const tank = baseTank();
  assert.ok(tank.honestyLabel.includes('DYNAMIC'), 'tank must carry a DYNAMIC honesty label');
  assert.ok(tank.disclaimer.includes('Isothermal') || tank.disclaimer.includes('isothermal'), 'disclaimer must state isothermal');
  assert.ok(tank.disclaimer.includes('ideal-gas') || tank.disclaimer.includes('Ideal gas'), 'disclaimer must state ideal-gas');
  assert.ok(tank.disclaimer.includes('P4-2'), 'disclaimer must point PID at P4-2 (not claim it here)');
});
