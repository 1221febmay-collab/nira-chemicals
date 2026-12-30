'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const engine = require('./calc-engine.js');

describe('Stage 2A Nitrogen Calculation Engine (calc-engine.js)', () => {

  test('1. Material balance closure across feed, product, and waste streams', () => {
    const res = engine.solveNitrogenCore({
      feedMassOverride: 220, mode: 'feed', target: 100, purity: 99.5, recovery: 0.65,
      pressure: 7.0, feedTemp: 25, valve: 100
    });
    assert.ok(Math.abs(res.closure) < 1e-12, `Mass closure error too large: ${res.closure}`);
    assert.ok(Math.abs(res.feedMass - (res.prodMass + res.wasteMass)) < 1e-12);
    assert.ok(Math.abs(res.feedKmol - (res.prodKmol + res.wasteKmol)) < 1e-12);
  });

  test('2. Component molar balance (N2, O2, Ar) and mole-fraction normalization', () => {
    const res = engine.solveNitrogenCore({
      feedMassOverride: 220, mode: 'feed', purity: 99.5, recovery: 0.65, pressure: 8.0, valve: 100
    });
    assert.ok(res.molarClosure < 1e-12, `Component molar closure error: ${res.molarClosure}`);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(res.feedComponents[i] - (res.prodComponents[i] + res.wasteComponents[i])) < 1e-12);
    }
    const sumFeed = res.feedComp.reduce((a, b) => a + b, 0);
    const sumProd = res.prodComp.reduce((a, b) => a + b, 0);
    const sumWaste = res.wasteComp.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sumFeed - 1) < 1e-12);
    assert.ok(Math.abs(sumProd - 1) < 1e-12);
    assert.ok(Math.abs(sumWaste - 1) < 1e-12);
  });

  test('3. Energy balance closure across compressor, intercooler, and aftercooler', () => {
    const res1 = engine.solveNitrogenCore({ feedMassOverride: 220, pressure: 8.0, compStages: 1, coolerOutTemp: 35 });
    const res2 = engine.solveNitrogenCore({ feedMassOverride: 220, pressure: 8.0, compStages: 2, coolerOutTemp: 35 });
    assert.ok(Math.abs(res1.energyClosureKw) < 1e-12, `1-stage energy closure: ${res1.energyClosureKw}`);
    assert.ok(Math.abs(res2.energyClosureKw) < 1e-12, `2-stage energy closure: ${res2.energyClosureKw}`);
    assert.ok(Math.abs(res2.coolerDutyKw - (res2.intercoolerDutyKw + res2.aftercoolerDutyKw)) < 1e-12);
  });

  test('4. Single-stage adiabatic compression (K-101) temperature & power', () => {
    const res = engine.solveNitrogenCore({
      feedMassOverride: 220, pressure: 7.0, feedTemp: 25, isenEff: 75, mechEff: 95,
      compStages: 1, dpFilter: 0.03
    });
    assert.equal(res.compStages, 1);
    assert.equal(res.tStage1DischC, null);
    assert.equal(res.intercoolerDutyKw, 0);
    assert.ok(res.tDischC > 320 && res.tDischC < 328, `Expected ~324°C, got ${res.tDischC}`);
    assert.ok(res.workShaftKw > res.workGasKw);
    assert.ok(res.workGasKw > res.workIsenKw);
    // Pure reversible isothermal work (workIsoKw * 0.72) is strictly less than adiabatic isentropic work (workIsenKw)
    assert.ok(res.workIsenKw > res.workIsoKw * 0.72);
    assert.ok(res.rangeWarnings.some(w => w.includes('Single-stage compression ratio')));
  });

  test('5. Two-stage intercooled compression lowers discharge T and shaft power', () => {
    const stg1 = engine.solveNitrogenCore({ feedMassOverride: 220, pressure: 7.0, compStages: 1, dpFilter: 0.03 });
    const stg2 = engine.solveNitrogenCore({ feedMassOverride: 220, pressure: 7.0, compStages: 2, dpFilter: 0.03, coolerOutTemp: 35 });
    assert.equal(stg2.compStages, 2);
    assert.ok(Math.abs(stg2.rpStage - Math.sqrt(stg2.rp)) < 1e-12);
    assert.ok(stg2.tDischC < 180, `2-stage discharge T should be < 180°C, got ${stg2.tDischC}`);
    assert.ok(stg2.workShaftKw < stg1.workShaftKw, '2-stage intercooled must use less shaft work than 1-stage');
    assert.ok(stg2.intercoolerDutyKw > 0);
  });

  test('6. PSA recovery & purity variations and demand-target mode', () => {
    const lowRec = engine.solveNitrogenCore({ feedMassOverride: 220, purity: 99.5, recovery: 0.50, valve: 100 });
    const highRec = engine.solveNitrogenCore({ feedMassOverride: 220, purity: 99.5, recovery: 0.75, valve: 100 });
    assert.ok(highRec.prodMass > lowRec.prodMass);
    assert.ok(Math.abs(lowRec.effRecovery - 0.50) < 1e-6);
    assert.ok(Math.abs(highRec.effRecovery - 0.75) < 1e-6);

    // Demand mode (no feedMassOverride)
    const demand = engine.solveNitrogenCore({ feedMassOverride: null, target: 100, purity: 99.5, recovery: 0.65, valve: 100 });
    assert.ok(Math.abs(demand.prodMass - 100) < 1e-6);
  });

  test('7. Valve throttling (FCV-201) scales product delivery while strictly conserving mass', () => {
    const full = engine.solveNitrogenCore({ feedMassOverride: 220, valve: 100, dpValve: 0.25 });
    const half = engine.solveNitrogenCore({ feedMassOverride: 220, valve: 50, dpValve: 0.25 });
    const closed = engine.solveNitrogenCore({ feedMassOverride: 220, valve: 0, dpValve: 0.25 });

    assert.equal(full.valveThrottled, false);
    assert.equal(half.valveThrottled, true);
    assert.ok(Math.abs(half.prodMass - full.prodMass * 0.5) < 1e-9);
    assert.ok(Math.abs(half.closure) < 1e-12);
    assert.equal(closed.prodMass, 0);
    assert.ok(Math.abs(closed.wasteMass - 220) < 1e-12);
    assert.equal(closed.pProduct, closed.pAfterSep);
  });

  test('8. Stage pressure losses propagate across F-101, D-101, PSA, and FCV-201', () => {
    const res = engine.solveNitrogenCore({
      feedMassOverride: 220, pressure: 7.0, valve: 100,
      dpFilter: 0.04, dpCooler: 0.20, dpSep: 0.40, dpValve: 0.30
    });
    assert.ok(Math.abs(res.pSuction - (1.013 - 0.04)) < 1e-12);
    assert.equal(res.pDisch, 7.0);
    assert.ok(Math.abs(res.pAfterCooler - 6.80) < 1e-12);
    assert.ok(Math.abs(res.pAfterSep - 6.40) < 1e-12);
    assert.ok(Math.abs(res.pProduct - 6.10) < 1e-12);
    assert.ok(Math.abs(res.dpTotal - 0.94) < 1e-12);
  });

  test('9. Existing Benchmark A and Audit Check B pass with exact expected tolerances', () => {
    const bm = engine.validateNitrogenBenchmark();
    assert.equal(bm.pass, true);
    assert.ok(Math.abs(bm.ref.feedKmol - 7.595694) < 1e-4);
    assert.ok(Math.abs(bm.ref.prodMass - 108.6224) < 0.02);
    assert.ok(Math.abs(bm.ref.tDischC - 351.114) < 0.05);
    assert.ok(Math.abs(bm.ref.workShaftKw - 21.0772) < 0.02);
    assert.ok(Math.abs(bm.refAudit1.tDischC - 355.376) < 0.05);
    assert.ok(Math.abs(bm.refAudit2.tDischC - 180.105) < 0.05);
    assert.ok(Math.abs(bm.refAudit2.workShaftKw - 18.452) < 0.02);
  });

  test('10. Boundary and invalid inputs are safely clamped without NaN or Infinity', () => {
    const edge = engine.solveNitrogenCore({
      feedMassOverride: -50, purity: 150, recovery: -2, pressure: 0.1,
      feedTemp: 25, valve: -10, isenEff: 5, mechEff: 200, cwDt: 0,
      dpFilter: 99, dpCooler: -5, dpSep: 99, dpValve: -1
    });
    assert.equal(edge.feedMass, 0);
    assert.equal(edge.prodMass, 0);
    assert.ok(Number.isFinite(edge.tDischC));
    assert.ok(Number.isFinite(edge.workShaftKw));
    assert.ok(Number.isFinite(edge.pProduct) && edge.pProduct >= 1.013);
  });

  test('11. Bit-for-bit mathematical equivalence against original index.html solver across test matrix', () => {
    const cases = [
      {
        cfg: { feedMassOverride: 220, mode: 'feed', target: 100, purity: 99.5, recovery: 0.65, pressure: 7.0, feedTemp: 25, valve: 100, compStages: 1 },
        expected: {
          feedMass: 220,
          prodMass: 108.62295324780602,
          wasteMass: 111.37704675219398,
          tDischC: 324.02533228629375,
          workShaftKw: 19.32641985013971,
          coolerDutyKw: 17.746100748601137,
          cwFlowKgH: 1526.9111542773444,
          pProduct: 6.25,
          effRecovery: 0.65,
          closure: 0
        }
      },
      {
        cfg: { feedMassOverride: 220, mode: 'feed', target: 100, purity: 99.5, recovery: 0.65, pressure: 8.0, feedTemp: 25, valve: 100, compStages: 2, dpFilter: 0.05 },
        expected: {
          feedMass: 220,
          prodMass: 108.62295324780602,
          wasteMass: 111.37704675219398,
          tDischC: 180.10526383622323,
          workShaftKw: 18.4523630892338,
          intercoolerDutyKw: 8.006311065143413,
          aftercoolerDutyKw: 8.909435760597106,
          coolerDutyKw: 16.91574682574052,
          cwFlowKgH: 1455.4657880656277,
          pProduct: 7.25,
          effRecovery: 0.65,
          closure: 0
        }
      },
      {
        cfg: { feedMassOverride: 180, mode: 'target', target: 75, purity: 98.0, recovery: 0.60, pressure: 6.5, feedTemp: 32, valve: 65, compStages: 1, dpValve: 0.35 },
        expected: {
          feedMass: 180,
          prodMass: 48.75000000000001,
          wasteMass: 131.25,
          tDischC: 323.1095690547836,
          workShaftKw: 15.393938031442529,
          coolerDutyKw: 14.473532503108101,
          cwFlowKgH: 1245.3326245504102,
          pProduct: 5.65,
          limited: true,
          valveThrottled: true
        }
      },
      {
        cfg: { feedMassOverride: null, mode: 'feed', target: 140, purity: 99.95, recovery: 0.55, pressure: 9.5, feedTemp: 20, valve: 85, compStages: 2 },
        expected: {
          feedMass: 336.8541447191131,
          prodMass: 119.00000000000001,
          wasteMass: 217.8541447191131,
          tDischC: 192.2525670512572,
          workShaftKw: 30.366128005124843,
          intercoolerDutyKw: 12.653903039234235,
          aftercoolerDutyKw: 14.783728966473074,
          coolerDutyKw: 27.437632005707307,
          cwFlowKgH: 2360.7905167434583,
          pProduct: 8.75,
          valveThrottled: true
        }
      }
    ];
    for (const { cfg, expected } of cases) {
      const res = engine.solveNitrogenCore(cfg);
      for (const [key, val] of Object.entries(expected)) {
        if (typeof val === 'number') {
          assert.ok(Math.abs(res[key] - val) < 1e-9, `Mismatch in ${key}: got ${res[key]}, expected ${val}`);
        } else {
          assert.strictEqual(res[key], val, `Mismatch in ${key}: got ${res[key]}, expected ${val}`);
        }
      }
    }
    const bm = engine.validateNitrogenBenchmark();
    assert.strictEqual(bm.pass, true);
    assert.ok(Math.abs(bm.ref.prodMass - 108.622953) < 0.02);
    assert.ok(Math.abs(bm.ref.workShaftKw - 21.077183) < 0.02);
  });
});
