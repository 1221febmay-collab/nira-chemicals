/* NIRA Chemicals V10 — Phase 5, P5-4: RUN REPORT BUILDER
 * flowsheet/report.js
 *
 * buildReport(lastRun) — pure, deterministic report builder. Takes the
 * last flowsheet run ({ route, title, result }) and returns
 * { text, html }: a plain-text report and an HTML fragment.
 *
 * lastRun shape:
 *   route  — required string, one of the known route ids below.
 *   title  — optional string; when absent, the route display name is
 *            used as the heading (presentation fallback only — no data
 *            is invented).
 *   result — required wrapper return object (methanol/ammonia/nitrogen
 *            wrappers, or a free-builder solveBuilder result for route
 *            'builder-custom'). Only fields actually present in result are
 *            reported; absent fields are omitted, never invented. No
 *            benchmark anchors are duplicated here.
 *
 * Reported fields (first present alternate wins, documented precedence):
 *   Product mass ......... prodMass (kg/h)
 *   Product molar flow ... prodKmol (kmol/h)
 *   Fresh feed mass ...... freshMassKgH, else freshMass (kg/h)
 *   Recycle mass ......... recycleMass (kg/h)
 *   Purge mass ........... purgeMass (kg/h)
 *   Wastewater/waste mass  wastewaterMass, else wasteMass (kg/h)
 *   Converged ............ converged (boolean)
 *   Iterations ........... iterations
 *   Residual ............. residual (kmol/h)
 *   Unit mass closure .... massClosureKgH (kg/h)
 *   Overall mass closure . overallMassClosureKgH (kg/h)
 *   Model ................ modelType, else honestyLabel
 *   Note ................. disclaimer
 *
 * Warnings section: included only when converged === false, or when any
 * present closure exceeds 0.01 kg/h (strictly greater; exactly 0.01 does
 * not warn).
 *
 * Strictness (repo house rules): unknown route throws; non-object
 * lastRun/result throws; a present field with the wrong type (non-finite
 * number, non-boolean converged, non-string label) throws — never a
 * silent omission, never a clamp that hides bad input. Same input always
 * produces identical output (no clock, no random).
 *
 * IIFE-wrapped so the file is browser-loadable later (P3-3 lesson).
 * English only on all output strings. Numbers are rendered exactly
 * (String(v)) — no display rounding that could hide a value.
 */
(function () {
'use strict';

const KNOWN_ROUTES = {
  'methanol-m-gas': 'Methanol (m-gas)',
  'm-gas': 'Methanol (m-gas)',
  'ammonia-a-gas': 'Ammonia (a-gas)',
  'a-gas': 'Ammonia (a-gas)',
  'nitrogen-n-gas': 'Nitrogen (n-gas)',
  'n-gas': 'Nitrogen (n-gas)',
  'builder-custom': 'Free builder (custom flowsheet)'
};

const CLOSURE_WARN_KGH = 0.01;

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function numField(result, keys, label) {
  for (let i = 0; i < keys.length; i++) {
    const v = result[keys[i]];
    if (v !== undefined) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new TypeError('[flowsheet/report] ' + label + ' (' + keys[i] + ') must be a finite number (got ' + String(v) + ').');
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
        throw new TypeError('[flowsheet/report] ' + label + ' (' + keys[i] + ') must be a string (got ' + String(v) + ').');
      }
      return v;
    }
  }
  return null;
}

