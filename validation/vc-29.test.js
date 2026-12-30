/* NIRA Chemicals V10 — dynamics-series CSV exporter tests.
 * validation/vc-29.test.js — node:test + assert/strict.
 *
 * Covers: header + rows exact match for a 3-row series (including a
 * step-0 style row with empty pidOut/outflow/inflow), empty series
 * returning just the header, non-array input throwing, and alarms
 * quoting plus non-numeric cells becoming empty strings.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const exporter = require('../flowsheet/export.js');

const HEADER = 'step,t_h,P_bar,n_kmol,pidOut,outflowKmolH,inflowKmolH,alarms,interlocked';

test('VC-29: header + rows exact match, including a step-0 style row', () => {
  const series = [
    { step: 0, t_h: 0, P_bar: 249.43, n_kmol: 20, pidOut: '', outflowKmolH: '', inflowKmolH: '', alarms: 'HIGH_HIGH', interlocked: false },
    { step: 1, t_h: 0.1, P_bar: 248.5, n_kmol: 19.92, pidOut: 0.5, outflowKmolH: 10, inflowKmolH: 5, alarms: 'HIGH', interlocked: false },
    { step: 2, t_h: 0.2, P_bar: 150.03, n_kmol: 12.03, pidOut: 0.25, outflowKmolH: 5, inflowKmolH: 5, alarms: '', interlocked: true }
  ];
  const expected = [
    HEADER,
    '0,0.00,249.43,20.0000,,,,HIGH_HIGH,false',
    '1,0.10,248.50,19.9200,0.5000,10.0000,5.0000,HIGH,false',
    '2,0.20,150.03,12.0300,0.2500,5.0000,5.0000,,true'
  ].join('\n');
  assert.equal(exporter.exportSeries(series), expected);
});

test('VC-29: empty series returns just the header line', () => {
  assert.equal(exporter.exportSeries([]), HEADER);
});

test('VC-29: non-array input throws, non-object entry throws', () => {
  for (const bad of [null, undefined, 'x', 42, {}]) {
    assert.throws(() => exporter.exportSeries(bad), /array/);
  }
  assert.throws(() => exporter.exportSeries([null]), /object/);
  assert.throws(() => exporter.exportSeries([7]), /object/);
});

test('VC-29: alarms quoting and non-numeric cells become empty strings', () => {
  const series = [
    { step: 3, t_h: 0.3, P_bar: 240, n_kmol: 19, pidOut: NaN, outflowKmolH: undefined, inflowKmolH: 5, alarms: 'HIGH,HIGH_HIGH', interlocked: 'yes' }
  ];
  const expected = HEADER + '\n3,0.30,240.00,19.0000,,,5.0000,"HIGH,HIGH_HIGH",';
  assert.equal(exporter.exportSeries(series), expected);
});
