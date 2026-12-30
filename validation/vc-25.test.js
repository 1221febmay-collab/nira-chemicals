/* NIRA Chemicals V10 — Phase 4, P4-3: trends + dynamics sim + panel.
 * validation/vc-25.test.js — node:test + assert/strict.
 *
 * Covers: trend recorder semantics, runner determinism, closed-loop
 * convergence through the runner, interlock feed-close behavior, alarms
 * recorded in the series, missing/invalid params throw, and the Dynamics
 * Lab panel wiring in index.html (static).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const trends = require('../flowsheet/trends.js');

const ROOT = path.join(__dirname, '..');

function close(actual, expected, tol, label) {
  assert.ok(Math.abs(actual - expected) <= tol, label + ': expected ' + expected + ', got ' + actual);
}

function demoSim() {
  return trends.createDynamicsSim({
    tankParams: { V_m3: 2, T_K: 300, n0_kmol: 20 },
    pidParams: { Kp: 0.02, Ki: 0.005, Kd: 0, setpoint: 150, dt_h: 0.1, outMin: 0, outMax: 1, direct: false },
    inflowKmolH: 5,
    maxOutKmolH: 20,
    dt_h: 0.1,
    alarmThresholds: { high: 200, highHigh: 240 },
    interlockParams: { tripAbove: 260, action: 'CLOSE_FEED' }
  });
}

test('VC-25: trend recorder semantics', () => {
  const rec = trends.createTrendRecorder();
  rec.record(0, 0, { P_bar: 249.4 });
  const snap = { P_bar: 240 };
  rec.record(1, 0.1, snap);
  snap.P_bar = 999; // mutating the caller's object must not corrupt the record
  assert.equal(rec.length, 2);
  assert.equal(rec.at(1).P_bar, 240);
  assert.equal(rec.at(0).P_bar, 249.4);
  assert.equal(rec.at(99), undefined);
  assert.equal(rec.getSeries().length, 2);
  rec.clear();
  assert.equal(rec.length, 0);
  assert.equal(rec.getSeries().length, 0);
});

test('VC-25: runner determinism across repeated runs', () => {
  const s1 = demoSim();
  s1.run(50);
  const s2 = demoSim();
  s2.run(50);
  assert.deepEqual(s1.recorder.getSeries(), s2.recorder.getSeries());
});

test('VC-25: runner closed-loop converges to setpoint', () => {
  const sim = demoSim();
  sim.run(200);
  const snap = sim.snapshot();
  assert.equal(snap.step, 200);
  close(snap.t_h, 20.0, 1e-9, 'sim time after 200 steps');
  assert.ok(Math.abs(snap.P_bar - 150) < 5, 'final pressure within 5 bar of setpoint, got ' + snap.P_bar);
  assert.equal(sim.recorder.length, 201, 'series must include step 0 + 200 steps');
  const first = sim.recorder.at(0);
  assert.ok(first.alarms.includes('HIGH_HIGH'), 'initial row must record HIGH_HIGH (P0 above 240)');
});

test('VC-25: interlock closes the feed while tripped', () => {
  const sim = demoSim();
  // P0 = 249.4 bar is below the 260 trip, so step 1 runs normally; then
  // force a trip by driving the setpoint above the trip via live inputs.
  sim.controller.setpoint = 280;
  sim.run(60);
  const series = sim.recorder.getSeries();
  const trippedRows = series.filter((r) => r.interlocked === true);
  assert.ok(trippedRows.length > 0, 'interlock must trip when pressure crosses 260');
  for (const r of trippedRows) {
    assert.equal(r.inflowKmolH, 0, 'inflow must be 0 while interlocked (step ' + r.step + ')');
  }
  // Reset clears the trip and restores the initial state.
  const snap = sim.reset();
  assert.equal(snap.step, 0);
  close(snap.P_bar, sim.tank.P_bar, 1e-12, 'reset snapshot matches tank');
  assert.equal(sim.interlock.tripped, false, 'reset must clear the trip');
  assert.equal(sim.recorder.length, 1, 'reset must leave only the initial row');
});

test('VC-25: missing/invalid params throw', () => {
  const base = {
    tankParams: { V_m3: 2, T_K: 300, n0_kmol: 20 },
    pidParams: { Kp: 0.02, Ki: 0.005, Kd: 0, setpoint: 150, dt_h: 0.1, outMin: 0, outMax: 1, direct: false },
    inflowKmolH: 5, maxOutKmolH: 20, dt_h: 0.1
  };
  assert.throws(() => trends.createDynamicsSim({ ...base, tankParams: null }), /tankParams/);
  assert.throws(() => trends.createDynamicsSim({ ...base, pidParams: null }), /pidParams/);
  assert.throws(() => trends.createDynamicsSim({ ...base, inflowKmolH: -1 }), /inflowKmolH/);
  assert.throws(() => trends.createDynamicsSim({ ...base, maxOutKmolH: 0 }), /maxOutKmolH/);
  assert.throws(() => trends.createDynamicsSim({ ...base, dt_h: 0 }), /dt_h/);
  const sim = demoSim();
  assert.throws(() => sim.run(-1), /run/);
  assert.throws(() => sim.run(1.5), /run/);
});

test('VC-25: Dynamics Lab panel wired in index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const id of [
    'dynamicsSetpoint', 'dynamicsKp', 'dynamicsKi', 'dynamicsInflow',
    'dynamicsSteps', 'dynamicsStepBtn', 'dynamicsRunBtn', 'dynamicsResetBtn',
    'dynamicsResults', 'dynamicsTrend'
  ]) {
    assert.ok(html.includes('id="' + id + '"'), 'index.html must contain element ' + id);
  }
  for (const name of ['window.NiraDynamic', 'window.NiraPID', 'window.NiraTrends']) {
    assert.ok(html.includes(name), 'index.html expose script must set ' + name);
  }
  assert.ok(html.includes('createDynamicsSim'), 'dynamics handler must call createDynamicsSim');
  assert.ok(html.includes("getElementById('dynamicsStepBtn')") || html.includes('dynamicsStepBtn'), 'dynamics Step button must be wired');
});
