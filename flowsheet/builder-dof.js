/* NIRA Chemicals V10 — Phase 5: FREE BUILDER DoF CHECKLIST (slice 9)
 * flowsheet/builder-dof.js
 *
 * Pre-flight specification checklist for the free plant builder: plain-
 * English diagnostics shown BEFORE the user clicks Run, e.g.
 * "Splitter S1: fractions sum to 0.85 (must equal 1)",
 * "Mixer M1: inlet feed pressures differ (5 bar vs 8 bar) — equal P
 * required", "Separator V1: 3 recovery values given — length is
 * checked against inlet components at solve time".
 *
 * IIFE-wrapped, ZERO requires: Node tests require it directly, and
 * browser registration is a plain loader triple (parent's wiring step).
 * Because it cannot require builder-palette.js, the 7 refusal texts
 * below are copied verbatim from flowsheet/builder-palette.js (slice 3)
 * and must be kept in sync with it.
 *
 * Honesty contract:
 *   - Every diagnostic is derived ONLY from the topology data plus the
 *     real rules in flowsheet/builder-topology.js (validateTopology,
 *     slice 1) and flowsheet/builder-palette.js (arity + param schema,
 *     slice 3). No heuristic guessing, no invented numbers: sums,
 *     counts and pressures reported are the user's own values.
 *   - This is a PRE-FLIGHT AID only. validateTopology + Run remain the
 *     authority: a ready=true checklist does not guarantee convergence,
 *     and solve-time checks (separator recovery length vs inlet
 *     components, feed component ids) still apply.
 *   - Never throws on user data: malformed topologies return error
 *     items. (No TypeError path — structural problems are items.)
 *
 * specificationChecklist(topo) -> { ready, items }
 *   items: [{ level: 'ok' | 'warn' | 'error', text: string }]
 *   ready is true ONLY when there are zero error items (warn items do
 *   not block). When everything passes, one ok item summarizes the
 *   counts. An empty topology (no units or no feeds) is an error:
 *   there is nothing to solve yet (checklist-level rule).
 *   Sections: units and feeds must be arrays (missing/not-array is a
 *   single structural error item); streams and tears may be absent
 *   (treated as empty, mirroring validateTopology) but must be arrays
 *   when present.
 *
 * Rules mirrored, with sources:
 *   builder-topology.js: known kinds; duplicate unit ids; duplicate
 *     stream ids across feeds + unit outputs + declared streams;
 *     every unit input is a feed, a produced stream, or a tear;
 *     arity mixer inputs >= 2, splitter outputs >= 2, separator and
 *     flash outputs exactly 2, heater/valve/compressor/pump/reactor exactly 1 in / 1 out,
 *     exchanger exactly 2 in ([hot, cold]) / 2 out;
 *     heater outletT_K > 0 K, valve/compressor/pump outletP_bar
 *     > 0 bar, compressor/pump efficiency in (0,1], pump
 *     density_kg_m3 > 0, exchanger hotOutletT_K > 0 K and optional
 *     U_W_m2K > 0, reactor stoichiometry object of finite non-zero
 *     coefficients + limitingComponent + conversion in [0, 1] +
 *     optional mode (reaction mass balance and limiting presence
 *     deferred to solve time) (outlet vs inlet P ordering checked where
 *     inlet pressure is known, i.e.
 *     feed inlets — never guessed); separator recovery numeric array of
 *     finite numbers (length deferred to solve time -> warn);
 *     tear component non-empty, exactly one producer, driverUnitId
 *     must match producer; feed T > 0, P > 0, molar flows finite
 *     and >= 0, components/molarFlows equal length; every cycle
 *     needs a designated tear produced and consumed inside it.
 *   builder-palette.js: mixer outputs exactly 1 and inlets share
 *     pressure (checked only where inlet pressures are known, i.e.
 *     feed inlets — unit-output pressures are unknown pre-solve and
 *     are never guessed); splitter/separator/flash inputs exactly 1;
 *     splitter fractions required, one per outlet, each in [0,1],
 *     summing to exactly 1 (1e-9 float tolerance, actual sum
 *     reported); flash T_K > 0 K and P_bar > 0 bar required;
 *     7 refused kinds with their plain refusal reasons.
 *   Designations (slice 5/8 shape, e.g. { product: 'P1' }): each
 *     designated stream must exist (feed, unit output, or tear).
 */
