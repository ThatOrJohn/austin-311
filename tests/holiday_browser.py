"""Holiday bet card against mocked live calls. Run while the preview is up."""

import sys
from datetime import datetime, timezone

from playwright.sync_api import sync_playwright

VERSION = "holiday-gfs-v1"

with sync_playwright() as p:
    b = p.chromium.launch()
    base = b.new_page().request.get(sys.argv[1] + "/replay/2026-12-18.json").json()

    def call(d, current, rival, actual=None):
        r = {k: v for k, v in base.items() if k not in ("actual", "at", "counts", "actualTypes")}
        size = len(base["counts"])
        spread = lambda total: [total / size] * size
        r.update(date=d, version="v1", maps=[*base["maps"][:3], spread(current)])
        if rival is not None:
            r["challenger"] = {"version": VERSION, "maps": [base["maps"][2], spread(rival)]}
        if actual is not None:
            r.update(actual=base["actual"], at=base["at"], actualTypes=[[] for _ in range(size)],
                     counts=[actual] + [0] * (size - 1))
        return r

    def view(width, now, days, theme="light"):
        page = b.new_page(viewport={"width": width, "height": 900})
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        page.clock.set_fixed_time(datetime.fromisoformat(now).replace(tzinfo=timezone.utc))
        page.route("**/api/live", lambda route: route.fulfill(json={
            "sync": 1798020810, "water": 1797947829, "issueHour": 20, "allowHours": 72,
            "days": days, "scores": [], "missed": []}))
        page.goto(sys.argv[1] + "/?view=live", wait_until="domcontentloaded")
        page.get_by_label("Theme").select_option(theme)
        page.locator("#record").wait_for()
        return page

    today = call("2026-12-23", 219, 220)
    for width, theme in ((1280, "light"), (390, "dark"), (320, "light")):
        page = view(width, "2026-12-23T18:00:00", [today], theme)
        card = page.locator(".holiday-bet")
        assert card.locator("tbody tr").count() == 4
        assert "Forecast due Dec 23, 8 PM hour" in card.inner_text()
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        assert not page.errors, page.errors
        page.close()

        page = view(width, "2026-12-30T18:00:00", [
            today, call("2026-12-24", 215, 180, 170), call("2026-12-25", 208, 58)], theme)
        card = page.locator(".holiday-bet")
        rows = card.locator("tbody tr")
        cells = lambda i: [" ".join(t.split()) for t in rows.nth(i).locator("td").all_inner_texts()]
        assert cells(0) == ["215", "180 Closer", "170"], cells(0)
        assert cells(1) == ["208", "58", "Pending"], cells(1)
        assert cells(2) == ["—", "—", "—"], cells(2)
        assert "current map 0, holidays + weather 1" in card.inner_text()
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        assert card.evaluate("e => [...e.querySelectorAll('th,td')].every(c => c.scrollWidth <= c.clientWidth + 1)")
        if len(sys.argv) > 2:
            card.screenshot(path=f"{sys.argv[2]}/bet-{width}-{theme}.png")
        card.get_by_role("button", name="Christmas Day").click()
        page.wait_for_url("**date=2026-12-25")
        page.wait_for_function("scrollY === 0")
        assert not page.errors, page.errors
        page.close()

    page = view(390, "2027-01-20T18:00:00", [today])
    assert not page.locator(".holiday-bet").count()
    page = view(390, "2026-12-26T18:00:00", [call("2026-12-25", 208, None, 46)])
    row = page.locator(".holiday-bet tbody tr").nth(1)
    assert row.locator("td").all_inner_texts() == ["208", "Missed", "46"]
    b.close()
print("Holiday bet passed")
