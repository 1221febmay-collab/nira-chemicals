/* NIRA Chemicals V10 — Phase 5, P5-4: PRINT / PDF PROCESS DATASHEET
 * (backend only; panel wiring is a separate parent step)
 * flowsheet/print-report.js
 *
 * buildPrintHtml(input) -> complete standalone HTML document string
 * (inline CSS, light print theme, @media print rules, tabular-nums)
 * suitable for browser Print -> PDF. IIFE-wrapped, ZERO requires:
 * Node tests require this file directly.
 *
 * Input:
 *   route       — route id string (e.g. 'methanol-m-gas',
 *                 'builder-custom'), shown verbatim.
 *   title       — display title string, shown verbatim.
 *   result      — REQUIRED run result object (guided wrapper return or
 *                 free-builder solveBuilder result, as stashed in
 *                 window.__niraLastFlowsheet { route, title, result }).
 *   streamRows  — optional rows in the flowsheet/builder-results.js
 *                 streamTableRows shape [{ id, components, molarFlows,
 *                 massFlows, massFlow, T, P, phase }], or null.
 *   closures    — optional summary in the builder-results.js
 *                 closureSummary shape { unitClosures,
 *                 overallClosureKgH, terminalStreamIds }, or null.
 *   generatedAt — optional caller-supplied timestamp string. This
 *                 module NEVER calls Date itself (deterministic
 *                 output); when absent, the line is omitted entirely.
 *
 * Honesty contracts (hard):
 *   - A prominent PRELIMINARY / NOT VALIDATED FOR PLANT OPERATION
 *     banner heads the document and repeats in the footer.
 *   - The model label (result.modelType, else result.honestyLabel)
 *     and result.disclaimer are shown verbatim when present.
 *   - Numbers come ONLY from the input: nothing is computed, and
 *     every number renders exactly via String(v) — no rounding that
 *     could hide a value. Missing fields render as 'not reported',
 *     never as invented defaults or zeros.
 *   - Non-convergence gate (mirrors builder-results.js): unless
 *     result.converged === true, the datasheet states the
 *     non-convergence (or that convergence was not reported) and
 *     shows NO stream numbers and NO closure numbers, even if
 *     streamRows/closures were passed in. When converged === false,
 *     summary numeric fields also render as 'not reported' — an
 *     unconverged product number is never printed as a result.
 *   - All interpolated text is HTML-escaped (titles and stream names
 *     are user data).
 *   - Strictness (repo house rules): non-object input/result throws;
 *     a present field with the wrong type throws — never a silent
 *     omission that hides bad input. Same input, identical output.
 *
 * Summary fields (first present alternate wins, same precedence as
 * flowsheet/report.js): prodMass, prodKmol, freshMassKgH|freshMass,
 * recycleMass, purgeMass, wastewaterMass|wasteMass, converged,
 * iterations, residual, massClosureKgH, overallMassClosureKgH,
 * modelType|honestyLabel, disclaimer.
 */
(function () {
'use strict';

const NOT_REPORTED = 'not reported';

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function numField(result, keys, label) {
  for (let i = 0; i < keys.length; i++) {
    const v = result[keys[i]];
    if (v !== undefined) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new TypeError('[flowsheet/print-report] ' + label + ' (' + keys[i]
          + ') must be a finite number (got ' + String(v) + ').');
      }
      return v;
    }
  }
  return null;
}

function strField(result, keys, label) {
  for (let i = 0; i < keys.length; i++) {
    const v = result[keys[i]];
    if (v !== undefined) {
      if (typeof v !== 'string') {
        throw new TypeError('[flowsheet/print-report] ' + label + ' (' + keys[i]
          + ') must be a string (got ' + String(v) + ').');
      }
      return v;
    }
  }
  return null;
}

function optString(input, key, label) {
  const v = input[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') {
    throw new TypeError('[flowsheet/print-report] ' + label
      + ' must be a string (got ' + String(v) + ').');
  }
  return v;
}

// Cell rendering: absent/null -> 'not reported'; numbers verbatim via
// String(v); everything escaped.
function cell(v) {
  if (v === undefined || v === null) return NOT_REPORTED;
  return escapeHtml(String(v));
}

