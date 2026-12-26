//! WASM parity tests — run with `wasm-pack test --node`.
//!
//! These execute the engine compiled to `wasm32` and assert the same results
//! the native engine tests assert, proving browser↔server parity.

use wasm_bindgen_test::*;

const DECISION: &str = r#"{
  "id": "loan_eligibility",
  "name": "Loan eligibility",
  "inputs": [
    {"name": "credit_score", "type": {"kind": "integer"}},
    {"name": "income", "type": {"kind": "number"}},
    {"name": "age", "type": {"kind": "integer"}}
  ],
  "outputs": [
    {"name": "risk_tier", "type": {"kind": "string"}},
    {"name": "approved", "type": {"kind": "boolean"}},
    {"name": "credit_limit", "type": {"kind": "number"}}
  ],
  "nodes": [
    {"type": "decision_table", "id": "risk", "hit_policy": "first",
     "inputs": [{"expr": "credit_score"}, {"expr": "income"}],
     "outputs": [{"name": "risk_tier"}],
     "rules": [
       {"id": "r1", "when": ["[750..850]", ">= 50000"], "then": [{"value": "LOW"}]},
       {"id": "r2", "when": [">= 650", ">= 30000"], "then": [{"value": "MEDIUM"}]},
       {"id": "r3", "when": ["-", "-"], "then": [{"value": "HIGH"}]}
     ]},
    {"type": "expression", "id": "base", "output": "base_limit", "expr": "income * 0.3"},
    {"type": "switch", "id": "decide", "output": "approved",
     "cases": [
       {"when": "risk_tier = \"LOW\"", "then": {"value": true}},
       {"when": "risk_tier = \"MEDIUM\" and age >= 21", "then": {"value": true}}
     ],
     "default": {"value": false}},
    {"type": "output", "id": "out", "bindings": [
      {"output": "risk_tier", "value": {"expr": "risk_tier"}},
      {"output": "approved", "value": {"expr": "approved"}},
      {"output": "credit_limit", "value": {"expr": "if(approved, base_limit, 0)"}}
    ]}
  ],
  "tests": [
    {"name": "prime", "given": {"credit_score": 780, "income": 80000, "age": 40},
     "expect": {"risk_tier": "LOW", "approved": true, "credit_limit": 24000}},
    {"name": "young medium", "given": {"credit_score": 700, "income": 40000, "age": 19},
     "expect": {"risk_tier": "MEDIUM", "approved": false, "credit_limit": 0}}
  ]
}"#;

#[wasm_bindgen_test]
fn simulate_in_wasm_matches_native() {
    let inputs = r#"{"credit_score": 780, "income": 80000, "age": 40}"#;
    let out = ruleflow_wasm::simulate_decision(DECISION, inputs).expect("simulate ok");
    let v: serde_json::Value = serde_json::from_str(&out).unwrap();
    assert_eq!(v["outputs"]["risk_tier"], "LOW");
    assert_eq!(v["outputs"]["approved"], true);
    assert_eq!(v["outputs"]["credit_limit"], 24000);
    assert_eq!(v["trace"][0]["reason"], "RULE_MATCH:r1");
}

#[wasm_bindgen_test]
fn embedded_tests_pass_in_wasm() {
    let out = ruleflow_wasm::run_decision_tests(DECISION).expect("tests ok");
    let v: serde_json::Value = serde_json::from_str(&out).unwrap();
    let cases = v["cases"].as_array().unwrap();
    assert_eq!(cases.len(), 2);
    assert!(cases.iter().all(|c| c["passed"] == true));
}

#[wasm_bindgen_test]
fn validation_reports_errors_in_wasm() {
    let bad_project = r#"{"model_version": "9.9.9", "decisions": []}"#;
    let out = ruleflow_wasm::validate_project(bad_project).expect("validate ok");
    let v: serde_json::Value = serde_json::from_str(&out).unwrap();
    let errors = v["errors"].as_array().unwrap();
    assert!(errors
        .iter()
        .any(|e| e["code"] == "MODEL_VERSION_UNSUPPORTED"));
}

#[wasm_bindgen_test]
fn expression_check_in_wasm() {
    assert!(ruleflow_wasm::check_expression("income * 0.3").is_ok());
    assert!(ruleflow_wasm::check_expression("income *").is_err());
}
