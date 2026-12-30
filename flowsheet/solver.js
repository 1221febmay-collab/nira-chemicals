/* NIRA Chemicals V10 — Phase 3, P3-1: FLOWSHEET ENGINE CORE
 * flowsheet/solver.js
 *
 * Sequential-modular solver with Wegstein acceleration (D4: Adopt).
 *
 * Contract:
 *   solveSequentialModular({
 *     units: [ UnitOp | { id, op, in: [names], out: [names], params }, ... ],
 *       // UnitOp instances (inputs/outputs/run) and plain descriptors are both
 *       // accepted; units MUST be listed in topological order (tear edges are
 *       // resolved by the tear iteration, not by the static order).
 *     feeds: { streams: [ Stream ], names?: [string] },
 *       // fixed inlet streams, anchored by stream id.
 *     tears: [ { name, component?, driverUnitId? }, ... ],
 *       // a tear is produced by exactly one driver unit and consumed by others.
 *     driverMap?: { [tearName]: driverUnitId },
 *       // alternative to tear.driverUnitId. When neither is given, the driver
 *       // is DERIVED from the unit graph: the unique unit whose outputs
 *       // include the tear stream (P3-2). The Wegstein component is NOT
 *       // derived — which species' fixed point to accelerate is a declared
 *       // numerical choice (tear.component or the global component).
 *     component?: string,
 *       // default scalar species for tears that do not carry their own.
 *     tol: 1e-10,             // kmol/h fixed-point tolerance (full tear vector)
 *     maxIterations: 200
 *   })
 *
 * Convergence: Wegstein accelerates the tear's driver component; the stop
 * test is the full tear-stream vector (max |delta| over all components of
 * successive guesses), so no component can drift while the driver is still.
 *
 * Returns { converged, iterations, residual, streams, tearValues, diagnostics }.
 * Non-convergence is reported as converged:false with streams: null — a
 * number is NEVER invented for a non-converged stream value.
 */
