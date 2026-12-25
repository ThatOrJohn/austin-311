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
        expect(panel.locator(".maeEmpty")).to_be_visible()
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
        expect(panel.locator(".maePlot i")).to_have_count(2)
        fixture.update(settled=3, daily=[
            dict(date="2026-12-25", cellMAE=[.6, .54], cityMAE=[30, 30], quietCells=0, quietAbsError=[0, 0]),
            dict(date="2026-12-21", cellMAE=[.5, .49], cityMAE=[15, 20], quietCells=100, quietAbsError=[30, 27]),
            dict(date="2026-12-24", cellMAE=[.4, .44], cityMAE=[45, 43], quietCells=200, quietAbsError=[30, 27]),
        ])
        page.reload()
        readout = panel.locator(".maeReadout")
        expect(readout).to_contain_text("Hybrid 0.49000")
        expect(readout).to_contain_text("v1 0.50000")
        expect(panel.locator(".maePlot polyline")).to_have_count(2)
        picker = panel.get_by_label("MAE through")
        expect(picker.locator("option")).to_have_count(3)
        picker.select_option("2026-12-24")
        expect(readout).to_contain_text("v1 0.45000")
        expect(readout).to_contain_text("Hybrid 0.46500")
        expect(readout).to_contain_text("+3.33%")
        for name, base, candidate in [
            ("Quiet cells", "0.20000", "0.18000"),
            ("Citywide totals", "30.00", "31.50"),
            ("All cells", "0.45000", "0.46500"),
        ]:
            toggle = panel.get_by_role("button", name=name, exact=True)
            toggle.click()
            expect(toggle).to_have_attribute("aria-pressed", "true")
            expect(picker).to_have_value("2026-12-24")
            expect(readout).to_contain_text("v1 " + base)
            expect(readout).to_contain_text("Hybrid " + candidate)
            assert page.evaluate("document.body.scrollWidth <= innerWidth")
        panel.locator(".maePlot svg").click()
        expect(picker).to_have_value("2026-12-25")
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        rolling = panel.get_by_role("button", name="7-day rolling")
        rolling.click()
        expect(readout).to_contain_text("3 of 7 days settled")
        fixture["daily"].append(dict(date="2026-12-28", cellMAE=[.8, .64],
                                     cityMAE=[15, 17], quietCells=100, quietAbsError=[9, 6]))
        fixture["settled"] = 4
        page.reload()
        rolling.click()
        expect(readout).to_contain_text("3 of 7 days settled")
        expect(readout).to_contain_text("v1 0.60000")
        expect(readout).to_contain_text("Hybrid 0.54000")
        panel.get_by_role("button", name="Quiet cells").click()
        expect(readout).to_contain_text("v1 0.13000")
        expect(readout).to_contain_text("Hybrid 0.11000")
        panel.get_by_role("button", name="Citywide totals").click()
        expect(readout).to_contain_text("v1 30.00")
        expect(readout).to_contain_text("Hybrid 30.00")
        picker.select_option("2026-12-24")
        panel.get_by_role("button", name="Cumulative").click()
        expect(picker).to_have_value("2026-12-24")
        expect(readout).to_contain_text("Hybrid 31.50")
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        page.close()
    browser.close()

# The two model animations. A fake clock steps through them quickly.
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for calm in (False, True):
        page = browser.new_page(viewport={"width": 390, "height": 900},
                                reduced_motion="reduce" if calm else "no-preference")
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.clock.install()
        page.goto(sys.argv[1] + "/behind-the-cloud?view=replay&date=2025-01-01")
        for n, last in enumerate(("Odds", "Hybrid")):
            figure = page.locator(".explainer").nth(n)
            canvas = figure.locator("canvas")
            button = figure.locator("figcaption button")
            now = figure.locator("[aria-current=step]")
            pixels = lambda: canvas.evaluate("c => c.toDataURL()")
            canvas.evaluate("c => c.scrollIntoView({block: 'center'})")
            if calm:
                # Stills only, and nothing moves until someone presses Play.
                page.clock.run_for(1000)
                expect(button).to_have_text("Play")
                first = pixels()
                figure.get_by_role("button", name=last).click()
                still = pixels()
                assert still != first
                page.clock.run_for(1000)
                assert pixels() == still
                button.click()
                expect(button).to_have_text("Pause")
            else:
                expect(button).to_have_text("Pause")
                page.clock.run_for(5000)
                expect(now).not_to_have_text("Usual")
                button.click()
                expect(button).to_have_text("Play")
                paused = pixels()
                page.clock.run_for(1000)
                assert pixels() == paused
                page.evaluate("document.documentElement.dataset.theme = 'dark'")
                page.wait_for_function("([c, old]) => c.toDataURL() !== old",
                                       arg=[canvas.element_handle(), paused])
                page.evaluate("document.documentElement.dataset.theme = 'light'")
                figure.get_by_role("button", name=last).click()
            page.clock.run_for(5000)
            expect(button).to_have_text("Replay")
            expect(now).to_have_text(last)
            expect(figure.locator("li.now")).to_have_count(1)
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        assert not errors, errors
        page.close()
    browser.close()
