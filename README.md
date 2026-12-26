# RuleFlow WASM

**Run RuleFlow's Rust decision engine directly in WebAssembly.**

[![CI](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/ci.yml) [![Security](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/security.yml) [![License](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/ruleflow-br/ruleflow-wasm-oss/blob/main/LICENSE) [![Engine](https://img.shields.io/badge/engine-v0.12.0-blue)](https://github.com/ruleflow-br/ruleflow-engine-oss/releases/tag/v0.12.0)

**[Launch the interactive RuleFlow Playground](https://ruleflow-br.github.io/ruleflow-wasm-oss/)** — edit decision tables and expressions, execute the actual Rust engine in WebAssembly, and inspect the evaluation trace. No account, backend or AWS infrastructure required.

Thin WebAssembly bindings over the [RuleFlow Engine](https://github.com/ruleflow-br/ruleflow-engine-oss) façade, consumed from its public v0.12.0 Git tag. The browser playground evaluates models locally; no backend API, hosted service or cloud account is required. The wrapper package version is `0.1.0`; engine package version and model version are separate.

This is the **only** crate that touches `wasm-bindgen`, keeping the engine
crates pure Rust. Every binding is a thin JSON-in / JSON-out wrapper over the
engine, so the rule semantics that run in the browser are the exact same Rust
code that runs on the server. Selected shared behaviors are exercised by actual WebAssembly tests in Node; this is not a claim of exhaustive browser or feature parity.

Development was human-led with AI-assisted tooling.

## API (exported to JS)

| Function | Purpose |
|----------|---------|
| `validate_project(json)` | validate a project → `ValidationReport` JSON |
| `simulate_decision(decisionJson, inputsJson)` | run a decision → `TraceResult` JSON (outputs + trace) |
| `run_decision_tests(decisionJson)` | run embedded tests → `TestReport` JSON |
| `check_expression(src)` | syntax check; throws on error |
| `model_version()` | RuleFlow Model version string |

## Interactive RuleFlow Playground

The browser playground runs the **actual public RuleFlow Engine v0.12.0** through WebAssembly. It runs in a dedicated Web Worker, without a backend endpoint, sign-in, database, external runtime dependency or cloud credentials.

- Select the synthetic order-routing example or the engine's existing synthetic loan-eligibility fixture.
- Edit conditions, result terms (JSON literals or `= expression`), hit policy, rule order, expressions, switch cases and output bindings in the visual editor. Use Project JSON to edit the complete model structure or select another decision.
- Choose or edit JSON inputs, validate the project, run the selected decision and inspect its returned outputs and node-level bindings/reason codes.
- Run embedded decision cases to see actual pass/fail outcomes and expected/actual values.
- Import and export local project JSON (up to 512 KiB); export results/traces or copy outputs. Edits live in the tab and are **not** sent to a server.

All presets are synthetic technical examples, not operational policies. In particular, never use the loan fixture for real lending decisions. The playground executes individual decisions: it does not deploy or execute external workflow tasks. The worker is restarted if an evaluation exceeds its browser-side time limit. WebAssembly module loading requires a current browser and the static built assets.

## Build and run

Prerequisites: Git, stable Rust, the WebAssembly target and matching wasm-bindgen CLI, Python 3 for a static local server, and a current browser.

```sh
git clone https://github.com/ruleflow-br/ruleflow-wasm-oss.git
cd ruleflow-wasm-oss
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.125 --locked
bash scripts/build_playground.sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8080/`. The default order shows route `EXPRESS`, shipping fee `12`, handling days `1` and a trace containing `RULE_MATCH:R2`. Edit the first weight condition from `> 15` to `> 1`, then execute again to see `FREIGHT` and `RULE_MATCH:R1`. Running the original embedded regression cases after your change demonstrates test failure, rather than a hard-coded demo result.

The distribution contains only the static HTML, CSS, ES modules, synthetic fixtures, WebAssembly bindings, license and notices. The build script places generated artifacts in the ignored `pkg/` and `dist/` directories.

### Browser regression tests

```sh
python3 -m pip install playwright==1.62.0
python3 -m playwright install --with-deps chromium
python3 scripts/test_playground.py --site dist
```

The test serves the generated static distribution under a GitHub Pages-like project path, exercises the actual WASM binary in Chromium, edits rule conditions and expressions, verifies trace changes, runs embedded cases, checks model validation and malformed JSON, imports and exports local data, and checks the responsive layout. The [Pages workflow](.github/workflows/pages.yml) builds and tests before deployment to GitHub Pages on `main`. The site uses public GitHub Pages and standard public-repository runners, subject to GitHub's service limits; no AWS or paid runtime is provisioned.

## Test (parity, in wasm)

Runs four tests executing the WASM binary in Node: simulation and trace, embedded decision cases, validation errors and expression syntax. This verifies selected behavior rather than every browser environment:

```sh
cargo install wasm-bindgen-cli --version 0.2.125 --locked   # provides the test runner
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUNNER=wasm-bindgen-test-runner \
  cargo test --locked --target wasm32-unknown-unknown
```

## CI

[![Playground Pages](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/pages.yml)

The first public [playground build, Chromium regression and Pages deployment](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/runs/51958296260) passed. These tests execute the compiled WASM, edit actual model conditions and expressions, and verify changed outputs and reason codes.

CI runs formatting, lint, locked WASM builds and Node-based parity tests against the public engine, plus dependency/license and secret checks. No private-engine token is used.

Release snapshot evidence: [build and parity](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/runs/51952977432) · [security](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/runs/51952977414). The Rust toolchain for this wrapper is tested on stable; the engine separately declares and tests Rust 1.88.

## Related projects

- [Engine architecture](https://github.com/ruleflow-br/ruleflow-engine-oss/blob/main/docs/architecture.md)
- [Synthetic examples](https://github.com/ruleflow-br/ruleflow-examples-oss)
- [Organization overview](https://github.com/ruleflow-br)

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under [Apache-2.0](LICENSE); see [NOTICE](NOTICE).
