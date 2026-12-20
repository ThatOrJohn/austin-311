"""Play a full daily game and check local radar preferences."""
import sys
from playwright.sync_api import sync_playwright, expect

url = sys.argv[1]
with sync_playwright() as p:
    browser = p.chromium.launch()
    for width in (390, 1280):
        page = browser.new_page(viewport={"width": width, "height": 844})
        page.set_default_timeout(16000)
        page.goto(url + "/?view=replay&game=rumble", wait_until="domcontentloaded")
        dialog = page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        score = 0
        for i in range(5):
            buttons = dialog.locator(".match button")
            buttons.first.click()
            counts = list(map(int, buttons.locator("strong").all_text_contents()))
            assert counts[0] != counts[1]
            score += counts[0] > counts[1]
            expect(buttons.first).to_be_disabled()
            assert dialog.evaluate("el=>el.scrollWidth <= el.clientWidth")
            dialog.locator(".go").click()
            if i == 1:
                page.reload(wait_until="domcontentloaded")
                page.locator(".rumble").click()
                expect(dialog.locator(".dots [data-hit]")).to_have_count(2)
        expect(dialog.locator("h2")).to_contain_text(f"You {score}")
        expect(dialog).to_contain_text("1-day playing streak")
        dialog.locator(".go").click()
        page.get_by_label("Close game").click()
        places = page.get_by_label("Jump to an Austin landmark")
        places.select_option(label="UT Tower")
        expect(page.locator("aside h2")).to_contain_text("UT Tower")
        places.select_option(label="The Domain")
        expect(page.locator("aside h2")).to_have_text("The Domain")
        page.get_by_text("Pin this area", exact=False).click()
        page.get_by_label("Place nickname").fill("My spot")
        page.get_by_role("button", name="Save", exact=True).click()
        expect(page.locator("aside h2")).to_have_text("My spot")
        page.reload(wait_until="domcontentloaded")
        expect(page.locator("aside h2")).to_have_text("My spot")
        expect(page.locator(".trend span")).to_have_count(7)
        page.get_by_text("Unpin", exact=False).click()
        expect(page.locator("aside h2")).to_have_text("The Domain")
        page.locator(".rumble").click()
        expect(dialog.locator("h2")).to_contain_text(f"You {score}")
        print(width, "daily challenge, resume, score and radar pins passed")
