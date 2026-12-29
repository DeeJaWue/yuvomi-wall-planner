"""Creates the README pictures in docs/ from the test page (invented data only): python3 dev/screenshots.py"""
import asyncio, json, math, os, sys, threading
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import serve  # noqa: E402

OUT = os.path.join(os.path.dirname(HERE), 'docs')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
PORT = 8798
NOTE = json.dumps(json.dumps([{'id': 900, 'title': 'Wall Planner – settings', 'locked': True, 'content': 'PIN: 1234\n\nwall-planner:1 {"hidden":[99]}'}]))


def drawing():
    """A sun, a house and a heart as strokes in tenths of 1280 units."""
    def ring(x, y, r, n=40): return [v for i in range(n + 1) for v in (round((x + r * math.cos(i / n * math.tau)) * 10), round((y + r * math.sin(i / n * math.tau)) * 10))]
    def line(*pts): return [round(v * 10) for v in pts]
    s = [{'c': '#f59e0b', 'w': 9, 'p': ring(980, 190, 70)}]
    s += [{'c': '#f59e0b', 'w': 9, 'p': line(980 + 95 * math.cos(a), 190 + 95 * math.sin(a), 980 + 140 * math.cos(a), 190 + 140 * math.sin(a))} for a in [i * math.tau / 10 for i in range(10)]]
    s += [{'c': c, 'w': 9, 'p': line(*q)} for c, q in [('#2563eb', (300, 620, 300, 380)), ('#2563eb', (300, 380, 620, 380)), ('#2563eb', (620, 380, 620, 620)), ('#a21caf', (270, 385, 460, 230)), ('#a21caf', (460, 230, 650, 385)), ('#2563eb', (430, 620, 430, 500)), ('#2563eb', (430, 500, 500, 500)), ('#2563eb', (500, 500, 500, 620))]]
    heart = [v for i in range(61) for t in [i / 60 * math.tau] for v in (round((840 + 5.2 * 16 * math.sin(t) ** 3) * 10), round((480 - 5.2 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t))) * 10))]
    s += [{'c': '#15803d', 'w': 9, 'p': line(120, 625, 1160, 625)}, {'c': '#a21caf', 'w': 9, 'p': heart}]
    return json.dumps(json.dumps({'w': 1280, 'h': 724, 'strokes': s, 'fresh': 1796543000000}))


async def main():
    srv = serve.server(PORT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])

        async def page(w, h, scale=1.5, draw=False):
            c = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=scale, has_touch=True, locale='en-GB', timezone_id='Europe/Berlin')
            pg = await c.new_page()
            await pg.clock.install(time='2026-12-06T08:43:00')
            await pg.add_init_script(f'localStorage.setItem("mock.notes", {NOTE});' + (f'localStorage.setItem("wall-planner.board.v1", {drawing()});' if draw else ''))
            await pg.goto(f'http://localhost:{PORT}/?lang=en')
            await pg.wait_for_function('window.__ready')
            await pg.wait_for_timeout(400)
            return pg

        pg = await page(1280, 800); await pg.screenshot(path=f'{OUT}/main.png')
        pg = await page(1280, 800, 1, True); await pg.click('.wp-nav-btn >> nth=0'); await pg.wait_for_timeout(300); await pg.screenshot(path=f'{OUT}/board.png')
        await pg.click('.wp-board-close'); await pg.wait_for_timeout(300)
        await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(200)
        for d in '1234': await pg.click(f'.wp-pin-key:text-is("{d}")')
        await pg.wait_for_timeout(600); await pg.screenshot(path=f'{OUT}/settings.png')
        pg = await page(960, 564, 1, True); await pg.screenshot(path=f'{OUT}/8-inch.png')
        await b.close()
    srv.shutdown()

asyncio.run(main())
