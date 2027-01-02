"""Installs the module into a real, empty Yuvomi and tries the things the test page cannot prove.

Never point this at a Yuvomi with real data: it creates accounts and entries. How to start a throw-away one
(Yuvomi needs Node 24.12 or later; `npm install node@24` in an empty folder also provides it):
  git clone --depth 1 https://github.com/ulsklyc/yuvomi.git /tmp/yuvomi && cd /tmp/yuvomi
  npm ci --ignore-scripts && npm run build && mkdir -p /tmp/yv-modules
  PORT=3100 NODE_ENV=development SESSION_SECRET=only-for-this-test-only-for-this-test DB_PATH=/tmp/yv.db \
  MODULES_DIR=/tmp/yv-modules MODULES_ALLOW_WEB_INSTALL=true node server/index.js
Then: python3 dev/check_yuvomi.py http://localhost:3100
"""
import asyncio, io, json, os, re, sys, zipfile
from datetime import date, timedelta
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3100'
if not re.match(r'https?://(localhost|127\.0\.0\.1)(:\d+)?$', URL):
    sys.exit('Only for a throw-away Yuvomi on this computer.')
PW = 'only-for-this-test-1'
failed = []


def ok(name, good, detail=''):
    print(('ok    ' if good else 'FAIL  ') + name + ('' if good else f'   {str(detail)[:400]}'))
    if not good:
        failed.append(name)


