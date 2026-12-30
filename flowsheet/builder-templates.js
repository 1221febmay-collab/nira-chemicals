/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER GUIDED-TEMPLATE BRIDGE (slice 4)
 * flowsheet/builder-templates.js
 *
 * Re-expresses the two routed guided-template topologies (methanol m-gas,
 * ammonia a-gas) as free-builder topologies, so the builder can show the
 * guided route shapes and the user can see exactly where the free builder
 * stops: at the reactor.
 *
 * IIFE-wrapped, ZERO requires: Node tests require it directly, and no
 * loader-table change is needed. It imports NOTHING from the routed
 * wrapper files or the routed config files — every value below is built
 * here, from the route SHAPES only (unit order, stream ids, tear pattern).
 *
 * Each function takes { withReactor } (default true):
 *
 *   withReactor: true (default) — the faithful shape, with the reactor
 *     step as a stoichiometric-reactor unit (id R-201) carrying NO
 *     params: this bridge invents no reaction spec, so validation
 *     reports the missing stoichiometry / limitingComponent /
 *     conversion until the user supplies them in the builder. This
 *     variant is for DISPLAY and for showing exactly what must be
 *     specified, never for solving as-is: solveBuilder throws the
 *     validation errors on it. (Before vc-60 the reactor kind itself
 *     was refused; it is now a prescribed-conversion op.)
 *
 *   withReactor: false — the HONESTLY REWIRED solvable variant. The
 *     mixer output feeds the separator directly, and the reactor unit
 *     AND its streams (R-OUT / REACTOR-OUT) are GONE — not silently
 *     bypassed, not replaced with invented values. What solves here is
 *     a different flowsheet (separation + recycle only, no reaction),
 *     and it must never be presented as the routed route.
 *
 * ALL NUMERIC VALUES IN THIS FILE ARE ILLUSTRATIVE. Feed molar flows,
 * feed T/P, separator recoveries, and splitter fractions are round
 * numbers chosen for this bridge only. They are NOT the routed configs
 * and must never be presented as routed values.
 *
 * SEPARATOR RECOVERY ORDERING (read before editing): separator recovery
 * is POSITIONAL on the inlet component list. The withReactor recovery
 * is in ROUTE order (the routed reactor emits streams in route order).
 * The withoutReactor recovery is in the MIXER's alphabetically-sorted
 * output order (the mixer sorts its outlet components), because there
 * the separator inlet IS the mixer output. Recovery is therefore built
 * BY COMPONENT NAME and mapped to the right order, so the trap is
 * structural, not a hand-aligned array.
 *
 * TEAR (identical in both variants): the recycle stream RECYCLE, tear
 * component Inert (methanol) / Ar (ammonia), driver SPL-1 — the routed
 * tear stream + component. The recycle loop still exists through the
 * splitter in the withoutReactor variant, so the tear path runs there.
 */
