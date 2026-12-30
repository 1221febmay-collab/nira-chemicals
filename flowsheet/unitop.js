/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/unitop.js
 *
 * Unit-op contract (D3: Adopt). Every unit in the flowsheet is a pure function:
 *     (inlets[], declaredParams) => { outlets[], duties, warnings, meta }
 *
 * Contracts are schema-declared and THROW on missing or invalid parameters.
 * The fallback-trap rule is hard: NO silent default, NO silent clamp, NO
 * fallback value. Params must be present, finite, and in-band. If a parameter
 * is absent or out of band the unit throws rather than guessing.
 *
 * Every unit carries an honestyLabel (from the locked vocabulary) that flows
 * downstream with the streams it emits. The label is read by the solver and
 * written to the FlowsheetResult meta.
 *
 *  honestyLabel vocabulary:
 *    EQUILIBRIUM LIMIT — KINETICS NOT MODELED
 *    SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION
 *    SIMPLIFIED STEADY-STATE
 *    NOT MODELED
 *    TOPOLOGY ONLY
 */
(function () {
'use strict';


const path = require('path');
const fs = require('fs');

const Stream = require('./stream.js');
const { cpIG, enthalpyIG, getComponent } = require('../thermo/ideal.js');

// ---------------------------------------------------------------------------
// Honesty labels (locked vocabulary). Adding a label here is the ONLY sanctioned
// way to extend the vocabulary.
// ---------------------------------------------------------------------------
const HONESTY_LABELS = Object.freeze({
  'EQUILIBRIUM LIMIT — KINETICS NOT MODELED':
    'EQUILIBRIUM LIMIT — KINETICS NOT MODELED (chemical equilibrium limit only; all kinetics, rate laws, and VLE model details unmodeled)',
  'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION':
    'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION (prescribed single-pass conversion; no kinetics or equilibrium prediction)',
  'SIMPLIFIED STEADY-STATE':
    'SIMPLIFIED STEADY-STATE (simplified steady-state material and energy balance; no dynamics)',
  'NOT MODELED':
    'NOT MODELED (this stream carries no solved exercise; only topology/QoS)',
  'TOPOLOGY ONLY':
    'TOPOLOGY ONLY (structural stream; no physics solved)'
});

const HONESTY_SET = new Set(Object.keys(HONESTY_LABELS));
const HONESTY_LABELS_COPY = Object.freeze(JSON.parse(JSON.stringify(HONESTY_LABELS)));

// Named honesty labels for type checking.
const LABEL_ENUM = Object.freeze({
  EQUILIBRIUM_LIMIT_KINETICS_NOT_MODELED: 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED',
  SIMPLIFIED_STEADY_STATE_PRESCRIBED_CONVERSION: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION',
  SIMPLIFIED_STEADY_STATE: 'SIMPLIFIED STEADY-STATE',
  NOT_MODELED: 'NOT MODELED',
  TOPOLOGY_ONLY: 'TOPOLOGY ONLY'
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const assertFinite = (v, name) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError(`[flowsheet/unitop] Parameter "${name}" must be a finite number (got ${String(v)}).`);
  }
};
const assertInBand = (v, name, bounds) => {
  assertFinite(v, name);
  const [lo, hi] = bounds;
  if (v < lo || v > hi) {
    throw new RangeError(`[flowsheet/unitop] Parameter "${name}" = ${v} is outside declared bounds [${lo}, ${hi}].`);
  }
};
const assertPresent = (v, name) => {
  if (v === undefined || v === null) {
    throw new ReferenceError(`[flowsheet/unitop] Missing required parameter "${name}". Fallback / silent default is suppressed.`);
  }
};

// Declared param descriptor:
//   { name, type: 'number'|'boolean', required: boolean, bounds: [lo,hi] (for numbers) }
const assertParams = (params, schema) => {
  if (params === undefined) params = {};
  for (const name of Object.keys(schema)) {
    const d = schema[name];
    if (d.required && (params[name] === undefined || params[name] === null)) {
      throw new ReferenceError(`[flowsheet/unitop] Missing required parameter "${name}".`);
    }
    if (params[name] === undefined || params[name] === null) continue; // optional, absent -> undefined is fine
    const val = params[name];
    if (d.type === 'number') {
      assertFinite(val, name);
      if (d.bounds) assertInBand(val, name, d.bounds);
    } else if (d.type === 'boolean') {
      if (typeof val !== 'boolean') throw new TypeError(`[flowsheet/unitop] Parameter "${name}" must be a boolean.`);
    } else if (d.type === 'string') {
      if (typeof val !== 'string') throw new TypeError(`[flowsheet/unitop] Parameter "${name}" must be a string.`);
    }
  }
  // Reject private keys (fallback-trap: nothing hidden may be passed through).
  for (const key of Object.keys(params)) {
    if (!schema[key]) throw new TypeError(`[flowsheet/unitop] Unexpected parameter "${key}" — schema declares only ${Object.keys(schema).join(', ')}.`);
  }
};

// ---------------------------------------------------------------------------
// UnitOp: schema-declared pure unit.
// ---------------------------------------------------------------------------
class UnitOp {
  constructor({ id, kind, inputs, outputs, paramsSchema, resolve, honestyLabel }) {
    if (!HONESTY_SET.has(honestyLabel)) {
      throw new Error(`[flowsheet/unitop] Invalid honestyLabel "${honestyLabel}". Must be one of: ${Object.keys(HONESTY_LABELS).join(', ')}.`);
    }
    this.id = id;
    this.kind = kind || id;
    this.inputs = Array.isArray(inputs) ? [...inputs] : [String(inputs)];
    this.outputs = Array.isArray(outputs) ? [...outputs] : [String(outputs)];
    this.paramsSchema = paramsSchema || {};
    // resolve: (inlets: Stream[], params) => UnitResult
    this.resolve = resolve;
    this.honestyLabel = honestyLabel;
  }

  validateParams(params) {
    return assertParams(params, this.paramsSchema);
  }

  run(inlets, params) {
    if (!Array.isArray(inlets) || inlets.length === 0) {
      throw new TypeError(`[flowsheet/unitop] Unit "${this.id}" requires at least one inlet stream.`);
    }
    if (inlets.length < this.inputs.length) {
      throw new Error(`[flowsheet/unitop] Unit "${this.id}" declared ${this.inputs.length} inlet(s) (${this.inputs.join(', ')}) but received ${inlets.length}.`);
    }
    this.validateParams(params);
    const result = this.resolve(inlets, params);
    if (!result || typeof result !== 'object') throw new TypeError(`[flowsheet/unitop] Unit "${this.id}" resolve() must return an object.`);
    if (!Array.isArray(result.outlets) || result.outlets.length < this.outputs.length) {
      throw new Error(`[flowsheet/unitop] Unit "${this.id}" resolve() must return outlets[] with at least ${this.outputs.length} element(s).`);
    }
    return result;
  }

  get meta() {
    return { id: this.id, kind: this.kind, honestyLabel: this.honestyLabel };
  }

  static fromFunction(spec) {
    return new UnitOp(spec);
  }
}

// ---------------------------------------------------------------------------
// Flow-sheet "recipe" factories used by the wrapper units.
// ---------------------------------------------------------------------------

/** Mixer: adiabatic mixing (P3-2). Outlet T comes from the sensible-heat energy
 *  balance T_out = Sum(n_i * Cp_i * T_i) / Sum(n_i * Cp_i) with ideal-gas Cp
 *  (thermo/ideal.js cpIG, molar basis, each inlet stream evaluated at its own
 *  T). Inlet pressures must be EQUAL: pressure let-down / compression between
 *  streams is not modeled, so a P mismatch throws rather than silently
 *  picking one inlet's pressure.
 *  Cp basis note (Q-1): the methanol "Inert" pseudo-component is a lump on an
 *  N2 basis and carries no Cp polynomial of its own; its Cp is taken as
 *  Cp(N2) and the substitution is reported in meta.warnings. Any other
 *  component without Cp data throws — a value is never invented. */
const CP_LUMP_BASIS = Object.freeze({ Inert: 'N2' });

const mixerCp = (comp, T) => {
  try {
    return cpIG(comp, T, 'molar');
  } catch (e) {
    const basis = CP_LUMP_BASIS[comp];
    if (!basis) throw e;
    return cpIG(basis, T, 'molar');
  }
};

const mixer = (inlets, params) => {
  if (inlets.length < 2) throw new Error('[flowsheet/unitop] Mixer requires >= 2 inlets (fresh + recycle) to be topologically meaningful; single-stream mixer is a topology-only no-op.');
  const P0 = inlets[0].P;
  for (const s of inlets) {
    if (s.P !== P0) throw new Error('[flowsheet/unitop] Mixer: inlet pressures differ — pressure let-down / compression between streams is not modeled.');
  }
  const components = [];
  const molarFlows = [];
  const totals = {};
  inlets.forEach(s => {
    if (s.components.length !== s.molarFlows.length) throw new Error('[flowsheet/unitop] Mixer: inlet stream has mismatched components/molarFlows.');
    s.components.forEach((c, i) => {
      totals[c] = (totals[c] || 0) + (s.molarFlows[i] || 0);
    });
  });
  Object.keys(totals).sort().forEach(c => {
    components.push(c); molarFlows.push(totals[c]);
  });
  // Adiabatic energy balance over the inlets (sensible heat only; no heat of
  // mixing, no reaction, no shaft work — SIMPLIFIED STEADY-STATE).
  let num = 0;
  let den = 0;
  const lumpedUsed = new Set();
  inlets.forEach(s => {
    s.components.forEach((c, i) => {
      const n = s.molarFlows[i] || 0;
      if (n <= 0) return;
      if (CP_LUMP_BASIS[c]) lumpedUsed.add(c);
      const cp = mixerCp(c, s.T);
      if (!Number.isFinite(cp) || cp <= 0) {
        throw new Error(`[flowsheet/unitop] Mixer: Cp data missing or invalid for component "${c}" — adiabatic mixing requires thermo data.`);
      }
      num += n * cp * s.T;
      den += n * cp;
    });
  });
  if (den <= 0) throw new Error('[flowsheet/unitop] Mixer: sensible-heat denominator is zero — adiabatic mixing undefined (no flow or no Cp).');
  const T_out = num / den;
  const meta = { solverSignature: 'adiabatic_mix', T_out };
  if (lumpedUsed.size) {
    meta.warnings = [...lumpedUsed].map(c =>
      `Mixer: Cp(${c}) taken as Cp(${CP_LUMP_BASIS[c]}) — "${c}" is a lumped pseudo-component on an ${CP_LUMP_BASIS[c]} basis and has no Cp polynomial of its own (Q-1).`);
  }
  return { outlets: [new Stream({ id: 'MIX-OUT', components, molarFlows, T: T_out, P: P0, phase: inlets[0].phase })], meta };
};

/** Splitter: one inlet -> N outlets by per-outlet fractions; fractions must sum to exactly 1. */
const splitter = (inlets, params) => {
  const fracs = params.fractions;
  if (!Array.isArray(fracs)) throw new TypeError('[flowsheet/unitop] Splitter requires declared param fractions (array, one fraction per outlet).');
  if (fracs.length < 2) throw new Error('[flowsheet/unitop] Splitter requires >= 2 outlet fractions.');
  for (let k = 0; k < fracs.length; k++) {
    if (!Number.isFinite(fracs[k]) || fracs[k] < 0 || fracs[k] > 1) {
      throw new RangeError(`[flowsheet/unitop] Splitter: fractions[${k}] = ${fracs[k]} must be in [0,1].`);
    }
  }
  const sum = fracs.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 1e-12) throw new RangeError('[flowsheet/unitop] Splitter: fractions sum must be 1 (exactly 1.0), got ' + sum + '. Silent clamp is suppressed.');
  const inlet = inlets[0];
  const outlets = fracs.map((f, k) => new Stream({
    id: `SPLIT-${k}`,
    components: inlet.components.slice(),
    molarFlows: inlet.molarFlows.map(v => (v || 0) * f),
    T: inlet.T,
    P: inlet.P,
    phase: inlet.phase
  }));
  return { outlets };
};

/** Separator = prescribed-recovery splitter (solverSignature 'prescribed_recovery'; NEVER describe as FLASH). */
const separator = (inlets, params) => {
  const recovery = params.recovery;
  if (!Array.isArray(recovery) || recovery.length !== inlets[0].components.length) {
    throw new TypeError('[flowsheet/unitop] Separator requires declared param recovery (array, per component).');
  }
  const sum = recovery.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(sum)) throw new RangeError('[flowsheet/unitop] Separator: recovery values must be finite.');
  for (let i = 0; i < recovery.length; i++) {
    if (recovery[i] < 0 || recovery[i] > 1) throw new RangeError(`[flowsheet/unitop] Separator: recovery[${i}] = ${recovery[i]} must be in [0,1].`);
  }
  const outLength = inlets[0].components.length;
  const overheadComponents = [];
  const overheadMolarFlows = [];
  const bottomsComponents = [];
  const bottomsMolarFlows = [];
  inlets[0].components.forEach((c, i) => {
    const f = inlets[0].molarFlows[i] || 0;
    const rec = recovery[i];
    const ovhd = f * (rec > 0 ? rec : 0);
    const bot = f - ovhd;
    if (ovhd > 0) { overheadComponents.push(c); overheadMolarFlows.push(ovhd); }
    if (bot > 0) { bottomsComponents.push(c); bottomsMolarFlows.push(bot); }
  });
  return {
    outlets: [
      new Stream({ id: 'SEP-OVHD', components: overheadComponents, molarFlows: overheadMolarFlows, T: inlets[0].T, P: inlets[0].P, phase: 'vapor' }),
      new Stream({ id: 'SEP-BOT', components: bottomsComponents, molarFlows: bottomsMolarFlows, T: inlets[0].T, P: inlets[0].P, phase: 'liquid' })
    ],
    meta: { solverSignature: 'prescribed_recovery', recovery }
  };
};

