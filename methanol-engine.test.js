/**
 * NIRA Chemicals V10 — Stage 2B-2 Methanol Synthesis Calculation Engine Automated Tests
 * Uses Node.js built-in test runner (node:test) and strict assertions (node:assert/strict).
 * Zero external dependencies.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const M = require('./methanol-engine.js');

describe('Stage 2B-2 Methanol Synthesis Calculation Engine (methanol-engine.js)', () => {
  it('1. Dual reaction stoichiometries (CO + 2H2 -> CH3OH and CO2 + 3H2 -> CH3OH + H2O) and exact mass conservation per unit extent', () => {
    const { MW, MW_ARRAY, NU_RXN1_CO, NU_RXN2_CO2 } = M.METHANOL_CONSTANTS;

    // Reaction 1 stoichiometric mass conservation: -1*MW_CO - 2*MW_H2 + 1*MW_CH3OH === 0
    const massChangeRxn1 = NU_RXN1_CO.reduce((acc, nu, i) => acc + nu * MW_ARRAY[i], 0);
    assert.ok(Math.abs(massChangeRxn1) < 1e-12, `Rxn 1 mass change per extent must be 0, got ${massChangeRxn1}`);

    // Reaction 2 stoichiometric mass conservation: -1*MW_CO2 - 3*MW_H2 + 1*MW_CH3OH + 1*MW_H2O === 0
    const massChangeRxn2 = NU_RXN2_CO2.reduce((acc, nu, i) => acc + nu * MW_ARRAY[i], 0);
    assert.ok(Math.abs(massChangeRxn2) < 1e-12, `Rxn 2 mass change per extent must be 0, got ${massChangeRxn2}`);

    // Pure CO hydrogenation test: 10 kmol/h CO + 20 kmol/h H2 at X_CO = 40%
    const rxnCO = M.solveMethanolReactorSinglePass([10, 0, 20, 0, 0, 1], { singlePassConversion: 0.40 });
    assert.ok(Math.abs(rxnCO.xiCO_KmolH - 4.0) < 1e-12);
    assert.strictEqual(rxnCO.xiCO2_KmolH, 0);
    assert.ok(Math.abs(rxnCO.outletMoles[0] - 6.0) < 1e-12);  // CO: 10 - 4 = 6
    assert.ok(Math.abs(rxnCO.outletMoles[2] - 12.0) < 1e-12); // H2: 20 - 8 = 12
    assert.ok(Math.abs(rxnCO.outletMoles[3] - 4.0) < 1e-12);  // CH3OH: 0 + 4 = 4
    assert.strictEqual(rxnCO.outletMoles[4], 0);              // H2O: 0 (no CO2 reaction)
    assert.ok(rxnCO.reactorMassClosureKgH < 1e-12);

    // Pure CO2 hydrogenation test: 10 kmol/h CO2 + 30 kmol/h H2 at X_CO2 = 30%
    const rxnCO2 = M.solveMethanolReactorSinglePass([0, 10, 30, 0, 0, 1], { singlePassConversion: 0.30 });
    assert.strictEqual(rxnCO2.xiCO_KmolH, 0);
    assert.ok(Math.abs(rxnCO2.xiCO2_KmolH - 3.0) < 1e-12);
    assert.ok(Math.abs(rxnCO2.outletMoles[1] - 7.0) < 1e-12);  // CO2: 10 - 3 = 7
    assert.ok(Math.abs(rxnCO2.outletMoles[2] - 21.0) < 1e-12); // H2: 30 - 9 = 21
    assert.ok(Math.abs(rxnCO2.outletMoles[3] - 3.0) < 1e-12);  // CH3OH: 0 + 3 = 3
    assert.ok(Math.abs(rxnCO2.outletMoles[4] - 3.0) < 1e-12);  // H2O: 0 + 3 = 3
    assert.ok(rxnCO2.reactorMassClosureKgH < 1e-12);

    // Combined CO + CO2 hydrogenation with independent conversions X_CO = 35%, X_CO2 = 20%
    const rxnBoth = M.solveMethanolReactorSinglePass([20, 10, 80, 0, 0, 2], {
      coConversion: 0.35,
      co2Conversion: 0.20
    });
    assert.ok(Math.abs(rxnBoth.xiCO_KmolH - 7.0) < 1e-12);
    assert.ok(Math.abs(rxnBoth.xiCO2_KmolH - 2.0) < 1e-12);
    assert.ok(Math.abs(rxnBoth.outletMoles[2] - (80 - 14 - 6)) < 1e-12); // H2 = 60
    assert.ok(Math.abs(rxnBoth.outletMoles[3] - 9.0) < 1e-12);           // CH3OH = 7 + 2 = 9
    assert.ok(Math.abs(rxnBoth.outletMoles[4] - 2.0) < 1e-12);           // H2O = 2
    assert.ok(rxnBoth.reactorMassClosureKgH < 1e-12);
  });

  it('2. Feed composition normalization, stoichiometric module SN, and molar/mass flow conversions', () => {
    // Conventional syngas m-gas default: [0.22, 0.08, 0.68, 0, 0, 0.02]
    // SN = (0.68 - 0.08) / (0.22 + 0.08) = 0.60 / 0.30 = 2.00
    const fGas = M.normalizeMethanolFeedComposition({ routeId: 'm-gas' });
    const sumGas = fGas.moleFractions.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sumGas - 1.0) < 1e-14);
    assert.ok(Math.abs(fGas.stoichModuleSN - 2.0) < 1e-12);
    assert.ok(Math.abs(fGas.stoichRatioH2 - 1.0) < 1e-12);

    // e-Methanol m-e default: [0.0, 0.2475, 0.7425, 0, 0, 0.01]
    // SN = (0.7425 - 0.2475) / 0.2475 = 2.00; H2 / (3 * CO2) = 1.00
    const fEMeoh = M.normalizeMethanolFeedComposition({ routeId: 'm-e' });
    assert.ok(Math.abs(fEMeoh.stoichModuleSN - 2.0) < 1e-12);
    assert.ok(Math.abs(fEMeoh.stoichRatioH2 - 1.0) < 1e-12);

    // Unnormalized custom feed [20, 10, 70, 0, 0, 0] -> [0.20, 0.10, 0.70, 0, 0, 0]
    const fCustom = M.normalizeMethanolFeedComposition({ feedMoleFractions: [20, 10, 70, 0, 0, 0] });
    assert.ok(Math.abs(fCustom.moleFractions[0] - 0.20) < 1e-14);
    assert.ok(Math.abs(fCustom.moleFractions[1] - 0.10) < 1e-14);
    assert.ok(Math.abs(fCustom.moleFractions[2] - 0.70) < 1e-14);
    const sumMassFrac = fCustom.massFractions.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sumMassFrac - 1.0) < 1e-14);
  });

  it('3. Limiting reactant identification across Stoichiometric, H2-lean, CO-only, CO2-only, and H2-rich feeds', () => {
    // 1. Exact stoichiometric mixed syngas: 2*10 + 3*5 = 35 kmol/h H2
    const rStoich = M.solveMethanolReactorSinglePass([10, 5, 35, 0, 0, 1], { singlePassConversion: 0.25 });
    assert.ok(rStoich.limitingReactant.includes('STOICHIOMETRIC'));
    assert.strictEqual(rStoich.h2Limited, false);

    // 2. H2-lean feed: 10 CO, 5 CO2 (needs 35 H2), but only 20 H2 supplied
    const rH2Lim = M.solveMethanolReactorSinglePass([10, 5, 20, 0, 0, 1], { singlePassConversion: 0.25 });
    assert.strictEqual(rH2Lim.limitingReactant, 'H2');
    assert.strictEqual(rH2Lim.h2Limited, true);
    // H2 conversion must equal prescribed 25% of available H2 (5 kmol/h H2 consumed)
    assert.ok(Math.abs(rH2Lim.actualX_H2 - 0.25) < 1e-12);
    assert.ok(rH2Lim.outletMoles.every(m => m >= 0), 'No negative species moles allowed');

    // 3. H2-rich with CO only: 10 CO, 0 CO2, 30 H2 -> CO is limiting
    const rCOLim = M.solveMethanolReactorSinglePass([10, 0, 30, 0, 0, 1], { singlePassConversion: 0.25 });
    assert.strictEqual(rCOLim.limitingReactant, 'CO');
    assert.ok(Math.abs(rCOLim.actualX_CO - 0.25) < 1e-12);

    // 4. H2-rich with CO2 only: 0 CO, 10 CO2, 40 H2 -> CO2 is limiting
    const rCO2Lim = M.solveMethanolReactorSinglePass([0, 10, 40, 0, 0, 1], { singlePassConversion: 0.25 });
    assert.strictEqual(rCO2Lim.limitingReactant, 'CO2');
    assert.ok(Math.abs(rCO2Lim.actualX_CO2 - 0.25) < 1e-12);

    // 5. H2-rich with both CO and CO2: 10 CO, 5 CO2, 50 H2 -> CARBON OXIDES (CO + CO2)
    const rCarbLim = M.solveMethanolReactorSinglePass([10, 5, 50, 0, 0, 1], { singlePassConversion: 0.25 });
    assert.strictEqual(rCarbLim.limitingReactant, 'CARBON OXIDES (CO + CO2)');
  });

  it('4. Mass and elemental (C, H, O, Inert) conservation in both single-pass and recycle modes', () => {
    // Single-pass m-gas
    const sp = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      freshFeedKgH: 300.0,
      singlePassConversion: 0.28,
      recycleEnabled: false
    });
    assert.strictEqual(sp.converged, true);
    assert.ok(sp.reactorMassClosureKgH < 1e-10);
    assert.ok(sp.separatorMassClosureKgH < 1e-10);
    assert.ok(sp.distillationMassClosureKgH < 1e-10);
    assert.ok(sp.overallMassClosureKgH < 1e-10);
    assert.ok(sp.atomicClosure.C_kmolH < 1e-11);
    assert.ok(sp.atomicClosure.H_kmolH < 1e-11);
    assert.ok(sp.atomicClosure.O_kmolH < 1e-11);
    assert.ok(sp.atomicClosure.Inert_kmolH < 1e-11);

    // Recycle mode across all 3 Methanol routes (m-gas, m-e, m-bio)
    for (const routeId of ['m-gas', 'm-e', 'm-bio']) {
      const rec = M.solveMethanolSynthesis({
        routeId,
        freshFeedKgH: 250.0,
        singlePassConversion: 0.25,
        recycleEnabled: true,
        purgeFraction: 0.05
      });
      assert.strictEqual(rec.converged, true, `Route ${routeId} must converge`);
      assert.ok(rec.massClosureKgH < 1e-8, `Route ${routeId} mass closure error ${rec.massClosureKgH} >= 1e-8`);
      assert.ok(rec.atomicClosureKmolH < 1e-8, `Route ${routeId} atomic closure error ${rec.atomicClosureKmolH} >= 1e-8`);
    }
  });

  it('5. Zero (X = 0), near-complete (X = 0.999), and full boundary (X = 1.0 / 100%) single-pass conversion edge cases', () => {
    // Zero conversion in single-pass mode: zero methanol produced, all feed exits in purge/offgas
    const zeroSP = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      freshFeedKgH: 200.0,
      singlePassConversion: 0.0,
      recycleEnabled: false
    });
    assert.strictEqual(zeroSP.converged, true);
    assert.strictEqual(zeroSP.prodMass, 0);
    assert.strictEqual(zeroSP.wastewaterMass, 0);
    assert.strictEqual(zeroSP.reactionHeatReleaseStdKw, 0);
    assert.ok(Math.abs(zeroSP.purgeMass - 200.0) < 1e-10);
    assert.ok(zeroSP.massClosureKgH < 1e-10);

    // Near-complete single-pass conversion (0.999) in single-pass mode with 100% sep & dist recovery
    const maxSP = M.solveMethanolSynthesis({
      routeId: 'm-e',
      freshFeedKgH: 200.0,
      singlePassConversion: 0.999,
      sepMeohRecovery: 1.0,
      sepWaterRecovery: 1.0,
      distMeohRecovery: 1.0,
      recycleEnabled: false
    });
    assert.strictEqual(maxSP.converged, true);
    assert.ok(Math.abs(maxSP.actualX_CO2 - 0.999) < 1e-9);
    assert.ok(Math.abs(maxSP.overallCarbonConversion - 0.999) < 1e-9);
    assert.ok(maxSP.massClosureKgH < 1e-10);
    assert.ok(maxSP.atomicClosureKmolH < 1e-10);

    // Exact 100% (X = 1.0) boundary conversion in both single-pass and recycle modes (no silent 0.999 clamping)
    const full100SP = M.solveMethanolSynthesis({
      routeId: 'm-e',
      freshFeedKgH: 200.0,
      singlePassConversion: 1.0,
      sepMeohRecovery: 1.0,
      sepWaterRecovery: 1.0,
      distMeohRecovery: 1.0,
      recycleEnabled: false
    });
    assert.strictEqual(full100SP.converged, true);
    assert.strictEqual(full100SP.singlePassConversion, 1.0);
    assert.ok(Math.abs(full100SP.actualX_CO2 - 1.0) < 1e-12);
    assert.ok(Math.abs(full100SP.overallCarbonConversion - 1.0) < 1e-12);
    assert.ok(Math.abs(full100SP.refinedMeohCarbonYield - 1.0) < 1e-12);
    assert.ok(full100SP.massClosureKgH < 1e-10);
  });

  it('6. Recycle loop behavior and strict rejection of 0% purge with inerts (no 0.2% clamping)', () => {
    const sp = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      conversionMode: 'prescribed',
      freshFeedKgH: 250.0,
      singlePassConversion: 0.22,
      recycleEnabled: false
    });
    const rec = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      conversionMode: 'prescribed',
      freshFeedKgH: 250.0,
      singlePassConversion: 0.22,
      recycleEnabled: true,
      purgeFraction: 0.05
    });
    assert.ok(rec.prodMass > sp.prodMass * 2.5, 'Recycle loop must substantially increase methanol yield over single-pass');
    assert.ok(rec.overallCarbonConversion > 0.80, `Expected >80% overall carbon conversion with 5% purge, got ${rec.overallCarbonConversion}`);
    // Inert steady-state check: purge inert moles === fresh inert moles
    assert.ok(Math.abs(rec.purgeMoles[5] - rec.freshMoles[5]) < 1e-9);

    // Zero-purge + inert rejection check: must NOT clamp to 0.2% or return fake numbers
    const zeroPurge = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      freshFeedKgH: 250.0,
      singlePassConversion: 0.25,
      recycleEnabled: true,
      purgeFraction: 0.0
    });
    assert.strictEqual(zeroPurge.converged, false);
    assert.strictEqual(zeroPurge.invalidOperatingCondition, true);
    assert.strictEqual(zeroPurge.purgeFraction, 0.0);
    assert.strictEqual(zeroPurge.prodMass, null);
    assert.strictEqual(zeroPurge.recycleMass, null);
    assert.ok(zeroPurge.rejectionReason.includes('Purge = 0%'));
  });

  it('7. Invalid feeds, negative flows, negative mole fractions, and out-of-range conversions are cleanly rejected', () => {
    // Negative feed flow
    const negFlow = M.solveMethanolSynthesis({ freshFeedKgH: -50 });
    assert.strictEqual(negFlow.validInputs, false);
    assert.strictEqual(negFlow.converged, false);
    assert.strictEqual(negFlow.invalidOperatingCondition, true);
    assert.strictEqual(negFlow.prodMass, null);

    // Zero feed flow
    const zeroFlow = M.solveMethanolSynthesis({ freshFeedKgH: 0 });
    assert.strictEqual(zeroFlow.validInputs, false);
    assert.strictEqual(zeroFlow.converged, false);

    // Negative mole fraction
    const negComp = M.solveMethanolSynthesis({ freshFeedKgH: 100, feedMoleFractions: [-0.1, 0.2, 0.9, 0, 0, 0] });
    assert.strictEqual(negComp.validInputs, false);
    assert.strictEqual(negComp.converged, false);

    // Feed missing carbon oxides (CO = 0, CO2 = 0)
    const noCarbon = M.solveMethanolSynthesis({ freshFeedKgH: 100, feedMoleFractions: [0, 0, 0.95, 0, 0, 0.05] });
    assert.strictEqual(noCarbon.validInputs, false);
    assert.strictEqual(noCarbon.converged, false);

    // Feed missing hydrogen (H2 = 0)
    const noH2 = M.solveMethanolSynthesis({ freshFeedKgH: 100, feedMoleFractions: [0.7, 0.25, 0, 0, 0, 0.05] });
    assert.strictEqual(noH2.validInputs, false);
    assert.strictEqual(noH2.converged, false);

    // Out-of-bounds conversion (negative or >= 1.0)
    const badConv = M.solveMethanolSynthesis({ freshFeedKgH: 100, singlePassConversion: 1.05 });
    assert.strictEqual(badConv.validInputs, false);
    assert.strictEqual(badConv.converged, false);

    // Equilibrium mode requires explicit temperature and pressure (fallback trap fix)
    assert.throws(
      () => M.solveMethanolReactorSinglePass([10, 5, 35, 0, 0, 1], { conversionMode: 'equilibrium', pLoopBar: 50.0 }),
      /Equilibrium calculation requires explicit temperature/
    );
    assert.throws(
      () => M.solveMethanolReactorSinglePass([10, 5, 35, 0, 0, 1], { conversionMode: 'equilibrium', tReactorOutC: 226.85 }),
      /Equilibrium calculation requires explicit pressure/
    );
  });

  it('8. Reaction enthalpy (NIST SRD 69) and converter energy balance closure', () => {
    const res = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      freshFeedKgH: 250.0,
      singlePassConversion: 0.25,
      recycleEnabled: true,
      purgeFraction: 0.05,
      tReactorInC: 210.0,
      tReactorOutC: 255.0,
      tSeparatorC: 40.0
    });

    // Verify exact NIST standard reaction heat formula:
    // Q_rxn,std (kW) = (xi_CO * 90410 + xi_CO2 * 49256) / 3600
    const expectedRxn1Kw = (res.xiCO_KmolH * 90410.0) / 3600.0;
    const expectedRxn2Kw = (res.xiCO2_KmolH * 49256.0) / 3600.0;
    const expectedTotalStdKw = expectedRxn1Kw + expectedRxn2Kw;

    assert.ok(Math.abs(res.rxn1HeatStdKw - expectedRxn1Kw) < 1e-10);
    assert.ok(Math.abs(res.rxn2HeatStdKw - expectedRxn2Kw) < 1e-10);
    assert.ok(Math.abs(res.reactionHeatReleaseStdKw - expectedTotalStdKw) < 1e-10);
    assert.ok(res.reactionHeatReleaseStdKw > 0, 'Exothermic methanol synthesis must have positive heat release');
    assert.ok(Math.abs(res.reactionHeatReleaseStdKw - res.reactorCoolingDutyKw) > 1.0, 'Standard reaction heat (298 K) and prescribed-T cooling duty must be distinct');
    assert.ok(res.reactorEnergyClosureKw < 1e-12, `Converter energy balance closure error ${res.reactorEnergyClosureKw} >= 1e-12`);

    // Explicitly NOT MODELED quantities must be null; chemical equilibrium is now modeled (Phase 2b-6)
    assert.strictEqual(res.compressorWorkKw, null);
    assert.strictEqual(res.distillationReboilerDutyKw, null);
    assert.ok(typeof res.equilibriumConversionPredicted === 'number' && res.equilibriumConversionPredicted > 0);
  });

  it('9. Target demand mode (feedMode = "target"), valve throttling conservation, and benchmark helper', () => {
    const targetRes = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      feedMode: 'target',
      targetProdKgH: 150.0,
      singlePassConversion: 0.25,
      recycleEnabled: true,
      purgeFraction: 0.05,
      valvePct: 100
    });
    assert.strictEqual(targetRes.converged, true);
    assert.ok(Math.abs(targetRes.prodMass - 150.0) < 1e-8);
    assert.ok(targetRes.massClosureKgH < 1e-8);

    // Valve throttled to 60%: delivered product is 90 kg/h, throttled is 60 kg/h, overall mass closure remains < 1e-8
    const throttledRes = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      feedMode: 'target',
      targetProdKgH: 150.0,
      singlePassConversion: 0.25,
      recycleEnabled: true,
      purgeFraction: 0.05,
      valvePct: 60
    });
    assert.ok(Math.abs(throttledRes.prodMass - 90.0) < 1e-8);
    assert.ok(Math.abs(throttledRes.throttledMass - 60.0) < 1e-8);
    assert.ok(throttledRes.overallMassClosureKgH < 1e-8);
    assert.ok(throttledRes.atomicClosureKmolH < 1e-8);

    // Benchmark helper
    const bm = M.validateMethanolBenchmark();
    assert.strictEqual(bm.pass, true);
  });

  it('10. Numerical edge cases: high inert feed, extreme H2-starved feed with explicit X_CO/X_CO2, and honest model classification', () => {
    // Extreme H2-starved feed with explicit high X_CO = 0.80, X_CO2 = 0.80:
    // Engine must cap H2 consumption at 100% of available H2 so no outlet species is ever negative
    // Desired H2 = 2*(0.8*50) + 3*(0.8*20) = 80 + 48 = 128 kmol/h; available H2 = 10 kmol/h -> scale = 10/128
    const starved = M.solveMethanolReactorSinglePass([50, 20, 10, 0, 0, 5], {
      coConversion: 0.80,
      co2Conversion: 0.80
    });
    assert.strictEqual(starved.limitingReactant, 'H2');
    assert.strictEqual(starved.h2Limited, true);
    assert.ok(starved.outletMoles.every(m => m >= 0), 'All outlet species must be non-negative');
    assert.ok(Math.abs(starved.actualX_H2 - 1.0) < 1e-12);
    assert.ok(Math.abs(starved.xiCO_KmolH - 40.0 * (10.0 / 128.0)) < 1e-12);
    assert.ok(Math.abs(starved.xiCO2_KmolH - 16.0 * (10.0 / 128.0)) < 1e-12);
    assert.ok(starved.reactorMassClosureKgH < 1e-11);

    // Honest model classification
    const res = M.solveMethanolSynthesis({ routeId: 'm-e', freshFeedKgH: 100 });
    assert.strictEqual(res.modelType, 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION');
    assert.ok(res.disclaimer.includes('Does NOT predict chemical equilibrium'));
    assert.strictEqual(M.canSolveMethanolRoute('methanol', 'm-gas'), true);
    assert.strictEqual(M.canSolveMethanolRoute('methanol', 'm-e'), true);
    assert.strictEqual(M.canSolveMethanolRoute('methanol', 'm-bio'), true);
    assert.strictEqual(M.canSolveMethanolRoute('acetic', 'aa-cative'), false);
  });

  it('11. Independent closed-form analytical verification of Benchmark Case A (Recycle) and Case B (Single-Pass)', () => {
    const { MW_ARRAY, DHF_298_ARRAY, CP_ARRAY, T_REF_C } = M.METHANOL_CONSTANTS;
    const bm = M.validateMethanolBenchmark();
    assert.strictEqual(bm.pass, true);

    // --- BENCHMARK CASE A: m-gas, 250 kg/h, Chemical Equilibrium Limit (PR-76), Recycle ON, Purge = 0.05 ---
    const yA = [0.22, 0.08, 0.68, 0, 0, 0.02];
    const mwA = yA.reduce((acc, y, i) => acc + y * MW_ARRAY[i], 0); // 11.6139864 kg/kmol
    const nFreshA = 250.0 / mwA; // 21.5257699975 kmol/h

    const a = bm.caseA;
    assert.strictEqual(a.isEquilibrium, true);
    assert.strictEqual(a.modelType, 'EQUILIBRIUM LIMIT — KINETICS NOT MODELED');
    assert.ok(Math.abs(a.freshMW - mwA) < 1e-12);
    assert.ok(Math.abs(a.freshKmol - nFreshA) < 1e-12);
    assert.ok(Math.abs(a.prodMass - 189.990334) < 1e-4);
    assert.ok(Math.abs(a.wastewaterMass - 24.441876) < 1e-4);
    assert.ok(Math.abs(a.purgeMass - 35.567789) < 1e-4);
    assert.ok(Math.abs(a.recycleMass - 675.787998) < 1e-3);
    assert.ok(a.massClosureKgH < 1e-8);
    assert.ok(a.atomicClosureKmolH < 1e-8);
    assert.ok(a.reactorEnergyClosureKw < 1e-9);

    // --- BENCHMARK CASE B: m-e, 250 kg/h, X_sp = 0.30, Single-Pass ---
    const yB = [0.0, 0.2475, 0.7425, 0, 0, 0.01];
    const mwB = yB.reduce((acc, y, i) => acc + y * MW_ARRAY[i], 0); // 12.6691529 kg/kmol
    const nFreshB = 250.0 / mwB;
    const fFreshB = yB.map(y => y * nFreshB);
    const xiCO2_B = 0.30 * fFreshB[1];
    const condMeohB = xiCO2_B * 0.96;
    const condWaterB = xiCO2_B * 0.98;
    const exactProdMassB = (condMeohB * 0.995) * MW_ARRAY[3];
    const exactWastewaterMassB = (condMeohB * 0.005) * MW_ARRAY[3] + condWaterB * MW_ARRAY[4];
    const exactPurgeMassB = 250.0 - exactProdMassB - exactWastewaterMassB;

    const b = bm.caseB;
    assert.ok(Math.abs(b.freshMW - mwB) < 1e-12);
    assert.strictEqual(b.xiCO_KmolH, 0);
    assert.ok(Math.abs(b.xiCO2_KmolH - xiCO2_B) < 1e-12);
    assert.ok(Math.abs(b.overallCarbonConversion - 0.30) < 1e-12);
    assert.ok(Math.abs(b.crudeMeohCarbonYield - 0.30 * 0.96) < 1e-12);
    assert.ok(Math.abs(b.refinedMeohCarbonYield - 0.30 * 0.96 * 0.995) < 1e-12);
    assert.ok(Math.abs(b.prodMass - exactProdMassB) < 1e-10);
    assert.ok(Math.abs(b.wastewaterMass - exactWastewaterMassB) < 1e-10);
    assert.ok(Math.abs(b.purgeMass - exactPurgeMassB) < 1e-10);
    assert.strictEqual(b.recycleMass, 0);

    // Independent First-Law total species enthalpy check across R-201 for Case A:
    let hInKjH = 0;
    let hOutKjH = 0;
    for (let i = 0; i < 6; i++) {
      hInKjH += a.reactorInMoles[i] * (DHF_298_ARRAY[i] + CP_ARRAY[i] * (a.tReactorInC - T_REF_C));
      hOutKjH += a.reactorOutMoles[i] * (DHF_298_ARRAY[i] + CP_ARRAY[i] * (a.tReactorOutC - T_REF_C));
    }
    const qNetFromTotalEnthalpyKw = (hInKjH - hOutKjH) / 3600.0;
    assert.ok(Math.abs(qNetFromTotalEnthalpyKw - a.reactorCoolingDutyKw) < 1e-12);
  });

  it('12. Multi-boundary control-volume mass balances (excluding internal recycle from external boundary)', () => {
    const a = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      freshFeedKgH: 250.0,
      singlePassConversion: 0.25,
      recycleEnabled: true,
      purgeFraction: 0.05
    });

    // Verify all 6 distinct control-volume mass closures are < 1e-8 kg/h:
    // 1. External Plant Boundary: Fresh == Prod + Throttled + Wastewater + Purge (internal recycle NOT in external sum)
    assert.ok(a.overallMassClosureKgH < 1e-8);
    assert.ok(a.recycleMass > 600, 'Internal recycle mass flow is >600 kg/h and must not be double-counted in external boundary');
    // 2. Mixer Tear Boundary: Fresh + Recycle == Reactor Inlet
    assert.ok(a.mixerMassClosureKgH < 1e-8);
    // 3. Reactor R-201 Boundary: Reactor Inlet == Reactor Outlet
    assert.ok(a.reactorMassClosureKgH < 1e-11);
    // 4. HP Separator V-201 Boundary: Reactor Outlet == Crude Liquid + Overhead Gas
    assert.ok(a.separatorMassClosureKgH < 1e-11);
    // 5. Purge/Recycle Splitter Boundary: Overhead Gas == Purge + Recycle
    assert.ok(a.splitterMassClosureKgH < 1e-11);
    // 6. Distillation C-301/C-302 Boundary: Crude Liquid == Refined Product + Wastewater
    assert.ok(a.distillationMassClosureKgH < 1e-11);
  });

  it('13. PFD stream mapping (resolveMethanolStreamValues) and node-by-node mass conservation across m-gas, m-e, and m-bio', () => {
    const routeConfigs = [
      {
        id: 'm-gas',
        topo: ['F-101', 'R-101', 'E-101', 'K-201', 'R-201', 'E-201', 'V-201', 'C-301', 'C-302', 'TK-301', 'XV-201'],
        compTag: 'K-201',
        lastDistTag: 'C-302'
      },
      {
        id: 'm-e',
        topo: ['H-101', 'K-101', 'R-201', 'E-201', 'V-201', 'C-301', 'TK-301', 'XV-201'],
        compTag: 'K-101',
        lastDistTag: 'C-301'
      },
      {
        id: 'm-bio',
        topo: ['G-101', 'F-101', 'K-101', 'R-201', 'E-201', 'V-201', 'C-301', 'TK-301', 'XV-201'],
        compTag: 'K-101',
        lastDistTag: 'C-301'
      }
    ];

    for (const rc of routeConfigs) {
      const m = M.solveMethanolSynthesis({
        routeId: rc.id,
        freshFeedKgH: 250.0,
        singlePassConversion: 0.25,
        recycleEnabled: true,
        purgeFraction: 0.05
      });
      assert.strictEqual(m.converged, true);

      const equipNodes = rc.topo.map((tag, i) => ({ id: `N${i}`, tag }));
      const nodes = [
        { id: 'SRC', tag: 'FEED', type: 'source' },
        ...equipNodes,
        { id: 'OUT', tag: 'PRODUCT', type: 'product' },
        { id: 'B0', tag: 'WASTE-1', type: 'waste' },
        { id: 'B1', tag: 'WASTE-2', type: 'waste' }
      ];
      const byTag = Object.fromEntries(equipNodes.map(n => [n.tag, n.id]));

      const edges = [
        { id: 'S-001', from: 'SRC', to: equipNodes[0].id, kind: 'feed', label: 'Feed' }
      ];
      for (let i = 0; i < equipNodes.length - 1; i++) {
        edges.push({ id: `S-00${i + 2}`, from: equipNodes[i].id, to: equipNodes[i + 1].id, kind: 'process', label: 'Main process' });
      }
      edges.push({ id: 'S-PROD', from: equipNodes[equipNodes.length - 1].id, to: 'OUT', kind: 'product', label: 'To storage/export' });
      edges.push({ id: 'S-REC', from: byTag['V-201'], to: byTag[rc.compTag], kind: 'recycle', label: 'Recycle: Unreacted syngas' });
      edges.push({ id: 'S-PURGE', from: byTag['V-201'], to: 'B0', kind: 'waste', label: 'Synthesis loop purge gas' });
      edges.push({ id: 'S-WATER', from: byTag[rc.lastDistTag], to: 'B1', kind: 'waste', label: 'Distillation water / bottoms' });

      const resolved = new Map();
      for (const e of edges) {
        const sv = M.resolveMethanolStreamValues(e, { nodes, meohResult: m });
        assert.ok(sv !== null && typeof sv.flow === 'number', `Edge ${e.id} on ${rc.id} must resolve numeric flow`);
        resolved.set(e.id, sv);
      }

      // Check node-by-node mass balance for every equipment unit in equipNodes:
      for (const eq of equipNodes) {
        const inSum = edges.filter(e => e.to === eq.id).reduce((s, e) => s + resolved.get(e.id).flow, 0);
        const outSum = edges.filter(e => e.from === eq.id).reduce((s, e) => s + resolved.get(e.id).flow, 0);
        const diff = Math.abs(inSum - outSum);
        assert.ok(diff < 1e-8, `Route ${rc.id} node ${eq.tag} (${eq.id}) mass imbalance: in=${inSum}, out=${outSum}, diff=${diff}`);
      }
    }

    // Verify non-convergent state withholds numeric stream values:
    const badM = M.solveMethanolSynthesis({
      routeId: 'm-gas',
      freshFeedKgH: 250.0,
      singlePassConversion: 0.25,
      recycleEnabled: true,
      purgeFraction: 0.0 // with 1% CH4 + 1% N2 inert -> rejected
    });
    assert.strictEqual(badM.converged, false);
    const badStream = M.resolveMethanolStreamValues(
      { id: 'S-PROD', from: 'N10', to: 'OUT', kind: 'product' },
      { nodes: [{ id: 'N10', tag: 'XV-201' }, { id: 'OUT', tag: 'PRODUCT', type: 'product' }], meohResult: badM }
    );
    assert.strictEqual(badStream.flow, null);
    assert.strictEqual(badStream.temperature, null);
    assert.strictEqual(badStream.pressure, null);
    assert.ok(badStream.quality.includes('INVALID / NON-CONVERGENT'));
  });
});

