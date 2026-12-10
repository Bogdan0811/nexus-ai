import sys, json
from playwright.sync_api import sync_playwright
import os, pathlib
U=os.environ.get('NX_BASE', pathlib.Path(__file__).resolve().parent.parent.as_uri()) + '/senior.html?mute=1'
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True)
    pg=b.new_page(viewport={'width':400,'height':860})
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.goto(U,wait_until='domcontentloaded'); pg.wait_for_timeout(800)
    for sc in ['bank','kz','clinic']:
        r=pg.evaluate("""sc=>{const L={bank:0,kz:0,clinic:0};const s=document.querySelector('[data-sc='+sc+']');return null}""",sc)
    res=pg.evaluate("""()=>{const out={};for(const sc of ['bank','kz','clinic']){NXSenior.start(sc);}return out}""")
    # score scenarios via model directly
    sc=pg.evaluate("""()=>{const t=document.querySelector('script:not([src])').textContent;return 1}""")
    for name in ['bank','kz','clinic']:
        pg.goto(U+'&sc='+name,wait_until='domcontentloaded')
        pg.wait_for_timeout(16500)
        st=pg.evaluate("NXSenior.state()"); title=pg.inner_text('#stTitle')
        print(name, st, title)
        if name=='bank':
            pg.screenshot(path=sys.argv[1]+'/senior_alert.png')
            pg.click('#bBank'); pg.wait_for_timeout(300); print(' bank?', pg.inner_text('#infoTitle'))
            pg.click('#bBack'); pg.click('#bRobot'); pg.wait_for_timeout(6500); print(' robot:', pg.inner_text('#infoTitle'))
            pg.screenshot(path=sys.argv[1]+'/senior_robot.png')
            pg.click('#demoXfer'); pg.wait_for_timeout(300); print(' xfer:', pg.inner_text('#doneTitle'))
        if name=='clinic':
            pg.click('#demoXfer'); pg.wait_for_timeout(300); print(' xfer:', pg.inner_text('#doneTitle'))
    print('overflow', pg.evaluate("document.documentElement.scrollWidth"))
    print('errors', errs)
    b.close()

# казахский интерфейс и автодемо
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True)
    pg=b.new_page(viewport={'width':400,'height':860})
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.goto(U+'&sc=kz&lang=kz',wait_until='domcontentloaded'); pg.wait_for_timeout(16500)
    print('KZ', pg.evaluate("NXSenior.state()"), pg.inner_text('#stTitle'), '|', pg.inner_text('#stWhy'), '|', pg.inner_text('#bBank'))
    pg.click('#bBank'); pg.wait_for_timeout(300); print(' kz bank?', pg.inner_text('#infoTitle'))
    pg.click('#langBtn'); pg.wait_for_timeout(200); print(' switched:', pg.inner_text('#infoTitle'), '| html lang', pg.evaluate("document.documentElement.lang"))
    print(' overflow kz', pg.evaluate("document.documentElement.scrollWidth"))
    pg.goto(U+'&auto=1',wait_until='domcontentloaded')
    for t in (3000,20000,28000,38000,45000,53000,59000):
        now=pg.evaluate("performance.now()")
        if t>now: pg.wait_for_timeout(t-now)
        vis=lambda s: pg.inner_text(s) if pg.is_visible(s) else ''
        print(' auto', t, pg.inner_text('#cap')[:60], '| info:', vis('#infoTitle'), '| done:', vis('#doneTitle'))
    print('errors', errs)
    b.close()
