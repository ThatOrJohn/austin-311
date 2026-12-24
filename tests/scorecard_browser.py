"""Homepage scorecard in replay and against mocked live calls. Run while the preview is up."""

import sys

from playwright.sync_api import sync_playwright

ROOT = sys.argv[1]
RESULTS = ("actual", "at", "counts", "actualTypes")

with sync_playwright() as p:
    b = p.chromium.launch()
    api = b.new_page().request
    calls = [api.get(f"{ROOT}/replay/2026-12-{d}.json").json() for d in range(10, 19)]
    pending = {k: v for k, v in calls[-1].items() if k not in RESULTS}
    total = lambda r: sum(r["counts"])
    said = lambda r: round(sum(r["maps"][3]))

    def view(query, width=1280, days=()):
        page = b.new_page(viewport={"width": width, "height": 900})
        page.set_default_timeout(10000)
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        page.route("**/api/live", lambda route: route.fulfill(json={
            "sync": pending["issued"], "water": pending["cutoff"], "allowHours": 72,
            "days": list(days), "scores": []}))
        page.goto(ROOT + query, wait_until="domcontentloaded")
        page.locator(".scorecard").wait_for()
        return page

    def done(page):
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        assert not page.errors, page.errors
        page.close()

    for width in (1280, 390, 320):
        # Replay: the chosen day is always scored.
        page = view("/?view=replay&date=2026-12-17", width)
        card = page.locator(".scorecard")
        r = calls[7]
        assert card.locator(".verdict b").all_inner_texts() == [
            str(said(r)), str(total(r)), str(abs(said(r) - total(r)))]
        assert "Simulated forecast" in card.inner_text()
        assert sum(map(int, card.locator(".types b").all_inner_texts())) == total(r)
        assert "352 days of 2026 simulations" in card.inner_text()
        bars = card.locator(".days button")
        assert bars.count() == 14
        assert "Dec 17" in card.locator(".readout").inner_text()
        # One tab stop. Arrow keys move the readout and stop at the ends.
        assert card.locator(".days button[tabindex='0']").count() == 1
        bars.last.focus()
        page.keyboard.press("ArrowRight")
        page.keyboard.press("ArrowLeft")
        assert "Dec 16" in card.locator(".readout").inner_text()
        card.get_by_text("See these numbers in a table").click()
        assert card.locator("tbody tr").count() == 14
        done(page)

        # One live result: score it, and label the chart as simulated.
        page = view("/?view=live", width, [calls[7], pending])
        card = page.locator(".scorecard")
        assert "isn’t scored yet" in card.inner_text()
        assert "Live forecast" in card.locator(".when").inner_text()
        assert "Practice run" in card.inner_text()
        assert "These are simulations" in card.inner_text()
        hero = page.locator(".daily-total")
        assert f"We said {said(r)}, Austin filed {total(r)}" in hero.inner_text()
        hero.get_by_role("link", name="Last scored day").click()
        assert card.evaluate("e => Math.abs(e.getBoundingClientRect().top) < 24")
        done(page)

    # Enough live results: chart them instead, and keep the simulated average labeled.
    page = view("/?view=live", days=[*calls[:8], pending])
    card = page.locator(".scorecard")
    assert "Practice run" not in card.inner_text()
    assert "Live forecasts, Dec 10 – 17, 2026" in card.inner_text()
    assert card.locator(".days button").count() == 8
    assert "of 2026 simulations" in card.inner_text()
    done(page)

    # No live results yet.
    page = view("/?view=live", days=[pending])
    card = page.locator(".scorecard")
    assert not card.locator(".verdict").count()
    assert "Practice run" in card.inner_text()
    assert "Last scored day" not in page.locator(".daily-total").inner_text()
    done(page)
    b.close()
print("Scorecard passed")
