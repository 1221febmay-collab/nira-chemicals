/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER GRAPH BRIDGE
 * (slice 7, backend) — flowsheet/builder-graph.js
 *
 * Pure display-graph -> builder-topology conversion. IIFE-wrapped,
 * ZERO requires: Node tests require it directly, and browser
 * registration is the parent's panel-wiring step.
 *
 * REAL DISPLAY-GRAPH SHAPES READ FROM index.html (24 Dec 2026):
 *   graph = { nodes, edges, width, height, routeId, modified }
 *   node  = { id, tag, name, type, x, y, ...optional datasheet data }
 *   edge  = { id, from, to, kind, label, spec }
 * Current index.html creates edges with spec: null. The stream
 * inspector may later replace spec with an engineer-data object
 * { flow, temperature, pressure, composition, source }; it is NOT a
 * stream name in the current display graph. This bridge therefore
 * accepts a non-empty string spec as the explicit stream name (the
 * naming contract the panel can supply) and treats null, blank, or
 * object specs as UNNAMED. It never invents a name from edge.id,
 * label, kind, endpoints, or entered stream properties.
 *
 * graphToTopology(graph) -> {
 *   topology: {
 *     units: [{ id, kind, inputs[], outputs[], params: {} }],
 *     streams: [],
 *     feeds: [],
 *     tears: []
 *     // no designations key: the graph carries none
 *   },
 *   refusals: [{ nodeId, type, reason }],
 *   unnamed: [{ edgeId, from, to, reason }],
 *   duplicates: [{ streamId, edgeIds[], reason }],
 *   blockedEdges: [{ edgeId, from, to, reason }]
 * }
 *
 * CONTRACT:
 *   - Only display types "mixer" and "separator" map to solver units
 *     of the same kind. Splitter/flash have no display type in the
 *     current graph and are not synthesized here.
 *   - Every node is accounted for exactly once as either a mapped
 *     unit or a refusal. Boundary nodes (source/product/waste/
 *     coproduct), every other known display type, unknown types, and
 *     duplicate node-id occurrences are refusals with plain reasons.
 *     For duplicate node ids, edges resolve to the FIRST occurrence;
 *     later occurrences are refused rather than silently merged.
 *   - A named edge (spec is a string that is non-empty after trim)
 *     between two mapped units becomes that stream id in the source
 *     unit's outputs and destination unit's inputs. Unit inputs and
 *     outputs preserve graph edge order.
 *   - topology.streams is deliberately []: builder-topology counts
 *     declared stream ids in the same namespace as unit outputs, so
 *     repeating converted ids there would create duplicate-stream
 *     validation errors. Converted ids live in unit inputs/outputs,
 *     matching the existing Free builder panel topology shape.
 *   - Duplicate named specs among mapped-to-mapped edges are flagged
 *     in duplicates[] and NONE of those edges is converted; the
 *     bridge never picks a winner or merges them.
 *   - Mapped-to-mapped edges without a string stream name are listed
 *     in unnamed[] and are not converted.
 *   - Edges touching a refused node or a missing endpoint are listed
 *     in blockedEdges[] and do not become streams. Thus every edge
 *     is accounted for as converted, unnamed, duplicate, or blocked.
 *   - feeds/tears are empty and separator params are {}: feed data,
 *     tear designation/component, product/recycle/purge designation,
 *     and separator recovery are absent from the display graph and
 *     are left for validateTopology / the user to flag and supply.
 *     Nothing is defaulted or invented.
 *   - The input graph, its nodes, edges, and arrays are never
 *     mutated.
 *   - Malformed structure throws TypeError: graph not a plain
 *     object; nodes/edges missing or not arrays; a node/edge not a
 *     plain object; a node/edge without a string|number id; or an
 *     edge without string|number from/to endpoint ids. Unknown node
 *     TYPES do not throw; they are explicit refusals.
 */
