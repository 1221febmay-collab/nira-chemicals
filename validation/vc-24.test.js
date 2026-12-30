/* NIRA Chemicals V10 — Phase 4, P4-2: PID + alarms + interlocks.
 * validation/vc-24.test.js — node:test + assert/strict.
 *
 * Covers: PID P/I/D terms exactly, direct vs reverse action, output
 * clamping, integral anti-windup, alarm thresholds + ordering, interlock
 * latch + safe reset, and a closed-loop tank pressure control run.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const pid = require('../flowsheet/pid.js');
const dyn = require('../flowsheet/dynamic.js');

function close(actual, expected, tol, label) {
  assert.ok(Math.abs(actual - expected) <= tol, label + ': expected ' + expected + ', got ' + actual);
}

test('VC-24: PID proportional term exact + output clamp', () => {
  const c = pid.createPID({ Kp: 2, Ki: 0, Kd: 0, setpoint: 100, dt_h: 0.1, outMin: -10, outMax: 10, direct: true });
  const r = c.update(90);
  close(r.error, 10, 1e-12, 'error');
  close(r.pTerm, 20, 1e-12, 'pTerm (unclamped)');
  close(r.output, 10, 1e-12, 'output clamped to outMax');
});

test('VC-24: PID integral term accumulates exactly', () => {
  const c = pid.createPID({ Kp: 0, Ki: 0.5, Kd: 0, setpoint: 100, dt_h: 0.1, outMin: -100, outMax: 100, direct: true });
  const r1 = c.update(90);
  close(r1.iTerm, 0.5, 1e-12, 'iTerm after 1st update');
  const r2 = c.update(90);
  close(r2.iTerm, 1.0, 1e-12, 'iTerm after 2nd update');
});

test('VC-24: PID derivative term exact, no kick on first update', () => {
  const c = pid.createPID({ Kp: 0, Ki: 0, Kd: 1, setpoint: 100, dt_h: 0.1, outMin: -1000, outMax: 1000, direct: true });
  const r1 = c.update(90);
  close(r1.dTerm, 0, 1e-12, 'dTerm first update must be 0');
  const r2 = c.update(80);
  close(r2.error, 20, 1e-12, 'error 2nd update');
  close(r2.dTerm, 100, 1e-12, 'dTerm = (20-10)/0.1');
});

test('VC-24: PID direct vs reverse action', () => {
  const direct = pid.createPID({ Kp: 1, Ki: 0, Kd: 0, setpoint: 100, dt_h: 0.1, outMin: -100, outMax: 100, direct: true });
  const reverse = pid.createPID({ Kp: 1, Ki: 0, Kd: 0, setpoint: 100, dt_h: 0.1, outMin: -100, outMax: 100, direct: false });
  close(direct.update(110).output, -10, 1e-12, 'direct: above setpoint -> negative output');
  close(reverse.update(110).output, 10, 1e-12, 'reverse: above setpoint -> positive output');
});

test('VC-24: PID integral anti-windup holds output at the bound', () => {
  const c = pid.createPID({ Kp: 0, Ki: 1, Kd: 0, setpoint: 100, dt_h: 0.1, outMin: 0, outMax: 5, direct: true });
  let last;
  for (let i = 0; i < 100; i++) last = c.update(0);
  close(last.output, 5, 1e-12, 'output must stay clamped at outMax');
  assert.ok(last.iTerm <= 5 + 1e-12, 'iTerm must not exceed outMax (anti-windup)');
});

test('VC-24: PID missing/invalid params throw', () => {
  const base = { Kp: 1, Ki: 0, Kd: 0, setpoint: 100, dt_h: 0.1, outMin: 0, outMax: 1, direct: true };
  assert.throws(() => pid.createPID({ ...base, Kp: -1 }), /Kp/);
  assert.throws(() => pid.createPID({ ...base, dt_h: 0 }), /dt_h/);
  assert.throws(() => pid.createPID({ ...base, outMin: 1, outMax: 1 }), /outMin/);
  assert.throws(() => pid.createPID({ ...base, direct: 'yes' }), /direct/);
  const { Kd, ...noKd } = base;
  assert.throws(() => pid.createPID(noKd), /Kd/);
  const c = pid.createPID(base);
  assert.throws(() => c.update(NaN), /measured/);
});

test('VC-24: alarms report crossed thresholds, ordering enforced', () => {
  const th = { low: 10, high: 90, highHigh: 95 };
  assert.deepEqual(pid.checkAlarms(50, th), []);
  assert.deepEqual(pid.checkAlarms(5, th), ['LOW']);
  assert.deepEqual(pid.checkAlarms(92, th), ['HIGH']);
  assert.deepEqual(pid.checkAlarms(97, th), ['HIGH', 'HIGH_HIGH']);
  assert.deepEqual(pid.checkAlarms(50, {}), []);
  assert.throws(() => pid.checkAlarms(50, { low: 90, high: 10 }), /order/);
  assert.throws(() => pid.checkAlarms(50, { high: NaN }), /threshold/);
  assert.throws(() => pid.checkAlarms(NaN, th), /value/);
});

test('VC-24: interlock latches until a safe reset', () => {
  const lock = pid.createInterlock({ tripAbove: 150, action: 'CLOSE_FEED' });
  assert.deepEqual(lock.update(140), { tripped: false, action: null });
  assert.deepEqual(lock.update(160), { tripped: true, action: 'CLOSE_FEED' });
  assert.deepEqual(lock.update(140), { tripped: true, action: 'CLOSE_FEED' });
  assert.equal(lock.reset(160), false, 'reset with unsafe measurement must fail');
  assert.equal(lock.tripped, true, 'must stay tripped after failed reset');
  assert.equal(lock.reset(140), true, 'reset with safe measurement must clear');
  assert.deepEqual(lock.update(140), { tripped: false, action: null });
  assert.equal(lock.tripCount, 1, 'exactly one trip recorded');
  assert.throws(() => pid.createInterlock({ action: 'X' }), /tripAbove/);
  assert.throws(() => pid.createInterlock({ tripAbove: 150 }), /action/);
});

test('VC-24: closed-loop tank pressure control converges to setpoint', () => {
  const tank = dyn.createGasBufferTank({ V_m3: 2, T_K: 300, n0_kmol: 20 });
  const controller = pid.createPID({ Kp: 0.02, Ki: 0.005, Kd: 0, setpoint: 150, dt_h: 0.1, outMin: 0, outMax: 1, direct: false });
  const maxOut = 20; // kmol/h at full valve opening
  const inflow = 5; // kmol/h constant
  let finalP = 0;
  let finalOut = 0;
  for (let k = 0; k < 200; k++) {
    const u = controller.update(tank.P_bar).output;
    const out = u * maxOut;
    dyn.stepTank(tank, { inKmolH: inflow, outKmolH: out }, 0.1);
    finalP = tank.P_bar;
    finalOut = out;
  }
  assert.ok(Math.abs(finalP - 150) < 5, 'final pressure must be within 5 bar of setpoint, got ' + finalP);
  assert.ok(Math.abs(finalOut - inflow) < 1, 'final outflow must balance inflow, got ' + finalOut);
});
