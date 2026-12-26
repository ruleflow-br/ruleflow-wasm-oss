// All engine work happens here. Only the static WASM package is fetched;
// models and inputs are exchanged with this worker via postMessage.
let engine;
const stringify = JSON.stringify;
const parse = JSON.parse;
const message = (err) => typeof err === "string" ? err : err instanceof Error ? err.message : String(err);

try {
  engine = await import("../pkg/ruleflow_wasm.js");
  await engine.default();
  self.postMessage({ type: "ready", modelVersion: engine.model_version() });
} catch (error) {
  self.postMessage({ type: "init-error", error: message(error) });
}

self.addEventListener("message", ({ data }) => {
  const { id, action, project, decisionIndex, workflowIndex, inputs, mocks } = data;
  let validation;
  let phase = "validation";
  try {
    if (!engine) throw new Error("WebAssembly is not initialized.");
    validation = parse(engine.validate_project(stringify(project)));
    if (action === "validate" || validation.errors.length) {
      self.postMessage({ type: "result", id, validation, blocked: validation.errors.length > 0 });
      return;
    }
    if (action === "workflow" || action === "compile") {
      const workflow = project.workflows?.[workflowIndex];
      if (!workflow) throw new Error("Select an existing workflow.");
      const start = performance.now();
      phase = action === "workflow" ? "workflow evaluation" : "ASL compilation";
      const result = action === "workflow"
        ? parse(engine.simulate_workflow_observed(stringify(workflow), stringify(project.decisions || []), stringify(inputs), stringify(mocks || {}), event => {
          self.postMessage({ type: "workflow-event", id, event: parse(event), elapsed: performance.now() - start });
        }))
        : parse(engine.compile_workflow(stringify(workflow)));
      self.postMessage({ type: "result", id, validation, result, elapsed: performance.now() - start });
      return;
    }
    const decision = project.decisions[decisionIndex];
    if (!decision) throw new Error("Select an existing decision.");
    const start = performance.now();
    if (action === "run") {
      phase = "evaluation";
      const result = parse(engine.simulate_decision(stringify(decision), stringify(inputs)));
      self.postMessage({ type: "result", id, validation, result, elapsed: performance.now() - start });
    } else if (action === "tests") {
      phase = "embedded tests";
      const tests = parse(engine.run_decision_tests(stringify(decision)));
      self.postMessage({ type: "result", id, validation, tests, elapsed: performance.now() - start });
    } else {
      throw new Error("Unknown engine action.");
    }
  } catch (error) {
    self.postMessage({ type: "error", id, validation, phase, error: message(error) });
  }
});
