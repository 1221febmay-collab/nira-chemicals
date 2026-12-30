/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER TOPOLOGY (slice 1)
 * flowsheet/builder-topology.js
 *
 * Topology data model + validator for the free plant builder.
 * IIFE-wrapped, ZERO requires: Node tests require it directly, and no
 * loader-table change is needed (browser registration is a later slice).
 *
 * Topology shape:
 *   {
 *     units:   [{ id, kind, inputs[], outputs[], params }],
 *     streams: [{ id, from, to }],            // declared edge annotations
 *     feeds:   [{ id, components[], molarFlows[], T, P, phase }],
 *     tears:   [{ stream, component, driverUnitId? }]
 *   }
 *
 * Conventions (match flowsheet/solver.js):
 *   - A tear is produced by exactly one driver unit and consumed by others;
 *     the tear COMPONENT is user-declared, never derived (solver.js).
 *   - Units run in topological order; tear edges are resolved by the tear
 *     iteration, not by the static order (solver.js).
 *
 * validateTopology(topo) -> { valid, errors[] }:
 *   Collects ALL violations at once (one error list, never first-throw)
 *   and never throws on malformed input (structural problems are reported
 *   as errors). Checks:
 *     - duplicate unit ids; duplicate stream ids across the union of
 *       feed ids, unit outputs, and declared stream ids;
 *     - every unit input is a feed id, a produced stream id, or a
 *       declared tear stream id (a bare declared-stream id alone is NOT
 *       a source — it must also be a feed, a unit output, or a tear);
 *     - arity per kind: mixer inputs >= 2, splitter outputs >= 2,
 *       separator outputs exactly 2, flash outputs exactly 2,
 *       heater/valve/compressor/pump/reactor exactly 1 input and 1 output,
 *       exchanger exactly 2 inputs ([hot, cold]) and 2 outputs;
 *     - separator param "recovery" exists and is a numeric array of
 *       finite numbers (its LENGTH vs inlet component count is DEFERRED
 *       to solve time — the inlet component list is not known here);
 *     - every cycle has >= 1 designated tear (a tear whose stream is
 *       produced AND consumed inside the cycle);
 *     - tear producer uniqueness (exactly one producing unit; a given
 *       driverUnitId must equal that producer);
 *     - tear component present and a non-empty string;
 *     - feed T > 0, P > 0, molar flows finite and >= 0,
 *       components/molarFlows arrays of equal length.
 *   Known kinds: mixer, splitter, separator, flash, heater, valve, compressor, pump, exchanger, reactor.
 *   Heater param "outletT_K", valve/compressor/pump param
 *   "outletP_bar", compressor/pump param "efficiency" in (0,1] and
 *   pump param "density_kg_m3" > 0, exchanger param "hotOutletT_K"
 *   > 0 and optional "U_W_m2K" > 0 must be finite (outlet vs inlet P
 *   ordering is DEFERRED to solve
 *   time — inlet pressure is not known here). Reactor params
 *   "stoichiometry" (object of finite non-zero coefficients),
 *   "limitingComponent" (non-empty string), "conversion" in [0, 1]
 *   and optional "mode" isothermal/adiabatic are checked here;
 *   mass balance of the reaction, limiting-component presence and
 *   negative-outlet checks are DEFERRED to solve time (inlet flows
 *   are not known here). Any other kind yields the unknown-kind
 *   error.
 *   DEFERRED (documented, not checked here): separator recovery length;
 *   feed component ids (stream.js rejects unknown components when the
 *   stream is constructed at solve time); streams[] from/to referents
 *   (carried as edge annotations; referent semantics lock in a later
 *   slice); unit params other than separator recovery.
 *   Graph checks use the FIRST occurrence per unit id when duplicate
 *   unit ids exist (the duplicate itself is still reported).
 *
 * topoSort(topo) -> { order: [unit ids in solver order],
 *                     cycleEdges: [stream ids that close a cycle] }:
 *   Orders units topologically treating declared tear edges as
 *   back-edges (excluded from ordering constraints). cycleEdges lists
 *   tear streams that actually close a cycle (consumer reaches producer
 *   via non-tear edges, or a self-loop tear) plus non-tear back-edges
 *   found by DFS. Order is deterministic (declaration order breaks ties).
 *   THROWS (structural failures — the graph itself is ill-defined):
 *     topo not an object; units not an array; unit not an object, missing
 *     id, or missing inputs[]/outputs[]; duplicate unit ids; unknown
 *     kind; duplicate stream ids; dangling unit
 *     input; tear with more than one producer.
 *   Does NOT throw (returned normally instead): arity violations, feed
 *   value violations, missing/invalid separator recovery, tear
 *   component violations, tears with no producer, cycles without tears
 *   (their closing edges appear in cycleEdges; order still covers all
 *   units). Arity/feed/recovery/component issues do not affect ordering.
 */
