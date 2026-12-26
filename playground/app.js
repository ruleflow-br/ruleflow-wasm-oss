import { PRESETS } from "./presets.js";
import { openProject, takeProject } from "./project-transfer.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = String(text);
  return n;
};
const pretty = (v) => JSON.stringify(v, null, 2);
const array = (v) => Array.isArray(v) ? v : [];
const record = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const clone = (v) => structuredClone(v);
const errText = (e) => typeof e === "string" ? e : e?.message || String(e);
const MAX_BYTES = 512 * 1024;
const MAX_VISUAL_ROWS = 100;
const state = {
  project: null, preset: "order", selected: 0, editor: "rules",
  rawDirty: false, dirty: false, revision: 0, ready: false,
  requestId: 0, pending: null, worker: null, initTimer: null,
  lastResult: null, lastValidation: null, lastTests: null,
  invalidFields: new Set(), templates: new Map(), loadId: 0, loading: false
};

function note(message = "", kind = "info") {
  $("notice").textContent = message;
  $("notice").dataset.kind = kind;
  $("notice").hidden = !message;
}
function resultStatus(label, kind, message, error = false) {
  $("result-state").textContent = label;
  $("result-state").dataset.state = kind;
  $("result-message").textContent = message;
  $("result-message").dataset.kind = error ? "error" : "";
}
function activateTab(group, target, focus = false) {
  const buttons = Array.from(group.querySelectorAll("[role=tab]"));
  for (const b of buttons) {
    const on = b === target;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    $(b.getAttribute("aria-controls")).hidden = !on;
  }
  if (focus) target.focus();
}
function resultTab(name) {
  const b = $("tab-" + name);
  activateTab(b.parentElement, b);
}
function attachTabs(group, handler) {
  const buttons = Array.from(group.querySelectorAll("[role=tab]"));
  buttons.forEach((button, i) => {
    button.addEventListener("click", () => handler(button, false));
    button.addEventListener("keydown", (evt) => {
      let next;
      if (evt.key === "ArrowRight") next = (i + 1) % buttons.length;
      else if (evt.key === "ArrowLeft") next = (i + buttons.length - 1) % buttons.length;
      else if (evt.key === "Home") next = 0;
      else if (evt.key === "End") next = buttons.length - 1;
      else return;
      evt.preventDefault();
      handler(buttons[next], true);
    });
  });
}
function selectedDecision() {
  return array(state.project?.decisions)[state.selected];
}
function presetConfig() {
  return PRESETS.find((p) => p.id === state.preset);
}
function clearResultData() {
  state.lastResult = null;
  state.lastValidation = null;
  state.lastTests = null;
  renderOutputs(null);
  renderTrace(null);
  renderValidation(null);
  renderTests(null);
}
function edited(model = true) {
  state.revision += 1;
  if (model) state.dirty = true;
  if (state.lastResult || state.lastValidation || state.lastTests || $("result-state").dataset.state === "stale") {
    clearResultData();
    resultStatus("Outdated", "stale", "Model or input changed. Run again to refresh the results.");
  } else if (!state.pending) {
    resultStatus("Ready", "", "Run the decision or validate the current project.");
  }
}
function setReady(on) {
  state.ready = on;
  syncControls();
}
function syncControls() {
  const unavailable = !state.ready || Boolean(state.pending) || state.loading || !state.project;
  $("run-decision").disabled = unavailable;
  $("validate-model").disabled = unavailable;
  $("run-tests").disabled = unavailable;
}
function jsonText(raw, label) {
  if (new TextEncoder().encode(raw).byteLength > MAX_BYTES) throw new Error(label + " exceeds the 512 KiB limit.");
  try { return JSON.parse(raw); } catch (error) { throw new Error(label + ": " + errText(error)); }
}
function checkProject(value, allowDecision = false) {
  if (!record(value)) throw new Error("The model must be a JSON object.");
  if (allowDecision && !("decisions" in value) && typeof value.id === "string" && Array.isArray(value.nodes)) {
    return { model_version: "0.1.0", decisions: [value] };
  }
  if ("decisions" in value && !Array.isArray(value.decisions)) throw new Error("The project's decisions field must be an array.");
  // Missing/version-invalid fields are handled by the actual engine validator.
  return value;
}
function syncProjectText() {
  $("project-json").value = pretty(state.project);
  state.rawDirty = false;
}
function syncRaw() {
  if (state.invalidFields.size) throw new Error("Fix highlighted rule editor fields before running or exporting.");
  if (!state.rawDirty) return;
  const model = checkProject(jsonText($("project-json").value, "Invalid project JSON"));
  state.project = model;
  state.rawDirty = false;
  const size = array(model.decisions).length;
  if (state.selected >= size) state.selected = 0;
  renderDecisionSelect();
  // Set scenarios only when a completely new model/selection is loaded.
  renderDecisionHeader();
  if (state.editor === "rules") renderRules();
}
function switchEditor(button, focus = false) {
  const next = button.id === "editor-json" ? "json" : "rules";
  try {
    if (next === "rules") {
      syncRaw();
      renderRules();
    } else if (state.editor !== "json") {
      if (state.invalidFields.size) throw new Error("Fix highlighted rule editor fields before switching to JSON.");
      syncProjectText();
    }
  } catch (e) {
    note(errText(e), "error");
    return;
  }
  state.editor = next;
  activateTab(button.parentElement, button, focus);
  note();
}
function opt(value, text) {
  const n = el("option", "", text);
  n.value = String(value);
  return n;
}
function renderDecisionSelect() {
  const select = $("decision-select");
  select.replaceChildren();
  const decisions = array(state.project?.decisions);
  if (!decisions.length) {
    select.append(opt("", "No decisions"));
    select.disabled = true;
  } else {
    decisions.forEach((d, index) => select.append(opt(index, record(d) ? d.name || d.id || "Decision " + (index + 1) : "Invalid decision " + (index + 1))));
    select.disabled = false;
    select.value = String(state.selected);
  }
}
function renderDecisionHeader() {
  const d = selectedDecision();
  $("model-version").textContent = "Model " + (typeof state.project?.model_version === "string" ? state.project.model_version : "unknown");
  $("decision-description").textContent = presetConfig()?.description || "Imported project · selected decision evaluated locally. Workflow definitions are not executed.";
  const fields = array(d?.inputs).map(f => record(f) ? (f.name || "?") + " (" + (f.type?.kind || "unknown") + ")" : "invalid field");
  $("input-fields").textContent = fields.length ? "Declared inputs: " + fields.join(" · ") : "No declared inputs. Enter a JSON object.";
}
function defaultInputs(d) {
  return Object.fromEntries(array(d?.inputs).filter(f => record(f) && typeof f.name === "string").map(f => {
    const type = f.type?.kind;
    return [f.name, type === "number" || type === "integer" ? 0 : type === "boolean" ? false : type === "array" ? [] : type === "object" ? {} : ""];
  }));
}
let scenarios = [];
function renderScenarios(useFirst = true) {
  const d = selectedDecision();
  const config = presetConfig();
  scenarios = config && state.selected === 0 ? config.scenarios : array(d?.tests).filter(t => record(t) && record(t.given)).map((t, i) => ({ name: t.name || "Test case " + (i + 1), description: "Inputs from this embedded test case.", inputs: t.given }));
  if (!scenarios.length) scenarios = [{ name: "Default inputs", description: "Edit this input object to match the decision.", inputs: defaultInputs(d) }];
  $("scenario").replaceChildren(opt("custom", "Custom input"), ...scenarios.map((s, i) => opt(i, s.name)));
  if (useFirst) {
    $("scenario").value = "0";
    $("input-json").value = pretty(scenarios[0].inputs);
    $("scenario-description").textContent = scenarios[0].description;
  } else {
    $("scenario").value = "custom";
    $("scenario-description").textContent = "Your current input object.";
  }
}
function applyProject(project, id) {
  state.project = clone(project);
  state.preset = id;
  state.selected = 0;
  state.rawDirty = false;
  state.dirty = false;
  state.invalidFields.clear();
  state.revision += 1;
  clearResultData();
  syncProjectText();
  renderDecisionSelect();
  renderDecisionHeader();
  renderScenarios();
  renderRules();
  resultTab("outputs");
  resultStatus("Ready", "", "Run the decision to evaluate this model.");
  syncControls();
}
async function loadPreset(id, initial = false) {
  const config = PRESETS.find(p => p.id === id);
  if (!config) return;
  const token = ++state.loadId;
  state.loading = true;
  syncControls();
  try {
    if (!state.templates.has(id)) {
      const response = await fetch(new URL(config.file, import.meta.url), { cache: "no-cache" });
      if (!response.ok) throw new Error("Could not load example (" + response.status + ").");
      const source = await response.text();
      const data = checkProject(jsonText(source, "Example JSON"));
      state.templates.set(id, data);
    }
    if (token !== state.loadId) return;
    applyProject(state.templates.get(id), id);
    $("preset").value = id;
    note();
  } catch (e) {
    if (token !== state.loadId) return;
    note(errText(e), "error");
    $("preset").value = state.preset;
  } finally {
    if (token === state.loadId) {
      state.loading = false;
      syncControls();
    }
  }
  if (initial && state.ready && token === state.loadId) dispatchAction("run");
}
function textInput(value, label, update, parser = v => v, placeholder = "") {
  const input = el("input");
  input.type = "text";
  input.value = value ?? "";
  input.placeholder = placeholder;
  input.spellcheck = false;
  input.autocomplete = "off";
  input.setAttribute("aria-label", label);
  input.addEventListener("input", () => {
    try {
      update(parser(input.value));
      state.invalidFields.delete(input);
      input.classList.remove("invalid");
      input.removeAttribute("aria-invalid");
      input.removeAttribute("title");
    } catch (e) {
      state.invalidFields.add(input);
      input.classList.add("invalid");
      input.setAttribute("aria-invalid", "true");
      input.title = errText(e);
    }
    edited();
  });
  return input;
}
function termText(term) {
  if (record(term) && typeof term.expr === "string") return "= " + term.expr;
  return JSON.stringify(record(term) && Object.hasOwn(term, "value") ? term.value : null);
}
function parseTerm(value) {
  if (value.startsWith("=")) {
    const expr = value.slice(1).trim();
    if (!expr) throw new Error("Enter an expression after =.");
    return { expr };
  }
  try { return { value: JSON.parse(value) }; }
  catch { throw new Error("Use a JSON literal (strings need quotes) or = expression."); }
}
function guardVisualChange(fn) {
  if (state.invalidFields.size) {
    note("Fix highlighted JSON literal or expression fields before restructuring the rule table.", "error");
    return;
  }
  fn();
  edited();
  renderRules();
}
function headerCell(text, detail = "", cls = "") {
  const th = el("th", cls, text);
  th.scope = "col";
  if (detail) th.append(el("small", "", detail));
  return th;
}
function nodeShell(node) {
  const card = el("article", "node-card");
  const head = el("div", "node-head");
  const title = el("div", "node-title");
  title.append(el("strong", "", node.id || "Unnamed node"), el("span", "node-kind", node.type || "unknown"));
  head.append(title);
  const body = el("div", "node-body");
  card.append(head, body);
  return { card, head, body };
}
function ruleTable(node, head, body) {
  const inputs = array(node.inputs);
  const outputs = array(node.outputs);
  const rules = array(node.rules);
  if (!Array.isArray(node.rules) || inputs.some(i => !record(i)) || outputs.some(o => !record(o)) || rules.some(r => !record(r) || !Array.isArray(r.when) || !Array.isArray(r.then))) {
    body.append(el("p", "muted small", "This table is incomplete. Edit the project JSON and run validation."));
    return;
  }
  if (rules.length > MAX_VISUAL_ROWS || inputs.length + outputs.length > 24) {
    body.append(el("p", "muted small", "This table is too large for the visual editor. Edit it in Project JSON."));
    return;
  }
  const select = el("select");
  select.setAttribute("aria-label", "Hit policy for " + node.id);
  select.append(opt("first", "First match"), opt("unique", "Unique match"));
  select.value = node.hit_policy || "first";
  select.addEventListener("change", () => { node.hit_policy = select.value; edited(); });
  head.append(select);
  const wrap = el("div", "table-scroll");
  const table = el("table", "rules-table");
  const thead = el("thead");
  const tr = el("tr");
  tr.append(headerCell("Rule"), ...inputs.map(i => headerCell(i.expr || "", "condition")), ...outputs.map(o => headerCell(o.name || "", "result", "output-col")), headerCell("Order"));
  thead.append(tr);
  const tbody = el("tbody");
  rules.forEach((rule, i) => {
    const row = el("tr");
    const idCell = el("td");
    const ruleId = textInput(rule.id ?? "", "Rule " + (i + 1) + " ID", value => { rule.id = value; });
    ruleId.classList.add("rule-id");
    idCell.append(ruleId);
    row.append(idCell);
    inputs.forEach((input, col) => {
      const td = el("td");
      td.append(textInput(rule.when[col] ?? "", "Rule " + (i + 1) + " condition " + (col + 1) + " (" + input.expr + ")", value => { rule.when[col] = value; }, v => v, "-"));
      row.append(td);
    });
    outputs.forEach((output, col) => {
      const td = el("td");
      td.append(textInput(termText(rule.then[col]), "Rule " + (i + 1) + " result " + (col + 1) + " (" + output.name + ")", value => { rule.then[col] = value; }, parseTerm));
      row.append(td);
    });
    const commands = el("td");
    const btns = el("div", "row-tools");
    const move = (dir, symbol, label) => {
      const btn = el("button", "delete-rule move-rule", symbol);
      btn.type = "button"; btn.setAttribute("aria-label", label + " rule " + (i + 1));
      btn.disabled = i + dir < 0 || i + dir >= rules.length;
      btn.addEventListener("click", () => guardVisualChange(() => {
        [rules[i], rules[i + dir]] = [rules[i + dir], rules[i]];
      }));
      btns.append(btn);
    };
    move(-1, "↑", "Move up");
    move(1, "↓", "Move down");
    const del = el("button", "delete-rule", "×");
    del.type = "button"; del.setAttribute("aria-label", "Remove rule " + (i + 1));
    del.disabled = rules.length <= 1;
    del.addEventListener("click", () => guardVisualChange(() => rules.splice(i, 1)));
    btns.append(del); commands.append(btns); row.append(commands);
    tbody.append(row);
  });
  table.append(thead, tbody);
  wrap.append(table);
  body.append(wrap);
  const foot = el("div", "table-footer");
  const help = el("small", "", "Conditions: -, > 15, true. Results: JSON literal or = expression.");
  const add = el("button", "button secondary compact", "+ Add rule");
  add.type = "button";
  add.disabled = rules.length >= MAX_VISUAL_ROWS;
  add.addEventListener("click", () => guardVisualChange(() => {
    let id = "R" + (rules.length + 1), n = rules.length + 1;
    while (rules.some(r => r.id === id)) id = "R" + ++n;
    rules.push({ id, when: inputs.map(() => "-"), then: outputs.map(() => ({ value: null })) });
  }));
  foot.append(help, add);
  body.append(foot);
}
function editableBinding(parent, label, value, onChange, parser) {
  const row = el("div", "binding-row");
  const lab = el("label", "", label);
  const input = textInput(value, label, onChange, parser);
  row.append(lab, input);
  parent.append(row);
}
function renderRules() {
  state.invalidFields.clear();
  const content = $("rules-content");
  content.replaceChildren();
  const d = selectedDecision();
  if (!record(d)) {
    content.append(el("p", "empty-state", "Select a valid decision, or edit the project JSON."));
    return;
  }
  const nodes = array(d.nodes);
  if (nodes.length > MAX_VISUAL_ROWS) {
    content.append(el("p", "empty-state", "This decision has too many nodes for the visual editor. Use Project JSON."));
    return;
  }
  if (!nodes.length) content.append(el("p", "empty-state", "This decision has no nodes. Use Project JSON to add them."));
  nodes.forEach(node => {
    if (!record(node)) { content.append(el("p", "muted small", "Invalid node; use Project JSON.")); return; }
    const { card, head, body } = nodeShell(node);
    if (node.type === "decision_table") ruleTable(node, head, body);
    else if (node.type === "expression") {
      const label = el("label", "expr-label", (node.output || "output") + " =");
      const input = textInput(node.expr || "", "Expression " + (node.id || "node"), v => { node.expr = v; });
      body.append(label, input);
    } else if (node.type === "switch") {
      body.append(el("p", "muted small", "Evaluate cases in order to set " + (node.output || "output") + "."));
      const list = el("div", "binding-list");
      array(node.cases).filter(record).forEach((item, i) => {
        editableBinding(list, "Case " + (i + 1) + " condition", item.when || "", v => { item.when = v; });
        editableBinding(list, "Case " + (i + 1) + " result", termText(item.then), v => { item.then = v; }, parseTerm);
      });
      editableBinding(list, "Default result", termText(node.default), v => { node.default = v; }, parseTerm);
      body.append(list);
    } else if (node.type === "output") {
      const list = el("div", "binding-list");
      array(node.bindings).filter(record).forEach(bind => editableBinding(list, bind.output || "Output", termText(bind.value), v => { bind.value = v; }, parseTerm));
      body.append(list);
    } else {
      body.append(el("p", "muted small", "Use Project JSON to edit this node's structure."));
    }
    content.append(card);
  });
}
function empty(container, text) {
  container.className = "empty-state";
  container.replaceChildren(document.createTextNode(text));
}
function sectionContent(container, cls) {
  container.className = cls;
  container.replaceChildren();
}
function jsonDetails(label, value) {
  const detail = el("details", "raw-details");
  detail.append(el("summary", "", label), el("pre", "raw-json", pretty(value)));
  return detail;
}
function renderOutputs(result) {
  const box = $("outputs-content");
  $("result-actions").hidden = !result;
  if (!result) { empty(box, "Run a decision to inspect its outputs."); return; }
  sectionContent(box, "");
  const grid = el("div", "output-grid");
  Object.entries(result.outputs || {}).forEach(([key, value]) => {
    const card = el("div", "output-card");
    const out = el("div", "output-value", typeof value === "string" ? value : pretty(value));
    if (typeof value === "boolean") out.dataset.kind = String(value);
    out.dataset.output = key;
    card.append(el("div", "output-key", key), out);
    grid.append(card);
  });
  if (!grid.childElementCount) grid.append(el("div", "muted small", "No output fields returned."));
  box.append(grid, jsonDetails("View raw output JSON", result.outputs));
}
function renderTrace(result) {
  const box = $("trace-content"), rows = array(result?.trace);
  $("trace-count").textContent = result ? String(rows.length) : "";
  if (!result) { empty(box, "Run a decision to see its node-level trace."); return; }
  sectionContent(box, "trace-list");
  if (!rows.length) { empty(box, "The decision produced no trace nodes."); return; }
  rows.forEach((node, i) => {
    const details = el("details", "trace-item");
    const summary = el("summary");
    const info = el("div", "trace-main");
    info.append(el("div", "trace-id", node.node_id), el("div", "trace-type", node.node_type), el("div", "trace-reason", node.reason));
    summary.append(el("span", "trace-step", i + 1), info);
    details.append(summary, el("pre", "raw-json", pretty(node.bindings)));
    if (i === 0) details.open = true;
    box.append(details);
  });
}
function renderValidation(report) {
  const box = $("validation-content");
  $("error-count").textContent = report ? String(array(report.errors).length) : "";
  if (!report) { empty(box, "Validate the project to inspect model errors."); return; }
  sectionContent(box, "validation-list");
  if (!report.errors.length) {
    box.append(el("div", "validation-success", "✓ Model valid — no validation errors."));
    return;
  }
  for (const err of report.errors) {
    const card = el("article", "validation-item");
    card.append(el("strong", "", err.code), el("p", "", err.message), el("code", "", err.pointer));
    box.append(card);
  }
}
function renderTests(report) {
  const box = $("tests-content");
  const cases = array(report?.cases);
  const passed = cases.filter(c => c.passed).length;
  $("tests-count").textContent = report ? passed + "/" + cases.length : "";
  if (!report) { empty(box, "Run the model's embedded test cases."); return; }
  sectionContent(box, "test-list");
  if (!cases.length) { empty(box, "This decision has no embedded test cases."); return; }
  cases.forEach(test => {
    const details = el("details", "test-card");
    const summary = el("summary");
    const status = el("span", "test-status" + (test.passed ? "" : " fail"), test.passed ? "PASS" : "FAIL");
    summary.append(status, document.createTextNode(test.name || "Unnamed test"));
    details.append(summary, el("pre", "raw-json", pretty({ expected: test.expected, actual: test.actual, ...(test.error ? { error: test.error } : {}) })));
    if (!test.passed) details.open = true;
    box.append(details);
  });
}
function initWorker(autoRun = true) {
  clearTimeout(state.initTimer);
  state.worker?.terminate();
  state.pending = null;
  setReady(false);
  $("engine-status").dataset.state = "";
  $("engine-status-text").textContent = "Loading WebAssembly";
  let worker;
  try { worker = new Worker(new URL("./engine-worker.js", import.meta.url), { type: "module" }); }
  catch (error) { engineFailure("WebAssembly worker could not start: " + errText(error)); return; }
  state.worker = worker;
  state.initTimer = setTimeout(() => {
    worker.terminate();
    engineFailure("WebAssembly loading timed out. Reload the page to try again.");
  }, 35000);
  worker.addEventListener("message", ({ data }) => {
    if (worker !== state.worker) return;
    if (data.type === "ready") {
      clearTimeout(state.initTimer);
      $("engine-status").dataset.state = "ready";
      $("engine-status-text").textContent = "WASM ready";
      $("engine-status").title = "RuleFlow Model " + data.modelVersion;
      setReady(true);
      if (autoRun && state.project && !state.loading) dispatchAction("run");
    } else if (data.type === "init-error") {
      clearTimeout(state.initTimer);
      engineFailure("Unable to load the compiled WebAssembly package: " + data.error);
    } else {
      handleResult(data);
    }
  });
  worker.addEventListener("error", () => {
    if (worker === state.worker) {
      if (state.pending) clearTimeout(state.pending.timer);
      state.pending = null;
      clearTimeout(state.initTimer);
      engineFailure("The WebAssembly worker stopped unexpectedly. Reload the page to retry.");
    }
  });
}
function engineFailure(message) {
  setReady(false);
  $("engine-status").dataset.state = "error";
  $("engine-status-text").textContent = "Engine unavailable";
  resultStatus("Unavailable", "error", message, true);
}
function dispatchAction(action) {
  if (!state.ready || state.pending || state.loading || !state.project) return;
  let inputs;
  try {
    syncRaw();
    if (action !== "validate" && !record(selectedDecision())) throw new Error("Select an existing decision in the project.");
    if (action === "run") {
      inputs = jsonText($("input-json").value, "Invalid input JSON");
      if (!record(inputs)) throw new Error("Input JSON must be an object.");
    }
    if (new TextEncoder().encode(JSON.stringify(state.project)).byteLength > MAX_BYTES) throw new Error("The project exceeds the 512 KiB limit.");
  } catch (e) {
    resultStatus("Input error", "error", errText(e), true);
    note(errText(e), "error");
    $("result-actions").hidden = true;
    return;
  }
  const id = ++state.requestId;
  const timer = setTimeout(() => {
    if (state.pending?.id !== id) return;
    state.pending = null;
    resultStatus("Timed out", "error", "Execution exceeded 12 seconds. The worker was restarted.", true);
    $("result-actions").hidden = true;
    initWorker(false);
  }, 12000);
  state.pending = { id, revision: state.revision, action, timer };
  note();
  resultStatus("Running", "busy", action === "run" ? "Validating and evaluating in WebAssembly…" : action === "validate" ? "Validating the project…" : "Validating and running embedded test cases…");
  $("result-actions").hidden = true;
  syncControls();
  state.worker.postMessage({ id, action, project: state.project, decisionIndex: state.selected, inputs });
}
function handleResult(data) {
  const pending = state.pending;
  if (!pending || data.id !== pending.id) return;
  clearTimeout(pending.timer);
  state.pending = null;
  syncControls();
  if (pending.revision !== state.revision) {
    resultStatus("Outdated", "stale", "The project or inputs changed during execution. Run again.");
    return;
  }
  if (data.validation) {
    state.lastValidation = data.validation;
    renderValidation(data.validation);
  }
  if (data.type === "error") {
    state.lastResult = null;
    state.lastTests = null;
    renderOutputs(null);
    renderTrace(null);
    renderTests(null);
    resultStatus("Engine error", "error", data.phase + ": " + data.error, true);
    resultTab(data.phase === "validation" ? "validation" : "outputs");
    return;
  }
  if (data.blocked) {
    state.lastResult = null;
    state.lastTests = null;
    renderOutputs(null);
    renderTrace(null);
    renderTests(null);
    resultStatus("Invalid model", "error", "Validation found " + data.validation.errors.length + " error(s). Fix the model before evaluation.", true);
    resultTab("validation");
    return;
  }
  if (pending.action === "validate") {
    resultStatus("Validated", "success", "The RuleFlow engine reported zero model validation errors.");
    $("result-actions").hidden = !state.lastResult;
    resultTab("validation");
    return;
  }
  if (pending.action === "tests") {
    state.lastTests = data.tests;
    renderTests(data.tests);
    const cases = array(data.tests?.cases);
    const pass = cases.filter(c => c.passed).length;
    resultStatus(cases.length && pass === cases.length ? "Tests passed" : cases.length ? "Tests failed" : "No tests", cases.length && pass !== cases.length ? "error" : "success",
      pass + " of " + cases.length + " embedded cases passed · " + data.elapsed.toFixed(2) + " ms WASM call", pass !== cases.length);
    $("result-actions").hidden = !state.lastResult;
    resultTab("tests");
    return;
  }
  state.lastResult = {
    model_version: state.project.model_version,
    decision_id: selectedDecision()?.id,
    inputs: jsonText($("input-json").value, "Input JSON"),
    ...data.result
  };
  renderOutputs(data.result);
  renderTrace(data.result);
  resultStatus("Completed", "success", array(data.result.trace).length + " nodes evaluated · " + data.elapsed.toFixed(2) + " ms WASM call · " + data.validation.errors.length + " validation errors");
  resultTab("outputs");
}
function download(name, data) {
  const url = URL.createObjectURL(new Blob([pretty(data) + "\n"], { type: "application/json" }));
  const a = el("a"); a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function confirmReset() {
  return !state.dirty || window.confirm("Replace the edited model with the selected example? Export it first if you want to keep your changes.");
}
async function start() {
  $("preset").replaceChildren(...PRESETS.map(p => opt(p.id, p.title)), opt("imported", "Imported project"));
  $("preset").querySelector('option[value="imported"]').disabled = true;
  $("preset").value = "order";
  $("preset").addEventListener("change", () => {
    const id = $("preset").value;
    if (!confirmReset()) { $("preset").value = state.preset; return; }
    loadPreset(id);
  });
  $("reset-project").addEventListener("click", () => { if (confirmReset()) loadPreset(presetConfig()?.id || "order"); });
  $("import-project").addEventListener("click", () => { if (confirmReset()) $("file-input").click(); });
  $("file-input").addEventListener("change", async () => {
    const file = $("file-input").files[0];
    $("file-input").value = "";
    if (!file) return;
    if (file.size > MAX_BYTES) { note("Import rejected: JSON files must be 512 KiB or smaller.", "error"); return; }
    try {
      const data = checkProject(jsonText(await file.text(), "Invalid import JSON"), true);
      state.loadId++;
      state.loading = false;
      applyProject(data, "imported");
      $("preset").value = "imported";
      note("Project imported locally. Select a decision and validate before running.");
    } catch (e) { note(errText(e), "error"); }
  });
  $("open-workflows").addEventListener("click", () => {
    try { syncRaw(); if (!state.project) throw new Error("Load a project first."); openProject(state.project, "workflow.html"); }
    catch (e) { note(errText(e) + " — export the project if tab storage is unavailable.", "error"); }
  });
  $("export-project").addEventListener("click", () => {
    if (!state.project) { note("Load a project first.", "error"); return; }
    try { syncRaw(); download("ruleflow-project.json", state.project); note("Project exported locally."); }
    catch (e) { note(errText(e), "error"); }
  });
  $("decision-select").addEventListener("change", () => {
    const next = Number($("decision-select").value);
    try { syncRaw(); }
    catch (e) { note(errText(e), "error"); $("decision-select").value = String(state.selected); return; }
    state.selected = next;
    edited(false);
    renderDecisionHeader();
    renderRules();
    renderScenarios();
    note();
  });
  attachTabs($("editor-rules").parentElement, switchEditor);
  attachTabs($("tab-outputs").parentElement, (button, focus) => activateTab(button.parentElement, button, focus));
  $("project-json").addEventListener("input", () => { state.rawDirty = true; edited(); });
  $("format-json").addEventListener("click", () => {
    try { syncRaw(); syncProjectText(); note("Project JSON formatted."); }
    catch (e) { note(errText(e), "error"); }
  });
  $("scenario").addEventListener("change", () => {
    const i = $("scenario").value;
    if (i === "custom") { $("scenario-description").textContent = "Your current input object."; return; }
    const scenario = scenarios[Number(i)];
    if (!scenario) return;
    $("input-json").value = pretty(scenario.inputs);
    $("scenario-description").textContent = scenario.description;
    edited(false);
  });
  $("input-json").addEventListener("input", () => {
    $("scenario").value = "custom";
    $("scenario-description").textContent = "Your current input object.";
    edited(false);
  });
  $("run-decision").addEventListener("click", () => dispatchAction("run"));
  $("validate-model").addEventListener("click", () => dispatchAction("validate"));
  $("run-tests").addEventListener("click", () => dispatchAction("tests"));
  $("copy-result").addEventListener("click", async () => {
    if (!state.lastResult) return;
    try { await navigator.clipboard.writeText(pretty(state.lastResult.outputs)); note("Output JSON copied."); }
    catch { note("Clipboard access was unavailable. Use Download trace or View raw output JSON.", "error"); }
  });
  $("download-result").addEventListener("click", () => { if (state.lastResult) download("ruleflow-trace.json", state.lastResult); });
  document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); dispatchAction("run"); }
  });
  initWorker();
  const transferred = takeProject();
  if (transferred) {
    try {
      applyProject(checkProject(transferred), "imported");
      $("preset").value = "imported";
      note("Project transferred locally from the workflow editor.");
    } catch (e) { note(errText(e), "error"); await loadPreset("order", true); }
  } else await loadPreset("order", true);
}
start().catch(error => note(errText(error), "error"));
