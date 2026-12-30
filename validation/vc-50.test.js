'use strict';
/* VC-50: recycle tear input UI in the free-builder panel.
 * Tears previously round-tripped through save/load/import but
 * could not be typed in-panel; this locks the input card, the
 * add/clear wiring, and the tears list rendering. Runtime
 * behavior is covered by the tear harness. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function indexHtml() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
}

test('VC-50 (i): tear input card present in builder panel', () => {
  const html = indexHtml();
  assert.ok(html.includes('id="builderTearStream"'), 'tear stream input');
  assert.ok(html.includes('id="builderTearComponent"'), 'tear component input');
  assert.ok(html.includes('id="builderTearDriver"'), 'tear driver input');
  assert.ok(html.includes('id="builderAddTearBtn"'), 'add tear button');
  assert.ok(html.includes('id="builderClearTearsBtn"'), 'clear tears button');
  assert.ok(html.includes('id="builderTearsList"'), 'tears list');
});

test('VC-50 (ii): tear add/clear wiring (static)', () => {
  const html = indexHtml();
  assert.ok(html.includes("on('builderAddTearBtn', addTearFromForm);"),
    'add tear bound');
  assert.ok(html.includes("on('builderClearTearsBtn', clearTears);"),
    'clear tears bound');
  assert.ok(html.includes('form.tears.push(tear);'),
    'tear pushed into form state buildTopology reads');
  assert.ok(html.includes('Tear stream and tear component are both required.'),
    'plain validation message');
});
