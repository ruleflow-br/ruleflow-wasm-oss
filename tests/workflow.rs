use serde_json::{json, Value};
use wasm_bindgen_test::*;

const PROJECT: &str = include_str!("../playground/order-workflow.json");

#[wasm_bindgen_test]
fn workflow_trace_and_asl_in_wasm() {
    let project: Value = serde_json::from_str(PROJECT).expect("project");
    let workflow = project["workflows"][0].to_string();
    let decisions = project["decisions"].to_string();
    let report: Value =
        serde_json::from_str(&ruleflow_wasm::validate_project(PROJECT).expect("validation"))
            .expect("report");
    assert_eq!(report["errors"], json!([]));
    let input = json!({"order_total":85,"weight_kg":1.2,"expedited":true}).to_string();
    let mocks = json!({"express_dispatch":{"fail":"DispatchUnavailable"}});
    let trace: Value = serde_json::from_str(
        &ruleflow_wasm::simulate_workflow(&workflow, &decisions, &input, &mocks.to_string())
            .expect("workflow simulation"),
    )
    .expect("trace");
    let steps = trace["steps"].as_array().expect("steps");
    let reasons: Vec<_> = steps
        .iter()
        .map(|s| s["reason"].as_str().unwrap())
        .collect();
    assert!(reasons.contains(&"DECISION_OK"));
    assert!(reasons.contains(&"GATEWAY:branch[0]"));
    assert!(reasons.contains(&"CAUGHT:DispatchUnavailable"));
    assert!(reasons.contains(&"PARALLEL[0]:WAIT"));
    assert_eq!(steps.last().unwrap()["reason"], "END");
    assert_eq!(trace["state"]["decisions"]["classify"]["route"], "EXPRESS");
    assert!(trace["state"]["tasks"]["fulfill"].is_array());

    let asl: Value =
        serde_json::from_str(&ruleflow_wasm::compile_workflow(&workflow).expect("compile"))
            .expect("ASL");
    assert_eq!(asl["StartAt"], "classify");
    assert_eq!(asl["States"]["route"]["Type"], "Choice");
    assert_eq!(asl["States"]["fulfill"]["Type"], "Parallel");
    assert_eq!(
        asl["States"]["express_dispatch"]["Catch"][0]["Next"],
        "manual_review"
    );
}
