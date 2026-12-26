# RuleFlow WASM

**A browser-native decision editor and visual workflow debugger powered by the actual Rust engine in WebAssembly.**

[![CI](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/ci.yml) [![Security](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/security.yml) [![License](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/ruleflow-br/ruleflow-wasm-oss/blob/main/LICENSE) [![Engine](https://img.shields.io/badge/engine-v0.12.2-blue)](https://github.com/ruleflow-br/ruleflow-engine-oss/commit/2bac338c8d8780033573b071882e7441cfde9ebf) [![Playground Pages](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/workflows/pages.yml)

**[Open Workflow Studio](https://ruleflow-br.github.io/ruleflow-wasm-oss/workflow.html) · [Open the Decision Playground](https://ruleflow-br.github.io/ruleflow-wasm-oss/) · [Portfolio walkthrough](https://github.com/ruleflow-br/.github/blob/main/PORTFOLIO.md)**

Build workflows visually, execute them in Rust, pause at scoped breakpoints, inspect variables before and after each step, and export trace events or ASL. Both decision and workflow models run in a dedicated local Web Worker. No account, backend service or AWS infrastructure is required.

Thin WebAssembly bindings over the [RuleFlow Engine](https://github.com/ruleflow-br/ruleflow-engine-oss) façade, consumed from its public v0.12.2 Git commit (pinned in Cargo.lock). The browser playground evaluates models locally; no backend API, hosted service or cloud account is required. The wrapper package version is `0.1.0`; engine package version and model version are separate.

This is the **only** crate that touches `wasm-bindgen`, keeping the engine
crates pure Rust. Every binding is a thin JSON-in / JSON-out wrapper over the
engine, so the rule semantics that run in the browser are the exact same Rust
code that runs on the server. Selected shared behaviors are exercised by actual WebAssembly tests in Node; this is not a claim of exhaustive browser or feature parity.

Development was human-led with AI-assisted tooling.

## Try the debugger in three minutes

1. Choose **Order fulfillment** in [Workflow Studio](https://ruleflow-br.github.io/ruleflow-wasm-oss/workflow.html) and use the default Expedited order scenario.
2. Click the breakpoint circle on the `route` gateway (or Add breakpoint in its inspector). Click **Debug workflow**.
3. Execution pauses before `classify`. Click **Step into** to execute the decision and pause at the gateway breakpoint.
4. Select the completed `classify` occurrence in the **Execution timeline**. In the **Variable inspector**, **Changes** shows the added decision state: `route: EXPRESS`, `shipping_fee: 12`, `handling_days: 1`; **Before** and **After** reveal the exact state snapshots.
5. Click **Continue**; inspect the final trace (10 steps, 20 events for this scenario), download events and compile the model to ASL. Change an input or connection and run again to see the real execution change.

For a decision-only demonstration, open [Decision Playground](https://ruleflow-br.github.io/ruleflow-wasm-oss/), change a decision-table rule or expression, run again and compare outputs, reason codes and embedded test outcomes.

## API (exported to JS)

| Function | Purpose |
|----------|---------|
| `validate_project(json)` | validate a project → `ValidationReport` JSON |
| `simulate_decision(decisionJson, inputsJson)` | run a decision → `TraceResult` JSON (outputs + trace) |
| `run_decision_tests(decisionJson)` | run embedded tests → `TestReport` JSON |
| `simulate_workflow(workflowJson, decisionsJson, inputsJson, mocksJson)` | run a workflow → ordered step trace and final state JSON |
| `simulate_workflow_observed(..., onEvent)` | synchronous observer receives real, scoped start and trace events; returns the same ordered final trace |
| `simulate_workflow_debug(..., onCheckpoint)` | asynchronous Promise-returning debug API; callback receives a JSON checkpoint with exact scoped state and can pause execution by awaiting its own Promise |
| `compile_workflow(workflowJson)` | compile to ASL JSON without deployment |
| `check_expression(src)` | syntax check; throws on error |
| `model_version()` | RuleFlow Model version string |

## Interactive RuleFlow Playground

The browser playground runs the **actual public RuleFlow Engine v0.12.2** through WebAssembly. It runs in a dedicated Web Worker, without a backend endpoint, sign-in, database, external runtime dependency or cloud credentials.

- Select the synthetic order-routing example or the engine's existing synthetic loan-eligibility fixture.
- Edit conditions, result terms (JSON literals or `= expression`), hit policy, rule order, expressions, switch cases and output bindings in the visual editor. Use Project JSON to edit the complete model structure or select another decision.
- Choose or edit JSON inputs, validate the project, run the selected decision and inspect its returned outputs and node-level bindings/reason codes.
- Run embedded decision cases to see actual pass/fail outcomes and expected/actual values.
- Import and export local project JSON (up to 512 KiB); export results/traces or copy outputs. Edits live in the tab and are **not** sent to a server.

All presets are synthetic technical examples, not operational policies. In particular, never use the loan fixture for real lending decisions. The playground executes decisions and interprets workflows locally; it does not deploy or invoke external workflow tasks. The worker is restarted if an evaluation exceeds its browser-side time limit. WebAssembly module loading requires a current browser and the static built assets.

## Workflow Studio

[Launch Workflow Studio](https://ruleflow-br.github.io/ruleflow-wasm-oss/workflow.html) to create a state machine visually using the same model as the Rust interpreter. The original RuleFlow Studio logo (dark/light SVGs) and brand palette (Flame, Amber, Carbon and Paper) are used with permission; the static interface is adapted for this open-source playground.

- Create workflows in a project; add, select, rename, delete and connect decision, service, human, gateway, parallel, wait and end steps. Set the entry point and configure ordered gateway branches, default targets, task parameters, retry/catch, and nested parallel branches. Drag nodes to arrange the canvas, use arrow keys to nudge a focused node, and zoom or fit the graph. Drag an output port to a target node, or select the port and then the target; disconnect or cancel a connection in the canvas toolbar. The inspector edits the same canonical model. Reset the layout to restore automatic positioning.
- Run the order-fulfillment example using expedited, standard and mocked failure scenarios. Edit the state or task mock object and execute the actual `simulate_workflow_json_observed` Rust façade in a Web Worker. The interpreter emits step-start and step-trace events synchronously as it evaluates each step; the worker forwards them to the canvas and execution monitor. Running, executed, caught and failed steps and traversed transitions are highlighted, including scoped parallel branches. Fast executions may finish before individual transitions can be perceived: **Replay events** plays back the recorded events without executing the engine again. Inspect the final state, download the complete trace or export the actual event stream with elapsed times.
- Use **Compile ASL** to generate the actual AWS Step Functions definition locally and export it; this never deploys a state machine.
- Transfer a complete project between Decisions and Workflows using **Open in workflows** / **Edit project decisions**, or import/export JSON. The explicit transfer uses one-time, same-tab session storage (removed on receipt); only the theme preference is persistent. Manually positioned nodes are preserved in the optional `playground_layout` project JSON extension; the engine ignores this presentation metadata. No project data is transmitted to a backend.

**Simulation scope:** services and human tasks are mocked, waits are instantaneous, retry policies compile to ASL but the deterministic interpreter does not replay retries, and gateway comparisons read top-level state fields. The engine returns the same full ordered trace for successful or caught-error flows. If execution fails, times out or is stopped, the browser retains the events already received and exports a partial trace without inventing a final state. The observer and debugger APIs are additive; the v0.12.0 release and existing simulation APIs are unchanged. The automatic graph shows up to 100 steps per scope and the result panel the first 500 trace entries (export retains the full trace).

### Debugging and execution timeline

- **Debug workflow** suspends the same Rust interpreter before its first step. Set a breakpoint using the small circle on a node or the Step inspector. **Step into** advances to the next real step entry (including nested parallel branches); **Continue** runs to the next breakpoint or completion; **Pause** requests a pause at the next step entry. **Stop** terminates the local worker. Breakpoints are scoped to workflow and branch and are kept in the current editing session, not in exported business models.
- The **Execution timeline** lists each execution occurrence, its scope, start offset, elapsed duration and actual reason code. Parallel container durations include their branches; the local interpreter simulates branches deterministically, not on concurrent services. Timing is measured in the worker, includes checkpoint overhead, and excludes time spent paused. The timeline is also available for normal runs.
- Select an occurrence to navigate to its canvas scope and inspect its **Before**, **After**, and **Changes** state. The asynchronous Rust debugger yields exact scope-local snapshots; it does not reconstruct variables from trace bindings. Normal runs capture bindings but no per-step snapshots. To keep the browser responsive, snapshots exceeding 256 KiB or the 8 MiB session capture budget are marked as omitted; the timeline and trace remain available. Download events exports captured snapshots as well as the original ordered event stream.
- Use **Example project** to load one of four editable synthetic projects: Order fulfillment, Credit application review, Transaction risk triage, or Document approval. Each has multiple deterministic scenarios and local mocks. Credit and risk examples illustrate rule evaluation, not real lending or fraud policies. Gateways inspect top-level input fields; decision outputs remain visible in the variable inspector and final state.

The debugger uses a Promise-backed asynchronous checkpoint in a dedicated Web Worker: no SharedArrayBuffer, cross-origin isolation, backend, or paid service is required. The pinned 0.12.2 engine introduces the async observer without changing the existing synchronous simulation, model or trace API.

### Example project catalog

Each JSON model is editable, exportable and has three built-in scenario presets. Use only synthetic data.

| Example | Scenarios | Features |
| --- | --- | --- |
| [Order fulfillment](playground/order-workflow.json) | Expedited order; Standard order; Mock service failure | Decision routing, parallel fulfillment, wait, catch |
| [Credit application review](playground/credit-review-workflow.json) | Manual assessment; Routine assessment; Identity check unavailable | Synthetic eligibility decision, human review, caught identity failure |
| [Transaction risk triage](playground/fraud-triage-workflow.json) | High synthetic risk; Routine transaction; Large synthetic amount | Synthetic risk classification, ordered gateway routing, mock investigation and audit |
| [Document approval](playground/document-approval-workflow.json) | Review required; Routine document; Mock archive failure | Parallel checks, human review, wait and exception handling |

### Source layout

| File | Role |
| --- | --- |
| [src/lib.rs](src/lib.rs) | Thin Rust-to-WASM wrappers; Promise-backed async checkpoint bridge |
| [engine-worker.js](playground/engine-worker.js) | Runs the WASM engine in a worker; routes real interpreter events and debugger commands |
| [workflow-canvas.js](playground/workflow-canvas.js) | Visual node movement, direct transition editing and scoped breakpoint controls |
| [workflow.js](playground/workflow.js) | Canonical project editor, worker lifecycle, scenario controls and live execution state |
| [debug-panel.js](playground/debug-panel.js) | Per-occurrence execution timeline, scope navigation and before/after variable changes |
| [test_playground.py](scripts/test_playground.py) | Real Chromium end-to-end regression suite |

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

The test serves the generated static distribution under a GitHub Pages-like project path, exercises the actual WASM binary in Chromium, edits rule conditions and expressions, verifies trace changes, runs embedded cases, checks model validation and malformed JSON, imports and exports local data, and checks the responsive layout, plus both original brand variants, workflow creation, branching, nested parallel paths, caught mock failures, the final state, ASL compilation and project transfer. It also verifies direct pointer movement and connections, real interpreter suspension and resume, root/nested breakpoints, exact before/after snapshots, execution timeline, paused status labels, trace parity, local worker stop/restart, and all three scenarios for each new example. The [Pages workflow](.github/workflows/pages.yml) builds and tests before deployment to GitHub Pages on `main`. The site uses public GitHub Pages and standard public-repository runners, subject to GitHub's service limits; no AWS or paid runtime is provisioned.

## Test (parity, in wasm)

Runs decision and workflow tests executing the WASM binary in Node: simulation and trace, embedded decision cases, validation errors and expression syntax. This verifies selected behavior rather than every browser environment:

```sh
cargo install wasm-bindgen-cli --version 0.2.125 --locked   # provides the test runner
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUNNER=wasm-bindgen-test-runner \
  cargo test --locked --target wasm32-unknown-unknown
```

## CI

The validated debugger snapshot passed the [playground build, actual Chromium regression and GitHub Pages deployment](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/runs/51966055974). Browser tests execute the compiled WASM, prove actual pause/resume, compare debug and normal traces, check scoped state and run the new example scenarios. The suite verifies no external requests during test execution.

CI runs formatting, lint, locked WASM builds and Node-based parity tests against the public engine, plus dependency/license and secret checks. No private-engine token is used.

Validated snapshot evidence: [build and parity](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/runs/51966055936) · [security](https://github.com/ruleflow-br/ruleflow-wasm-oss/actions/runs/51966055965) · [engine v0.12.2 CI](https://github.com/ruleflow-br/ruleflow-engine-oss/actions/runs/51965267714). The Rust toolchain for this wrapper is tested on stable; the engine separately declares and tests Rust 1.88.

## Related projects

- [Engine architecture](https://github.com/ruleflow-br/ruleflow-engine-oss/blob/main/docs/architecture.md)
- [Synthetic examples](https://github.com/ruleflow-br/ruleflow-examples-oss)
- [Organization overview](https://github.com/ruleflow-br)

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under [Apache-2.0](LICENSE); see [NOTICE](NOTICE).
