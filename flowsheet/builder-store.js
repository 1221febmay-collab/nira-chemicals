/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER PERSISTENCE (slice 8)
 * flowsheet/builder-store.js
 *
 * Save / load / export / import of the free-builder topology JSON, so the
 * builder form state (units / feeds / tears / designations) survives a
 * page reload. IIFE-wrapped, ZERO requires: Node tests require it
 * directly, and the storage adapter is INJECTED by the caller (the panel
 * passes window.localStorage; tests pass an in-memory stub). This module
 * never touches localStorage, the DOM, or any routed-plant state itself.
 *
 * STORAGE_KEY = 'nira-builder-topology-v1'
 *   Collision check (index.html grepped 24 Dec 2026): the only existing
 *   localStorage keys are the routed project store
 *   storeKey = 'nira-chemicals-v8-project-index' and the profile name
 *   'nc-local-profile'; there is no sessionStorage use at all. The builder
 *   key is a distinct literal that equals neither, and every function
 *   below reads / writes / removes ONLY this key — routed-plant and
 *   project data can never be read, overwritten, or cleared from here.
 *
 * Envelope: serializeTopology(topo) -> JSON string of
 *   { version: 1, topology: topo }
 * The version lets a future shape change be detected and REFUSED instead
 * of silently misread. Extra fields on the topology (e.g. designations)
 * are carried through untouched; nothing is stripped, defaulted, or
 * invented in either direction.
 *
 * Contracts:
 *   serializeTopology(topo) -> string
 *     Throws TypeError when topo is not a plain object, or when any of
 *     topo.units / topo.streams / topo.feeds / topo.tears is missing or
 *     not an array (a topology that could not be loaded back is never
 *     written). Structural checks ONLY — see below.
 *   parseTopology(json) -> topology object
 *     Throws (clear, prefixed message) on: non-string input, malformed
 *     JSON, a missing/wrong envelope (not an object, or no own "version"
 *     / "topology"), an unsupported version (anything but 1), a topology
 *     that is not a plain object, or missing/non-array
 *     units/streams/feeds/tears. Missing arrays are an ERROR, never
 *     filled with [] — nothing is defaulted on load.
 *   saveTopology(storage, topo) -> the JSON string written
 *   loadTopology(storage) -> topology object, or null when NOTHING is
 *     stored under STORAGE_KEY. A stored value that is present but
 *     corrupt THROWS (via parseTopology) — it is never silently
 *     discarded, never reported as null, and never partially applied.
 *   clearTopology(storage) -> removes only STORAGE_KEY.
 *   storage must be a localStorage-shaped adapter
 *     { getItem, setItem, removeItem } (all three functions); a missing
 *     or invalid adapter throws TypeError before anything is touched.
 *
 * Structural checks only: this module does NOT run validateTopology and
 * does NOT check physics, kinds, ids, or feed values. Full validation is
 * the CALLER's job — the panel runs validateTopology before applying:
 * an imported JSON file is REFUSED when invalid, while the user's own
 * saved work-in-progress loads with its validation errors shown (Run
 * still gates solving, so no invalid topology is ever solved). A
 * structurally sound envelope can still hold a semantically invalid
 * topology; parse success is not validity.
 */
(function () {
'use strict';

const PREFIX = '[flowsheet/builder-store]';
const STORAGE_KEY = 'nira-builder-topology-v1';
const ENVELOPE_VERSION = 1;
const REQUIRED_ARRAYS = ['units', 'streams', 'feeds', 'tears'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// Structural topology check shared by serialize + parse. Throws TypeError
// naming every missing/non-array section; never defaults a section.
function checkTopologyShape(topo, what) {
  if (!isObj(topo)) {
    throw new TypeError(PREFIX + ' ' + what + ' must be a plain object.');
  }
  const bad = REQUIRED_ARRAYS.filter((key) => !Array.isArray(topo[key]));
  if (bad.length > 0) {
    throw new TypeError(PREFIX + ' ' + what + ' is missing required array(s): '
      + bad.join(', ') + ' (units, streams, feeds and tears must all be arrays; nothing is defaulted).');
  }
}

function checkAdapter(storage) {
  if (!isObj(storage)
      || typeof storage.getItem !== 'function'
      || typeof storage.setItem !== 'function'
      || typeof storage.removeItem !== 'function') {
    throw new TypeError(PREFIX + ' storage adapter must be an object with getItem, setItem and removeItem functions.');
  }
}

function serializeTopology(topo) {
  checkTopologyShape(topo, 'topology');
  return JSON.stringify({ version: ENVELOPE_VERSION, topology: topo });
}

function parseTopology(json) {
  if (typeof json !== 'string') {
    throw new TypeError(PREFIX + ' parseTopology requires a JSON string (got '
      + (json === null ? 'null' : typeof json) + ').');
  }
  let envelope;
  try {
    envelope = JSON.parse(json);
  } catch (e) {
    throw new Error(PREFIX + ' malformed JSON: ' + (e && e.message ? e.message : String(e)));
  }
  if (!isObj(envelope) || !hasOwn(envelope, 'version') || !hasOwn(envelope, 'topology')) {
    throw new Error(PREFIX + ' wrong envelope: expected an object { version: '
      + ENVELOPE_VERSION + ', topology: {...} }.');
  }
  if (envelope.version !== ENVELOPE_VERSION) {
    throw new Error(PREFIX + ' unsupported envelope version: '
      + JSON.stringify(envelope.version) + ' (this build reads version '
      + ENVELOPE_VERSION + ' only; the stored topology was NOT applied).');
  }
  checkTopologyShape(envelope.topology, 'envelope topology');
  return envelope.topology;
}

function saveTopology(storage, topo) {
  checkAdapter(storage);
  const json = serializeTopology(topo);
  storage.setItem(STORAGE_KEY, json);
  return json;
}

function loadTopology(storage) {
  checkAdapter(storage);
  const json = storage.getItem(STORAGE_KEY);
  if (json === null || json === undefined) return null;
  if (typeof json !== 'string') {
    throw new Error(PREFIX + ' stored value under "' + STORAGE_KEY
      + '" is corrupt (expected a JSON string, got ' + typeof json
      + '); it was NOT discarded or applied.');
  }
  return parseTopology(json);
}

function clearTopology(storage) {
  checkAdapter(storage);
  storage.removeItem(STORAGE_KEY);
}

module.exports = {
  STORAGE_KEY: STORAGE_KEY,
  ENVELOPE_VERSION: ENVELOPE_VERSION,
  serializeTopology: serializeTopology,
  parseTopology: parseTopology,
  saveTopology: saveTopology,
  loadTopology: loadTopology,
  clearTopology: clearTopology
};
})();
