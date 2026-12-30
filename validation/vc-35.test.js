/* NIRA Chemicals V10 — Redesign slice 3: hideable right inspector panel.
 * validation/vc-35.test.js — node:test + assert/strict.
 *
 * STATIC checks only: the inspector toggle button, the exactly-2 CSS
 * rules (no !important), the rightPanel aside + all three existing
 * inspector controls unchanged, the nav-hidden rules intact, and the
 * toggle script touching nothing but the body class.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function scriptBlock() {
  const start = html.indexOf('Redesign slice 3');
  assert.notEqual(start, -1, 'index.html must contain the slice 3 script');
  const end = html.indexOf('</script>', start);
  assert.notEqual(end, -1, 'slice 3 script must close');
  return html.slice(start, end);
}

test('VC-35: inspector toggle button present, after the compact-view button', () => {
  const compact = html.indexOf('id="ncCompactViewBtn"');
  const toggle = html.indexOf('id="ncInspToggleBtn"');
  assert.notEqual(compact, -1, 'index.html must contain ncCompactViewBtn');
  assert.notEqual(toggle, -1, 'index.html must contain ncInspToggleBtn');
  assert.ok(compact < toggle, 'toggle button must come after the compact-view button');
  assert.ok(html.includes('>Toggle inspector</button>'), 'toggle button must read "Toggle inspector"');
});

test('VC-35: exactly 2 insp-hidden CSS rules, no !important', () => {
  const hide = 'body.insp-hidden .rightpanel{display:none}';
  const grid = 'body.insp-hidden .bodylayout{grid-template-columns:198px minmax(0,1fr)}';
  assert.equal(html.split(hide).length - 1, 1, 'hide rule must appear exactly once');
  assert.equal(html.split(grid).length - 1, 1, 'grid rule must appear exactly once');
  assert.ok(!hide.includes('!important') && !grid.includes('!important'), 'insp-hidden rules must not use !important');
  assert.ok(html.indexOf(hide) < html.indexOf('body.nav-hidden .leftnav'), 'insp-hidden rules must sit adjacent to (before) the nav-hidden rules');
});

test('VC-35: rightPanel aside + all three inspector controls unchanged', () => {
  assert.equal(html.split('<aside class="rightpanel" id="rightPanel">').length - 1, 1, 'rightPanel aside must appear exactly once');
  for (const id of ['ncToggleInspectorBtn', 'closeInspector', 'expandInspector']) {
    assert.ok(html.includes('id="' + id + '"'), 'index.html must still contain inspector control ' + id);
  }
});

test('VC-35: nav-hidden rules intact', () => {
  assert.ok(html.includes('body.nav-hidden .leftnav{display:none}'), 'nav-hidden leftnav rule must be intact');
  assert.ok(html.includes('body.nav-hidden .bodylayout{grid-template-columns:minmax(0,1fr) 295px}'), 'nav-hidden bodylayout rule must be intact');
});

test('VC-35: toggle script touches only the body class', () => {
  const block = scriptBlock();
  assert.ok(block.includes("getElementById('ncInspToggleBtn')"), 'script must read the toggle button');
  assert.ok(block.includes("classList.toggle('insp-hidden')"), 'script must toggle insp-hidden');
  for (const forbidden of ['setFpFullscreen', 'ncToggleInspectorBtn', 'closeInspector', 'expandInspector', 'rightpanel', 'rightPanel', 'querySelector']) {
    assert.ok(!block.includes(forbidden), 'toggle script must not reference ' + forbidden);
  }
});

test('VC-35: both-on combined rule makes mainarea truly full-width', () => {
  const rule = 'body.nav-hidden.insp-hidden .bodylayout{grid-template-columns:minmax(0,1fr)}';
  assert.equal(html.split(rule).length - 1, 1, 'combined both-on rule must appear exactly once');
  assert.ok(!rule.includes('!important'), 'combined rule must not use !important');
});