/** Heater/cooler: specified outlet temperature, duty from ideal-gas Cp
 *  sensible-enthalpy integrals (thermo/ideal.js enthalpyIG, same Cp basis
 *  as the mixer adiabatic balance). Composition, molar flows, pressure and
 *  phase pass through unchanged: NO pressure drop, NO phase change, NO
 *  heat-transfer area / LMTD sizing is modeled (SIMPLIFIED STEADY-STATE).
 *  Duty sign: positive = heat added (heater), negative = heat removed
 *  (cooler). dutyKw = Sum(n_i[kmol/h] * dH_i[kJ/mol]) / 3.6.
 *  Cp validity: inlet T and outletT_K must both lie inside every flowing
 *  component's cp_ideal_gas T range from thermo/components.json —
 *  enthalpyIG itself extrapolates silently, so the range is enforced
 *  here and an out-of-range temperature throws naming the component and
 *  its range (a Cp value is never invented or extrapolated). The
 *  "Inert" lump takes Cp(N2) exactly as in the mixer (Q-1), reported in
 *  meta.warnings. */
const heater = (inlets, params) => {
  if (!Array.isArray(inlets) || inlets.length !== 1) {
    throw new Error('[flowsheet/unitop] Heater/cooler requires exactly 1 inlet.');
  }
  const outletT_K = params ? params.outletT_K : undefined;
  if (outletT_K === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Heater/cooler: parameter "outletT_K" is required. No silent default.');
  }
  if (!Number.isFinite(outletT_K) || outletT_K <= 0) {
    throw new TypeError('[flowsheet/unitop] Heater/cooler: "outletT_K" must be a finite number > 0 (K).');
  }
  const inlet = inlets[0];
  if (inlet.components.length !== inlet.molarFlows.length) {
    throw new Error('[flowsheet/unitop] Heater/cooler: inlet stream has mismatched components/molarFlows.');
  }
  let dutyKw = 0;
  const lumpedUsed = new Set();
  inlet.components.forEach((c, i) => {
    const n = inlet.molarFlows[i] || 0;
    if (n <= 0) return;
    const basis = CP_LUMP_BASIS[c] || c;
    if (CP_LUMP_BASIS[c]) lumpedUsed.add(c);
    let rec;
    try {
      rec = getComponent(basis);
    } catch (e) {
      throw new Error('[flowsheet/unitop] Heater/cooler: Cp data missing for component "' + c + '" — duty cannot be computed without thermo data.');
    }
    const cp = rec && rec.cp_ideal_gas;
    if (!cp) {
      throw new Error('[flowsheet/unitop] Heater/cooler: Cp data missing for component "' + c + '" — duty cannot be computed without thermo data.');
    }
    [inlet.T, outletT_K].forEach((T) => {
      if (Number.isFinite(cp.T_min_K) && T < cp.T_min_K) {
        throw new RangeError('[flowsheet/unitop] Heater/cooler: T = ' + T + ' K is below the Cp data range for "' + c + '" (' + cp.T_min_K + '-' + cp.T_max_K + ' K) — extrapolation is refused.');
      }
      if (Number.isFinite(cp.T_max_K) && T > cp.T_max_K) {
        throw new RangeError('[flowsheet/unitop] Heater/cooler: T = ' + T + ' K is above the Cp data range for "' + c + '" (' + cp.T_min_K + '-' + cp.T_max_K + ' K) — extrapolation is refused.');
      }
    });
    const dH = enthalpyIG(basis, outletT_K).h_sensible_kj_mol
      - enthalpyIG(basis, inlet.T).h_sensible_kj_mol;
    if (!Number.isFinite(dH)) {
      throw new Error('[flowsheet/unitop] Heater/cooler: Cp data invalid for component "' + c + '" — duty cannot be computed.');
    }
    dutyKw += n * dH / 3.6;
  });
  const meta = { solverSignature: 'heater_cp', outletT_K, dutyKw };
  if (lumpedUsed.size) {
    meta.warnings = [...lumpedUsed].map(c =>
      `Heater/cooler: Cp(${c}) taken as Cp(${CP_LUMP_BASIS[c]}) — "${c}" is a lumped pseudo-component on an ${CP_LUMP_BASIS[c]} basis and has no Cp polynomial of its own (Q-1).`);
  }
  return {
    outlets: [new Stream({
      id: 'HX-OUT',
      components: inlet.components.slice(),
      molarFlows: inlet.molarFlows.slice(),
      T: outletT_K,
      P: inlet.P,
      phase: inlet.phase
    })],
    meta
  };
};

