/* NIRA Chemicals V10 — Phase 4, P4-3: TRENDS + DYNAMICS SIM RUNNER
 * flowsheet/trends.js
 *
 * Trend recorder (exact time series, no sampling loss) + a runnable
 * closed-loop dynamics sim: nitrogen buffer tank + reverse PID on
 * pressure (outflow valve) + threshold alarms + latching interlock that
 * closes the feed while tripped.
 *
 * One step, in order: read P -> evaluate alarms + interlock on P ->
 * PID update on P -> outflow = valve fraction * maxOut -> feed is 0
 * while the interlock is tripped (action CLOSE_FEED), else the configured
 * inflow -> tank Euler step -> clock advance -> record the row.
 * Row 0 is the initial state (no control action yet).
 *
 * No silent defaults: tankParams, pidParams, inflowKmolH, maxOutKmolH
 * and dt_h are required; alarmThresholds may be {} (no alarms); the
 * interlock is optional (null = none). Invalid input THROWS.
 * IIFE-wrapped so the file is browser-loadable (P3-3 lesson).
 */
(function () {
'use strict';

const dyn = require('./dynamic.js');
const pidmod = require('./pid.js');

const HONESTY_LABEL = 'DYNAMIC — SIMPLIFIED';
const DISCLAIMER = 'Recorded series are exact step values (no sampling '
  + 'loss). Interlock feed-close is modeled as instant shutoff. '
  + 'Tank/PID assumptions: see flowsheet/dynamic.js and flowsheet/pid.js.';

function assertFiniteNumber(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError('[flowsheet/trends] ' + name + ' must be a finite number (got ' + String(v) + ').');
  }
}

function assertNonNegative(v, name) {
  assertFiniteNumber(v, name);
  if (v < 0) {
    throw new RangeError('[flowsheet/trends] ' + name + ' must be >= 0 (got ' + String(v) + ').');
  }
}

function assertPositive(v, name) {
  assertFiniteNumber(v, name);
  if (v <= 0) {
    throw new RangeError('[flowsheet/trends] ' + name + ' must be > 0 (got ' + String(v) + ').');
  }
}

function createTrendRecorder() {
  const series = [];
  const recorder = {
    length: 0,
    record: function (step, t_h, values) {
      assertFiniteNumber(step, 'step');
      assertFiniteNumber(t_h, 't_h');
      const row = Object.assign({ step: step, t_h: t_h }, values || {});
      series.push(row);
      recorder.length = series.length;
      return row;
    },
    at: function (step) {
      for (let i = 0; i < series.length; i++) {
        if (series[i].step === step) return series[i];
      }
      return undefined;
    },
    getSeries: function () {
      return series.slice();
    },
    clear: function () {
      series.length = 0;
      recorder.length = 0;
    }
  };
  return recorder;
}

function createDynamicsSim(params) {
  params = params || {};
  if (!params.tankParams || typeof params.tankParams !== 'object') {
    throw new TypeError('[flowsheet/trends] tankParams object is required.');
  }
  if (!params.pidParams || typeof params.pidParams !== 'object') {
    throw new TypeError('[flowsheet/trends] pidParams object is required.');
  }
  assertNonNegative(params.inflowKmolH, 'inflowKmolH');
  assertPositive(params.maxOutKmolH, 'maxOutKmolH');
  assertPositive(params.dt_h, 'dt_h');
  const alarmThresholds = params.alarmThresholds || {};
  const interlockParams = params.interlockParams || null;
  const tankParams = Object.assign({}, params.tankParams);
  const pidParams = Object.assign({}, params.pidParams);

  const sim = {
    dt_h: params.dt_h,
    inflowKmolH: params.inflowKmolH,
    maxOutKmolH: params.maxOutKmolH,
    alarmThresholds: alarmThresholds,
    interlockParams: interlockParams,
    honestyLabel: HONESTY_LABEL,
    disclaimer: DISCLAIMER
  };

  function build() {
    sim.tank = dyn.createGasBufferTank(tankParams);
    sim.controller = pidmod.createPID(pidParams);
    sim.interlock = interlockParams ? pidmod.createInterlock(interlockParams) : null;
    sim.clock = dyn.createClock({ dt_h: sim.dt_h });
    sim.recorder = createTrendRecorder();
    const alarms0 = pidmod.checkAlarms(sim.tank.P_bar, alarmThresholds);
    sim.recorder.record(0, 0, {
      P_bar: sim.tank.P_bar,
      n_kmol: sim.tank.n_kmol,
      pidOut: '',
      outflowKmolH: '',
      inflowKmolH: '',
      alarms: alarms0.join(','),
      interlocked: false
    });
  }

  sim.step = function () {
    const P = sim.tank.P_bar;
    const alarms = pidmod.checkAlarms(P, alarmThresholds);
    let inter = { tripped: false, action: null };
    if (sim.interlock) inter = sim.interlock.update(P);
    const feedClosed = inter.tripped && inter.action === 'CLOSE_FEED';
    const effectiveInflow = feedClosed ? 0 : sim.inflowKmolH;
    const u = sim.controller.update(P).output;
    const out = u * sim.maxOutKmolH;
    dyn.stepTank(sim.tank, { inKmolH: effectiveInflow, outKmolH: out }, sim.dt_h);
    sim.clock.advance();
    return sim.recorder.record(sim.clock.step, sim.clock.t_h, {
      P_bar: sim.tank.P_bar,
      n_kmol: sim.tank.n_kmol,
      pidOut: u,
      outflowKmolH: out,
      inflowKmolH: effectiveInflow,
      alarms: alarms.join(','),
      interlocked: inter.tripped
    });
  };

  sim.run = function (n) {
    if (!Number.isInteger(n) || n < 0) {
      throw new TypeError('[flowsheet/trends] run(n) requires a non-negative integer (got ' + String(n) + ').');
    }
    let last = null;
    for (let i = 0; i < n; i++) last = sim.step();
    return last;
  };

  sim.reset = function () {
    build();
    return sim.snapshot();
  };

  sim.snapshot = function () {
    const last = sim.recorder.getSeries()[sim.recorder.length - 1];
    return {
      step: sim.clock.step,
      t_h: sim.clock.t_h,
      P_bar: sim.tank.P_bar,
      n_kmol: sim.tank.n_kmol,
      lastRow: last || null
    };
  };

  build();
  return sim;
}

module.exports = {
  HONESTY_LABEL: HONESTY_LABEL,
  DISCLAIMER: DISCLAIMER,
  createTrendRecorder: createTrendRecorder,
  createDynamicsSim: createDynamicsSim
};
})();
