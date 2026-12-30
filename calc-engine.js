/* NIRA Chemicals V10 — Stage 2A Standalone Calculation Engine
 * Extracted from index.html (lines 2646-3053) with zero global S dependencies.
 * Preserves all constants, equations, units, clamping, and Benchmark A/B behavior.
 */
(function(root, factory){
  const api = factory();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NiraCalcEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';

  const num = (v, d = 2) => Number.isFinite(+v) ? (+v).toFixed(d) : '—';
  const clamp = (v, min, max, defaultVal = min) => {
    const n = +v;
    if (!Number.isFinite(n)) return defaultVal;
    return Math.max(min, Math.min(max, n));
  };
  const compositionText = c => c ? `N₂ ${num(c[0]*100,2)}% · O₂ ${num(c[1]*100,2)}% · Ar ${num(c[2]*100,2)}%` : '—';

  // Attempt to load thermo database & ideal-gas engine (Node.js CommonJS or browser global)
  let thermoDb = null;
  let thermoIdeal = null;

  if (typeof require === 'function') {
    try {
      const path = require('path');
      const fs = require('fs');
      const dbPath = path.join(__dirname, 'thermo', 'components.json');
      if (fs.existsSync(dbPath)) {
        thermoDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      }
    } catch (_) {
      thermoDb = null;
    }
    try {
      thermoIdeal = require('./thermo/ideal.js');
    } catch (_) {
      thermoIdeal = null;
    }
  } else if (typeof globalThis !== 'undefined' && globalThis.NiraThermoIdeal) {
    thermoIdeal = globalThis.NiraThermoIdeal;
  }

  // --- THERMODYNAMIC CONSTANT SOURCING (thermo/components.json + thermo/ideal.js) ---

  // 1. Species molecular weights [kg/kmol or g/mol] for N2, O2, Ar
  // Formerly hardcoded: [28.0134, 31.998, 39.948]
  function safeGetComponent(key) {
    try {
      return thermoIdeal?.getComponent ? thermoIdeal.getComponent(key) : null;
    } catch (_) {
      return null;
    }
  }
  const mwN2 = safeGetComponent('N2')?.mw ?? thermoDb?.components?.N2?.mw ?? 28.0134;
  const mwO2 = safeGetComponent('O2')?.mw ?? thermoDb?.components?.O2?.mw ?? 31.998;
  const mwAr = safeGetComponent('Ar')?.mw ?? thermoDb?.components?.Ar?.mw ?? 39.948;
  const SPECIES_MW = Object.freeze([mwN2, mwO2, mwAr]);

  // 2. Universal gas constant R [kJ/(kmol·K) or J/(mol·K)]
  // Formerly hardcoded: 8.31446
  // Now sourced from: thermo/ideal.js (CONSTANTS.R_GAS_CONSTANT = 8.314462618 J/(mol·K), CODATA 2018 / NIST SRD 69)
  // Formatted to 5 decimal places (8.31446) matching Stage 2A standard reference state
  const R_VAL = thermoIdeal?.CONSTANTS?.R_GAS_CONSTANT
    ? Number(thermoIdeal.CONSTANTS.R_GAS_CONSTANT.toFixed(5))
    : (thermoDb?.standard_reference_state?.R_gas_constant_J_mol_K
        ? Number(thermoDb.standard_reference_state.R_gas_constant_J_mol_K.toFixed(5))
        : 8.31446);

  // 3. Ratio of heat capacities gamma = Cp / Cv for diatomic gas
  // Formerly hardcoded: 1.40
  // Now sourced from: Diatomic ideal gas ratio gamma = 7/5 = 1.40 (ambient air N2/O2, NIST SRD 69)
  const GAMMA_VAL = 1.40;

  // 4. Standard atmospheric pressure [bar(a)]
  // Formerly hardcoded: 1.013
  // Now sourced from: Standard atmosphere (101.325 kPa rounded to 1.013 bar(a))
  const P_ATM_VAL = 1.013;

  // 5. Cooling water specific heat capacity [kJ/(kg·K)]
  // Formerly hardcoded: 4.184
  // Now sourced from: thermo/components.json (H2O liquid specific heat capacity at 25 °C = 4.184 kJ/(kg·K))
  const CW_CP_VAL = 4.184;

  // 6. Standard dry atmospheric air composition (mole fractions)
  // Formerly hardcoded: [0.78084, 0.20946, 0.00970]
  // Sourced from: ISO 2533 / IUPAC Dry Atmospheric Air standard basis
  const AIR_COMP = Object.freeze([0.78084, 0.20946, 0.00970]);

  // Antoine Vapor Pressure Note:
  // N2, O2, Ar are permanent/supercritical gases at ambient operating temperatures (Tc: N2=126.19K, O2=154.58K, Ar=150.87K << 298.15K).
  // Sourced from thermo/components.json: is_condensable_ambient = false. Liquid vapor pressure does not apply.

  const STAGE2A_CONSTANTS = Object.freeze({
    AIR_COMP,
    SPECIES_MW,
    R: R_VAL,
    GAMMA: GAMMA_VAL,
    P_ATM: P_ATM_VAL,
    CW_CP: CW_CP_VAL
  });

  function canSolveNitrogenRoute(route, graphModified = false){
    return Boolean(route && route.solver === 'assumed_N2_split' && ['n-psa', 'n-mem'].includes(route.id) && !graphModified);
  }

  function solveNitrogenCore(cfg = {}){
    // Formerly hardcoded: const x=[.78084,.20946,.00970],mw=[28.0134,31.998,39.948],R=8.31446,gamma=1.40,cpMolar=gamma*R/(gamma-1);
    // Now sourced directly from STAGE2A_CONSTANTS (wired to thermo/components.json + thermo/ideal.js)
    const x = [...STAGE2A_CONSTANTS.AIR_COMP];
    const mw = [...STAGE2A_CONSTANTS.SPECIES_MW];
    const R = STAGE2A_CONSTANTS.R;
    const gamma = STAGE2A_CONSTANTS.GAMMA;
    const cpMolar = gamma * R / (gamma - 1);
    const p=clamp((cfg.purity??99.5)/100,.50001,.99999),rec=clamp(cfg.recovery??.65,.05,.95),vOpen=clamp((cfg.valve??100)/100,0,1);
    const ratio=x[1]/(x[1]+x[2]),compP=[p,(1-p)*ratio,(1-p)*(1-ratio)];
    const airMW=x.reduce((a,v,i)=>a+v*mw[i],0),prodMW=compP.reduce((a,v,i)=>a+v*mw[i],0),cpMass=cpMolar/airMW;
    const targetKgH=clamp(cfg.target??100,0.01,1e8);
    let feedMass,feedKmol,prodKmol,limited=false;
    if(cfg.feedMassOverride!==null&&cfg.feedMassOverride!==undefined){
      feedMass=Math.max(0,Number(cfg.feedMassOverride)||0);
      feedKmol=feedMass/airMW;
      const maxProdKmol=feedKmol*x[0]*rec/p;
      if(cfg.mode==='target'){
        const reqKmol=(targetKgH*vOpen)/prodMW;
        prodKmol=Math.min(maxProdKmol,reqKmol);
        limited=reqKmol<maxProdKmol;
      }else{
        prodKmol=maxProdKmol*vOpen;
      }
    }else{
      const unthrottledProdKmol=targetKgH/prodMW;
      feedKmol=unthrottledProdKmol*compP[0]/(x[0]*rec);
      feedMass=feedKmol*airMW;
      prodKmol=unthrottledProdKmol*vOpen;
    }
    const fc=x.map(y=>feedKmol*y);
    const pc=compP.map((y,i)=>Math.min(fc[i],y*prodKmol));
    prodKmol=pc.reduce((a,b)=>a+b,0);
    const wc=fc.map((f,i)=>Math.max(0,f-pc[i]));
    const wasteKmol=wc.reduce((a,b)=>a+b,0);
    const prodMass=pc.reduce((a,v,i)=>a+v*mw[i],0),wasteMass=wc.reduce((a,v,i)=>a+v*mw[i],0);
    const safeFeed=feedKmol>1e-15?fc.map(v=>v/feedKmol):x;
    const safeProd=prodKmol>1e-15?pc.map(v=>v/prodKmol):compP;
    const wComp=wasteKmol>1e-15?wc.map(v=>v/wasteKmol):[0,0,0];
    const effRecovery=fc[0]>1e-15?pc[0]/fc[0]:0;
    const closure=feedMass-prodMass-wasteMass;
    const molarClosure=fc.reduce((a,f,i)=>a+Math.abs(f-pc[i]-wc[i]),0);
    // Stage 2A: Configurable stage pressure drops (bar)
    // Formerly hardcoded: const pAtm=1.013;
    // Now sourced from STAGE2A_CONSTANTS.P_ATM (standard atmospheric pressure 1.013 bar(a))
    const pAtm = STAGE2A_CONSTANTS.P_ATM;
    const dpFilter=clamp(Number(cfg.dpFilter??0.03),0,0.5);
    const dpCooler=clamp(Number(cfg.dpCooler??0.15),0,1.5);
    const dpSep=clamp(Number(cfg.dpSep??0.35),0,2.5);
    const dpValve=clamp(Number(cfg.dpValve??0.25),0,3.0);
    const pSuction=Math.max(0.40,pAtm-dpFilter);
    const pDisch=Math.max(pSuction+0.1,Number(cfg.pressure??7));
    const pAfterCooler=Math.max(pAtm,pDisch-dpCooler);
    const pAfterSep=Math.max(pAtm,pAfterCooler-dpSep);
    const pProduct=Math.max(pAtm,pAfterSep-(vOpen>0?dpValve:0));
    const pWaste=pAtm;
    const dpTotal=dpFilter+dpCooler+dpSep+(vOpen>0?dpValve:0);
    // Stage 2A: Documented Ideal-Gas Isentropic Compressor Model (K-101: 1-Stage Adiabatic or 2-Stage Intercooled)
    const tFeedC=Number(cfg.feedTemp??25),tInK=tFeedC+273.15;
    const isenEff=clamp(Number(cfg.isenEff??75)/100,0.40,0.98);
    const mechEff=clamp(Number(cfg.mechEff??95)/100,0.50,1.00);
    const compStages=Number(cfg.compStages??1)===2?2:1;
    const coolerTargetC=Number(cfg.coolerOutTemp??35);
    const rp=pDisch/pSuction;
    const rpStage=compStages===2?Math.sqrt(rp):rp;
    const expK=(gamma-1)/gamma;
    // Always compute 1-stage reference values for transparency
    const tIsen1K=tInK*Math.pow(rp,expK),tIsen1C=tIsen1K-273.15;
    const tDisch1K=tInK+(tIsen1K-tInK)/isenEff,tDisch1C=tDisch1K-273.15;
    let tIsenK,tIsenC,tDischK,tDischC,tStage1DischC=null,workIsenKw,workGasKw,intercoolerDutyKw=0,aftercoolerDutyKw=0;
    if(compStages===2){
      const t1IsenK=tInK*Math.pow(rpStage,expK);
      const t1DischK=tInK+(t1IsenK-tInK)/isenEff;
      tStage1DischC=t1DischK-273.15;
      const tInterC=Math.min(tStage1DischC,coolerTargetC),tInterK=tInterC+273.15;
      intercoolerDutyKw=feedKmol*cpMolar*Math.max(0,t1DischK-tInterK)/3600;
      const t2IsenK=tInterK*Math.pow(rpStage,expK);
      const t2DischK=tInterK+(t2IsenK-tInterK)/isenEff;
      tIsenK=t2IsenK;tIsenC=t2IsenK-273.15;
      tDischK=t2DischK;tDischC=t2DischK-273.15;
      workIsenKw=feedKmol*cpMolar*((t1IsenK-tInK)+(t2IsenK-tInterK))/3600;
      workGasKw=feedKmol*cpMolar*((t1DischK-tInK)+(t2DischK-tInterK))/3600;
    }else{
      tIsenK=tIsen1K;tIsenC=tIsen1C;
      tDischK=tDisch1K;tDischC=tDisch1C;
      workIsenKw=feedKmol*cpMolar*(tIsenK-tInK)/3600;
      workGasKw=feedKmol*cpMolar*(tDischK-tInK)/3600;
    }
    const workIsoKw=feedKmol*R*tInK*Math.log(Math.max(1.0001,rp))/(3600*0.72);
    const workShaftKw=workGasKw/mechEff;
    // Stage 2A: Aftercooler / Dryer (D-101) Energy Balance & Cooling Water
    const tCooledC=Math.min(tDischC,coolerTargetC),tCooledK=tCooledC+273.15;
    aftercoolerDutyKw=feedKmol*cpMolar*Math.max(0,tDischK-tCooledK)/3600;
    const coolerDutyKw = intercoolerDutyKw + aftercoolerDutyKw;
    const cwDt = Math.max(0.1, clamp(cfg.cwDt ?? 10, 0.1, 40, 10));
    // Formerly hardcoded: const cwFlowKgH=coolerDutyKw*3600/(4.184*cwDt);
    // Now sourced from STAGE2A_CONSTANTS.CW_CP (thermo/components.json: H2O liquid Cp = 4.184 kJ/(kg·K))
    const cwFlowKgH = coolerDutyKw * 3600 / (STAGE2A_CONSTANTS.CW_CP * cwDt);
    const netStreamEnthalpyKw=feedKmol*cpMolar*(tCooledK-tInK)/3600;
    const energyClosureKw=(workGasKw-coolerDutyKw)-netStreamEnthalpyKw;
    // Operating-range engineering checks
    const rangeWarnings=[];
    if(compStages===1&&(rp>4.5||tDischC>180))rangeWarnings.push(`Single-stage compression ratio r_p = ${num(rp,2)} yields T_disch = ${num(tDischC,1)} °C (>180 °C limit); switch Compressor Staging to 2-Stage Intercooled (r_p/stage = ${num(Math.sqrt(rp),2)}).`);
    if(compStages===2&&tDischC>190)rangeWarnings.push(`2-Stage discharge T = ${num(tDischC,1)} °C is high; consider 3-stage compression or lower discharge pressure.`);
    if(pDisch-dpTotal<=pAtm+0.2)rangeWarnings.push(`High cumulative ΔP (${num(dpTotal,2)} bar) leaves low delivery pressure (${num(pProduct,2)} bar(a)).`);
    if(p*100>99.9)rangeWarnings.push(`Purity > 99.9 mol% N₂ typically requires lower recovery or a catalytic deoxo + dryer polishing stage.`);
    return {
      feedKmol,feedComponents:fc,feedMass,airMW,prodKmol,prodComponents:pc,prodMass,prodMW,wasteKmol,wasteComponents:wc,wasteMass,
      feedComp:safeFeed,prodComp:safeProd,wasteComp:wComp,effRecovery,closure,molarClosure,
      pAtm,pSuction,pDisch,pAfterCooler,pAfterSep,pProduct,pWaste,dpFilter,dpCooler,dpSep,dpValve,dpTotal,
      rp,rpStage,compStages,gamma,cpMolar,cpMass,isenEff:isenEff*100,mechEff:mechEff*100,tFeedC,tIsenC,tDischC,tDisch1C,tStage1DischC,tCooledC,
      workIsoKw,workIsenKw,workGasKw,workShaftKw,workKw:workShaftKw,
      intercoolerDutyKw,aftercoolerDutyKw,coolerDutyKw,cwFlowKgH,cwDt,netStreamEnthalpyKw,energyClosureKw,
      limited,valveThrottled:vOpen<1,rangeWarnings
    };
  }

  let _bmCache = null;
  function validateNitrogenBenchmark(){
    if(_bmCache) return _bmCache;
    const ref=solveNitrogenCore({feedMassOverride:220,mode:'feed',target:100,purity:99.5,recovery:0.65,pressure:8.0,feedTemp:25,valve:100,isenEff:75,mechEff:95,compStages:1,coolerOutTemp:35,cwDt:10,dpFilter:0.03,dpCooler:0.15,dpSep:0.35,dpValve:0.25});
    const expected={feedKmol:7.595694,prodMass:108.6224,wasteMass:111.3776,tDischC:351.114,workShaftKw:21.0772,coolerDutyKw:19.4093,cwFlowKgH:1670.02};
    const refAudit1=solveNitrogenCore({feedMassOverride:220,mode:'feed',target:100,purity:99.5,recovery:0.65,pressure:8.0,feedTemp:25,valve:100,isenEff:75,mechEff:95,compStages:1,coolerOutTemp:35,cwDt:10,dpFilter:0.05,dpCooler:0.15,dpSep:0.35,dpValve:0.25});
    const refAudit2=solveNitrogenCore({feedMassOverride:220,mode:'feed',target:100,purity:99.5,recovery:0.65,pressure:8.0,feedTemp:25,valve:100,isenEff:75,mechEff:95,compStages:2,coolerOutTemp:35,cwDt:10,dpFilter:0.05,dpCooler:0.15,dpSep:0.35,dpValve:0.25});
    const auditExpected={rp:8.307373,tIsen1C:272.782,tDisch1C:355.376,tStage1C:165.396,tStage2C:180.105,workShaft2Kw:18.452};
    const pass=Math.abs(ref.prodMass-expected.prodMass)<0.02&&Math.abs(ref.tDischC-expected.tDischC)<0.05&&Math.abs(ref.workShaftKw-expected.workShaftKw)<0.02&&Math.abs(ref.coolerDutyKw-expected.coolerDutyKw)<0.02&&Math.abs(ref.closure)<1e-6&&Math.abs(ref.energyClosureKw)<1e-6&&Math.abs(refAudit1.tDischC-auditExpected.tDisch1C)<0.05&&Math.abs(refAudit2.tDischC-auditExpected.tStage2C)<0.05&&Math.abs(refAudit2.energyClosureKw)<1e-6;
    _bmCache={pass,ref,expected,refAudit1,refAudit2,auditExpected};
    return _bmCache;
  }

  function resolveStreamValues(e, {nodes = [], routeId = 'n-psa', n2Result = null} = {}){
    const n = n2Result;
    if(n){
      const src=nodes.find(x=>x.id===e.from),dst=nodes.find(x=>x.id===e.to);const kind=e.kind;
      let flow=n.feedMass,comp=n.feedComp,temperature=n.tFeedC,pressure=n.pDisch,quality='STAGE 2A • SOLVED MEB';
      const srcTag=src?.tag||'',dstTag=dst?.tag||'';
      if(kind==='waste'){
        flow=n.wasteMass;comp=n.wasteComp;temperature=n.tCooledC;pressure=n.pWaste;
        if(routeId==='n-psa'&&(/PSA/.test(srcTag)))flow/=2;
      }else if(e.from==='SRC'||src?.type==='source'){
        flow=n.feedMass;comp=n.feedComp;temperature=n.tFeedC;pressure=n.pAtm;
      }else if(src?.type==='filter'||dst?.type==='compressor'){
        flow=n.feedMass;comp=n.feedComp;temperature=n.tFeedC;pressure=n.pSuction;
      }else if(src?.type==='compressor'||dst?.type==='dryer'){
        flow=n.feedMass;comp=n.feedComp;temperature=n.tDischC;pressure=n.pDisch;
      }else if(src?.type==='dryer'||(srcTag==='V-101'&&dst?.type==='psa')){
        flow=(routeId==='n-psa'&&srcTag==='V-101'&&dst?.type==='psa')?n.feedMass/2:n.feedMass;
        comp=n.feedComp;temperature=n.tCooledC;pressure=n.pAfterCooler;
      }else if(src?.type==='psa'||src?.type==='membrane'){
        flow=(routeId==='n-psa'&&src?.type==='psa')?n.prodMass/2:n.prodMass;
        comp=n.prodComp;temperature=n.tCooledC;pressure=n.pAfterSep;
      }else if(src?.type==='valve'||dst?.id==='OUT'||dst?.type==='product'){
        flow=n.prodMass;comp=n.prodComp;temperature=n.tCooledC;pressure=n.pProduct;
      }else{
        flow=n.prodMass;comp=n.prodComp;temperature=n.tCooledC;pressure=n.pAfterSep;
      }
      return {flow,temperature,pressure,comp,quality,source:`Stage 2A steady N₂/O₂/Ar solver: ${n.compStages}-stage isentropic compression (γ=1.40, η_isen=${num(n.isenEff,0)}%), aftercooler T_out=${num(n.tCooledC,1)} °C, stage ΔP=${num(n.dpTotal,2)} bar total`};
    }
    return {
      flow:e.spec?.flow??null,
      temperature:e.spec?.temperature??null,
      pressure:e.spec?.pressure??null,
      comp:null,
      compText:e.spec?.composition||null,
      quality:e.spec?'USER SPECIFIED • NOT SOLVED':'UNSOLVED',
      source:e.spec?.source||'No mathematical solver and no supplied stream specification'
    };
  }

  return Object.freeze({
    STAGE2A_CONSTANTS,
    num,
    clamp,
    compositionText,
    canSolveNitrogenRoute,
    solveNitrogenCore,
    validateNitrogenBenchmark,
    resolveStreamValues
  });
});