(function () {
'use strict';

// Recovery fractions BY NAME: lights pass to overhead (1); the
// condensable product species mostly condense to bottoms.
const METHANOL_RECOVERY_BY_NAME = Object.freeze({
  CO: 1, CO2: 1, H2: 1, CH3OH: 0.1, H2O: 0.05, Inert: 1
});
const AMMONIA_RECOVERY_BY_NAME = Object.freeze({
  N2: 1, H2: 1, NH3: 0.05, Ar: 1
});

// Route order = the order the routed reactor emits components.
const METHANOL_ROUTE_ORDER = Object.freeze(['CO', 'CO2', 'H2', 'CH3OH', 'H2O', 'Inert']);
const AMMONIA_ROUTE_ORDER = Object.freeze(['N2', 'H2', 'NH3', 'Ar']);

// Mixer output order = alphabetical (the mixer sorts its outlet).
const METHANOL_SORTED_ORDER = Object.freeze([...METHANOL_ROUTE_ORDER].sort());
const AMMONIA_SORTED_ORDER = Object.freeze([...AMMONIA_ROUTE_ORDER].sort());

// Illustrative feeds (NOT routed values): round kmol/h flows.
const METHANOL_FEED_FLOWS = Object.freeze([20, 10, 60, 0, 0, 2]);
const AMMONIA_FEED_FLOWS = Object.freeze([25, 75, 0, 1]);
const FEED_T = 298.15; // K (illustrative)
const FEED_P = 10; // bar (illustrative)

// Illustrative splitter split: PURGE 0.25, RECYCLE 0.75 (NOT routed).
const SPLIT_FRACTIONS = Object.freeze([0.25, 0.75]);

const byName = (order, map) => order.map((c) => map[c]);

const methanolTemplate = (options) => {
  const withReactor = !options || options.withReactor !== false;
  const units = [
    { id: 'MIX-1', kind: 'mixer', inputs: ['FRESH', 'RECYCLE'], outputs: ['R-FEED'] }
  ];
  if (withReactor) {
    units.push({ id: 'R-201', kind: 'reactor', inputs: ['R-FEED'], outputs: ['R-OUT'], params: {} });
    units.push({
      id: 'SEP-1', kind: 'separator', inputs: ['R-OUT'], outputs: ['OVHD', 'BOT'],
      params: { recovery: byName(METHANOL_ROUTE_ORDER, METHANOL_RECOVERY_BY_NAME) }
    });
  } else {
    // Rewired: mixer output feeds the separator directly; R-OUT is gone.
    units.push({
      id: 'SEP-1', kind: 'separator', inputs: ['R-FEED'], outputs: ['OVHD', 'BOT'],
      params: { recovery: byName(METHANOL_SORTED_ORDER, METHANOL_RECOVERY_BY_NAME) }
    });
  }
  units.push({
    id: 'SPL-1', kind: 'splitter', inputs: ['OVHD'], outputs: ['PURGE', 'RECYCLE'],
    params: { fractions: [...SPLIT_FRACTIONS] }
  });
  return {
    units,
    feeds: [{
      id: 'FRESH', components: [...METHANOL_ROUTE_ORDER],
      molarFlows: [...METHANOL_FEED_FLOWS], T: FEED_T, P: FEED_P, phase: 'gas'
    }],
    tears: [{ stream: 'RECYCLE', component: 'Inert', driverUnitId: 'SPL-1' }]
  };
};

const ammoniaTemplate = (options) => {
  const withReactor = !options || options.withReactor !== false;
  const units = [
    { id: 'MIX-1', kind: 'mixer', inputs: ['FRESH', 'RECYCLE'], outputs: ['REACTOR-FEED'] }
  ];
  if (withReactor) {
    units.push({ id: 'R-201', kind: 'reactor', inputs: ['REACTOR-FEED'], outputs: ['REACTOR-OUT'], params: {} });
    units.push({
      id: 'SEP-1', kind: 'separator', inputs: ['REACTOR-OUT'], outputs: ['SEP-OVHD', 'SEP-BOT'],
      params: { recovery: byName(AMMONIA_ROUTE_ORDER, AMMONIA_RECOVERY_BY_NAME) }
    });
  } else {
    // Rewired: mixer output feeds the separator directly; REACTOR-OUT is gone.
    units.push({
      id: 'SEP-1', kind: 'separator', inputs: ['REACTOR-FEED'], outputs: ['SEP-OVHD', 'SEP-BOT'],
      params: { recovery: byName(AMMONIA_SORTED_ORDER, AMMONIA_RECOVERY_BY_NAME) }
    });
  }
  units.push({
    id: 'SPL-1', kind: 'splitter', inputs: ['SEP-OVHD'], outputs: ['PURGE', 'RECYCLE'],
    params: { fractions: [...SPLIT_FRACTIONS] }
  });
  return {
    units,
    feeds: [{
      id: 'FRESH', components: [...AMMONIA_ROUTE_ORDER],
      molarFlows: [...AMMONIA_FEED_FLOWS], T: FEED_T, P: FEED_P, phase: 'gas'
    }],
    tears: [{ stream: 'RECYCLE', component: 'Ar', driverUnitId: 'SPL-1' }]
  };
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { methanolTemplate, ammoniaTemplate };
}
})();