/** Valve: specified outlet pressure (pressure let-down only).
 *  Composition, molar flows, temperature and phase pass through
 *  unchanged. The Joule-Thomson temperature change is NOT modeled and
 *  no Cv / flow-capacity relation is claimed (SIMPLIFIED STEADY-STATE).
 *  Requires 0 < outletP_bar < inlet P; equal or higher outlet pressure
 *  throws (a valve cannot raise pressure — that would be a compressor). */
const valve = (inlets, params) => {
  if (!Array.isArray(inlets) || inlets.length !== 1) {
    throw new Error('[flowsheet/unitop] Valve requires exactly 1 inlet.');
  }
  const outletP_bar = params ? params.outletP_bar : undefined;
  if (outletP_bar === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Valve: parameter "outletP_bar" is required. No silent default.');
  }
  if (!Number.isFinite(outletP_bar) || outletP_bar <= 0) {
    throw new TypeError('[flowsheet/unitop] Valve: "outletP_bar" must be a finite number > 0 (bar).');
  }
  const inlet = inlets[0];
  if (!(outletP_bar < inlet.P)) {
    throw new RangeError('[flowsheet/unitop] Valve: outletP_bar (' + outletP_bar + ' bar) must be below inlet pressure (' + inlet.P + ' bar) — a valve only lets pressure down.');
  }
  return {
    outlets: [new Stream({
      id: 'VALVE-OUT',
      components: inlet.components.slice(),
      molarFlows: inlet.molarFlows.slice(),
      T: inlet.T,
      P: outletP_bar,
      phase: inlet.phase
    })],
    meta: {
      solverSignature: 'valve_dp',
      outletP_bar,
      deltaP_bar: inlet.P - outletP_bar,
      note: 'Joule-Thomson temperature change NOT modeled; outlet T equals inlet T.'
    }
  };
};

