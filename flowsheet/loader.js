/* NIRA Chemicals V10 — Phase 3, P3-3: BROWSER LOADER for flowsheet CommonJS modules.
 * flowsheet/loader.js
 *
 * What this file does:
 *   - Defines window.__niraModules (the module registry) and window.require (a
 *     shim that resolves the flowsheet tree's require() calls in the browser).
 *   - Nothing else. The per-file module capture lives in index.html: every
 *     flowsheet <script src> is wrapped by inline scripts that reset
 *     `var module` to a fresh {exports:{}} before it and save module.exports
 *     into window.__niraModules under the file's repo-relative path after it.
 *
 * Load order (enforced by the script tags in index.html, verified by
 * validation/vc-22.test.js):
 *   1. Engine tags (thermo/ideal.js, thermo/flash.js, calc-engine.js,
 *      reaction-engine.js, methanol-engine.js) — these MUST come first and
 *      MUST come before any `var module` reset, so their UMD wrappers take
 *      the global branch and set NiraCalcEngine, NiraReactionEngine,
 *      NiraMethanolEngine, NiraThermoIdeal, NiraThermoFlash.
 *   2. thermo/pr.js — same UMD reason, sets NiraThermoPR.
 *   3. This loader.
 *   4. Flowsheet triples in dependency order: stream, unitop, solver,
 *      units/native, definitions/methanol, definitions/ammonia,
 *      definitions/nitrogen, definitions/index, units/methanol,
 *      units/ammonia, units/nitrogen.
 *   5. The expose script, which copies the three wrapper exports onto
 *      window.solveMethanolFlowsheet / window.solveAmmoniaFlowsheet /
 *      window.solveNitrogenFlowsheet and window.METHANOL_CONFIG /
 *      window.AMMONIA_CONFIG / window.NITROGEN_CONFIG for the panel handler.
 *
 * Require resolution is a CLOSED table (this tree only). Anything not in the
 * table THROWS — never a silent stub, never an empty object pretending to be
 * a unit op. The table is verified against the real require() strings found
 * in every loaded flowsheet file by validation/vc-22.test.js.
 *
 * Node shims: path.join/resolve join with '/'. fs.existsSync is always false
 * (stream.js then falls back to its inline component set inside its own
 * try/catch — that fallback is by design, not a silent data substitution).
 * fs.readFileSync THROWS (it is never reached once existsSync is false).
 * Buffer is never referenced: it does not exist in browsers.
 */
(function () {
  'use strict';

  var modules = {};
  window.__niraModules = modules;

  var ENGINE_GLOBALS = {
    '../../calc-engine.js': 'NiraCalcEngine',
    '../../reaction-engine.js': 'NiraReactionEngine',
    '../../methanol-engine.js': 'NiraMethanolEngine',
    '../../thermo/pr.js': 'NiraThermoPR',
    '../thermo/ideal.js': 'NiraThermoIdeal',
    '../thermo/flash.js': 'NiraThermoFlash'
  };

  var RELATIVE_MODULES = {
    './stream.js': 'flowsheet/stream.js',
    '../stream.js': 'flowsheet/stream.js',
    '../unitop.js': 'flowsheet/unitop.js',
    '../solver.js': 'flowsheet/solver.js',
    './native.js': 'flowsheet/units/native.js',
    './builder-topology.js': 'flowsheet/builder-topology.js',
    './units/native.js': 'flowsheet/units/native.js',
    './unitop.js': 'flowsheet/unitop.js',
    './solver.js': 'flowsheet/solver.js',
    './ammonia.js': 'flowsheet/definitions/ammonia.js',
    './methanol.js': 'flowsheet/definitions/methanol.js',
    './nitrogen.js': 'flowsheet/definitions/nitrogen.js',
    '../definitions/ammonia.js': 'flowsheet/definitions/ammonia.js',
    '../definitions/methanol.js': 'flowsheet/definitions/methanol.js',
    '../definitions/nitrogen.js': 'flowsheet/definitions/nitrogen.js',
    './dynamic.js': 'flowsheet/dynamic.js',
    './pid.js': 'flowsheet/pid.js'
  };

  var nodeShims = {
    path: {
      join: function () { return Array.prototype.slice.call(arguments).join('/'); },
      resolve: function () { return Array.prototype.slice.call(arguments).join('/'); }
    },
    fs: {
      existsSync: function () { return false; },
      readFileSync: function () { throw new Error('[flowsheet/loader] fs.readFileSync is not available in the browser'); }
    }
  };

  function niraRequire(moduleName) {
    if (Object.prototype.hasOwnProperty.call(ENGINE_GLOBALS, moduleName)) {
      var globalName = ENGINE_GLOBALS[moduleName];
      var g = window[globalName];
      if (g === undefined) {
        throw new Error('[flowsheet/loader] engine global ' + globalName + ' is not loaded (required as ' + moduleName + ')');
      }
      return g;
    }
    if (Object.prototype.hasOwnProperty.call(RELATIVE_MODULES, moduleName)) {
      var key = RELATIVE_MODULES[moduleName];
      if (modules[key] === undefined) {
        throw new Error('[flowsheet/loader] module ' + key + ' is not loaded yet (required as ' + moduleName + ')');
      }
      return modules[key];
    }
    if (moduleName === 'path' || moduleName === 'fs') {
      return nodeShims[moduleName];
    }
    throw new Error('[flowsheet/loader] cannot resolve require(' + JSON.stringify(moduleName) + ') in the browser');
  }

  window.require = niraRequire;
})();
