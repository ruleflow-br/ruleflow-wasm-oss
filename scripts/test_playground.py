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
