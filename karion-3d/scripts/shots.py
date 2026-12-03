from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg=b.new_page(viewport={'width':896,'height':504}); pg.goto('http://127.0.0.1:4173/')
    pg.wait_for_function('window.__karion&&window.__karion.ready',timeout=240000)
    print('info.emissiveZeroed', pg.evaluate('window.__karion.info.emissiveZeroed'))
    pg.evaluate('window.__karion.scrollToProgress(0.75)'); pg.wait_for_function('Math.abs(window.__karion.state().target-0.75)<0.002',timeout=60000); pg.evaluate('window.__karion.settle()')
    pg.wait_for_timeout(1500); pg.screenshot(path='verify/final_075b.png',timeout=240000)
    pg.evaluate('document.getElementById("cam-free").click()'); pg.wait_for_timeout(3000); pg.screenshot(path='verify/final_free.png',timeout=240000)
    b.close()