const CSS = [
  '@page{size:A4;margin:16mm 14mm}',
  '*{box-sizing:border-box}',
  'body{margin:0;font:12px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;',
  'color:#14202a;background:#ffffff;font-variant-numeric:tabular-nums}',
  '.sheet{max-width:820px;margin:0 auto;padding:24px 28px}',
  '.banner{border:2px solid #b45309;background:#fff7e6;color:#7c3a06;',
  'padding:10px 14px;font-weight:800;letter-spacing:.4px;text-align:center;',
  'font-size:13px;margin-bottom:18px}',
  'h1{font-size:20px;margin:0 0 2px}',
  'h2{font-size:14px;margin:20px 0 8px;border-bottom:1px solid #c8d3da;padding-bottom:4px}',
  '.meta{color:#3d4f5c;font-size:11.5px;margin:0 0 4px}',
  '.model-label{display:inline-block;border:1px solid #8a6d1f;background:#fdf6dd;',
  'color:#5f4a08;padding:2px 8px;font-weight:700;font-size:11px;letter-spacing:.3px}',
  'table{border-collapse:collapse;width:100%;margin:6px 0 10px}',
  'th,td{border:1px solid #c8d3da;padding:5px 8px;text-align:left;font-size:11.5px}',
  'th{background:#eef3f6;font-weight:700}',
  'td.num,th.num{text-align:right}',
  '.notice{border:1px solid #b91c1c;background:#fdf0f0;color:#7f1d1d;',
  'padding:10px 14px;font-weight:700;margin:12px 0}',
  '.note{color:#3d4f5c;font-size:11.5px}',
  '.footer{margin-top:26px;border-top:1px solid #c8d3da;padding-top:8px;',
  'color:#7c3a06;font-weight:700;font-size:11px;text-align:center}',
  '@media print{',
  'body{background:#ffffff}',
  '.sheet{max-width:none;padding:0}',
  'tr{page-break-inside:avoid}',
  'h2{page-break-after:avoid}',
  '.banner,.notice,.model-label{-webkit-print-color-adjust:exact;print-color-adjust:exact}',
  '}'
].join('\n');

function summaryRows(result) {
  const prodMass = numField(result, ['prodMass'], 'Product mass');
  const prodKmol = numField(result, ['prodKmol'], 'Product molar flow');
  const freshMass = numField(result, ['freshMassKgH', 'freshMass'], 'Fresh feed mass');
  const recycleMass = numField(result, ['recycleMass'], 'Recycle mass');
  const purgeMass = numField(result, ['purgeMass'], 'Purge mass');
  const wasteMass = numField(result, ['wastewaterMass', 'wasteMass'], 'Wastewater/waste mass');
  let converged = null;
  if (result.converged !== undefined) {
    if (typeof result.converged !== 'boolean') {
      throw new TypeError('[flowsheet/print-report] Converged must be a boolean (got '
        + String(result.converged) + ').');
    }
    converged = result.converged;
  }
  const iterations = numField(result, ['iterations'], 'Iterations');
  const residual = numField(result, ['residual'], 'Residual');
  const massClosure = numField(result, ['massClosureKgH'], 'Unit mass closure');
  const overallClosure = numField(result, ['overallMassClosureKgH'], 'Overall mass closure');

  // Unconverged run: no summary numbers are printed as results.
  const gated = converged === false;
  const g = (v) => (gated ? null : v);

  function row(label, value, unit) {
    const shown = value === null ? NOT_REPORTED : String(value) + (unit ? ' ' + unit : '');
    return '<tr><td>' + escapeHtml(label) + '</td><td class="num">'
      + escapeHtml(shown) + '</td></tr>';
  }
  const rows = [
    row('Product mass', g(prodMass), 'kg/h'),
    row('Product molar flow', g(prodKmol), 'kmol/h'),
    row('Fresh feed mass', g(freshMass), 'kg/h'),
    row('Recycle mass', g(recycleMass), 'kg/h'),
    row('Purge mass', g(purgeMass), 'kg/h'),
    row('Wastewater/waste mass', g(wasteMass), 'kg/h'),
    '<tr><td>Converged</td><td class="num">'
      + (converged === null ? NOT_REPORTED : (converged ? 'yes' : 'no')) + '</td></tr>',
    row('Iterations', iterations, ''),
    row('Residual', residual, 'kmol/h'),
    row('Unit mass closure (max)', g(massClosure), 'kg/h'),
    row('Overall mass closure', g(overallClosure), 'kg/h')
  ];
  return { html: rows.join('\n'), converged: converged };
}

function streamTableHtml(streamRows) {
  const bodyRows = [];
  for (const row of streamRows) {
    const r = isObject(row) ? row : {};
    const components = Array.isArray(r.components) ? r.components : [];
    const molarFlows = Array.isArray(r.molarFlows) ? r.molarFlows : [];
    const massFlows = Array.isArray(r.massFlows) ? r.massFlows : [];
    if (components.length === 0) {
      bodyRows.push('<tr><td>' + cell(r.id) + '</td><td>' + NOT_REPORTED
        + '</td><td class="num">' + NOT_REPORTED + '</td><td class="num">'
        + cell(r.massFlow) + '</td><td class="num">' + cell(r.T)
        + '</td><td class="num">' + cell(r.P) + '</td><td>' + cell(r.phase)
        + '</td></tr>');
      continue;
    }
    for (let i = 0; i < components.length; i++) {
      bodyRows.push('<tr><td>' + cell(r.id) + '</td><td>' + cell(components[i])
        + '</td><td class="num">' + cell(molarFlows[i])
        + '</td><td class="num">' + cell(massFlows[i])
        + '</td><td class="num">' + cell(r.T)
        + '</td><td class="num">' + cell(r.P)
        + '</td><td>' + cell(r.phase) + '</td></tr>');
    }
  }
  return '<table>\n<thead><tr><th>Stream</th><th>Component</th>'
    + '<th class="num">Molar flow (kmol/h)</th>'
    + '<th class="num">Mass flow (kg/h)</th>'
    + '<th class="num">T (K)</th><th class="num">P (bar)</th><th>Phase</th>'
    + '</tr></thead>\n<tbody>\n' + bodyRows.join('\n') + '\n</tbody>\n</table>';
}

