# 3 players on simulated low-end phones (CPU x4 slower) through a 150 ms round-trip link. Measures tap→screen times,
# entrance time, a timed-out turn, an 8 s dropout, and flags any table that stops moving.
import asyncio, time, json, sys
from playwright.async_api import async_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8788/'
CPU = float(sys.argv[2]) if len(sys.argv) > 2 else 4
PLAY_SECS = int(sys.argv[3]) if len(sys.argv) > 3 else 150
T0 = time.time(); log = []; stats = {'drop': [], 'pick': [], 'under': [], 'enter': {}, 'stuck': [], 'errors': [], 'toasts': []}
def L(*a): print(f'{time.time()-T0:6.1f}', *a, flush=True)
VAL = {'A':1,'T':10,'J':10,'Q':10,'K':10,'X':0}
def val(c): return VAL.get(c[0], int(c[0]) if c[0].isdigit() else 10)
last_change = {'t': time.time(), 'sig': ''}

async def phone(p, name, cpu):
    b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: stats['errors'].append(f'{name}: {e}'))
    pg.on('console', lambda m: m.type == 'error' and stats['errors'].append(f'{name} console: {m.text[:200]}'))
    cdp = await ctx.new_cdp_session(pg)
    await cdp.send('Emulation.setCPUThrottlingRate', {'rate': cpu})
    await pg.goto(BASE); await pg.fill('#name-input', name); await pg.click('text=Continue')
    await pg.click('[data-game=leastcount]'); await pg.wait_for_timeout(500)
    return b, ctx, pg

async def hand(pg):
    return await pg.eval_on_selector_all('#lc-hand [data-card]', 'els => els.map(e => e.dataset.card)')

async def status(pg):
    try: return await pg.inner_text('.g-leastcount .lc-status', timeout=500)
    except Exception: return ''

async def player(pg, name, ctx, idle_turn=None, drop_at=None):
    turns = 0; t_start = time.time(); offline_done = False
    while time.time() - t_start < PLAY_SECS:
        await asyncio.sleep(0.15)
        if drop_at and not offline_done and time.time() - t_start > drop_at:
            L(name, 'GOES OFFLINE 8 s'); await ctx.set_offline(True); await asyncio.sleep(8); await ctx.set_offline(False); offline_done = True
            t_back = time.time()
            try:
                await pg.wait_for_function("() => !document.querySelector('.status-banner')", timeout=20000)
                L(name, f'back online, banner cleared after {time.time()-t_back:.1f}s')
                stats['reconnect'] = round(time.time()-t_back, 2)
            except Exception: L(name, 'STILL SHOWING RECONNECT 20 s after network returned'); stats['stuck'].append(f'{name} reconnect')
            continue
        # next round / result
        for sel in ['.g-leastcount button:has-text("NEXT ROUND")', '.g-leastcount button:has-text("Next round")']:
            btn = pg.locator(sel)
            if await btn.count() and await btn.first.is_visible() and await btn.first.is_enabled():
                try: await btn.first.click(timeout=1000); L(name, 'tapped next round')
                except Exception: pass
        st = await status(pg)
        if not st: continue
        if st.startswith('Pick one card') or st.startswith('Three of a kind'):
            h = await hand(pg); n0 = len(h); t = time.time()
            try:
                await pg.click('.g-leastcount .lc-btn.blue', timeout=2000)
                await pg.wait_for_function(f"() => document.querySelectorAll('#lc-hand [data-card]').length > {n0}", timeout=8000)
                stats['pick'].append(round((time.time()-t)*1000)); 
            except Exception as e: L(name, 'PICK did not land in 8 s:', str(e)[:80]); stats['stuck'].append(f'{name} pick')
            continue
        if ('Your turn' in st or 'Hurry' in st) and 'select' in st or 'drop cards' in st:
            turns += 1
            if idle_turn and turns == idle_turn:
                L(name, 'IDLES this turn to test the timer'); t = time.time()
                try:
                    await pg.wait_for_function("() => !/Your turn|Hurry/.test(document.querySelector('.g-leastcount .lc-status')?.textContent||'')", timeout=40000)
                    stats['timeout_turn_ended_after'] = round(time.time()-t, 1); L(name, f'timer ended the turn after {time.time()-t:.1f}s')
                except Exception: L(name, 'TIMER DID NOT END THE TURN in 40 s'); stats['stuck'].append(f'{name} timer')
                continue
            under = pg.locator('.g-leastcount .lc-under.ready')
            if await under.count() and await under.is_enabled():
                t = time.time(); await under.click()
                try:
                    await pg.wait_for_function("() => /UNDER|won|Wrong/.test(document.body.innerText)", timeout=5000); stats['under'].append(round((time.time()-t)*1000))
                except Exception: pass
                continue
            h = await hand(pg)
            if not h: continue
            c = sorted(h, key=val)[-1]; t = time.time()
            try:
                await pg.click(f'#lc-hand [data-card="{c}"]', timeout=2000)
                await pg.click('.g-leastcount .lc-drop', timeout=2000)
                t_tap = time.time()
                await pg.wait_for_function(f"() => !document.querySelector('#lc-hand [data-card=\"{c}\"]')", timeout=8000)
                stats['drop'].append(round((time.time()-t_tap)*1000))
            except Exception as e: L(name, 'DROP did not land in 8 s:', str(e)[:100]); stats['stuck'].append(f'{name} drop'); await pg.screenshot(path=f'/tmp/perf_{name}_drop.png')