(function () {
'use strict';

const PREFIX = '[flowsheet/builder-topology]';

const KNOWN_KINDS = ['mixer', 'splitter', 'separator', 'flash', 'heater', 'valve', 'compressor', 'pump', 'exchanger', 'reactor'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' || typeof v === 'number';
const idStr = (v) => String(v);

// Sections: absent -> [] (lenient); present-but-not-array -> structural error + [].
const section = (topo, key, errors) => {
  const v = topo[key];
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    errors.push(PREFIX + ' topology.' + key + ' must be an array.');
    return [];
  }
  return v;
};

// Build the stream-id namespace: id -> { sources: [], total } where sources
// are drawn from 'feed', 'unit output', 'declared stream'.
const buildStreamNamespace = (feedCounts, outputCounts, declaredCounts) => {
  const ns = new Map();
  const note = (id, src, n) => {
    let e = ns.get(id);
    if (!e) { e = { sources: [], total: 0 }; ns.set(id, e); }
    if (!e.sources.includes(src)) e.sources.push(src);
    e.total += n;
  };
  feedCounts.forEach((n, id) => note(id, 'feed', n));
  outputCounts.forEach((n, id) => note(id, 'unit output', n));
  declaredCounts.forEach((n, id) => note(id, 'declared stream', n));
  return ns;
};

// Reachability over an adjacency map (unit id string -> Set of unit id strings).
const computeReach = (unitIds, adj) => {
  const reach = new Map();
  unitIds.forEach((uid) => {
    const seen = new Set();
    const stack = [...(adj.get(uid) || [])];
    while (stack.length) {
      const x = stack.pop();
      if (seen.has(x)) continue;
      seen.add(x);
      (adj.get(x) || []).forEach((y) => { if (!seen.has(y)) stack.push(y); });
    }
    reach.set(uid, seen);
  });
  return reach;
};

// ---------------------------------------------------------------------------
// validateTopology
// ---------------------------------------------------------------------------
const validateTopology = (topo) => {
  const errors = [];
  const err = (m) => errors.push(PREFIX + ' ' + m);
  if (!isObj(topo)) return { valid: false, errors: [PREFIX + ' topology must be an object.'] };

  const unitsRaw = section(topo, 'units', errors);
  const streamsRaw = section(topo, 'streams', errors);
  const feedsRaw = section(topo, 'feeds', errors);
  const tearsRaw = section(topo, 'tears', errors);

  // --- Units: normalize, keep index for messages ---------------------------
  const unitList = [];
  unitsRaw.forEach((u, i) => {
    if (!isObj(u)) { err('unit at index ' + i + ' must be an object.'); return; }
    if (!isId(u.id)) { err('unit at index ' + i + ' has no id (string|number required).'); return; }
    unitList.push({ id: u.id, kind: u.kind, inputs: u.inputs, outputs: u.outputs, params: u.params, index: i });
  });

  // Duplicate unit ids (one error per duplicated id).
  const unitIdCounts = new Map();
  unitList.forEach((u) => unitIdCounts.set(idStr(u.id), (unitIdCounts.get(idStr(u.id)) || 0) + 1));
  unitIdCounts.forEach((n, id) => { if (n > 1) err('duplicate unit id "' + id + '"'); });

  // Graph units: first occurrence per unit id.
  const graphUnits = [];
  const seenUnitIds = new Set();
  unitList.forEach((u) => {
    if (!seenUnitIds.has(idStr(u.id))) { seenUnitIds.add(idStr(u.id)); graphUnits.push(u); }
  });

  // Unit outputs -> producer map + output counts.
  const producerOf = new Map();
  const outputCounts = new Map();
  graphUnits.forEach((u) => {
    if (!Array.isArray(u.outputs)) { err('unit "' + u.id + '" outputs must be an array.'); return; }
    u.outputs.forEach((o) => {
      if (!isId(o)) { err('unit "' + u.id + '" output must be a stream id (string|number).'); return; }
      outputCounts.set(idStr(o), (outputCounts.get(idStr(o)) || 0) + 1);
      if (!producerOf.has(idStr(o))) producerOf.set(idStr(o), u);
    });
  });

  // Feeds: ids + counts.
  const feedIds = new Map();
  feedsRaw.forEach((f, i) => {
    if (!isObj(f)) { err('feed at index ' + i + ' must be an object.'); return; }
    if (!isId(f.id)) { err('feed at index ' + i + ' has no id (string|number required).'); return; }
    feedIds.set(idStr(f.id), (feedIds.get(idStr(f.id)) || 0) + 1);
  });

  // Declared streams: ids + counts (from/to carried, referents not checked).
  const declaredCounts = new Map();
  streamsRaw.forEach((s, i) => {
    if (!isObj(s)) { err('stream at index ' + i + ' must be an object.'); return; }
    if (!isId(s.id)) { err('stream at index ' + i + ' has no id (string|number required).'); return; }
    declaredCounts.set(idStr(s.id), (declaredCounts.get(idStr(s.id)) || 0) + 1);
  });

  // Duplicate stream ids across the union namespace.
  const ns = buildStreamNamespace(feedIds, outputCounts, declaredCounts);
  ns.forEach((e, id) => {
    if (e.total > 1) err('duplicate stream id "' + id + '" (' + e.sources.join(', ') + ')');
  });

  // Tears: normalize + checks.
  const tearList = [];
  tearsRaw.forEach((t, i) => {
    if (!isObj(t)) { err('tear at index ' + i + ' must be an object.'); return; }
    tearList.push({ stream: t.stream, component: t.component, driverUnitId: t.driverUnitId, index: i });
  });
  const tearStreams = new Set();
  tearList.forEach((t) => { if (isId(t.stream)) tearStreams.add(idStr(t.stream)); });
  tearList.forEach((t) => {
    if (!isId(t.stream)) { err('tear at index ' + t.index + ' has no stream id (string|number required).'); return; }
    if (typeof t.component !== 'string' || t.component.length === 0) {
      err('tear "' + t.stream + '" has no convergence component (component must be a non-empty string).');
    }
    const producers = graphUnits.filter((u) =>
      Array.isArray(u.outputs) && u.outputs.some((o) => isId(o) && idStr(o) === idStr(t.stream)));
    if (producers.length === 0) {
      err('tear "' + t.stream + '" is produced by no unit.');
    } else if (producers.length > 1) {
      err('tear "' + t.stream + '" is produced by ' + producers.length + ' units (' + producers.map((p) => p.id).join(', ') + ') — exactly one producer is required.');
    } else if (t.driverUnitId !== undefined && idStr(t.driverUnitId) !== idStr(producers[0].id)) {
      err('tear "' + t.stream + '" driverUnitId "' + t.driverUnitId + '" does not match its producer "' + producers[0].id + '".');
    }
  });

  // Unit kind, input resolution, arity, separator recovery.
  graphUnits.forEach((u) => {
    const kind = u.kind;
    if (!KNOWN_KINDS.includes(kind)) {
      err('unit "' + u.id + '" has unknown kind "' + String(kind) + '".');
    }
    if (!Array.isArray(u.inputs)) {
      err('unit "' + u.id + '" inputs must be an array.');
    } else {
      u.inputs.forEach((inp) => {
        if (!isId(inp)) { err('unit "' + u.id + '" input must be a stream id (string|number).'); return; }
        const s = idStr(inp);
        if (!feedIds.has(s) && !producerOf.has(s) && !tearStreams.has(s)) {
          err('unit "' + u.id + '" input "' + inp + '" is not a feed, a produced stream, or a declared tear stream.');
        }
      });
      if (kind === 'mixer' && u.inputs.length < 2) {
        err('unit "' + u.id + '" (mixer) requires >= 2 inputs (got ' + u.inputs.length + ').');
      }
      if ((kind === 'heater' || kind === 'valve' || kind === 'compressor' || kind === 'pump' || kind === 'reactor') && u.inputs.length !== 1) {
        err('unit "' + u.id + '" (' + kind + ') requires exactly 1 input (got ' + u.inputs.length + ').');
      }
      if (kind === 'exchanger' && u.inputs.length !== 2) {
        err('unit "' + u.id + '" (exchanger) requires exactly 2 inputs in order [hot, cold] (got ' + u.inputs.length + ').');
      }
    }
    if (Array.isArray(u.outputs)) {
      if (kind === 'splitter' && u.outputs.length < 2) {
        err('unit "' + u.id + '" (splitter) requires >= 2 outputs (got ' + u.outputs.length + ').');
      }
      if (kind === 'separator' && u.outputs.length !== 2) {
        err('unit "' + u.id + '" (separator) requires exactly 2 outputs (got ' + u.outputs.length + ').');
      }
      if (kind === 'flash' && u.outputs.length !== 2) {
        err('unit "' + u.id + '" (flash) requires exactly 2 outputs (got ' + u.outputs.length + ').');
      }
      if ((kind === 'heater' || kind === 'valve' || kind === 'compressor' || kind === 'pump' || kind === 'reactor') && u.outputs.length !== 1) {
        err('unit "' + u.id + '" (' + kind + ') requires exactly 1 output (got ' + u.outputs.length + ').');
      }
      if (kind === 'exchanger' && u.outputs.length !== 2) {
        err('unit "' + u.id + '" (exchanger) requires exactly 2 outputs in order [hotOut, coldOut] (got ' + u.outputs.length + ').');
      }
    }
    if (kind === 'separator') {
      const rec = isObj(u.params) ? u.params.recovery : undefined;
      if (!Array.isArray(rec)) {
        err('unit "' + u.id + '" (separator) requires param "recovery" (numeric array).');
      } else if (!rec.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        err('unit "' + u.id + '" (separator) param "recovery" must be a numeric array (finite numbers only).');
      }
      // LENGTH vs inlet component count: deferred to solve time (see header).
    }
    if (kind === 'heater') {
      const t = isObj(u.params) ? u.params.outletT_K : undefined;
      if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) {
        err('unit "' + u.id + '" (heater) requires param "outletT_K" (finite number > 0, K).');
      }
    }
    if (kind === 'valve') {
      const pp = isObj(u.params) ? u.params.outletP_bar : undefined;
      if (typeof pp !== 'number' || !Number.isFinite(pp) || pp <= 0) {
        err('unit "' + u.id + '" (valve) requires param "outletP_bar" (finite number > 0, bar).');
      }
      // outletP_bar < inlet P: deferred to solve time (inlet P unknown here).
    }
    if (kind === 'compressor' || kind === 'pump') {
      const pp = isObj(u.params) ? u.params.outletP_bar : undefined;
      if (typeof pp !== 'number' || !Number.isFinite(pp) || pp <= 0) {
        err('unit "' + u.id + '" (' + kind + ') requires param "outletP_bar" (finite number > 0, bar).');
      }
      const eta = isObj(u.params) ? u.params.efficiency : undefined;
      if (typeof eta !== 'number' || !Number.isFinite(eta) || eta <= 0 || eta > 1) {
        err('unit "' + u.id + '" (' + kind + ') requires param "efficiency" (finite number in (0, 1]).');
      }
      // outletP_bar > inlet P: deferred to solve time (inlet P unknown here).
    }
    if (kind === 'exchanger') {
      const t = isObj(u.params) ? u.params.hotOutletT_K : undefined;
      if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) {
        err('unit "' + u.id + '" (exchanger) requires param "hotOutletT_K" (finite number > 0, K).');
      }
      const U = isObj(u.params) ? u.params.U_W_m2K : undefined;
      if (U !== undefined && (typeof U !== 'number' || !Number.isFinite(U) || U <= 0)) {
        err('unit "' + u.id + '" (exchanger) optional param "U_W_m2K" must be a finite number > 0 (W/m2/K) when supplied.');
      }
      // Temperature ordering / cross: deferred to solve time (inlet T unknown here).
    }
    if (kind === 'reactor') {
      const prm = isObj(u.params) ? u.params : {};
      const stoich = prm.stoichiometry;
      if (!isObj(stoich) || Object.keys(stoich).length === 0) {
        err('unit "' + u.id + '" (reactor) requires param "stoichiometry" (object mapping component -> coefficient, reactants negative, products positive).');
      } else if (!Object.keys(stoich).every((c) => typeof stoich[c] === 'number' && Number.isFinite(stoich[c]) && stoich[c] !== 0)) {
        err('unit "' + u.id + '" (reactor) param "stoichiometry" coefficients must be finite non-zero numbers.');
      }
      if (typeof prm.limitingComponent !== 'string' || prm.limitingComponent.length === 0) {
        err('unit "' + u.id + '" (reactor) requires param "limitingComponent" (component name).');
      }
      if (typeof prm.conversion !== 'number' || !Number.isFinite(prm.conversion)
          || prm.conversion < 0 || prm.conversion > 1) {
        err('unit "' + u.id + '" (reactor) requires param "conversion" (finite number in [0, 1]).');
      }
      if (prm.mode !== undefined && prm.mode !== 'isothermal' && prm.mode !== 'adiabatic') {
        err('unit "' + u.id + '" (reactor) optional param "mode" must be "isothermal" or "adiabatic" when supplied.');
      }
      // Reaction mass balance / limiting presence / negative outlet:
      // deferred to solve time (inlet flows unknown here).
    }
    if (kind === 'pump') {
      const rho = isObj(u.params) ? u.params.density_kg_m3 : undefined;
      if (typeof rho !== 'number' || !Number.isFinite(rho) || rho <= 0) {
        err('unit "' + u.id + '" (pump) requires param "density_kg_m3" (finite number > 0, kg/m3, user-supplied).');
      }
    }
  });

  // Feed value checks.
  feedsRaw.forEach((f) => {
    if (!isObj(f) || !isId(f.id)) return; // already reported above
    if (!Array.isArray(f.components) || !Array.isArray(f.molarFlows)) {
      err('feed "' + f.id + '" components and molarFlows must be arrays.');
    } else {
      if (f.components.length !== f.molarFlows.length) {
        err('feed "' + f.id + '" components (' + f.components.length + ') and molarFlows (' + f.molarFlows.length + ') must have equal length.');
      }
      f.molarFlows.forEach((v, j) => {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
          err('feed "' + f.id + '" molarFlows[' + j + '] must be finite and >= 0.');
        }
      });
    }
    if (typeof f.T !== 'number' || !Number.isFinite(f.T) || f.T <= 0) {
      err('feed "' + f.id + '" T must be > 0 (K).');
    }
    if (typeof f.P !== 'number' || !Number.isFinite(f.P) || f.P <= 0) {
      err('feed "' + f.id + '" P must be > 0 (bar).');
    }
  });

  // Cycle check: SCCs of the FULL graph (tear edges included); each cyclic
  // component needs >= 1 tear produced AND consumed inside it.
  const consumersOf = new Map();
  graphUnits.forEach((u) => {
    if (!Array.isArray(u.inputs)) return;
    u.inputs.forEach((inp) => {
      if (!isId(inp)) return;
      const s = idStr(inp);
      if (!consumersOf.has(s)) consumersOf.set(s, []);
      consumersOf.get(s).push(u);
    });
  });
  const adj = new Map();
  graphUnits.forEach((u) => adj.set(idStr(u.id), new Set()));
  graphUnits.forEach((u) => {
    if (!Array.isArray(u.outputs)) return;
    u.outputs.forEach((o) => {
      if (!isId(o)) return;
      (consumersOf.get(idStr(o)) || []).forEach((c) => adj.get(idStr(u.id)).add(idStr(c.id)));
    });
  });
  const reach = computeReach(graphUnits.map((u) => idStr(u.id)), adj);
  const assigned = new Set();
  const sccs = [];
  graphUnits.forEach((u) => {
    const uid = idStr(u.id);
    if (assigned.has(uid)) return;
    const comp = graphUnits.filter((v) => {
      const vid = idStr(v.id);
      return vid === uid || (reach.get(uid).has(vid) && reach.get(vid).has(uid));
    });
    comp.forEach((v) => assigned.add(idStr(v.id)));
    sccs.push(comp);
  });
  const selfLoop = new Set();
  graphUnits.forEach((u) => {
    if (!Array.isArray(u.inputs) || !Array.isArray(u.outputs)) return;
    const outs = new Set(u.outputs.filter(isId).map(idStr));
    if (u.inputs.some((inp) => isId(inp) && outs.has(idStr(inp)))) selfLoop.add(idStr(u.id));
  });
  sccs.forEach((comp) => {
    const isCycle = comp.length > 1 || (comp.length === 1 && selfLoop.has(idStr(comp[0].id)));
    if (!isCycle) return;
    const memberIds = new Set(comp.map((v) => idStr(v.id)));
    const covered = tearList.some((t) => {
      if (!isId(t.stream)) return false;
      const s = idStr(t.stream);
      const prod = producerOf.get(s);
      if (!prod || !memberIds.has(idStr(prod.id))) return false;
      const cons = consumersOf.get(s) || [];
      return cons.some((c) => memberIds.has(idStr(c.id)));
    });
    if (!covered) err('cycle [' + comp.map((v) => v.id).join(', ') + '] has no designated tear stream.');
  });

  return { valid: errors.length === 0, errors };
};