function closuresHtml(closures) {
  const parts = [];
  const unitClosures = Array.isArray(closures.unitClosures) ? closures.unitClosures : null;
  if (unitClosures === null) {
    parts.push('<p class="note">Unit closures: ' + NOT_REPORTED + '</p>');
  } else {
    const rows = unitClosures.map((c) => {
      const entry = isObject(c) ? c : {};
      return '<tr><td>' + cell(entry.unit) + '</td><td>' + cell(entry.kind)
        + '</td><td class="num">' + cell(entry.closureKgH) + '</td></tr>';
    });
    parts.push('<table>\n<thead><tr><th>Unit</th><th>Kind</th>'
      + '<th class="num">Closure (kg/h)</th></tr></thead>\n<tbody>\n'
      + rows.join('\n') + '\n</tbody>\n</table>');
  }
  parts.push('<p class="note">Overall closure: '
    + cell(closures.overallClosureKgH)
    + (typeof closures.overallClosureKgH === 'number' ? ' kg/h' : '') + '</p>');
  const terminal = Array.isArray(closures.terminalStreamIds)
    ? closures.terminalStreamIds : null;
  parts.push('<p class="note">Terminal streams: '
    + (terminal === null || terminal.length === 0
      ? NOT_REPORTED
      : terminal.map((id) => escapeHtml(String(id))).join(', '))
    + '</p>');
  return parts.join('\n');
}

function buildPrintHtml(input) {
  if (!isObject(input)) {
    throw new TypeError('[flowsheet/print-report] input object is required.');
  }
  if (!isObject(input.result)) {
    throw new TypeError('[flowsheet/print-report] result object is required.');
  }
  const result = input.result;
  const route = optString(input, 'route', 'route');
  const title = optString(input, 'title', 'title');
  const generatedAt = optString(input, 'generatedAt', 'generatedAt');
  const streamRows = (input.streamRows === undefined || input.streamRows === null)
    ? null : input.streamRows;
  if (streamRows !== null && !Array.isArray(streamRows)) {
    throw new TypeError('[flowsheet/print-report] streamRows must be an array or null.');
  }
  const closures = (input.closures === undefined || input.closures === null)
    ? null : input.closures;
  if (closures !== null && !isObject(closures)) {
    throw new TypeError('[flowsheet/print-report] closures must be an object or null.');
  }

  const model = strField(result, ['modelType', 'honestyLabel'], 'Model');
  const disclaimer = strField(result, ['disclaimer'], 'Disclaimer');
  const summary = summaryRows(result);
  const converged = summary.converged;

  const parts = [];
  parts.push('<!doctype html>');
  parts.push('<html lang="en"><head><meta charset="utf-8">');
  parts.push('<title>NIRA Chemicals - Process Datasheet</title>');
  parts.push('<style>\n' + CSS + '\n</style></head><body>');
  parts.push('<div class="sheet">');
  parts.push('<div class="banner">PRELIMINARY - NOT VALIDATED FOR PLANT OPERATION</div>');
  parts.push('<h1>NIRA Chemicals - Process Datasheet</h1>');
  parts.push('<p class="meta">Route: ' + cell(route) + '</p>');
  parts.push('<p class="meta">Title: ' + cell(title) + '</p>');
  if (generatedAt !== null) {
    parts.push('<p class="meta">Generated: ' + escapeHtml(generatedAt) + '</p>');
  }
  parts.push('<p class="meta">Model: '
    + (model === null
      ? NOT_REPORTED
      : '<span class="model-label">' + escapeHtml(model) + '</span>')
    + '</p>');
  if (disclaimer !== null) {
    parts.push('<p class="note">Note: ' + escapeHtml(disclaimer) + '</p>');
  }

  parts.push('<h2>Run summary</h2>');
  parts.push('<table>\n<tbody>\n' + summary.html + '\n</tbody>\n</table>');

  if (converged !== true) {
    parts.push('<div class="notice">'
      + (converged === false
        ? 'Solver did not converge. No stream numbers are shown for an unconverged run.'
        : 'Convergence was not reported. No stream numbers are shown.')
      + '</div>');
  } else {
    parts.push('<h2>Stream table</h2>');
    if (streamRows === null || streamRows.length === 0) {
      parts.push('<p class="note">Stream table: ' + NOT_REPORTED + '</p>');
    } else {
      parts.push(streamTableHtml(streamRows));
    }
    parts.push('<h2>Mass closures</h2>');
    if (closures === null) {
      parts.push('<p class="note">Closures: ' + NOT_REPORTED + '</p>');
    } else {
      parts.push(closuresHtml(closures));
    }
  }

  parts.push('<div class="footer">PRELIMINARY / NOT FOR PLANT OPERATION - '
    + 'NIRA Chemicals training prototype</div>');
  parts.push('</div></body></html>');
  return parts.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildPrintHtml: buildPrintHtml, escapeHtml: escapeHtml };
}
})();
