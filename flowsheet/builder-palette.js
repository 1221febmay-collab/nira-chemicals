/* NIRA Chemicals V10 — Phase 5, P5-2: FREE BUILDER PALETTE (slice 3)
 * flowsheet/builder-palette.js
 *
 * Palette metadata for the free plant builder panel. IIFE-wrapped,
 * ZERO requires: Node tests require it directly, and no loader-table
 * change is needed (browser registration is a plain triple).
 *
 * Each entry carries: kind, display name, availability, input/output
 * arity (null bound = unbounded), param schema (each param: name,
 * type, required, unit, help, plus bounds where they apply), honesty
 * label, and — for the 7 UNMAPPED types — a refusal note naming WHY
 * the type is unavailable (no validated model in v1). Refusals are
 * shown DISABLED in the panel dropdown, never hidden.
 *
 * The 10 solver ops match flowsheet/builder-topology.js KNOWN_KINDS and
 * flowsheet/units/native.js factories exactly:
 *   mixer     — inputs >= 2, outputs 1, no params (inlets share pressure).
 *   splitter  — inputs 1, outputs >= 2, fractions required, each in
 *               [0,1], summing to exactly 1.
 *   separator — inputs 1, outputs exactly 2, recovery required
 *               (numeric array; length checked at solve time against
 *               the inlet component count).
 *   flash     — inputs 1, outputs exactly 2, T_K required > 0 K,
 *               P_bar required > 0 bar (PR flash).
 *   heater    — inputs 1, outputs exactly 1, outletT_K required > 0 K
 *               (duty from ideal-gas Cp integrals; no area/LMTD sizing).
 *   valve     — inputs 1, outputs exactly 1, outletP_bar required
 *               > 0 bar and below inlet P (Joule-Thomson NOT modeled).
 *   compressor— inputs 1, outputs exactly 1, outletP_bar + efficiency
 *               required (ideal-gas isentropic; real-gas Z NOT modeled).
 *   pump      — inputs 1, outputs exactly 1, outletP_bar + efficiency
 *               + user density_kg_m3 required (incompressible).
 *   exchanger — inputs exactly 2 [hot, cold], outputs exactly 2
 *               [hotOut, coldOut], hotOutletT_K required > 0 K,
 *               optional user U_W_m2K > 0 for area (LMTD computed;
 *               pressure drop / phase change / fouling NOT modeled).
 *   reactor   — inputs 1, outputs exactly 1, stoichiometry +
 *               limitingComponent + conversion required, optional
 *               mode isothermal/adiabatic (prescribed conversion;
 *               kinetics NOT modeled; duty only from sourced dHf
 *               data — none today, so duty null and adiabatic
 *               refuses).
 * There is deliberately NO 'custom' entry: that is a display-graph
 * concept, not a solver kind.
 */
