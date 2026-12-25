# Rummy or Poker with 3 players on simulated low-end phones (CPU x4 slower) through a 150 ms round-trip link: join by
# code, play by tapping, an 8 s dropout, one timed-out turn. Flags any table that stops moving for 45 s.
#   python3 scripts/phone-tests/cards_3phones.py rummy|poker [http://127.0.0.1:8788/] [cpu 4] [seconds 150]
import asyncio, json, random, sys, time
from playwright.async_api import async_playwright
GAME = sys.argv[1] if len(sys.argv) > 1 else 'rummy'
BASE = sys.argv[2] if len(sys.argv) > 2 else 'http://127.0.0.1:8788/'
CPU = float(sys.argv[3]) if len(sys.argv) > 3 else 4
SECS = int(sys.argv[4]) if len(sys.argv) > 4 else 150
T0 = time.time(); S = {'enter': {}, 'move': [], 'stuck': [], 'errors': [], 'rounds': 0}; last = {'t': time.time(), 'sig': ''}
def L(*a): print(f'{time.time()-T0:6.1f}', *a, flush=True)
TABLE = '.rm-hand' if GAME == 'rummy' else '.pk-table'

async def phone(p, n):
    b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = await b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
    await ctx.add_init_script("localStorage.setItem('rm-trained','1');localStorage.setItem('pk-trained','1')")
    pg = await ctx.new_page(); pg.on('pageerror', lambda e: S['errors'].append(f'{n}: {e}'))
    await (await ctx.new_cdp_session(pg)).send('Emulation.setCPUThrottlingRate', {'rate': CPU})
    await pg.goto(BASE); await pg.fill('#name-input', n); await pg.click('text=Continue'); await pg.click(f'[data-game={GAME}]'); await pg.wait_for_timeout(500)
    return b, ctx, pg

async def sig(pg):
    return await pg.evaluate("() => (document.querySelector('.rm-table,.pk-table')?.innerText || document.body.innerText).slice(0,600)")

async def can(pg, sel):
    l = pg.locator(sel)
    try: return await l.count() > 0 and await l.first.is_visible() and await l.first.is_enabled()
    except Exception: return False

async def player(pg, n, ctx, drop_at=None, idle=None):
    t0 = time.time(); dropped = False; turns = 0
    async def timed(tap, js):
        t = time.time(); await tap()
        try: await pg.wait_for_function(js, timeout=8000); S['move'].append(round((time.time() - t) * 1000))
        except Exception: L(n, 'MOVE NOT SHOWN in 8 s'); S['stuck'].append(f'{n} move'); await pg.screenshot(path=f'/tmp/cards_{n}.png')
    while time.time() - t0 < SECS:
        await asyncio.sleep(0.2)
        if drop_at and not dropped and time.time() - t0 > drop_at:
            L(n, 'OFFLINE 8 s'); await ctx.set_offline(True); await asyncio.sleep(8); await ctx.set_offline(False); dropped = True; t = time.time()
            try: await pg.wait_for_function("() => !document.querySelector('.k-net')", timeout=20000); S['reconnect_s'] = round(time.time() - t, 1); L(n, 'back after', S['reconnect_s'])
            except Exception: S['stuck'].append(f'{n} reconnect')
            continue
        try:
            if await can(pg, 'button:has-text("Deal now")'): await pg.locator('button:has-text("Deal now")').first.click(timeout=1000); S['rounds'] += 1; await asyncio.sleep(1); continue
            if GAME == 'rummy':
                st = await pg.inner_text('.k-status', timeout=500) if await pg.locator('.k-status').count() else ''
                if 'draw from' in st:
                    turns += 1
                    if turns == idle:
                        t = time.time(); L(n, 'idles this turn'); await pg.wait_for_function("() => !/draw from/.test(document.querySelector('.k-status')?.textContent||'')", timeout=60000); S['idle_turn_ended_s'] = round(time.time() - t, 1); continue
                    c = await pg.locator('.rm-hand [data-card]').count()
                    await timed(lambda: pg.click('#rm-deck, .rm-pile >> nth=0', timeout=1500), f"() => document.querySelectorAll('.rm-hand [data-card]').length > {c}")
                elif await can(pg, '.rm-acts .k-btn.red') or 'discard' in st.lower():
                    cards = pg.locator('.rm-hand [data-card]'); k = await cards.count() - 1; box = await cards.nth(k).bounding_box()
                    if not await can(pg, '.rm-acts .k-btn.red'): await pg.touchscreen.tap(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); await asyncio.sleep(0.25)
                    if await can(pg, '.rm-acts .k-btn.red'): await timed(lambda: pg.click('.rm-acts .k-btn.red', timeout=1500), f"() => document.querySelectorAll('.rm-hand [data-card]').length <= {k}")
            else:
                if await can(pg, '.pk-acts .k-btn.red'):
                    turns += 1
                    if turns == idle:
                        t = time.time(); L(n, 'idles this turn'); await pg.wait_for_function("() => !document.querySelector('.pk-acts .k-btn.red')", timeout=60000); S['idle_turn_ended_s'] = round(time.time() - t, 1); continue
                    r = random.random(); sel = '.pk-acts .k-btn.red' if r < 0.12 else '.pk-acts .k-btn.blue'
                    if r > 0.85 and await can(pg, '.pk-raisebtn'): await pg.click('.pk-raisebtn', timeout=1000); await asyncio.sleep(0.2); sel = '.pk-confirm'
                    await timed(lambda: pg.click(sel, timeout=1500), "() => !document.querySelector('.pk-acts .k-btn.red') && !document.querySelector('.pk-confirm')")
        except Exception as e:
            if 'Timeout' not in str(e): S['errors'].append(f'{n} test: {str(e)[:120]}')

