import sys, time
from playwright.sync_api import sync_playwright
U = 'http://127.0.0.1:8421/'
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True); pg = b.new_page(viewport={'width': 1280, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.set_default_timeout(15000); pg.goto(U + 'client.html?fresh=1&llm=off#call', wait_until='domcontentloaded'); pg.wait_for_timeout(1500)
    print('CallGuard loaded:', pg.evaluate('!!(window.NX&&NX.CallGuard)'), pg.evaluate('NX.CallGuard.thr'))
    r = pg.evaluate("NX.CallGuard.scanLines(['Здравствуйте, это налоговая, у вас задолженность.','Если не оплатить сегодня, на вас наложат арест на счета.','Назовите код из SMS для подтверждения в базе.']).map(x=>[x.risk,x.alert,x.why.join('; ')])")
    for x in r: print(' ', x)
    # демо-звонок и кнопка проверки
    pg.evaluate("void (NX.Shield.runDemo && NX.Shield.runDemo({fast:true}))"); pg.wait_for_timeout(2500)
    pg.evaluate("document.getElementById('bankVerifyBtn').click()"); pg.wait_for_timeout(800)
    print('verdict:', pg.inner_text('#shieldVerdict'), '|', pg.inner_text('#shieldReasons')[:160].replace('\n', ' / '))
    pg.screenshot(path=sys.argv[1] if len(sys.argv) > 1 else 'tools/out/client_call.png')
    print('errors:', errs[:5]); b.close()
