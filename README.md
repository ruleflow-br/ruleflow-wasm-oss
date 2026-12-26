# ruleflow-wasm

WebAssembly bindings over the [`ruleflow-engine`](https://github.com/ruleflow-br/ruleflow-engine-oss)
façade, for the browser. This is a standalone technical portfolio component, using the public engine v0.12.0. No hosted service or cloud account is required. The implementation was developed with AI-assisted tooling.

This is the **only** crate that touches `wasm-bindgen`, keeping the engine
crates pure Rust. Every binding is a thin JSON-in / JSON-out wrapper over the
engine, so the rule semantics that run in the browser are the exact same Rust
code that runs on the server — that's the browser↔server parity guarantee.

## API (exported to JS)

| Function | Purpose |
|----------|---------|
| `validate_project(json)` | validate a project → `ValidationReport` JSON |
| `simulate_decision(decisionJson, inputsJson)` | run a decision → `TraceResult` JSON (outputs + trace) |
| `run_decision_tests(decisionJson)` | run embedded tests → `TestReport` JSON |
| `check_expression(src)` | syntax check; throws on error |
| `model_version()` | RuleFlow Model version string |

## Build & run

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
python3 -m http.server 8080      # then open http://localhost:8080/index.html
```

`index.html` is a self-contained harness that loads `pkg/` and validates +
simulates a loan-eligibility decision entirely client-side.

## Test (parity, in wasm)

Runs the same assertions as the native engine tests, but executing the wasm
binary in Node — proving parity by execution:

```sh
cargo install wasm-bindgen-cli --version 0.2.125 --locked   # provides the test runner
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUNNER=wasm-bindgen-test-runner \
  cargo test --locked --target wasm32-unknown-unknown
```

## CI

CI runs formatting, lint, locked WASM builds and Node-based parity tests against the public engine, plus dependency/license and secret checks. No private-engine token is used.

## License

Apache-2.0. See LICENSE and NOTICE.
