/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/stream.js
 *
 * Stream model for the flowsheet (D2: Adopt).
 *   stream = { id, components[], molarFlows[] (kmol/h), T (K), P (bar), phase }
 * Units convention (locked): molar flows in kmol/h, T in K, P in bar.
 * Component IDs are the keys of thermo/components.json, with one engine-internal
 * pseudo-component permitted: "Inert" (lumped, N2-basis, MW 28.0134) — internal
 * to the methanol/ammonia routes only (must never be split off in the streams the
 * flowsheet wraps).
 *
 * INVALID streams are rejected by throwing — NaN or invalid values never
 * propagate downstream (NaN is never "carried forward").
 *
 * Model classification used by every stream:
 *   SIMPLIFIED STEADY-STATE / NOT MODELED / EQUILIBRIUM LIMIT — KINETICS NOT MODELED
 *   (flow carriers only; unit ops set the honesty label).
 */
(function () {
'use strict';


const path = require('path');
const fs = require('fs');

// ---------------------------------------------------------------------------
// Component database — MW table sourced from thermo/components.json.
// "Inert" is NOT a thermo key; it is the engine-internal lumped species used by
// the methanol (N2-basis) and ammonia routes. It is always present at MW 28.0134.
// ---------------------------------------------------------------------------
// Canonical MW source: thermo/components.json. Every value below must
// match it exactly (guarded by validation/vc-53.test.js). Guided solvers
// keep engine MWs for anchor lock; documented differences live in vc-53.
const COMPONENT_MW = Object.freeze({
  N2: 28.0134, O2: 31.998, Ar: 39.948,
  H2: 2.01588,
  CO: 28.0101, CO2: 44.0095,
  CH3OH: 32.0419, H2O: 18.0153, NH3: 17.0305,
  CH4: 16.0425,
  C6H6: 78.1118, C7H8: 92.1384,
  C2H5OH: 46.0684, CH3COOH: 60.052,
  C2H4: 28.0532, C3H6O: 58.0791, C3H8: 44.0956,
  Cl2: 70.906, HNO3: 63.0128, H2SO4: 98.0785,
  SO2: 64.066, SO3: 80.065,
  // engine-internal lumped species (N2-basis). NOT a thermo/components.json key.
  Inert: 28.0134
});

const INLINE_COMPONENT_KEYS = Object.keys(COMPONENT_MW);

// Load thermo/components.json (may be absent in a minimal checkout); fall back to the
// hard-coded key set. This is the canonical list of known component IDs.
let COMPONENT_KEYS = INLINE_COMPONENT_KEYS;
try {
  const dbPath = path.join(__dirname, '..', 'thermo', 'components.json');
  if (fs.existsSync(dbPath)) {
    const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    const dbKeys = Object.keys(db.components || {});
    if (dbKeys.length > 0 && JSON.stringify(dbKeys.sort()) === JSON.stringify(INLINE_COMPONENT_KEYS.sort())) {
      COMPONENT_KEYS = dbKeys;
    }
  }
} catch (_) { /* fall through to inline set */ }

const createComponentError = (key) =>
  new TypeError(`[flowsheet/stream] Unknown component ID "${key}". Component IDs must be keys of thermo/components.json (or the engine-internal "Inert").`);

const assertComponentId = (key) => {
  if (!COMPONENT_KEYS.includes(key)) throw createComponentError(key);
};

const assertNumber = (v, name) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError(`[flowsheet/stream] ${name} must be a finite number (got ${String(v)}).`);
  }
};

