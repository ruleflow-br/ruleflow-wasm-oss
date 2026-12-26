#!/usr/bin/env bash
# Assemble only the static browser distribution. No credentials or server.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
cargo build --locked --target wasm32-unknown-unknown --release
wasm-bindgen target/wasm32-unknown-unknown/release/ruleflow_wasm.wasm \
  --out-dir pkg --target web
rm -rf dist
mkdir -p dist/playground
cp index.html workflow.html LICENSE NOTICE dist/
cp playground/*.js playground/*.css playground/*.json playground/*.svg dist/playground/
cp -R pkg dist/pkg
touch dist/.nojekyll
test -s dist/pkg/ruleflow_wasm_bg.wasm
test -s dist/pkg/ruleflow_wasm.js
