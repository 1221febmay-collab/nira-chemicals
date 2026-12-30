'use strict';
/* VC-51: guided-template shape buttons in the free-builder panel.
 * builder-templates.js was backend-only since slice 4; this locks
 * the loader, expose, buttons, and the honest load note. Runtime
 * behavior is covered by the template harness. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function indexHtml() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
}

test('VC-51 (i): builder-templates loader + expose present', () => {
  const html = indexHtml();
  assert.ok(html.includes('<script src="flowsheet/builder-templates.js"></script>'),
    'index.html loads builder-templates.js');
  assert.ok(html.includes("window.__niraModules['flowsheet/builder-templates.js'] = module.exports;"),
    'registered in module table');
  assert.ok(html.includes('window.NiraBuilderTemplates = btpl;'),
    'exposed as window.NiraBuilderTemplates');
});

test('VC-51 (ii): template shape buttons wired honestly (static)', () => {
  const html = indexHtml();
  assert.ok(html.includes('id="builderTplMethanolBtn"'), 'methanol shape button');
  assert.ok(html.includes('id="builderTplAmmoniaBtn"'), 'ammonia shape button');
  assert.ok(html.includes('tpl.methanolTemplate({ withReactor: false })'),
    'loads solvable no-reactor variant');
  assert.ok(html.includes('NOT the guided route and NOT routed values'),
    'honest illustrative-values note on load');
});
