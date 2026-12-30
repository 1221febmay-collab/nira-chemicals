/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/units/native.js
 *
 * Native unit adapters for the flowsheet unit-op contract (D3: Adopt).
 * Each factory returns a schema-declared UnitOp whose resolve() is a pure
 * function (inlets[], params) => { outlets[], meta }. Params are declared and
 * validated by the UnitOp contract; the native functions themselves throw on
 * invalid parameters (fallback-trap rule).
 *
 *   Mixer   — combines >=2 inlets; throws on unequal P; outlet T from the
 *             adiabatic energy balance (P3-2, solverSignature 'adiabatic_mix').
 *   Flash   — PT flash via the Peng–Robinson EOS (P3-2, solverSignature
 *             'flash_pr'); T_K / P_bar are required params, never defaulted.
 *   Splitter— splits a single inlet into N outlets by fractions; fractions must
 *             sum to exactly 1. Throws on missing/invalid fractions.
 *   Separator — prescribed-recovery splitter (solverSignature
 *             'prescribed_recovery'). Never described as a FLASH.
 *   Heater  — heater/cooler, specified outletT_K, duty from ideal-gas Cp
 *             sensible-enthalpy integrals (solverSignature 'heater_cp').
 *             No pressure drop, phase change or area/LMTD sizing modeled.
 *   Valve   — specified outletP_bar let-down (solverSignature
 *             'valve_dp'). Joule-Thomson effect NOT modeled.
 *   Compressor — ideal-gas isentropic compression, specified
 *             outletP_bar + efficiency (solverSignature
 *             'compressor_isentropic_ig'). Real-gas Z, intercooling
 *             and surge NOT modeled.
 *   Pump    — incompressible liquid pressure rise, specified
 *             outletP_bar + efficiency + user density_kg_m3
 *             (solverSignature 'pump_incompressible'). Temperature
 *             rise and NPSH NOT modeled.
 *   Exchanger — 2 inlets [hot, cold] / 2 outlets [hotOut, coldOut],
 *             specified hotOutletT_K, duty + cold outlet from Cp
 *             integrals, countercurrent LMTD (solverSignature
 *             'exchanger_cp_lmtd'). Area only with user U_W_m2K;
 *             pressure drop, phase change, fouling NOT modeled.
 *   Reactor — stoichiometric, prescribed conversion of a named
 *             limiting component (solverSignature
 *             'reactor_prescribed_conversion'). Kinetics NOT
 *             modeled; duty only from sourced dHf data (none in
 *             components.json today, so duty is null + note and
 *             adiabatic mode refuses).
 *
 * All native units use the locked units convention: molar flow kmol/h, T K, P bar.
 */
