# Case study: methanol synthesis loop — base case, purge sensitivity, troubleshooting

Every number below was produced by running the solvers in this repository
(`flowsheet/units/methanol.js`, `flowsheet/sensitivity.js`,
`flowsheet/scenarios.js`) at the base configuration. Nothing is copied from
literature or estimated by hand.

**Model label for everything on this page:
`EQUILIBRIUM LIMIT — KINETICS NOT MODELED`.** The reactor is solved at
chemical equilibrium for CO/CO2 hydrogenation. A real Cu/ZnO/Al2O3 catalyst
bed is kinetically limited, so treat the product rate as an upper bound for
the stated conditions, not a plant prediction.

## 1. Base case

Configuration (locked definition): fresh synthesis gas 250 kg/h, loop
pressure 50 bar, reactor outlet 226.85 °C, purge fraction 0.05 of the
separator overhead, separator methanol recovery 0.96, distillation methanol
recovery 0.995, recycle enabled.

Executed result (converged, mass closure at machine precision):

| Stream | kg/h |
|---|---:|
| Fresh feed | 250.000 |
| Methanol product | 189.990 |
| Wastewater | 24.442 |
| Purge | 35.568 |
| Recycle | 675.788 |

Check: 189.990 + 24.442 + 35.568 = 250.000 kg/h. The recycle is 2.7 times
the fresh feed — typical of a synthesis loop where single-pass conversion is
limited and unreacted gas is returned. These values are locked anchors:
`verify_benchmarks.js` reproduces them exactly (60/60 assertions).

## 2. Purge sensitivity

The purge is the loop's only vent for inerts and unreacted gas. Sweeping the
purge fraction with fresh feed unchanged (executed via
`runSensitivity`, one real solver run per point):

| Purge fraction | Product (kg/h) | Recycle (kg/h) |
|---:|---:|---:|
| 0.025 | 196.437 | 1014.538 |
| 0.050 (base) | 189.990 | 675.788 |
| 0.075 | 184.436 | 539.551 |
| 0.100 | 179.566 | 457.849 |

Reading the table the way a plant engineer would: halving the purge gains
about 6.4 kg/h of product (+3.4%), but the recycle grows by 50% — larger
circulating load, larger compressor duty, and higher inert concentration in
the loop. Doubling the purge costs about 10.4 kg/h of product (-5.5%) while
shrinking the recycle by a third. There is no free direction; the purge rate
trades product recovery against circulation cost and inert build-up. At a
purge fraction of exactly zero the solver refuses with the physical reason —
inerts accumulate without bound and no steady state exists — rather than
returning a number.

## 3. Troubleshooting scenario walkthrough

Scenario `methanol-purge-decrease`: *"Methanol loop purge is cut to save
synthesis gas — where does it go?"* The operator halves the purge fraction
(0.05 to 0.025) expecting to save feed gas. The exercise asks for a
prediction of the product rate before running the solver.

Executed outcome: product rises from 189.990 to 196.437 kg/h, but the
recycle rises from 675.788 to 1014.538 kg/h. The "saved" gas does not
disappear — it circulates. In a real loop this shows up as higher recycle
compressor load and rising inert partial pressure, which depresses reactant
partial pressures at the catalyst. The lesson the scenario is built to
teach: in a recycle loop, a purge cut is a circulation increase first and a
product gain second.

## 4. What this model does and does not claim

Does claim, within its stated basis:

- Overall and per-unit mass balances close exactly at the solved state.
- Direction and approximate magnitude of purge/recycle trade-offs.
- Equilibrium-limited product rate at 50 bar and 226.85 °C reactor outlet.

Does not claim:

- Achievable conversion over a real catalyst (kinetics not modeled).
- Compressor power, heat-integration duties, or equipment sizes for this
  loop.
- Product purity beyond the prescribed separator/distillation recoveries.
- Validity outside the configuration ranges the data and correlations cover;
  out-of-range requests are refused with the reason named.
