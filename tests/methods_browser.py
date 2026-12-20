"""Run against npm run preview with the base URL as the first argument."""
import sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width in (1280, 390, 320):
        page = browser.new_page(viewport={"width": width, "height": 900},
                                reduced_motion="reduce" if width == 320 else "no-preference")
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(sys.argv[1] + "/?view=replay")
        expect(page.locator(".big").first).to_be_visible()
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        page.get_by_role("link", name="Behind the Cloud", exact=True).click()
        expect(page.locator(".guesses")).to_be_visible()
        page.get_by_label("Forecast to inspect").select_option("replay:2025-01-01")
        expect(page.locator(".methods [aria-live]:not(#stageInfo)")).to_contain_text("/1 correct")
        page.get_by_label("Austin grid cell").select_option("1")
        expect(page.locator(".hexlab th").first).to_have_text("Cell 2")
        page.get_by_label("Scoring period").select_option("2025")
        expect(page.locator("#results")).to_contain_text("0.07875")
        page.locator(".flowSteps button").last.click()
        expect(page.locator("#stageInfo")).to_contain_text("Corrections")
        page.get_by_label("Calibration model").select_option("0")
        page.get_by_label("Order categories by").select_option("first")
        page.locator(".chart311 button").click()
        expect(page.locator(".mixPair")).to_have_count(16)
        page.locator(".methods summary").first.click()
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        assert not errors, errors
        page.close()
    browser.close()

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width in (1280, 320):
        page = browser.new_page(viewport={"width": width, "height": 900})
        url = sys.argv[1] + "/behind-the-cloud#hybrid"
        page.goto(url)
        panel = page.locator("#hybrid")
        expect(panel).to_contain_text("0 of 90 days settled")
        expect(panel).to_be_in_viewport()
        expect(panel.locator("table")).to_have_count(0)
        fixture = dict(
            version="quiet-neural-v1", first="2026-12-21", last="2027-03-20",
            settled=1, pending=["2026-12-23"], missed=["2026-12-22"], asOf=1798400000,
            v1=dict(cellMAE=.5, quietMAE=.2, busyMAE=1.9, cityMAE=30, cityBias=-1),
            hybrid=dict(cellMAE=.49, quietMAE=.18, busyMAE=1.9, cityMAE=31, cityBias=2),
            daily=[dict(date="2026-12-21", cellMAE=[.5, .49], cityMAE=[30, 31])],
        )
        page.route("**/api/live?hybrid", lambda route: route.fulfill(json=fixture))
        page.route("**/api/live?hybrid", lambda route: route.fulfill(status=503), times=1)
        page.reload()
        panel.get_by_role("button", name="Retry").click()
        expect(panel).to_contain_text("1 of 90 days settled")
        expect(panel).to_contain_text("1 pending")
        expect(panel).to_contain_text("1 missed")
        expect(panel).to_contain_text("-2.00%")
        expect(panel).to_contain_text("+3.33%")
        panel.locator("summary").click()
        expect(panel.get_by_text("2026-12-21", exact=True)).to_be_visible()
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        page.close()
    browser.close()
