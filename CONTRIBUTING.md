# Contributing to RuleFlow WASM

Use a focused branch and describe the behavioral and compatibility impact of your changes. Keep evaluation logic in the engine; this wrapper should remain a thin JSON interface.

Before opening a pull request, install stable Rust, the `wasm32-unknown-unknown` target, Node.js and the matching test runner (see [README.md](README.md)). Run:

```sh
cargo fmt --all -- --check
cargo clippy --locked --target wasm32-unknown-unknown --all-targets -- -D warnings
cargo build --locked --target wasm32-unknown-unknown --release
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUNNER=wasm-bindgen-test-runner \
  cargo test --locked --target wasm32-unknown-unknown
```

Keep public fixtures synthetic and never add credentials or private endpoints. Report security issues privately using the [engine security policy](https://github.com/ruleflow-br/ruleflow-engine-oss/blob/main/SECURITY.md). Contributions are subject to the [Apache-2.0 license](LICENSE), unless otherwise explicitly stated under its contribution terms.
