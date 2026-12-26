"""Real Chromium smoke/regression tests of the assembled WebAssembly site."""
import argparse
import functools
import http.server
import json
import pathlib
import re
import tempfile
import threading

from playwright.sync_api import expect, sync_playwright


def completed(page):
    expect(page.locator("#result-state")).to_have_text("Completed", timeout=20_000)


def validate_outputs(page, route, fee):
    completed(page)
    expect(page.locator('[data-output="route"]')).to_have_text(route)
    expect(page.locator('[data-output="shipping_fee"]')).to_have_text(str(fee))


def workflow_checks(page, url):
    page.set_viewport_size({"width": 1440, "height": 900})
    page.get_by_role("link", name="Workflows", exact=True).click()
    expect(page).to_have_url(re.compile(r"workflow\.html$"))
    expect(page.locator("#engine-status-text")).to_have_text("WASM ready", timeout=40_000)
    expect(page.locator("#workflow-select")).to_contain_text("Order fulfillment")
    expect(page.locator(".brand-logo")).to_have_attribute("src", re.compile("logo-symbol-color-dark"))
    assert page.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(18, 16, 14)"
    page.get_by_role("button", name="Switch theme").click()
    expect(page.locator("html")).to_have_attribute("data-theme", "light")
    expect(page.locator(".brand-logo")).to_have_attribute("src", re.compile("logo-symbol-color-light"))
    assert page.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(250, 247, 242)"
    page.get_by_role("button", name="Switch theme").click()
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    print("PASS workflow: original RuleFlow logo and dark/light palette")
    page.get_by_role("button", name="Run workflow", exact=True).click()
    completed(page)
    expect(page.locator("#trace-content")).to_contain_text("DECISION_OK")
    expect(page.locator("#trace-content")).to_contain_text("GATEWAY:branch[0]")
    expect(page.locator("#trace-content")).to_contain_text("MOCKED:custom")
    expect(page.locator("#trace-content")).to_contain_text("PARALLEL[0]:WAIT")
    expect(page.locator('[data-step="express_dispatch"]')).to_have_class(re.compile("executed"))
    with page.expect_download() as download:
        page.get_by_role("button", name="Download trace", exact=True).click()
    trace = json.loads(pathlib.Path(download.value.path()).read_text())
    assert trace["state"]["decisions"]["classify"]["route"] == "EXPRESS"
    assert trace["state"]["tasks"]["express_dispatch"]["tracking_id"] == "DEMO-1001"
    assert len(trace["state"]["tasks"]["fulfill"]) == 2
    assert trace["steps"][-1]["reason"] == "END"
    page.get_by_role("tab", name="Final state", exact=True).click()
    expect(page.locator("#state-content")).to_contain_text("DEMO-1001")
    page.locator('[data-step="fulfill"]').click()
    page.get_by_role("button", name="Edit branch 1", exact=True).click()
    expect(page.locator('[data-step="settle"]')).to_have_class(re.compile("executed"))
    expect(page.locator("#scope-label")).to_contain_text("Branch 1")
    page.get_by_role("button", name="Parent workflow").click()
    print("PASS workflow: real branching, nested parallel/wait traces, final state and trace download")

    # The event stream comes from the actual Rust interpreter, not a replay
    # manufactured from its final trace.
    with page.expect_download() as download:
        page.get_by_role("button", name="Download events", exact=True).click()
    recorded = json.loads(pathlib.Path(download.value.path()).read_text())
    events = recorded["events"]
    assert recorded["incomplete"] is False
    assert events[0]["event"] == "step_started" and events[0]["step_id"] == "classify"
    assert [e["trace"] for e in events if e["event"] == "step_trace"] == trace["steps"]
    assert any(e["event"] == "step_started" and e["scope"] == [{"parallel_step":"fulfill","branch_index":0}] for e in events)
    assert all(a["elapsed_ms"] <= b["elapsed_ms"] for a, b in zip(events, events[1:]))
    expect(page.locator("#live-counter")).to_have_text(f"{len(events)} events")
    expect(page.locator("#live-current")).to_contain_text("actual interpreter events")
    page.get_by_role("button", name="Replay events", exact=True).click()
    expect(page.locator("#live-mode")).to_contain_text("Replay of recorded interpreter events")
    expect(page.locator("#live-current")).to_contain_text("Started classify")
    page.get_by_role("button", name="Stop", exact=True).click()
    expect(page.locator("#live-current")).to_contain_text("Completed")
    print("PASS workflow: ordered interpreter event stream, scoped parallel events, and recorded replay")

    # Pause the actual interpreter at entry and nested breakpoint; compare
    # scoped before/after snapshots with the normal execution result.
    page.locator('[data-step="route"] [data-breakpoint="route"]').click()
    page.locator('[data-step="fulfill"]').click()
    page.get_by_role("button", name="Edit branch 1", exact=True).click()
    page.locator('[data-step="settle"] [data-breakpoint="settle"]').click()
    page.get_by_role("button", name="Parent workflow").click()
    page.get_by_role("button", name="Debug workflow", exact=True).click()
    expect(page.locator("#live-current")).to_contain_text("Paused before classify", timeout=20_000)
    expect(page.locator("#live-counter")).to_have_text("1 event")
    expect(page.locator('[data-occurrence="0"]')).to_contain_text("Paused before step")
    page.get_by_role("button", name="Before", exact=True).click()
    expect(page.locator("#variable-content")).to_contain_text("order_total")
    expect(page.locator("#variable-content")).not_to_contain_text("decisions")
    # Wall-clock time spent paused must not advance the real interpreter.
    page.wait_for_timeout(350)
    expect(page.locator("#live-counter")).to_have_text("1 event")
    page.get_by_role("button", name="Step into", exact=True).click()
    expect(page.locator("#live-current")).to_contain_text("Paused before route", timeout=20_000)
    expect(page.locator("#live-counter")).to_have_text("3 events")
    page.get_by_role("button", name=re.compile("Inspect classify occurrence")).click()
    page.get_by_role("button", name="After", exact=True).click()
    expect(page.locator("#variable-content")).to_contain_text("EXPRESS")
    page.get_by_role("button", name="Changes", exact=True).click()
    expect(page.locator("#variable-content")).to_contain_text("/decisions")
    page.get_by_role("button", name="Continue", exact=True).click()
    expect(page.locator("#live-current")).to_contain_text("Paused before settle · breakpoint", timeout=20_000)
    expect(page.locator("#scope-label")).to_contain_text("Branch 1")
    expect(page.locator('[data-step="settle"]')).to_have_class(re.compile("paused"))
    page.get_by_role("button", name="Before", exact=True).click()
    expect(page.locator("#variable-content")).to_contain_text("reserved")
    page.get_by_role("button", name="Continue", exact=True).click()
    completed(page)
    expect(page.locator("#timeline-count")).to_have_text("10 steps")
    with page.expect_download() as download:
        page.get_by_role("button", name="Download events", exact=True).click()
    debug_events = json.loads(pathlib.Path(download.value.path()).read_text())["events"]
    assert [e["trace"] for e in debug_events if e["event"] == "step_trace"] == trace["steps"]
    assert debug_events[0]["snapshot"]["order_total"] == 85
    assert debug_events[1]["snapshot"]["decisions"]["classify"]["route"] == "EXPRESS"
    assert len([e for e in debug_events if e.get("pause_reason") == "breakpoint"]) == 2
    assert all(a["elapsed_ms"] <= b["elapsed_ms"] for a,b in zip(debug_events,debug_events[1:]))
    page.get_by_role("button", name="Parent workflow").click()
    page.locator('[data-step="route"] [data-breakpoint="route"]').click()
    page.locator('[data-step="fulfill"]').click()
    page.get_by_role("button", name="Edit branch 1", exact=True).click()
    page.locator('[data-step="settle"] [data-breakpoint="settle"]').click()
    page.get_by_role("button", name="Parent workflow").click()
    page.get_by_role("button", name="Debug workflow", exact=True).click()
    expect(page.locator("#live-current")).to_contain_text("Paused before classify", timeout=20_000)
    page.get_by_role("button", name="Stop", exact=True).click()
    expect(page.locator("#result-state")).to_have_text("Stopped")
    expect(page.locator("#engine-status-text")).to_have_text("WASM ready", timeout=40_000)
    print("PASS workflow: true suspension, step into, root and nested breakpoints, before/after state, timeline, parity and stop")

    # Move a real SVG node with the pointer and verify its exported layout.
    node = page.locator('[data-step="classify"]')
    node.scroll_into_view_if_needed()
    previous = node.get_attribute("transform")
    rect = node.locator(".node-rect").bounding_box()
    x, y = rect["x"] + rect["width"]/2, rect["y"] + rect["height"]/2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+45, y+20, steps=7)
    page.mouse.up()
    moved = node.get_attribute("transform")
    assert moved != previous, (previous, moved)
    with page.expect_download() as download:
        page.get_by_role("button", name="Export project", exact=True).click()
    layout_project = json.loads(pathlib.Path(download.value.path()).read_text())
    layout = layout_project["playground_layout"]["scopes"][0]["positions"]
    assert any(p["id"] == "classify" for p in layout)

    # Create a different branch connection directly on the canvas, run it,
    # then drag the outgoing port to restore the original transition.
    port = page.locator('[data-step="route"] [data-port="branch:0"] circle')
    port.click()
    page.locator('[data-step="manual_review"] .node-rect').click()
    expect(page.get_by_role("combobox", name="Branch 1 target", exact=True)).to_have_value("manual_review")
    page.get_by_role("button", name="Run workflow", exact=True).click()
    completed(page)
    expect(page.locator('[data-step="manual_review"]')).to_have_class(re.compile("executed"))
    assert "executed" not in page.locator('[data-step="express_dispatch"]').get_attribute("class")
    page.get_by_role("button", name="Fit", exact=True).click()
    target = page.locator('[data-step="express_dispatch"] .node-rect')
    target.scroll_into_view_if_needed()
    port.scroll_into_view_if_needed()
    a, b = port.bounding_box(), target.bounding_box()
    page.mouse.move(a["x"]+a["width"]/2, a["y"]+a["height"]/2)
    page.mouse.down()
    page.mouse.move(b["x"]+b["width"]/2, b["y"]+b["height"]/2, steps=8)
    page.mouse.up()
    expect(page.get_by_role("combobox", name="Branch 1 target", exact=True)).to_have_value("express_dispatch")
    expect(node).to_have_attribute("transform", moved)
    print("PASS workflow: real pointer movement, click/drag connections, canonical model and saved layout")

    page.locator("#scenario").select_option("standard")
    page.get_by_role("button", name="Run workflow", exact=True).click()
    completed(page)
    expect(page.locator("#trace-content")).to_contain_text("GATEWAY:default")
    expect(page.locator('[data-step="manual_review"]')).to_have_class(re.compile("executed"))
    page.locator("#scenario").select_option("failure")
    page.get_by_role("button", name="Run workflow", exact=True).click()
    completed(page)
    expect(page.locator("#trace-content")).to_contain_text("FAILED:DispatchUnavailable")
    expect(page.locator("#trace-content")).to_contain_text("CAUGHT:DispatchUnavailable")
    expect(page.locator('[data-step="manual_review"]')).to_have_class(re.compile("executed"))
    print("PASS workflow: gateway default and caught mock failure")

    # Change graph connections and branch values, then run actual WASM again.
    page.locator("#scenario").select_option("express")
    page.locator('[data-step="route"]').click()
    field = page.get_by_role("textbox", name="Branch 1 value (JSON)", exact=True)
    field.fill("false")
    field.press("Tab")
    page.get_by_role("button", name="Run workflow", exact=True).click()
    completed(page)
    expect(page.locator("#trace-content")).to_contain_text("GATEWAY:default")
    expect(page.locator('[data-step="manual_review"]')).to_have_class(re.compile("executed"))
    page.get_by_role("button", name="Compile ASL", exact=True).click()
    expect(page.locator("#result-state")).to_have_text("Compiled", timeout=20_000)
    with page.expect_download() as download:
        page.get_by_role("button", name="Download ASL", exact=True).click()
    asl = json.loads(pathlib.Path(download.value.path()).read_text())
    assert asl["States"]["route"]["Choices"][0]["BooleanEquals"] is False
    assert asl["States"]["fulfill"]["Type"] == "Parallel"
    print("PASS workflow: visual gateway edit changes actual Rust execution and ASL")

    # Create a workflow entirely via visual commands.
    page.get_by_role("button", name="+ New workflow", exact=True).click()
    expect(page.locator("#workflow-select")).to_contain_text("New workflow")
    page.get_by_role("combobox", name="Step type", exact=True).select_option("wait")
    page.get_by_role("button", name="+ Add step", exact=True).click()
    step_id = page.get_by_role("textbox", name="Step ID", exact=True)
    step_id.fill("delay")
    step_id.press("Tab")
    expect(page.locator('[data-step="delay"]')).to_be_visible()
    page.get_by_role("combobox", name="Next step", exact=True).select_option("end")
    page.get_by_role("button", name="Set as start", exact=True).click()
    page.get_by_role("button", name="Run workflow", exact=True).click()
    completed(page)
    expect(page.locator("#trace-content")).to_contain_text("delay")
    expect(page.locator("#trace-content")).to_contain_text("WAIT")
    expect(page.locator("#trace-count")).to_have_text("2")
    with page.expect_download() as download:
        page.get_by_role("button", name="Export project", exact=True).click()
    exported = json.loads(pathlib.Path(download.value.path()).read_text())
    assert exported["playground_layout"]["scopes"][0]["positions"] == layout
    assert exported["workflows"][-1]["start"] == "delay"
    assert any(s["id"] == "delay" and s["next"] == "end" for s in exported["workflows"][-1]["steps"])
    print("PASS workflow: visual creation, rename, connection, entry point, execution and project export")

    page.get_by_role("tab", name="Project JSON", exact=True).click()
    source = page.get_by_role("textbox", name="Project JSON", exact=True)
    project = json.loads(source.input_value())
    project["workflows"][-1]["start"] = "missing"
    source.fill(json.dumps(project))
    page.get_by_role("button", name="Validate", exact=True).click()
    expect(page.locator("#result-state")).to_have_text("Invalid model", timeout=20_000)
    expect(page.locator("#validation-content")).to_contain_text("WORKFLOW_INVALID")
    source.fill(json.dumps(exported))
    page.get_by_role("button", name="Apply & format JSON", exact=True).click()
    page.get_by_role("button", name="Edit project decisions", exact=True).click()
    expect(page).to_have_url(re.compile(r"index\.html$"))
    expect(page.locator("#engine-status-text")).to_have_text("WASM ready", timeout=40_000)
    expect(page.locator("#decision-select")).to_contain_text("Order routing")
    page.get_by_role("button", name="Open in workflows", exact=True).click()
    expect(page).to_have_url(re.compile(r"workflow\.html$"))
    expect(page.locator("#workflow-select")).to_contain_text("New workflow")
    page.locator("#workflow-select").select_option("1")
    expect(page.locator('[data-step="delay"]')).to_be_visible()
    page.locator("#file-input").set_input_files({"name":"workflow.json","mimeType":"application/json","buffer":json.dumps(exported).encode()})
    expect(page.locator("#workflow-select")).to_contain_text("New workflow")
    expect(page.locator('[data-step="classify"]')).to_have_attribute("transform", moved)
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Workflow mobile page overflow"
    expect(page.get_by_role("button", name="Run workflow", exact=True)).to_be_visible()
    print("PASS workflow: engine validation, local project transfer/import, responsive layout")

    page.set_viewport_size({"width":1440,"height":900})
    for example, title, scenarios in [
        ("credit","Credit application review",[("review","DECISION_OK","manual_review"),("routine","GATEWAY:default","record_assessment"),("identity_failure","CAUGHT:IdentityUnavailable","manual_review")]),
        ("fraud","Transaction risk triage",[("high","GATEWAY:branch[0]","investigate"),("routine","GATEWAY:default","record_routine"),("large","GATEWAY:branch[1]","investigate")]),
        ("document","Document approval",[("review","PARALLEL:2 branches","review_document"),("routine","GATEWAY:default","publish_document"),("archive_failure","CAUGHT:ArchiveUnavailable","record_exception")]),
    ]:
        page.locator("#example-select").select_option(example)
        expect(page.locator("#workflow-select")).to_contain_text(title)
        for scenario, reason, step in scenarios:
            page.locator("#scenario").select_option(scenario)
            page.get_by_role("button", name="Run workflow", exact=True).click()
            completed(page)
            expect(page.locator("#trace-content")).to_contain_text(reason)
            expect(page.locator(f'[data-step="{step}"]')).to_have_class(re.compile("executed|caught"))
        page.get_by_role("button", name="Compile ASL", exact=True).click()
        expect(page.locator("#result-state")).to_have_text("Compiled",timeout=20_000)
        print(f"PASS workflow example: {title}, three actual interpreter scenarios and ASL compilation")


