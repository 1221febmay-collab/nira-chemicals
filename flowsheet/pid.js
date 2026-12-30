/* NIRA Chemicals V10 — Phase 4, P4-2: PID + ALARMS + INTERLOCKS
 * flowsheet/pid.js
 *
 * Discrete PID controller, threshold alarms, and a latching interlock.
 * Time unit is sim hours (flowsheet convention: kmol/h throughout), so
 * Ki is per hour and Kd is in hours.
 *
 * PID law (per update):
 *   direct  = true : error = setpoint - measured  (output RAISES the PV,
 *              e.g. inflow valve, heater)
 *   direct  = false: error = measured - setpoint  (output LOWERS the PV,
 *              e.g. outflow valve, cooler)
 *   P = Kp * error
 *   integral += error * dt_h, clamped so Ki * integral stays inside
 *     [outMin, outMax] (anti-windup; when Ki == 0 the integral is tracked
 *     but contributes nothing)
 *   D = Kd * (error - prevError) / dt_h; first update has D = 0 (no kick)
 *   output = clamp(P + I + D, outMin, outMax)
 *
 * No silent defaults: Kp, Ki, Kd, setpoint, dt_h, outMin, outMax and
 * direct are ALL required (Ki/Kd may be 0 for PI/P-only control, but the
 * fields must be present). Gains must be >= 0; dt_h > 0; outMin < outMax.
 *
 * Alarms are a pure threshold check: checkAlarms(value, thresholds)
 * returns every crossed level, ordered lowLow, low, high, highHigh.
 * Thresholds object is required; each provided threshold must be finite;
 * present thresholds must order lowLow < low < high < highHigh.
 *
 * Interlock latches: once tripped it STAYS tripped until reset(measured)
 * is called with a safe measurement. At least one trip bound and an
 * action string are required.
 *
 * Honesty: discrete PID only — no valve dynamics, no measurement noise
 * or filtering, derivative on error (not on measurement). See DISCLAIMER.
 * IIFE-wrapped so the file is browser-loadable later (P3-3 lesson).
 */
