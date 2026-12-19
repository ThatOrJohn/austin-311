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
        page.wait_for_timeout(1700)
        page.screenshot(path=f"/tmp/austin{w}.png")
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        with page.expect_download(timeout=5000) as card:
            page.get_by_text("Share forecast", exact=False).first.click()
        assert card.value.suggested_filename.endswith(".png")
        page.get_by_label("Your guess").select_option(label="Potholes")
        page.get_by_text("Lock in & reveal").click()
        page.wait_for_selector(".bet")
        page.get_by_text("Quiet area ↑").click()
        page.get_by_label("Previous day").click()
        page.wait_for_selector("select")
        page.get_by_text("Live calls", exact=True).click()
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
    page.get_by_text("Awaiting the first recorded call").wait_for()
    print("Stale and empty states passed")
