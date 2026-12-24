from playwright.sync_api import sync_playwright
import sys

with sync_playwright() as p:
    b = p.chromium.launch()
    for w in [1280, 390]:
        page = b.new_page(viewport={"width": w, "height": 940})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(sys.argv[1] + "/?view=replay", wait_until="domcontentloaded")
        page.wait_for_selector(".big", timeout=16000)
        assert page.locator(".accuracy strong").all_text_contents() == ["27%", "0.49"]
        assert "2026 simulation" in page.locator(".accuracy").text_content()
        page.get_by_label("Theme").select_option("light")
        for option in page.locator(".theme option").all():
            assert option.evaluate(
                """el => {
                    const style = getComputedStyle(el);
                    return style.color === 'rgb(23, 46, 41)' &&
                           style.backgroundColor === 'rgb(255, 253, 245)';
                }"""
            )
        page.wait_for_timeout(1700)
        page.screenshot(path=f"/tmp/austin{w}.png")
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        total = page.locator(".daily-total strong")
        assert total.inner_text().isdigit()
        assert "Likely range 176–253 · 80% prediction interval" in page.locator(".daily-total").inner_text()
        assert page.locator(".drift tbody th").all_text_contents() == ["7", "30", "90"]
        assert page.locator(".tiles [aria-current=date]").get_attribute("data-date") == "2026-12-18"
        assert "Fri, Dec 18, 2026" in page.locator(".daily-total").inner_text()
        radar = page.locator(".viewport").bounding_box()
        assert radar["y"] + 120 <= (844 if w == 390 else 768)
        opacity = page.get_by_role("slider", name="Honeycomb opacity")
        assert opacity.input_value() == "42"
        cell = page.locator(".selected-cell")
        opacity.press("Home")
        assert cell.evaluate("el => getComputedStyle(el).fillOpacity") == "0"
        page.get_by_text("vs. usual").click()
        assert cell.evaluate("el => getComputedStyle(el).fillOpacity") == "0"
        opacity.press("End")
        assert cell.evaluate("el => getComputedStyle(el).fillOpacity") == "1"
        opacity.fill("65")
        if w == 1280:
            radar = page.locator(".map.leaflet-container")
            radar.evaluate("el => el.scrollIntoView({block: 'center'})")
            page.wait_for_timeout(600)
            for edge in ("top", "bottom", "top"):
                x, y = radar.evaluate("""(el, edge) => {
                    const box = el.getBoundingClientRect();
                    for (let dy = 25; dy < 100; dy += 5) {
                        const y = edge === 'top' ? box.top + dy : box.bottom - dy;
                        for (let x = box.left + 50; x < box.right - 50; x += 10)
                            if (document.elementFromPoint(x,y)?.matches('.hex')) return [x,y];
                    }
                }""", edge)
                page.mouse.click(x, y)
                tip = radar.locator(".radar-tip:visible")
                tip.wait_for(timeout=2000)
                assert "vs. usual" in tip.inner_text()
                assert tip.evaluate("""el => {
                    const t = el.getBoundingClientRect(), m = el.closest('.map').getBoundingClientRect();
                    return t.top >= m.top && t.bottom <= m.bottom &&
                           t.left >= m.left && t.right <= m.right;
                }""")
                page.mouse.down()
                page.mouse.move(x + 25, y + (45 if edge == "top" else -45), steps=8)
                page.mouse.up()
                page.wait_for_timeout(400)
                assert tip.count() <= 1
        with page.expect_download(timeout=5000) as card:
            page.get_by_role("button", name="Share forecast").click()
        assert card.value.suggested_filename.endswith(".png")
        page.get_by_label("Your guess").select_option(label="Potholes")
        page.get_by_text("Lock in & reveal").click()
        page.wait_for_selector(".bet")
        assert page.locator(".bet").count() == 3
        page.get_by_role("button", name="See all").click()
        assert page.locator(".bet").count() == 16
        page.get_by_role("button", name="Show top 3").click()
        for label in ("Busier than usual", "Quieter than usual", "Busiest area"):
            button = page.get_by_role("button", name=label)
            button.click()
            assert button.get_attribute("aria-current") == "location"
            expected, usual = page.locator(".twins b").all_text_contents()[:2]
            assert expected + " expected" in button.inner_text()
            assert usual + " usual" in button.inner_text()
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        archive = page.locator(".archive")
        assert archive.locator("[data-date]").count() == 40
        archive.get_by_text("Show earlier dates", exact=False).click()
        assert archive.locator("[data-date]").count() == 140
        earlier = archive.locator("[data-date]").last
        earlier_date = earlier.get_attribute("data-date")
        earlier.click()
        page.wait_for_url("**date=" + earlier_date)
        page.locator(".trend span").first.wait_for()
        page.get_by_label("Previous day").click()
        page.get_by_label("Your guess").wait_for()
        assert opacity.input_value() == "65"
        page.get_by_text("Live forecasts", exact=True).click()
        page.wait_for_timeout(300)
        print(page.locator("main").inner_text()[:250], errors)
        assert not errors
        page.close()
    page = b.new_page()
    page.route(
        "**/api/live",
        lambda route: route.fulfill(
            json={"sync": 1650000000, "water": 1650000000, "days": [], "scores": []}
        ),
    )
    page.goto(sys.argv[1] + "/?view=live")
    page.get_by_text("Stale feed", exact=False).wait_for()
    page.get_by_text("Waiting for the first live forecast").wait_for()
    assert "Live accuracy will appear" in page.locator(".accuracy").inner_text()
    print("Stale and empty states passed")

    settled, pending = [
        page.request.get(sys.argv[1] + "/replay/" + d + ".json").json()
        for d in ("2026-12-17", "2026-12-18")
    ]
    for key in ("actual", "at", "counts", "actualTypes"):
        pending.pop(key)
    cell = max(range(len(settled["counts"]) - 1), key=settled["counts"].__getitem__)
    index = page.request.get(sys.argv[1] + "/replay/index.json").json()
    page.route("**/api/live", lambda route: route.fulfill(json={
        "sync": pending["issued"], "water": pending["cutoff"],
        "days": [settled, pending], "scores": [],
    }))
    page.goto(sys.argv[1] + "/?view=live&cell=" + index["cells"][cell][3])
    panel = page.locator("aside .area-types")
    panel.wait_for()
    assert "predicted report types" in panel.inner_text().lower()
    page.get_by_label("Previous day").click()
    panel.locator("table").wait_for()
    assert panel.locator("thead th").all_text_contents() == ["Category", "Predicted", "Actual"]
    for category, count in settled["actualTypes"][cell]:
        row = panel.get_by_role("rowheader", name=index["cats"][category], exact=True)
        assert f"({count})" in row.locator("..").inner_text()
    page.get_by_label("Next day").click()
    panel.locator("ol").wait_for()
    assert not panel.locator("table").count()
    print("Live pending and settled comparisons passed")

    mobile = b.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True
    )
    mobile.goto(sys.argv[1] + "/?view=replay", wait_until="domcontentloaded")
    mobile.get_by_label("Theme").select_option("dark")
    mobile.reload(wait_until="domcontentloaded")
    mobile.wait_for_selector(".big")
    assert mobile.get_by_label("Theme").input_value() == "dark"
    session = mobile.context.new_cdp_session(mobile)
    # Start gestures on the map itself, wherever the layout puts it.
    start = round(mobile.locator(".viewport").bounding_box()["y"]) + 110

    def swipe(xs):
        for step in range(11):
            session.send(
                "Input.dispatchTouchEvent",
                {
                    "type": "touchMove" if step else "touchStart",
                    "touchPoints": [{"x": x, "y": start - 10 * step} for x in xs],
                },
            )
            mobile.wait_for_timeout(25)
        session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        mobile.wait_for_timeout(600)

    def hex_top():
        selected = mobile.locator(".leaflet-interactive[stroke-width='4']")
        return selected.bounding_box()["y"] + mobile.evaluate("scrollY")

    top = hex_top()
    swipe([175])
    assert mobile.evaluate("scrollY") > 50
    assert abs(hex_top() - top) < 3
    mobile.evaluate("scrollTo(0,0)")
    swipe([150, 230])
    assert mobile.evaluate("scrollY") == 0
    assert hex_top() < top - 50
    map_top = round(mobile.locator(".viewport").bounding_box()["y"])
    # Tap the strip of map visible above the fold.
    mobile.touchscreen.tap(255, min(map_top + 140, 844 - 50))
    mobile.wait_for_function("localStorage.getItem('cell') !== null")
    preview = mobile.locator(".forecast-preview")
    preview.wait_for()
    types = mobile.locator("aside .area-types").inner_text()
    assert types in preview.locator(".area-types").inner_text()
    assert preview.locator("b").inner_text() == mobile.locator(".big").inner_text()
    assert preview.locator("strong").inner_text() == mobile.locator("aside h2").inner_text()
    assert mobile.evaluate("scrollY") == 0
    actual = preview.locator(".preview-actual")
    count = mobile.locator(".twins div:last-child b").inner_text()
    assert actual.inner_text().startswith(f"Actual: {count} report")
    mobile.screenshot(path="/tmp/austin-touch.png")
    assert preview.bounding_box()["y"] + preview.bounding_box()["height"] <= 844
    mobile.get_by_label("Close area forecast").tap()
    mobile.locator(".viewport").evaluate("el => el.scrollIntoView({block:'center'})")
    map_top = round(mobile.locator(".viewport").bounding_box()["y"])
    mobile.touchscreen.tap(140, map_top + 60)
    assert preview.bounding_box()["y"] > map_top + 60
    types = mobile.locator("aside .area-types").inner_text()
    assert types in preview.locator(".area-types").inner_text()
    assert preview.locator("b").inner_text() == mobile.locator(".big").inner_text()
    mobile.get_by_label("Close area forecast").tap()
    assert not preview.is_visible()
    mobile.set_viewport_size({"width": 390, "height": 568})
    mobile.locator(".viewport").evaluate("el => el.scrollIntoView({block:'center'})")
    map_top = round(mobile.locator(".viewport").bounding_box()["y"])
    before = mobile.evaluate("scrollY")
    mobile.touchscreen.tap(110, map_top + 40)
    preview.wait_for()
    box = preview.bounding_box()
    assert box["y"] + box["height"] <= 568
    assert mobile.evaluate("scrollY") == before
    def mock_counts(route):
        response = route.fetch()
        row = response.json()
        row["typeShares"] = [[[5, 0.52], [3, 0.21], [13, 0.12]]] * len(row["maps"][3])
        row["actualTypes"] = [[[1, 1]] if count else [] for _ in row["maps"][3]]
        if count is None:
            row.pop("counts", None)
        else:
            row["counts"] = [count] * len(row["maps"][3])
        route.fulfill(response=response, json=row)

    mobile.route("**/replay/20*.json", mock_counts)
    for count in (0, 1, None):
        mobile.reload(wait_until="domcontentloaded")
        mobile.wait_for_selector(".selected-cell")
        mobile.locator(".viewport").evaluate("el => el.scrollIntoView({block:'center'})")
        mobile.touchscreen.tap(110, map_top + 40)
        preview.wait_for(timeout=5000)
        assert preview.locator(".area-types em").all_text_contents() == ["52%", "21%", "12%"]
        assert "Potholes" in mobile.locator("aside .area-types").inner_text()
        if count == 1:
            assert preview.locator("tbody tr").last.locator("td").all_text_contents() == ["—", "100% (1)"]
        elif count == 0:
            assert "No reports here" in preview.inner_text()
        box = preview.bounding_box()
        assert box["y"] >= 0 and box["y"] + box["height"] <= 568
        if count is None:
            assert actual.count() == 0
        else:
            noun = "report" if count == 1 else "reports"
            assert actual.inner_text() == f"Actual: {count} {noun}"
    print("Theme persistence, mobile gestures and actual counts passed")
