import json, sys, time
from playwright.sync_api import sync_playwright
out = '/home/claude/karion-3d/verify'
import os; os.makedirs(out, exist_ok=True)
logs = []
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl'])
    pg = b.new_page(viewport={'width':896,'height':504})
    pg.on('console', lambda m: logs.append((m.type, m.text[:300])))
    pg.on('pageerror', lambda e: logs.append(('pageerror', str(e)[:300])))
    t0 = time.time()
    pg.goto('http://127.0.0.1:4173/?dev', wait_until='load')
    pg.wait_for_function('window.__karion && window.__karion.ready', timeout=240000)
    print('ready after %.1fs' % (time.time()-t0))
    info = pg.evaluate('window.__karion.info'); print(json.dumps(info, indent=1)[:1800])
    tex = pg.evaluate('window.__karion.textureReport()'); print('textures', len(tex), tex)
    print('skin', pg.evaluate('window.__karion.skinProbe()'))
    res = {}
    def shot(name, p_):
        # real scroll through the page, then let the damped timeline settle
        pg.evaluate(f'window.__karion.scrollToProgress({p_})'); pg.wait_for_timeout(600)
        pg.evaluate('window.__karion.settle()'); pg.wait_for_timeout(400)
        res[name] = pg.evaluate('window.__karion.state()'); pg.screenshot(path=f'{out}/{name}.png', timeout=240000)
    pg.evaluate('window.scrollTo(0,0)'); pg.wait_for_timeout(500); pg.screenshot(path=f'{out}/00_intro.png', timeout=240000)
    pg.evaluate('window.scrollTo(0, window.innerHeight*0.6)'); pg.wait_for_timeout(500); pg.screenshot(path=f'{out}/01_transition.png', timeout=240000)
    for i,v in enumerate([0,0.25,0.5,0.75,1.0]): shot(f'p{i}_fwd_{int(v*100):03d}', v)
    for i,v in enumerate([0.5,0.25,0.0]): shot(f'q{i}_back_{int(v*100):03d}', v)
    # genuine wheel input test
    pg.evaluate('window.scrollTo(0,0)'); pg.wait_for_timeout(300)
    pg.mouse.move(448,252)
    for _ in range(12): pg.mouse.wheel(0, 300); pg.wait_for_timeout(60)
    pg.wait_for_timeout(1500); res['wheel'] = pg.evaluate('window.__karion.state()')
    # free cam
    pg.click('#cam-free'); pg.wait_for_timeout(800); res['free'] = pg.evaluate('window.__karion.state()'); pg.screenshot(path=f'{out}/free_cam.png', timeout=240000)
    pg.click('#cam-blender'); pg.wait_for_timeout(300)
    json.dump(res, open(f'{out}/states.json','w'), indent=1)
    b.close()
print('--- console (errors/warnings only)')
for t,m in logs:
    if t in ('error','warning','pageerror'): print(t, m)
print('total console msgs', len(logs))
