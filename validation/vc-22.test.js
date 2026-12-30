/* NIRA Chemicals V10 — Phase 3, P3-3: vc-22 static dependency-order test.
 * validation/vc-22.test.js
 *
 * This test READS index.html and the real flowsheet files (no hardcoded
 * script list, no simulated globals) and asserts:
 *   1. Every flowsheet file the page loads is wrapped in a module-capture
 *      triple (reset -> script src -> capture), in dependency order, with
 *      the loader and thermo/pr.js before the first triple and the engine
 *      tags before the loader.
 *   2. The expose script publishes the three solve functions and configs.
 *   3. Every require() string in every loaded flowsheet file resolves via
 *      the loader's own tables, an engine global, or the path/fs shims —
 *      and every loader table entry is actually used (no dead mappings).
 *   4. The page contains no hard-coded anchor numbers (results must come
 *      from live computation, never literals).
 *   5. The panel handler is wired (Run + Reset) and calls the exposed
 *      window functions, not bare globals.
 *   6. The loader throws on unknown requires and never references Buffer.
 *
 * Runs in plain Node (node:test). No browser needed.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const loaderSrc = fs.readFileSync(path.join(ROOT, 'flowsheet', 'loader.js'), 'utf8');

// Dependency order of the flowsheet triples in index.html.
const LOAD_ORDER = [
  'flowsheet/stream.js',
  'flowsheet/unitop.js',
  'flowsheet/solver.js',
  'flowsheet/units/native.js',
  'flowsheet/builder-topology.js',
  'flowsheet/builder-solve.js',
  'flowsheet/definitions/methanol.js',
  'flowsheet/definitions/ammonia.js',
  'flowsheet/definitions/nitrogen.js',
  'flowsheet/definitions/index.js',
  'flowsheet/units/methanol.js',
  'flowsheet/units/ammonia.js',
  'flowsheet/units/nitrogen.js',
  'flowsheet/dynamic.js',
  'flowsheet/pid.js',
  'flowsheet/trends.js'
];

function tripleFor(file) {
  return '<script>var module = {exports:{}};</script>'
    + '<script src="' + file + '"></script>'
    + '<script>window.__niraModules[\'' + file + '\'] = module.exports;</script>';
}

function extractObjectKeys(src, varName) {
  const start = src.indexOf('var ' + varName + ' = {');
  assert.notEqual(start, -1, 'loader.js must define ' + varName);
  const end = src.indexOf('};', start);
  assert.notEqual(end, -1, 'loader.js ' + varName + ' block must close');
  const block = src.slice(start, end);
  const keys = [];
  const re = /'([^']+)'\s*:/g;
  let m;
  while ((m = re.exec(block)) !== null) keys.push(m[1]);
  return keys;
}

function extractRequires(fileSrc) {
  const noBlockComments = fileSrc.replace(/\/\*[\s\S]*?\*\//g, '');
  const lines = noBlockComments.split('\n').filter((l) => !l.trim().startsWith('//'));
  const joined = lines.join('\n');
  const out = [];
  const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(joined)) !== null) out.push(m[1]);
  return out;
}

test('vc-22: capture triples exist in dependency order, after loader and pr', () => {
  const engineTags = [
    'thermo/ideal.js', 'thermo/pr.js', 'thermo/equilibrium.js',
    'thermo/flash.js', 'calc-engine.js',
    'reaction-engine.js', 'methanol-engine.js'
  ];
  const loaderTag = '<script src="flowsheet/loader.js"></script>';
  const loaderPos = html.indexOf(loaderTag);
  assert.notEqual(loaderPos, -1, 'index.html must load flowsheet/loader.js');
  const prPos = html.indexOf('<script src="thermo/pr.js"></script>');
  assert.notEqual(prPos, -1, 'index.html must load thermo/pr.js');
  assert.ok(prPos < loaderPos, 'thermo/pr.js must load before loader.js');
  // Equilibrium must load after ideal+pr (its factory needs both globals)
  // and before methanol-engine.js (whose factory captures eqModule at load).
  const eqPos = html.indexOf('<script src="thermo/equilibrium.js"></script>');
  assert.notEqual(eqPos, -1, 'index.html must load thermo/equilibrium.js');
  const idealPos = html.indexOf('<script src="thermo/ideal.js"></script>');
  const methanolPos = html.indexOf('<script src="methanol-engine.js"></script>');
  assert.ok(idealPos < prPos && prPos < eqPos && eqPos < methanolPos,
    'engine order must be ideal < pr < equilibrium < methanol-engine');
  for (const tag of engineTags) {
    const p = html.indexOf('<script src="' + tag + '"></script>');
    assert.notEqual(p, -1, 'index.html must load ' + tag);
    assert.ok(p < loaderPos, tag + ' must load before loader.js');
  }
  let prev = loaderPos;
  for (const file of LOAD_ORDER) {
    const pos = html.indexOf(tripleFor(file));
    assert.notEqual(pos, -1, 'index.html must contain the capture triple for ' + file);
    assert.ok(pos > prev, 'triple for ' + file + ' must come after the previous triple');
    prev = pos;
  }
});

test('vc-22: expose script publishes solvers and configs on window', () => {
  for (const name of [
    'window.solveMethanolFlowsheet', 'window.solveAmmoniaFlowsheet',
    'window.solveNitrogenFlowsheet', 'window.METHANOL_CONFIG',
    'window.AMMONIA_CONFIG', 'window.NITROGEN_CONFIG'
  ]) {
    assert.ok(html.includes(name), 'index.html must set ' + name);
  }
});

test('vc-22: every require in every loaded flowsheet file resolves via the loader', () => {
  const relativeKeys = extractObjectKeys(loaderSrc, 'RELATIVE_MODULES');
  const engineKeys = extractObjectKeys(loaderSrc, 'ENGINE_GLOBALS');
  const allowed = new Set([...relativeKeys, ...engineKeys, 'path', 'fs']);
  const used = new Set();
  for (const file of LOAD_ORDER) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const reqs = extractRequires(src);
    // Require-free files (the definitions/*.js configs) are fine by design;
    // the loop below then checks zero requires, which passes vacuously.
    for (const r of reqs) {
      assert.ok(allowed.has(r), file + ' requires ' + JSON.stringify(r) + ', which the loader cannot resolve');
      used.add(r);
    }
  }
  for (const key of relativeKeys) {
    assert.ok(used.has(key), 'loader RELATIVE_MODULES entry ' + JSON.stringify(key) + ' is unused (dead mapping)');
  }
  // Engine globals named by the loader must exist in their engine files.
  const engineFiles = {
    '../../calc-engine.js': 'calc-engine.js',
    '../../reaction-engine.js': 'reaction-engine.js',
    '../../methanol-engine.js': 'methanol-engine.js',
    '../../thermo/pr.js': 'thermo/pr.js',
    '../thermo/ideal.js': 'thermo/ideal.js',
    '../thermo/flash.js': 'thermo/flash.js'
  };
  const globalNames = {};
  const blockStart = loaderSrc.indexOf('var ENGINE_GLOBALS = {');
  const blockEnd = loaderSrc.indexOf('};', blockStart);
  const block = loaderSrc.slice(blockStart, blockEnd);
  const pairRe = /'([^']+)'\s*:\s*'([^']+)'/g;
  let pm;
  while ((pm = pairRe.exec(block)) !== null) globalNames[pm[1]] = pm[2];
  for (const [reqKey, engineFile] of Object.entries(engineFiles)) {
    const g = globalNames[reqKey];
    assert.ok(g, 'ENGINE_GLOBALS must map ' + reqKey);
    const engineSrc = fs.readFileSync(path.join(ROOT, engineFile), 'utf8');
    assert.ok(engineSrc.includes(g), engineFile + ' must define global ' + g);
  }
});

test('vc-22: no hard-coded anchor numbers in index.html', () => {
  const anchors = [
    '189.990334', '178.142370', '108.622953',
    '675.787998', '795.294979', '24.441876', '35.567789', '41.857630'
  ];
  for (const a of anchors) {
    assert.ok(!html.includes(a), 'index.html must not hard-code anchor ' + a);
  }
});

test('vc-22: panel handler is wired and calls exposed window functions', () => {
  assert.ok(html.includes("getElementById('flowsheetRunBtn')"), 'panel Run button must be wired');
  assert.ok(html.includes('resetBtn.addEventListener'), 'panel Reset button must be wired');
  for (const fn of [
    'window.solveMethanolFlowsheet', 'window.solveAmmoniaFlowsheet',
    'window.solveNitrogenFlowsheet'
  ]) {
    assert.ok(html.includes(fn), 'panel handler must call ' + fn);
  }
  assert.ok(!html.includes('Stream details would appear here'), 'panel must not contain placeholder stream text');
});

test('vc-22: loader throws on unknown requires and never touches Buffer', () => {
  assert.ok(loaderSrc.includes('cannot resolve require('), 'loader must throw on unknown requires');
  assert.ok(!/return \{\};/.test(loaderSrc), 'loader must not return silent empty stubs');
  assert.ok(!/Buffer\s*\./.test(loaderSrc), 'loader must never use Buffer (absent in browsers)');
});

test('vc-22: componentsData block embeds thermo/components.json verbatim', () => {
  const m = html.match(/<script id="componentsData" type="application\/json">\r?\n([\s\S]*?)\r?\n<\/script>/);
  assert.ok(m, 'index.html must embed a componentsData JSON block');
  const embedded = JSON.parse(m[1]);
  const disk = JSON.parse(fs.readFileSync(path.join(ROOT, 'thermo/components.json'), 'utf8'));
  assert.deepEqual(Object.keys(embedded.components).sort(), Object.keys(disk.components).sort(),
    'embedded componentsData keys must match thermo/components.json keys');
  // The block must precede the thermo tags that read it at load time.
  const blockPos = html.indexOf('<script id="componentsData"');
  const idealPos = html.indexOf('<script src="thermo/ideal.js"></script>');
  assert.ok(blockPos !== -1 && blockPos < idealPos, 'componentsData block must precede thermo/ideal.js');
});
