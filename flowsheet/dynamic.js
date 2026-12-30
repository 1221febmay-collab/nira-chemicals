/* NIRA Chemicals V10 — Phase 4, P4-1: DYNAMIC CORE
 * flowsheet/dynamic.js
 *
 * Sim clock + gas-buffer tank inventory (explicit Euler).
 * This is the first dynamic slice: ONE tank, prescribed flows, no solver
 * coupling yet. Multi-unit per-step solver integration is a later P4 slice
 * and is NOT faked here.
 *
 * Model (nitrogen buffer tank — a GAS buffer, not a liquid level):
 *   state  : n (kmol of gas in the tank)
 *   dn/dt  : inKmolH - outKmolH            (kmol/h; explicit Euler step)
 *   P      : n * 1000 * R * T / V / 1e5    (bar; ideal gas, T constant)
 *   time   : t in hours (flowsheet convention: kmol/h throughout)
 *
 * Assumptions, stated openly (see tank.disclaimer):
 *   - Isothermal: T_K is held constant (no energy balance yet).
 *   - Ideal gas: P from nRT/V (no PR fugacity yet).
 *   - Prescribed flows: in/out are given per step (no valve dynamics,
 *     no controller yet — PID is P4-2).
 *   - No silent defaults: every param required, invalid input THROWS.
 *
 * Units convention (locked, same as the flowsheet): molar flows kmol/h,
 * T in K, P in bar, V in m3, sim time in hours.
 * IIFE-wrapped so the file is browser-loadable later (P3-3 lesson:
 * top-level consts collide across classic scripts).
 */
(function () {
'use strict';

const R_GAS = 8.314462618; // J/(mol·K), CODATA 2018 (same value as thermo)

const HONESTY_LABEL = 'DYNAMIC — SIMPLIFIED';
const DISCLAIMER = 'Isothermal ideal-gas inventory only (T constant, P = nRT/V). '
  + 'Prescribed flows; no valve dynamics, no controller, no energy balance. '
  + 'PID control is P4-2; multi-unit per-step solver integration is a later P4 slice.';

function assertFiniteNumber(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError('[flowsheet/dynamic] ' + name + ' must be a finite number (got ' + String(v) + ').');
  }
}

function assertPositive(v, name) {
  assertFiniteNumber(v, name);
  if (v <= 0) {
    throw new RangeError('[flowsheet/dynamic] ' + name + ' must be > 0 (got ' + String(v) + ').');
  }
}

function assertNonNegative(v, name) {
  assertFiniteNumber(v, name);
  if (v < 0) {
    throw new RangeError('[flowsheet/dynamic] ' + name + ' must be >= 0 (got ' + String(v) + ').');
  }
}

function pressureBarFromMoles(nKmol, V_m3, T_K) {
  assertNonNegative(nKmol, 'nKmol');
  assertPositive(V_m3, 'V_m3');
  assertPositive(T_K, 'T_K');
  return (nKmol * 1000 * R_GAS * T_K) / V_m3 / 1e5;
}

function molesFromPressureBar(P_bar, V_m3, T_K) {
  assertNonNegative(P_bar, 'P_bar');
  assertPositive(V_m3, 'V_m3');
  assertPositive(T_K, 'T_K');
  return (P_bar * 1e5 * V_m3) / (R_GAS * T_K) / 1000;
}

function createClock(params) {
  params = params || {};
  assertPositive(params.dt_h, 'dt_h');
  const t0_h = params.t0_h === undefined ? 0 : params.t0_h;
  assertFiniteNumber(t0_h, 't0_h');
  const clock = { dt_h: params.dt_h, t_h: t0_h, step: 0 };
  clock.advance = function () {
    clock.t_h += clock.dt_h;
    clock.step += 1;
    return clock;
  };
  return clock;
}

function createGasBufferTank(params) {
  params = params || {};
  assertPositive(params.V_m3, 'V_m3');
  assertPositive(params.T_K, 'T_K');
  const hasN0 = params.n0_kmol !== undefined;
  const hasP0 = params.P0_bar !== undefined;
  if (hasN0 === hasP0) {
    throw new TypeError('[flowsheet/dynamic] exactly one of n0_kmol / P0_bar is required (got neither or both).');
  }
  const n_kmol = hasN0
    ? (assertNonNegative(params.n0_kmol, 'n0_kmol'), params.n0_kmol)
    : molesFromPressureBar(params.P0_bar, params.V_m3, params.T_K);
  return {
    V_m3: params.V_m3,
    T_K: params.T_K,
    n_kmol: n_kmol,
    P_bar: pressureBarFromMoles(n_kmol, params.V_m3, params.T_K),
    honestyLabel: HONESTY_LABEL,
    disclaimer: DISCLAIMER
  };
}

function stepTank(tank, flows, dt_h) {
  if (!tank || typeof tank.n_kmol !== 'number') {
    throw new TypeError('[flowsheet/dynamic] tank must be a createGasBufferTank state object.');
  }
  flows = flows || {};
  assertNonNegative(flows.inKmolH, 'inKmolH');
  assertNonNegative(flows.outKmolH, 'outKmolH');
  assertPositive(dt_h, 'dt_h');
  const dN_kmol = (flows.inKmolH - flows.outKmolH) * dt_h;
  tank.n_kmol += dN_kmol;
  tank.P_bar = pressureBarFromMoles(tank.n_kmol, tank.V_m3, tank.T_K);
  return { n_kmol: tank.n_kmol, P_bar: tank.P_bar, dN_kmol: dN_kmol };
}

function runTankTrajectory(tank, profile, dt_h, steps) {
  assertPositive(dt_h, 'dt_h');
  if (!Number.isInteger(steps) || steps < 0) {
    throw new TypeError('[flowsheet/dynamic] steps must be a non-negative integer (got ' + String(steps) + ').');
  }
  const clock = createClock({ dt_h: dt_h });
  const trajectory = [{ step: 0, t_h: clock.t_h, n_kmol: tank.n_kmol, P_bar: tank.P_bar }];
  for (let k = 0; k < steps; k++) {
    const flows = typeof profile === 'function'
      ? profile(k, clock.t_h)
      : profile;
    stepTank(tank, flows, dt_h);
    clock.advance();
    trajectory.push({ step: clock.step, t_h: clock.t_h, n_kmol: tank.n_kmol, P_bar: tank.P_bar });
  }
  return trajectory;
}

module.exports = {
  R_GAS: R_GAS,
  HONESTY_LABEL: HONESTY_LABEL,
  DISCLAIMER: DISCLAIMER,
  createClock: createClock,
  createGasBufferTank: createGasBufferTank,
  stepTank: stepTank,
  runTankTrajectory: runTankTrajectory,
  pressureBarFromMoles: pressureBarFromMoles,
  molesFromPressureBar: molesFromPressureBar
};
})();
