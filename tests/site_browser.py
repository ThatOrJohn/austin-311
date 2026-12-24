"""Shared navigation, neighborhood lookup and date changes. Run while the preview is up."""

import sys
from concurrent.futures import ThreadPoolExecutor

from playwright.sync_api import expect, sync_playwright

ROOT = sys.argv[1]
PAGES = {
    "/?view=replay": "Forecast",
    "/n/": "Neighborhoods",
    "/n/hyde-park/": "Neighborhoods",
    "/wrapped/": "Wrapped",
    "/behind-the-cloud": "Behind the Cloud",
}


def session(run):
    with sync_playwright() as p:
        b = p.chromium.launch()
        run(b)
        b.close()


def open_page(b, path, **options):
    context = b.new_context(**{"viewport": {"width": 1280, "height": 900}, **options})
    page = context.new_page()
    page.set_default_timeout(10000)
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.goto(ROOT + path, wait_until="domcontentloaded")
    return page


def navigation(b):
    for width in (1280, 390, 320):
        page = open_page(b, "/", viewport={"width": width, "height": 800})
        page.evaluate("localStorage.setItem('theme', 'dark')")
        for path, name in PAGES.items():
            page.goto(ROOT + path, wait_until="domcontentloaded")
            page.locator("#main :is(h1, .selected-cell)").first.wait_for()
            # The saved theme applies on every page, including the static ones.
            assert page.evaluate("getComputedStyle(document.documentElement).colorScheme") == "dark", path
            expect(page.locator(".site-footer")).to_contain_text("Is a tree actually blocking your sidewalk?")
            here = page.get_by_role("navigation", name="Site").locator("[aria-current=page]")
            expect(here).to_have_text(name)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (path, width)
            page.keyboard.press("Tab")
            skip = page.get_by_role("link", name="Skip to main content")
            expect(skip).to_be_focused()
            skip.press("Enter")
            expect(page.locator("#main")).to_be_focused()
        assert not page.errors, page.errors


def lookup(b):
    page = open_page(b, "/?view=replay", permissions=["geolocation"],
                     geolocation={"latitude": 30.3045, "longitude": -97.7297})
    expect(page.locator(".why")).to_contain_text("Why? Uh, hey look, a tree is blocking the sidewalk.")
    heading = page.locator("aside h2")
    finder = page.get_by_label("Find your neighborhood")
    expect(finder.locator("optgroup[label=Neighborhoods] option")).to_have_count(65)
    finder.select_option(label="Hyde Park")
    expect(heading).to_have_text("Hyde Park")
    link = page.locator(".covers a").first
    assert page.request.get(ROOT + link.get_attribute("href")).ok
    # Two neighborhoods can share a hexagon. The heading keeps the one picked.
    finder.select_option(label="Bouldin Creek")
    expect(heading).to_have_text("Bouldin Creek")

    status = page.locator(".found")
    page.get_by_role("button", name="Near me").click()
    expect(page.locator(".covers")).to_contain_text("Hyde Park")
    expect(status).to_have_text("")
    assert not page.errors, page.errors

    # A new visitor in Dallas, since browsers may reuse a recent position.
    page = open_page(b, "/?view=replay", permissions=["geolocation"],
                     geolocation={"latitude": 32.78, "longitude": -96.8})
    before = page.locator("aside h2").inner_text()
    page.get_by_role("button", name="Near me").click()
    expect(page.locator(".found")).to_contain_text("outside the forecast area")
    assert page.locator("aside h2").inner_text() == before

    page = open_page(b, "/?view=replay", viewport={"width": 390, "height": 844})
    page.get_by_role("button", name="Near me").click()
    expect(page.locator(".found")).to_contain_text("Couldn’t get your location")
    page.get_by_label("Find your neighborhood").select_option(label="Mueller")
    expect(page.locator("aside h2")).to_be_in_viewport()