/** Compressor: ideal-gas isentropic compression to a specified outlet
 *  pressure with user-supplied isentropic efficiency.
 *  Method (stated, simplified): mixture molar Cp at INLET temperature
 *  from thermo/ideal.js cpIG (mole-weighted over flowing components;
 *  "Inert" lump takes Cp(N2), Q-1, reported in meta.warnings);
 *  gamma = Cp_mix / (Cp_mix - R); T2s = T1 * (P2/P1)^((gamma-1)/gamma);
 *  T2 = T1 + (T2s - T1) / efficiency; shaft work from ideal-gas
 *  sensible-enthalpy integrals T1 -> T2 (same Cp basis as heater):
 *  workKw = Sum(n_i[kmol/h] * dH_i[kJ/mol]) / 3.6.
 *  Cp validity: inlet T and computed outlet T must lie inside every
 *  flowing component's cp_ideal_gas range — extrapolation refused,
 *  exactly as the heater. Real-gas compressibility (Z), intercooling,
 *  surge/stall and mechanical losses beyond the stated efficiency are
 *  NOT modeled. Discharge T above 473.15 K (200 C) raises a meta
 *  warning (single-stage limit sanity), it is not silently accepted. */
const R_J_MOL_K = 8.314462618;
const COMPRESSOR_DISCHARGE_WARN_K = 473.15;
const compressor = (inlets, params) => {
  if (!Array.isArray(inlets) || inlets.length !== 1) {
    throw new Error('[flowsheet/unitop] Compressor requires exactly 1 inlet.');
  }
  const outletP_bar = params ? params.outletP_bar : undefined;
  const efficiency = params ? params.efficiency : undefined;
  if (outletP_bar === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Compressor: parameter "outletP_bar" is required. No silent default.');
  }
  if (efficiency === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Compressor: parameter "efficiency" is required. No silent default.');
  }
  if (!Number.isFinite(outletP_bar) || outletP_bar <= 0) {
    throw new TypeError('[flowsheet/unitop] Compressor: "outletP_bar" must be a finite number > 0 (bar).');
  }
  if (!Number.isFinite(efficiency) || efficiency <= 0 || efficiency > 1) {
    throw new TypeError('[flowsheet/unitop] Compressor: "efficiency" (isentropic) must be in (0, 1].');
  }
  const inlet = inlets[0];
  if (inlet.components.length !== inlet.molarFlows.length) {
    throw new Error('[flowsheet/unitop] Compressor: inlet stream has mismatched components/molarFlows.');
  }
  if (!(outletP_bar > inlet.P)) {
    throw new RangeError('[flowsheet/unitop] Compressor: outletP_bar (' + outletP_bar + ' bar) must be above inlet pressure (' + inlet.P + ' bar) — a compressor raises pressure; use a valve to let it down.');
  }
  const flowing = [];
  const lumpedUsed = new Set();
  let totalFlow = 0;
  inlet.components.forEach((c, i) => {
    const n = inlet.molarFlows[i] || 0;
    if (n <= 0) return;
    const basis = CP_LUMP_BASIS[c] || c;
    if (CP_LUMP_BASIS[c]) lumpedUsed.add(c);
    let rec;
    try { rec = getComponent(basis); } catch (e) { rec = null; }
    const cp = rec && rec.cp_ideal_gas;
    if (!cp) {
      throw new Error('[flowsheet/unitop] Compressor: Cp data missing for component "' + c + '" — gamma cannot be computed without thermo data.');
    }
    flowing.push({ c, basis, n, cp });
    totalFlow += n;
  });
  if (!(totalFlow > 0)) {
    throw new Error('[flowsheet/unitop] Compressor: inlet total molar flow must be positive.');
  }
  const checkCpRange = (T) => {
    flowing.forEach(({ c, cp }) => {
      if (Number.isFinite(cp.T_min_K) && T < cp.T_min_K) {
        throw new RangeError('[flowsheet/unitop] Compressor: T = ' + T + ' K is below the Cp data range for "' + c + '" (' + cp.T_min_K + '-' + cp.T_max_K + ' K) — extrapolation is refused.');
      }
      if (Number.isFinite(cp.T_max_K) && T > cp.T_max_K) {
        throw new RangeError('[flowsheet/unitop] Compressor: T = ' + T + ' K is above the Cp data range for "' + c + '" (' + cp.T_min_K + '-' + cp.T_max_K + ' K) — extrapolation is refused.');
      }
    });
  };
  checkCpRange(inlet.T);
  let cpMix = 0;
  flowing.forEach(({ basis, n }) => { cpMix += n * cpIG(basis, inlet.T, 'molar'); });
  cpMix /= totalFlow;
  if (!Number.isFinite(cpMix) || cpMix <= R_J_MOL_K) {
    throw new Error('[flowsheet/unitop] Compressor: mixture Cp invalid — gamma cannot be computed.');
  }
  const gamma = cpMix / (cpMix - R_J_MOL_K);
  const pressureRatio = outletP_bar / inlet.P;
  const outletTIsentropic_K = inlet.T * Math.pow(pressureRatio, (gamma - 1) / gamma);
  const outletT_K = inlet.T + (outletTIsentropic_K - inlet.T) / efficiency;
  checkCpRange(outletT_K);
  let workKw = 0;
  flowing.forEach(({ basis, n }) => {
    const dH = enthalpyIG(basis, outletT_K).h_sensible_kj_mol
      - enthalpyIG(basis, inlet.T).h_sensible_kj_mol;
    workKw += n * dH / 3.6;
  });
  const warnings = [...lumpedUsed].map(c =>
    `Compressor: Cp(${c}) taken as Cp(${CP_LUMP_BASIS[c]}) — "${c}" is a lumped pseudo-component on an ${CP_LUMP_BASIS[c]} basis and has no Cp polynomial of its own (Q-1).`);
  if (outletT_K > COMPRESSOR_DISCHARGE_WARN_K) {
    warnings.push('Compressor: discharge temperature ' + outletT_K.toFixed(1)
      + ' K exceeds 473.15 K (200 C) — check single-stage limits, seals and intercooling; intercooling is NOT modeled here.');
  }
  const meta = {
    solverSignature: 'compressor_isentropic_ig',
    outletP_bar, efficiency, pressureRatio, gamma,
    cpMix_J_mol_K: cpMix, outletTIsentropic_K, outletT_K, workKw,
    note: 'Ideal-gas isentropic model, gamma from mixture Cp at inlet T. Real-gas Z, intercooling, surge and mechanical losses beyond stated efficiency NOT modeled.'
  };
  if (warnings.length) meta.warnings = warnings;
  return {
    outlets: [new Stream({
      id: 'COMP-OUT',
      components: inlet.components.slice(),
      molarFlows: inlet.molarFlows.slice(),
      T: outletT_K,
      P: outletP_bar,
      phase: inlet.phase
    })],
    meta
  };
};