async def watchdog(pgs):
    while True:
        await asyncio.sleep(1)
        sig = []
        for pg in pgs:
            try: sig.append(await pg.evaluate("() => (document.querySelector('.g-leastcount .lc-status')?.textContent||'') + '|' + (document.querySelector('.g-leastcount .lc-last')?.textContent||'') + '|' + document.querySelectorAll('#lc-hand [data-card]').length"))
            except Exception: sig.append('?')
        s = json.dumps(sig)
        if s != last_change['sig']: last_change.update(t=time.time(), sig=s)
        elif time.time() - last_change['t'] > 40:
            L('STUCK: no change for 40 s', s); stats['stuck'].append('table ' + s)
            for i, pg in enumerate(pgs): await pg.screenshot(path=f'/tmp/perf_stuck_{i}.png')
            last_change['t'] = time.time()

async def main():
    async with async_playwright() as p:
        (bA, cA, A), (bB, cB, B), (bC, cC, C) = await asyncio.gather(phone(p, 'Asha', CPU), phone(p, 'Bala', CPU), phone(p, 'Chandu', CPU))
        t = time.time(); await A.click('text=Create Least Count Room'); await A.wait_for_timeout(300)
        if await A.locator('.sheet.on button:has-text("I know the game")').count(): await A.click('.sheet.on button:has-text("I know the game")'); await A.wait_for_timeout(300)
        await A.click('.sheet.on .size-btn >> nth=1'); await A.wait_for_selector('.lc-limit', timeout=20000)
        stats['enter']['create'] = round((time.time()-t)*1000)
        code = (await A.inner_text('.g-leastcount .code, .g-leastcount [class*=code] b, .g-leastcount .room-code')).strip() if False else None
        code = await A.evaluate("() => { const m = document.body.innerText.match(/Room code\\s*\\n?\\s*([A-Z2-9]{6})/); return m && m[1]; }")
        L('room', code)
        async def join(pg, nm):
            await pg.click('text=Join Room'); await pg.fill('#code-input', code)
            t = time.time(); await pg.click('text=Join table'); await pg.wait_for_selector('.lc-limit', timeout=20000)
            stats['enter'][nm] = round((time.time()-t)*1000)
        await asyncio.gather(join(B, 'Bala'), join(C, 'Chandu'))
        L('entrance ms', stats['enter'])
        await A.wait_for_timeout(800)
        await A.click('text=Start tournament')
        for pg in (A, B, C): await pg.set_viewport_size({'width': 844, 'height': 390})
        wd = asyncio.create_task(watchdog([A, B, C]))
        await asyncio.gather(player(A, 'Asha', cA), player(B, 'Bala', cB, drop_at=45), player(C, 'Chandu', cC, idle_turn=2))
        wd.cancel()
        for i, pg in enumerate((A, B, C)): await pg.screenshot(path=f'/tmp/perf_end_{i}.png')
        for b in (bA, bB, bC): await b.close()
    q = lambda a, f: sorted(a)[min(len(a)-1, int(len(a)*f))] if a else None
    print('RESULT', json.dumps({'enter_ms': stats['enter'], 'drop_ms': {'n': len(stats['drop']), 'med': q(stats['drop'], .5), 'p90': q(stats['drop'], .9), 'max': max(stats['drop'] or [0])},
      'pick_ms': {'n': len(stats['pick']), 'med': q(stats['pick'], .5), 'p90': q(stats['pick'], .9), 'max': max(stats['pick'] or [0])},
      'under_ms': stats['under'], 'timeout_turn_ended_after': stats.get('timeout_turn_ended_after'), 'reconnect_s': stats.get('reconnect'), 'stuck': stats['stuck'], 'errors': stats['errors'][:8]}, indent=1))
asyncio.run(main())
