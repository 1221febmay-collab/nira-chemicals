/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER RESULTS DISPLAY DATA
 * (slice 6, backend only)
 * flowsheet/builder-results.js
 *
 * Pure display-data shaping for a solveBuilder result
 * (flowsheet/builder-solve.js). ZERO requires: these functions read only
 * the result object they are given, so Node tests require this file
 * directly and no loader-table change is needed. Panel wiring (rendering
 * these rows in index.html) is a separate step owned by the parent.
 *
 * Exports:
 *   streamTableRows(result)
 *     -> [{ id, components, molarFlows, massFlows, massFlow, T, P,
 *           phase }] copied from result.streams (arrays are copied, not
 *           aliased — mutating a returned row never mutates the result).
 *   closureSummary(result)
 *     -> { unitClosures, overallClosureKgH, terminalStreamIds } shaped
 *        for display (unitClosures entries copied as
 *        { unit, kind, closureKgH }).
 *   streamTableCsv(result)
 *     -> CSV string, long format, header exactly
 *        stream,component,molarFlow_kmol_h,massFlow_kg_h,T_K,P_bar,phase
 *        one row per stream-component, numbers rendered exactly via
 *        String(v) (no display rounding), standard CSV quoting when a
 *        field contains a comma, quote, or newline. Lines end with \n,
 *        including a trailing newline after the last line.
 *
 * Honesty contracts (hard):
 *   - Non-convergence (result.converged !== true) or missing streams
 *     (result.streams not an array) -> ZERO stream rows and a
 *     header-only CSV. A partial table is NEVER shown for a
 *     non-converged solve, even if a streams array is present.
 *   - Absent fields are NEVER invented or zero-filled: closureSummary
 *     reports null for any absent closure/terminal field (and all null
 *     on non-convergence); a stream field absent from a row is null in
 *     streamTableRows and an empty field in the CSV.
 *   - Nothing is recomputed here: flows, masses, T, P, phase and
 *     closures are copied from the converged result exactly as solved.
 *   - flowsheet/export.js exportSeries is dynamics-shaped and is
 *     deliberately NOT reused for this stream table.
 */
(function () {
'use strict';

const CSV_HEADER = 'stream,component,molarFlow_kmol_h,massFlow_kg_h,T_K,P_bar,phase';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// A result only carries displayable stream numbers when it converged
// AND carries a streams array. Anything else is "no numbers".
const hasConvergedStreams = (result) =>
  isObj(result) && result.converged === true && Array.isArray(result.streams);

const copyArrayOrNull = (v) => (Array.isArray(v) ? v.slice() : null);
const valueOrNull = (v) => (v === undefined ? null : v);

function streamTableRows(result) {
  if (!hasConvergedStreams(result)) return [];
  return result.streams.map((row) => {
    const r = isObj(row) ? row : {};
    return {
      id: valueOrNull(r.id),
      components: copyArrayOrNull(r.components),
      molarFlows: copyArrayOrNull(r.molarFlows),
      massFlows: copyArrayOrNull(r.massFlows),
      massFlow: valueOrNull(r.massFlow),
      T: valueOrNull(r.T),
      P: valueOrNull(r.P),
      phase: valueOrNull(r.phase)
    };
  });
}

function closureSummary(result) {
  const empty = { unitClosures: null, overallClosureKgH: null, terminalStreamIds: null };
  if (!isObj(result) || result.converged !== true) return empty;
  return {
    unitClosures: Array.isArray(result.unitClosures)
      ? result.unitClosures.map((c) => {
          const entry = isObj(c) ? c : {};
          return {
            unit: valueOrNull(entry.unit),
            kind: valueOrNull(entry.kind),
            closureKgH: valueOrNull(entry.closureKgH)
          };
        })
      : null,
    overallClosureKgH: (typeof result.overallClosureKgH === 'number'
      && Number.isFinite(result.overallClosureKgH))
      ? result.overallClosureKgH
      : null,
    terminalStreamIds: copyArrayOrNull(result.terminalStreamIds)
  };
}

// Standard CSV field: quote when the rendered field contains a comma,
// a double quote, or a newline (CR or LF); embedded quotes are doubled.
// Absent values render as an empty field — never an invented zero.
function csvField(v) {
  if (v === undefined || v === null) return '';
  const s = String(v);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function streamTableCsv(result) {
  const lines = [CSV_HEADER];
  if (!hasConvergedStreams(result)) return lines.join('\n') + '\n';
  for (const row of result.streams) {
    const r = isObj(row) ? row : {};
    const components = Array.isArray(r.components) ? r.components : [];
    const molarFlows = Array.isArray(r.molarFlows) ? r.molarFlows : [];
    const massFlows = Array.isArray(r.massFlows) ? r.massFlows : [];
    for (let i = 0; i < components.length; i++) {
      lines.push([
        csvField(r.id),
        csvField(components[i]),
        csvField(molarFlows[i]),
        csvField(massFlows[i]),
        csvField(r.T),
        csvField(r.P),
        csvField(r.phase)
      ].join(','));
    }
  }
  return lines.join('\n') + '\n';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { streamTableRows, closureSummary, streamTableCsv };
}
})();
