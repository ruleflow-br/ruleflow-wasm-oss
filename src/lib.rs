//! WebAssembly bindings over the RuleFlow engine façade.
//!
//! This is the only crate that touches `wasm-bindgen`, keeping the engine
//! crates pure Rust. Everything here is a thin JSON-in / JSON-out wrapper over
//! [`ruleflow_engine`]; the actual rule semantics run unchanged from the same
//! Rust code that the backend uses, which is what guarantees browser↔server
//! parity.

use wasm_bindgen::prelude::*;

/// Validate a RuleFlow project (JSON). Returns a `ValidationReport` as JSON.
#[wasm_bindgen]
pub fn validate_project(project_json: &str) -> Result<String, String> {
    let report = ruleflow_engine::validate_project_json(project_json)?;
    serde_json::to_string(&report).map_err(|e| e.to_string())
}

/// Simulate a decision (JSON) against inputs (JSON object).
/// Returns a `TraceResult` (outputs + node-level trace) as JSON.
#[wasm_bindgen]
pub fn simulate_decision(decision_json: &str, inputs_json: &str) -> Result<String, String> {
    let trace = ruleflow_engine::simulate_decision_json(decision_json, inputs_json)?;
    serde_json::to_string(&trace).map_err(|e| e.to_string())
}

/// Run a decision's embedded test cases (JSON). Returns a `TestReport` as JSON.
#[wasm_bindgen]
pub fn run_decision_tests(decision_json: &str) -> Result<String, String> {
    let report = ruleflow_engine::run_decision_tests_json(decision_json)?;
    serde_json::to_string(&report).map_err(|e| e.to_string())
}

/// Quick expression syntax check — for live editor feedback. Throws the error
/// message on failure.
#[wasm_bindgen]
pub fn check_expression(src: &str) -> Result<(), String> {
    ruleflow_engine::check_expression(src)
}

/// The RuleFlow Model version this engine build interprets.
#[wasm_bindgen]
pub fn model_version() -> String {
    ruleflow_engine::MODEL_VERSION.to_string()
}

/// Simulate a workflow through the public Rust interpreter, including task mocks.
#[wasm_bindgen]
pub fn simulate_workflow(
    workflow_json: &str,
    decisions_json: &str,
    inputs_json: &str,
    mocks_json: &str,
) -> Result<String, String> {
    ruleflow_engine::simulate_workflow_json(workflow_json, decisions_json, inputs_json, mocks_json)
}

/// Compile a workflow into an AWS Step Functions definition, without deployment.
#[wasm_bindgen]
pub fn compile_workflow(workflow_json: &str) -> Result<String, String> {
    ruleflow_engine::compile_workflow_json(workflow_json)
}

/// Deliver interpreter events to JavaScript as they are emitted, retaining the
/// same final trace contract as simulate_workflow.
#[wasm_bindgen]
pub fn simulate_workflow_observed(
    workflow_json: &str,
    decisions_json: &str,
    inputs_json: &str,
    mocks_json: &str,
    on_event: &js_sys::Function,
) -> Result<String, String> {
    let mut callback_error = None;
    let result = ruleflow_engine::simulate_workflow_json_observed(
        workflow_json,
        decisions_json,
        inputs_json,
        mocks_json,
        &mut |event| {
            if callback_error.is_some() {
                return;
            }
            match serde_json::to_string(event) {
                Ok(json) => {
                    if on_event
                        .call1(&JsValue::UNDEFINED, &JsValue::from_str(&json))
                        .is_err()
                    {
                        callback_error = Some("workflow observer callback failed".to_string());
                    }
                }
                Err(error) => callback_error = Some(error.to_string()),
            }
        },
    );
    match callback_error {
        Some(error) => Err(error),
        None => result,
    }
}

/// Await each debugger checkpoint. The JavaScript callback can return a
/// Promise that resolves when the user resumes, keeping the Rust future alive.
#[wasm_bindgen]
pub async fn simulate_workflow_debug(
    workflow_json: String,
    decisions_json: String,
    inputs_json: String,
    mocks_json: String,
    on_checkpoint: js_sys::Function,
) -> Result<String, String> {
    ruleflow_engine::simulate_workflow_json_debug(
        &workflow_json,
        &decisions_json,
        &inputs_json,
        &mocks_json,
        move |checkpoint| {
            let callback = on_checkpoint.clone();
            async move {
                let json = serde_json::to_string(&checkpoint).map_err(|error| {
                    ruleflow_engine::WorkflowDebugError::Cancelled(error.to_string())
                })?;
                let promise = callback
                    .call1(&JsValue::UNDEFINED, &JsValue::from_str(&json))
                    .map_err(|_| {
                        ruleflow_engine::WorkflowDebugError::Cancelled("callback failed".into())
                    })?;
                wasm_bindgen_futures::JsFuture::from(js_sys::Promise::resolve(&promise))
                    .await
                    .map_err(|_| {
                        ruleflow_engine::WorkflowDebugError::Cancelled("checkpoint rejected".into())
                    })?;
                Ok(())
            }
        },
    )
    .await
}