def run(site):
    with tempfile.TemporaryDirectory() as tmp:
        # Simulates a GitHub Pages project site, not a root-domain deployment.
        root = pathlib.Path(tmp)
        (root / "ruleflow-wasm-oss").symlink_to(site.resolve(), target_is_directory=True)
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=tmp)
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        url = f"http://127.0.0.1:{server.server_port}/ruleflow-wasm-oss/"
        errors, external_requests = [], []
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch()
                context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
                page = context.new_page()
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.on("request", lambda request: external_requests.append(request.url) if not request.url.startswith(url) else None)
                page.goto(url, wait_until="networkidle")
                expect(page.locator("#engine-status-text")).to_have_text("WASM ready", timeout=40_000)
                validate_outputs(page, "EXPRESS", 12)
                expect(page.locator('[data-output="handling_days"]')).to_have_text("1")
                page.get_by_role("tab", name="Trace").click()
                expect(page.locator("#trace-content")).to_contain_text("RULE_MATCH:R2")
                expect(page.locator("#trace-content")).to_contain_text("EXPRESS")
                print("PASS: real WASM startup, initial execution, outputs, and node bindings")

                # An edited condition must change actual engine behavior.
                condition = page.get_by_role("textbox", name="Rule 1 condition 1 (weight_kg)", exact=True)
                condition.fill("> 1")
                expect(page.locator("#result-state")).to_have_text("Outdated")
                page.get_by_role("button", name="Run decision", exact=True).click()
                validate_outputs(page, "FREIGHT", 18)
                page.get_by_role("tab", name="Trace").click()
                expect(page.locator("#trace-content")).to_contain_text("RULE_MATCH:R1")
                page.get_by_role("textbox", name="Expression fee", exact=True).fill("99")
                page.get_by_role("button", name="Run decision", exact=True).click()
                validate_outputs(page, "FREIGHT", 99)
                print("PASS: visual condition + expression changes alter Rust evaluation")

                with page.expect_download() as result_download:
                    page.get_by_role("button", name="Download trace", exact=True).click()
                result_path = pathlib.Path(result_download.value.path())
                trace = json.loads(result_path.read_text())
                assert trace["outputs"]["shipping_fee"] == 99 and trace["trace"][0]["reason"] == "RULE_MATCH:R1"
                with page.expect_download() as model_download:
                    page.get_by_role("button", name="Export project", exact=True).click()
                exported = json.loads(pathlib.Path(model_download.value.path()).read_text())
                assert exported["decisions"][0]["nodes"][0]["rules"][0]["when"][0] == "> 1"
                print("PASS: trace and edited model export")

                page.get_by_role("button", name="Run tests", exact=True).click()
                expect(page.locator("#result-state")).to_have_text("Tests failed", timeout=20_000)
                expect(page.locator("#tests-content")).to_contain_text("FAIL")
                print("PASS: modified rules fail actual embedded regression cases")

                # JSON editing and real engine validation errors.
                page.get_by_role("tab", name="Project JSON", exact=True).click()
                source = page.get_by_role("textbox", name="Project JSON", exact=True)
                model = json.loads(source.input_value())
                model["model_version"] = "9.9.9"
                source.fill(json.dumps(model))
                page.get_by_role("button", name="Validate", exact=True).click()
                expect(page.locator("#result-state")).to_have_text("Invalid model", timeout=20_000)
                expect(page.locator("#validation-content")).to_contain_text("MODEL_VERSION_UNSUPPORTED")
                source.fill("{broken")
                page.get_by_role("button", name="Validate", exact=True).click()
                expect(page.locator("#result-state")).to_have_text("Input error")
                expect(page.locator("#notice")).to_contain_text("Invalid project JSON")
                print("PASS: model validation and malformed JSON error handling")

                page.on("dialog", lambda dialog: dialog.accept())
                page.get_by_role("button", name="Reset example", exact=True).click()
                expect(page.locator("#project-json")).to_have_value(re.compile(r'"model_version": "0\.1\.0"'))
                page.get_by_role("tab", name="Rule editor", exact=True).click()
                page.get_by_role("button", name="Run tests", exact=True).click()
                expect(page.locator("#result-state")).to_have_text("Tests passed", timeout=20_000)
                expect(page.locator("#tests-count")).to_have_text("4/4")
                page.locator("#scenario").select_option("2")
                page.get_by_role("button", name="Run decision", exact=True).click()
                validate_outputs(page, "FREIGHT", 18)
                print("PASS: reset, native fixture tests, multiple scenarios")

                # The second model is the engine's existing parity corpus.
                page.locator("#preset").select_option("loan")
                expect(page.locator("#decision-select")).to_contain_text("Loan eligibility")
                page.get_by_role("button", name="Run decision", exact=True).click()
                completed(page)
                expect(page.locator('[data-output="risk_tier"]')).to_have_text("LOW")
                expect(page.locator('[data-output="credit_limit"]')).to_have_text("24000")
                page.get_by_role("button", name="Run tests", exact=True).click()
                expect(page.locator("#result-state")).to_have_text("Tests passed", timeout=20_000)
                expect(page.locator("#tests-count")).to_have_text("4/4")
                print("PASS: existing loan parity fixture, four embedded cases")

                exported["model_version"] = "0.1.0"
                exported["decisions"][0]["name"] = "Imported regression project"
                page.locator("#file-input").set_input_files({"name": "synthetic.json", "mimeType": "application/json", "buffer": json.dumps(exported).encode()})
                expect(page.locator("#decision-select")).to_contain_text("Imported regression project")
                expect(page.locator("#preset")).to_have_value("imported")
                page.get_by_role("button", name="Run decision", exact=True).click()
                validate_outputs(page, "FREIGHT", 99)
                print("PASS: local file import and evaluation of edited project")

                page.set_viewport_size({"width": 390, "height": 844})
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Mobile viewport has horizontal page overflow"
                expect(page.get_by_role("button", name="Run decision", exact=True)).to_be_visible()
                print("PASS: mobile layout, no horizontal page overflow")
                workflow_checks(page, url)
                assert not external_requests, f"Unexpected external requests: {external_requests}"
                assert not errors, f"Browser errors: {errors}"
                print("PASS: all resources served from project subpath; no external requests")
                browser.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=pathlib.Path, default=pathlib.Path("dist"))
    args = parser.parse_args()
    run(args.site)