(function () {
'use strict';

const PALETTE = [
  // --- Solver ops (selectable) -------------------------------------------
  {
    kind: 'mixer',
    display: 'Mixer',
    available: true,
    minInputs: 2,
    maxInputs: null,
    minOutputs: 1,
    maxOutputs: 1,
    params: [],
    honestyLabel: 'TOPOLOGY ONLY',
    note: 'Inlets must share the same pressure (equal P).'
  },
  {
    kind: 'splitter',
    display: 'Splitter',
    available: true,
    minInputs: 1,
    maxInputs: 1,
    minOutputs: 2,
    maxOutputs: null,
    params: [
      {
        name: 'fractions',
        type: 'numberArray',
        required: true,
        unit: 'fraction',
        min: 0,
        max: 1,
        help: 'One fraction per outlet, each in [0,1]; the fractions must sum to exactly 1.'
      }
    ],
    honestyLabel: 'NOT MODELED',
    note: 'Splits one inlet across two or more outlets by prescribed fractions.'
  },
  {
    kind: 'separator',
    display: 'Separator',
    available: true,
    minInputs: 1,
    maxInputs: 1,
    minOutputs: 2,
    maxOutputs: 2,
    params: [
      {
        name: 'recovery',
        type: 'numberArray',
        required: true,
        unit: 'fraction',
        help: 'One recovery per inlet component; length is checked at solve time against the inlet component count.'
      }
    ],
    honestyLabel: 'NOT MODELED',
    note: 'Prescribed-recovery split across exactly two outlets.'
  },
  {
    kind: 'flash',
    display: 'Flash',
    available: true,
    minInputs: 1,
    maxInputs: 1,
    minOutputs: 2,
    maxOutputs: 2,
    params: [
      {
        name: 'T_K',
        type: 'number',
        required: true,
        unit: 'K',
        exclusiveMin: 0,
        help: 'Flash temperature; must be > 0 K.'
      },
      {
        name: 'P_bar',
        type: 'number',
        required: true,
        unit: 'bar',
        exclusiveMin: 0,
        help: 'Flash pressure; must be > 0 bar.'
      }
    ],
    honestyLabel: 'SIMPLIFIED STEADY-STATE',
    note: 'Two-phase PT flash backed by the Peng–Robinson EOS.'
  },
  {
    kind: 'reactor',
    display: 'Reactor (stoichiometric)',
    available: true,
    minInputs: 1,
    maxInputs: 1,
    minOutputs: 1,
    maxOutputs: 1,
    params: [
      {
        name: 'stoichiometry',
        type: 'stoichiometry',
        required: true,
        unit: 'coefficient',
        help: 'One reaction as component coefficients, reactants negative and products positive (e.g. CO -1, H2 -2, CH3OH +1). Must be mass-balanced.'
      },
      {
        name: 'limitingComponent',
        type: 'component',
        required: true,
        unit: 'component',
        help: 'Reactant whose conversion is prescribed; must be present in the feed.'
      },
      {
        name: 'conversion',
        type: 'number',
        required: true,
        unit: 'fraction',
        min: 0,
        max: 1,
        help: 'Fraction of the limiting component converted, in [0, 1]. Prescribed, not predicted.'
      },
      {
        name: 'mode',
        type: 'string',
        required: false,
        unit: 'mode',
        help: 'Optional: isothermal (default) or adiabatic. Adiabatic refuses until sourced formation-enthalpy data exists.'
      }
    ],
    honestyLabel: 'SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION',
    note: 'Stoichiometric reactor at prescribed conversion of the limiting component. Kinetics, equilibrium, selectivity and pressure drop are NOT modeled; reaction duty is reported only when sourced formation-enthalpy data exists (none today). Does not replace the guided Methanol / Ammonia templates.'
  },
  // --- Unmapped types (disabled, refusal named) ---------------------------
  {
    kind: 'compressor',
    display: 'Compressor',
    available: true,
    minInputs: 1,
    maxInputs: 1,
    minOutputs: 1,
    maxOutputs: 1,
    params: [
      {
        name: 'outletP_bar',
        type: 'number',
        required: true,
        unit: 'bar',
        exclusiveMin: 0,
        help: 'Outlet pressure; must be > 0 bar and above the inlet pressure.'
      },
      {
        name: 'efficiency',
        type: 'number',
        required: true,
        unit: 'fraction',
        exclusiveMin: 0,
        max: 1,
        help: 'Isentropic efficiency in (0, 1]; no default is assumed.'
      }
    ],
    honestyLabel: 'SIMPLIFIED STEADY-STATE',
    note: 'Ideal-gas isentropic compression; gamma from mixture Cp at inlet T, shaft work from Cp enthalpy integrals. Real-gas compressibility, intercooling and surge are NOT modeled.'
  },
  {
    kind: 'pump',
    display: 'Pump',
    available: true,
    minInputs: 1,
    maxInputs: 1,
    minOutputs: 1,
    maxOutputs: 1,
    params: [
      {
        name: 'outletP_bar',
        type: 'number',
        required: true,
        unit: 'bar',
        exclusiveMin: 0,
        help: 'Outlet pressure; must be > 0 bar and above the inlet pressure.'
      },
      {
        name: 'efficiency',
        type: 'number',
        required: true,
        unit: 'fraction',
        exclusiveMin: 0,
        max: 1,
        help: 'Pump efficiency in (0, 1]; no default is assumed.'
      },
      {
        name: 'density_kg_m3',
        type: 'number',
        required: true,
        unit: 'kg/m3',
        exclusiveMin: 0,
        help: 'Liquid density supplied by you; no density database is claimed.'
      }
    ],
    honestyLabel: 'SIMPLIFIED STEADY-STATE',
    note: 'Incompressible pressure rise; work = mass flow x pressure rise / (density x efficiency). Temperature rise, NPSH/cavitation and head curves are NOT modeled.'
  },
  {
    kind: 'valve',
    display: 'Valve',
    available: true,
    minInputs: 1,
    maxInputs: 1,
    minOutputs: 1,
    maxOutputs: 1,
    params: [
      {
        name: 'outletP_bar',
        type: 'number',
        required: true,
        unit: 'bar',
        exclusiveMin: 0,
        help: 'Outlet pressure; must be > 0 bar and below the inlet pressure.'
      }
    ],
    honestyLabel: 'SIMPLIFIED STEADY-STATE',
    note: 'Pressure let-down to a specified outlet pressure. Joule-Thomson temperature change is NOT modeled; outlet T equals inlet T.'
  },
  {
    kind: 'heater',
    display: 'Heater / Cooler',
    available: true,
    minInputs: 1,
    maxInputs: 1,
    minOutputs: 1,
    maxOutputs: 1,
    params: [
      {
        name: 'outletT_K',
        type: 'number',
        required: true,
        unit: 'K',
        exclusiveMin: 0,
        help: 'Outlet temperature; must be > 0 K and inside every flowing component Cp data range.'
      }
    ],
    honestyLabel: 'SIMPLIFIED STEADY-STATE',
    note: 'Heats or cools to a specified outlet temperature; duty from ideal-gas Cp sensible-heat integrals. Heat-transfer area and LMTD sizing are NOT modeled.'
  },
  {
    kind: 'exchanger',
    display: 'Heat exchanger',
    available: true,
    minInputs: 2,
    maxInputs: 2,
    minOutputs: 2,
    maxOutputs: 2,
    params: [
      {
        name: 'hotOutletT_K',
        type: 'number',
        required: true,
        unit: 'K',
        exclusiveMin: 0,
        help: 'Hot-side outlet temperature; inputs are in order [hot, cold]. Must cool the hot side yet stay above the cold inlet (no temperature cross).'
      },
      {
        name: 'U_W_m2K',
        type: 'number',
        required: false,
        unit: 'W/m2/K',
        exclusiveMin: 0,
        help: 'Optional overall heat-transfer coefficient supplied by you; area = Q/(U*LMTD) is computed only when U is given.'
      }
    ],
    honestyLabel: 'SIMPLIFIED STEADY-STATE',
    note: 'Two-stream exchanger: duty and cold outlet from ideal-gas Cp sensible-heat integrals, countercurrent LMTD from terminal temperatures. Pressure drop, phase change and fouling are NOT modeled.'
  },
  {
    kind: 'column',
    display: 'Distillation column',
    available: false,
    minInputs: null,
    maxInputs: null,
    minOutputs: null,
    maxOutputs: null,
    params: [],
    honestyLabel: 'NOT MODELED',
    refusal: 'No validated distillation-column model in the free builder v1 — stage-by-stage equilibrium is not modeled.'
  },
  {
    kind: 'tank',
    display: 'Tank',
    available: false,
    minInputs: null,
    maxInputs: null,
    minOutputs: null,
    maxOutputs: null,
    params: [],
    honestyLabel: 'NOT MODELED',
    refusal: 'No validated tank model in the free builder v1 — inventory dynamics live in the Dynamics Lab, not the steady-state builder.'
  },
  {
    kind: 'psa',
    display: 'PSA unit',
    available: false,
    minInputs: null,
    maxInputs: null,
    minOutputs: null,
    maxOutputs: null,
    params: [],
    honestyLabel: 'NOT MODELED',
    refusal: 'No validated PSA model in the free builder v1 — adsorption equilibrium and cycle timing are not modeled.'
  },
  {
    kind: 'membrane',
    display: 'Membrane',
    available: false,
    minInputs: null,
    maxInputs: null,
    minOutputs: null,
    maxOutputs: null,
    params: [],
    honestyLabel: 'NOT MODELED',
    refusal: 'No validated membrane model in the free builder v1 — permeation / selectivity relations are not modeled.'
  },
  {
    kind: 'filter',
    display: 'Filter',
    available: false,
    minInputs: null,
    maxInputs: null,
    minOutputs: null,
    maxOutputs: null,
    params: [],
    honestyLabel: 'NOT MODELED',
    refusal: 'No validated filter model in the free builder v1 — solids separation is not modeled.'
  },
  {
    kind: 'dryer',
    display: 'Dryer',
    available: false,
    minInputs: null,
    maxInputs: null,
    minOutputs: null,
    maxOutputs: null,
    params: [],
    honestyLabel: 'NOT MODELED',
    refusal: 'No validated dryer model in the free builder v1 — drying kinetics and moisture balances are not modeled.'
  },
  {
    kind: 'crystallizer',
    display: 'Crystallizer',
    available: false,
    minInputs: null,
    maxInputs: null,
    minOutputs: null,
    maxOutputs: null,
    params: [],
    honestyLabel: 'NOT MODELED',
    refusal: 'No validated crystallizer model in the free builder v1 — solubility / crystal-growth kinetics are not modeled.'
  }
];

const SOLVER_KINDS = PALETTE.filter((e) => e.available).map((e) => e.kind);
const REFUSAL_KINDS = PALETTE.filter((e) => !e.available).map((e) => e.kind);

const getPaletteEntry = (kind) => {
  for (let i = 0; i < PALETTE.length; i++) {
    if (PALETTE[i].kind === kind) return PALETTE[i];
  }
  return null;
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PALETTE, SOLVER_KINDS, REFUSAL_KINDS, getPaletteEntry };
}
})();
