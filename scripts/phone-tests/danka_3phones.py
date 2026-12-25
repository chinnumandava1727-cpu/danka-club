# 3 Danka players on slow phones through a 150 ms link: deal, cut, bet, show, next game, Placecut; one dropout.
import asyncio, time, json, random, sys
from playwright.async_api import async_playwright
BASE = 'http://127.0.0.1:8788/'; PLAY = int(sys.argv[1]) if len(sys.argv) > 1 else 200
T0 = time.time(); S = {'bet': [], 'deal': [], 'stuck': [], 'errors': [], 'enter': {}, 'games': set()}
def L(*a): print(f'{time.time()-T0:6.1f}', *a, flush=True)
last = {'t': time.time(), 'sig': ''}
async def phone(p, n):
    b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True); pg = await ctx.new_page()
    pg.on('pageerror', lambda e: S['errors'].append(f'{n}: {e}'))
    cdp = await ctx.new_cdp_session(pg); await cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
    await pg.goto(BASE); await pg.fill('#name-input', n); await pg.click('text=Continue'); await pg.click('[data-game=danka]'); await pg.wait_for_timeout(500); return b, ctx, pg
async def vis(pg, sel):
    l = pg.locator(sel)
    try: return await l.count() > 0 and await l.first.is_visible() and await l.first.is_enabled()
    except Exception: return False
async def tap(pg, sel):
    # a real finger tap on whatever is on top there (a click would refuse the pulsing deck, and would miss a card lying over a button)
    b = await pg.locator(sel).first.bounding_box(timeout=1500); await pg.touchscreen.tap(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
async def player(pg, n, ctx, drop_at=None):
    t0 = time.time(); done = False
    while time.time() - t0 < PLAY:
        await asyncio.sleep(0.2)
        if drop_at and not done and time.time() - t0 > drop_at:
            L(n, 'OFFLINE 8 s'); await ctx.set_offline(True); await asyncio.sleep(8); await ctx.set_offline(False); done = True; continue
        try:
            for sel in ['#deck.pulse', '.choose-panel button:has-text("Highest")', '.ab.cut-stop:has-text("STOP")', '.sheet.on button:has-text("Next game")', '.sheet.on button:has-text("Go to Placecut")', 'button:has-text("NEXT GAME")', 'button:has-text("GO TO PLACECUT")', 'button:has-text("Go to Placecut")', 'button.btn.gold:has-text("Start next")']:
                if await vis(pg, sel):
                    t = time.time(); await tap(pg, sel)
                    if sel == '#deck.pulse': S['deal'].append(1)
                    await asyncio.sleep(0.4); break
            else:
                if await vis(pg, '.ab.show') and random.random() < 0.25:
                    await pg.click('.ab.show', timeout=1500); continue
                if await vis(pg, '.ab.chaal:not(:has-text("Borrow"))'):
                    pot0 = await pg.evaluate("() => document.body.innerText.match(/POT\\s*(\\d+)/)?.[1]")
                    t = time.time(); await pg.click('.ab.chaal', timeout=1500)
                    try:
                        await pg.wait_for_function(f"() => document.body.innerText.match(/POT\\s*(\\d+)/)?.[1] !== '{pot0}'", timeout=8000); S['bet'].append(round((time.time()-t)*1000))
                    except Exception: L(n, 'BET not shown in 8 s'); S['stuck'].append(n + ' bet'); await pg.screenshot(path=f'/tmp/dk_{n}_bet.png')
                elif await vis(pg, '.ab.pack'):
                    await pg.click('.ab.pack', timeout=1500)
        except Exception as e:
            pass
async def watchdog(pgs):
    while True:
        await asyncio.sleep(1)
        sig = []
        for pg in pgs:
            try: sig.append(await pg.evaluate("() => document.body.innerText.slice(0, 400)"))
            except Exception: sig.append('?')
        s = json.dumps(sig)
        if s != last['sig']: last.update(t=time.time(), sig=s)
        elif time.time() - last['t'] > 45:
            L('STUCK 45 s'); S['stuck'].append('table'); last['t'] = time.time()
            for i, pg in enumerate(pgs): await pg.screenshot(path=f'/tmp/dk_stuck_{i}.png')
async def main():
    async with async_playwright() as p:
        (bA, cA, A), (bB, cB, B), (bC, cC, C) = await asyncio.gather(phone(p, 'Asha'), phone(p, 'Bala'), phone(p, 'Chandu'))
        t = time.time(); await A.click('text=Create Danka Room'); await A.wait_for_timeout(300); await A.click('.sheet.on .size-btn >> nth=1')
        await A.wait_for_selector('text=Room code', timeout=20000); S['enter']['create'] = round((time.time()-t)*1000)
        code = await A.evaluate("() => document.body.innerText.match(/Room code\\s*\\n?\\s*([A-Z2-9]{6})/)[1]"); L('room', code)
        async def join(pg, n):
            await pg.click('text=Join Room'); await pg.fill('#code-input', code); t = time.time(); await pg.click('text=Join table')
            await pg.wait_for_selector('text=Room code', timeout=20000); S['enter'][n] = round((time.time()-t)*1000)
        await asyncio.gather(join(B, 'Bala'), join(C, 'Chandu')); L('entrance', S['enter'])
        await A.wait_for_timeout(800); await A.click('button.btn.gold:has-text("Start")')
        wd = asyncio.create_task(watchdog([A, B, C]))
        await asyncio.gather(player(A, 'Asha', cA), player(B, 'Bala', cB, drop_at=50), player(C, 'Chandu', cC))
        wd.cancel()
        for i, pg in enumerate((A, B, C)): await pg.screenshot(path=f'/tmp/dk_end_{i}.png')
        for b in (bA, bB, bC): await b.close()
    q = lambda a, f: sorted(a)[min(len(a)-1, int(len(a)*f))] if a else None
    print('RESULT', json.dumps({'enter': S['enter'], 'bet_ms': {'n': len(S['bet']), 'med': q(S['bet'], .5), 'p90': q(S['bet'], .9), 'max': max(S['bet'] or [0])}, 'deals': len(S['deal']), 'stuck': S['stuck'], 'errors': S['errors'][:6]}, indent=1))
asyncio.run(main())
