'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const rxn = require('./reaction-engine.js');

describe('Stage 2B-1 Ammonia (Haber-Bosch) Calculation Engine (reaction-engine.js)', () => {

  test('1. N2 + 3H2 -> 2NH3 stoichiometry and exact mass conservation per unit extent', () => {
    const { MW, NU } = rxn.HABER_BOSCH_CONSTANTS;
    // Stoichiometric mass balance check: -1*MW_N2 - 3*MW_H2 + 2*MW_NH3 === 0
    const stoichMassDelta = NU.N2 * MW.N2 + NU.H2 * MW.H2 + NU.NH3 * MW.NH3;
    assert.ok(Math.abs(stoichMassDelta) < 1e-12, `Stoichiometric mass delta must be 0, got ${stoichMassDelta}`);

    // Single pass with 25 kmol/h N2, 75 kmol/h H2 at 20% conversion -> xi = 5 kmol/h
    const sp = rxn.solveReactorSinglePass([25, 75, 0, 0], 0.20);
    assert.ok(Math.abs(sp.extentKmolH - 5.0) < 1e-12);
    assert.deepEqual(sp.outMoles.map(v => +v.toFixed(6)), [20, 60, 10, 0]);
    assert.ok(Math.abs(sp.inTotalKmol - 100) < 1e-12);
    assert.ok(Math.abs(sp.outTotalKmol - 90) < 1e-12); // Mole reduction: delta_n = -2 * xi = -10 kmol/h
    assert.ok(Math.abs(sp.massClosureKgH) < 1e-12);
  });

  test('2. Feed composition normalization and molar/mass flow conversions', () => {
    const norm = rxn.normalizeComposition({ N2: 25, H2: 75, NH3: 0, Ar: 0 });
    assert.deepEqual(norm.y, [0.25, 0.75, 0, 0]);
    const expectedMW = 0.25 * 28.0134 + 0.75 * 2.01588;
    assert.ok(Math.abs(norm.mixMW - expectedMW) < 1e-12);

    const res = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: expectedMW * 100,
      freshComp: { N2: 0.25, H2: 0.75, NH3: 0, Ar: 0 },
      recycleEnabled: false
    });
    assert.ok(Math.abs(res.freshKmol - 100) < 1e-9);
    assert.ok(Math.abs(res.freshMoles[0] - 25) < 1e-9);
    assert.ok(Math.abs(res.freshMoles[1] - 75) < 1e-9);
  });

  test('3. User-adjustable single-pass conversion scales NH3 formation linearly in single-pass mode', () => {
    const c15 = rxn.solveAmmoniaHaberBosch({ freshFeedMassKgH: 200, singlePassConversion: 0.15, recycleEnabled: false, sepNh3Recovery: 1.0 });
    const c30 = rxn.solveAmmoniaHaberBosch({ freshFeedMassKgH: 200, singlePassConversion: 0.30, recycleEnabled: false, sepNh3Recovery: 1.0 });
    assert.ok(Math.abs(c30.prodMass - 2 * c15.prodMass) < 1e-9);
    assert.ok(Math.abs(c30.extentKmolH - 2 * c15.extentKmolH) < 1e-9);
  });

  test('4. Limiting reactant identification (Stoichiometric 3:1, H2-lean, and N2-lean feeds)', () => {
    const stoich = rxn.identifyLimitingReactant([10, 30, 0, 1]);
    assert.equal(stoich.limitingReactant, 'STOICHIOMETRIC (H2:N2 = 3:1)');
    assert.equal(stoich.maxExtentKmolH, 10);

    const h2Lim = rxn.identifyLimitingReactant([10, 24, 0, 1]); // 24/3 = 8 < 10
    assert.equal(h2Lim.limitingReactant, 'H2');
    assert.equal(h2Lim.maxExtentKmolH, 8);

    const n2Lim = rxn.identifyLimitingReactant([7, 30, 0, 1]); // 7 < 30/3 = 10
    assert.equal(n2Lim.limitingReactant, 'N2');
    assert.equal(n2Lim.maxExtentKmolH, 7);
  });

  test('5. Overall material and atomic (N, H, Ar) balance closure in both single-pass and recycle modes', () => {
    const sp = rxn.solveAmmoniaHaberBosch({ freshFeedMassKgH: 250, recycleEnabled: false, singlePassConversion: 0.24 });
    const rec = rxn.solveAmmoniaHaberBosch({ freshFeedMassKgH: 250, recycleEnabled: true, singlePassConversion: 0.24, purgeFraction: 0.04 });

    assert.ok(Math.abs(sp.overallMassClosureKgH) < 1e-9);
    assert.ok(Math.abs(sp.reactorMassClosureKgH) < 1e-9);
    assert.ok(sp.atomicClosureKmolH < 1e-9);

    assert.equal(rec.converged, true);
    assert.ok(Math.abs(rec.overallMassClosureKgH) < 1e-8);
    assert.ok(Math.abs(rec.reactorMassClosureKgH) < 1e-8);
    assert.ok(rec.atomicClosureKmolH < 1e-8);
  });

  test('6. Recycle and purge loop behavior: recycle boosts overall conversion and Ar steady-state balances fresh Ar', () => {
    const sp = rxn.solveAmmoniaHaberBosch({ freshFeedMassKgH: 220, singlePassConversion: 0.20, recycleEnabled: false });
    const rec = rxn.solveAmmoniaHaberBosch({ freshFeedMassKgH: 220, singlePassConversion: 0.20, recycleEnabled: true, purgeFraction: 0.05 });

    assert.ok(rec.overallN2Conversion > 0.80, `Recycle overall N2 conversion should exceed 80%, got ${rec.overallN2Conversion}`);
    assert.ok(rec.prodMass > 3.5 * sp.prodMass, 'Recycle loop must significantly increase NH3 production over single-pass');
    // Inert Argon entering in fresh feed must equal Argon leaving in purge at steady state
    assert.ok(Math.abs(rec.freshMoles[3] - rec.purgeMoles[3]) < 1e-9);
  });

  test('7. Target production demand mode (feedMode = "target") and FCV-201 valve throttling conservation', () => {
    const targetRun = rxn.solveAmmoniaHaberBosch({
      feedMode: 'target', targetKgH: 150, singlePassConversion: 0.22, recycleEnabled: true, purgeFraction: 0.05, valvePct: 100
    });
    assert.ok(Math.abs(targetRun.prodMass - 150) < 1e-6);
    assert.ok(Math.abs(targetRun.overallMassClosureKgH) < 1e-8);

    // Valve throttled to 50% in feed mode
    const fullV = rxn.solveAmmoniaHaberBosch({ freshFeedMassKgH: 220, valvePct: 100 });
    const halfV = rxn.solveAmmoniaHaberBosch({ freshFeedMassKgH: 220, valvePct: 50 });
    assert.equal(halfV.valveThrottled, true);
    assert.ok(Math.abs(halfV.prodMass - 0.5 * fullV.prodMass) < 1e-8);
    assert.ok(Math.abs(halfV.overallMassClosureKgH) < 1e-8);

    // BUG-07 Fix: In target mode, throttling valvePct (50% vs 100%) produces the exact same fresh feed flow rate (freshFeedMassKgH) without multiplying/inflating feed
    const targetHalfV = rxn.solveAmmoniaHaberBosch({
      feedMode: 'target', targetKgH: 150, singlePassConversion: 0.22, recycleEnabled: true, purgeFraction: 0.05, valvePct: 50
    });
    assert.equal(targetHalfV.valveThrottled, true);
    assert.ok(Math.abs(targetHalfV.freshMass - targetRun.freshMass) < 1e-8,
      `Target fresh feed mass must not inflate when valve is throttled: ${targetHalfV.freshMass} vs ${targetRun.freshMass}`);
    assert.ok(Math.abs(targetHalfV.prodMass - 0.5 * targetRun.prodMass) < 1e-8,
      'Product mass delivered scales with valve opening without inflating loop feed');
    assert.ok(Math.abs(targetHalfV.overallMassClosureKgH) < 1e-8);
  });

  test('8. Reaction enthalpy (NIST dHf_298 = -45.94 kJ/mol NH3) and converter energy balance closure', () => {
    // Isothermal 25°C single-pass with xi = 5 kmol/h -> Q_rxn = 5 * 91,880 / 3600 = 127.611111 kW
    const freshMW = 0.25 * 28.0134 + 0.75 * 2.01588;
    const iso = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: 100 * freshMW,
      freshComp: { N2: 0.25, H2: 0.75, NH3: 0, Ar: 0 },
      singlePassConversion: 0.20,
      recycleEnabled: false,
      reactorInletTempC: 25,
      reactorOutletTempC: 25
    });
    assert.ok(Math.abs(iso.reactionHeatReleaseStdKw - 127.611111) < 1e-4);
    assert.ok(Math.abs(iso.reactorCoolingDutyKw - 127.611111) < 1e-4);
    assert.ok(Math.abs(iso.reactorEnergyClosureKw) < 1e-12);

    // Non-isothermal recycle converter (400°C in -> 450°C out)
    const nonIso = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: 220, reactorInletTempC: 400, reactorOutletTempC: 450, separatorTempC: -10
    });
    assert.ok(Math.abs(nonIso.reactorEnergyClosureKw) < 1e-11);
    assert.ok(nonIso.whbCondenserDutyKw > 0);
  });

  test('9. Benchmark validation helper (validateHaberBoschBenchmark) passes', () => {
    const bm = rxn.validateHaberBoschBenchmark();
    assert.equal(bm.pass, true);
  });

  test('10. Boundary and invalid inputs are safely clamped and honest model classification is present', () => {
    const edge = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: -100,
      freshComp: { N2: -1, H2: 0, NH3: 0, Ar: 0 },
      singlePassConversion: 5.0,
      sepNh3Recovery: -2.0,
      purgeFraction: 0.0,
      loopPressureBar: -50,
      reactorOutletTempC: 900,
      valvePct: -20
    });
    assert.equal(edge.freshMass, 0);
    assert.equal(edge.prodMass, 0);
    assert.ok(Number.isFinite(edge.reactorCoolingDutyKw));
    assert.ok(edge.modelType.includes('SIMPLIFIED STEADY-STATE ENGINEERING MODEL'));
    assert.ok(edge.disclaimer.includes('Prescribed single-pass conversion'));
  });

  test('11. S2B1-FIX 1: Zero purge with inerts (Recycle=ON, Ar>0, Purge=0%) is rejected without 0.2% clamping and recovers cleanly', () => {
    // 1. Valid baseline state (5% purge)
    const validBefore = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: 220,
      freshComp: { N2: 0.2475, H2: 0.7425, NH3: 0, Ar: 0.01 },
      singlePassConversion: 0.22,
      sepNh3Recovery: 0.97,
      recycleEnabled: true,
      purgeFraction: 0.05
    });
    assert.equal(validBefore.converged, true);
    assert.equal(validBefore.invalidOperatingCondition, false);
    assert.ok(Math.abs(validBefore.prodMass - 178.14) < 0.01);

    // 2. Invalid 0% purge with Ar > 0 and Recycle = ON: must NOT clamp to 0.002 or return steady-state numbers
    const zeroPurge = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: 220,
      freshComp: { N2: 0.2475, H2: 0.7425, NH3: 0, Ar: 0.01 },
      singlePassConversion: 0.22,
      sepNh3Recovery: 0.97,
      recycleEnabled: true,
      purgeFraction: 0
    });
    assert.equal(zeroPurge.converged, false);
    assert.equal(zeroPurge.invalidOperatingCondition, true);
    assert.equal(zeroPurge.purgeFraction, 0); // Never clamped to 0.002
    assert.equal(zeroPurge.prodMass, null);
    assert.equal(zeroPurge.purgeMass, null);
    assert.equal(zeroPurge.recycleMass, null);
    assert.equal(zeroPurge.reactorInMass, null);
    assert.equal(zeroPurge.reactorOutMass, null);
    assert.equal(zeroPurge.reactionHeatReleaseStdKw, null);
    assert.equal(zeroPurge.reactorCoolingDutyKw, null);
    assert.ok(zeroPurge.rejectionReason.includes('unbounded inert accumulation'));
    assert.ok(!zeroPurge.rejectionReason.includes('0.2%'));

    // Stream resolver must withhold numerical values when non-convergent
    const resolvedInvalid = rxn.resolveAmmoniaStreamValues(
      { id: 'S-006', from: 'N4', to: 'N5', kind: 'process' },
      { nodes: [{ id: 'N4', tag: 'K-101' }, { id: 'N5', tag: 'R-201' }], hbResult: zeroPurge }
    );
    assert.equal(resolvedInvalid.flow, null);
    assert.equal(resolvedInvalid.temperature, null);
    assert.equal(resolvedInvalid.pressure, null);
    assert.ok(resolvedInvalid.quality.includes('INVALID / NON-CONVERGENT'));

    // 3. Non-convergent ultra-low purge (e.g. 0.00001) also withholds steady-state numbers
    const nonConv = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: 220,
      freshComp: { N2: 0.2475, H2: 0.7425, NH3: 0, Ar: 0.01 },
      singlePassConversion: 0.05,
      sepNh3Recovery: 0.97,
      recycleEnabled: true,
      purgeFraction: 0.00001
    });
    assert.equal(nonConv.converged, false);
    assert.equal(nonConv.invalidOperatingCondition, true);
    assert.equal(nonConv.prodMass, null);

    // 4. Recovery to valid operating state (5% purge)
    const validAfter = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: 220,
      freshComp: { N2: 0.2475, H2: 0.7425, NH3: 0, Ar: 0.01 },
      singlePassConversion: 0.22,
      sepNh3Recovery: 0.97,
      recycleEnabled: true,
      purgeFraction: 0.05
    });
    assert.equal(validAfter.converged, true);
    assert.equal(validAfter.invalidOperatingCondition, false);
    assert.ok(Math.abs(validAfter.prodMass - validBefore.prodMass) < 1e-12);
  });

  test('12. S2B1-FIX 2: R-102 and a-gas stream topology satisfy exact total and component mass balance', () => {
    const hb = rxn.solveAmmoniaHaberBosch({
      freshFeedMassKgH: 220,
      freshComp: { N2: 0.2475, H2: 0.7425, NH3: 0, Ar: 0.01 },
      singlePassConversion: 0.22,
      sepNh3Recovery: 0.97,
      recycleEnabled: true,
      purgeFraction: 0.05
    });
    const nodes = [
      { id: 'SRC', tag: 'RAW FEED', type: 'feed' },
      { id: 'FEED2', tag: 'FEED-2', type: 'feed' },
      { id: 'N0', tag: 'F-101', type: 'vessel' },
      { id: 'N1', tag: 'R-101', type: 'reactor' },
      { id: 'N2', tag: 'R-102', type: 'reactor' },
      { id: 'N3', tag: 'A-101', type: 'column' },
      { id: 'N4', tag: 'K-101', type: 'compressor' },
      { id: 'N5', tag: 'R-201', type: 'reactor' },
      { id: 'N6', tag: 'E-201', type: 'cooler' },
      { id: 'N7', tag: 'V-201', type: 'separator' },
      { id: 'N8', tag: 'TK-201', type: 'tank' },
      { id: 'N9', tag: 'XV-201', type: 'valve' },
      { id: 'OUT', tag: 'PRODUCT', type: 'product' },
      { id: 'WASTE', tag: 'PURGE', type: 'waste' }
    ];
    const s003 = rxn.resolveAmmoniaStreamValues({ id: 'S-003', from: 'N1', to: 'N2', kind: 'process' }, { nodes, hbResult: hb });
    const s015 = rxn.resolveAmmoniaStreamValues({ id: 'S-015', from: 'FEED2', to: 'N2', kind: 'utility' }, { nodes, hbResult: hb });
    const s004 = rxn.resolveAmmoniaStreamValues({ id: 'S-004', from: 'N2', to: 'N3', kind: 'process' }, { nodes, hbResult: hb });

    // S-003 (H2 makeup = 37.29438 kg/h) + S-015 (N2+Ar makeup = 182.70562 kg/h) === S-004 (220.00000 kg/h) at R-102
    assert.ok(Math.abs(s003.flow - 37.294380) < 1e-4);
    assert.ok(Math.abs(s015.flow - 182.705620) < 1e-4);
    assert.ok(Math.abs(s004.flow - 220.0) < 1e-9);
    assert.ok(Math.abs((s003.flow + s015.flow) - s004.flow) < 1e-9);
  });
});
