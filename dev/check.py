"""Checks the module on the test page, without Yuvomi.

Needs: pip install playwright, and Chrome (path in CHROME, default /usr/bin/google-chrome).
Run:   python3 dev/check.py            everything
       python3 dev/check.py --shots    also saves screenshots to dev/shots/
Exit code 1 if a check fails.
"""
import asyncio, json, os, re, sys, threading
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import serve  # noqa: E402

PORT = 8799
BASE = f'http://localhost:{PORT}/'
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
SHOTS = os.path.join(HERE, 'shots') if '--shots' in sys.argv else None
NOW = '2026-12-06T08:43:00'
# CSS pixels the planner gets on landscape tablets and wall panels from 8 inches (physical pixels / density, minus bars).
# The smaller ones are the room that is left inside a frame, for example in a Home Assistant dashboard.
SIZES = [(637, 477), (706, 545), (839, 600), (893, 477), (960, 564), (960, 600), (1005, 600), (1024, 640), (1024, 744), (1180, 820),
         (1280, 752), (1280, 800), (1600, 1067), (1920, 1080)]
failed = []


def ok(name, good, detail=''):
    print(('ok    ' if good else 'FAIL  ') + name + ('' if good else f'   {detail}'))
    if not good:
        failed.append(name)


# Everything inside the box, nothing cut off, tap targets at least 44 px (including enlarged ::before areas)
LAYOUT = r'''(sel) => {
  const box = document.querySelector(sel); if (!box) return ['missing ' + sel];
  const r = box.getBoundingClientRect(), bad = [];
  if (r.left < -.5 || r.top < -.5 || r.right > innerWidth + .5 || r.bottom > innerHeight + .5) bad.push('outside the screen');
  const scroll = '.wp-scroll,.wp-shop-list,.wp-shop-hints,.wp-bd-list,.wp-dlg-body,.wp-set-main,.wp-info-note';
  box.querySelectorAll('*').forEach((e) => {
    const q = e.getBoundingClientRect(); if (!q.width || !q.height) return;
    if (e.closest('.wp-probe') || getComputedStyle(e).clip !== 'auto' || e.closest('.is-strip .wp-scroll,.wp-board-grp')) return; // measuring aid, texts for screen readers, lines that may scroll sideways
    const name = (e.getAttribute('class') || e.tagName) + ' "' + (e.textContent || '').slice(0, 20) + '"';
    if (q.left < r.left - .5 || q.right > r.right + .5) bad.push('beyond the side: ' + name);
    if (!e.closest(scroll) && (q.top < r.top - .5 || q.bottom > r.bottom + .5)) bad.push('beyond top/bottom: ' + name);
    if (e.tagName === 'BUTTON' && e.textContent && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e, '::before').position !== 'absolute') bad.push('text cut: ' + name);
    if (/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) {
      const b = getComputedStyle(e, '::before'), a = b.position === 'absolute' && b.content !== 'none';
      const w = Math.max(q.width, a ? parseFloat(b.width) : 0), h = Math.max(q.height, a ? parseFloat(b.height) : 0);
      if (w < 43.5 || h < 43.5) bad.push(`small ${Math.round(w)}x${Math.round(h)}: ` + name);
      if (!(e.textContent.trim() || e.getAttribute('aria-label') || e.labels?.length || e.getAttribute('aria-labelledby') || e.title)) bad.push('no name: ' + name);
    }
  });
  return [...new Set(bad)].slice(0, 6);
}'''

# Tiles do not cover each other, every list shows something, at least three of the five events of today are visible
TILES = r'''() => {
  const bad = [], cards = [...document.querySelectorAll('.wp-card')].filter((c) => c.getClientRects().length).map((c) => [c, c.getBoundingClientRect()]);
  cards.forEach(([a, p], i) => cards.slice(i + 1).forEach(([b, q]) => { if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) bad.push(`${a.className} covers ${b.className}`); }));
  const seen = (list, item) => { const r = list.getBoundingClientRect(); return [...list.querySelectorAll(item)].filter((x) => { const q = x.getBoundingClientRect(); return q.top >= r.top - 1 && q.bottom <= r.bottom + 6; }).length; };
  const today = seen(document.querySelector('.wp-card--today .wp-scroll'), '.wp-ev'); if (today < 3) bad.push(`only ${today} events of today visible`);
  document.querySelectorAll('.wp-shop-list').forEach((l) => { if (l.getClientRects().length && seen(l, '.wp-shop-item') < 1) bad.push('no shopping item visible'); });
  document.querySelectorAll('.wp-ev-title,.wp-task-title,.wp-tm-title').forEach((t) => { if (t.scrollWidth > t.clientWidth + 1) bad.push('title too wide: ' + t.textContent); });
  const day = document.querySelector('.wp-day').getBoundingClientRect(), date = document.querySelector('.wp-date').getBoundingClientRect(); if (date.top - day.bottom < 3) bad.push('weekday and date touch');
  return bad.slice(0, 6);
}'''

# Titles below each other, headings of columns side by side (two columns: shopping may stand below tasks)
LINES = r'''() => {
  const left = (s) => [...new Set([...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().left)))];
  const bad = ['.wp-ev-title', '.wp-tm-title'].map((s) => [s, left(s)]).filter(([, l]) => l.length > 1).map(String);
  const heads = [...document.querySelectorAll('.wp-card--today h2, .wp-card--grow h2')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.top < 200 * innerHeight / 800).map((r) => r.top);
  if (Math.max(...heads) - Math.min(...heads) > 1) bad.push('headings ' + heads);
  return bad;
}'''
# The hint "+n more" says exactly how many events of today end below the visible part
MORE = r'''() => {
  const l = document.querySelector('.wp-card--today .wp-scroll'), end = l.getBoundingClientRect().bottom + 4, b = document.querySelector('.wp-more');
  const n = [...l.querySelectorAll('.wp-ev')].filter((e) => e.getBoundingClientRect().bottom > end).length, says = b.getClientRects().length ? parseInt(b.textContent.slice(1), 10) : 0;
  return n === says ? '' : `${n} hidden, says ${says}`;
}'''

