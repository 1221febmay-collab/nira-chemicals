/* NIRA Chemicals V10 — Redesign slice 1: collapsible left nav.
 * validation/vc-33.test.js — node:test + assert/strict, STATIC checks only.
 *
 * Verifies: the toggle button sits in .headbuttons right after exportTop;
 * exactly the two prescribed nav-hidden CSS rules exist (no !important);
 * the 6 navbtn buttons and the aside are intact; the nc-focus rules are
 * untouched. Runtime toggle behavior is covered by the vm harness.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

const RULE_LEFTNAV = 'body.nav-hidden .leftnav{display:none}';
const RULE_LAYOUT = 'body.nav-hidden .bodylayout{grid-template-columns:minmax(0,1fr) 295px}';

function countOf(needle) {
  return html.split(needle).length - 1;
}

test('VC-33: toggle button present in .headbuttons right after exportTop', () => {
  const headPos = html.indexOf('<div class="headbuttons">');
  const exportPos = html.indexOf('<button id="exportTop" title="Export project JSON">Export</button>');
  const togglePos = html.indexOf('<button id="ncNavToggleBtn"');
  assert.notEqual(headPos, -1, 'index.html must contain the .headbuttons div');
  assert.notEqual(exportPos, -1, 'index.html must contain the exportTop button');
  assert.notEqual(togglePos, -1, 'index.html must contain the ncNavToggleBtn button');
  assert.ok(headPos < exportPos, 'exportTop must sit inside .headbuttons');
  assert.ok(exportPos < togglePos, 'toggle button must come right after exportTop');
  assert.equal(countOf('<button id="ncNavToggleBtn"'), 1, 'exactly one toggle button');
});

test('VC-33: exactly the two prescribed nav-hidden CSS rules, no !important', () => {
  assert.equal(countOf(RULE_LEFTNAV), 1, 'leftnav nav-hidden rule must appear exactly once');
  assert.equal(countOf(RULE_LAYOUT), 1, 'bodylayout nav-hidden rule must appear exactly once');
  for (const line of html.split('\n')) {
    if (line.includes('nav-hidden')) {
      assert.ok(!line.includes('!important'), 'nav-hidden rules must not use !important: ' + line.trim());
    }
  }
});

test('VC-33: leftnav aside and 6 navbtn buttons intact', () => {
  assert.equal(countOf('<aside class="leftnav">'), 1, 'exactly one leftnav aside');
  assert.equal(countOf('<button class="navbtn'), 6, 'all 6 navbtn buttons must survive');
  for (const page of ['home', 'library', 'materials', 'plant', 'engineering', 'records']) {
    assert.ok(html.includes('data-page="' + page + '"'), 'navbtn data-page ' + page + ' must survive');
  }
});

test('VC-33: nc-focus rules untouched', () => {
  assert.ok(html.includes('body.nc-focus .leftnav{display:none!important}'), 'nc-focus leftnav rule must survive');
  assert.ok(html.includes('body.nc-focus .bodylayout{grid-template-columns:minmax(0,1fr)!important}'), 'nc-focus bodylayout rule must survive');
});

test('VC-33: toggle script present and toggles nav-hidden on body', () => {
  assert.ok(html.includes("document.getElementById('ncNavToggleBtn')"), 'toggle script must wire the button');
  assert.ok(html.includes("document.body.classList.toggle('nav-hidden')"), 'toggle script must toggle nav-hidden on body');
});
