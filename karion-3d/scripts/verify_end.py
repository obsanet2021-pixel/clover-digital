import json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg=b.new_page(viewport={'width':640,'height':360}); pg.goto('http://127.0.0.1:4173/')
    pg.wait_for_function('window.__karion&&window.__karion.ready',timeout=240000)
    for v in [0,0.5,0.999,1.0,0.5,1.0,0.0]:
        pg.evaluate(f'window.__karion.scrollToProgress({v})'); pg.wait_for_function(f'Math.abs(window.__karion.state().target-{v})<0.002',timeout=60000); pg.evaluate('window.__karion.settle()')
        s=pg.evaluate('window.__karion.state()'); print(v, 'mixerT=%.4f'%s['mixerTime'], 'camZ=%.3f'%s['renderCam']['pos'][2])
    b.close()