(function () {
'use strict';

const HONESTY_LABEL = 'DYNAMIC — SIMPLIFIED';
const DISCLAIMER = 'Discrete PID only (no valve dynamics, no measurement '
  + 'noise/filtering, derivative on error). Alarms are threshold checks; '
  + 'interlock is a latch, not a safety-certified system.';

function assertFiniteNumber(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError('[flowsheet/pid] ' + name + ' must be a finite number (got ' + String(v) + ').');
  }
}

function assertNonNegative(v, name) {
  assertFiniteNumber(v, name);
  if (v < 0) {
    throw new RangeError('[flowsheet/pid] ' + name + ' must be >= 0 (got ' + String(v) + ').');
  }
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function createPID(params) {
  params = params || {};
  assertNonNegative(params.Kp, 'Kp');
  assertNonNegative(params.Ki, 'Ki');
  assertNonNegative(params.Kd, 'Kd');
  assertFiniteNumber(params.setpoint, 'setpoint');
  assertFiniteNumber(params.dt_h, 'dt_h');
  if (params.dt_h <= 0) {
    throw new RangeError('[flowsheet/pid] dt_h must be > 0 (got ' + String(params.dt_h) + ').');
  }
  assertFiniteNumber(params.outMin, 'outMin');
  assertFiniteNumber(params.outMax, 'outMax');
  if (params.outMin >= params.outMax) {
    throw new RangeError('[flowsheet/pid] outMin must be < outMax.');
  }
  if (typeof params.direct !== 'boolean') {
    throw new TypeError('[flowsheet/pid] direct must be a boolean (true = output raises PV, false = output lowers PV).');
  }
  const pid = {
    Kp: params.Kp,
    Ki: params.Ki,
    Kd: params.Kd,
    setpoint: params.setpoint,
    dt_h: params.dt_h,
    outMin: params.outMin,
    outMax: params.outMax,
    direct: params.direct,
    integral: 0,
    prevError: null,
    output: 0,
    honestyLabel: HONESTY_LABEL,
    disclaimer: DISCLAIMER
  };
  pid.update = function (measured) {
    assertFiniteNumber(measured, 'measured');
    const error = pid.direct ? (pid.setpoint - measured) : (measured - pid.setpoint);
    const pTerm = pid.Kp * error;
    pid.integral += error * pid.dt_h;
    if (pid.Ki > 0) {
      pid.integral = clamp(pid.integral, pid.outMin / pid.Ki, pid.outMax / pid.Ki);
    }
    const iTerm = pid.Ki * pid.integral;
    let dTerm = 0;
    if (pid.prevError !== null) {
      dTerm = pid.Kd * (error - pid.prevError) / pid.dt_h;
    }
    pid.prevError = error;
    pid.output = clamp(pTerm + iTerm + dTerm, pid.outMin, pid.outMax);
    return { output: pid.output, error: error, pTerm: pTerm, iTerm: iTerm, dTerm: dTerm };
  };
  return pid;
}

function checkAlarms(value, thresholds) {
  assertFiniteNumber(value, 'value');
  if (!thresholds || typeof thresholds !== 'object') {
    throw new TypeError('[flowsheet/pid] thresholds object is required.');
  }
  const names = ['lowLow', 'low', 'high', 'highHigh'];
  const present = [];
  for (const n of names) {
    if (thresholds[n] !== undefined) {
      assertFiniteNumber(thresholds[n], 'threshold ' + n);
      present.push(n);
    }
  }
  for (let i = 1; i < present.length; i++) {
    if (!(thresholds[present[i - 1]] < thresholds[present[i]])) {
      throw new RangeError('[flowsheet/pid] thresholds must order lowLow < low < high < highHigh.');
    }
  }
  const active = [];
  if (thresholds.lowLow !== undefined && value <= thresholds.lowLow) active.push('LOW_LOW');
  if (thresholds.low !== undefined && value <= thresholds.low) active.push('LOW');
  if (thresholds.high !== undefined && value >= thresholds.high) active.push('HIGH');
  if (thresholds.highHigh !== undefined && value >= thresholds.highHigh) active.push('HIGH_HIGH');
  return active;
}

function createInterlock(params) {
  params = params || {};
  const hasAbove = params.tripAbove !== undefined;
  const hasBelow = params.tripBelow !== undefined;
  if (!hasAbove && !hasBelow) {
    throw new TypeError('[flowsheet/pid] at least one of tripAbove / tripBelow is required.');
  }
  if (hasAbove) assertFiniteNumber(params.tripAbove, 'tripAbove');
  if (hasBelow) assertFiniteNumber(params.tripBelow, 'tripBelow');
  if (typeof params.action !== 'string' || params.action.length === 0) {
    throw new TypeError('[flowsheet/pid] action string is required.');
  }
  const lock = {
    tripAbove: params.tripAbove,
    tripBelow: params.tripBelow,
    action: params.action,
    tripped: false,
    tripCount: 0,
    lastMeasured: null,
    honestyLabel: HONESTY_LABEL,
    disclaimer: DISCLAIMER
  };
  function isUnsafe(v) {
    return (hasAbove && v > params.tripAbove) || (hasBelow && v < params.tripBelow);
  }
  lock.update = function (measured) {
    assertFiniteNumber(measured, 'measured');
    lock.lastMeasured = measured;
    if (!lock.tripped && isUnsafe(measured)) {
      lock.tripped = true;
      lock.tripCount += 1;
    }
    return { tripped: lock.tripped, action: lock.tripped ? lock.action : null };
  };
  lock.reset = function (measured) {
    assertFiniteNumber(measured, 'measured');
    if (!lock.tripped) return true;
    if (isUnsafe(measured)) return false;
    lock.tripped = false;
    return true;
  };
  return lock;
}

module.exports = {
  HONESTY_LABEL: HONESTY_LABEL,
  DISCLAIMER: DISCLAIMER,
  createPID: createPID,
  checkAlarms: checkAlarms,
  createInterlock: createInterlock
};
})();