# Text contrast against the nearest solid background, WCAG AA (4.5, large text 3); smallest font
CONTRAST = r'''() => {
  const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  const mix = (f, b) => { const a = f[3] ?? 1; return [0, 1, 2].map((i) => f[i] * a + b[i] * (1 - a)); };
  const back = (e) => { const l = []; for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.length && c[3] !== 0) { l.push(c); if ((c[3] ?? 1) === 1) break; } } let b = [0, 0, 0]; l.reverse().forEach((c) => { b = mix(c, b); }); return b; };
  const top = document.querySelector('.wp-dlg') || document.querySelector('.wp'); const bad = []; let min = 99;
  top.querySelectorAll('*').forEach((e) => {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !e.getClientRects().length || e.disabled || e.closest('[disabled],.wp-probe')) return;
    const s = getComputedStyle(e), size = parseFloat(s.fontSize), b = back(e), f = mix(rgb(s.color), b);
    const [x, y] = [lum(f), lum(b)].sort((p, q) => q - p), c = (x + .05) / (y + .05); min = Math.min(min, size);
    if (c < (size >= 24 || (size >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5)) bad.push(e.textContent.slice(0, 20) + ' ' + c.toFixed(2));
  });
  return [bad.slice(0, 5), min];
}'''


# Suggestions: below the field, field and at least three of them visible and in reach
HINTS = r'''() => {
  const f = document.querySelector('.wp-shop-input').getBoundingClientRect(), l = document.querySelector('.wp-shop-hints'), r = l.getBoundingClientRect(), bad = [];
  if (l.hidden) return ['no suggestions'];
  if (f.top < 0 || f.bottom > innerHeight) bad.push('field not visible');
  if (r.top < f.bottom || r.bottom > innerHeight) bad.push(`list from ${r.top} to ${r.bottom}, field ends at ${f.bottom}, visible ${innerHeight}`);
  const seen = [...l.children].filter((b) => { const q = b.getBoundingClientRect(); return q.bottom <= r.bottom + 1 && document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2) === b; }).length;
  if (seen < 3) bad.push(`only ${seen} in reach`);
  return bad;
}'''


