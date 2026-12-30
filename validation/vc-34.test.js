/* NIRA Chemicals V10 — Redesign slice 2: compact view.
 * validation/vc-34.test.js — node:test + assert/strict.
 *
 * STATIC checks only: the compact-view toggle button, the three CSS
 * rules scoped under body.nc-compactview (no !important), the dyn-intro
 * + dyn-note class additions, the toggle script, and the ncCompact
 * name-trap guard (pre-existing PFD Auto Arrange function untouched).
 *
 * Baselines measured on the fresh master download before cutting:
 * `function ncCompact` definition count = 1, `ncCompact(` call-site
 * count = 3. The new names (ncCompactViewBtn, nc-compactview) contain
 * the substring "ncCompact" but never "ncCompact(", so those counts
 * must be unchanged.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function count(re) {
  return (html.match(re) || []).length;
}

test('VC-34: compact view toggle button present after the nav toggle button', () => {
  const navPos = html.indexOf('id="ncNavToggleBtn"');
  const btnPos = html.indexOf('id="ncCompactViewBtn"');
  assert.notEqual(navPos, -1, 'index.html must contain ncNavToggleBtn');
  assert.notEqual(btnPos, -1, 'index.html must contain ncCompactViewBtn');
  assert.ok(btnPos > navPos, 'compact button must come after the nav toggle button');
  assert.ok(html.includes('>Compact view</button>'), 'compact button must read "Compact view"');
});

test('VC-34: all three CSS rules scoped under body.nc-compactview, no !important', () => {
  const blocks = html.match(/<style>[\s\S]*?<\/style>/g) || [];
  const block = blocks.find((b) => b.includes('nc-compactview'));
  assert.ok(block, 'index.html must contain a style block with nc-compactview rules');
  for (const rule of [
    'body.nc-compactview .dim.tiny{display:none}',
    'body.nc-compactview .dyn-intro{display:none}',
    'body.nc-compactview .dyn-note{display:none}'
  ]) {
    assert.ok(block.includes(rule), 'CSS block must contain rule: ' + rule);
  }
  assert.ok(!block.includes('!important'), 'compact view CSS must not use !important');
});

test('VC-34: dyn-intro + dyn-note class additions present', () => {
  assert.ok(html.includes('<p class="dyn-intro" style="font-size:12px">Closed-loop pressure control:'),
    'Dynamics panel intro paragraph must carry class dyn-intro');
  assert.ok(html.includes("'<p class=\"dyn-note\" style=\"font-size:11px\">Tank: nitrogen buffer"),
    'dynamics render() explanation paragraph must carry class dyn-note');
});

test('VC-34: toggle script present, silent when the button is missing', () => {
  assert.ok(html.includes("document.getElementById('ncCompactViewBtn')"),
    'toggle script must look up ncCompactViewBtn');
  assert.ok(html.includes("document.body.classList.toggle('nc-compactview')"),
    'toggle script must toggle nc-compactview on document.body');
  assert.ok(html.includes('if (!btn) return'),
    'toggle script must return silently when the button is missing');
});

test('VC-34: no collision with the pre-existing ncCompact Auto Arrange function', () => {
  assert.equal(count(/function\s+ncCompact\b/g), 1,
    'exactly one ncCompact function definition must exist (the pre-existing graph function)');
  assert.equal(count(/ncCompact\(/g), 3,
    'ncCompact( call sites must be unchanged (3, measured before cutting)');
  assert.ok(html.includes('ncCompactViewBtn'), 'new toggle button name must be present');
  assert.ok(html.includes('nc-compactview'), 'new body class name must be present');
});