(function () {
'use strict';


const Stream = require('./stream.js');
const { flowOf, setFlowOf } = Stream;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const componentFlow = (stream, comp) => {
  if (!stream || !Array.isArray(stream.components)) return 0;
  const i = stream.components.indexOf(comp);
  return i >= 0 ? stream.molarFlows[i] : 0;
};

const cloneStream = (s) => new Stream(s.toObject());

// WKB: one step of Wegstein for solving x = g(x), using the secant through
// (x_prev, g_prev) and (x_curr, g_curr). g = driver-outlet value as a function
// of the current tear guess. For a linear g the secant fixed-point is exact in
// one step; for smooth nonlinear g it accelerates convergence strongly.
function wegsteinStep({ xCurr, gCurr, xPrev, gPrev }) {
  const dx = xCurr - xPrev;
  const dg = gCurr - gPrev;
  // Fallback / early iterations: no meaningful secant yet -> plain iteration.
  if (!Number.isFinite(dx) || Math.abs(dx) < 1e-14) return gCurr;
  const slope = dg / dx; // secant slope of g
  if (!Number.isFinite(slope) || Math.abs(1.0 - slope) < 1e-14) return gCurr;
  // Wegstein q-factor form of the same secant fixed point:
  //   xNext = q*xCurr + (1-q)*gCurr,  q = slope/(slope-1).
  // q is clamped to the textbook bounds [-5, 0] (audit fix, vc-58):
  // slope -> 1- otherwise sends q -> -infinity and the extrapolated
  // guess explodes (measured: slope 0.999 gave xNext ~1000 from x~1);
  // slope > 1 or slope < 0 gives q > 0, clamped to plain iteration.
  // The fixed point itself is unchanged — only the step is bounded.
  let q = slope / (slope - 1.0);
  if (!Number.isFinite(q)) return gCurr;
  q = Math.min(0, Math.max(-5, q));
  let xNext = q * xCurr + (1.0 - q) * gCurr;
  if (!Number.isFinite(xNext)) xNext = gCurr; // extrapolate to non-finite -> fallback
  // Clamp to a sane physical envelope (kmol/h). Never invent an extreme.
  xNext = Math.max(0, xNext);
  if (xNext > 1e9) return gCurr;
  return xNext;
}

// Max |a-b| over the union of two streams' components (kmol/h).
const vectorDelta = (a, b) => {
  const comps = new Set([...(a ? a.components : []), ...(b ? b.components : [])]);
  let m = 0;
  for (const c of comps) {
    const d = Math.abs(componentFlow(a, c) - componentFlow(b, c));
    if (d > m) m = d;
  }
  return m;
};

// ---------------------------------------------------------------------------
// Solver
// ---------------------------------------------------------------------------
const solveSequentialModular = ({
  units = [],
  feeds = { streams: [], names: [] },
  tears = [],
  driverMap = {},
  component, // default scalar species for tears (kmol/h)
  tol = 1e-10,
  maxIterations = 200
} = {}) => {
  if (!Array.isArray(units) || units.length === 0) {
    throw new TypeError('[flowsheet/solver] solveSequentialModular requires >= 1 unit.');
  }
  if (!feeds || !Array.isArray(feeds.streams) || feeds.streams.length === 0) {
    throw new TypeError('[flowsheet/solver] solveSequentialModular requires >= 1 feed stream.');
  }
  if (!Array.isArray(tears) || tears.length === 0) {
    throw new TypeError('[flowsheet/solver] solveSequentialModular requires >= 1 tear stream.');
  }

  // ---- Normalize units to one internal shape -------------------------------
  const normUnits = units.map(u => {
    const inNames = u.inputs || u.in;
    const outNames = u.outputs || u.out;
    if (!u.id || !Array.isArray(inNames) || !Array.isArray(outNames)) {
      throw new TypeError(`[flowsheet/solver] Unit "${u && u.id}" must declare id, inputs/in and outputs/out.`);
    }
    const params = u.params || {};
    let call;
    if (typeof u.run === 'function') call = (inlets) => u.run(inlets, params);
    else if (u.op && typeof u.op.run === 'function') call = (inlets) => u.op.run(inlets, params);
    else throw new TypeError(`[flowsheet/solver] Unit "${u.id}" has no run() (UnitOp) or op.run() (descriptor).`);
    return { id: u.id, inNames, outNames, call };
  });
  const unitById = {};
  normUnits.forEach(u => { unitById[u.id] = u; });

  // ---- Resolve tear drivers and convergence components ---------------------
  const tearSpecs = tears.map(t => {
    let driverId = (driverMap && driverMap[t.name]) || t.driverUnitId;
    if (!driverId) {
      // Derive from the unit graph: the driver is the unique unit that
      // produces the tear stream (P3-2). Ambiguity is an error, not a guess.
      const producers = normUnits.filter(u => u.outNames.includes(t.name));
      if (producers.length === 1) driverId = producers[0].id;
    }
    if (!driverId) {
      throw new TypeError(`[flowsheet/solver] Tear "${t.name}" has no identifiable driver unit (pass driverMap or tear.driverUnitId, or make exactly one unit produce the tear stream).`);
    }
    if (!unitById[driverId]) {
      throw new TypeError(`[flowsheet/solver] Tear "${t.name}" driver "${driverId}" is not one of the units.`);
    }
    const comp = t.component || component;
    if (!comp) {
      throw new TypeError(`[flowsheet/solver] Tear "${t.name}" has no convergence component (pass tear.component or component).`);
    }
    return { name: t.name, driverId, comp };
  });

  const tolAbs = Math.abs(tol);
  const diagnostics = { iterations: 0, finalResidual: null, lastResidual: null, tearValues: {} };

  // ---- Replay one full sequential pass --------------------------------------
  const replay = (guessMap) => {
    const outStreams = {};
    for (const s of feeds.streams) outStreams[s.id] = cloneStream(s); // feeds anchored by id
    for (const t of tearSpecs) {
      if (guessMap[t.name]) outStreams[t.name] = cloneStream(guessMap[t.name]);
    }
    const producedByDriver = {};
    for (const u of normUnits) {
      const inputs = u.inNames.map(name => {
        if (outStreams[name] === undefined) {
          throw new ReferenceError(`[flowsheet/solver] Unit "${u.id}" needs stream "${name}" (not a feed, not yet produced, not a tear).`);
        }
        return cloneStream(outStreams[name]);
      });
      const result = u.call(inputs);
      if (!result || !Array.isArray(result.outlets)) {
        throw new TypeError(`[flowsheet/solver] Unit "${u.id}" did not return outlets[].`);
      }
      for (let k = 0; k < u.outNames.length; k++) {
        const oname = u.outNames[k];
        const ns = result.outlets[k];
        if (ns === undefined) {
          throw new TypeError(`[flowsheet/solver] Unit "${u.id}" returned no outlet for "${oname}".`);
        }
        const tear = tearSpecs.find(t => t.name === oname);
        const isDriverForTear = tear && tear.driverId === u.id;
        if (outStreams[oname] !== undefined && !isDriverForTear) {
          throw new Error(`[flowsheet/solver] Unit "${u.id}" produces "${oname}" but it is already defined.`);
        }
        outStreams[oname] = ns;
        if (isDriverForTear) producedByDriver[oname] = ns;
      }
    }
    return { streams: outStreams, producedByDriver };
  };

  // ---- Initial guesses -------------------------------------------------------
  // Seed each tear with the feeds' component set (so unit ops see the same
  // species list as the produced stream), zero flow except the driver
  // component at 1 kmol/h, at the first feed's T/P (loop conditions).
  const feedById = {};
  feeds.streams.forEach(s => { feedById[s.id] = s; });
  const seedComponents = [];
  feeds.streams.forEach(s => s.components.forEach(c => { if (!seedComponents.includes(c)) seedComponents.push(c); }));
  const seedT = feeds.streams[0].T;
  const seedP = feeds.streams[0].P;

  const guessMap = {};
  const state = {}; // per tear: { xPrev, gPrev, xCurr, gCurr }
  for (const t of tearSpecs) {
    let guess = feedById[t.name] ? cloneStream(feedById[t.name]) : null;
    if (!guess) {
      const comps = seedComponents.includes(t.comp) ? seedComponents : [...seedComponents, t.comp];
      const flows = comps.map(c => (c === t.comp ? 1.0 : 0));
      guess = new Stream({ id: t.name, components: comps, molarFlows: flows, T: seedT, P: seedP, phase: 'gas' });
    }
    guessMap[t.name] = guess;
    const x = componentFlow(guess, t.comp);
    state[t.name] = { xPrev: null, gPrev: null, xCurr: x };
  }

  // ---- Iteration --------------------------------------------------------------
  let converged = false;
  let residual = null;
  let finalStreams = null;
  let iterations = 0;

  for (let iter = 1; iter <= maxIterations; iter++) {
    iterations = iter;
    diagnostics.iterations = iter;
    const res = replay(guessMap);

    let maxDelta = 0;
    const tearValues = {};
    for (const t of tearSpecs) {
      const driverOut = res.producedByDriver[t.name];
      if (!driverOut) {
        throw new Error(`[flowsheet/solver] Driver unit "${t.driverId}" did not produce tear "${t.name}".`);
      }
      const st = state[t.name];
      const gVal = componentFlow(driverOut, t.comp);

      // Next guess: driver output with the driver component Wegstein-updated.
      const cand = cloneStream(driverOut);
      let xNext;
      if (iter === 1 || st.gPrev === null) {
        xNext = gVal; // plain iteration
      } else {
        xNext = wegsteinStep({ xCurr: st.xCurr, gCurr: gVal, xPrev: st.xPrev, gPrev: st.gPrev });
      }
      if (flowOf(cand, t.comp) !== xNext) setFlowOf(cand, t.comp, xNext);

      const delta = vectorDelta(cand, guessMap[t.name]);
      if (delta > maxDelta) maxDelta = delta;
      tearValues[t.name] = { component: t.comp, driverValue: gVal, nextGuessValue: xNext };

      // Advance Wegstein state.
      st.xPrev = st.xCurr; st.gPrev = gVal; st.xCurr = xNext;
      guessMap[t.name] = cand;
      res.streams[t.name] = cloneStream(driverOut); // streams report what was produced
    }

    residual = maxDelta;
    diagnostics.lastResidual = residual;
    diagnostics.tearValues = tearValues;

    if (residual <= tolAbs) {
      converged = true;
      diagnostics.finalResidual = residual;
      finalStreams = res.streams;
      break;
    }
  }

  const tearValuesOut = {};
  for (const t of tearSpecs) {
    tearValuesOut[t.name] = {
      component: t.comp,
      value: diagnostics.tearValues[t.name] ? diagnostics.tearValues[t.name].driverValue : null
    };
  }

  return {
    converged,
    iterations,
    residual,
    streams: converged ? finalStreams : null,
    tearValues: tearValuesOut,
    diagnostics
  };
};

module.exports = { solveSequentialModular, componentFlow, wegsteinStep };
})();