const assertNonNegativeFlow = (v, name) => {
  if (!Number.isFinite(v)) throw new TypeError(`[flowsheet/stream] ${name} must be a finite number.`);
  if (v < 0) throw new RangeError(`[flowsheet/stream] ${name} must be >= 0 (negative molar flow).`);
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
const validateStreamShape = (s, allowBad = false) => {
  // Returns { valid, errors }. Used by tests to inspect malformed input without
  // an exception when allowBad is set; otherwise throws on the first violation.
  const errors = [];
  if (!s || typeof s !== 'object') return { valid: false, errors: ['stream must be an object.'] };
  const id = s.id;
  if (id === undefined || id === null || (typeof id !== 'string' && typeof id !== 'number')) {
    errors.push('stream.id is required (string|number).');
  }
  const components = s.components;
  const molarFlows = s.molarFlows;
  if (!Array.isArray(components) || !Array.isArray(molarFlows)) {
    errors.push('stream.components and stream.molarFlows must be arrays.');
  } else if (components.length !== molarFlows.length) {
    errors.push(`stream.components (${components.length}) and stream.molarFlows (${molarFlows.length}) must have equal length.`);
  } else {
    components.forEach((c, i) => {
      if (typeof c !== 'string') errors.push(`components[${i}] must be a string.`);
      else assertComponentId(c);
    });
    molarFlows.forEach((f, i) => {
      assertNonNegativeFlow(f, `molarFlows[${i}]`);
      if (!Number.isFinite(f)) errors.push(`molarFlows[${i}] must be finite.`);
      if (f !== f) errors.push(`molarFlows[${i}] is NaN.`);
    });
  }
  assertNumber(s.T, 'T');
  if (s.T <= 0) errors.push('T must be > 0 (K).');
  assertNumber(s.P, 'P');
  if (s.P <= 0) errors.push('P must be > 0 (bar).');
  if (s.phase === undefined) errors.push('phase is required.');
  return { valid: errors.length === 0, errors };
};

const validateStream = (s) => {
  const { valid, errors } = validateStreamShape(s);
  if (!valid) throw new Error(`[flowsheet/stream] Invalid stream: ${errors.join(' ')}`);
  return s;
};

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------
const total = (molarFlows) => {
  validateStreamShape({ components: [], molarFlows, T: 298.15, P: 1.0, phase: 'unknown' });
  return molarFlows.reduce((a, b) => a + b, 0);
};

const mass = (molarFlows, components) => {
  if (!Array.isArray(components) || !Array.isArray(molarFlows) || components.length !== molarFlows.length) {
    throw new TypeError('[flowsheet/stream] mass() needs parallel components[] and molarFlows[].');
  }
  let m = 0;
  for (let i = 0; i < components.length; i++) {
    assertComponentId(components[i]);
    m += molarFlows[i] * COMPONENT_MW[components[i]];
  }
  return m;
};

// ---------------------------------------------------------------------------
// Stream model
// ---------------------------------------------------------------------------
const Stream = class {
  constructor({ id, components, molarFlows, T = 298.15, P = 1.0, phase = 'unknown' } = {}) {
    validateStream({ id, components, molarFlows, T, P, phase });
    this.id = String(id);
    this.components = [...components];
    this.molarFlows = molarFlows.map(Number); // kmol/h
    this.T = +T;                               // K
    this.P = +P;                               // bar
    this.phase = String(phase);
    Object.freeze(this);
  }

  static fromObject(o) {
    if (o instanceof Stream) return o;
    return new Stream(o);
  }

  toObject() {
    return {
      id: this.id,
      components: [...this.components],
      molarFlows: [...this.molarFlows],
      T: this.T,
      P: this.P,
      phase: this.phase
    };
  }

  get totalFlow() {
    return total(this.molarFlows);
  }

  get massFlow() {
    return mass(this.molarFlows, this.components);
  }

  clone() {
    return new Stream(this.toObject());
  }

  scale(factor) {
    if (!Number.isFinite(factor) || factor < 0) throw new TypeError('[flowsheet/stream] scale() factor must be a finite non-negative number.');
    return new Stream({
      id: this.id,
      components: this.components,
      molarFlows: this.molarFlows.map(x => x * factor),
      T: this.T,
      P: this.P,
      phase: this.phase
    });
  }
};

// Map-style helpers (component -> molarFlow) used by unit-op contracts.
const flowOf = (stream, componentId) => {
  const i = stream.components.indexOf(componentId);
  if (i < 0) return 0;
  return stream.molarFlows[i];
};

const setFlowOf = (stream, componentId, value) => {
  assertNonNegativeFlow(value, `${componentId} flow`);
  const i = stream.components.indexOf(componentId);
  if (i < 0) {
    throw new RangeError(`[flowsheet/unitop] component ${componentId} not present in stream ${stream.id} — cannot set a flow for an absent component.`);
  }
  stream.molarFlows[i] = value;
};

module.exports = Stream;
module.exports.Stream = Stream;
module.exports.COMPONENT_MW = COMPONENT_MW;
module.exports.COMPONENT_KEYS = COMPONENT_KEYS;
module.exports.total = total;
module.exports.mass = mass;
module.exports.flowOf = flowOf;
module.exports.setFlowOf = setFlowOf;
module.exports.validateStreamShape = validateStreamShape;
module.exports.validateStream = validateStream;
})();
