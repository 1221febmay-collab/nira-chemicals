const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const flash = require(path.join(__dirname, '..', 'thermo', 'flash.js'));

test('VC-11: Splitter & Flash Overall Material Balance — Hand-Checkable Numbers', async (t) => {
  const feed = {
    components: ['C6H6', 'C7H8'],
    z: [0.5, 0.5],
    flowKmolH: 100.0
  };
  const T_K = 368.15;
  const P_bar = 1.01325;
  const res = flash.flashPT(feed, T_K, P_bar);

  await t.test('Hand-checkable molar balance: F = V + L exactly (100 = 43.006 + 56.994 kmol/h)', () => {
    const F = res.feed.flowKmolH;
    const V = res.vapor.flowKmolH;
    const L = res.liquid.flowKmolH;

    assert.equal(F, 100.0, 'Feed flow must equal 100.0 kmol/h');
    assert.ok(Math.abs(V - 43.0057) < 0.01, `Vapor flow expected ~43.006 kmol/h, got ${V.toFixed(4)}`);
    assert.ok(Math.abs(L - 56.9943) < 0.01, `Liquid flow expected ~56.994 kmol/h, got ${L.toFixed(4)}`);
    assert.ok(
      res.closure.molarBalanceErrorKmolH < 1e-10,
      `Total molar closure error must be < 1e-10 kmol/h, got ${res.closure.molarBalanceErrorKmolH}`
    );
  });

  await t.test('Hand-checkable component balances: Benzene (50 = 26.939 + 23.061) and Toluene (50 = 16.067 + 33.933)', () => {
    const F_b = res.feed.componentMolesKmolH[0];
    const V_b = res.vapor.componentMolesKmolH[0];
    const L_b = res.liquid.componentMolesKmolH[0];

    const F_t = res.feed.componentMolesKmolH[1];
    const V_t = res.vapor.componentMolesKmolH[1];
    const L_t = res.liquid.componentMolesKmolH[1];

    assert.equal(F_b, 50.0, 'Feed Benzene must be exactly 50 kmol/h');
    assert.equal(F_t, 50.0, 'Feed Toluene must be exactly 50 kmol/h');

    assert.ok(Math.abs(V_b - 26.9388) < 0.01, `Vapor Benzene ~26.939 kmol/h, got ${V_b.toFixed(4)}`);
    assert.ok(Math.abs(L_b - 23.0612) < 0.01, `Liquid Benzene ~23.061 kmol/h, got ${L_b.toFixed(4)}`);
    assert.ok(Math.abs(V_b + L_b - 50.0) < 1e-9, `Benzene closure error must be < 1e-9: ${Math.abs(V_b + L_b - 50.0)}`);

    assert.ok(Math.abs(V_t - 16.0669) < 0.01, `Vapor Toluene ~16.067 kmol/h, got ${V_t.toFixed(4)}`);
    assert.ok(Math.abs(L_t - 33.9331) < 0.01, `Liquid Toluene ~33.933 kmol/h, got ${L_t.toFixed(4)}`);
    assert.ok(Math.abs(V_t + L_t - 50.0) < 1e-9, `Toluene closure error must be < 1e-9: ${Math.abs(V_t + L_t - 50.0)}`);
  });

  await t.test('Hand-checkable total mass conservation: m_Feed = m_Vapor + m_Liquid (8512.51 kg/h)', () => {
    const m_F = res.feed.flowKgH;
    const m_V = res.vapor.flowKgH;
    const m_L = res.liquid.flowKgH;

    // MW_b = 78.1118, MW_t = 92.1384 -> m_feed = 50*78.1118 + 50*92.1384 = 8512.51 kg/h
    assert.ok(Math.abs(m_F - 8512.51) < 0.1, `Feed mass expected ~8512.51 kg/h, got ${m_F.toFixed(2)}`);
    assert.ok(
      res.closure.massBalanceErrorKgH < 1e-9,
      `Mass closure error must be < 1e-9 kg/h, got ${res.closure.massBalanceErrorKgH}`
    );
    assert.ok(
      Math.abs(m_F - (m_V + m_L)) < 1e-9,
      `m_Feed must equal m_Vapor + m_Liquid: ${m_F} vs ${m_V + m_L}`
    );
  });
});
