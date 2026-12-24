"""Render the 311 Wrapped share images from a running preview.

.venv/bin/python wrapped_cards.py http://127.0.0.1:4173

Writes public/wrapped/cards/*.png and cards.json, the text each image was made
from. Run it again after changing figures or the card design in wrapped.mjs.
"""

import asyncio
import json
import sys
from pathlib import Path

from playwright.async_api import async_playwright

SITE = sys.argv[1]
WORKERS = 4
# Fill the 1200 x 630 frame that link previews expect.
FRAME = """.frame { position: fixed; inset: 0; width: 1200px; margin: 0; z-index: 1 }
.card { height: 630px }"""
CLIPPED = """async () => {
    await document.fonts.ready;
    await Promise.all([...document.querySelectorAll('.card img')].map(i => i.decode()));
    const card = document.querySelector('.card'), box = card.getBoundingClientRect();
    return [...card.querySelectorAll('p,dd,dt,strong,span')].filter(e => {
        const r = e.getBoundingClientRect();
        return r.right > box.right || r.bottom > box.bottom;
    }).map(e => e.textContent);
}"""


async def main():
    out = Path("public/wrapped/cards")
    out.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        context = await b.new_context(viewport={"width": 1200, "height": 900}, color_scheme="light")
        cards = await (await context.request.get(SITE + "/replay/wrapped.json")).json()
        queue, clipped = list(cards), {}

        async def work():
            page = await context.new_page()
            while queue:
                slug = queue.pop()
                path = "/wrapped/" if slug == "austin" else f"/wrapped/{slug}/"
                await page.goto(SITE + path, wait_until="load")
                assert await page.locator(".card .place").inner_text() == cards[slug]["name"], path
                await page.add_style_tag(content=FRAME)
                if lost := await page.evaluate(CLIPPED):
                    clipped[slug] = lost
                await page.screenshot(path=out / f"{slug}.png", clip={"x": 0, "y": 0, "width": 1200, "height": 630})

        await asyncio.gather(*(work() for _ in range(WORKERS)))
        await b.close()
    if clipped:
        sys.exit(f"Text does not fit on {len(clipped)} cards: {clipped}")
    for old in out.glob("*.png"):
        if old.stem not in cards:
            old.unlink()
    (out / "cards.json").write_text(json.dumps(cards, ensure_ascii=False, indent=1) + "\n")
    print(len(cards), "cards")


asyncio.run(main())