/** Pump: incompressible liquid pressure rise to a specified outlet
 *  pressure. Shaft work = m_dot * dP / (rho * efficiency), with
 *  m_dot from stream.js mass() (kg/h), dP in Pa (bar * 1e5),
 *  workKw = m_dot[kg/h]/3600 * dP[Pa] / (rho[kg/m3] * eta) / 1000.
 *  Liquid density is a REQUIRED user parameter: thermo/components.json
 *  carries no sourced liquid-density data, so no density is invented
 *  or defaulted. Temperature rise, NPSH/cavitation, head curves and
 *  viscosity effects are NOT modeled; outlet T equals inlet T. */
const pump = (inlets, params) => {
  if (!Array.isArray(inlets) || inlets.length !== 1) {
    throw new Error('[flowsheet/unitop] Pump requires exactly 1 inlet.');
  }
  const outletP_bar = params ? params.outletP_bar : undefined;
  const efficiency = params ? params.efficiency : undefined;
  const density = params ? params.density_kg_m3 : undefined;
  if (outletP_bar === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Pump: parameter "outletP_bar" is required. No silent default.');
  }
  if (efficiency === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Pump: parameter "efficiency" is required. No silent default.');
  }
  if (density === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Pump: parameter "density_kg_m3" is required (user-supplied liquid density; no density database is claimed). No silent default.');
  }
  if (!Number.isFinite(outletP_bar) || outletP_bar <= 0) {
    throw new TypeError('[flowsheet/unitop] Pump: "outletP_bar" must be a finite number > 0 (bar).');
  }
  if (!Number.isFinite(efficiency) || efficiency <= 0 || efficiency > 1) {
    throw new TypeError('[flowsheet/unitop] Pump: "efficiency" must be in (0, 1].');
  }
  if (!Number.isFinite(density) || density <= 0) {
    throw new TypeError('[flowsheet/unitop] Pump: "density_kg_m3" must be a finite number > 0 (kg/m3).');
  }
  const inlet = inlets[0];
  if (!(outletP_bar > inlet.P)) {
    throw new RangeError('[flowsheet/unitop] Pump: outletP_bar (' + outletP_bar + ' bar) must be above inlet pressure (' + inlet.P + ' bar) — a pump raises pressure; use a valve to let it down.');
  }
  const massFlowKgH = inlet.massFlow;
  if (!Number.isFinite(massFlowKgH) || massFlowKgH <= 0) {
    throw new Error('[flowsheet/unitop] Pump: inlet mass flow must be positive.');
  }
  const deltaP_bar = outletP_bar - inlet.P;
  const workKw = (massFlowKgH / 3600) * (deltaP_bar * 1e5) / (density * efficiency) / 1000;
  return {
    outlets: [new Stream({
      id: 'PUMP-OUT',
      components: inlet.components.slice(),
      molarFlows: inlet.molarFlows.slice(),
      T: inlet.T,
      P: outletP_bar,
      phase: inlet.phase
    })],
    meta: {
      solverSignature: 'pump_incompressible',
      outletP_bar, efficiency, density_kg_m3: density, deltaP_bar,
      massFlowKgH, workKw,
      note: 'Incompressible model with user-supplied density. Temperature rise, NPSH/cavitation, head curves and viscosity effects NOT modeled; outlet T equals inlet T.'
    }
  };
};

/** Heat exchanger: two inlets in documented order [hot, cold], two
 *  outlets in matching order [hotOut, coldOut]. Primary specification
 *  is hotOutletT_K (required, never defaulted) — the same specified-
 *  outlet-temperature convention as the heater/cooler, so the duty is
 *  determined directly from the hot side and the cold outlet follows
 *  from the energy balance; no approach/duty guessing. Duty (positive
 *  kW transferred hot -> cold) and cold outlet T come from ideal-gas
 *  Cp sensible-enthalpy integrals (thermo/ideal.js enthalpyIG, heater
 *  basis; cold outlet by bisection on its enthalpy integral).
 *  Compositions, molar flows, pressures and phases pass through
 *  unchanged on BOTH sides: NO pressure drop, NO phase change, NO
 *  fouling is modeled (SIMPLIFIED STEADY-STATE). Countercurrent LMTD
 *  is computed from the four terminal temperatures. Area is computed
 *  ONLY when the user supplies optional U_W_m2K (A = Q/(U*LMTD));
 *  without U no area is invented (meta.area_m2 = null + areaNote).
 *  Feasibility is enforced plainly: hot inlet must be hotter than
 *  cold inlet, hotOutletT_K must cool the hot side yet stay above
 *  the cold inlet (cold-end approach > 0), and the computed cold
 *  outlet must stay below the hot inlet (hot-end approach > 0) —
 *  any temperature cross throws. Cp validity: every terminal
 *  temperature must lie inside every flowing component's
 *  cp_ideal_gas range on its side — extrapolation refused naming
 *  component and range, exactly as the heater. "Inert" lump takes
 *  Cp(N2) (Q-1), reported in meta.warnings. */
const exchangerSide = (stream, sideLabel) => {
  if (stream.components.length !== stream.molarFlows.length) {
    throw new Error('[flowsheet/unitop] Heat exchanger: ' + sideLabel + ' inlet stream has mismatched components/molarFlows.');
  }
  const flowing = [];
  const lumpedUsed = new Set();
  let totalFlow = 0;
  stream.components.forEach((c, i) => {
    const n = stream.molarFlows[i] || 0;
    if (n <= 0) return;
    const basis = CP_LUMP_BASIS[c] || c;
    if (CP_LUMP_BASIS[c]) lumpedUsed.add(c);
    let rec;
    try { rec = getComponent(basis); } catch (e) { rec = null; }
    const cp = rec && rec.cp_ideal_gas;
    if (!cp) {
      throw new Error('[flowsheet/unitop] Heat exchanger: Cp data missing for component "' + c + '" on the ' + sideLabel + ' side — duty cannot be computed without thermo data.');
    }
    flowing.push({ c, basis, n, cp });
    totalFlow += n;
  });
  if (!(totalFlow > 0)) {
    throw new Error('[flowsheet/unitop] Heat exchanger: ' + sideLabel + ' inlet total molar flow must be positive.');
  }
  const checkCpRange = (T) => {
    flowing.forEach(({ c, cp }) => {
      if (Number.isFinite(cp.T_min_K) && T < cp.T_min_K) {
        throw new RangeError('[flowsheet/unitop] Heat exchanger: T = ' + T + ' K is below the Cp data range for "' + c + '" (' + cp.T_min_K + '-' + cp.T_max_K + ' K) on the ' + sideLabel + ' side — extrapolation is refused.');
      }
      if (Number.isFinite(cp.T_max_K) && T > cp.T_max_K) {
        throw new RangeError('[flowsheet/unitop] Heat exchanger: T = ' + T + ' K is above the Cp data range for "' + c + '" (' + cp.T_min_K + '-' + cp.T_max_K + ' K) on the ' + sideLabel + ' side — extrapolation is refused.');
      }
    });
  };
  // Sensible-enthalpy rate of the side at T, kW relative to enthalpyIG datum.
  const enthalpyRateKw = (T) => flowing.reduce((sum, { basis, n }) =>
    sum + n * enthalpyIG(basis, T).h_sensible_kj_mol / 3.6, 0);
  return { stream, flowing, lumpedUsed, totalFlow, checkCpRange, enthalpyRateKw };
};