(function () {
'use strict';


const { UnitOp, nativeUnits } = require('../unitop.js');
const Stream = require('../stream.js');
const { flashPT_PR } = require('../../thermo/pr.js');

// ---------------------------------------------------------------------------
// Mixer Op
// ---------------------------------------------------------------------------
const mixerOp = ({ id = 'MIX-1', inputs = ['IN-1', 'IN-2'], outputs = ['OUT'] } = {}) =>
  new UnitOp({
    id,
    kind: 'mixer',
    inputs,
    outputs,
    paramsSchema: {},
    resolve: (inlets, params) => {
      const r = nativeUnits.mixer(inlets, params);
      const meta = { solverSignature: 'mixer', T: r.outlets[0].T, P: inlets[0].P };
      if (r.meta) Object.assign(meta, r.meta);
      return { outlets: r.outlets, meta };
    },
    honestyLabel: 'TOPOLOGY ONLY'
  });

// ---------------------------------------------------------------------------
// Splitter Op
// ---------------------------------------------------------------------------
const splitterOp = ({ id = 'SPL-1', inputs = ['IN'], outputs = ['OUT-A', 'OUT-B'], paramsSchema = {} } = {}) =>
  new UnitOp({
    id,
    kind: 'splitter',
    inputs,
    outputs,
    paramsSchema,
    resolve: (inlets, params) => {
      const r = nativeUnits.splitter(inlets, params);
      return { outlets: r.outlets, meta: { solverSignature: 'splitter', fractions: params.fractions } };
    },
    honestyLabel: 'NOT MODELED'
  });

// ---------------------------------------------------------------------------
// Separator Op (prescribed-recovery splitter)
// ---------------------------------------------------------------------------
const separatorOp = ({ id = 'SEP-1', inputs = ['IN'], outputs = ['OVHD', 'BOT'], paramsSchema = {} } = {}) =>
  new UnitOp({
    id,
    kind: 'separator',
    inputs,
    outputs,
    paramsSchema,
    resolve: (inlets, params) => {
      const r = nativeUnits.separator(inlets, params);
      const meta = { solverSignature: 'prescribed_recovery', recovery: params.recovery };
      if (r.meta) Object.assign(meta, r.meta);
      return { outlets: r.outlets, meta };
    },
    honestyLabel: 'NOT MODELED'
  });

// ---------------------------------------------------------------------------
// Flash Op (P3-2) — PT flash backed by the Phase-2b Peng–Robinson EOS
// (thermo/pr.js flashPT_PR). solverSignature 'flash_pr'. T_K and P_bar are
// REQUIRED run parameters: no silent default, no clamp — a missing or invalid
// value throws (the schema enforces it on run(); resolve() re-checks because
// direct resolve() calls bypass run()).
// Split: L_i = (1 - beta) * F * x_i,  V_i = beta * F * y_i  (component-wise
// mass conserving by construction).
// ---------------------------------------------------------------------------
const FLASH_PARAMS_SCHEMA = Object.freeze({
  T_K: { required: true, type: 'number' },
  P_bar: { required: true, type: 'number' }
});

const flashOp = ({ id = 'FLASH-1', inputs = ['IN'], outputs = ['LIQ', 'VAP'], paramsSchema } = {}) =>
  new UnitOp({
    id,
    kind: 'flash',
    inputs,
    outputs,
    paramsSchema: { ...FLASH_PARAMS_SCHEMA, ...(paramsSchema || {}) },
    resolve: (inlets, params) => {
      if (!params || params.T_K === undefined || params.P_bar === undefined) {
        throw new ReferenceError('[flowsheet/native] flashOp: parameters "T_K" and "P_bar" are required. No silent default.');
      }
      const T_K = params.T_K;
      const P_bar = params.P_bar;
      if (!Number.isFinite(T_K) || !Number.isFinite(P_bar)) {
        throw new TypeError('[flowsheet/native] flashOp: "T_K" and "P_bar" must be finite numbers.');
      }
      const feed = inlets[0];
      const comps = feed.components;
      const zIn = feed.molarFlows;
      const totalFeed = zIn.reduce((a, b) => a + b, 0);
      if (!(totalFeed > 0)) {
        throw new Error('[flowsheet/native] flashOp: feed total molar flow must be positive.');
      }
      const z = zIn.map(v => v / totalFeed);
      let r;
      try {
        r = flashPT_PR(comps, z, T_K, P_bar, { tolerance: 1e-9, maxIterations: 100 });
      } catch (e) {
        throw new Error(`[flowsheet/native] flashOp: flashPT_PR failed — ${e.message}`);
      }
      const beta = r.beta || 0;
      const liqMolar = comps.map((c, i) => (r.x[i] || 0) * (1 - beta) * totalFeed);
      const vapMolar = comps.map((c, i) => (r.y[i] || 0) * beta * totalFeed);
      return {
        outlets: [
          new Stream({ id: `${id}-LIQ`, components: comps, molarFlows: liqMolar, T: T_K, P: P_bar, phase: 'liquid' }),
          new Stream({ id: `${id}-VAP`, components: comps, molarFlows: vapMolar, T: T_K, P: P_bar, phase: 'vapor' })
        ],
        meta: { solverSignature: 'flash_pr', T_K, P_bar, beta, converged: r.converged }
      };
    },
    honestyLabel: 'SIMPLIFIED STEADY-STATE'
  });

// ---------------------------------------------------------------------------
// Heater/cooler Op — specified outletT_K (required, never defaulted);
// duty computed in unitop.js from ideal-gas Cp sensible-enthalpy
// integrals and reported in meta.dutyKw (positive = heat added).
// ---------------------------------------------------------------------------
const HEATER_PARAMS_SCHEMA = Object.freeze({
  outletT_K: { required: true, type: 'number' }
});

const heaterOp = ({ id = 'HX-1', inputs = ['IN'], outputs = ['OUT'], paramsSchema } = {}) =>
  new UnitOp({
    id,
    kind: 'heater',
    inputs,
    outputs,
    paramsSchema: { ...HEATER_PARAMS_SCHEMA, ...(paramsSchema || {}) },
    resolve: (inlets, params) => {
      const r = nativeUnits.heater(inlets, params);
      const meta = { solverSignature: 'heater_cp' };
      if (r.meta) Object.assign(meta, r.meta);
      return { outlets: r.outlets, meta };
    },
    honestyLabel: 'SIMPLIFIED STEADY-STATE'
  });

// ---------------------------------------------------------------------------
// Valve Op — specified outletP_bar (required, never defaulted), enforced
// 0 < outletP_bar < inlet P in unitop.js. Joule-Thomson NOT modeled.
// ---------------------------------------------------------------------------
const VALVE_PARAMS_SCHEMA = Object.freeze({
  outletP_bar: { required: true, type: 'number' }
});

const valveOp = ({ id = 'VALVE-1', inputs = ['IN'], outputs = ['OUT'], paramsSchema } = {}) =>
  new UnitOp({
    id,
    kind: 'valve',
    inputs,
    outputs,
    paramsSchema: { ...VALVE_PARAMS_SCHEMA, ...(paramsSchema || {}) },
    resolve: (inlets, params) => {
      const r = nativeUnits.valve(inlets, params);
      const meta = { solverSignature: 'valve_dp' };
      if (r.meta) Object.assign(meta, r.meta);
      return { outlets: r.outlets, meta };
    },
    honestyLabel: 'SIMPLIFIED STEADY-STATE'
  });

// ---------------------------------------------------------------------------
// Compressor Op — specified outletP_bar + isentropic efficiency (both
// required, never defaulted); ideal-gas isentropic model in unitop.js,
// shaft work + discharge T in meta.
// ---------------------------------------------------------------------------
const COMPRESSOR_PARAMS_SCHEMA = Object.freeze({
  outletP_bar: { required: true, type: 'number' },
  efficiency: { required: true, type: 'number' }
});

const compressorOp = ({ id = 'COMP-1', inputs = ['IN'], outputs = ['OUT'], paramsSchema } = {}) =>
  new UnitOp({
    id,
    kind: 'compressor',
    inputs,
    outputs,
    paramsSchema: { ...COMPRESSOR_PARAMS_SCHEMA, ...(paramsSchema || {}) },
    resolve: (inlets, params) => {
      const r = nativeUnits.compressor(inlets, params);
      const meta = { solverSignature: 'compressor_isentropic_ig' };
      if (r.meta) Object.assign(meta, r.meta);
      return { outlets: r.outlets, meta };
    },
    honestyLabel: 'SIMPLIFIED STEADY-STATE'
  });

// ---------------------------------------------------------------------------
// Pump Op — specified outletP_bar + efficiency + user-supplied
// density_kg_m3 (all required, never defaulted); incompressible model
// in unitop.js, shaft work in meta.
// ---------------------------------------------------------------------------
const PUMP_PARAMS_SCHEMA = Object.freeze({
  outletP_bar: { required: true, type: 'number' },
  efficiency: { required: true, type: 'number' },
  density_kg_m3: { required: true, type: 'number' }
});

const pumpOp = ({ id = 'PUMP-1', inputs = ['IN'], outputs = ['OUT'], paramsSchema } = {}) =>
  new UnitOp({
    id,
    kind: 'pump',
    inputs,
    outputs,
    paramsSchema: { ...PUMP_PARAMS_SCHEMA, ...(paramsSchema || {}) },
    resolve: (inlets, params) => {
      const r = nativeUnits.pump(inlets, params);
      const meta = { solverSignature: 'pump_incompressible' };
      if (r.meta) Object.assign(meta, r.meta);
      return { outlets: r.outlets, meta };
    },
    honestyLabel: 'SIMPLIFIED STEADY-STATE'
  });


// ---------------------------------------------------------------------------
// Heat exchanger Op — 2 inlets [hot, cold] / 2 outlets [hotOut, coldOut],
// specified hotOutletT_K (required, never defaulted), optional user
// U_W_m2K for area; duty/LMTD computed in unitop.js.
// ---------------------------------------------------------------------------
const EXCHANGER_PARAMS_SCHEMA = Object.freeze({
  hotOutletT_K: { required: true, type: 'number' },
  U_W_m2K: { required: false, type: 'number' }
});

const exchangerOp = ({ id = 'E-1', inputs = ['HOT-IN', 'COLD-IN'], outputs = ['HOT-OUT', 'COLD-OUT'], paramsSchema } = {}) =>
  new UnitOp({
    id,
    kind: 'exchanger',
    inputs,
    outputs,
    paramsSchema: { ...EXCHANGER_PARAMS_SCHEMA, ...(paramsSchema || {}) },
    resolve: (inlets, params) => {
      const r = nativeUnits.exchanger(inlets, params);
      const meta = { solverSignature: 'exchanger_cp_lmtd' };
      if (r.meta) Object.assign(meta, r.meta);
      return { outlets: r.outlets, meta };
    },
    honestyLabel: 'SIMPLIFIED STEADY-STATE'
  });

// ---------------------------------------------------------------------------
// Reactor Op — stoichiometric prescribed conversion: stoichiometry
// {component: nu}, limitingComponent and conversion required (never
// defaulted); optional mode 'isothermal' (default) / 'adiabatic'.
// Mass balance, extent and refusals computed in unitop.js.
// ---------------------------------------------------------------------------
const REACTOR_PARAMS_SCHEMA = Object.freeze({
  stoichiometry: { required: true, type: 'object' },
  limitingComponent: { required: true, type: 'string' },
  conversion: { required: true, type: 'number', bounds: [0, 1] },
  mode: { required: false, type: 'string' }
});

const reactorOp = ({ id = 'RX-1', inputs = ['IN'], outputs = ['OUT'], paramsSchema } = {}) =>
  new UnitOp({
    id,
    kind: 'reactor',
    inputs,
    outputs,
    paramsSchema: { ...REACTOR_PARAMS_SCHEMA, ...(paramsSchema || {}) },
    resolve: (inlets, params) => {
      const r = nativeUnits.reactor(inlets, params);
      const meta = { solverSignature: 'reactor_prescribed_conversion' };
      if (r.meta) Object.assign(meta, r.meta);
      return { outlets: r.outlets, meta };
    },
    honestyLabel: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION'
  });

// ---------------------------------------------------------------------------
// Pre-built native unit factories (reusable by the wrapper units).
// ---------------------------------------------------------------------------
const NATIVE = Object.freeze({
  mixerOp,
  splitterOp,
  separatorOp,
  flashOp,
  heaterOp,
  valveOp,
  compressorOp,
  pumpOp,
  exchangerOp,
  reactorOp
});

module.exports = { mixerOp, splitterOp, separatorOp, flashOp, heaterOp, valveOp, compressorOp, pumpOp, exchangerOp, reactorOp, NATIVE };
})();
