# Nira Chemicals V10

An offline chemical-process simulation workbench for learning and preliminary mass-and-energy balances. It runs from one HTML file, needs no server, and every number it shows comes from a calculation in this repository.

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Engine tests: 53 passing](https://img.shields.io/badge/engine%20tests-53%20passing-brightgreen.svg)](#tests)
[![Acceptance tests: 95 passing](https://img.shields.io/badge/acceptance%20tests-95%20passing-brightgreen.svg)](#tests)
[![Benchmarks: 60/60](https://img.shields.io/badge/benchmarks-60%2F60-brightgreen.svg)](#tests)
[![Offline: no network](https://img.shields.io/badge/offline-no%20network-blue.svg)](#quick-start)
[![UI: single HTML file](https://img.shields.io/badge/UI-single%20HTML%20file-informational.svg)](#quick-start)

![Nira Chemicals demo](docs/screenshots/demo.gif)

## Screenshots

| Start screen | Ready plant library |
|---|---|
| ![Start screen](docs/screenshots/launcher.png) | ![Plant library](docs/screenshots/plant-library.png) |

| Nitrogen PSA plant (running) | Micas 3,3'-DCB educational solver |
|---|---|
| ![Nitrogen plant](docs/screenshots/nitrogen-plant.png) | ![Micas solver result](docs/screenshots/micas-result.png) |

## Features

- **Six runnable plants** on a connected PFD / DCS screen, with faceplates, live stream tables, KPIs, alarms, trends and a What-If feed panel.
- **Free flowsheet builder** with ten unit operations: mixer, splitter, separator, flash, reactor, compressor, pump, valve, heater/cooler and heat exchanger. Unsupported equipment is shown disabled with a reason, not faked.
- **Engineering calculations:** binary VLE (T-xy) for methanol-water (NRTL, Wilson) and ethanol-water (NRTL), and shortcut distillation (Fenske-Underwood-Gilliland).
- **Troubleshooting scenarios:** read the problem, predict the answer, run the solver and compare.
- **Dynamics Lab:** a simplified gas-buffer tank with PID control, alarms, interlocks and trend export.
- **Run outputs:** explain a run, export CSV, print a datasheet with a PRELIMINARY / NOT VALIDATED banner.
- **Honest refusals:** out-of-range data, missing properties and unmodeled units stop with a named cause. A failed run shows no stale numbers.
- **Tutorial:** a short "Start Here" guide opens from the start screen (Learn) and from the top bar.

## Plants

| Plant | Route | Model label | Default result |
|---|---|---|---|
| Nitrogen PSA Plant | Pressure-swing adsorption | `RUNNABLE / VERIFIED` (Stage 2A) | 108.6 kg/h product |
| Nitrogen Membrane Plant | Hollow-fiber membrane | `RUNNABLE / VERIFIED` (Stage 2A) | Input-driven |
| Ammonia (Haber-Bosch) | Synthesis loop with purge | `SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION` | 178.1 kg/h product |
| Methanol (Low-P / e-Methanol) | CO + CO2 hydrogenation loop | `EQUILIBRIUM LIMIT — KINETICS NOT MODELED` | 190.0 kg/h product from 250 kg/h fresh feed |
| Acetic Acid (Carbonylation) | Methanol carbonylation | `SIMPLIFIED — PRESCRIBED CONVERSION` | Input-driven |
| Micas Organics 3,3'-DCB | ONCB hydrogenation (educational) | `EDUCATIONAL — PRESCRIBED CONVERSION` | 12023.5 kg/h at 100 kmol/h ONCB, 260 kmol/h H2, X = 0.95 |

The Micas 3,3'-DCB plant is a learning example: 2 ONCB + 5 H2 → 3,3'-DCB + 4 H2O, stoichiometric balance only. Kinetics, intermediates, VLE and reaction enthalpy are not modeled, and no plant data is used.

## Quick start

1. **Open `index.html`** in any modern browser (Chrome, Edge, Firefox). No install, no build, no network.
2. Windows shortcuts:
   - `OPEN_NIRA_CHEMICALS.cmd` - starts a local live-reload preview in the browser.
   - `START_NIRA_CHEMICALS.cmd` - opens the app in an Edge app window with a local profile folder. The path is relative, so it works from any folder.
3. Optional local preview without reload scripts: `node dev-server.js`, then open `http://127.0.0.1:4177`.

On the start screen, choose **Learn** for the guided tutorial, or **Run Plant** to open the plant library. Press **Open & Start** on a plant card to open the flowsheet. Projects are saved in browser local storage; use Export / Import JSON to move them between machines.

Requirements: any modern browser. Node.js 18 or newer is needed only for the tests and the optional dev server.

## Tests

Run from the repository root:

```bash
node --test calc-engine.test.js reaction-engine.test.js methanol-engine.test.js acetic-engine.test.js micas-engine.test.js
node label-as-test.test.js
node validation/vc-all.test.js
node verify_benchmarks.js
```

| Check | Covers | Result |
|---|---|---|
| Engine tests (command above) | Nitrogen, ammonia, methanol, acetic acid and Micas engines | 53 / 53 pass |
| `label-as-test.test.js` | Honesty label strings are present | Pass |
| `validation/vc-all.test.js` | Combined acceptance suite | 95 / 95 pass |
| `verify_benchmarks.js` | Locked base-case anchors in `benchmarks.lock.json` | 60 / 60 assertions |

The separate acceptance files `validation/vc-*.test.js` can also be run one by one with `node validation/vc-20.test.js`.

## Honesty labels

Every result carries its model label. Labels travel with the numbers and are never removed downstream.

| Label | Meaning |
|---|---|
| `RUNNABLE / VERIFIED` | Validated steady-state model inside its stated range (Stage 2A Nitrogen) |
| `SIMPLIFIED STEADY-STATE — PRESCRIBED CONVERSION` | Stoichiometry and balance at a conversion you enter (Ammonia, Acetic Acid) |
| `EQUILIBRIUM LIMIT — KINETICS NOT MODELED` | Chemical-equilibrium limit; a real reactor is kinetically limited (Methanol) |
| `EDUCATIONAL — PRESCRIBED CONVERSION` | Teaching balance only, no plant data (Micas 3,3'-DCB) |
| `SHORTCUT (FUG) — CONSTANT alpha & CMO; RIGOROUS MESH NOT MODELED` | Shortcut distillation estimate (FUG) |
| `GAMMA-PHI (IDEAL VAPOR) — VALIDATED RANGE ONLY` | Binary VLE inside the fitted activity range |
| `TOPOLOGY ONLY` / `NOT MODELED` | Equipment or route shown without a solver; no numbers are produced |

Rules the code enforces:

1. No fake numbers. If a value cannot be computed, it is omitted or refused.
2. Refusals name the cause.
3. Benchmark anchors are locked and must be reproduced, not edited.
4. A non-converged run returns no stream table and no product number.

## Project layout

```
index.html            Single-file UI: dashboard, plant screens, builder, panels
calc-engine.js        Nitrogen engine            calc-engine.test.js
reaction-engine.js    Ammonia engine             reaction-engine.test.js
methanol-engine.js    Methanol engine            methanol-engine.test.js
acetic-engine.js      Acetic acid engine         acetic-engine.test.js
micas-engine.js       Micas 3,3'-DCB engine      micas-engine.test.js
thermo/               Components data, Peng-Robinson, activity models, VLE, FUG, flash
flowsheet/            Sequential-modular solver, unit operations, builder, scenarios, dynamics
validation/           Acceptance tests (vc-*.test.js)
benchmarks.lock.json  Locked base-case anchors
verify_benchmarks.js  Anchor reproduction check
dev-server.js         Optional local live-reload preview
docs/                 Design notes, case study and screenshots
```

## Data sources

Property data live in `thermo/components.json`, with a source recorded for each value. Main sources: NIST Chemistry WebBook (SRD 69) for Antoine constants, formation enthalpies and latent heats; Bridgeman & Aldrich (1964) water Antoine sets via NIST; IAPWS-95 for water latent heat; Majer & Svoboda (1985) for methanol latent heat; published NRTL (Kurihara et al., 1995) and Wilson (Gmehling et al., 1977) parameters for methanol-water; Aspen Plus V11.0 default NRTL parameters for ethanol-water via *Ind. Eng. Chem. Res.* 2024, 63(24), 10721. A value without a citable source is not added.

## Limitations

- **Not for plant design or real plant control.** No reaction kinetics, no rigorous tray-by-tray distillation, no pressure-drop or relief sizing.
- The methanol route is a chemical-equilibrium limit, not a kinetic reactor model.
- Ammonia, acetic acid and Micas use prescribed conversion.
- The FUG column assumes constant relative volatility and constant molal overflow.
- VLE is validated only for methanol-water and ethanol-water near atmospheric pressure.
- Builder operations are steady-state; phase change inside heater and exchanger units is not modeled.

## License

[MIT](LICENSE) © 2026 Nira Chemicals
