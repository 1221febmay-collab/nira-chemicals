/* NIRA Chemicals V10 — Sensitivity sweep (backend)
 * flowsheet/sensitivity.js
 *
 * One-parameter-at-a-time sweep over the existing validated guided
 * solvers (methanol / ammonia / nitrogen). ZERO new physics: each
 * point deep-clones the route's locked definition config, sets ONLY
 * the swept parameter, and runs the real solver. A point whose solver
 * run throws is recorded as { value, error } — never interpolated,
 * never hidden. If every successful point reports the identical
 * metric value while the parameter varies, the result carries an
 * honest dead-parameter warning (known case: ammonia loopPressureBar,
 * ignored by the prescribed-conversion wrapper; verified 24 Dec 2026).
 *
 * API:
 *   runSensitivity({ route, parameter, values, metric })
 *     route: 'methanol' | 'ammonia' | 'nitrogen'
 *            (scenario ids 'methanol-m-gas' etc. also accepted)
 *     parameter: numeric key of the route's locked base config
 *     values: non-empty array of finite numbers, max 25
 *     metric: numeric field of the route solver's result object
 *     -> { route, parameter, metric, baseValue, label, points,
 *          warnings }
 *        points[i] = { value, metricValue, converged, label }
 *                  | { value, error }
 *   sensitivityCatalog()
 *     -> { routes: [{ route, label, parameters: [{name, baseValue}],
 *                     metrics: [names] }] }
 *        Derived live from the locked configs + one base solver run
 *        per route, so a panel can build dropdowns without hardcoding.
 *   Unknown route/parameter/metric, empty/non-finite values, or more
 *   than 25 values THROW, listing the valid options.
 *
 * Dependencies: Node requires the definitions + unit solvers directly.
 * In the browser it uses the expose-script globals
 * (window.solve*Flowsheet / window.*_CONFIG), so flowsheet/loader.js
 * needs no new entries. IIFE-wrapped like the other flowsheet modules.
 */
(function () {
'use strict';

const PREFIX = '[flowsheet/sensitivity]';
const MAX_POINTS = 25;

function loadDeps() {
  if (typeof window !== 'undefined' && window.solveMethanolFlowsheet) {
    return {
      methanol: { solve: window.solveMethanolFlowsheet, config: window.METHANOL_CONFIG },
      ammonia: { solve: window.solveAmmoniaFlowsheet, config: window.AMMONIA_CONFIG },
      nitrogen: { solve: window.solveNitrogenFlowsheet, config: window.NITROGEN_CONFIG }
    };
  }
  return {
    methanol: {
      solve: require('./units/methanol.js').solveMethanolFlowsheet,
      config: require('./definitions/methanol.js').METHANOL_CONFIG
    },
    ammonia: {
      solve: require('./units/ammonia.js').solveAmmoniaFlowsheet,
      config: require('./definitions/ammonia.js').AMMONIA_CONFIG
    },
    nitrogen: {
      solve: require('./units/nitrogen.js').solveNitrogenFlowsheet,
      config: require('./definitions/nitrogen.js').NITROGEN_CONFIG
    }
  };
}

const ROUTE_ALIASES = {
  'methanol': 'methanol', 'methanol-m-gas': 'methanol',
  'ammonia': 'ammonia', 'ammonia-a-gas': 'ammonia',
  'nitrogen': 'nitrogen', 'nitrogen-n-gas': 'nitrogen'
};

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }

function numericKeys(obj) {
  return Object.keys(obj).filter(function (k) { return isFiniteNumber(obj[k]); });
}

function resolveRoute(route) {
  const key = ROUTE_ALIASES[route];
  if (!key) {
    throw new Error(PREFIX + ' unknown route ' + JSON.stringify(route)
      + '. Valid routes: methanol, ammonia, nitrogen.');
  }
  const dep = loadDeps()[key];
  if (!dep || typeof dep.solve !== 'function' || !dep.config) {
    throw new Error(PREFIX + ' solver/config for route "' + key + '" is not loaded.');
  }
  return { key: key, solve: dep.solve, config: dep.config };
}

function sensitivityCatalog() {
  return {
    routes: ['methanol', 'ammonia', 'nitrogen'].map(function (key) {
      const r = resolveRoute(key);
      const base = r.solve(clone(r.config));
      return {
        route: key,
        label: base.modelType,
        parameters: numericKeys(r.config).map(function (name) {
          return { name: name, baseValue: r.config[name] };
        }),
        metrics: numericKeys(base)
      };
    })
  };
}

function runSensitivity(opts) {
  if (!opts || typeof opts !== 'object') {
    throw new TypeError(PREFIX + ' options object {route, parameter, values, metric} is required.');
  }
  const r = resolveRoute(opts.route);
  const parameters = numericKeys(r.config);
  if (parameters.indexOf(opts.parameter) === -1) {
    throw new Error(PREFIX + ' unknown parameter ' + JSON.stringify(opts.parameter)
      + ' for route "' + r.key + '". Valid parameters: ' + parameters.join(', ') + '.');
  }
  const baseResult = r.solve(clone(r.config));
  const metrics = numericKeys(baseResult);
  if (metrics.indexOf(opts.metric) === -1) {
    throw new Error(PREFIX + ' unknown metric ' + JSON.stringify(opts.metric)
      + ' for route "' + r.key + '". Valid metrics: ' + metrics.join(', ') + '.');
  }
  if (!Array.isArray(opts.values) || opts.values.length === 0) {
    throw new Error(PREFIX + ' values must be a non-empty array of finite numbers.');
  }
  if (opts.values.length > MAX_POINTS) {
    throw new Error(PREFIX + ' values has ' + opts.values.length
      + ' points; the sweep cap is ' + MAX_POINTS + '. Split the sweep.');
  }
  opts.values.forEach(function (v) {
    if (!isFiniteNumber(v)) {
      throw new Error(PREFIX + ' every value must be a finite number (got '
        + JSON.stringify(v) + ').');
    }
  });

  const points = opts.values.map(function (value) {
    const cfg = clone(r.config);
    cfg[opts.parameter] = value;
    try {
      const result = r.solve(cfg);
      const metricValue = result[opts.metric];
      if (!isFiniteNumber(metricValue)) {
        return { value: value, error: PREFIX + ' solver did not report a finite "'
          + opts.metric + '" at this value.' };
      }
      return {
        value: value,
        metricValue: metricValue,
        converged: result.converged === true,
        label: result.modelType
      };
    } catch (err) {
      return { value: value, error: String(err && err.message ? err.message : err) };
    }
  });

  const warnings = [];
  const ok = points.filter(function (p) { return !p.error; });
  const distinctValues = new Set(ok.map(function (p) { return p.value; }));
  if (ok.length > 1 && distinctValues.size > 1
      && ok.every(function (p) { return p.metricValue === ok[0].metricValue; })) {
    warnings.push('parameter appears to have no effect on this metric in the current model');
  }
  if (ok.some(function (p) { return !p.converged; })) {
    warnings.push('one or more points did not converge; treat those metric values with caution');
  }

  return {
    route: r.key,
    parameter: opts.parameter,
    metric: opts.metric,
    baseValue: r.config[opts.parameter],
    label: baseResult.modelType,
    points: points,
    warnings: warnings
  };
}

module.exports = {
  runSensitivity: runSensitivity,
  sensitivityCatalog: sensitivityCatalog,
  MAX_POINTS: MAX_POINTS
};
})();