function boolField(result, key, label) {
  const v = result[key];
  if (v === undefined) return null;
  if (typeof v !== 'boolean') {
    throw new TypeError('[flowsheet/report] ' + label + ' must be a boolean (got ' + String(v) + ').');
  }
  return v;
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildReport(lastRun) {
  if (!isObject(lastRun)) {
    throw new TypeError('[flowsheet/report] lastRun object is required.');
  }
  if (typeof lastRun.route !== 'string' || !Object.prototype.hasOwnProperty.call(KNOWN_ROUTES, lastRun.route)) {
    throw new Error('[flowsheet/report] unknown route: ' + String(lastRun.route) + '.');
  }
  if (!isObject(lastRun.result)) {
    throw new TypeError('[flowsheet/report] result object is required.');
  }
  const result = lastRun.result;
  let title = null;
  if (lastRun.title !== undefined) {
    if (typeof lastRun.title !== 'string') {
      throw new TypeError('[flowsheet/report] title must be a string (got ' + String(lastRun.title) + ').');
    }
    title = lastRun.title;
  }
  const display = KNOWN_ROUTES[lastRun.route];
  if (title === null) title = display;

  const prodMass = numField(result, ['prodMass'], 'Product mass');
  const prodKmol = numField(result, ['prodKmol'], 'Product molar flow');
  const freshMass = numField(result, ['freshMassKgH', 'freshMass'], 'Fresh feed mass');
  const recycleMass = numField(result, ['recycleMass'], 'Recycle mass');
  const purgeMass = numField(result, ['purgeMass'], 'Purge mass');
  const wasteMass = numField(result, ['wastewaterMass', 'wasteMass'], 'Wastewater/waste mass');
  const converged = boolField(result, 'converged', 'Converged');
  const iterations = numField(result, ['iterations'], 'Iterations');
  const residual = numField(result, ['residual'], 'Residual');
  // Builder runs report overallClosureKgH + unitClosures[] instead of
  // the guided field names; alias them so closure is never silently
  // dropped from a builder report (audit fix, vc-53).
  let massClosure = numField(result, ['massClosureKgH'], 'Unit mass closure');
  if (massClosure === null && Array.isArray(result.unitClosures) && result.unitClosures.length > 0) {
    massClosure = Math.max.apply(null, result.unitClosures.map(function (u) {
      if (typeof u.closureKgH !== 'number') {
        throw new TypeError('[flowsheet/report] unitClosures[].closureKgH must be a number.');
      }
      return u.closureKgH;
    }));
  }
  const overallClosure = numField(result, ['overallMassClosureKgH', 'overallClosureKgH'], 'Overall mass closure');
  const model = strField(result, ['modelType', 'honestyLabel'], 'Model');
  const disclaimer = strField(result, ['disclaimer'], 'Disclaimer');

  const lines = [];
  if (prodMass !== null) lines.push('Product mass: ' + String(prodMass) + ' kg/h');
  if (prodKmol !== null) lines.push('Product molar flow: ' + String(prodKmol) + ' kmol/h');
  if (freshMass !== null) lines.push('Fresh feed mass: ' + String(freshMass) + ' kg/h');
  if (recycleMass !== null) lines.push('Recycle mass: ' + String(recycleMass) + ' kg/h');
  if (purgeMass !== null) lines.push('Purge mass: ' + String(purgeMass) + ' kg/h');
  if (wasteMass !== null) lines.push('Wastewater/waste mass: ' + String(wasteMass) + ' kg/h');
  if (converged !== null) lines.push('Converged: ' + (converged ? 'yes' : 'no'));
  if (iterations !== null) lines.push('Iterations: ' + String(iterations));
  if (residual !== null) lines.push('Residual: ' + String(residual) + ' kmol/h');
  if (massClosure !== null) lines.push('Unit mass closure (max): ' + String(massClosure) + ' kg/h');
  if (overallClosure !== null) lines.push('Overall mass closure: ' + String(overallClosure) + ' kg/h');
  if (model !== null) lines.push('Model: ' + model);
  if (disclaimer !== null) lines.push('Note: ' + disclaimer);

  const warnings = [];
  if (converged === false) warnings.push('Solver did not converge.');
  if (massClosure !== null && massClosure > CLOSURE_WARN_KGH) {
    warnings.push('Unit mass closure (max) exceeds 0.01 kg/h: ' + String(massClosure) + ' kg/h.');
  }
  if (overallClosure !== null && overallClosure > CLOSURE_WARN_KGH) {
    warnings.push('Overall mass closure exceeds 0.01 kg/h: ' + String(overallClosure) + ' kg/h.');
  }

  const textParts = ['NIRA Chemicals - Run Report', 'Route: ' + display, 'Title: ' + title, ''];
  textParts.push.apply(textParts, lines);
  if (warnings.length > 0) {
    textParts.push('');
    textParts.push('Warnings:');
    for (let i = 0; i < warnings.length; i++) textParts.push('- ' + warnings[i]);
  }
  const text = textParts.join('\n');

  let html = '<div class="nira-run-report"><h3>NIRA Chemicals - Run Report</h3>'
    + '<p>Route: ' + esc(display) + '</p>'
    + '<p>Title: ' + esc(title) + '</p>';
  if (lines.length > 0) {
    html += '<ul>';
    for (let i = 0; i < lines.length; i++) html += '<li>' + esc(lines[i]) + '</li>';
    html += '</ul>';
  }
  if (warnings.length > 0) {
    html += '<div class="nira-run-report-warnings"><strong>Warnings:</strong><ul>';
    for (let i = 0; i < warnings.length; i++) html += '<li>' + esc(warnings[i]) + '</li>';
    html += '</ul></div>';
  }
  html += '</div>';

  return { text: text, html: html };
}

module.exports = {
  buildReport: buildReport
};
})();
