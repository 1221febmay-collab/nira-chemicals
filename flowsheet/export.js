/* NIRA Chemicals V10 — dynamics-series CSV exporter.
 * flowsheet/export.js
 *
 * Pure, deterministic CSV export of a dynamics sim trend series (the row
 * shape produced by the flowsheet/trends.js recorder). No I/O, no state,
 * no silent defaults: a non-array input throws, a non-object series
 * entry throws, and any cell that is not a usable value for its column
 * becomes an empty string.
 *
 * Columns (fixed header):
 *   step,t_h,P_bar,n_kmol,pidOut,outflowKmolH,inflowKmolH,alarms,interlocked
 * Number formats: step as integer, t_h and P_bar to 2 decimals, n_kmol,
 * pidOut and both flows to 4 decimals. A non-finite number becomes an
 * empty cell. The alarms cell is written as-is; if it ever contains a
 * comma, quote, or newline it is wrapped in double quotes with internal
 * quotes doubled (standard CSV quoting). The interlocked cell is "true"
 * or "false" for booleans, empty otherwise. Lines are joined with "\n"
 * and there is no trailing newline, so an empty series returns exactly
 * the header line.
 * IIFE-wrapped so the file is browser-loadable later.
 */
(function () {
'use strict';

var HEADER = 'step,t_h,P_bar,n_kmol,pidOut,outflowKmolH,inflowKmolH,alarms,interlocked';

function numCell(v, digits) {
  if (typeof v !== 'number' || !isFinite(v)) return '';
  return v.toFixed(digits);
}

function stepCell(v) {
  if (typeof v !== 'number' || !isFinite(v)) return '';
  return String(Math.trunc(v));
}

function alarmsCell(v) {
  if (typeof v !== 'string' || v.length === 0) return '';
  if (v.indexOf(',') !== -1 || v.indexOf('"') !== -1 || v.indexOf('\n') !== -1 || v.indexOf('\r') !== -1) {
    return '"' + v.replace(/"/g, '""') + '"';
  }
  return v;
}

function boolCell(v) {
  if (typeof v !== 'boolean') return '';
  return v ? 'true' : 'false';
}

function exportSeries(series) {
  if (!Array.isArray(series)) {
    throw new TypeError('[flowsheet/export] exportSeries requires an array of trend rows (got ' + (series === null ? 'null' : typeof series) + ').');
  }
  var lines = [HEADER];
  for (var i = 0; i < series.length; i++) {
    var row = series[i];
    if (!row || typeof row !== 'object') {
      throw new TypeError('[flowsheet/export] series entry ' + i + ' must be a trend row object.');
    }
    lines.push([
      stepCell(row.step),
      numCell(row.t_h, 2),
      numCell(row.P_bar, 2),
      numCell(row.n_kmol, 4),
      numCell(row.pidOut, 4),
      numCell(row.outflowKmolH, 4),
      numCell(row.inflowKmolH, 4),
      alarmsCell(row.alarms),
      boolCell(row.interlocked)
    ].join(','));
  }
  return lines.join('\n');
}

module.exports = { exportSeries: exportSeries, HEADER: HEADER };
})();