(function () {
'use strict';

const PREFIX = '[flowsheet/builder-dof]';

const KNOWN_KINDS = ['mixer', 'splitter', 'separator', 'flash', 'heater', 'valve', 'compressor', 'pump', 'exchanger', 'reactor'];

// Copied verbatim from flowsheet/builder-palette.js (slice 3) — keep in sync.
const REFUSALS = {
  column: 'No validated distillation-column model in the free builder v1 — stage-by-stage equilibrium is not modeled.',
  tank: 'No validated tank model in the free builder v1 — inventory dynamics live in the Dynamics Lab, not the steady-state builder.',
  psa: 'No validated PSA model in the free builder v1 — adsorption equilibrium and cycle timing are not modeled.',
  membrane: 'No validated membrane model in the free builder v1 — permeation / selectivity relations are not modeled.',
  filter: 'No validated filter model in the free builder v1 — solids separation is not modeled.',
  dryer: 'No validated dryer model in the free builder v1 — drying kinetics and moisture balances are not modeled.',
  crystallizer: 'No validated crystallizer model in the free builder v1 — solubility / crystal-growth kinetics are not modeled.'
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' || typeof v === 'number';
const idStr = (v) => String(v);
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);
// Plain number formatting: no fake precision, no trailing zeros.
const fmt = (v) => String(parseFloat(Number(v).toFixed(6)));

const specificationChecklist = (topo) => {
  const items = [];
  const error = (text) => items.push({ level: 'error', text });
  const warn = (text) => items.push({ level: 'warn', text });
  const finish = () => {
    const ready = !items.some((i) => i.level === 'error');
    return { ready, items };
  };

  // --- Structural -------------------------------------------------------
  if (!isObj(topo)) {
    error('Topology must be an object with units and feeds arrays.');
    return finish();
  }
  if (!Array.isArray(topo.units) || !Array.isArray(topo.feeds)) {
    error('Topology needs units and feeds arrays before it can be checked.');
    return finish();
  }
  if (topo.streams !== undefined && !Array.isArray(topo.streams)) {
    error('Topology streams must be an array when present.');
    return finish();
  }
  if (topo.tears !== undefined && !Array.isArray(topo.tears)) {
    error('Topology tears must be an array when present.');
    return finish();
  }
  const unitsRaw = topo.units;
  const feedsRaw = topo.feeds;
  const streamsRaw = Array.isArray(topo.streams) ? topo.streams : [];
  const tearsRaw = Array.isArray(topo.tears) ? topo.tears : [];

  if (unitsRaw.length === 0 || feedsRaw.length === 0) {
    error('Nothing to run yet: add at least one feed and one unit (currently '
      + feedsRaw.length + ' feed(s), ' + unitsRaw.length + ' unit(s)).');
    return finish();
  }

  // --- Normalize units / feeds / streams / tears ------------------------
  const unitList = [];
  unitsRaw.forEach((u, i) => {
    if (!isObj(u)) { error('Unit at index ' + i + ' must be an object.'); return; }
    if (!isId(u.id)) { error('Unit at index ' + i + ' has no id.'); return; }
    unitList.push(u);
  });
  const unitIdCounts = new Map();
  unitList.forEach((u) => unitIdCounts.set(idStr(u.id), (unitIdCounts.get(idStr(u.id)) || 0) + 1));
  unitIdCounts.forEach((n, id) => {
    if (n > 1) error('Duplicate unit id "' + id + '" (' + n + ' units) — unit ids must be unique.');
  });
  // Graph checks use first occurrence per unit id (mirrors validator).
  const graphUnits = [];
  const seenUnitIds = new Set();
  unitList.forEach((u) => {
    if (!seenUnitIds.has(idStr(u.id))) { seenUnitIds.add(idStr(u.id)); graphUnits.push(u); }
  });

  const feedList = [];
  const feedById = new Map();
  feedsRaw.forEach((f, i) => {
    if (!isObj(f)) { error('Feed at index ' + i + ' must be an object.'); return; }
    if (!isId(f.id)) { error('Feed at index ' + i + ' has no id.'); return; }
    feedList.push(f);
    if (!feedById.has(idStr(f.id))) feedById.set(idStr(f.id), f);
  });

  // Stream namespace: feeds + unit outputs + declared streams.
  const producerOf = new Map();
  const namespace = new Map();
  const noteStream = (id, src) => {
    const s = idStr(id);
    if (!namespace.has(s)) namespace.set(s, []);
    namespace.get(s).push(src);
  };
  feedList.forEach((f) => noteStream(f.id, 'feed'));
  graphUnits.forEach((u) => {
    if (!Array.isArray(u.outputs)) return;
    u.outputs.forEach((o) => {
      if (!isId(o)) return;
      noteStream(o, 'unit output');
      if (!producerOf.has(idStr(o))) producerOf.set(idStr(o), u);
    });
  });
  streamsRaw.forEach((s, i) => {
    if (!isObj(s)) { error('Declared stream at index ' + i + ' must be an object.'); return; }
    if (!isId(s.id)) { error('Declared stream at index ' + i + ' has no id.'); return; }
    noteStream(s.id, 'declared stream');
  });
  namespace.forEach((sources, id) => {
    if (sources.length > 1) {
      error('Duplicate stream id "' + id + '" (' + sources.join(', ') + ') — stream ids must be unique.');
    }
  });

  // Tears (normalized early: input resolution may reference them).
  const tearList = [];
  tearsRaw.forEach((t, i) => {
    if (!isObj(t)) { error('Tear at index ' + i + ' must be an object.'); return; }
    tearList.push({ stream: t.stream, component: t.component, driverUnitId: t.driverUnitId, index: i });
  });
  const tearStreams = new Set();
  tearList.forEach((t) => { if (isId(t.stream)) tearStreams.add(idStr(t.stream)); });

  // --- Per-unit checks ----------------------------------------------------
  graphUnits.forEach((u) => {
    const label = 'Unit ' + u.id;
    const kind = u.kind;
    if (Object.prototype.hasOwnProperty.call(REFUSALS, kind)) {
      error(label + ' (' + kind + '): ' + REFUSALS[kind]);
    } else if (!KNOWN_KINDS.includes(kind)) {
      error(label + ' has unknown kind "' + String(kind) + '" — available kinds: mixer, splitter, separator, flash, heater, valve, compressor, pump, exchanger, reactor.');
    }
    const inputsOk = Array.isArray(u.inputs);
    const outputsOk = Array.isArray(u.outputs);
    if (!inputsOk) error(label + ': inputs must be an array of stream ids.');
    if (!outputsOk) error(label + ': outputs must be an array of stream ids.');
    const inputs = inputsOk ? u.inputs : [];
    const outputs = outputsOk ? u.outputs : [];

    inputs.forEach((inp) => {
      if (!isId(inp)) { error(label + ': input must be a stream id.'); return; }
      const s = idStr(inp);
      if (!feedById.has(s) && !producerOf.has(s) && !tearStreams.has(s)) {
        error(label + ': input "' + inp + '" is not connected — it is not a feed, another unit\'s output, or a declared tear stream.');
      }
    });
    outputs.forEach((o) => {
      if (!isId(o)) error(label + ': output must be a stream id.');
    });

    const params = isObj(u.params) ? u.params : {};
    if (kind === 'mixer') {
      if (inputsOk && inputs.length < 2) {
        error('Mixer ' + u.id + ': needs at least 2 inlets (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length !== 1) {
        error('Mixer ' + u.id + ': needs exactly 1 outlet (got ' + outputs.length + ').');
      }
      // Equal-P: checked only where inlet pressures are known (feeds).
      const feedPressures = [];
      inputs.forEach((inp) => {
        const f = isId(inp) ? feedById.get(idStr(inp)) : undefined;
        if (f && isFiniteNumber(f.P)) feedPressures.push({ id: f.id, P: f.P });
      });
      const distinctP = [...new Set(feedPressures.map((x) => x.P))];
      if (distinctP.length > 1) {
        error('Mixer ' + u.id + ': inlet feed pressures differ ('
          + feedPressures.map((x) => x.id + ' at ' + fmt(x.P) + ' bar').join(', ')
          + ') — equal P required.');
      }
    }
    if (kind === 'splitter') {
      if (inputsOk && inputs.length !== 1) {
        error('Splitter ' + u.id + ': needs exactly 1 inlet (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length < 2) {
        error('Splitter ' + u.id + ': needs at least 2 outlets (got ' + outputs.length + ').');
      }
      const fr = params.fractions;
      if (!Array.isArray(fr)) {
        error('Splitter ' + u.id + ': fractions are required (one fraction per outlet, summing to exactly 1).');
      } else {
        if (outputsOk && fr.length !== outputs.length) {
          error('Splitter ' + u.id + ': expected ' + outputs.length
            + ' fraction value(s) (one per outlet), got ' + fr.length + '.');
        }
        let sum = 0;
        let allFinite = true;
        fr.forEach((v, j) => {
          if (!isFiniteNumber(v)) {
            allFinite = false;
            error('Splitter ' + u.id + ': fractions[' + j + '] must be a finite number.');
          } else {
            sum += v;
            if (v < 0 || v > 1) {
              error('Splitter ' + u.id + ': fractions[' + j + '] is ' + fmt(v) + ' — each fraction must be in [0, 1].');
            }
          }
        });
        if (allFinite && Math.abs(sum - 1) > 1e-9) {
          error('Splitter ' + u.id + ': fractions sum to ' + fmt(sum) + ' (must equal 1).');
        }
      }
    }
    if (kind === 'separator') {
      if (inputsOk && inputs.length !== 1) {
        error('Separator ' + u.id + ': needs exactly 1 inlet (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length !== 2) {
        error('Separator ' + u.id + ': needs exactly 2 outlets (got ' + outputs.length + ').');
      }
      const rec = params.recovery;
      if (!Array.isArray(rec)) {
        error('Separator ' + u.id + ': recovery is required (one recovery value per inlet component).');
      } else if (!rec.every(isFiniteNumber)) {
        error('Separator ' + u.id + ': recovery must be finite numbers only.');
      } else {
        warn('Separator ' + u.id + ': ' + rec.length
          + ' recovery value(s) given — length is checked against inlet components at solve time.');
      }
    }
    if (kind === 'flash') {
      if (inputsOk && inputs.length !== 1) {
        error('Flash ' + u.id + ': needs exactly 1 inlet (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length !== 2) {
        error('Flash ' + u.id + ': needs exactly 2 outlets (got ' + outputs.length + ').');
      }
      if (!isFiniteNumber(params.T_K) || params.T_K <= 0) {
        error('Flash ' + u.id + ': T_K is required and must be > 0 K'
          + (params.T_K === undefined ? ' (not set).' : ' (got ' + String(params.T_K) + ').'));
      }
      if (!isFiniteNumber(params.P_bar) || params.P_bar <= 0) {
        error('Flash ' + u.id + ': P_bar is required and must be > 0 bar'
          + (params.P_bar === undefined ? ' (not set).' : ' (got ' + String(params.P_bar) + ').'));
      }
    }
    if (kind === 'heater') {
      if (inputsOk && inputs.length !== 1) {
        error('Heater ' + u.id + ': needs exactly 1 inlet (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length !== 1) {
        error('Heater ' + u.id + ': needs exactly 1 outlet (got ' + outputs.length + ').');
      }
      if (!isFiniteNumber(params.outletT_K) || params.outletT_K <= 0) {
        error('Heater ' + u.id + ': outletT_K is required and must be > 0 K'
          + (params.outletT_K === undefined ? ' (not set).' : ' (got ' + String(params.outletT_K) + ').'));
      }
    }
    if (kind === 'valve') {
      if (inputsOk && inputs.length !== 1) {
        error('Valve ' + u.id + ': needs exactly 1 inlet (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length !== 1) {
        error('Valve ' + u.id + ': needs exactly 1 outlet (got ' + outputs.length + ').');
      }
      if (!isFiniteNumber(params.outletP_bar) || params.outletP_bar <= 0) {
        error('Valve ' + u.id + ': outletP_bar is required and must be > 0 bar'
          + (params.outletP_bar === undefined ? ' (not set).' : ' (got ' + String(params.outletP_bar) + ').'));
      } else {
        // Outlet < inlet P: checked only where inlet pressure is known
        // (feed inlets) — unit-output pressures are never guessed.
        const feedIn = inputs.length === 1 && isId(inputs[0])
          ? feedById.get(idStr(inputs[0])) : undefined;
        if (feedIn && isFiniteNumber(feedIn.P) && !(params.outletP_bar < feedIn.P)) {
          error('Valve ' + u.id + ': outletP_bar ' + fmt(params.outletP_bar)
            + ' bar must be below inlet feed pressure ' + fmt(feedIn.P)
            + ' bar — a valve only lets pressure down.');
        }
      }
    }
    if (kind === 'compressor' || kind === 'pump') {
      const label2 = kind === 'compressor' ? 'Compressor' : 'Pump';
      if (inputsOk && inputs.length !== 1) {
        error(label2 + ' ' + u.id + ': needs exactly 1 inlet (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length !== 1) {
        error(label2 + ' ' + u.id + ': needs exactly 1 outlet (got ' + outputs.length + ').');
      }
      if (!isFiniteNumber(params.outletP_bar) || params.outletP_bar <= 0) {
        error(label2 + ' ' + u.id + ': outletP_bar is required and must be > 0 bar'
          + (params.outletP_bar === undefined ? ' (not set).' : ' (got ' + String(params.outletP_bar) + ').'));
      } else {
        const feedIn = inputs.length === 1 && isId(inputs[0])
          ? feedById.get(idStr(inputs[0])) : undefined;
        if (feedIn && isFiniteNumber(feedIn.P) && !(params.outletP_bar > feedIn.P)) {
          error(label2 + ' ' + u.id + ': outletP_bar ' + fmt(params.outletP_bar)
            + ' bar must be above inlet feed pressure ' + fmt(feedIn.P)
            + ' bar — it raises pressure; use a valve to let it down.');
        }
      }
      if (!isFiniteNumber(params.efficiency) || params.efficiency <= 0 || params.efficiency > 1) {
        error(label2 + ' ' + u.id + ': efficiency is required and must be in (0, 1]'
          + (params.efficiency === undefined ? ' (not set).' : ' (got ' + String(params.efficiency) + ').'));
      }
      if (kind === 'pump'
          && (!isFiniteNumber(params.density_kg_m3) || params.density_kg_m3 <= 0)) {
        error('Pump ' + u.id + ': density_kg_m3 is required and must be > 0 kg/m3 (user-supplied; no density database is claimed)'
          + (params.density_kg_m3 === undefined ? ' (not set).' : ' (got ' + String(params.density_kg_m3) + ').'));
      }
    }
    if (kind === 'exchanger') {
      if (inputsOk && inputs.length !== 2) {
        error('Heat exchanger ' + u.id + ': needs exactly 2 inlets in order [hot, cold] (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length !== 2) {
        error('Heat exchanger ' + u.id + ': needs exactly 2 outlets in order [hotOut, coldOut] (got ' + outputs.length + ').');
      }
      if (!isFiniteNumber(params.hotOutletT_K) || params.hotOutletT_K <= 0) {
        error('Heat exchanger ' + u.id + ': hotOutletT_K is required and must be > 0 K'
          + (params.hotOutletT_K === undefined ? ' (not set).' : ' (got ' + String(params.hotOutletT_K) + ').'));
      } else {
        // Temperature ordering checked only where inlet temperatures are
        // known (feed inlets) — unit-output temperatures are never guessed.
        const hotFeed = inputs.length === 2 && isId(inputs[0])
          ? feedById.get(idStr(inputs[0])) : undefined;
        const coldFeed = inputs.length === 2 && isId(inputs[1])
          ? feedById.get(idStr(inputs[1])) : undefined;
        if (hotFeed && coldFeed && isFiniteNumber(hotFeed.T) && isFiniteNumber(coldFeed.T)
            && !(hotFeed.T > coldFeed.T)) {
          error('Heat exchanger ' + u.id + ': hot inlet feed T ' + fmt(hotFeed.T)
            + ' K must be above cold inlet feed T ' + fmt(coldFeed.T)
            + ' K — inputs are in order [hot, cold].');
        }
        if (hotFeed && isFiniteNumber(hotFeed.T) && !(params.hotOutletT_K < hotFeed.T)) {
          error('Heat exchanger ' + u.id + ': hotOutletT_K ' + fmt(params.hotOutletT_K)
            + ' K must be below hot inlet feed T ' + fmt(hotFeed.T)
            + ' K — the hot side must cool.');
        }
        if (coldFeed && isFiniteNumber(coldFeed.T) && !(params.hotOutletT_K > coldFeed.T)) {
          error('Heat exchanger ' + u.id + ': temperature cross — hotOutletT_K '
            + fmt(params.hotOutletT_K) + ' K must stay above cold inlet feed T '
            + fmt(coldFeed.T) + ' K.');
        }
      }
      if (params.U_W_m2K !== undefined
          && (!isFiniteNumber(params.U_W_m2K) || params.U_W_m2K <= 0)) {
        error('Heat exchanger ' + u.id + ': optional U_W_m2K must be > 0 W/m2/K when supplied (got '
          + String(params.U_W_m2K) + ').');
      }
    }
    if (kind === 'reactor') {
      if (inputsOk && inputs.length !== 1) {
        error('Reactor ' + u.id + ': needs exactly 1 inlet (got ' + inputs.length + ').');
      }
      if (outputsOk && outputs.length !== 1) {
        error('Reactor ' + u.id + ': needs exactly 1 outlet (got ' + outputs.length + ').');
      }
      const stoich = params.stoichiometry;
      if (!isObj(stoich) || Object.keys(stoich).length === 0) {
        error('Reactor ' + u.id + ': stoichiometry is required (component coefficients, reactants negative, products positive).');
      } else if (!Object.keys(stoich).every((c) => isFiniteNumber(stoich[c]) && stoich[c] !== 0)) {
        error('Reactor ' + u.id + ': stoichiometry coefficients must be finite non-zero numbers.');
      } else {
        warn('Reactor ' + u.id + ': reaction mass balance and limiting-component presence are checked at solve time; kinetics are NOT modeled (prescribed conversion only).');
      }
      if (typeof params.limitingComponent !== 'string' || params.limitingComponent.length === 0) {
        error('Reactor ' + u.id + ': limitingComponent is required (the reactant whose conversion is prescribed).');
      }
      if (!isFiniteNumber(params.conversion) || params.conversion < 0 || params.conversion > 1) {
        error('Reactor ' + u.id + ': conversion is required and must be in [0, 1]'
          + (params.conversion === undefined ? ' (not set).' : ' (got ' + String(params.conversion) + ').'));
      }
      if (params.mode !== undefined && params.mode !== 'isothermal' && params.mode !== 'adiabatic') {
        error('Reactor ' + u.id + ': optional mode must be "isothermal" or "adiabatic" when supplied (got '
          + String(params.mode) + ').');
      }
    }
  });

  // --- Feed checks --------------------------------------------------------
  feedList.forEach((f) => {
    if (!Array.isArray(f.components) || !Array.isArray(f.molarFlows)) {
      error('Feed ' + f.id + ': components and molarFlows must be arrays.');
    } else {
      if (f.components.length !== f.molarFlows.length) {
        error('Feed ' + f.id + ': ' + f.components.length + ' component(s) but '
          + f.molarFlows.length + ' molar flow value(s) — counts must match.');
      }
      let total = 0;
      let allValid = true;
      f.molarFlows.forEach((v, j) => {
        if (!isFiniteNumber(v) || v < 0) {
          allValid = false;
          error('Feed ' + f.id + ': molarFlows[' + j + '] must be finite and >= 0'
            + (v === undefined ? '.' : ' (got ' + String(v) + ').'));
        } else {
          total += v;
        }
      });
      if (allValid && f.molarFlows.length > 0 && total === 0) {
        warn('Feed ' + f.id + ': total molar flow is 0 kmol/h — this feed carries nothing.');
      }
    }
    if (!isFiniteNumber(f.T) || f.T <= 0) {
      error('Feed ' + f.id + ': T is required and must be > 0 K'
        + (f.T === undefined ? ' (not set).' : ' (got ' + String(f.T) + ').'));
    }
    if (!isFiniteNumber(f.P) || f.P <= 0) {
      error('Feed ' + f.id + ': P is required and must be > 0 bar'
        + (f.P === undefined ? ' (not set).' : ' (got ' + String(f.P) + ').'));
    }
  });

  // --- Tear checks ----------------------------------------------------------
  tearList.forEach((t) => {
    if (!isId(t.stream)) {
      error('Tear at index ' + t.index + ' has no stream id.');
      return;
    }
    if (typeof t.component !== 'string' || t.component.length === 0) {
      error('Tear "' + t.stream + '": convergence component is required (non-empty string).');
    }
    const producers = graphUnits.filter((u) =>
      Array.isArray(u.outputs) && u.outputs.some((o) => isId(o) && idStr(o) === idStr(t.stream)));
    if (producers.length === 0) {
      error('Tear "' + t.stream + '" is produced by no unit — a tear must be a unit output stream.');
    } else if (producers.length > 1) {
      error('Tear "' + t.stream + '" is produced by ' + producers.length + ' units ('
        + producers.map((p) => p.id).join(', ') + ') — exactly one producer is required.');
    } else if (t.driverUnitId !== undefined && idStr(t.driverUnitId) !== idStr(producers[0].id)) {
      error('Tear "' + t.stream + '": driverUnitId "' + t.driverUnitId
        + '" does not match its producer "' + producers[0].id + '".');
    }
  });

  // --- Designation checks ---------------------------------------------------
  if (topo.designations !== undefined) {
    if (!isObj(topo.designations)) {
      error('Designations must be an object (e.g. { product: "P1" }).');
    } else {
      Object.keys(topo.designations).forEach((key) => {
        const v = topo.designations[key];
        if (!isId(v)) {
          error('Designation "' + key + '" must name a stream id.');
          return;
        }
        const s = idStr(v);
        if (!feedById.has(s) && !producerOf.has(s) && !tearStreams.has(s)) {
          error('Designation "' + key + '" references unknown stream "' + v
            + '" — it is not a feed, a unit output, or a declared tear stream.');
        }
      });
    }
  }

  // --- Cycle check (mirrors validateTopology SCC rule) ----------------------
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
  const reach = new Map();
  graphUnits.forEach((u) => {
    const seen = new Set();
    const stack = [...(adj.get(idStr(u.id)) || [])];
    while (stack.length) {
      const x = stack.pop();
      if (seen.has(x)) continue;
      seen.add(x);
      (adj.get(x) || []).forEach((y) => { if (!seen.has(y)) stack.push(y); });
    }
    reach.set(idStr(u.id), seen);
  });
  const assigned = new Set();
  graphUnits.forEach((u) => {
    const uid = idStr(u.id);
    if (assigned.has(uid)) return;
    const comp = graphUnits.filter((v) => {
      const vid = idStr(v.id);
      return vid === uid || (reach.get(uid).has(vid) && reach.get(vid).has(uid));
    });
    comp.forEach((v) => assigned.add(idStr(v.id)));
    const selfLoop = comp.length === 1 && Array.isArray(comp[0].inputs) && Array.isArray(comp[0].outputs)
      && comp[0].inputs.some((inp) => isId(inp)
        && comp[0].outputs.some((o) => isId(o) && idStr(o) === idStr(inp)));
    if (!(comp.length > 1 || selfLoop)) return;
    const memberIds = new Set(comp.map((v) => idStr(v.id)));
    const covered = tearList.some((t) => {
      if (!isId(t.stream)) return false;
      const prod = producerOf.get(idStr(t.stream));
      if (!prod || !memberIds.has(idStr(prod.id))) return false;
      return (consumersOf.get(idStr(t.stream)) || [])
        .some((c) => memberIds.has(idStr(c.id)));
    });
    if (!covered) {
      error('Recycle loop [' + comp.map((v) => v.id).join(', ')
        + '] has no designated tear stream — declare a tear on one stream in the loop.');
    }
  });

  // --- Summary --------------------------------------------------------------
  const result = finish();
  if (result.ready) {
    items.push({
      level: 'ok',
      text: 'Ready to run: ' + graphUnits.length + ' unit(s), ' + feedList.length
        + ' feed(s), ' + tearList.length + ' tear(s). Specification checks passed — '
        + 'Run remains the authority (convergence is not guaranteed).'
    });
  }
  return finish();
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { specificationChecklist };
}
})();