const exchanger = (inlets, params) => {
  if (!Array.isArray(inlets) || inlets.length !== 2) {
    throw new Error('[flowsheet/unitop] Heat exchanger requires exactly 2 inlets in order [hot, cold].');
  }
  const hotOutletT_K = params ? params.hotOutletT_K : undefined;
  const U = params ? params.U_W_m2K : undefined;
  if (hotOutletT_K === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Heat exchanger: parameter "hotOutletT_K" is required. No silent default.');
  }
  if (!Number.isFinite(hotOutletT_K) || hotOutletT_K <= 0) {
    throw new TypeError('[flowsheet/unitop] Heat exchanger: "hotOutletT_K" must be a finite number > 0 (K).');
  }
  if (U !== undefined && (!Number.isFinite(U) || U <= 0)) {
    throw new TypeError('[flowsheet/unitop] Heat exchanger: optional "U_W_m2K" must be a finite number > 0 (W/m2/K) when supplied.');
  }
  const hot = exchangerSide(inlets[0], 'hot');
  const cold = exchangerSide(inlets[1], 'cold');
  const ThIn = inlets[0].T;
  const TcIn = inlets[1].T;
  if (!(ThIn > TcIn)) {
    throw new RangeError('[flowsheet/unitop] Heat exchanger: hot inlet T (' + ThIn + ' K) must be above cold inlet T (' + TcIn + ' K) — inlets are in order [hot, cold] and heat only flows hot to cold.');
  }
  if (!(hotOutletT_K < ThIn)) {
    throw new RangeError('[flowsheet/unitop] Heat exchanger: hotOutletT_K (' + hotOutletT_K + ' K) must be below hot inlet T (' + ThIn + ' K) — the hot side must cool; use a heater/cooler for utility heating.');
  }
  if (!(hotOutletT_K > TcIn)) {
    throw new RangeError('[flowsheet/unitop] Heat exchanger: temperature cross — hotOutletT_K (' + hotOutletT_K + ' K) must stay above cold inlet T (' + TcIn + ' K) for a positive cold-end approach.');
  }
  hot.checkCpRange(ThIn);
  hot.checkCpRange(hotOutletT_K);
  cold.checkCpRange(TcIn);
  const dutyKw = hot.enthalpyRateKw(ThIn) - hot.enthalpyRateKw(hotOutletT_K);
  if (!Number.isFinite(dutyKw) || !(dutyKw > 0)) {
    throw new Error('[flowsheet/unitop] Heat exchanger: computed duty is not positive — check flows and temperatures.');
  }
  // Cold outlet: enthalpy rise must equal dutyKw. Bracket is bounded by
  // the hot inlet (hot-end approach > 0) and by cold-side Cp T_max.
  let cpMaxCold = Infinity;
  let cpMaxComp = null;
  cold.flowing.forEach(({ c, cp }) => {
    if (Number.isFinite(cp.T_max_K) && cp.T_max_K < cpMaxCold) {
      cpMaxCold = cp.T_max_K;
      cpMaxComp = { c, cp };
    }
  });
  const coldBaseKw = cold.enthalpyRateKw(TcIn);
  const targetKw = coldBaseKw + dutyKw;
  const bracketHi = Math.min(ThIn, cpMaxCold);
  if (cold.enthalpyRateKw(bracketHi) < targetKw) {
    if (cpMaxCold < ThIn && cpMaxComp) {
      throw new RangeError('[flowsheet/unitop] Heat exchanger: cold outlet would exceed the Cp data range for "' + cpMaxComp.c + '" (' + cpMaxComp.cp.T_min_K + '-' + cpMaxComp.cp.T_max_K + ' K) on the cold side — extrapolation is refused; reduce duty or hot-side cooling.');
    }
    throw new RangeError('[flowsheet/unitop] Heat exchanger: temperature cross — duty ' + dutyKw + ' kW would heat the cold side to/past the hot inlet T (' + ThIn + ' K); reduce hot-side cooling or increase cold flow.');
  }
  let lo = TcIn;
  let hi = bracketHi;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (cold.enthalpyRateKw(mid) < targetKw) lo = mid; else hi = mid;
  }
  const coldOutletT_K = (lo + hi) / 2;
  cold.checkCpRange(coldOutletT_K);
  const approachHotEnd_K = ThIn - coldOutletT_K;
  const approachColdEnd_K = hotOutletT_K - TcIn;
  if (!(approachHotEnd_K > 0) || !(approachColdEnd_K > 0)) {
    throw new RangeError('[flowsheet/unitop] Heat exchanger: temperature cross — terminal approaches must be positive (hot end ' + approachHotEnd_K + ' K, cold end ' + approachColdEnd_K + ' K).');
  }
  const lmtd_K = Math.abs(approachHotEnd_K - approachColdEnd_K) < 1e-12
    ? approachHotEnd_K
    : (approachHotEnd_K - approachColdEnd_K) / Math.log(approachHotEnd_K / approachColdEnd_K);
  const lumpedUsed = new Set([...hot.lumpedUsed, ...cold.lumpedUsed]);
  const meta = {
    solverSignature: 'exchanger_cp_lmtd',
    hotOutletT_K,
    coldOutletT_K,
    dutyKw,
    lmtd_K,
    approachHotEnd_K,
    approachColdEnd_K,
    area_m2: U !== undefined ? dutyKw * 1000 / (U * lmtd_K) : null,
    note: 'Countercurrent LMTD from terminal temperatures; Cp sensible-heat integrals only. Pressure drop, phase change and fouling NOT modeled; compositions, flows, pressures and phases unchanged on both sides.'
  };
  if (U !== undefined) meta.U_W_m2K = U;
  else meta.areaNote = 'Area not computed: supply optional U_W_m2K (overall heat-transfer coefficient) to size area as A = Q/(U*LMTD); no U value is assumed.';
  if (lumpedUsed.size) {
    meta.warnings = [...lumpedUsed].map(c =>
      `Heat exchanger: Cp(${c}) taken as Cp(${CP_LUMP_BASIS[c]}) — "${c}" is a lumped pseudo-component on an ${CP_LUMP_BASIS[c]} basis and has no Cp polynomial of its own (Q-1).`);
  }
  return {
    outlets: [
      new Stream({
        id: 'HX-HOT-OUT',
        components: inlets[0].components.slice(),
        molarFlows: inlets[0].molarFlows.slice(),
        T: hotOutletT_K,
        P: inlets[0].P,
        phase: inlets[0].phase
      }),
      new Stream({
        id: 'HX-COLD-OUT',
        components: inlets[1].components.slice(),
        molarFlows: inlets[1].molarFlows.slice(),
        T: coldOutletT_K,
        P: inlets[1].P,
        phase: inlets[1].phase
      })
    ],
    meta
  };
};

