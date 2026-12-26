# RuleFlow WASM

**Run RuleFlow's Rust decision engine directly in WebAssembly.**

[![CI](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/ci.yml) [![Security](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/security.yml) [![License](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/ruleflow-br/ruleflow-wasm-oss/blob/main/LICENSE) [![Engine](https://img.shields.io/badge/engine-v0.12.0-blue)](https://github.com/ruleflow-br/ruleflow-engine-oss/releases/tag/v0.12.0)

Thin WebAssembly bindings over the [RuleFlow Engine](https://github.com/ruleflow-br/ruleflow-engine-oss) façade, consumed from its public v0.12.0 Git tag. The browser harness evaluates models locally; no backend API, hosted service or cloud account is required. The wrapper package version is `0.1.0`; engine package version and model version are separate.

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

## Build and run

Prerequisites: Git, stable Rust, Python 3 (for a static local server) and a browser. Node.js is required for the test runner.

The engine is consumed directly from its public GitHub release; the locked build needs Rust stable and the WASM target, not a private token. Install the matching wasm-bindgen CLI for the browser package.

```sh
git clone https://github.com/ruleflow-br/ruleflow-wasm-oss.git
cd ruleflow-wasm-oss
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.125 --locked

# 1. build the browser package (pkg/)
cargo build --locked --target wasm32-unknown-unknown --release
wasm-bindgen target/wasm32-unknown-unknown/release/ruleflow_wasm.wasm \
  --out-dir pkg --target web
#   (or, if installed: wasm-pack build --target web)

# 2. serve and open the harness
python3 -m http.server 8080 --bind 127.0.0.1      # then open http://127.0.0.1:8080/index.html
```

`index.html` is a self-contained harness that loads `pkg/` and validates +
simulates a synthetic loan-eligibility decision entirely client-side. Open the harness at `http://127.0.0.1:8080/index.html`. The displayed report includes model version `0.1.0`, zero validation errors, outputs equivalent to `{"risk_tier":"LOW","approved":true,"credit_limit":24000}`, node-level reason codes and two passing embedded cases. The synthetic example is not a lending policy.

The harness is the runnable JavaScript example: see [index.html](index.html) for initialization, `JSON.stringify` input and `JSON.parse` output. Build artifacts are generated locally, not distributed as an npm package.

## Test (parity, in wasm)

Runs four tests executing the WASM binary in Node: simulation and trace, embedded decision cases, validation errors and expression syntax. This verifies selected behavior rather than every browser environment:

```sh
cargo install wasm-bindgen-cli --version 0.2.125 --locked   # provides the test runner
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUNNER=wasm-bindgen-test-runner \
  cargo test --locked --target wasm32-unknown-unknown
```

## CI

CI runs formatting, lint, locked WASM builds and Node-based parity tests against the public engine, plus dependency/license and secret checks. No private-engine token is used.

Release snapshot evidence: [build and parity](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/runs/51952977432) · [security](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/runs/51952977414). The Rust toolchain for this wrapper is tested on stable; the engine separately declares and tests Rust 1.88.

## Related projects

- [Engine architecture](https://github.com/ruleflow-br/ruleflow-engine-oss/blob/main/docs/architecture.md)
- [Synthetic examples](https://github.com/ruleflow-br/ruleflow-examples-oss)
- [Organization overview](https://github.com/ruleflow-br)

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under [Apache-2.0](LICENSE); see [NOTICE](NOTICE).