// ---------------------------------------------------------------------------
// topoSort
// ---------------------------------------------------------------------------
const topoSort = (topo) => {
  const fail = (m) => { throw new Error(PREFIX + ' ' + m); };
  if (!isObj(topo)) fail('topoSort requires a topology object.');
  if (topo.units !== undefined && !Array.isArray(topo.units)) fail('topoSort requires topology.units to be an array.');
  if (topo.streams !== undefined && !Array.isArray(topo.streams)) fail('topoSort requires topology.streams to be an array.');
  if (topo.feeds !== undefined && !Array.isArray(topo.feeds)) fail('topoSort requires topology.feeds to be an array.');
  if (topo.tears !== undefined && !Array.isArray(topo.tears)) fail('topoSort requires topology.tears to be an array.');
  const unitsRaw = Array.isArray(topo.units) ? topo.units : [];
  const streamsRaw = Array.isArray(topo.streams) ? topo.streams : [];
  const feedsRaw = Array.isArray(topo.feeds) ? topo.feeds : [];
  const tearsRaw = Array.isArray(topo.tears) ? topo.tears : [];

  const graphUnits = [];
  unitsRaw.forEach((u, i) => {
    if (!isObj(u)) fail('unit at index ' + i + ' must be an object.');
    if (!isId(u.id)) fail('unit at index ' + i + ' has no id.');
    if (!Array.isArray(u.inputs) || !Array.isArray(u.outputs)) fail('unit "' + u.id + '" must declare inputs[] and outputs[].');
    graphUnits.push(u);
  });

  // Duplicate unit ids -> throw.
  const unitIdCounts = new Map();
  graphUnits.forEach((u) => unitIdCounts.set(idStr(u.id), (unitIdCounts.get(idStr(u.id)) || 0) + 1));
  unitIdCounts.forEach((n, id) => { if (n > 1) fail('duplicate unit id "' + id + '"'); });

  // Kinds: unknown throws.
  graphUnits.forEach((u) => {
    if (!KNOWN_KINDS.includes(u.kind)) fail('unit "' + u.id + '" has unknown kind "' + String(u.kind) + '".');
  });

  // Stream namespace: duplicates -> throw.
  const feedIds = new Map();
  feedsRaw.forEach((f, i) => {
    if (!isObj(f)) fail('feed at index ' + i + ' must be an object.');
    if (!isId(f.id)) fail('feed at index ' + i + ' has no id.');
    feedIds.set(idStr(f.id), (feedIds.get(idStr(f.id)) || 0) + 1);
  });
  const outputCounts = new Map();
  const producerOf = new Map();
  graphUnits.forEach((u) => {
    u.outputs.forEach((o) => {
      if (!isId(o)) fail('unit "' + u.id + '" output must be a stream id (string|number).');
      outputCounts.set(idStr(o), (outputCounts.get(idStr(o)) || 0) + 1);
      if (!producerOf.has(idStr(o))) producerOf.set(idStr(o), u);
    });
  });
  const declaredCounts = new Map();
  streamsRaw.forEach((s, i) => {
    if (!isObj(s)) fail('stream at index ' + i + ' must be an object.');
    if (!isId(s.id)) fail('stream at index ' + i + ' has no id.');
    declaredCounts.set(idStr(s.id), (declaredCounts.get(idStr(s.id)) || 0) + 1);
  });
  const ns = buildStreamNamespace(feedIds, outputCounts, declaredCounts);
  ns.forEach((e, id) => {
    if (e.total > 1) fail('duplicate stream id "' + id + '" (' + e.sources.join(', ') + ')');
  });

  // Tears: normalize; multi-producer tears -> throw (no-producer ignored).
  const tearList = [];
  tearsRaw.forEach((t, i) => {
    if (!isObj(t)) fail('tear at index ' + i + ' must be an object.');
    if (!isId(t.stream)) fail('tear at index ' + i + ' has no stream id.');
    tearList.push(t);
  });
  const tearSet = new Set(tearList.map((t) => idStr(t.stream)));
  const consumersOf = new Map();
  graphUnits.forEach((u) => {
    u.inputs.forEach((inp) => {
      if (!isId(inp)) fail('unit "' + u.id + '" input must be a stream id (string|number).');
      const s = idStr(inp);
      if (!consumersOf.has(s)) consumersOf.set(s, []);
      consumersOf.get(s).push(u);
    });
  });
  tearList.forEach((t) => {
    const producers = graphUnits.filter((u) => u.outputs.some((o) => isId(o) && idStr(o) === idStr(t.stream)));
    if (producers.length > 1) {
      fail('tear "' + t.stream + '" is produced by ' + producers.length + ' units — exactly one producer is required.');
    }
  });

  // Dangling inputs -> throw.
  graphUnits.forEach((u) => {
    u.inputs.forEach((inp) => {
      const s = idStr(inp);
      if (!feedIds.has(s) && !producerOf.has(s) && !tearSet.has(s)) {
        fail('unit "' + u.id + '" input "' + inp + '" is not a feed, a produced stream, or a declared tear stream.');
      }
    });
  });

  // Non-tear adjacency (producer id string -> Set of consumer id strings).
  const adjNonTear = new Map();
  graphUnits.forEach((u) => adjNonTear.set(idStr(u.id), new Set()));
  graphUnits.forEach((u) => {
    u.outputs.forEach((o) => {
      if (!isId(o) || tearSet.has(idStr(o))) return;
      (consumersOf.get(idStr(o)) || []).forEach((c) => adjNonTear.get(idStr(u.id)).add(idStr(c.id)));
    });
  });
  const reachNonTear = computeReach(graphUnits.map((u) => idStr(u.id)), adjNonTear);

  // cycleEdges, part 1: tear streams that actually close a cycle.
  const cycleEdges = [];
  const pushEdge = (s) => { if (!cycleEdges.includes(s)) cycleEdges.push(s); };
  tearList.forEach((t) => {
    const prod = producerOf.get(idStr(t.stream));
    if (!prod) return;
    const cons = consumersOf.get(idStr(t.stream)) || [];
    const closes = cons.some((c) =>
      idStr(c.id) === idStr(prod.id) || reachNonTear.get(idStr(c.id)).has(idStr(prod.id)));
    if (closes) pushEdge(t.stream);
  });

  // cycleEdges, part 2: DFS back-edges on the non-tear graph (iterative,
  // deterministic: units and outputs in declaration order).
  const neighborsOf = (u) => {
    const out = [];
    u.outputs.forEach((o) => {
      if (!isId(o) || tearSet.has(idStr(o))) return;
      (consumersOf.get(idStr(o)) || []).forEach((c) => out.push({ stream: o, consumer: c }));
    });
    return out;
  };
  const backEdgeKeys = new Set();
  const color = new Map(); // 1 gray, 2 black
  graphUnits.forEach((start) => {
    if (color.get(idStr(start.id))) return;
    const stack = [{ u: start, idx: 0, nbrs: neighborsOf(start) }];
    color.set(idStr(start.id), 1);
    while (stack.length) {
      const frame = stack[stack.length - 1];
      if (frame.idx < frame.nbrs.length) {
        const nb = frame.nbrs[frame.idx++];
        const cc = color.get(idStr(nb.consumer.id)) || 0;
        if (cc === 1) {
          backEdgeKeys.add(idStr(frame.u.id) + '|' + idStr(nb.stream) + '|' + idStr(nb.consumer.id));
          pushEdge(nb.stream);
        } else if (cc === 0) {
          color.set(idStr(nb.consumer.id), 1);
          stack.push({ u: nb.consumer, idx: 0, nbrs: neighborsOf(nb.consumer) });
        }
      } else {
        color.set(idStr(frame.u.id), 2);
        stack.pop();
      }
    }
  });

  // Kahn order on non-tear, non-back edges (declaration order breaks ties).
  const indeg = new Map();
  graphUnits.forEach((u) => indeg.set(idStr(u.id), 0));
  graphUnits.forEach((u) => {
    u.outputs.forEach((o) => {
      if (!isId(o) || tearSet.has(idStr(o))) return;
      (consumersOf.get(idStr(o)) || []).forEach((c) => {
        const key = idStr(u.id) + '|' + idStr(o) + '|' + idStr(c.id);
        if (!backEdgeKeys.has(key)) indeg.set(idStr(c.id), indeg.get(idStr(c.id)) + 1);
      });
    });
  });
  const order = [];
  const done = new Set();
  while (order.length < graphUnits.length) {
    let next = null;
    for (const u of graphUnits) {
      if (!done.has(idStr(u.id)) && indeg.get(idStr(u.id)) === 0) { next = u; break; }
    }
    if (!next) break; // defensive: back-edges removed => DAG; never expected
    done.add(idStr(next.id));
    order.push(next.id);
    next.outputs.forEach((o) => {
      if (!isId(o) || tearSet.has(idStr(o))) return;
      (consumersOf.get(idStr(o)) || []).forEach((c) => {
        const key = idStr(next.id) + '|' + idStr(o) + '|' + idStr(c.id);
        if (!backEdgeKeys.has(key)) indeg.set(idStr(c.id), indeg.get(idStr(c.id)) - 1);
      });
    });
  }
  if (order.length < graphUnits.length) {
    graphUnits.forEach((u) => { if (!done.has(idStr(u.id))) order.push(u.id); });
  }

  return { order, cycleEdges };
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { validateTopology, topoSort };
}
})();