/** Stoichiometric reactor: ONE user-specified reaction at prescribed
 *  conversion of a named limiting component (solverSignature
 *  'reactor_prescribed_conversion'; label SIMPLIFIED STEADY-STATE —
 *  PRESCRIBED CONVERSION). Kinetics, equilibrium, selectivity and
 *  pressure drop are NOT modeled; this does NOT replace the guided
 *  Methanol / Ammonia templates.
 *  Params: stoichiometry {component: nu} (reactants nu < 0, products
 *  nu > 0), limitingComponent (must be a reactant), conversion in
 *  [0, 1] of the limiting component, optional mode 'isothermal'
 *  (default) or 'adiabatic'.
 *  Extent = inlet limiting flow * conversion / |nu_limiting|;
 *  outlet_i = inlet_i + nu_i * extent. Refusals (never silently
 *  fixed): unknown component, zero/non-finite coefficient, no
 *  reactant or no product, mass-unbalanced reaction (sum nu_i*MW_i
 *  must be ~0; imbalance reported), limiting component absent/zero
 *  in feed, any outlet flow < 0 (component named).
 *  Energy: sourced standard formation enthalpies live in
 *  thermo/components.json as delta_hf_298_15_kj_mol (gas phase,
 *  298.15 K, NIST SRD 69 per-component delta_hf_source; reference
 *  elements H2/N2/O2/Ar/Cl2 are 0 by definition). Reaction enthalpy
 *  dHrxn = sum(nu_i * dHf_i) kJ per kmol extent. Isothermal duty
 *  dutyKw = extent * dHrxn / 3.6 (negative = exothermic, heat must
 *  be REMOVED to hold T; positive = endothermic, heat added).
 *  Adiabatic mode: dutyKw = 0 and outlet T solves the sensible-
 *  enthalpy balance sum_out(n*h(Tout)) = sum_in(n*h(Tin))
 *  - extent*dHrxn/3.6 via Cp integrals (enthalpyIG), bracketed by
 *  the outlet components' Cp ranges — a Tout outside those ranges
 *  refuses naming the component/range, never extrapolates.
 *  A species without dHf data: isothermal dutyKw null + dutyNote,
 *  adiabatic refuses naming the species. Duty is never invented. */
