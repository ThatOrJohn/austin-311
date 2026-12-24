"""311 Wrapped pages on phones and desktops. Run while the preview is up."""

import sys
from concurrent.futures import ThreadPoolExecutor

from playwright.sync_api import sync_playwright

SITE = sys.argv[1]
PATHS = ["/wrapped/", "/wrapped/west-austin-neighborhood-group/", "/wrapped/franklin-park/", "/wrapped/chestnut/"]


def check(view):
    width, theme = view
    with sync_playwright() as p:
        b = p.chromium.launch()
        context = b.new_context(viewport={"width": width, "height": 900}, color_scheme=theme)
        context.grant_permissions(["clipboard-read", "clipboard-write"], origin=SITE)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for path in PATHS:
            page.goto(SITE + path, wait_until="load")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (path, width)
            assert page.evaluate("""() => { const b = document.querySelector('.card').getBoundingClientRect();
                return [...document.querySelectorAll('.card p, .card dd')].every(e => {
                    const r = e.getBoundingClientRect(); return r.right <= b.right && r.bottom <= b.bottom }) }"""), (path, width)
            image = page.locator('meta[property="og:image"]').get_attribute("content")
            local = SITE + image[image.index("/wrapped/"):]
            response = context.request.get(local)
            assert response.ok and response.headers["content-type"] == "image/png", image
            assert page.locator(".actions a").get_attribute("href") in image
            if len(sys.argv) > 2:
                page.screenshot(path=f"{sys.argv[2]}/wrapped-{path.split('/')[2] or 'austin'}-{width}-{theme}.png", full_page=path != "/wrapped/")
        page.evaluate("Object.defineProperty(navigator, 'share', { value: undefined })")
        page.get_by_role("button", name="Share this page").click()
        page.get_by_text("Link copied").wait_for()
        assert page.evaluate("navigator.clipboard.readText()").endswith("/wrapped/chestnut/")
        assert "Central East Austin uses the same hexagon" in page.locator("main").inner_text()
        page.goto(SITE + "/n/chestnut/")
        page.get_by_role("link", name="See its 311 Wrapped 2026").click()
        page.wait_for_url("**/wrapped/chestnut/")
        assert not errors, errors
        b.close()


with ThreadPoolExecutor(3) as pool:
    list(pool.map(check, [(1280, "light"), (390, "dark"), (320, "light")]))
print("Wrapped passed")