async def main():
    srv = serve.server(PORT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'])
        errors = []

        async def open_page(size=(1280, 800), query='?lang=en', init=None, notes=None):
            ctx = await browser.new_context(viewport={'width': size[0], 'height': size[1]}, has_touch=True, permissions=['camera'], locale='en-GB', timezone_id='Europe/Berlin')
            pg = await ctx.new_page()
            await pg.clock.install(time=NOW)
            pg.on('pageerror', lambda e: errors.append(str(e)))
            if notes:
                await pg.add_init_script(f'localStorage.getItem("mock.notes") || localStorage.setItem("mock.notes", {json.dumps(json.dumps(notes))})')
            if init:
                await pg.add_init_script(init)
            await pg.goto(BASE + query)
            await pg.wait_for_function('window.__ready || window.__err')
            crash = await pg.evaluate('window.__err')
            if crash:
                raise SystemExit(crash)
            await pg.wait_for_timeout(300)
            return ctx, pg

        async def pin(pg, digits):
            for d in digits:
                await pg.click(f'.wp-pin-key:text-is("{d}")')
            await pg.wait_for_timeout(500)

        async def settings(pg, code='1234'):
            await pg.click('.wp-nav-gear')
            await pg.wait_for_timeout(150)
            await pin(pg, code)

        async def section(pg, name):
            """Settings on wide screens: open a section. On narrow ones all of them are below each other."""
            tab = pg.locator(f'.wp-set-tab:text-is("{name}")')
            if await tab.is_visible():
                await tab.click()

        def switch(name):
            return f'.wp-row:has(.wp-lbl:text-is("{name}")) .wp-switch'

        text = 'document.querySelector(".wp").innerText'
        note = [{'id': 900, 'created_by': 99, 'title': 'Wall Planner – settings', 'locked': True, 'content': 'PIN: 1234\n\nwall-planner:1 {}'}]

        print('— Settings and PIN')
        ctx, pg = await open_page()
        ev = pg.evaluate
        await ev('window.__deny = ["/notes"]')
        await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(200)
        ok('no permission for notes is explained', 'permission to write notes' in await ev('document.querySelector(".wp-msg")?.textContent || ""'))
        await ev('window.__deny = []')
        await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(200)
        await pin(pg, '1234'); await pin(pg, '1235')
        ok('different PINs are refused', 'did not match' in await ev('document.querySelector(".wp-pin-hint").textContent') and not await ev('__notes.get().length'))
        await pin(pg, '1234'); await pin(pg, '1234'); await pg.wait_for_timeout(300)
        n = (await ev('__notes.get()'))[0]
        ok('note is locked, visible to all, PIN readable', n['locked'] is True and n['visibility'] == 'all' and n['content'].startswith('PIN: 1234\n'), n)
        await pg.click(switch('Cleo')); await pg.click(switch('Tablet (this tablet)')); await pg.click('.wp-dlg .wp-btn-pri'); await pg.wait_for_timeout(400)
        cfg = json.loads(re.search(r'wall-planner:1 (\{.*\})', (await ev('__notes.get()'))[0]['content'])[1])
        ok('hidden people are stored', sorted(cfg['hidden']) == [3, 99], cfg)
        await pg.click('.wp-card-head .wp-plus >> nth=0')
        chips = await ev('[...document.querySelectorAll(".wp-chip")].map((x) => x.textContent)')
        ok('hidden people cannot be selected', chips == ['Anna', 'Ben', 'Dora'], chips)
        await pg.click('.wp-x')
        ok('assigned people stay visible', 'Anna & Cleo' in await ev(text))
        await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(150)
        for _ in range(5):
            await pin(pg, '9999')
        ok('five wrong PINs: wait', 'wait' in await ev('document.querySelector(".wp-pin-hint").textContent'))
        await pg.keyboard.press('Escape')
        await ctx.close()

        ctx, pg = await open_page(notes=note); ev = pg.evaluate
        await settings(pg)
        installed = json.load(open(os.path.join(HERE, '..', 'wall-planner', 'module.json')))['version']
        shown = await ev('document.querySelector(".wp-set-version")?.textContent || ""')
        ok('settings show the installed version', shown == f'Version {installed}', shown)
        await section(pg, 'Show')
        for name in ('Weather', 'Shopping', 'Birthdays', 'Waste', 'Board', 'Mirror'):
            await pg.click(switch(name))
        await pg.click('.wp-dlg .wp-btn-pri'); await pg.wait_for_timeout(400)
        ok('all tiles off: two columns', await ev('getComputedStyle(document.querySelector(".wp-grid")).gridTemplateColumns.split(" ").length') == 2)
        await pg.reload(); await pg.wait_for_function('window.__ready'); await pg.wait_for_timeout(300)
        gets = [x for x in await ev('__gets') if x.startswith(('/weather', '/shopping', '/birthdays', '/waste'))]
        ok('switched-off tiles load nothing', not gets, gets)
        await ev('__notes.set([{ id: 900, content: "PIN: 1234\\n\\nwall-planner:1 {broken}" }])')
        await pg.reload(); await pg.wait_for_function('window.__ready'); await pg.wait_for_timeout(300)
        ok('damaged note: defaults', await ev('!!document.querySelector(".wp-shop-add").offsetParent'))
        await ctx.close()

        print('— Profile pictures')
        # Anna and Cleo have one, Ben has none. What a circle shows: "picture" or its letter
        FACES = '(l) => l.map((f) => { const i = f.querySelector("img"); return i ? (i.complete && i.naturalWidth && !f.textContent ? "picture" : "broken") : f.textContent; })'
        coffee = '.wp-ev:has(.wp-ev-title:text-is("Coffee with Grandma")) .wp-face'
        faces = lambda pg, sel: pg.locator(sel).evaluate_all(FACES)
        ctx, pg = await open_page(notes=note); ev = pg.evaluate
        got = await faces(pg, coffee)
        ok('picture from Yuvomi, letter for people without one', got == ['picture', 'B'], got)
        box = await pg.locator(coffee).first.evaluate('(f) => { const i = f.querySelector("img").getBoundingClientRect(), r = f.getBoundingClientRect(); return [r.width, r.height, i.left - r.left, r.right - i.right, i.top - r.top, r.bottom - i.bottom, getComputedStyle(f).backgroundColor]; }')
        ok('picture is round, same size as a letter, with an edge in the colour of the person', box[0] == box[1] == 30 and all(1 <= x <= 4 for x in box[2:6]) and box[6] == 'rgb(37, 99, 235)', box)
        await pg.click('.wp-task:has(.wp-task-title:text-is("Empty the dishwasher")) .wp-check'); await pg.wait_for_timeout(300)
        got = await faces(pg, '.wp-who-circle')
        ok('"Who did it?" shows the pictures too', got == ['picture', 'B', 'picture', 'D', 'T'], got)
        await pg.click('.wp-dlg-foot .wp-btn-sec')
        await settings(pg); got = await faces(pg, '.wp-set-person .wp-face')
        ok('settings show the pictures too', got == ['picture', 'B', 'picture', 'D', 'T'], got); await pg.click('.wp-x')
        await pg.click('.wp-nav-btn >> nth=0'); await pg.wait_for_timeout(200)
        ok('pens on the board keep letter and colour', await ev('[...document.querySelectorAll(".wp-pen-dot")].map((d) => d.textContent).join("") + document.querySelectorAll(".wp-pen-dot img").length') == 'ABCDT0')
        await pg.click('.wp-board-close')
        await ev('__users[0].avatar_data = null; __users[1].avatar_data = "https://example.org/x.png"; document.dispatchEvent(new Event("visibilitychange"))'); await pg.clock.run_for(61000); await pg.wait_for_timeout(400)
        got = await faces(pg, coffee)
        ok('removed picture: letter again; addresses outside Yuvomi are not loaded', got == ['A', 'B'], got)
        await ctx.close()
        ctx, pg = await open_page(query='?lang=en&pictures=broken'); got = await faces(pg, coffee)
        ok('unreadable picture: letter', got == ['A', 'B'], got)
        await ctx.close()

        print('— Settings per tablet')
        # The test page is signed in as "Tablet" (99); note 800 belongs to another tablet and is older
        other = {'id': 800, 'created_by': 98, 'title': 'Wall Planner – settings', 'visibility': 'all', 'locked': True, 'content': 'PIN: 5678\n\nwall-planner:1 {"weather":false,"taskDays":14}'}
        mine = {**note[0], 'title': 'Wall Planner – settings (Tablet)', 'content': 'PIN: 1234\n\nwall-planner:1 {"board":false}'}
        NOTES, SET, TASKDAYS = '__notes.get()', '!!document.querySelector(".wp-dlg--set")', 'window.__writes.filter((w) => w[1].startsWith("/notes")).map((w) => w.slice(0, 2).join(" "))'
        stored = lambda n: json.loads(re.search(r'wall-planner:1 (\{.*\})', n['content'])[1])
        ctx, pg = await open_page(notes=[other, mine]); ev = pg.evaluate
        await settings(pg, '5678'); ok('the PIN of another tablet does not open the settings', not await ev(SET))
        await pin(pg, '1234'); ok('its own PIN does', await ev(SET))
        await section(pg, 'Show'); await pg.click(switch('Mirror')); await pg.click('.wp-dlg .wp-btn-pri'); await pg.wait_for_timeout(400)
        a, b = await ev(NOTES)
        ok('saving changes the own note only', a == other and stored(b)['mirror'] is False and stored(b)['board'] is False and stored(b)['weather'] is True and b['content'].startswith('PIN: 1234\n'), (a, b))
        await ctx.close()

        ctx, pg = await open_page(notes=[other]); ev = pg.evaluate
        await settings(pg, '5678'); ok('no own note yet: the existing PIN and settings stay valid', await ev(SET))
        ok('looking alone writes nothing', await ev(NOTES) == [other] and not await ev(TASKDAYS))
        await section(pg, 'Show'); await pg.click(switch('Mirror')); await pg.click('.wp-dlg .wp-btn-pri'); await pg.wait_for_timeout(400)
        n = await ev(NOTES)
        ok('first saving makes an own note from them, the old one stays', len(n) == 2 and n[0] == other and n[1]['created_by'] == 99 and n[1]['content'].startswith('PIN: 5678\n') and stored(n[1])['taskDays'] == 14 and stored(n[1])['weather'] is False and stored(n[1])['mirror'] is False and n[1]['visibility'] == 'all' and n[1]['locked'] is True, n)
        ok('the title names the tablet', n[1]['title'] == 'Wall Planner – settings (Tablet)', n[1]['title'])
        await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(200)
        ok('the PIN help names this note', '(Tablet)' in await ev('document.querySelector(".wp-pin-help").textContent'))
        await pin(pg, '5678'); await section(pg, 'PIN'); await pg.click('.wp-set-pin'); await pg.wait_for_timeout(100); await pin(pg, '2468'); await pin(pg, '2468'); await pg.wait_for_timeout(300)
        n = await ev(NOTES)
        ok('a new PIN counts for this tablet only', len(n) == 2 and n[0] == other and n[1]['content'].startswith('PIN: 2468\n'), n)
        await pg.reload(); await pg.wait_for_function('window.__ready'); await pg.wait_for_timeout(300)
        await settings(pg, '2468'); ok('after a reload both are still there', await ev(SET) and not await ev('!!document.querySelector(".wp-card--weather")'))
        await ctx.close()

        ctx, pg = await open_page(notes=note); ev = pg.evaluate
        await settings(pg); await pg.click('.wp-dlg .wp-btn-pri'); await pg.wait_for_timeout(400)
        n = await ev(NOTES); ok('an own note from before gets the name too, no second one', len(n) == 1 and n[0]['title'] == 'Wall Planner – settings (Tablet)', n)
        await ctx.close()

        print('— PIN length')
        ctx, pg = await open_page(notes=[{**note[0], 'content': 'PIN: 1234\n\nwall-planner:1 {"pinTask":true,"taskDays":14}'}]); ev = pg.evaluate
        LENGTH, DOTS, TITLE = '.wp-row:has(.wp-lbl:text-is("PIN length")) select', 'document.querySelectorAll(".wp-pin-dot").length', 'document.querySelector(".wp-pin-hint")?.textContent || ""'
        content = lambda: ev('__notes.get()[0].content')
        await settings(pg); await section(pg, 'PIN')
        ok('4 digits at first', await pg.input_value(LENGTH) == '4')
        await pg.click(switch('PIN for new events')); await pg.select_option(LENGTH, '6'); await pg.wait_for_timeout(100)
        ok('other changes have to be saved first', not await ev(DOTS) and await pg.input_value(LENGTH) == '4' and await ev('document.querySelector(".wp-dlg-msg").textContent') != '')
        await pg.click(switch('PIN for new events')); await pg.select_option(LENGTH, '6'); await pg.wait_for_timeout(100)
        ok('6 digits: asks for a new PIN at once', await ev(DOTS) == 6 and '6 digits' in await ev(TITLE), await ev(TITLE))
        await pin(pg, '123456'); await pg.click('.wp-x')
        ok('cancelled: the old PIN stays', (await content()).startswith('PIN: 1234\n'))
        await settings(pg); await section(pg, 'PIN'); await pg.select_option(LENGTH, '6'); await pg.wait_for_timeout(100)
        await pin(pg, '123456'); await pin(pg, '123457')
        ok('different entries are refused', 'did not match' in await ev(TITLE) and (await content()).startswith('PIN: 1234\n'))
        await pin(pg, '123456'); await pin(pg, '123456'); await pg.wait_for_timeout(300); n = await content()
        ok('6 digits are in the note, other settings stay', n.startswith('PIN: 123456\n') and '"pinTask":true' in n and '"taskDays":14' in n, n)
        task = '.wp-col >> nth=1 >> .wp-plus >> nth=0'
        await pg.click(task); await pg.wait_for_timeout(200); six = await ev(DOTS); await pin(pg, '123456')
        ok('new entries ask for 6 digits too', six == 6 and await ev('!!document.querySelector(".wp-dlg--form")')); await pg.click('.wp-x')
        await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(200); await ev('__notes.set(__notes.get().map((x) => ({ ...x, content: x.content.replace("PIN: 123456", "PIN: 4321") })))')
        await pin(pg, '123456'); four = await ev(DOTS); await pin(pg, '4321')
        ok('length changed in Yuvomi while the pad is open: it follows', four == 4 and await ev('!!document.querySelector(".wp-dlg--set")'), four)
        await pg.click('.wp-x'); await ev('__notes.set(__notes.get().map((x) => ({ ...x, content: x.content.replace("PIN: 4321", "PIN: 654321") })))')
        await settings(pg, '654321'); await section(pg, 'PIN'); ok('settings show 6 digits', await pg.input_value(LENGTH) == '6')
        await pg.select_option(LENGTH, '4'); await pg.wait_for_timeout(100); four = await ev(DOTS); await pin(pg, '2468'); await pin(pg, '2468'); await pg.wait_for_timeout(300)
        ok('back to 4 digits', four == 4 and (await content()).startswith('PIN: 2468\n'), await content())
        await settings(pg, '2468'); ok('the new PIN with 4 digits works', await ev('!!document.querySelector(".wp-dlg--set")'))
        await ctx.close()

        print('— Everyday use')
        ctx, pg = await open_page(notes=note); ev = pg.evaluate
        ok('all texts exist', not await ev('window.__miss'), await ev('window.__miss'))
        await pg.click('[aria-label="Tick off: Wrap the presents"]'); await pg.wait_for_timeout(150)
        ok('ticked off, not sent yet', 'Wrap the presents' not in await ev('document.querySelector(".wp-col--mid").innerText') and not await ev('__writes.length'))
        await pg.click('.wp-toast button'); await pg.wait_for_timeout(200)
        ok('undo brings it back', 'Wrap the presents' in await ev('document.querySelector(".wp-col--mid").innerText') and not await ev('__writes.length'))
        await pg.click('[aria-label="Tick off: Wrap the presents"]'); await pg.clock.run_for(9500); await pg.wait_for_timeout(200)
        ok('sent after the undo time', any(w[0] == 'PATCH' and w[1].startswith('/tasks/12/') for w in await ev('__writes')), await ev('__writes'))
        await pg.click('[aria-label="Tick off: Empty the dishwasher"]'); await pg.wait_for_timeout(150)
        ok('several people: asks who did it', await ev('!!document.querySelector(".wp-who-name")'))
        await pg.keyboard.press('Escape')
        await pg.fill('.wp-shop-input', 'Rice'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        ok('shopping item added', 'Rice' in await ev('document.querySelector(".wp-shop-list").innerText'))
        await ctx.close()

        ctx, pg = await open_page(notes=note, init='window.__noWeather = window.__noLists = true')
        ok('no place for the weather set: shows nothing', not await pg.evaluate('document.querySelector(".wp-wx").innerText.trim()'))
        await pg.fill('.wp-shop-input', 'Rice'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        ok('no shopping list yet: says so', 'create one in Yuvomi' in await pg.evaluate('document.querySelector(".wp-msg")?.textContent || ""') and 'create one in Yuvomi' in await pg.evaluate('document.querySelector(".wp-shop-list").innerText'))
        await ctx.close()

        print('— Lists')
        ctx, pg = await open_page((706, 545), notes=note); ev = pg.evaluate
        names = await ev('[...document.querySelectorAll(".wp-bd-name")].map((e) => e.textContent)')
        ok('birthdays: next one first, yesterday last', names[0].startswith('Aunt Rosa') and names[-1].startswith('Grandma Elsie'), names)
        before = await ev('document.querySelector(".wp-more").textContent')
        for _ in range(5):
            if await pg.locator('.wp-more').is_visible():
                await pg.click('.wp-more'); await pg.wait_for_timeout(150)
        ok('"more" leads to the last event and then disappears', before.startswith('+') and not await pg.locator('.wp-more').is_visible() and not await ev(MORE), before)
        await ctx.close()

        print('— Shopping suggestions')
        SENT = '__writes.filter((w) => w[1] === "/shopping/7/items").map((w) => w[2])'
        NAMES = '[...document.querySelectorAll(".wp-shop-hint")].map((b) => b.textContent)'
        FIELD = 'document.activeElement === document.querySelector(".wp-shop-input")'

        async def type_item(t):
            await pg.click('.wp-shop-input'); await pg.fill('.wp-shop-input', ''); await pg.keyboard.type(t); await pg.wait_for_timeout(450)

        ctx, pg = await open_page(notes=note); ev = pg.evaluate
        await type_item('mi'); ok('first letters: earlier items, newest first', await ev(NAMES) == ['Milk', 'Mineral water'], await ev(NAMES))
        await pg.tap('.wp-shop-hint >> nth=0'); await pg.wait_for_timeout(300)
        ok('a tap adds it at once, with its category and without the quantity', await ev(SENT) == [{'name': 'Milk', 'category': 'Dairy'}], await ev(SENT))
        ok('then field empty and still active, suggestions gone', not await pg.input_value('.wp-shop-input') and await ev(FIELD) and not await ev(NAMES))
        await ev('__writes.length = 0'); await type_item('milk'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        ok('typed in full: gets the category too', await ev(SENT) == [{'name': 'milk', 'category': 'Dairy'}], await ev(SENT))
        await ev('__writes.length = 0'); await pg.fill('.wp-shop-input', 'Mustard'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
        ok('Enter before the suggestions arrive: category as well, no late list', await ev(SENT) == [{'name': 'Mustard', 'category': 'Pantry'}] and not await ev(NAMES), await ev(SENT))
        await ev('__writes.length = 0'); await type_item('Mi'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        ok('Enter without choosing: adds only what was typed', await ev(SENT) == [{'name': 'Mi'}], await ev(SENT))
        await ev('__writes.length = 0'); await type_item('Mu'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        ok('keyboard: arrows and Enter choose', await ev(SENT) == [{'name': 'Muesli', 'category': 'Pantry'}], await ev(SENT))
        await ev('__writes.length = 0'); await type_item('Marm'); await pg.tap('.wp-shop-hint'); await pg.wait_for_timeout(400)
        ok('category was deleted: added without it', await ev(SENT) == [{'name': 'Marmalade', 'category': 'Gone'}, {'name': 'Marmalade'}] and 'Marmalade' in await ev('document.querySelector(".wp-shop-list").innerText') and not await pg.input_value('.wp-shop-input'), await ev(SENT))
        await type_item('M'); shown = len(await ev(NAMES)); await pg.keyboard.press('Escape'); gone = not await ev(NAMES)
        await type_item('M'); await pg.click('.wp-clock'); await pg.wait_for_timeout(100)
        ok('Esc and tapping elsewhere close them', shown == 8 and gone and not await ev(NAMES), shown)
        await type_item('xyz'); ok('nothing known: no list', not await pg.locator('.wp-shop-hints').is_visible())
        await ev('window.__deny = ["/shopping/suggestions"]; __writes.length = 0'); await type_item('Milk'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        ok('suggestions fail: adding still works', await ev(SENT) == [{'name': 'Milk'}], await ev(SENT))
        await ctx.close()

        print('— PIN for new entries')
        locked = [{**note[0], 'content': 'PIN: 1234\n\nwall-planner:1 {"pinEvent":true,"pinTask":true,"pinShop":true,"pinBirthday":true}'}]
        PLUS = {'event': '.wp-card--today .wp-plus', 'task': '.wp-col--mid .wp-plus', 'birthday': '.wp-card--small .wp-plus'}
        HINT = 'document.querySelector(".wp-pin-hint")?.textContent || ""'
        FORM, PAD, MSG = '!!document.querySelector(".wp-dlg--form")', '!!document.querySelector(".wp-dlg--pin")', 'document.querySelector(".wp-msg")?.textContent || ""'
        ITEMS = '__writes.filter((w) => w[1] === "/shopping/7/items").map((w) => w[2].name)'

        ctx, pg = await open_page(notes=note); ev = pg.evaluate
        for name, plus in PLUS.items():
            await pg.click(plus); ok(f'off by default: {name} form opens at once', await ev(FORM)); await pg.click('.wp-x')
        await settings(pg); await section(pg, 'PIN')
        names = ('PIN for new events', 'PIN for new tasks', 'PIN for new shopping items', 'PIN for new birthdays')
        ok('four switches, all off', [await pg.get_attribute(switch(n), 'aria-pressed') for n in names] == ['false'] * 4)
        await pg.click(switch(names[1])); await pg.click(switch(names[2])); await pg.click('.wp-dlg .wp-btn-pri'); await pg.wait_for_timeout(400)
        cfg = json.loads(re.search(r'wall-planner:1 (\{.*\})', (await ev('__notes.get()'))[0]['content'])[1])
        ok('each switch is stored on its own', [cfg[k] for k in ('pinEvent', 'pinTask', 'pinShop', 'pinBirthday')] == [False, True, True, False], cfg)
        await pg.click(PLUS['event']); ok('only what is switched on asks', await ev(FORM)); await pg.click('.wp-x')
        await pg.click(PLUS['task']); await pg.wait_for_timeout(200); ok('a protected form asks at once after saving', await ev(PAD) and not await ev(FORM))
        await ctx.close()

        ctx, pg = await open_page(notes=locked); ev = pg.evaluate
        for name, plus in PLUS.items():
            await pg.click(plus); await pg.wait_for_timeout(200)
            before = await ev(PAD) and not await ev(FORM)
            await pin(pg, '9999'); wrong = 'Wrong' in await ev(HINT) and not await ev(FORM)
            await pin(pg, '1234'); ok(f'{name}: PIN first, then the form', before and wrong and await ev(FORM), (before, wrong)); await pg.click('.wp-x')
        await pg.click('[aria-label="Tick off: Wrap the presents"]'); await pg.wait_for_timeout(200)
        await pg.click('.wp-shop-item >> nth=0'); await pg.wait_for_timeout(200)
        ok('ticking off never asks', not await ev(PAD) and 'Wrap the presents' not in await ev('document.querySelector(".wp-col--mid").innerText'))
        await ctx.close()

        ctx, pg = await open_page(notes=locked); ev = pg.evaluate
        await pg.click('.wp-shop-add .wp-plus'); await pg.wait_for_timeout(200)
        ok('shopping: nothing typed, no question', not await ev(PAD))
        await pg.fill('.wp-shop-input', 'Rice'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        ok('shopping: Enter asks for the PIN', await ev(PAD) and not await ev(ITEMS))
        await pin(pg, '9999'); await pg.click('.wp-x'); await pg.wait_for_timeout(100)
        ok('shopping: text stays after cancelling', await pg.input_value('.wp-shop-input') == 'Rice' and not await ev(ITEMS))
        await pg.click('.wp-shop-add .wp-plus'); await pg.wait_for_timeout(200); asked = await ev(PAD); await pin(pg, '1234')
        ok('shopping: plus asks too, right PIN adds the item', asked and await ev(ITEMS) == ['Rice'] and not await pg.input_value('.wp-shop-input') and not await ev(PAD), await ev(ITEMS))
        await pg.clock.run_for(100_000); await pg.fill('.wp-shop-input', 'Salt'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        ok('shopping: free for 2 minutes', await ev(ITEMS) == ['Rice', 'Salt'] and not await ev(PAD))
        await pg.click('.wp-shop-input'); await pg.keyboard.type('mi'); await pg.wait_for_timeout(400); await pg.tap('.wp-shop-hint'); await pg.wait_for_timeout(200)
        ok('shopping: a suggestion is free for 2 minutes too', await ev(ITEMS) == ['Rice', 'Salt', 'Milk'] and not await ev(PAD), await ev(ITEMS))
        await pg.click(PLUS['task']); await pg.wait_for_timeout(200); ok('shopping being free does not open tasks', await ev(PAD)); await pg.click('.wp-x')
        await pg.clock.run_for(25_000); await pg.fill('.wp-shop-input', 'Tea'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        ok('shopping: asks again after 2 minutes, not prolonged', await ev(PAD) and await ev(ITEMS) == ['Rice', 'Salt', 'Milk'])
        await pg.click('.wp-x'); await pg.fill('.wp-shop-input', ''); await pg.click('.wp-shop-input'); await pg.keyboard.type('mo'); await pg.wait_for_timeout(400); await pg.tap('.wp-shop-hint'); await pg.wait_for_timeout(200)
        asked = await ev(PAD) and 'Mozzarella' not in await ev(ITEMS); await pin(pg, '1234')
        ok('shopping: a suggestion asks for the PIN, then keeps its category', asked and (await ev('__writes.filter((w) => w[1] === "/shopping/7/items").at(-1)[2]')) == {'name': 'Mozzarella', 'category': 'Dairy'}, await ev(ITEMS))
        await ctx.close()

        ctx, pg = await open_page(notes=locked); ev = pg.evaluate
        await pg.click(PLUS['event']); await pg.wait_for_timeout(200)
        for _ in range(3):
            await pin(pg, '9999')
        await pg.click('.wp-x'); await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(200)
        for _ in range(2):
            await pin(pg, '9999')
        ok('wrong attempts count together with the gear', 'wait' in await ev(HINT), await ev(HINT))
        await pg.click('.wp-x'); await pg.click(PLUS['task']); await pg.wait_for_timeout(200); await pin(pg, '1234')
        ok('the pause holds for new entries, even with the right PIN', 'wait' in await ev(HINT) and not await ev(FORM))
        await pg.clock.run_for(31_000); await pin(pg, '1234'); ok('after the pause the PIN works', await ev(FORM)); await pg.click('.wp-x')

        await ev('__notes.set(__notes.get().map((n) => ({ ...n, content: n.content.replace("PIN: 1234", "PIN: 4321") })))')
        await pg.click(PLUS['task']); await pg.wait_for_timeout(200); await pin(pg, '1234'); old = await ev(FORM); await pin(pg, '4321')
        ok('a PIN changed in Yuvomi counts at once', not old and await ev(FORM)); await pg.click('.wp-x')
        await pg.click(PLUS['task']); await pg.wait_for_timeout(200)
        await ev('__notes.set(__notes.get().map((n) => ({ ...n, content: n.content.replace("PIN: 4321", "PIN: 5678") })))')
        await pin(pg, '4321'); old = await ev(FORM); await pin(pg, '5678')
        ok('also while the pad is open', not old and await ev(FORM)); await pg.click('.wp-x')

        await pg.click(PLUS['task']); await pg.wait_for_timeout(200); await ev('window.__off = true'); await pin(pg, '5678')
        ok('connection lost while the pad is open: stays locked', 'cannot be checked' in await ev(HINT) and not await ev(FORM)); await pg.click('.wp-x')
        for name, plus in PLUS.items():
            await pg.click(plus); await pg.wait_for_timeout(200)
            ok(f'no connection: {name} stays locked and says why', 'cannot be checked' in await ev(MSG) and not await ev(FORM) and not await ev(PAD))
        await pg.fill('.wp-shop-input', 'Rice'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        ok('no connection: shopping stays locked, text stays', await pg.input_value('.wp-shop-input') == 'Rice' and not await ev(ITEMS) and 'cannot be checked' in await ev(MSG))
        await ev('window.__off = false; window.__delay = 60000'); await pg.click(PLUS['event']); await pg.clock.run_for(9000); await pg.wait_for_timeout(200)
        ok('Yuvomi does not answer: stays locked and says why', 'cannot be checked' in await ev(MSG) and not await ev(FORM)); await ev('window.__delay = 30')
        await ev('window.__deny = ["/notes"]'); await pg.click(PLUS['event']); await pg.wait_for_timeout(200)
        ok('permission for notes taken away: stays locked and says why', 'permission for notes' in await ev(MSG) and not await ev(FORM))
        await ev('window.__deny = []; __notes.set(__notes.get().map((n) => ({ ...n, content: n.content.replace("PIN: 5678", "PIN: ?") })))'); await pg.click(PLUS['event']); await pg.wait_for_timeout(200)
        ok('no valid PIN in the note: stays locked and says why', 'No PIN is set' in await ev(MSG) and not await ev(FORM))
        await ctx.close()

        ctx, pg = await open_page(notes=locked, init='window.__off = true'); ev = pg.evaluate
        await pg.click(PLUS['event']); await pg.wait_for_timeout(200)
        ok('settings never read on this device, no connection: locked', 'cannot be checked' in await ev(MSG) and not await ev(FORM))
        await ctx.close()
        ctx, pg = await open_page(notes=locked, init='window.__deny = ["/notes"]'); ev = pg.evaluate
        await pg.click(PLUS['event']); await pg.wait_for_timeout(200)
        ok('account without permission for notes: form opens as before', await ev(FORM))
        await ctx.close()

        print('— Reminders')
        ctx, pg = await open_page(notes=note); ev = pg.evaluate
        # Yuvomi reminds of the first occurrence of a series only; the planner does not work around that
        for rep, day in ((None, '2026-12-08'), ('weekly', '2026-12-08'), ('yearly', '2026-12-10')):
            await ev('__writes.length = 0')
            await pg.click('.wp-card-head .wp-plus >> nth=0'); await pg.fill('.wp-dlg input[type=text]', 'Gym'); await pg.fill('.wp-dlg input[type=date]', day)
            sel = await pg.query_selector_all('.wp-dlg select')
            if rep:
                await sel[0].select_option(rep)
            await sel[1].select_option('60'); await pg.click('.wp-dlg .wp-btn-pri'); await pg.wait_for_timeout(500)
            got = [w for w in await ev('__writes') if '/reminders' in w[1]]
            when = [t[:10] for w in got for t in w[2]['remind_ats']]
            ok(f'{rep or "single event"}: one reminder, for the first date', when == [day], got)
        ok('no series in the settings note', 'series' not in (await ev('__notes.get()'))[0]['content'])
        await ctx.close()

        print('— Screen sizes')
        for size in SIZES:
            s = f'{size[0]}x{size[1]}'
            ctx, pg = await open_page(size, '?lang=en' + ('&kiosk=1' if size[1] < 480 else ''), notes=note); ev = pg.evaluate # without kiosk mode the planner is at least 480 high

            async def look(name, sel):
                await pg.wait_for_timeout(120)
                bad = await ev(LAYOUT, sel)
                low, small = await ev(CONTRAST)
                ok(f'{s} {name}', not bad and not low and small >= 14, (bad, low, small))
                if SHOTS:
                    await pg.screenshot(path=os.path.join(SHOTS, f'{s}-{name.replace(" ", "-")}.png'))

            await look('main view', '.wp')
            ok(f'{s} titles of today start on one line, headings of the columns too', not await ev(LINES), await ev(LINES))
            ok(f'{s} events that do not fit are counted', not await ev(MORE), await ev(MORE))
            ok(f'{s} tiles', not await ev(TILES), await ev(TILES))
            seg = await pg.locator('.wp-seg').first.is_visible()
            if seg:
                await pg.click('.wp-col--mid .wp-seg-btn >> nth=1')
            await pg.tap('.wp-shop-input'); await pg.keyboard.type('m'); await pg.wait_for_timeout(450); await look('shopping suggestions', '.wp')
            ok(f'{s} suggestions in reach', not await ev(HINTS), await ev(HINTS))
            await pg.set_viewport_size({'width': size[0], 'height': round(size[1] * .54)}); await pg.wait_for_timeout(250)
            ok(f'{s} suggestions in reach with keyboard', not await ev(HINTS), await ev(HINTS))
            if SHOTS:
                await pg.screenshot(path=os.path.join(SHOTS, f'{s}-shopping-suggestions-with-keyboard.png'))
            await pg.set_viewport_size({'width': size[0], 'height': size[1]}); await pg.fill('.wp-shop-input', ''); await ev('document.activeElement.blur()'); await pg.wait_for_timeout(500)
            ok(f'{s} afterwards everything is back in place', await ev('!document.querySelector(".wp-grid").style.transform && document.querySelector(".wp-shop-hints").hidden'))
            if seg:
                await pg.click('.wp-seg-btn[aria-pressed=false]:visible')
            if await pg.locator('.wp-seg').first.is_visible():
                await pg.click('.wp-col--mid .wp-seg-btn >> nth=1'); await look('main view with shopping', '.wp')
                ok(f'{s} switch shows the shopping list', await pg.locator('.wp-shop-add').is_visible() and not await pg.locator('.wp-col--mid').is_visible())
                await pg.click('.wp-seg-btn[aria-pressed=false]:visible')
            if await pg.get_attribute('.wp-tm-toggle', 'aria-expanded') == 'false':
                await pg.click('.wp-tm-toggle'); await look('tomorrow unfolded', '.wp'); await pg.click('.wp-tm-toggle')
            await pg.click('.wp-card-head .wp-plus >> nth=0'); await look('event form', '.wp-dlg')
            await pg.fill('.wp-dlg input[type=text]', 'Gym'); await pg.focus('.wp-dlg input[type=text]')
            await pg.set_viewport_size({'width': size[0], 'height': round(size[1] * .54)}); await pg.wait_for_timeout(250); await look('event form with keyboard', '.wp-dlg')
            ok(f'{s} active field above the keyboard', await ev('(() => { const r = document.activeElement.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()'))
            await pg.set_viewport_size({'width': size[0], 'height': size[1]}); await pg.fill('.wp-dlg input[type=text]', ''); await ev('document.activeElement.blur()'); await pg.wait_for_timeout(500)
            await pg.click('.wp-x')
            await pg.click('.wp-col >> nth=1 >> .wp-plus >> nth=0'); await look('task form', '.wp-dlg'); await pg.click('.wp-x')
            await pg.click('.wp-card--small .wp-plus'); await look('birthday form', '.wp-dlg'); await pg.click('.wp-x')
            await pg.click('.wp-ev >> nth=1'); await look('event details', '.wp-dlg'); await pg.click('.wp-x')
            await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(150); await look('PIN', '.wp-dlg'); await pin(pg, '1234'); await look('settings', '.wp-dlg')
            for name in ('Show', 'Content', 'Night', 'PIN'):
                if await pg.locator('.wp-set-tab').first.is_visible():
                    await section(pg, name); await look(f'settings {name}', '.wp-dlg')
            await pg.select_option('.wp-row:has(.wp-lbl:text-is("PIN length")) select', '6'); await look('new PIN with 6 digits', '.wp-dlg')
            await pg.click('.wp-x')
            await pg.click('.wp-nav-btn >> nth=0'); await pg.wait_for_timeout(150)
            cv = await (await pg.query_selector('.wp-view canvas')).bounding_box()
            await pg.mouse.move(cv['x'] + 80, cv['y'] + 80); await pg.mouse.down(); await pg.mouse.move(cv['x'] + cv['width'] * .6, cv['y'] + cv['height'] * .7, steps=12); await pg.mouse.up()
            await look('board', '.wp-view')
            reach = await ev('''[...document.querySelectorAll('.wp-board-btn, .wp-board-close')].filter((b) => { const q = b.getBoundingClientRect(); return document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)?.closest('button') !== b; }).map((b) => b.getAttribute('aria-label') || b.textContent)''')
            ok(f'{s} board: every tool and "Close" in reach', not reach, reach)
            await pg.click('.wp-board-close'); await pg.wait_for_timeout(250); await look('new drawing tile', '.wp')
            await pg.click('.wp-nav-btn >> nth=1'); await pg.wait_for_timeout(500); await look('mirror', '.wp-view')
            await ctx.close()

        print('— Larger text')
        for size in ((706, 545), (893, 477), (1024, 744), (1280, 800), (1920, 1080)):
            for pct in (130, 150):
                ctx, pg = await open_page(size, '?lang=en&kiosk=1', notes=note, init=f'new MutationObserver((_, o) => {{ if (document.documentElement) {{ document.documentElement.style.fontSize = "{pct}%"; o.disconnect(); }} }}).observe(document, {{ childList: true }})'); ev = pg.evaluate
                bad = await ev(LAYOUT, '.wp') + [x for x in await ev(TILES) if 'events of today' not in x]
                ok(f'{size[0]}x{size[1]} {pct} % main view', not bad, bad)
                await pg.click('.wp-card-head .wp-plus >> nth=0'); await pg.wait_for_timeout(150)
                ok(f'{size[0]}x{size[1]} {pct} % event form', not await ev(LAYOUT, '.wp-dlg'), await ev(LAYOUT, '.wp-dlg'))
                if SHOTS:
                    await pg.click('.wp-x'); await pg.screenshot(path=os.path.join(SHOTS, f'{size[0]}x{size[1]}-text-{pct}.png'))
                await ctx.close()

        print('— Languages')
        ctx, pg = await open_page((960, 564), '?lang=de'); bad = await pg.evaluate(LAYOUT, '.wp') + await pg.evaluate(TILES) + await pg.evaluate(LINES); ok('German main view, 8 inches', not bad, bad); ok('all German texts exist', not await pg.evaluate('window.__miss')); await ctx.close()
        ctx, pg = await open_page((960, 564), '?lang=en&clock=12h&region=en-US'); bad = await pg.evaluate(LAYOUT, '.wp') + await pg.evaluate(LINES); ok('12-hour clock, 8 inches', not bad, bad); await ctx.close()
        ok('no script errors', not errors, errors)
        await browser.close()
    srv.shutdown()
    print(f'\n{len(failed)} failed' if failed else '\nAll checks passed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