const DHF_FIELDS = ['delta_hf_298_15_kj_mol', 'dhf_kj_mol', 'dHf_kj_mol', 'delta_hf_kj_mol', 'formation_enthalpy_kj_mol'];
const reactor = (inlets, params) => {
  if (!Array.isArray(inlets) || inlets.length !== 1) {
    throw new Error('[flowsheet/unitop] Reactor requires exactly 1 inlet.');
  }
  const p = params || {};
  const stoich = p.stoichiometry;
  if (!stoich || typeof stoich !== 'object' || Array.isArray(stoich)
      || Object.keys(stoich).length === 0) {
    throw new ReferenceError('[flowsheet/unitop] Reactor: parameter "stoichiometry" is required (object mapping component -> coefficient, reactants negative, products positive). No silent default.');
  }
  const limiting = p.limitingComponent;
  if (typeof limiting !== 'string' || limiting.length === 0) {
    throw new ReferenceError('[flowsheet/unitop] Reactor: parameter "limitingComponent" is required (component name). No silent default.');
  }
  const conversion = p.conversion;
  if (conversion === undefined) {
    throw new ReferenceError('[flowsheet/unitop] Reactor: parameter "conversion" is required. No silent default.');
  }
  if (!Number.isFinite(conversion) || conversion < 0 || conversion > 1) {
    throw new RangeError('[flowsheet/unitop] Reactor: "conversion" must be a finite number in [0, 1] (got ' + String(conversion) + ').');
  }
  const mode = p.mode === undefined ? 'isothermal' : p.mode;
  if (mode !== 'isothermal' && mode !== 'adiabatic') {
    throw new RangeError('[flowsheet/unitop] Reactor: "mode" must be "isothermal" or "adiabatic" (got ' + String(p.mode) + ').');
  }
  const MW = Stream.COMPONENT_MW;
  let hasReactant = false;
  let hasProduct = false;
  let massImbalance = 0;
  let massScale = 0;
  Object.keys(stoich).forEach((c) => {
    if (!Object.prototype.hasOwnProperty.call(MW, c)) {
      throw new Error('[flowsheet/unitop] Reactor: unknown component "' + c + '" in stoichiometry — not a builder component.');
    }
    const nu = stoich[c];
    if (!Number.isFinite(nu) || nu === 0) {
      throw new TypeError('[flowsheet/unitop] Reactor: stoichiometric coefficient for "' + c + '" must be a finite non-zero number (got ' + String(nu) + ').');
    }
    if (nu < 0) hasReactant = true; else hasProduct = true;
    massImbalance += nu * MW[c];
    massScale += Math.abs(nu) * MW[c];
  });
  if (!hasReactant || !hasProduct) {
    throw new Error('[flowsheet/unitop] Reactor: stoichiometry needs at least one reactant (nu < 0) and one product (nu > 0).');
  }
  if (Math.abs(massImbalance) > Math.max(1e-3, 1e-4 * massScale)) {
    throw new Error('[flowsheet/unitop] Reactor: reaction is not mass-balanced — sum(nu*MW) = '
      + massImbalance.toFixed(6) + ' kg per kmol of extent (must be ~0). Fix the coefficients; the imbalance is never silently corrected.');
  }
  if (!Object.prototype.hasOwnProperty.call(stoich, limiting) || !(stoich[limiting] < 0)) {
    throw new Error('[flowsheet/unitop] Reactor: limitingComponent "' + limiting + '" must be a reactant in the stoichiometry (nu < 0).');
  }
  const inlet = inlets[0];
  if (inlet.components.length !== inlet.molarFlows.length) {
    throw new Error('[flowsheet/unitop] Reactor: inlet stream has mismatched components/molarFlows.');
  }
  const inletFlow = {};
  inlet.components.forEach((c, i) => { inletFlow[c] = (inletFlow[c] || 0) + (inlet.molarFlows[i] || 0); });
  const limitingFlow = inletFlow[limiting] || 0;
  if (!(limitingFlow > 0)) {
    throw new Error('[flowsheet/unitop] Reactor: limiting component "' + limiting + '" is absent or zero in the feed — conversion of nothing is refused.');
  }
  // Reaction enthalpy only from sourced dHf data, when it exists.
  const missingDhf = [];
  let dHrxn = 0;
  Object.keys(stoich).forEach((c) => {
    let rec = null;
    try { rec = getComponent(c); } catch (e) { rec = null; }
    let dhf;
    if (rec) {
      for (const f of DHF_FIELDS) {
        if (Number.isFinite(rec[f])) { dhf = rec[f]; break; }
      }
    }
    if (dhf === undefined) missingDhf.push(c);
    else dHrxn += stoich[c] * dhf;
  });
  if (mode === 'adiabatic' && missingDhf.length) {
    throw new Error('[flowsheet/unitop] Reactor: adiabatic mode refused — no formation-enthalpy (dHf) data in thermo/components.json for: '
      + missingDhf.join(', ') + '. Reaction heat cannot be computed without sourced data; use isothermal mode.');
  }
  const extentKmolH = limitingFlow * conversion / Math.abs(stoich[limiting]);
  const outComponents = inlet.components.slice();
  Object.keys(stoich).forEach((c) => {
    if (!outComponents.includes(c)) outComponents.push(c);
  });
  const outFlows = outComponents.map((c) => {
    const v = (inletFlow[c] || 0) + (stoich[c] || 0) * extentKmolH;
    if (v < -1e-12) {
      throw new RangeError('[flowsheet/unitop] Reactor: outlet flow of "' + c + '" would be negative ('
        + v.toFixed(6) + ' kmol/h) at conversion ' + conversion + ' of "' + limiting
        + '" — reduce conversion or increase the "' + c + '" feed.');
    }
    return v < 0 ? 0 : v;
  });
  const reactionDutyKw = missingDhf.length ? null : extentKmolH * dHrxn / 3.6;
  let outletT_K = inlet.T;
  let dutyKw = reactionDutyKw;
  if (mode === 'adiabatic') {
    dutyKw = 0;
    const flowingIn = inlet.components
      .map((c, i) => ({ c, n: inlet.molarFlows[i] || 0 })).filter((x) => x.n > 0);
    const flowingOut = outComponents
      .map((c, i) => ({ c, n: outFlows[i] || 0 })).filter((x) => x.n > 0);
    const cpOf = (c) => {
      const basis = CP_LUMP_BASIS[c] || c;
      let rec = null;
      try { rec = getComponent(basis); } catch (e) { rec = null; }
      const cp = rec && rec.cp_ideal_gas;
      if (!cp) {
        throw new Error('[flowsheet/unitop] Reactor: Cp data missing for component "' + c + '" — adiabatic outlet T cannot be computed without thermo data.');
      }
      return { basis, cp };
    };
    flowingIn.forEach(({ c }) => {
      const { cp } = cpOf(c);
      if ((Number.isFinite(cp.T_min_K) && inlet.T < cp.T_min_K)
          || (Number.isFinite(cp.T_max_K) && inlet.T > cp.T_max_K)) {
        throw new RangeError('[flowsheet/unitop] Reactor: inlet T = ' + inlet.T + ' K is outside the Cp data range for "' + c + '" (' + cp.T_min_K + '-' + cp.T_max_K + ' K) — extrapolation is refused.');
      }
    });
    let tLo = 1;
    let tHi = Infinity;
    let loComp = null;
    let hiComp = null;
    flowingOut.forEach(({ c }) => {
      const { cp } = cpOf(c);
      if (Number.isFinite(cp.T_min_K) && cp.T_min_K > tLo) { tLo = cp.T_min_K; loComp = c; }
      if (Number.isFinite(cp.T_max_K) && cp.T_max_K < tHi) { tHi = cp.T_max_K; hiComp = c; }
    });
    const sensKw = (flowing, T) => flowing.reduce((sum, { c, n }) =>
      sum + n * enthalpyIG(cpOf(c).basis, T).h_sensible_kj_mol / 3.6, 0);
    const targetKw = sensKw(flowingIn, inlet.T) - reactionDutyKw;
    const hLo = sensKw(flowingOut, tLo);
    const hHi = sensKw(flowingOut, tHi);
    if (!(targetKw >= hLo && targetKw <= hHi)) {
      throw new RangeError('[flowsheet/unitop] Reactor: adiabatic outlet T would lie outside the Cp data ranges (bracket ' + tLo + '-' + tHi + ' K, limited by "' + (targetKw < hLo ? loComp : hiComp) + '") — extrapolation is refused; reduce conversion or use isothermal mode.');
    }
    let lo = tLo;
    let hi = tHi;
    for (let it = 0; it < 200; it++) {
      const mid = 0.5 * (lo + hi);
      if (sensKw(flowingOut, mid) < targetKw) lo = mid; else hi = mid;
    }
    outletT_K = 0.5 * (lo + hi);
  }
  const meta = {
    solverSignature: 'reactor_prescribed_conversion',
    stoichiometry: Object.assign({}, stoich),
    limitingComponent: limiting,
    conversion,
    mode,
    extentKmolH,
    dutyKw,
    reactionDutyKw,
    outletT_K,
    note: 'Prescribed conversion only: kinetics, equilibrium, selectivity and pressure drop NOT modeled. Does not replace the guided Methanol / Ammonia templates.'
  };
  if (reactionDutyKw === null) {
    meta.dutyNote = 'Reaction duty not computed: no formation-enthalpy (dHf) data in thermo/components.json for: '
      + missingDhf.join(', ') + '; no duty is invented. Isothermal outlet T equals inlet T.';
  } else if (mode === 'isothermal') {
    meta.dutyNote = 'dutyKw sign: negative = exothermic (heat to remove), positive = endothermic (heat to add), from sourced delta_hf_298_15_kj_mol in thermo/components.json.';
  } else {
    meta.dutyNote = 'Adiabatic: dutyKw = 0; reactionDutyKw is the isothermal-equivalent reaction heat rate (negative = exothermic) taken up as sensible enthalpy of the outlet.';
  }
  return {
    outlets: [new Stream({
      id: 'RX-OUT',
      components: outComponents,
      molarFlows: outFlows,
      T: outletT_K,
      P: inlet.P,
      phase: inlet.phase
    })],
    meta
  };
};

const nativeUnits = Object.freeze({
  mixer,
  splitter,
  separator,
  heater,
  valve,
  compressor,
  pump,
  exchanger,
  reactor
});

module.exports = {
  HONESTY_LABELS,
  LABEL_ENUM,
  HONESTY_SET,
  UnitOp,
  nativeUnits,
  mixer,
  splitter,
  separator,
  heater,
  valve,
  compressor,
  pump,
  exchanger,
  reactor,
  assertParams,
  assertInBand,
  assertPresent
};
})();