def dates(b):
    # A link to a day never shows another day first.
    page = b.new_page()
    page.add_init_script("""window.shown = new Set();
        new MutationObserver(() => {
            const day = document.querySelector(".daily-total")?.innerText.match(/\\w{3} \\d+, \\d{4}/);
            if (day) shown.add(day[0]);
        }).observe(document, {childList: true, subtree: true, characterData: true})""")
    page.goto(ROOT + "/?view=replay&date=2026-12-10", wait_until="domcontentloaded")
    page.locator(".selected-cell").wait_for()
    assert page.evaluate("[...shown]") == ["Dec 10, 2026"]

    page = open_page(b, "/?view=replay")
    page.locator(".selected-cell").wait_for()
    page.evaluate("document.querySelector('.map').dataset.same = 'yes'")
    page.get_by_text("vs. usual").click()
    tile = page.locator(".tiles [aria-current=date]")
    page.get_by_label("Previous day").click()
    expect(tile).to_have_attribute("data-date", "2026-12-17")
    expect(page.locator(".daily-total")).to_contain_text("Thu, Dec 17, 2026")
    # The map restyles in place and keeps the chosen colors.
    assert page.locator(".map[data-same=yes]").count() == 1
    expect(page.get_by_text("vs. usual")).to_have_attribute("aria-pressed", "true")
    page.get_by_label("Forecast date").fill("2025-07-04")
    page.wait_for_url("**date=2025-07-04")
    expect(page.locator(".daily-total")).to_contain_text("Fri, Jul 4, 2025")
    expect(tile).to_have_attribute("data-date", "2025-07-04")
    assert page.locator(".tiles button").count() == 7

    # A failed load keeps the last forecast on screen and offers another try.
    page.route("**/replay/2025-07-03.json", lambda route: route.abort(), times=1)
    page.get_by_label("Previous day").click()
    alert = page.get_by_role("alert")
    expect(alert).to_contain_text("Couldn’t load Thu, Jul 3, 2025")
    expect(page.locator(".daily-total")).to_contain_text("Fri, Jul 4, 2025")
    expect(page.get_by_role("button", name="Share forecast")).to_be_disabled()
    alert.get_by_role("button").click()
    expect(page.locator(".daily-total")).to_contain_text("Thu, Jul 3, 2025")
    expect(alert).to_have_count(0)
    assert not page.errors, page.errors


def tiles(b):
    # Seven days fit side by side without breaking a number or a label.
    page = open_page(b, "/?view=replay")
    page.locator(".selected-cell").wait_for()
    for width in (1440, 1101, 1001, 820, 390, 320):
        page.set_viewport_size({"width": width, "height": 800})
        broken = page.locator(".tiles button").evaluate_all("""tiles => tiles.flatMap(t => {
            const box = t.getBoundingClientRect(), broken = [];
            const walk = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
            for (let n; n = walk.nextNode();) {
                // Labels for screen readers are clipped to a pixel.
                if (!n.data.trim() || n.parentElement.offsetWidth < 2) continue;
                const text = document.createRange();
                text.selectNodeContents(n);
                const r = text.getBoundingClientRect();
                if (r.left < box.left || r.right > box.right || text.getClientRects().length > 1)
                    broken.push(n.data);
            }
            return broken;
        })""")
        assert not broken, (width, broken)


def neighborhoods(b):
    page = open_page(b, "/n/")
    rows = page.locator(".hoods li:visible")
    assert rows.count() == 65
    box = page.get_by_label("Neighborhood", exact=True)
    box.fill("hyde  PARK")
    expect(rows).to_have_count(1)
    expect(page.locator("#shown")).to_have_text("1 neighborhood")
    box.fill("Dallas")
    expect(page.locator("#shown")).to_contain_text("No planning area by that name")
    box.fill("")
    page.get_by_role("button", name="Busiest first").click()
    rates = list(map(float, rows.locator("b").all_inner_texts()))
    assert rates == sorted(rates, reverse=True)
    page.get_by_role("button", name="Busiest first").click()
    expect(rows.first).to_contain_text("Allandale")
    assert not page.errors, page.errors


with ThreadPoolExecutor(4) as pool:
    list(pool.map(session, [navigation, lookup, dates, tiles, neighborhoods]))
print("Navigation, lookup and dates passed")