async def watchdog(pgs):
    while True:
        await asyncio.sleep(1)
        s = json.dumps([await sig(pg) for pg in pgs])
        if s != last['sig']: last.update(t=time.time(), sig=s)
        elif time.time() - last['t'] > 45:
            L('STUCK 45 s'); S['stuck'].append('table'); last['t'] = time.time()
            for i, pg in enumerate(pgs): await pg.screenshot(path=f'/tmp/cards_stuck_{i}.png')

async def main():
    async with async_playwright() as p:
        ph = await asyncio.gather(phone(p, 'Asha'), phone(p, 'Bala'), phone(p, 'Chandu')); A, B, C = (x[2] for x in ph)
        t = time.time(); await A.click('text=/^Create .* Room$/'); await A.wait_for_selector('.room-code', timeout=20000); S['enter']['create'] = round((time.time() - t) * 1000)
        code = (await A.inner_text('.room-code')).strip(); L('room', code)
        async def join(pg, n):
            await pg.click('text=Join Room'); await pg.fill('#code-input', code); t = time.time(); await pg.click('text=Join table'); await pg.wait_for_selector('.room-code', timeout=20000); S['enter'][n] = round((time.time() - t) * 1000)
        await asyncio.gather(join(B, 'Bala'), join(C, 'Chandu')); L('entrance ms', S['enter'])
        await A.wait_for_timeout(700); await A.click('button.btn.gold:has-text("Start")'); await A.wait_for_selector(TABLE, timeout=15000)
        wd = asyncio.create_task(watchdog([A, B, C]))
        # smoothness while cards fly: gaps between drawn frames on one phone
        fr = asyncio.create_task(A.evaluate("() => new Promise((ok) => { const g = []; let l = performance.now(); const t0 = l; const f = (t) => { g.push(t - l); l = t; if (t - t0 < 20000) requestAnimationFrame(f); else ok(g); }; requestAnimationFrame(f); })"))
        await asyncio.gather(player(A, 'Asha', ph[0][1]), player(B, 'Bala', ph[1][1], drop_at=45), player(C, 'Chandu', ph[2][1], idle=2)); wd.cancel()
        g = sorted(await fr); S['frame_ms'] = {'median': round(g[len(g) // 2], 1), 'p95': round(g[int(len(g) * .95)], 1), 'worst': round(g[-1])}
        for i, x in enumerate((A, B, C)): await x.screenshot(path=f'/tmp/cards_end_{i}.png')
        for x in ph: await x[0].close()
    m = sorted(S['move']); S['move'] = {'n': len(m), 'median_ms': m[len(m) // 2] if m else None, 'p90_ms': m[int(len(m) * .9)] if m else None}
    print('RESULT', json.dumps(S, indent=1))
asyncio.run(main())
