/* NIRA Chemicals V10 — Phase 5, P5-2: GUIDED TEMPLATE DESCRIBER
 * flowsheet/presets.js
 *
 * Pure, deterministic describer for the three guided flowsheet templates.
 * describeTemplate(route, config) returns:
 *   { route, title, model, assumptions[], configLines[] }
 *
 * The config object is OPAQUE: only fields that actually exist (as own
 * properties) are described, one line per field; nothing is invented and
 * nothing is defaulted. A field present with an undefined value is
 * skipped (it carries no information, matching JSON semantics). Known
 * fields get a typed line when the value has the expected type, else a
 * generic "name: value" line; unknown fields always get the generic line.
 *
 * This module does NOT run the flowsheet, does NOT validate physics, and
 * does NOT compare against benchmark anchors — it only describes the
 * template and the config it was given.
 * IIFE-wrapped so the file is browser-loadable later (P3-3 lesson).
 */
(function () {
'use strict';

const TITLES = {
  'methanol-m-gas': 'Methanol (m-gas)',
  'ammonia-a-gas': 'Ammonia (a-gas)',
  'nitrogen-n-gas': 'Nitrogen (n-gas)'
};

const MODEL = 'Flowsheet template (guided)';

const ASSUMPTIONS = [
  'Sequential-modular solver: units are solved in flowsheet order.',
  'Prescribed splits where the template uses them (separator recovery, purge fraction).',
  'Steady-state only: no inventory, no transients.',
  'Dynamics not included: no tank levels, no controllers, no time stepping.'
];

// [fieldName, formatter] in canonical output order. A formatter returns
// null when the value does not have the expected type, in which case the
// caller falls back to the generic line.
const KNOWN_FIELDS = [
  ['routeId', function (v) { return typeof v === 'string' ? 'Route ID: ' + v : null; }],
  ['freshFeedKgH', function (v) { return typeof v === 'number' ? 'Fresh feed: ' + String(v) + ' kg/h' : null; }],
  ['recycleEnabled', function (v) { return typeof v === 'boolean' ? 'Recycle: ' + (v ? 'enabled' : 'disabled') : null; }],
  ['purgeFraction', function (v) { return typeof v === 'number' ? 'Purge fraction: ' + String(v) : null; }],
  ['tReactorOutC', function (v) { return typeof v === 'number' ? 'Reactor outlet temperature: ' + String(v) + ' °C' : null; }],
  ['pLoopBar', function (v) { return typeof v === 'number' ? 'Loop pressure: ' + String(v) + ' bar' : null; }]
];

function formatValue(v) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v === null) return 'null';
  return JSON.stringify(v);
}

function genericLine(name, v) {
  return name + ': ' + formatValue(v);
}

function hasOwn(obj, name) {
  return Object.prototype.hasOwnProperty.call(obj, name);
}

function describeTemplate(route, config) {
  if (typeof route !== 'string' || !hasOwn(TITLES, route)) {
    throw new Error('[flowsheet/presets] unknown route: ' + String(route));
  }
  if (Array.isArray(config)) {
    throw new TypeError('[flowsheet/presets] config must be a plain object, not an array.');
  }
  if (!config || typeof config !== 'object') {
    throw new TypeError('[flowsheet/presets] config must be a plain object.');
  }
  const configLines = [];
  const seen = {};
  for (let i = 0; i < KNOWN_FIELDS.length; i++) {
    const name = KNOWN_FIELDS[i][0];
    if (hasOwn(config, name) && config[name] !== undefined) {
      const line = KNOWN_FIELDS[i][1](config[name]);
      configLines.push(line !== null ? line : genericLine(name, config[name]));
      seen[name] = true;
    }
  }
  const keys = Object.keys(config);
  for (let j = 0; j < keys.length; j++) {
    const name = keys[j];
    if (seen[name] || config[name] === undefined) continue;
    configLines.push(genericLine(name, config[name]));
  }
  return {
    route: route,
    title: TITLES[route],
    model: MODEL,
    assumptions: ASSUMPTIONS.slice(),
    configLines: configLines
  };
}

module.exports = {
  describeTemplate: describeTemplate
};
})();
