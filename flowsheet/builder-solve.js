/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER SOLVE ADAPTER (slice 2)
 * flowsheet/builder-solve.js
 *
 * solveBuilder(topo, options) — runs a validated free-builder topology
 * through the sequential-modular engine and shapes the result to the
 * wrapper field contract.
 *
 * Pipeline:
 *   1. validateTopology (slice 1) — on ANY violation, THROW one error
 *      object whose message lists EVERY violation (never first-throw,
 *      never a partial result).
 *   2. topoSort — solver order with tear edges as back-edges.
 *   3. Feeds become Stream objects (unknown component ids throw here,
 *      from stream.js, verbatim).
 *   4. Units become native-op instances via the factories in
 *      units/native.js; params come from the topology and are validated
 *      by UnitOp.run at solve time (never re-validated here).
 *   5a. Acyclic (no cycle edges from topoSort): ordered replay in topo
 *      order. A worklist scan is used so a declared tear stream that
 *      does NOT close a cycle still resolves (its consumer waits until
 *      its producer has run); each unit runs exactly once. Reported
 *      honestly as a single pass (singlePass: true, iterations: 1,
 *      residual: 0) — NOT as a solver iteration.
 *   5b. Cyclic: solveSequentialModular with the declared tears
 *      (tol 1e-10, maxIterations 200 unless overridden via options).
 *      Tear components are user-declared, never derived.
 *
 * Closure formulas (all masses via stream.js mass(), kg/h — the single
 * MW source; no wrapper MW array anywhere in this file):
 *   per-unit closure  = |sum of input-stream masses - sum of
 *                        output-stream masses| for that unit.
 *   overall closure   = |sum of feed masses - sum of terminal-output
 *                        masses|, where terminal = produced by a unit
 *                        but consumed by no unit.
 * Per-stream table rows carry id (topology stream id), components,
 * molarFlows, massFlows (per component, via the stream.js COMPONENT_MW
 * table — the same table mass() uses), massFlow (total, via mass()),
 * T, P, phase.
 *
 * Honesty rules (hard):
 *   - Non-convergence returns streams: null and NO product/closure
 *     numbers — only the non-convergence report.
 *   - Any unit throw surfaces verbatim, never a partial result.
 *   - Designated fields (product / recycle / purge) are OMITTED when
 *     not designated or not present in the solved streams — never
 *     invented, never zero-filled.
 *   - modelType is SIMPLIFIED STEADY-STATE; the disclaimer names
 *     exactly which ops were used, plus steady-state only,
 *     prescribed-conversion-only reactions when a reactor ran
 *     (otherwise no reactions), no dynamics.
 *
 * options: { maxIterations?, tol? } — solver overrides only (used by
 * tests to force non-convergence); defaults 200 / 1e-10.
 */