(function () {
'use strict';

const PREFIX = '[flowsheet/builder-graph]';
const MAPPED_TYPES = { mixer: true, separator: true };

const REFUSAL_REASONS = {
  source: 'Material source is a feed boundary, not a solver unit — feed components, flows, temperature, pressure, and phase must be entered in the free builder.',
  product: 'Product boundary is not a solver unit — product designation must be entered in the free builder.',
  waste: 'Waste/offgas boundary is not a solver unit — purge or waste designation must be entered in the free builder.',
  coproduct: 'Coproduct boundary is not a solver unit — product designation must be entered in the free builder.',
  reactor: 'Reactor exists in the free builder, but the canvas graph carries no reaction stoichiometry, limiting component or conversion — add it in the free builder panel with those parameters.',
  compressor: 'Compressor exists in the free builder, but the canvas graph carries no outlet pressure or efficiency — add it in the free builder panel with those parameters.',
  pump: 'Pump exists in the free builder, but the canvas graph carries no outlet pressure, efficiency or liquid density — add it in the free builder panel with those parameters.',
  valve: 'No validated valve model in the free builder v1 — pressure-drop / flow relations are not modeled.',
  exchanger: 'Heat exchanger exists in the free builder, but the canvas graph carries no hot/cold inlet order or hot outlet temperature — add it in the free builder panel with inputs in order [hot, cold] and hotOutletT_K.',
  column: 'No validated distillation-column model in the free builder v1 — stage-by-stage equilibrium is not modeled.',
  tank: 'No validated tank model in the free builder v1 — inventory dynamics live in the Dynamics Lab, not the steady-state builder.',
  psa: 'No validated PSA model in the free builder v1 — adsorption equilibrium and cycle timing are not modeled.',
  membrane: 'No validated membrane model in the free builder v1 — permeation / selectivity relations are not modeled.',
  filter: 'No validated filter model in the free builder v1 — solids separation is not modeled.',
  dryer: 'No validated dryer model in the free builder v1 — drying kinetics and moisture balances are not modeled.',
  crystallizer: 'No validated crystallizer model in the free builder v1 — solubility / crystal-growth kinetics are not modeled.',
  decanter: 'No validated liquid-liquid decanter model in the free builder v1 — liquid-liquid equilibrium is not modeled.',
  granulator: 'No validated granulator model in the free builder v1 — solids formation is not modeled.',
  stripper: 'No validated stripping-column model in the free builder v1 — stage-by-stage equilibrium is not modeled.',
  washer: 'No validated washing-unit model in the free builder v1 — washing / mass-transfer relations are not modeled.',
  absorber: 'No validated absorption-unit model in the free builder v1 — gas-liquid equilibrium and mass transfer are not modeled.',
  electrolyzer: 'No validated electrolyzer model in the free builder v1 — electrochemical conversion is not modeled.',
  analyzer: 'Composition analyzer is an instrument, not a solver unit — it does not change a material stream in the free builder.',
  hopper: 'No validated solid-handling model in the free builder v1 — solids inventory and discharge are not modeled.',
  custom: 'Other/custom equipment has no validated solver model in the free builder v1 — its process behavior is not modeled.'
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' || typeof v === 'number';
const idKey = (v) => String(v);
const fail = (message) => { throw new TypeError(PREFIX + ' ' + message); };

function refusalReason(type) {
  if (typeof type === 'string' && Object.prototype.hasOwnProperty.call(REFUSAL_REASONS, type)) {
    return REFUSAL_REASONS[type];
  }
  return 'Unknown display equipment type "' + String(type) + '" has no validated solver model in the free builder v1.';
}

function streamName(edge) {
  if (typeof edge.spec !== 'string') return null;
  const name = edge.spec.trim();
  return name.length > 0 ? name : null;
}

function graphToTopology(graph) {
  if (!isObj(graph)) fail('graph must be a plain object with nodes[] and edges[].');
  if (!Array.isArray(graph.nodes)) fail('graph.nodes must be an array.');
  if (!Array.isArray(graph.edges)) fail('graph.edges must be an array.');

  const units = [];
  const refusals = [];
  const unitByNodeKey = new Map();
  const nodeStateByKey = new Map(); // first occurrence: { mapped, type }

  graph.nodes.forEach((node, index) => {
    if (!isObj(node)) fail('node at index ' + index + ' must be a plain object.');
    if (!isId(node.id)) fail('node at index ' + index + ' has no id (string|number required).');

    const key = idKey(node.id);
    const type = node.type;
    if (nodeStateByKey.has(key)) {
      refusals.push({
        nodeId: node.id,
        type: type,
        reason: 'Duplicate display node id "' + String(node.id) + '" — edges resolve to the first occurrence; this occurrence is not merged into it.'
      });
      return;
    }

    if (typeof type === 'string' && MAPPED_TYPES[type] === true) {
      const unit = { id: node.id, kind: type, inputs: [], outputs: [], params: {} };
      units.push(unit);
      unitByNodeKey.set(key, unit);
      nodeStateByKey.set(key, { mapped: true, type: type });
    } else {
      refusals.push({ nodeId: node.id, type: type, reason: refusalReason(type) });
      nodeStateByKey.set(key, { mapped: false, type: type });
    }
  });

  const unnamed = [];
  const duplicates = [];
  const blockedEdges = [];
  const candidates = [];

  graph.edges.forEach((edge, index) => {
    if (!isObj(edge)) fail('edge at index ' + index + ' must be a plain object.');
    if (!isId(edge.id)) fail('edge at index ' + index + ' has no id (string|number required).');
    if (!isId(edge.from)) fail('edge "' + String(edge.id) + '" has no from endpoint id (string|number required).');
    if (!isId(edge.to)) fail('edge "' + String(edge.id) + '" has no to endpoint id (string|number required).');

    const fromState = nodeStateByKey.get(idKey(edge.from));
    const toState = nodeStateByKey.get(idKey(edge.to));
    const blockers = [];
    if (!fromState) blockers.push('from endpoint "' + String(edge.from) + '" is not a display node');
    else if (!fromState.mapped) blockers.push('from endpoint "' + String(edge.from) + '" (' + String(fromState.type) + ') is refused');
    if (!toState) blockers.push('to endpoint "' + String(edge.to) + '" is not a display node');
    else if (!toState.mapped) blockers.push('to endpoint "' + String(edge.to) + '" (' + String(toState.type) + ') is refused');

    if (blockers.length > 0) {
      blockedEdges.push({
        edgeId: edge.id,
        from: edge.from,
        to: edge.to,
        reason: 'Edge is not converted because ' + blockers.join(' and ') + '.'
      });
      return;
    }

    const name = streamName(edge);
    if (name === null) {
      unnamed.push({
        edgeId: edge.id,
        from: edge.from,
        to: edge.to,
        reason: 'Stream has no user-supplied name (spec is not a non-empty string) — name this stream before solving; no name was invented.'
      });
      return;
    }
    candidates.push({ edge: edge, streamId: name });
  });

  const candidatesByStream = new Map();
  candidates.forEach((candidate) => {
    if (!candidatesByStream.has(candidate.streamId)) candidatesByStream.set(candidate.streamId, []);
    candidatesByStream.get(candidate.streamId).push(candidate);
  });

  const duplicateStreamIds = new Set();
  candidatesByStream.forEach((group, streamId) => {
    if (group.length < 2) return;
    duplicateStreamIds.add(streamId);
    duplicates.push({
      streamId: streamId,
      edgeIds: group.map((candidate) => candidate.edge.id),
      reason: 'Stream name "' + streamId + '" is used by ' + group.length + ' mapped edges — rename them uniquely; none was merged or converted.'
    });
  });

  candidates.forEach((candidate) => {
    if (duplicateStreamIds.has(candidate.streamId)) return;
    const fromUnit = unitByNodeKey.get(idKey(candidate.edge.from));
    const toUnit = unitByNodeKey.get(idKey(candidate.edge.to));
    fromUnit.outputs.push(candidate.streamId);
    toUnit.inputs.push(candidate.streamId);
  });

  return {
    topology: {
      units: units,
      streams: [],
      feeds: [],
      tears: []
    },
    refusals: refusals,
    unnamed: unnamed,
    duplicates: duplicates,
    blockedEdges: blockedEdges
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { graphToTopology };
}
})();