def zipball():
    """The repository as GitHub packs it: everything below one folder."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        for d, dirs, files in os.walk(ROOT):
            dirs[:] = [x for x in dirs if x not in ('.git', '__pycache__', 'shots')]
            for f in files:
                p = os.path.join(d, f)
                z.write(p, 'yuvomi-wall-planner-abc1234/' + os.path.relpath(p, ROOT))
    return buf.getvalue()


CALL = '''async ([m, p, b]) => { const c = document.cookie.split('; ').find((x) => x.startsWith('csrf-token='))?.slice(11) || '';
  const r = await fetch('/api/v1' + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(c) }, body: b == null ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch {} return [r.status, j]; }'''


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'])

        async def login(user, size=(1280, 800)):
            c = await b.new_context(viewport={'width': size[0], 'height': size[1]}, has_touch=True, locale='en-GB', timezone_id='Europe/Berlin', permissions=['camera'])
            pg = await c.new_page()
            await pg.goto(URL + '/login')
            pg.api = lambda m, path, body=None: pg.evaluate(CALL, [m, path, body])
            if user:
                r = await pg.api('POST', '/auth/login', {'username': user, 'password': PW})
                if r[0] != 200:
                    raise SystemExit(f'login {user}: {r}')
            return pg

        guest = await login(None)
        r = await guest.api('POST', '/auth/setup', {'username': 'anna', 'display_name': 'Anna', 'password': PW, 'language': 'en', 'timezone': 'Europe/Berlin'})
        ok('empty Yuvomi set up', r[0] == 201, r)
        anna = await login('anna')
        ids = {'anna': 1}
        for name, role in (('ben', 'parent'), ('cleo', 'child'), ('tablet', 'other'), ('hall', 'other')):
            r = await anna.api('POST', '/auth/users', {'username': name, 'display_name': name.capitalize(), 'password': PW, 'role': 'member', 'family_role': role, 'avatar_color': '#EC4899'})
            ids[name] = (r[1].get('user') or r[1].get('data') or r[1]).get('id')
            ok(f'account {name}', r[0] == 201 and ids[name], r)

        r = await anna.evaluate('''async (b64) => { const c = decodeURIComponent(document.cookie.split('; ').find((x) => x.startsWith('csrf-token='))?.slice(11) || '');
          const u = Uint8Array.from(atob(b64), (x) => x.charCodeAt(0)); const r = await fetch('/api/v1/modules/install/zip', { method: 'POST', headers: { 'Content-Type': 'application/zip', 'X-CSRF-Token': c }, body: u }); return [r.status, await r.json()]; }''', __import__('base64').b64encode(zipball()).decode())
        ok('module installs from the repository archive', r[0] == 201, r)
        r = await anna.api('PATCH', '/modules/wall-planner', {'enabled': True})
        ok('module can be switched on', r[0] == 200, r)

        cat = (await anna.api('GET', '/permissions/catalog'))[1]
        keys = [m['key'] for m in (cat.get('data') or cat)['modules']]
        ok('own permission exists', 'ext:wall-planner' in keys, keys)
        want = {'calendar': 'write', 'tasks': 'write', 'shopping': 'write', 'notes': 'write', 'waste': 'read', 'ext:wall-planner': 'write'}
        r = await anna.api('PUT', f'/permissions/user/{ids["tablet"]}', {'modules': {k: want.get(k, 'none') for k in keys}, 'widgets': {}, 'capabilities': {}})
        ok('permissions from the README can be set', r[0] == 200, r)
        await anna.api('PUT', f'/permissions/user/{ids["hall"]}', {'modules': {k: want.get(k, 'none') for k in keys}, 'widgets': {}, 'capabilities': {}})
        empty = await login('anna')
        wrong = []
        empty.on('pageerror', lambda e: wrong.append(str(e)))
        await empty.goto(URL + '/m/wall-planner?kiosk=1'); await empty.wait_for_selector('.wp-grid', timeout=20000); await empty.wait_for_timeout(2500)
        text = await empty.evaluate('document.querySelector(".wp").innerText')
        ok('empty household: calm view without errors', not wrong and '0°' not in text and 'undefined' not in text and 'NaN' not in text, (wrong, text))
        if '--shot' in sys.argv:
            await empty.screenshot(path='/tmp/yuvomi-empty.png')
        lists = (await anna.api('GET', '/shopping'))[1]['data']
        print('         shopping lists in a new Yuvomi:', len(lists))
        if not lists:
            await anna.api('POST', '/shopping', {'name': 'Groceries'})
        await anna.api('POST', '/tasks', {'title': 'Water the plants', 'assigned_to': [ids['anna'], ids['ben']], 'due_date': str(date.today())})

        picture = await anna.evaluate("(() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#FDE68A'; g.fillRect(0, 0, 256, 256); return c.toDataURL('image/jpeg'); })()")
        r = await anna.api('PATCH', '/auth/me/profile', {'avatar_data': picture})
        ok('profile picture can be set', r[0] == 200, r)

        tab = await login('tablet')
        errors = []
        tab.on('pageerror', lambda e: errors.append(str(e)))
        tab.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        tab.on('response', lambda x: errors.append(f'{x.status} {x.url}') if x.status >= 400 else None)
        await tab.goto(URL + '/m/wall-planner?kiosk=1')
        await tab.wait_for_selector('.wp-grid', timeout=20000)
        await tab.wait_for_timeout(2500)
        text = await tab.evaluate('document.querySelector(".wp").innerText')
        ok('opens with real data', 'Water the plants' in text, text[:300])
        faces = await tab.locator('.wp-task:has-text("Water the plants") .wp-face').evaluate_all('(l) => l.map((f) => { const i = f.querySelector("img"); return i ? (i.complete ? i.naturalWidth : 0) : f.textContent; })')
        ok('profile picture of Anna, letter of Ben', faces == [256, 'B'], faces)
        ok('covers the whole screen in kiosk mode', await tab.evaluate('(() => { const r = document.querySelector(".wp").getBoundingClientRect(); return r.left === 0 && r.top === 0 && r.width === innerWidth && r.height === innerHeight; })()'))

        async def pin(code):
            for d in code:
                await tab.click(f'.wp-pin-key:text-is("{d}")')
            await tab.wait_for_timeout(1200)

        await tab.click('.wp-nav-gear'); await tab.wait_for_timeout(800)
        await pin('1234'); await pin('1234')
        ok('PIN set, settings open', bool(await tab.query_selector('.wp-dlg--set')))
        await tab.click('.wp-row:has(.wp-lbl:text-is("Tablet (this tablet)")) .wp-switch'); await tab.click('.wp-dlg .wp-btn-pri'); await tab.wait_for_timeout(1200)
        note = [n for n in (await tab.api('GET', '/notes'))[1]['data'] if 'wall-planner:1' in (n.get('content') or '')]
        ok('one settings note, locked and visible to all', len(note) == 1 and note[0].get('locked') and note[0].get('visibility') == 'all', note)
        ben = await login('ben')
        body = {'content': 'PIN: 9999\n\nwall-planner:1 {}'}
        r = await ben.api('PUT', f'/notes/{note[0]["id"]}', body)
        ok('another member cannot change the note', r[0] == 403, r)
        r = await anna.api('PUT', f'/notes/{note[0]["id"]}', {**{k: note[0][k] for k in ('title',)}, 'content': note[0]['content'].replace('PIN: 1234', 'PIN: 4321')})
        ok('an administrator can', r[0] == 200, r)
        await tab.click('.wp-nav-gear'); await tab.wait_for_timeout(800); await pin('4321')
        ok('the new PIN works at once', bool(await tab.query_selector('.wp-dlg--set')))
        await tab.click('.wp-x')

        tomorrow = date.today() + timedelta(days=1)
        for title, rep, allday in (('Dentist', 'none', False), ('Gym weekly', 'weekly', False), ('Bins daily', 'daily', True)):
            await tab.click('.wp-card-head .wp-plus >> nth=0'); await tab.fill('.wp-dlg input[type=text]', title); await tab.fill('.wp-dlg input[type=date]', str(tomorrow))
            if allday:
                await tab.click('.wp-dlg .wp-switch')
            sel = await tab.query_selector_all('.wp-dlg select')
            await sel[0].select_option(rep); await sel[-1].select_option('60'); await tab.click('.wp-dlg .wp-btn-pri'); await tab.wait_for_timeout(1800)
            ev = [e for e in (await tab.api('GET', f'/calendar?from={tomorrow}&to={tomorrow}'))[1]['data'] if e['title'] == title]
            rem = (await tab.api('GET', f'/reminders/all?entity_type=event&entity_id={ev[0].get("series_id") or ev[0]["id"]}'))[1] if ev else None
            times = sorted(x['remind_at'] for x in (rem or {}).get('data') or [])
            ok(f'{title}: one reminder stored, for the first date', len(times) == 1 and times[0][:10] in (str(tomorrow), str(date.today())), (ev[:1], rem))
        note2 = [n for n in (await tab.api('GET', '/notes'))[1]['data'] if 'wall-planner:1' in (n.get('content') or '')][0]
        ok('settings kept, nothing else in the note', json.loads(re.search(r'wall-planner:1 (\{.*\})', note2['content'])[1])['hidden'] == [ids['tablet']], note2['content'])

        await tab.click('.wp-card--small .wp-plus'); await tab.fill('.wp-dlg input[type=text]', 'Aunt Rosa'); await tab.fill('.wp-dlg input[type=date]', f'2000-{tomorrow:%m-%d}'); await tab.click('.wp-dlg .wp-switch'); await tab.click('.wp-dlg .wp-btn-pri'); await tab.wait_for_timeout(1500)
        bd = (await tab.api('GET', '/birthdays'))[1]['data']
        ok('birthday with unknown year', len(bd) == 1 and bool(bd[0]['year_unknown']) and 'Aunt Rosa' in await tab.evaluate('document.querySelector(".wp-bd-list").innerText'), bd)
        await tab.fill('.wp-shop-input', 'Rice'); await tab.keyboard.press('Enter'); await tab.wait_for_timeout(1200)
        ok('shopping item added', 'Rice' in await tab.evaluate('document.querySelector(".wp-shop-list").innerText'))
        lid = (await anna.api('GET', '/shopping'))[1]['data'][0]['id']
        cats = [c['name'] for c in (await anna.api('GET', f'/shopping/{lid}/items'))[1]['categories']]; dairy = next((c for c in cats if c == 'Milchprodukte'), cats[0])
        r = await anna.api('POST', f'/shopping/{lid}/items', {'name': 'Milk', 'category': dairy, 'quantity': '2 l'})
        await anna.api('PATCH', f'/shopping/items/{r[1]["data"]["id"]}', {'is_checked': True})
        await tab.click('.wp-shop-input'); await tab.keyboard.type('mi'); await tab.wait_for_selector('.wp-shop-hint', timeout=5000); await tab.tap('.wp-shop-hint'); await tab.wait_for_timeout(1200)
        await tab.fill('.wp-shop-input', 'milk'); await tab.keyboard.press('Enter'); await tab.wait_for_timeout(1200)
        got = [(i['name'], i['category'], i['quantity']) for i in (await anna.api('GET', f'/shopping/{lid}/items'))[1]['data'] if i['name'].lower() == 'milk' and not i['is_checked']]
        ok('suggestion from an earlier item, same category, tapped and typed', sorted(got) == [('Milk', dairy, None), ('milk', dairy, None)] and dairy != 'Sonstiges', (got, cats))
        await tab.click('.wp-shop-item:has-text("Rice")'); await tab.click('[aria-label="Tick off: Water the plants"]'); await tab.wait_for_timeout(300); await tab.click('.wp-who-name:text-is("Ben")')
        await tab.wait_for_timeout(9500)
        task = [t for t in (await anna.api('GET', '/tasks?status=done'))[1]['data'] if t['title'] == 'Water the plants']
        ok('task done by the chosen person', bool(task) and task[0]['status'] == 'done', task)
        lid = (await anna.api('GET', '/shopping'))[1]['data'][0]['id']
        items = (await anna.api('GET', f'/shopping/{lid}/items'))[1]['data']
        ok('shopping item ticked off', any(i['name'] == 'Rice' and i['is_checked'] for i in items), items)
        # PIN for new entries, last because it stays on
        await tab.click('.wp-nav-gear'); await tab.wait_for_timeout(800); await pin('4321')
        await tab.click('.wp-set-tab:text-is("PIN")')
        for name in ('events', 'tasks', 'shopping items', 'birthdays'):
            await tab.click(f'.wp-row:has(.wp-lbl:text-is("PIN for new {name}")) .wp-switch')
        await tab.click('.wp-dlg .wp-btn-pri'); await tab.wait_for_timeout(1500)
        for name, plus in (('event', '.wp-card--today .wp-plus'), ('task', '.wp-col--mid .wp-plus'), ('birthday', '.wp-card--small .wp-plus')):
            await tab.click(plus); await tab.wait_for_timeout(800); asked = bool(await tab.query_selector('.wp-dlg--pin')) and not await tab.query_selector('.wp-dlg--form')
            await pin('4321'); ok(f'new {name}: PIN first, then the form', asked and bool(await tab.query_selector('.wp-dlg--form'))); await tab.click('.wp-x')
        await tab.fill('.wp-shop-input', 'Salt'); await tab.keyboard.press('Enter'); await tab.wait_for_timeout(800)
        names = lambda: tab.evaluate('document.querySelector(".wp-shop-list").innerText')
        asked = bool(await tab.query_selector('.wp-dlg--pin')) and 'Salt' not in await names(); await pin('4321'); await tab.wait_for_timeout(800)
        ok('new shopping item: PIN first, then it is added', asked and 'Salt' in await names(), await names())
        await tab.fill('.wp-shop-input', 'Tea'); await tab.keyboard.press('Enter'); await tab.wait_for_timeout(1200)
        ok('the next item needs no PIN', 'Tea' in await names() and not await tab.query_selector('.wp-dlg--pin'))
        # Another PIN length, there and back
        old = '4321'
        for new in ('123456', '2468'):
            await tab.click('.wp-nav-gear'); await tab.wait_for_timeout(800); await pin(old); await tab.click('.wp-set-tab:text-is("PIN")')
            await tab.select_option('.wp-row:has(.wp-lbl:text-is("PIN length")) select', str(len(new))); await tab.wait_for_timeout(300); await pin(new); await pin(new)
            text = [n for n in (await tab.api('GET', '/notes'))[1]['data'] if 'wall-planner:1' in (n.get('content') or '')][0]['content']
            await tab.click('.wp-col--mid .wp-plus'); await tab.wait_for_timeout(800); await pin(new)
            ok(f'PIN with {len(new)} digits: in the note, settings kept, opens the form', text.startswith(f'PIN: {new}\n') and '"pinTask":true' in text and bool(await tab.query_selector('.wp-dlg--form')), text); await tab.click('.wp-x')
            old = new
        await tab.click('.wp-nav-btn >> nth=1'); await tab.wait_for_timeout(1200)
        ok('mirror shows the camera', await tab.evaluate('(() => { const v = document.querySelector(".wp-view video"); return !!v && v.videoWidth > 0; })()')); await tab.keyboard.press('Escape')
        if '--shot' in sys.argv:
            await tab.wait_for_timeout(500); await tab.screenshot(path='/tmp/yuvomi-kiosk.png')
        expected = [e for e in errors if 'favicon' not in e]
        ok('no errors in the console, no refused requests', not expected, expected[:6])

        await tab.goto(URL + '/m/wall-planner'); await tab.wait_for_selector('.wp-grid'); await tab.wait_for_timeout(1500)
        ok('fits beside the Yuvomi menu', await tab.evaluate('(() => { const r = document.querySelector(".wp").getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1 && document.scrollingElement.scrollHeight <= innerHeight + 1; })()'))
        if '--shot' in sys.argv:
            await tab.screenshot(path='/tmp/yuvomi-menu.png')

        # A second tablet with its own account, then an update of the module
        async def notes():
            return {n['created_by']: n for n in (await anna.api('GET', '/notes'))[1]['data'] if 'wall-planner:1' in (n.get('content') or '')}

        async def gear(pg, code):
            await pg.click('.wp-nav-gear'); await pg.wait_for_timeout(800)
            for d in code:
                await pg.click(f'.wp-pin-key:text-is("{d}")')
            await pg.wait_for_timeout(1200)
            return bool(await pg.query_selector('.wp-dlg--set'))
        first = (await notes())[ids['tablet']]
        hall = await login('hall')
        await hall.goto(URL + '/m/wall-planner?kiosk=1'); await hall.wait_for_selector('.wp-grid', timeout=20000); await hall.wait_for_timeout(1500)
        ok('second tablet: the existing PIN opens its settings', await gear(hall, '2468'))
        await hall.click('.wp-dlg .wp-btn-pri'); await hall.wait_for_timeout(1500)
        await gear(hall, '2468'); await hall.click('.wp-set-tab:text-is("PIN")'); await hall.click('.wp-set-pin'); await hall.wait_for_timeout(300)
        for _ in range(2):
            for d in '1111':
                await hall.click(f'.wp-pin-key:text-is("{d}")')
            await hall.wait_for_timeout(1200)
        now = await notes()
        ok('second tablet: own note with its name and PIN, the first one untouched', len(now) == 2 and now[ids['tablet']] == first and now[ids['hall']]['title'].endswith('(Hall)') and now[ids['hall']]['content'].startswith('PIN: 1111\n'), now)
        ok('the first note has the name of its tablet', first['title'].endswith('(Tablet)'), first['title'])
        r = await anna.evaluate('''async (b64) => { const c = decodeURIComponent(document.cookie.split('; ').find((x) => x.startsWith('csrf-token='))?.slice(11) || '');
          const u = Uint8Array.from(atob(b64), (x) => x.charCodeAt(0)); const r = await fetch('/api/v1/modules/install/zip?overwrite=1', { method: 'POST', headers: { 'Content-Type': 'application/zip', 'X-CSRF-Token': c }, body: u }); return [r.status, await r.json()]; }''', __import__('base64').b64encode(zipball()).decode())
        on = await anna.api('PATCH', '/modules/wall-planner', {'enabled': True})
        opened = []
        for pg, code in ((tab, '2468'), (hall, '1111')):
            await pg.goto(URL + '/m/wall-planner?kiosk=1'); await pg.wait_for_selector('.wp-grid', timeout=20000); await pg.wait_for_timeout(1500)
            opened.append(await gear(pg, code))
        ok('module replaced by an update: both tablets keep their PIN and settings', r[0] == 201 and r[1].get('replaced') and on[0] == 200 and opened == [True, True] and await notes() == now, (r, on, opened))
        await b.close()
    print(f'\n{len(failed)} failed' if failed else '\nAll checks against a real Yuvomi passed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