(function () {
'use strict';

const { validateTopology, topoSort } = require('./builder-topology.js');
const Stream = require('./stream.js');
const mass = Stream.mass;
const COMPONENT_MW = Stream.COMPONENT_MW;
const { UnitOp } = require('./unitop.js');
const { solveSequentialModular } = require('./solver.js');
const { mixerOp, splitterOp, separatorOp, flashOp, heaterOp, valveOp, compressorOp, pumpOp, exchangerOp, reactorOp } = require('./units/native.js');

const PREFIX = '[flowsheet/builder-solve]';

const FACTORIES = Object.freeze({
  mixer: mixerOp,
  splitter: splitterOp,
  separator: separatorOp,
  flash: flashOp,
  heater: heaterOp,
  valve: valveOp,
  compressor: compressorOp,
  pump: pumpOp,
  exchanger: exchangerOp,
  reactor: reactorOp
});

// Params schemas handed to the factories so UnitOp.run validates the
// topology params at solve time. Mixer takes no params (schema {});
// flashOp/heaterOp/valveOp/compressorOp/pumpOp/exchangerOp/reactorOp carry their own required-param schemas, so
// no override is passed for them.
const PARAM_SCHEMAS = Object.freeze({
  splitter: { fractions: { required: true } },
  separator: { recovery: { required: true } }
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Build native-op instances from the topology units. Factories must
// return UnitOp instances (guarded — a factory regression is an error,
// not something to work around). Params are attached as .params, the
// same precedent as the routed wrappers, so the solver passes them to
// UnitOp.run for schema validation.
const buildUnits = (topo) => (topo.units || []).map((u) => {
  const factory = FACTORIES[u.kind];
  if (!factory) throw new Error(PREFIX + ' unit "' + u.id + '" has unknown kind "' + String(u.kind) + '".');
  const spec = { id: u.id, inputs: u.inputs, outputs: u.outputs };
  if (PARAM_SCHEMAS[u.kind]) spec.paramsSchema = PARAM_SCHEMAS[u.kind];
  const op = factory(spec);
  if (!(op instanceof UnitOp)) throw new Error(PREFIX + ' factory for kind "' + u.kind + '" did not return a UnitOp instance.');
  op.params = (u.params && typeof u.params === 'object' && !Array.isArray(u.params)) ? u.params : {};
  return op;
});

// Ordered replay for acyclic topologies (see header 5a).
const replayAcyclic = (units, feedStreams, order) => {
  const streams = {};
  feedStreams.forEach((s) => { streams[s.id] = s; });
  const byId = new Map(units.map((u) => [String(u.id), u]));
  const remaining = [];
  order.forEach((id) => { const u = byId.get(String(id)); if (u) remaining.push(u); });
  units.forEach((u) => { if (!remaining.includes(u)) remaining.push(u); });
  let progress = true;
  while (remaining.length > 0 && progress) {
    progress = false;
    for (let i = remaining.length - 1; i >= 0; i--) {
      const u = remaining[i];
      if (!u.inputs.every((inp) => streams[String(inp)] !== undefined)) continue;
      const inlets = u.inputs.map((inp) => streams[String(inp)]);
      const result = u.run(inlets, u.params || {});
      if (!result || !Array.isArray(result.outlets)) {
        throw new TypeError(PREFIX + ' unit "' + u.id + '" did not return outlets[].');
      }
      u.outputs.forEach((out, k) => {
        if (result.outlets[k] === undefined) {
          throw new TypeError(PREFIX + ' unit "' + u.id + '" returned no outlet for "' + out + '".');
        }
        streams[String(out)] = result.outlets[k];
      });
      remaining.splice(i, 1);
      progress = true;
    }
  }
  if (remaining.length > 0) {
    throw new Error(PREFIX + ' acyclic replay stalled on unit(s) ' + remaining.map((u) => u.id).join(', ') + ' (inputs never produced — cycle without a designated tear).');
  }
  return streams;
};

// Shape a converged solve into the wrapper field contract.
const shapeResult = (topo, units, feedStreams, streams, solveMeta) => {
  const designations = isObj(topo.designations) ? topo.designations : {};
  const massOfId = (id) => {
    const s = streams[String(id)];
    return s ? mass(s.molarFlows, s.components) : undefined;
  };
  const result = {
    converged: true,
    iterations: solveMeta.iterations,
    residual: solveMeta.residual,
    modelType: 'SIMPLIFIED STEADY-STATE',
    streams: Object.keys(streams).map((id) => {
      const s = streams[id];
      return {
        id,
        components: [...s.components],
        molarFlows: [...s.molarFlows],
        massFlows: s.components.map((c, i) => s.molarFlows[i] * COMPONENT_MW[c]),
        massFlow: mass(s.molarFlows, s.components),
        T: s.T,
        P: s.P,
        phase: s.phase
      };
    })
  };
  if (solveMeta.singlePass) result.singlePass = true;
  if (solveMeta.tearValues) result.tearValues = solveMeta.tearValues;
  if (solveMeta.diagnostics) result.diagnostics = solveMeta.diagnostics;

  // Designated fields: present in the solved streams or omitted.
  const prodMass = designations.product !== undefined ? massOfId(designations.product) : undefined;
  if (prodMass !== undefined) result.prodMass = prodMass;
  const recycleMass = designations.recycle !== undefined ? massOfId(designations.recycle) : undefined;
  if (recycleMass !== undefined) result.recycleMass = recycleMass;
  const purgeMass = designations.purge !== undefined ? massOfId(designations.purge) : undefined;
  if (purgeMass !== undefined) result.purgeMass = purgeMass;

  const freshMassKgH = feedStreams.reduce((a, s) => a + mass(s.molarFlows, s.components), 0);
  result.freshMassKgH = freshMassKgH;

  // Per-unit closures from the converged streams. A missing stream here
  // is an internal error (a converged solve produces every unit stream),
  // so it throws rather than yielding a NaN closure.
  const strictMassOfId = (id) => {
    const m = massOfId(id);
    if (m === undefined) throw new Error(PREFIX + ' internal error: stream "' + id + '" missing from converged streams.');
    return m;
  };
  result.unitClosures = units.map((u) => {
    const inMass = u.inputs.reduce((a, inp) => a + strictMassOfId(inp), 0);
    const outMass = u.outputs.reduce((a, out) => a + strictMassOfId(out), 0);
    return { unit: u.id, kind: u.kind, closureKgH: Math.abs(inMass - outMass) };
  });
  const consumed = new Set();
  units.forEach((u) => u.inputs.forEach((inp) => consumed.add(String(inp))));
  const terminalIds = [];
  units.forEach((u) => u.outputs.forEach((out) => {
    if (!consumed.has(String(out)) && !terminalIds.includes(String(out))) terminalIds.push(String(out));
  }));
  const terminalMass = terminalIds.reduce((a, id) => a + strictMassOfId(id), 0);
  result.terminalStreamIds = terminalIds;
  result.overallClosureKgH = Math.abs(freshMassKgH - terminalMass);

  // Disclaimer names exactly the ops used, in topology order (deduped).
  const kindsUsed = [];
  units.forEach((u) => { if (!kindsUsed.includes(u.kind)) kindsUsed.push(u.kind); });
  // Pressure/heat clause stays truthful per ops actually used: the
  // original wording is kept verbatim when neither heater nor valve ran.
  const phSegments = [];
  if (kindsUsed.includes('heater')) {
    phSegments.push('heater/cooler duty from ideal-gas Cp sensible-heat integrals only (no area/LMTD sizing, no phase change)');
  }
  if (kindsUsed.includes('valve')) {
    phSegments.push('valve pressure let-down only (Joule-Thomson NOT modeled)');
  }
  if (kindsUsed.includes('compressor')) {
    phSegments.push('compressor ideal-gas isentropic only (real-gas Z, intercooling and surge NOT modeled)');
  }
  if (kindsUsed.includes('pump')) {
    phSegments.push('pump incompressible with user-supplied density only (temperature rise and NPSH NOT modeled)');
  }
  if (kindsUsed.includes('exchanger')) {
    phSegments.push('heat exchanger duty/cold outlet from ideal-gas Cp sensible-heat integrals with countercurrent LMTD (pressure drop, phase change and fouling NOT modeled; area only with user-supplied U)');
  }
  const phClause = phSegments.length ? phSegments.join('; ') : 'no pressure/heat-transfer models';
  // Reaction clause stays truthful: the original "no reactions"
  // wording is kept verbatim when no reactor ran.
  const rxnClause = kindsUsed.includes('reactor')
    ? 'reactor prescribed conversion only (kinetics, equilibrium and selectivity NOT modeled; reaction duty only from sourced formation-enthalpy data)'
    : 'no reactions';
  result.disclaimer = 'Units used: ' + kindsUsed.join(', ')
    + '. SIMPLIFIED STEADY-STATE: steady-state only; ' + rxnClause + '; '
    + phClause + '; no dynamics.';
  return result;
};

const solveBuilder = (topo, options) => {
  const opts = isObj(options) ? options : {};
  const maxIterations = opts.maxIterations !== undefined ? opts.maxIterations : 200;
  const tol = opts.tol !== undefined ? opts.tol : 1e-10;
  if (typeof maxIterations !== 'number' || !Number.isFinite(maxIterations) || maxIterations < 1) {
    throw new TypeError(PREFIX + ' options.maxIterations must be a finite number >= 1.');
  }
  if (typeof tol !== 'number' || !Number.isFinite(tol) || tol <= 0) {
    throw new TypeError(PREFIX + ' options.tol must be a finite number > 0.');
  }

  // (a) Validate — one error listing EVERY violation.
  const v = validateTopology(topo);
  if (!v.valid) {
    throw new Error(PREFIX + ' Invalid topology:\n' + v.errors.join('\n'));
  }
  const { order, cycleEdges } = topoSort(topo);

  // (b) Feeds as Streams; units as native-op instances.
  const feedStreams = (topo.feeds || []).map((f) => new Stream({
    id: f.id,
    components: f.components,
    molarFlows: f.molarFlows,
    T: f.T,
    P: f.P,
    phase: f.phase
  }));
  const units = buildUnits(topo);

  // (c) Acyclic: ordered replay, honestly a single pass.
  if (cycleEdges.length === 0) {
    const streams = replayAcyclic(units, feedStreams, order);
    return shapeResult(topo, units, feedStreams, streams, {
      iterations: 1, residual: 0, singlePass: true
    });
  }

  // (d) Cyclic: sequential-modular with declared tears.
  const tears = topo.tears || [];
  if (tears.length === 0) {
    throw new Error(PREFIX + ' cyclic topology has cycle edges but no declared tears — a tear stream is required to iterate the loop.');
  }
  const res = solveSequentialModular({
    units,
    feeds: { streams: feedStreams },
    tears: tears.map((t) => ({ name: t.stream, component: t.component, driverUnitId: t.driverUnitId })),
    tol,
    maxIterations
  });
  // (e) Non-convergence: NO numbers, only the report.
  if (!res.converged) {
    return {
      converged: false,
      iterations: res.iterations,
      residual: res.residual,
      streams: null,
      tearValues: res.tearValues,
      diagnostics: res.diagnostics,
      message: PREFIX + ' did not converge within ' + maxIterations + ' iteration(s) (residual ' + res.residual + ' > tol ' + tol + '). No product or closure numbers are reported for a non-converged solve.'
    };
  }
  return shapeResult(topo, units, feedStreams, res.streams, {
    iterations: res.iterations,
    residual: res.residual,
    tearValues: res.tearValues,
    diagnostics: res.diagnostics
  });
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { solveBuilder };
}
})();
